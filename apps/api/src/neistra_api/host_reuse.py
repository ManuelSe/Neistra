"""Resolve typed prior results against immutable project-local receipts."""

from __future__ import annotations

from neistra_core.artifacts import ArtifactRecord
from pydantic import BaseModel, ConfigDict, Field

from .environment_policy import Digest
from .host_adapter import HostError
from .host_incorporation import _content
from .host_runs import Run, path_for, read
from .settings import Settings


class ResultBinding(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)
    run_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    index: int = Field(ge=0)
    name: str
    sha256: Digest
    format: str


def reusable(run: Run, index: int) -> ResultBinding | None:
    if not run.complete or run.status != "COMPLETED" or not 0 <= index < len(run.rows):
        return None
    row = run.rows[index]
    if row.get("kind") != "artifact" or row.get("available") is not True or not row.get("record"):
        return None
    outputs = run.snapshot.get("descriptor", {}).get("outputs", [])
    ports = [p for p in outputs if p.get("result_path_key") == row["name"]]
    if len(ports) != 1 or not isinstance(spec := ports[0].get("semantics"), dict):
        return None
    # Opaque models and unknown artifacts must remain download-only.
    fmt = spec.get("format")
    if not isinstance(fmt, str):
        return None
    if (fmt, spec.get("representation")) not in (("sdf", "structure"), ("csv", "table")):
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
    return _content(settings, ArtifactRecord(**run.rows[item.index]["record"]))
