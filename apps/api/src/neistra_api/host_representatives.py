"""Read-only, run-scoped linkage of ranked PDBs to reported source frames."""

import io
import json
import zipfile
import zlib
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


def _unique(pairs: list[tuple[str, object]]) -> Payload:
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError
    return result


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
