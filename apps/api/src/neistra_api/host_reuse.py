"""Resolve typed prior results against immutable project-local receipts."""

from __future__ import annotations

from neistra_core.artifacts import ArtifactRecord
from pydantic import BaseModel, ConfigDict, Field

from .environment_policy import Digest
from .host_adapter import HostError, HostSession, Payload
from .host_artifacts import TransferError, verify_record
from .host_catalog import _fingerprint
from .host_incorporation import _content, supported_sdf_coordinates
from .host_monitor import _results
from .host_runs import Run, path_for, read
from .settings import Settings


class ResultBinding(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)
    run_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    index: int = Field(ge=0)
    name: str
    sha256: Digest
    format: str


def _pair_index(run: Run, index: int) -> int | None:
    """Conservatively bind one retained recording per producer run."""
    from .host_trajectory_map import has_pair

    if run.archived or run.error:
        return None
    candidates = [
        i for i in range(len(run.rows)) if "member" not in run.rows[i] and has_pair(run, i)
    ]
    if len(candidates) != 1:
        return None
    trajectory = candidates[0]
    outputs = run.snapshot["descriptor"]["outputs"]
    keys = {p["result_path_key"]: p for p in outputs}
    if len(keys) != len(outputs):
        return None
    segment = keys[run.rows[trajectory]["name"]]
    name = segment["semantics"]["topology_port"]
    topology = [p for p in outputs if p["name"] == name]
    if len(topology) != 1:
        return None
    if index == trajectory or run.rows[index]["name"] == topology[0]["result_path_key"]:
        return trajectory
    return None


def pair_label(run: Run, index: int) -> Payload:
    """Public hints only. Review repeats the identity check with the original issuance."""
    row = run.rows[index]
    member = row.get("member", {})
    if not member.get("pair_id") or not row.get("issuance"):
        return {}
    return {
        "pair_id": member["pair_id"],
        **({"replica": member["replica"]} if member.get("replica") else {}),
    }


def reusable(run: Run, index: int) -> ResultBinding | None:
    if not run.complete or run.status != "COMPLETED" or not 0 <= index < len(run.rows):
        return None
    row = run.rows[index]
    if row.get("kind") != "artifact" or row.get("available") is not True or not row.get("record"):
        return None
    outputs = run.snapshot.get("descriptor", {}).get("outputs", [])
    member = row.get("member", {})
    ports = [p for p in outputs if p.get("result_path_key") == member.get("port", row["name"])]
    if len(ports) != 1 or not isinstance(spec := ports[0].get("semantics"), dict):
        return None
    # Opaque files require a producer issuance. Never send their bytes as uploads.
    fmt = spec.get("format")
    if not isinstance(fmt, str):
        return None
    if fmt == "sdf" and not supported_sdf_coordinates(spec):
        return None
    if member:
        if (
            run.archived
            or not run.job
            or run.error
            or not row.get("issuance")
            or spec.get("reusable") is not True
            or not member.get("pair_id")
        ):
            return None
        if spec.get("representation") == "trajectory" and row.get("suffix") in (".xtc", ".dcd"):
            actual = row["suffix"][1:]
            if actual not in fmt.split(" or ") and fmt != "same as input trajectory":
                return None
            fmt = actual
    elif row.get("suffix") in (".xtc", ".dcd", ".pdb") and _pair_index(run, index) is not None:
        fmt = row["suffix"][1:]
    elif (fmt, spec.get("representation")) not in (
        ("sdf", "structure"),
        ("csv", "table"),
        ("tsv", "table"),
    ):
        if not (
            spec.get("representation") == "artifact"
            and spec.get("reusable") is True
            and row.get("issuance")
            and run.job
            and not run.archived
        ):
            return None
    if row.get("suffix") != f".{fmt}":
        return None
    return ResultBinding(
        run_id=run.id, index=index, name=row["name"], sha256=row["record"]["sha256"], format=fmt
    )


def result_bytes(settings: Settings, project: str, item: ResultBinding) -> bytes:
    run = read(path_for(settings, project, item.run_id))
    if reusable(run, item.index) != item:
        raise HostError("stale_result")
    if retained_only(run, item.index):
        raise HostError("retained_result_required")
    if item.format in ("pdb", "xtc", "dcd"):
        from .host_trajectory_map import resolve_pair

        index = _pair_index(run, item.index)
        if index is None:
            raise HostError("unverified_recording")
        pair = resolve_pair(settings, run, index)
        return pair.topology if item.format == "pdb" else pair.segment
    return _content(settings, ArtifactRecord(**run.rows[item.index]["record"]))


def retained_only(run: Run, index: int) -> bool:
    row = run.rows[index]
    if row.get("member"):
        return True
    name = row["name"]
    return any(
        p["result_path_key"] == name and p["semantics"]["representation"] == "artifact"
        for p in run.snapshot["descriptor"]["outputs"]
    )


type RetainedCache = dict[str, tuple[Run, list[Payload] | None]]


def resolve_retained(
    host: HostSession,
    settings: Settings,
    project: str,
    item: ResultBinding,
    rules: list[Payload] | None,
    *,
    cache: RetainedCache | None = None,
) -> Payload | None:
    """Resolve an issued handle only inside the original installation and project."""
    prior = cache.get(item.run_id) if cache is not None else None
    run, rows = prior or (read(path_for(settings, project, item.run_id)), None)
    if rules is None and 0 <= item.index < len(run.rows) and not run.rows[item.index].get("member"):
        # Legacy pairs used independently verified native attachments. Never strip
        # new member provenance and pass an issued file off as an upload.
        return None
    if (
        run.archived
        or not run.job
        or run.environment != host.environment.digest
        or run.project_id != project
        or reusable(run, item.index) != item
        or run.fingerprint != _fingerprint(run.snapshot)
        or (
            rules is not None
            and {"tool": run.draft["tool_id"], "result_path_key": item.name} not in rules
        )
    ):
        raise HostError("incompatible_retained_source")
    row = run.rows[item.index]
    if not row.get("issuance"):
        raise HostError("retained_result_required")
    # Check the application copy independently of the producer's private workspace.
    try:
        verify_record(settings.data_dir / "host-results", ArtifactRecord(**row["record"]))
    except (OSError, TransferError):
        raise HostError("stale_result") from None
    if rows is None:
        rows = _results(host, run.job, run.status, run.snapshot)
        if cache is not None:
            cache[item.run_id] = (run, rows)
    if item.index >= len(rows):
        raise HostError("stale_result")
    live = rows[item.index]
    asset = live.get("asset")
    if (
        live.get("name") != item.name
        or not asset
        or not asset.producer
        or live.get("member") != row.get("member")
        or asset.producer.tool != run.draft["tool_id"]
        or asset.suffix != row["suffix"]
        or asset.size != row["record"]["size"]
        or asset.sha256 != item.sha256
        or _fingerprint(asset.model_dump()) != row["issuance"]
    ):
        raise HostError("stale_result")
    manifest: Payload = asset.model_dump()
    return manifest
