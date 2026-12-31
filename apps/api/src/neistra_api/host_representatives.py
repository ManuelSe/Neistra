"""Read-only, run-scoped linkage of ranked PDBs to reported source frames."""

import io
import json
import math
import zipfile
import zlib
from bisect import bisect_right
from collections.abc import Callable
from itertools import pairwise
from typing import Annotated

from neistra_core.artifacts import ArtifactRecord
from pydantic import BaseModel, ConfigDict, Field, FiniteFloat
from sqlalchemy.orm import Session

from .host_adapter import HostError, Payload
from .host_catalog import _fingerprint
from .host_incorporation import _content, pdb_frame
from .host_poses import preview_pdb_bytes, structure_bundle
from .host_runs import Run
from .host_tables import _output
from .settings import Settings

_MAX = 2**53 - 1
type Index = Annotated[int, Field(ge=0, le=_MAX)]
type Indices = Annotated[list[Index], Field(max_length=20000)]


class _Row(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    rank: int = Field(ge=1, le=1000)
    population: int = Field(ge=1, le=_MAX)
    source_frame: Index
    original_frame: Index | None = Field(default=None, exclude_if=lambda value: value is None)
    time_ns: FiniteFloat
    step: int = Field(ge=-_MAX, le=_MAX)
    member: str = Field(pattern=r"^[A-Za-z0-9_-]{1,128}\.pdb$")
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")


class _Mapping(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    index_base: int = Field(ge=0, le=0)
    source_atoms: Indices
    cluster_atoms: Indices
    representatives: list[_Row] = Field(min_length=1, max_length=1000)
    ligand_source_atoms: Indices
    ligand_source_frame: Index | None
    source_assets: dict[str, list[str]] | None = None
    source_producers: dict[str, list[Payload | None]] | None = None
    lineage: Payload | None = None


def _unique(pairs: list[tuple[str, object]]) -> Payload:
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError
    return result


def _indices(ranges: object) -> Callable[[int], int]:
    """Read a bounded zero-based run-length map without expanding a whole simulation."""
    if ranges is None:
        return lambda index: index
    if not isinstance(ranges, list) or not ranges:
        raise ValueError
    starts = []
    end = 0
    previous = -1
    for row in ranges:
        if not isinstance(row, list) or len(row) != 4 or any(type(v) is not int for v in row):
            raise ValueError
        start, stop, first, stride = row
        if start != end or not start < stop <= _MAX or stride <= 0 or first <= previous:
            raise ValueError
        starts.append(start)
        previous = first + (stop - start - 1) * stride
        if previous > _MAX:
            raise ValueError
        end = stop

    def lookup(index: int) -> int:
        if not 0 <= index < end:
            raise ValueError
        start, _, first, stride = ranges[bisect_right(starts, index) - 1]
        return int(first + (index - start) * stride)

    return lookup


def _check_lineage(run: Run, obj: _Mapping) -> None:
    if not (obj.model_fields_set & {"source_assets", "source_producers", "lineage"}):
        if any("original_frame" in row.model_fields_set for row in obj.representatives):
            raise ValueError
        return
    inputs = run.snapshot["inputs"]
    lineage = obj.lineage
    producers = obj.source_producers
    if lineage is None or producers is None or not obj.source_assets:
        raise ValueError
    assets = {k: [r["asset"]["sha256"] for r in rows] for k, rows in inputs.items()}
    if assets != obj.source_assets or assets.keys() != producers.keys():
        raise ValueError
    # Archive receipts retain the input digests without handles or registry access.
    if not run.archived and producers != {
        k: [r["asset"].get("producer") for r in rows] for k, rows in inputs.items()
    }:
        raise ValueError
    for name, items in producers.items():
        for producer, sha in zip(items, assets[name], strict=True):
            if producer is not None and producer["sha256"] != sha:
                raise ValueError
    (source,) = producers["trajectory"]
    parent = source or {}
    member = parent.get("member", {})
    if (
        lineage["root_inputs"] != member.get("root_inputs", assets)
        or lineage["root_job"] != member.get("root_job", parent.get("job"))
        or any(
            lineage.get(k) != member.get(k)
            for k in ("replica", "sampling_semantics", "frame_time_segments", "source_frame_map")
        )
    ):
        raise ValueError
    atom = _indices(member.get("source_atom_map"))
    mapped = _indices(lineage["source_atom_map"])
    if any(mapped(i) != atom(j) for i, j in enumerate(obj.source_atoms)):
        raise ValueError
    frame = _indices(lineage.get("source_frame_map"))
    segments = member.get("frame_time_segments", [])
    starts = []
    end = 0
    for part in segments:
        if (
            type(part["first_frame"]) is not int
            or part["first_frame"] != end
            or type(part["stop_frame"]) is not int
            or not end < part["stop_frame"] <= _MAX
            or any(
                type(part[k]) not in (float, int) or not math.isfinite(part[k])
                for k in ("first_time_ps", "interval_ps")
            )
            or part["interval_ps"] <= 0
        ):
            raise ValueError
        starts.append(end)
        end = part["stop_frame"]
    for row in obj.representatives:
        if row.original_frame != frame(row.source_frame):
            raise ValueError
        if segments:
            if row.source_frame >= end:
                raise ValueError
            segment = segments[bisect_right(starts, row.source_frame) - 1]
            time = (
                segment["first_time_ps"]
                + (row.source_frame - segment["first_frame"]) * segment["interval_ps"]
            )
            if not math.isclose(row.time_ns * 1000, time, rel_tol=2e-7, abs_tol=1e-7):
                raise ValueError


def _bindings(run: Run, index: int) -> tuple[Payload, Payload] | None:
    if pdb_frame(run, index) != "workflow output":
        return None
    # Schema 8 retains the primary and ZIP port names, plus the JSON file itself.
    # Require the whole association and validate the mapping before exposing data.
    primary = _output(run, index, "pdb", "structure")
    if not primary or primary["name"] != "complex_structure":
        return None
    matches = []
    for name, fmt, role in (
        ("selection", "json", "representative mapping and population"),
        ("representative_files", "zip", "indexed representative structures"),
    ):
        candidates = [(i, r) for i, r in enumerate(run.rows) if r.get("name") == name]
        if len(candidates) != 1:
            return None
        i, row = candidates[0]
        port = _output(run, i, fmt, "artifact")
        if run.archived and fmt == "json":
            if row.get("suffix") != ".json" or not row.get("record"):
                return None
        elif (
            not port
            or port["name"] != name
            or (not run.archived and port["semantics"].get("role") != role)
        ):
            return None
        matches.append(row)
    return matches[0], matches[1]


def supported(run: Run, index: int) -> bool:
    return _bindings(run, index) is not None


def resolve(settings: Settings, run: Run, index: int) -> tuple[list[Payload], dict[str, bytes]]:
    try:
        bindings = _bindings(run, index)
        if not bindings or _fingerprint(run.snapshot) != run.fingerprint:
            raise ValueError
        mapping, archive = (ArtifactRecord(**r["record"]) for r in bindings)
        if mapping.size > 4 * 1024**2:
            raise ValueError
        obj = _Mapping.model_validate(
            json.loads(_content(settings, mapping).decode("utf8"), object_pairs_hook=_unique)
        )
        _check_lineage(run, obj)
        rows = obj.representatives
        ordered = sorted(rows, key=lambda row: row.source_frame)
        digests = {row.member: row.sha256 for row in rows}
        if (
            any(a.time_ns >= b.time_ns for a, b in pairwise(ordered))
            or not obj.source_atoms
            or not obj.cluster_atoms
            or any(
                len(set(a)) != len(a)
                for a in (obj.source_atoms, obj.cluster_atoms, obj.ligand_source_atoms)
            )
            or len(digests) != len(rows)
            or len({row.source_frame for row in rows}) != len(rows)
            or any(row.rank != i for i, row in enumerate(rows, 1))
            or any(a.population < b.population for a, b in pairwise(rows))
            or obj.ligand_source_frame
            != (rows[0].source_frame if obj.ligand_source_atoms else None)
        ):
            raise ValueError
        files = structure_bundle(settings, _content(settings, archive), digests)
        primary = ArtifactRecord(**run.rows[index]["record"])
        if files[rows[0].member] != _content(settings, primary):
            raise ValueError
        for body in files.values():
            atoms = models = 0
            for line in io.BytesIO(body):
                models += line.startswith(b"MODEL ")
                atoms += line.startswith((b"ATOM  ", b"HETATM"))
            if models > 1 or atoms != len(obj.source_atoms):
                raise ValueError
        return [row.model_dump() for row in rows], files
    except (
        AttributeError,
        KeyError,
        IndexError,
        TypeError,
        ValueError,
        OverflowError,
        RecursionError,
        zipfile.BadZipFile,
        zlib.error,
        OSError,
        EOFError,
        NotImplementedError,
    ):
        raise HostError("invalid_representative_bundle") from None


def preview(session: Session, settings: Settings, run: Run, index: int, rank: int) -> Payload:
    rows, files = resolve(settings, run, index)
    if not 1 <= rank <= len(rows):
        raise HostError("unknown_representative")
    return preview_pdb_bytes(session, settings, files[rows[rank - 1]["member"]])
