"""Portable terminal result evidence. Never deserialize a runtime journal from an archive."""

from __future__ import annotations

import hashlib
import re
from collections import defaultdict
from collections.abc import Iterator
from copy import deepcopy
from dataclasses import asdict
from pathlib import Path
from typing import Annotated, Literal, Self, cast
from uuid import NAMESPACE_URL, uuid5

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, ValidationError, model_validator

from .environment_policy import Digest
from .host_adapter import HostError, Payload
from .host_artifacts import _record
from .host_catalog import _fingerprint
from .host_runs import Run, folder, path_for, read, save
from .settings import Settings


def _symbol(value: str) -> str:
    if not re.fullmatch(r"[\w][\w.:-]{0,255}", value) or re.search("[0-9a-fA-F]{32}", value):
        raise ValueError("Expected a portable identifier")
    return value


def _label(value: str) -> str:
    if " " not in value:
        return _symbol(value)
    # A descriptive label may include a parenthetical qualification. Keep
    # machine roles such as port:one_based_record on the identifier grammar.
    if (
        len(value) > 256
        or re.search("[0-9a-fA-F]{32}", value)
        or not re.fullmatch(r"\w[\w-]*(?: \w[\w-]*)*(?: \(-?\w[\w-]*(?: \w[\w-]*)*\))?", value)
    ):
        raise ValueError("Expected a portable result label")
    return value


def _column_role(value: str) -> str:
    if len(value) <= 256 and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.-]*:zip member", value):
        _symbol(value.partition(":")[0])
        return value
    if ", " in value and len(value) <= 256:
        # Descriptive clauses only. No machine roles, paths or opaque handles.
        for clause in value.split(", "):
            if not re.fullmatch(r"\w[\w-]*(?: \w[\w-]*)*", clause):
                raise ValueError("Expected a portable role description")
            _label(clause)
        return value
    return _label(value)


Symbol = Annotated[str, AfterValidator(_symbol)]
Label = Annotated[str, AfterValidator(_label)]
Unit = Symbol | Literal["kcal/mol", "kJ/mol", "J/mol", "mol/L", "g/mol", "Å/ps", "nm/ps"]
Identifier = Annotated[str, Field(pattern=r"^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$")]


class _Receipt(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", allow_inf_nan=False)


class _Column(_Receipt):
    name: Symbol
    role: Annotated[str, AfterValidator(_column_role)]
    unit: Unit | None = None
    ranking: Literal["ascending", "descending"] | None = None


class _Metric(_Receipt):
    kind: Literal["metric"]
    name: Label
    value: int | float | bool


class _File(_Receipt):
    kind: Literal["artifact"]
    name: Label
    suffix: str = Field(pattern=r"^(?:\.[a-zA-Z0-9_-]{1,16}){0,2}$")
    sha256: Digest
    size: int = Field(ge=0, lt=2**63)
    port: Symbol | None = None
    primary_sdf: bool = False
    primary_pdb: bool = Field(default=False, exclude_if=lambda value: not value)
    receptor: Literal["static", "flexible"] | None = Field(
        default=None, exclude_if=lambda v: v is None
    )
    zip_artifact: bool = Field(default=False, exclude_if=lambda v: not v)
    coordinate_frame: Symbol | Literal["generated 2D", "workflow output"] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    unit: Unit | None = Field(default=None, exclude_if=lambda value: value is None)
    columns: list[_Column] = Field(default_factory=list, max_length=64)

    @model_validator(mode="after")
    def check_format(self) -> Self:
        if self.primary_sdf and self.suffix != ".sdf":
            raise ValueError("Expected a primary SDF")
        if self.primary_pdb and (
            self.suffix != ".pdb"
            or self.coordinate_frame not in ("input", "workflow output")
            or self.unit not in ("Å", "angstrom", "Angstrom")
        ):
            raise ValueError("Invalid primary PDB")
        if self.receptor is not None:
            if (
                self.primary_sdf
                or self.suffix != ".sdf"
                or not self.port
                or not self.coordinate_frame
                or self.coordinate_frame == "generated 2D"
                or not self.unit
            ):
                raise ValueError("Invalid pose declaration")
        elif not (self.primary_sdf or self.primary_pdb) and (
            self.coordinate_frame is not None or self.unit is not None
        ):
            raise ValueError("Expected primary structure metadata")
        if self.zip_artifact and (self.suffix != ".zip" or not self.port):
            raise ValueError("Invalid archive declaration")
        if self.columns and (
            self.suffix not in (".csv", ".tsv")
            or len(set(c.name for c in self.columns)) != len(self.columns)
        ):
            raise ValueError("Invalid table declaration")
        return self


class _Source(_Receipt):
    input: Symbol
    ordinal: int = Field(ge=0)
    role: Symbol
    records: list[Symbol]
    sha256: Digest
    entry_id: Identifier | None = None
    artifact_sha256: Digest | None = None


Terminal = Literal["FAILED", "CANCELLED", "COMPLETED"]


_OMISSION = {
    "code": "archive_metadata_omitted",
    "message": "Some result labels, metrics or source links were omitted from the archive.",
}


_INCOMPLETE = {
    "code": "retention_stopped",
    "message": "Result transfer stopped early. This archive contains only retained files.",
}


def _needs_reference(rows: list[_Metric | _File]) -> bool:
    return any(
        column.role == "reference_id"
        for row in rows
        if isinstance(row, _File)
        for column in row.columns
    )


_TOOL_ID = r"^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,254}/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,254}$"


def _portable_tool(run: Run) -> str:
    name = str(run.draft["tool_id"])
    if re.fullmatch(_TOOL_ID, name):
        try:
            for part in name.split("/"):
                _symbol(part)
            return name
        except ValueError:
            pass
    # A display label scoped to this receipt cannot grant access to a plugin.
    return f"archive/unknown-{run.id[:16]}"


class PortableRun(_Receipt):
    id: str = Field(pattern="^[a-f0-9]{32}$")
    project_id: Identifier
    environment: Digest
    fingerprint: Digest
    tool_id: str = Field(pattern=_TOOL_ID)
    revision: int = Field(ge=0)
    created: float = Field(ge=0)
    status: Terminal
    rows: list[_Metric | _File] = Field(max_length=4096)
    sources: list[_Source]
    metadata_omitted: bool = Field(default=False, exclude_if=lambda value: not value)
    retention_stopped: bool = Field(default=False, exclude_if=lambda value: not value)

    @model_validator(mode="after")
    def check_identities(self) -> Self:
        for segment in self.tool_id.split("/"):
            _symbol(segment)
        if len({(r.kind, r.name) for r in self.rows}) != len(self.rows):
            raise ValueError("Duplicate result")
        ordinals: dict[str, int] = defaultdict(int)
        roles: dict[str, str] = {}
        for source in self.sources:
            if (
                source.ordinal != ordinals[source.input]
                or roles.setdefault(source.input, source.role) != source.role
                or ((source.entry_id is None) != (source.artifact_sha256 is None))
                or (source.entry_id and len(source.records) != 1)
            ):
                raise ValueError("Invalid source identity")
            ordinals[source.input] += 1
        if roles and _needs_reference(self.rows) and "reference" not in roles.values():
            raise ValueError("Missing reference role")
        return self


def _sources(run: Run) -> list[_Source]:
    # If any record cannot be verified, omitting all links avoids accidentally
    # turning an ambiguous pair of identifiers into a unique match.
    result = []
    try:
        bindings = run.snapshot["bindings"] if run.archived else run.draft["inputs"]
        inputs = run.snapshot["inputs"]
        if sum(map(len, inputs.values())) != len(run.sources):
            return []
        roles: dict[str, str] = {}
        for port in run.snapshot["descriptor"]["inputs"]:
            name = port["name"]
            if name in roles:
                return []
            if name in inputs:
                roles[name] = port["semantics"]["role"]
        for source in run.sources:
            key, ordinal = source["input"], source["ordinal"]
            if source["role"] != roles[key]:
                return []
            item = inputs[key][ordinal]
            binding = bindings[key][ordinal]
            if source["records"] != item["item"]["records"]:
                return []
            entry = source.get("entry_id")
            if "asset" in item:
                if source["sha256"] != item["asset"]["sha256"]:
                    return []
                if "upload_id" in source and binding != {
                    k: source[k] for k in ("upload_id", "name", "sha256")
                }:
                    return []
            elif (
                entry
                or not isinstance(binding, str)
                or binding != item["value"]
                or hashlib.sha256(binding.encode()).hexdigest() != source["sha256"]
            ):
                return []
            if entry and binding != {"entry_id": entry, "artifact_id": source["artifact_id"]}:
                return []
            result.append(
                _Source(
                    input=key,
                    ordinal=ordinal,
                    role=source["role"],
                    records=source["records"],
                    sha256=source["sha256"],
                    entry_id=entry,
                    artifact_sha256=source.get("artifact_sha256") if entry else None,
                )
            )
    except (IndexError, KeyError, TypeError, ValueError, AttributeError):
        return []
    return result


def _file(row: Payload, outputs: list[Payload]) -> _File:
    raw = row["record"]
    if raw != asdict(_record(raw["size"], raw["sha256"], 2**63 - 1)):
        raise ValueError("Invalid retained artifact")
    file = _File(
        kind="artifact",
        name=row["name"],
        suffix=row["suffix"],
        sha256=raw["sha256"],
        size=raw["size"],
    )
    # Project declared columns for dynamic table members. Never convert a
    # grouped row into a primary structure or transfer its private issuance.
    key = row.get("member", {}).get("port", file.name)
    ports = [p for p in outputs if p.get("result_path_key") == key]
    if len(ports) != 1 or not isinstance(ports[0].get("semantics"), dict):
        return file
    port = ports[0]
    spec = port["semantics"]
    if key != file.name and spec.get("representation") != "table":
        return file
    try:
        if (
            spec.get("format") == "pdb"
            and file.suffix == ".pdb"
            and spec.get("representation") == "structure"
            and spec.get("purpose") == "primary"
        ):
            return _File(
                **{
                    **file.model_dump(),
                    "port": port.get("name"),
                    "primary_pdb": True,
                    "coordinate_frame": spec.get("coordinate_frame"),
                    "unit": spec.get("unit"),
                }
            )
        if (
            spec.get("format") == "sdf"
            and file.suffix == ".sdf"
            and (
                (spec.get("representation") == "structure" and spec.get("purpose") == "primary")
                or (
                    spec.get("representation") == "pose"
                    and spec.get("receptor") in ("static", "flexible")
                )
            )
        ):
            return _File(
                **{
                    **file.model_dump(),
                    "port": port.get("name"),
                    "primary_sdf": spec["representation"] == "structure",
                    "receptor": spec.get("receptor"),
                    "coordinate_frame": spec.get("coordinate_frame"),
                    "unit": spec.get("unit"),
                }
            )
        if (
            spec.get("format") == "zip"
            and file.suffix == ".zip"
            and spec.get("representation") == "artifact"
        ):
            return _File(**{**file.model_dump(), "port": port.get("name"), "zip_artifact": True})
        if (
            spec.get("format") in ("csv", "tsv")
            and file.suffix == "." + spec["format"]
            and spec.get("representation") == "table"
        ):
            return _File(
                **{
                    **file.model_dump(),
                    "port": port.get("name"),
                    "columns": spec.get("columns", []),
                }
            )
    except ValidationError:
        pass
    return file


def _terminal(settings: Settings, project_id: str) -> Iterator[Run]:
    for path in sorted(folder(settings, project_id).glob("*.json")):
        run = read(path)
        if run.complete and run.status in {"COMPLETED", "FAILED", "CANCELLED"}:
            yield run


def has_portable_runs(settings: Settings, project_id: str) -> bool:
    return next(_terminal(settings, project_id), None) is not None


def portable_runs(settings: Settings, project_id: str) -> list[PortableRun]:
    receipts = []
    for run in _terminal(settings, project_id):
        if _fingerprint(run.snapshot) != run.fingerprint:
            raise ValueError("Invalid retained snapshot")
        rows: list[_Metric | _File] = []
        omitted = run.archived and _OMISSION in run.warnings
        names = {r["name"] for r in run.rows if r.get("kind") == "artifact"}
        serial = 0
        for row in run.rows:
            if row.get("kind") == "metric":
                try:
                    rows.append(_Metric(kind="metric", name=row["name"], value=row["value"]))
                except ValidationError:
                    omitted = True
            if row.get("kind") == "artifact" and row.get("record"):
                try:
                    _label(row["name"])
                except ValueError:
                    # Preserve the verified content without associating a replacement
                    # label with a producer port, table or incorporation capability.
                    omitted = True
                    while (name := f"archived-file-{serial}") in names:
                        serial += 1
                    names.add(name)
                    rows.append(_file({**row, "name": name}, []))
                else:
                    outputs = run.snapshot["descriptor"]["outputs"]
                    portable = _file(row, outputs)
                    if not (
                        portable.primary_pdb or portable.primary_sdf or portable.receptor
                    ) and any(
                        p.get("result_path_key") == portable.name
                        and (p.get("semantics") or {}).get("representation")
                        in ("structure", "pose")
                        for p in outputs
                    ):
                        omitted = True
                    if not portable.columns and any(
                        p.get("result_path_key") == portable.name
                        and (p.get("semantics") or {}).get("representation") == "table"
                        and p["semantics"].get("columns")
                        for p in outputs
                    ):
                        omitted = True
                    rows.append(portable)
        sources = _sources(run)
        if _needs_reference(rows) and not any(source.role == "reference" for source in sources):
            sources = []
        omitted |= bool(run.sources and not sources)
        tool_id = _portable_tool(run)
        omitted |= tool_id != run.draft["tool_id"]
        receipts.append(
            PortableRun(
                id=run.id,
                project_id=project_id,
                environment=run.environment,
                fingerprint=run.fingerprint,
                tool_id=tool_id,
                revision=run.draft["expected_revision"],
                created=run.created,
                status=cast(Terminal, run.status),
                rows=rows,
                sources=sources,
                metadata_omitted=omitted,
                retention_stopped=run.error == "retention_stopped"
                or (run.archived and _INCOMPLETE in run.warnings),
            )
        )
    result_files(receipts)
    return receipts


def result_files(runs: list[PortableRun]) -> dict[str, int]:
    if len({r.id for r in runs}) != len(runs) or len({r.project_id for r in runs}) > 1:
        raise ValueError("Inconsistent run identities")
    files: dict[str, int] = {}
    for run in runs:
        for row in run.rows:
            if isinstance(row, _File) and files.setdefault(row.sha256, row.size) != row.size:
                raise ValueError("Conflicting result sizes")
    return files


def _key(project_id: str, run: PortableRun) -> str:
    return uuid5(NAMESPACE_URL, f"neistra:archive:{project_id}:run:{run.id}").hex


def _group(project: str, key: str) -> str:
    return str(uuid5(NAMESPACE_URL, f"neistra:project:{project}:run:{key}"))


def _restore(
    receipt: PortableRun, project_id: str, entry_ids: dict[str, str], artifact_ids: dict[str, str]
) -> Run:
    rows: list[Payload] = []
    outputs = []
    for row in receipt.rows:
        if isinstance(row, _Metric):
            rows.append(row.model_dump())
            continue
        rows.append(
            {
                "kind": "artifact",
                "name": row.name,
                "available": True,
                "suffix": row.suffix,
                "record": asdict(_record(row.size, row.sha256, row.size)),
            }
        )
        semantics: Payload
        if row.receptor is not None:
            semantics = {
                "format": "sdf",
                "representation": "pose",
                "receptor": row.receptor,
                "coordinate_frame": row.coordinate_frame,
                "unit": row.unit,
            }
        elif row.zip_artifact:
            semantics = {"format": "zip", "representation": "artifact"}
        elif row.primary_sdf or row.primary_pdb:
            semantics = {
                "format": row.suffix[1:],
                "representation": "structure",
                "purpose": "primary",
                **row.model_dump(include={"coordinate_frame", "unit"}, exclude_none=True),
            }
        elif row.columns:
            semantics = {
                "format": row.suffix[1:],
                "representation": "table",
                "columns": [c.model_dump() for c in row.columns],
            }
        else:
            continue
        outputs.append({"name": row.port, "result_path_key": row.name, "semantics": semantics})
    sources = []
    inputs: Payload = {}
    bindings: Payload = {}
    for source in receipt.sources:
        data = source.model_dump(exclude={"entry_id", "artifact_sha256"})
        inputs.setdefault(source.input, []).append(
            {"asset": {"sha256": source.sha256}, "item": {"records": source.records}}
        )
        binding = None
        # A matching digest on a different entry must not revive a stale link.
        pair = f"{source.entry_id}:{source.artifact_sha256}"
        if source.entry_id in entry_ids and pair in artifact_ids:
            binding = {
                "entry_id": entry_ids[source.entry_id],
                "artifact_id": artifact_ids[pair],
            }
            data.update(binding, artifact_sha256=source.artifact_sha256)
        bindings.setdefault(source.input, []).append(binding)
        sources.append(data)
    snapshot = {
        "settings": {},
        "descriptor": {
            "outputs": outputs,
            "inputs": [
                {"name": name, "semantics": {"role": role}}
                for name, role in {s.input: s.role for s in receipt.sources}.items()
            ],
        },
        "inputs": inputs,
        "bindings": bindings,
    }
    return Run(
        id=_key(project_id, receipt),
        project_id=project_id,
        environment=receipt.environment,
        fingerprint=_fingerprint(snapshot),
        draft={
            "tool_id": receipt.tool_id,
            "expected_revision": receipt.revision,
            "settings": {},
            "inputs": {},
        },
        review="",
        snapshot=snapshot,
        sources=sources,
        warnings=[
            dict(message)
            for present, message in (
                (receipt.retention_stopped, _INCOMPLETE),
                (receipt.metadata_omitted, _OMISSION),
            )
            if present
        ],
        status=receipt.status,
        created=receipt.created,
        complete=True,
        archived=True,
        rows=rows,
    )


def _pose_origin(receipt: PortableRun, manifest: _File, origin: Payload) -> bool:
    # Remap historical provenance only. Display and import independently check
    # the manifest rows, member digests and corresponding structure records.
    if (
        manifest.suffix != ".csv"
        or sum(c.role == "one-based pose record" for c in manifest.columns) != 1
    ):
        return False
    digest = origin.get("receptor_sha256")
    if not isinstance(digest, str) or not re.fullmatch("[0-9a-f]{64}", digest):
        return False
    if origin.get("role") == "receptor":
        return True
    position = origin.get("sdf_record")
    return (
        origin.get("role") == "pose"
        and type(position) is int
        and position > 0
        and all(
            isinstance(origin.get(k), str) and bool(origin[k]) for k in ("pose_id", "source_id")
        )
        and any(
            isinstance(file, _File)
            and file.receptor is not None
            and file.name == origin.get("pose_port")
            for file in receipt.rows
        )
    )


def remap_incorporation(
    metadata: Payload,
    runs: list[PortableRun],
    project_id: str,
    entry_ids: dict[str, str],
    artifact_ids: dict[str, str],
    cache: dict[str, str] | None = None,
) -> Payload:
    result = deepcopy(metadata)
    origin = result.get("import")
    if not isinstance(origin, dict):
        return result
    for receipt in runs:
        if (
            origin.get("run_id") == receipt.id
            and origin.get("project_id") == receipt.project_id
            and origin.get("review_fingerprint") == receipt.fingerprint
            and isinstance(origin.get("entry_id"), str)
            and origin.get("entry_id") in entry_ids
            and any(
                isinstance(row, _File)
                and row.sha256 == origin.get("sha256")
                and row.name == origin.get("output")
                and (
                    (row.primary_sdf and row.coordinate_frame != "generated 2D")
                    or row.primary_pdb
                    or _pose_origin(receipt, row, origin)
                )
                for row in receipt.rows
            )
        ):
            key = _key(project_id, receipt)
            if cache is None:
                cache = {}
            if key not in cache:
                cache[key] = _restore(receipt, project_id, entry_ids, artifact_ids).fingerprint
            if origin.get("group_id") == _group(receipt.project_id, receipt.id):
                origin["group_id"] = _group(project_id, key)
            origin.update(
                project_id=project_id,
                run_id=key,
                review_fingerprint=cache[key],
                entry_id=entry_ids[origin["entry_id"]],
            )
            break
    return result


def restore_runs(
    settings: Settings,
    runs: list[PortableRun],
    project_id: str,
    entry_ids: dict[str, str],
    group_ids: dict[str, str],
    artifact_ids: dict[str, str],
) -> list[Path]:
    result_files(runs)
    created = []
    try:
        for receipt in runs:
            if receipt.project_id == project_id:
                raise ValueError("A new project identity is required")
            run = _restore(receipt, project_id, entry_ids, artifact_ids)
            original = _group(receipt.project_id, receipt.id)
            if original in group_ids:
                group_ids[original] = _group(project_id, run.id)
            path = path_for(settings, project_id, run.id)
            if path.exists() or path.is_symlink() or path.with_suffix(".pending").exists():
                raise HostError("run_already_exists")
            created.append(path)
            save(path, run)
    except BaseException:
        for path in created:
            path.unlink(missing_ok=True)
        raise
    return created
