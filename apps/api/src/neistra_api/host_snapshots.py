"""Read-only capture of one reviewed workspace structure as a verified PDB or ordered SDF record."""

from __future__ import annotations

import hashlib
import math
from dataclasses import dataclass
from typing import Annotated, Literal

from neistra_core.adapters.ligand import SdfAdapter
from neistra_core.export_policy import ExportInput, export_entry
from neistra_core.molecular import MolecularWarning, NormalizedStructureV1
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .import_export import ImportExportService, UploadPayload, prepare_uploads
from .models import Project, StructureEntry
from .project_service import (
    EntryNotFoundError,
    InvalidProjectOperationError,
    ProjectNotFoundError,
    RevisionConflictError,
)
from .settings import Settings

Identifier = Annotated[str, Field(min_length=1, max_length=36)]


class EntryBinding(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)
    entry_id: Identifier
    artifact_id: Identifier


@dataclass(frozen=True, slots=True)
class MolecularSnapshot:
    """Ordinal is zero-based within the role. Atom IDs follow file atom order."""

    project_id: str
    revision: int
    role: str
    ordinal: int
    entry_id: str
    artifact_id: str
    artifact_sha256: str
    original_artifact_id: str | None
    original_sha256: str | None
    original_record_index: int
    atom_ids: tuple[int, ...]
    data: bytes
    sha256: str
    warnings: tuple[MolecularWarning, ...]
    original_filename: str | None = None


def _verify_mapping(
    source: NormalizedStructureV1, record: NormalizedStructureV1
) -> tuple[MolecularWarning, ...]:
    if len(source.atoms) != len(record.atoms) or len(source.bonds) != len(record.bonds):
        raise InvalidProjectOperationError("The SDF atom or bond count changed.")
    inferred = False
    for before, after, xyz in zip(
        source.atoms, record.atoms, source.active_coordinates, strict=True
    ):
        if before.element != after.element or (
            before.formal_charge is not None and before.formal_charge != after.formal_charge
        ):
            raise InvalidProjectOperationError("The SDF atom identity or formal charge changed.")
        # V2000 coordinates have four decimal places in Angstroms.
        if not all(
            math.isclose(x, y, abs_tol=0.000050001, rel_tol=0)
            for x, y in zip(xyz, after.coordinates, strict=True)
        ):
            raise InvalidProjectOperationError("The SDF coordinates changed beyond file precision.")
        if before.stereo and before.stereo != after.stereo:
            raise InvalidProjectOperationError("The SDF atom stereochemistry changed.")
        inferred |= bool(after.stereo and not before.stereo)
    ids = {atom.id: source.atoms[i].id for i, atom in enumerate(record.atoms)}
    bonds = {frozenset((ids[b.atom_1_id], ids[b.atom_2_id])): b for b in record.bonds}
    for bond in source.bonds:
        observed = bonds.get(frozenset((bond.atom_1_id, bond.atom_2_id)))
        if observed is None:
            raise InvalidProjectOperationError("The SDF connectivity changed.")
        if (
            bond.order is not None
            and not (bond.aromatic or observed.aromatic)
            and (observed.order != bond.order)
        ):
            raise InvalidProjectOperationError("The SDF bond order changed.")
        if bond.stereo not in (None, "NONE") and bond.stereo != observed.stereo:
            raise InvalidProjectOperationError("The SDF bond stereochemistry changed.")
        inferred |= observed.stereo not in (None, "NONE") and bond.stereo in (None, "NONE")
    if not inferred:
        return ()
    return (
        MolecularWarning(
            code="sdf_stereo_inferred",
            message="SDF coordinates imply stereochemistry absent from the current model.",
            operation="export:sdf",
            field="stereochemistry",
            blocking=True,
        ),
    )


def _check_revision(session: Session, project_id: str, expected: int) -> None:
    actual = session.scalar(select(Project.revision).where(Project.id == project_id))
    if actual is None:
        raise ProjectNotFoundError(project_id)
    if actual != expected:
        raise RevisionConflictError(actual)


def _verified_pdb(settings: Settings, entry: StructureEntry, item: ExportInput) -> bytes:
    """Reproduce the authoritative import before using original PDB bytes."""
    source = item.structure
    if (
        item.load_original is None
        or entry.source_format != "pdb"
        or source.source.format != "pdb"
        or source.source.record_index != 0
        or source.source.model_count != 1
        or not entry.original_filename
        or entry.original_filename != source.source.filename
    ):
        raise InvalidProjectOperationError("Choose an unchanged single-model PDB or upload a file.")
    data = item.load_original()
    # Rewriting via the PDB exporter can change serials or omit original records.
    # Never use the original if even one coordinate, residue or graph detail changed.
    prepared = prepare_uploads(settings, [UploadPayload(entry.original_filename, data)])[0]
    atom_lines = [line for line in data.splitlines() if line.startswith((b"ATOM  ", b"HETATM"))]
    serials = [line[6:11].strip() for line in atom_lines]
    if (
        prepared.source_format != "pdb"
        or prepared.structures != (source,)
        or not serials
        or len(serials) != len(source.atoms)
        or len(set(serials)) != len(serials)
        or len({line[12:27] for line in atom_lines}) != len(serials)
        or any(
            serial != str(atom.source_index + 1).encode("ascii") or atom.coordinates != xyz
            for serial, atom, xyz in zip(
                serials, source.atoms, source.active_coordinates, strict=True
            )
        )
    ):
        raise InvalidProjectOperationError("The original PDB no longer matches. Upload a file.")
    return data


def capture_molecular_snapshot(
    session: Session,
    settings: Settings,
    *,
    project_id: str,
    expected_revision: int,
    binding: EntryBinding,
    role: str,
    ordinal: int,
    file_format: Literal["sdf", "pdb"] = "sdf",
) -> MolecularSnapshot:
    """Capture without publishing. Recheck revision and blocking warnings at job admission."""
    if not role.strip() or type(ordinal) is not int or ordinal < 0:
        raise InvalidProjectOperationError("Expected a role and nonnegative input ordinal.")
    _check_revision(session, project_id, expected_revision)
    entry = session.scalar(
        select(StructureEntry)
        .where(StructureEntry.project_id == project_id, StructureEntry.id == binding.entry_id)
        .execution_options(populate_existing=True)
    )
    if entry is None:
        raise EntryNotFoundError(binding.entry_id)
    if entry.current_artifact_id != binding.artifact_id:
        raise InvalidProjectOperationError(
            "The selected structure changed. Review this input again."
        )

    service = ImportExportService(session, settings)
    item = service._export_input(entry)
    source = item.structure
    if entry.atom_ids != [atom.id for atom in source.atoms]:
        raise InvalidProjectOperationError("The current entry atom mapping is inconsistent.")
    if len(source.conformers) != 1:
        raise InvalidProjectOperationError("Choose a single conformer for this input.")
    if source.source.facts.get("missing_coordinates") or any(
        w.code == "missing_coordinates" for w in source.warnings
    ):
        raise InvalidProjectOperationError("Generate coordinates before binding this structure.")

    warnings = tuple(source.warnings)
    if file_format == "pdb":
        data = _verified_pdb(settings, entry, item)
    else:
        adapter = SdfAdapter()
        exported = export_entry(item, adapter, "input")
        if len(exported.data) > settings.max_structure_file_bytes:
            raise InvalidProjectOperationError("The SDF input exceeds the configured file limit.")
        records = adapter.parse(exported.data, "input.sdf").structures
        if len(records) != 1:
            raise InvalidProjectOperationError("Expected one SDF record for this input.")
        mapping_warnings = _verify_mapping(source, records[0])
        data = exported.data
        warnings = (*warnings, *exported.warnings, *mapping_warnings)
    current = service.artifacts.get(binding.artifact_id)
    original = (
        service.artifacts.get(entry.original_artifact_id) if entry.original_artifact_id else None
    )
    _check_revision(session, project_id, expected_revision)
    return MolecularSnapshot(
        project_id=project_id,
        revision=expected_revision,
        role=role,
        ordinal=ordinal,
        entry_id=entry.id,
        artifact_id=current.id,
        artifact_sha256=current.sha256,
        original_artifact_id=entry.original_artifact_id,
        original_sha256=original.sha256 if original else None,
        original_record_index=source.source.record_index,
        atom_ids=tuple(a.id for a in source.atoms),
        data=data,
        sha256=hashlib.sha256(data).hexdigest(),
        warnings=warnings,
        original_filename=entry.original_filename,
    )
