"""Review server-resolved local inputs with the installed producer, without dispatch."""

from __future__ import annotations

import base64
import hashlib
import io
import os
import re
import stat
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import replace
from pathlib import Path
from typing import BinaryIO
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from . import host_editors, host_scheduler
from .compute_profiles import ComputeProfile, SlurmProfile
from .environment_api import managed
from .environment_policy import Digest
from .host_adapter import HostEnvironment, HostError, HostSession, Payload
from .host_api import _public, _tool
from .host_atom_map import check_atom_map
from .host_catalog import _catalog, _fingerprint
from .host_reuse import ResultBinding, RetainedCache, resolve_retained, result_bytes
from .host_runs import path_for, read, validate_compute
from .host_settings import checked_settings, public_effective, reviewed_settings
from .host_snapshots import EntryBinding, _check_revision, capture_molecular_snapshot
from .host_uploads import UploadBinding, resolve_upload
from .settings import Settings

type RoleBindings = dict[
    str, list[EntryBinding] | list[UploadBinding] | list[ResultBinding] | list[str]
]
_CHUNK = 1024 * 1024


class DraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_revision: int = Field(ge=0)
    tool_id: str = Field(min_length=3, max_length=512)
    catalog_digest: Digest
    descriptor_fingerprint: Digest
    settings: Payload
    inputs: RoleBindings
    auto_import: bool = False
    compute: ComputeProfile | None = None
    editor_id: host_editors.Key | None = None
    editor_revision: host_editors.Revision | None = None
    settings_review_id: str | None = Field(default=None, pattern="^[a-f0-9]{32}$")


def _settings(value: object) -> None:
    # Host-managed files are never supplied through editable settings, including
    # nested map keys. Inline scientific strings travel on declared value ports.
    if isinstance(value, str) and ("/" in value or "\\" in value or "\x00" in value):
        raise HostError("unmanaged_setting")
    if isinstance(value, dict):
        for key, child in value.items():
            _settings(key)
            _settings(child)
    if isinstance(value, list):
        for child in value:
            _settings(child)


def _prior_settings(
    settings: Settings, project: str, draft: DraftRequest, env: HostEnvironment, tool: Payload
) -> Payload | None:
    if not draft.settings_review_id:
        return None
    try:
        prior = read(path_for(settings, project, draft.settings_review_id))
    except (HostError, OSError, ValueError):
        raise HostError("stale_settings_review") from None
    if (
        prior.status != "REVIEWED"
        or prior.archived
        or prior.environment != env.digest
        or prior.fingerprint != _fingerprint(prior.snapshot)
        or prior.snapshot.get("descriptor") != tool
        or any(
            prior.draft.get(key) != getattr(draft, key)
            for key in ("expected_revision", "tool_id", "catalog_digest", "descriptor_fingerprint")
        )
        or prior.draft.get("inputs") != draft.model_dump()["inputs"]
        or not reviewed_settings(prior.snapshot)
    ):
        raise HostError("stale_settings_review")
    return prior.snapshot


def _check_counts(ports: list[Payload], inputs: RoleBindings) -> None:
    """Reject invalid choices before any snapshot, result or upload is staged."""
    groups: dict[str, tuple[str, int]] = {}
    for port in ports:
        spec = port["semantics"]
        name = port["name"]
        group = spec.get("alternative_group")
        if group is not None:
            rule = spec["group_rule"]
            if (
                not isinstance(group, str)
                or not group.strip()
                or rule
                not in (
                    "exactly_one",
                    "at_most_one",
                )
            ):
                raise HostError("invalid_descriptor")
            prior, count = groups.get(group, (rule, 0))
            if prior != rule:
                raise HostError("invalid_descriptor")
            groups[group] = (rule, count + int(name in inputs))
        if name not in inputs:
            if port["required"] and group is None:
                raise HostError("missing_input")
            continue
        limits = spec["items"]
        low, high = limits["minimum"], limits["maximum"]
        if (
            type(low) is not int
            or low < 0
            or (high is not None and (type(high) is not int or high < max(low, 1)))
        ):
            raise HostError("invalid_descriptor")
        size = len(inputs[name])
        if (
            not size
            or size < low
            or (high is not None and size > high)
            or (spec["binding"] in ("file", "value", "selector") and (size != 1 or high != 1))
        ):
            raise HostError("invalid_binding")
    for rule, count in groups.values():
        if count > 1 or (rule == "exactly_one" and count != 1):
            raise HostError("invalid_input_choice")


def _check_pairs(ports: list[Payload], inputs: RoleBindings) -> None:
    """Pair ordered groups by ordinal. A digest does not identify a replica."""
    pairs: dict[str, list[tuple[str, str, list[UploadBinding | ResultBinding]]]] = {}
    for port in ports:
        spec = port["semantics"]
        group = spec.get("paired_group")
        if group is None:
            continue
        kind = spec["binding"]
        if (
            not isinstance(group, str)
            or not group.strip()
            or port["required"] is not True
            or spec.get("alternative_group") is not None
            or not (kind == "file" or (kind == "files" and spec.get("ordered") is True))
            or spec["items"]["minimum"] != 1
            or spec["records_per_item"] != {"minimum": 1, "maximum": 1}
        ):
            raise HostError("invalid_binding")
        items: list[UploadBinding | ResultBinding] = []
        seen: set[tuple[str, int] | str] = set()
        for item in inputs[port["name"]]:
            identity: tuple[str, int] | str
            if isinstance(item, UploadBinding):
                fmt = Path(item.name).suffix.lower().removeprefix(".")
                identity = item.upload_id
            elif isinstance(item, ResultBinding):
                fmt = item.format
                identity = (item.run_id, item.index)
            else:
                raise HostError("invalid_binding")
            if fmt not in spec["formats"] or identity in seen:
                raise HostError("invalid_binding")
            items.append(item)
            seen.add(identity)
        pairs.setdefault(group, []).append((spec["role"], kind, items))
    for members in pairs.values():
        if len(members) != 2:
            raise HostError("invalid_binding")
        (role_a, kind_a, left), (role_b, kind_b, right) = members
        if role_a == role_b or kind_a != kind_b or len(left) != len(right):
            raise HostError("invalid_binding")
        for first, second in zip(left, right, strict=True):
            if first.sha256 == second.sha256:
                raise HostError("invalid_binding")
            if isinstance(first, ResultBinding) and isinstance(second, ResultBinding):
                if first.run_id != second.run_id or first.index == second.index:
                    raise HostError("invalid_binding")
            elif (
                not isinstance(first, UploadBinding)
                or not isinstance(second, UploadBinding)
                or first.upload_id == second.upload_id
            ):
                raise HostError("invalid_binding")


def _workspace_pdb(spec: Payload) -> bool:
    return (
        spec["binding"] == "file"
        and not spec.get("paired_group")
        and spec["items"]["maximum"] == 1
        and spec.get("records_per_item") == {"minimum": 1, "maximum": 1}
        and "pdb" in spec["formats"]
        and set(spec["formats"]) <= {"pdb", "pdbqt"}
    )


def _ports(
    tool: Payload, draft: DraftRequest, receipt: Payload | None = None
) -> dict[str, Payload]:
    try:
        public = _tool(tool)
        if public["operation"] != "batch" or public["blockers"]["setup"]:
            raise HostError("unsupported_operation")
        if draft.settings.keys() - public["schema"]["properties"].keys():
            raise HostError("unmanaged_setting")
        _settings(checked_settings(draft.settings, receipt) if receipt else draft.settings)
        ports = {port["name"]: port["semantics"] for port in public["inputs"]}
        if len(ports) != len(public["inputs"]) or draft.inputs.keys() - ports.keys():
            raise HostError("unknown_input")
        _check_counts(public["inputs"], draft.inputs)
        _check_pairs(public["inputs"], draft.inputs)
        for port in public["inputs"]:
            if "retained_sources" in port and any(
                not isinstance(item, ResultBinding) for item in draft.inputs.get(port["name"], [])
            ):
                raise HostError("retained_result_required")
        for name, items in draft.inputs.items():
            spec = ports[name]
            if spec.get("binding") == "selector":
                if not spec.get("scalar_file"):
                    raise HostError("invalid_binding")
                spec = {**spec, "binding": "file"}
            if spec.get("constraints") and spec.get("binding") not in ("file", "files"):
                raise HostError("invalid_binding")
            if (
                not isinstance(spec["role"], str)
                or not spec["role"].strip()
                or not isinstance(spec["formats"], list)
            ):
                raise HostError("invalid_descriptor")
            if spec["binding"] in ("value", "values"):
                if not all(isinstance(item, str) and item.strip() for item in items):
                    raise HostError("invalid_inline_value")
                try:
                    _public(items)
                except ValueError:
                    raise HostError("invalid_inline_value") from None
            elif spec["binding"] in ("file", "files"):
                if isinstance(items[0], str) or (
                    isinstance(items[0], EntryBinding)
                    and "sdf" not in spec["formats"]
                    and not _workspace_pdb(ports[name])
                ):
                    raise HostError("invalid_binding")
            else:
                raise HostError("provider_binding_required")
        return ports
    except (KeyError, ValueError, TypeError, AttributeError, RecursionError):
        raise HostError("invalid_descriptor") from None


def _token(value: object) -> str:
    if not isinstance(value, str) or not re.fullmatch("[0-9a-f]{32}", value):
        raise HostError("invalid_response")
    return value


def _upload(host: HostSession, stream: BinaryIO, size: int, suffix: str, sha256: str) -> Payload:
    offset = 0
    key = None
    digest = hashlib.sha256()
    while offset < size:
        chunk = stream.read(min(_CHUNK, size - offset))
        if not chunk:
            raise HostError("stale_asset")
        digest.update(chunk)
        request: Payload = {"data": base64.b64encode(chunk).decode(), "offset": offset}
        if key:
            request["upload"] = key
        offset += len(chunk)
        if offset == size:
            if digest.hexdigest() != sha256 or stream.read(1):
                raise HostError("stale_asset")
            request.update(sha256=sha256, suffix=suffix)
            result = host.request("upload", request)
            if (
                result
                != {
                    "handle": _token(result.get("handle")),
                    "size": size,
                    "sha256": sha256,
                    "suffix": suffix,
                }
                or type(result["size"]) is not int
            ):
                raise HostError("invalid_response")
            return result
        part = host.request("upload", request)
        current = _token(part.get("upload"))
        if (
            (key and key != current)
            or type(part.get("offset")) is not int
            or part["offset"] != offset
        ):
            raise HostError("invalid_response")
        key = current
    raise HostError("invalid_binding")


def _managed(
    host: HostSession, settings: Settings, project_id: str, item: UploadBinding
) -> Payload:
    path = resolve_upload(settings, project_id, item)
    endings = Path(item.name).suffixes
    suffix = "".join(endings[-2:] if endings[-1:] == [".gz"] else endings[-1:])
    if not re.fullmatch(r"(?:\.[a-zA-Z0-9_-]{1,16}){0,2}", suffix):
        raise HostError("invalid_suffix")
    try:
        with path.open("rb") as stream:
            info = os.fstat(stream.fileno())
            if (
                not stat.S_ISREG(info.st_mode)
                or not 0 < info.st_size <= settings.max_structure_file_bytes
            ):
                raise HostError("stale_asset")
            return _upload(host, stream, info.st_size, suffix, item.sha256)
    except OSError:
        raise HostError("stale_asset") from None


def _verify(
    result: Payload,
    tool: Payload,
    sources: list[Payload],
    expected: dict[str, list[Payload]],
    profile: SlurmProfile | None = None,
) -> None:
    try:
        _token(result["review"])
        snapshot = result["snapshot"]
        if (
            result["fingerprint"] != _fingerprint(snapshot)
            or snapshot["descriptor"] != tool
            or (profile is None and snapshot["compute"] != "local")
            or not isinstance(snapshot["settings"], dict)
            or snapshot["inputs"].keys() != expected.keys()
            or any(len(snapshot["inputs"][k]) != len(v) for k, v in expected.items())
        ):
            raise HostError("invalid_review")
        if profile is not None:
            host_scheduler.verify(profile, snapshot["compute"])
        editable = {
            key for key in tool["spec"]["editable"] if tool["ownership"].get(key) == "client"
        }
        if snapshot["settings"].keys() - editable:
            raise HostError("invalid_review")
        public_effective(snapshot)
        ports = {p["name"]: p["semantics"] for p in tool["inputs"]}
        pair_ids: dict[tuple[str, int], str] = {}
        for source in sources:
            key, index = source["input"], source["ordinal"]
            evidence = snapshot["inputs"][key][index]
            item = evidence["item"]
            if {k: v for k, v in evidence.items() if k != "item"} != expected[key][index]:
                raise HostError("changed_input_binding")
            records = item["records"]
            if not isinstance(records, list) or not all(
                isinstance(r, str) and r.strip() for r in records
            ):
                raise HostError("invalid_review")
            if "run_id" in source and item["format"] != source["format"]:
                raise HostError("changed_input_binding")
            if "entry_id" in source and (len(records) != 1 or item["format"] != source["format"]):
                raise HostError("changed_input_binding")
            if not isinstance(item["format"], str) or item["format"] not in ports[key]["formats"]:
                raise HostError("invalid_review")
            if group := ports[key].get("paired_group"):
                pair_id = item.get("pair_id")
                if (
                    len(records) != 1
                    or not isinstance(pair_id, str)
                    or not pair_id.strip()
                    or pair_ids.setdefault((group, index), pair_id) != pair_id
                    or (
                        "upload_id" in source
                        and Path(source["name"]).suffix.lower() != "." + item["format"]
                    )
                ):
                    raise HostError("invalid_review")
            if source.get("export_record") and records != [source["export_record"]]:
                raise HostError("changed_input_binding")
            _public(records)
            source.update(records=records, format=item["format"])
    except (KeyError, ValueError, AttributeError, TypeError, IndexError):
        raise HostError("invalid_review") from None


def _capture(
    session: Session,
    settings: Settings,
    project_id: str,
    host: HostSession,
    tool: Payload,
    draft: DraftRequest,
    ports: dict[str, Payload],
) -> tuple[Payload, dict[str, list[Payload]], list[Payload], list[Payload]]:
    sources: list[Payload] = []
    warnings: list[Payload] = []
    pairs: dict[str, list[str]] = {}
    for spec in ports.values():
        if group := spec.get("paired_group"):
            pairs.setdefault(group, []).append(spec["role"])
    for roles in pairs.values():
        warnings.append(
            {
                "code": "unverified_pair_order",
                "message": f"{' + '.join(roles)}: Atom order is unverified. "
                "Confirm both files use the same atom order before submitting.",
                "blocking": False,
            }
        )
    handles: dict[str, list[str]] = {}
    expected: dict[str, list[Payload]] = {}
    mapped = any(
        ports[name]["role"] == "ligand_atom_map" and ports[name]["formats"] == ["json"]
        for name in draft.inputs
    )
    staged: dict[str, bytes] = {}
    retained: RetainedCache = {}
    origins: dict[tuple[str, int], str] = {}
    for name, bindings in draft.inputs.items():
        handles[name] = []
        expected[name] = []
        role = ports[name]["role"]
        check_atoms = mapped and role in {"complex", "ligand_template", "ligand"}
        if check_atoms and (len(bindings) != 1 or len(staged) >= 2):
            raise HostError("invalid_ligand_atom_map")
        for ordinal, item in enumerate(bindings):
            source: Payload = {"input": name, "role": role, "ordinal": ordinal}
            if isinstance(item, str):
                handles[name].append(item)
                expected[name].append({"value": item})
                source.update(sha256=hashlib.sha256(item.encode()).hexdigest())
            else:
                if isinstance(item, EntryBinding):
                    pdb = _workspace_pdb(ports[name])
                    try:
                        capture = capture_molecular_snapshot(
                            session,
                            settings,
                            project_id=project_id,
                            expected_revision=draft.expected_revision,
                            binding=item,
                            role=role,
                            ordinal=ordinal,
                            file_format="pdb" if pdb else "sdf",
                        )
                    except (LookupError, ValueError, OSError):
                        if pdb:
                            raise HostError("workspace_pdb_unavailable") from None
                        raise
                    if pdb:
                        source["name"] = capture.original_filename
                    elif role in ("ligand", "ligand_multisdf") and any(
                        (out.get("semantics") or {}).get("representation") == "pose"
                        for out in tool["outputs"]
                    ):
                        # Only the private exported copy receives an opaque record
                        # title. The workspace name and original bytes stay intact.
                        identity = (
                            "entry-" + hashlib.sha256(capture.entry_id.encode()).hexdigest()[:24]
                        )
                        _, sep, body = capture.data.partition(b"\n")
                        if not sep:
                            raise HostError("invalid_structure_input")
                        data = identity.encode() + sep + body
                        capture = replace(
                            capture, data=data, sha256=hashlib.sha256(data).hexdigest()
                        )
                        source["export_record"] = identity
                    warnings.extend(
                        {**source, **warning.model_dump(mode="json")}
                        for warning in capture.warnings
                    )
                    source.update(
                        format="pdb" if pdb else "sdf",
                        entry_id=capture.entry_id,
                        artifact_id=capture.artifact_id,
                        artifact_sha256=capture.artifact_sha256,
                        original_artifact_id=capture.original_artifact_id,
                        original_sha256=capture.original_sha256,
                        original_record_index=capture.original_record_index,
                        atom_ids=list(capture.atom_ids),
                        sha256=capture.sha256,
                    )
                    if check_atoms:
                        staged[capture.sha256] = capture.data
                    asset = _upload(
                        host,
                        io.BytesIO(capture.data),
                        len(capture.data),
                        ".pdb" if pdb else ".sdf",
                        capture.sha256,
                    )
                elif isinstance(item, ResultBinding):
                    if item.format not in ports[name]["formats"]:
                        raise HostError("incompatible_result")
                    source.update(item.model_dump())
                    rules = tool["spec"].get("retained_inputs", {}).get(name)
                    group = ports[name].get("paired_group")
                    issued = None
                    if rules is not None or (
                        group and "grouped-files.v1" in getattr(host, "capabilities", ())
                    ):
                        issued = resolve_retained(
                            host, settings, project_id, item, rules, cache=retained
                        )
                    if group:
                        producer = issued["producer"] if issued else {}
                        origin = _fingerprint(
                            [producer.get(k) for k in ("tool", "job", "attempt")]
                            + [producer.get("member", {}).get("replica")]
                        )
                        if origins.setdefault((group, ordinal), origin) != origin:
                            raise HostError("incompatible_retained_source")
                    if issued is not None:
                        asset = issued
                    else:
                        data = result_bytes(settings, project_id, item)
                        if check_atoms:
                            staged[item.sha256] = data
                        asset = _upload(
                            host, io.BytesIO(data), len(data), "." + item.format, item.sha256
                        )
                elif isinstance(item, UploadBinding):
                    source.update(item.model_dump())
                    if check_atoms:
                        path = resolve_upload(settings, project_id, item)
                        suffix = Path(item.name).suffix.lower()
                        if suffix != (".pdb" if role == "complex" else ".sdf"):
                            raise HostError("invalid_ligand_atom_map")
                        with path.open("rb") as stream:
                            data = stream.read(settings.max_structure_file_bytes + 1)
                        if not 0 < len(data) <= settings.max_structure_file_bytes:
                            raise HostError("stale_asset")
                        asset = _upload(host, io.BytesIO(data), len(data), suffix, item.sha256)
                        staged[item.sha256] = data
                    else:
                        asset = _managed(host, settings, project_id, item)
                else:
                    raise HostError("invalid_binding")
                handles[name].append(asset["handle"])
                expected[name].append({"asset": asset})
            sources.append(source)
    for name, values in draft.inputs.items():
        if ports[name]["role"] == "ligand_atom_map" and ports[name]["formats"] == ["json"]:
            if len(values) != 1 or not isinstance(values[0], UploadBinding):
                raise HostError("invalid_ligand_atom_map")
            check_atom_map(settings, project_id, values[0], sources, staged)
    request = {
        "tool": draft.tool_id,
        "descriptor": draft.descriptor_fingerprint,
        "settings": draft.settings,
        "inputs": handles,
    }
    return request, expected, sources, warnings


@contextmanager
def _review_environment(
    settings: Settings, env: HostEnvironment, profile: ComputeProfile | None
) -> Iterator[HostEnvironment]:
    if not isinstance(profile, SlurmProfile):
        yield replace(env, threads=profile.cpus) if profile else env
        return
    version = managed(settings).active()
    if not version or version.digest != env.digest:
        raise HostError("environment_changed")
    key = uuid4().hex
    shared = host_scheduler.prepare(settings, env, profile, version, key)
    try:
        yield shared
    finally:
        host_scheduler.release(settings, key)


def review_draft(
    session: Session,
    settings: Settings,
    project_id: str,
    draft: DraftRequest,
    env: HostEnvironment,
    *,
    start_editor: bool = False,
) -> Payload:
    """Return private review evidence. Expose only an approved projection to clients."""
    _check_revision(session, project_id, draft.expected_revision)
    validate_compute(settings, draft.compute)
    profile = draft.compute if isinstance(draft.compute, SlurmProfile) else None
    if profile and (start_editor or draft.editor_id):
        raise HostError("slurm_editor_unavailable")
    with _review_environment(settings, env, draft.compute) as target, HostSession(target) as host:
        if profile:
            host_scheduler.require_capabilities(host)
            login = host.request("readiness", {"target": "login"})
            names = login.get("profiles")
            if (
                login.get("status") != "ready"
                or not isinstance(names, list)
                or host_scheduler.selection(profile)["profile"] not in names
            ):
                raise HostError("login_not_ready")
        tool = _catalog(host).resolve(
            draft.tool_id, draft.catalog_digest, draft.descriptor_fingerprint
        )
        receipt = _prior_settings(settings, project_id, draft, env, tool)
        ports = _ports(tool, draft, receipt)
        public = _tool(tool)
        spec = public.get("editor")
        if start_editor:
            if not receipt and any(s["config_field"] in draft.settings for s in public["settings"]):
                raise HostError("stale_settings_review")
            if not spec or draft.editor_id is not None or draft.editor_revision is not None:
                raise HostError("unsupported_editor")
        elif bool(spec) != (draft.editor_id is not None) or bool(spec) != (
            draft.editor_revision is not None
        ):
            raise HostError("editor_required" if spec else "unexpected_editor")
        if draft.editor_id:
            with host_editors.locked_editor(settings, project_id, draft.editor_id) as (_, editor):
                editor.check(project_id, env.digest, draft.model_dump())
                if editor.reserved or editor.spec != spec or not editor.view.draft:
                    raise HostError("stale_editor")
                sources, warnings = editor.sources, editor.warnings
                result = host.request("review", editor.view.draft)
                _verify(result, tool, sources, editor.expected)
                editor.verify(result["snapshot"])
        else:
            request, expected, sources, warnings = _capture(
                session, settings, project_id, host, tool, draft, ports
            )
            if start_editor:
                assert spec is not None
                public = host_editors.start(
                    settings,
                    host,
                    project_id,
                    env,
                    draft.model_dump(),
                    spec,
                    request,
                    expected,
                    sources,
                    warnings,
                )
                _check_revision(session, project_id, draft.expected_revision)
                return public
            if profile:
                request["compute"] = host_scheduler.selection(profile)
            result = host.request("review", request)
            _verify(result, tool, sources, expected, profile)
            if "editor" in result["snapshot"]:
                raise HostError("unexpected_editor")
        if receipt:
            # A reviewed quantity must still be declared in the new catalog and
            # survive normalization exactly, including its dimensional suffix.
            fresh = result["snapshot"]
            _settings(checked_settings(draft.settings, fresh))
            for old, new in zip(reviewed_settings(receipt), reviewed_settings(fresh), strict=True):
                if any(old[k] != new[k] for k in ("engine_version", "engine_name", "source")):
                    raise HostError("stale_settings_review")
                key = old["config_field"]
                submitted = draft.settings.get(key)
                if isinstance(submitted, dict):
                    for path, quantity in submitted.items():
                        if isinstance(quantity, str) and "/" in quantity:
                            effective = fresh["settings"].get(key)
                            if not isinstance(effective, dict) or effective.get(path) != quantity:
                                raise HostError("invalid_review")
    _check_revision(session, project_id, draft.expected_revision)
    return {
        **({"scheduler_root": _fingerprint(str(target.root))} if profile else {}),
        "review": result["review"],
        "fingerprint": result["fingerprint"],
        "snapshot": result["snapshot"],
        "sources": sources,
        "warnings": warnings,
    }
