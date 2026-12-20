from __future__ import annotations

import hashlib
from dataclasses import dataclass
from math import isfinite
from typing import Any

from rdkit import Chem
from scipy.spatial import cKDTree  # type: ignore[import-untyped]

from neistra_core.adapters.rdkit_common import normalized_to_mol
from neistra_core.hydrogen_protection import protection_annotation, protection_facts
from neistra_core.jobs import InputArtifact
from neistra_core.minimization.contracts import (
    CalculationError,
    CapturedInput,
    MinimizationParameters,
)
from neistra_core.minimization.preparation import check_unknown_choices, prepare_organic
from neistra_core.molecular import NormalizedStructureV1


@dataclass(frozen=True)
class IsolatedInput:
    entry_id: str
    structure: NormalizedStructureV1
    molecule: Any
    movable_indices: tuple[int, ...]
    interpretation: str | None = None
    inferred_sites: tuple[tuple[int, ...], tuple[int, ...]] = ((), ())


def recovered_identity(
    source: NormalizedStructureV1, capture: CapturedInput
) -> NormalizedStructureV1:
    proof = capture.identity_recovery
    if proof is None:
        return source
    try:
        existing = protection_facts(source)
    except ValueError as error:
        raise CalculationError(
            "identity_metadata", str(error), entry_id=capture.entry_id
        ) from error
    atoms = {a.id: a for a in source.atoms}
    for fact in proof.atoms:
        if (
            fact.atom_id in existing
            or fact.atom_id not in atoms
            or not fact.matches(atoms[fact.atom_id])
        ):
            raise CalculationError(
                "identity_recovery_invalid",
                "Recovered original identity does not match a missing captured atom",
                entry_id=capture.entry_id,
                atom_ids=(fact.atom_id,),
            )
    return source.model_copy(
        update={
            "annotations": [
                *source.annotations,
                protection_annotation(proof.atoms, "original_recovery"),
            ]
        }
    )


def connected_atoms(structure: NormalizedStructureV1, seeds: set[int]) -> set[int]:
    adjacency: dict[int, list[int]] = {a.id: [] for a in structure.atoms}
    for bond in structure.bonds:
        adjacency[bond.atom_1_id].append(bond.atom_2_id)
        adjacency[bond.atom_2_id].append(bond.atom_1_id)
    if not seeds <= adjacency.keys():
        raise CalculationError("atom_missing", "A captured movable atom is missing")
    reached, pending = set(seeds), list(seeds)
    while pending:
        for neighbor in adjacency[pending.pop()]:
            if neighbor not in reached:
                reached.add(neighbor)
                pending.append(neighbor)
    return reached


def isolated_preflight(
    parameters: MinimizationParameters,
    inputs: tuple[InputArtifact, ...],
) -> IsolatedInput:
    if len(inputs) != 1 or len(parameters.captured_inputs) != 1:
        raise CalculationError("isolated_scope", "Isolated mode requires one complete molecule")
    item, capture = inputs[0], parameters.captured_inputs[0]
    if (item.entry_id, item.artifact_id, item.sha256) != (
        capture.entry_id,
        capture.artifact_id,
        capture.sha256,
    ) or hashlib.sha256(item.data).hexdigest() != capture.sha256:
        raise CalculationError("capture_mismatch", "Input does not match the immutable capture")
    try:
        source = NormalizedStructureV1.from_bytes(item.data)
    except ValueError as error:
        raise CalculationError(
            "input_invalid", "Captured molecular data is structurally invalid"
        ) from error
    if source.active_conformer_id != capture.conformer_id:
        raise CalculationError("conformer_mismatch", "Capture must name the active conformer")
    source = recovered_identity(source, capture)
    selected = {r.atom_id for r in parameters.selection.atoms if r.structure_id == item.entry_id}
    members = connected_atoms(source, selected)
    if members != set(capture.atom_ids):
        raise CalculationError(
            "incomplete_context",
            "Capture the complete covalent molecule; unselected atoms stay fixed",
        )
    # One connected component, not several molecules with unspecified interactions.
    if connected_atoms(source, {min(members)}) != members:
        raise CalculationError("isolated_scope", "Select atoms in one connected molecule")
    indices = [i for i, atom in enumerate(source.atoms) if atom.id in members]
    coordinates = [source.active_coordinates[i] for i in indices]
    structure = source.model_copy(
        update={
            "atoms": [source.atoms[i] for i in indices],
            "bonds": [b for b in source.bonds if b.atom_1_id in members],
            "conformers": [
                next(c for c in source.conformers if c.id == capture.conformer_id).model_copy(
                    update={"coordinates": coordinates}
                )
            ],
        }
    )
    return organic_preflight(item.entry_id, structure, selected, source=source)


def organic_preflight(
    entry_id: str,
    structure: NormalizedStructureV1,
    selected: set[int],
    *,
    source: NormalizedStructureV1 | None = None,
) -> IsolatedInput:
    try:
        validate_coordinates_and_identity(structure)
    except CalculationError as error:
        error.entry_id = entry_id
        raise
    if len(structure.atoms) > 1024 or sum(a.element != "H" for a in structure.atoms) > 256:
        raise CalculationError(
            "molecule_limit", "Organic molecule exceeds 256 heavy / 1024 total atoms"
        )
    if (
        any(
            a.element not in {"H", "C", "N", "O", "F", "P", "S", "Cl", "Br", "I"}
            for a in structure.atoms
        )
        or not any(a.element == "C" for a in structure.atoms)
        or any(r.component_type == "ion" for r in structure.residues)
    ):
        raise CalculationError(
            "unsupported_element",
            "The GAFF path requires an ordinary closed-shell organic molecule containing carbon; "
            "inorganic ions are unsupported and water requires the qualified explicit-water path",
        )
    members = {a.id for a in structure.atoms}
    raw = structure if source is None else source
    check_unknown_choices(raw, members, entry_id)
    inferred_sites = (
        tuple(a.id for a in structure.atoms if a.formal_charge is None),
        tuple(b.id for b in structure.bonds if b.order is None),
    )
    structure, note, coordination = prepare_organic(raw, structure, members)
    unknown = {a.id for a in structure.atoms if a.formal_charge is None}
    for bond in structure.bonds:
        if (
            bond.order not in {1.0, 1.5, 2.0, 3.0}
            or bond.aromatic != (bond.order == 1.5)
            or bond.id in coordination
        ):
            unknown.update((bond.atom_1_id, bond.atom_2_id))
    if unknown:
        sites = tuple(sorted(unknown)[:12])
        raise CalculationError(
            "chemistry_unknown",
            f"Check ligand charge, order or coordination at atoms {sites}.",
            entry_id=entry_id,
            atom_ids=sites,
        )
    try:
        if any(
            a.stereo and a.stereo not in {"TETRAHEDRAL_CW", "TETRAHEDRAL_CCW"}
            for a in structure.atoms
        ):
            raise CalculationError(
                "unsupported_stereo", "This atom stereo encoding is not qualified for minimization"
            )
        molecule = normalized_to_mol(structure)
        Chem.SanitizeMol(molecule)
        for atom, native in zip(structure.atoms, molecule.GetAtoms(), strict=True):
            if native.GetFormalCharge() != atom.formal_charge:
                raise CalculationError(
                    "invalid_chemistry",
                    f"Sanitization changed charge at atom {atom.id}. Check bond orders.",
                    entry_id=entry_id,
                    atom_ids=(atom.id,),
                )
        if any(a.GetNumRadicalElectrons() for a in molecule.GetAtoms()):
            raise CalculationError(
                "radical_unsupported", "Radicals are unsupported by this profile"
            )
        missing = tuple(
            a.id
            for a, native in zip(structure.atoms, molecule.GetAtoms(), strict=True)
            if native.GetNumImplicitHs()
        )[:12]
        if missing or Chem.AddHs(molecule).GetNumAtoms() != molecule.GetNumAtoms():
            raise CalculationError(
                "hydrogens_missing",
                f"Complete explicit hydrogens at atoms {missing} before minimization.",
                entry_id=entry_id,
                atom_ids=missing,
            )
    except CalculationError:
        raise
    except (ValueError, RuntimeError) as error:
        raise CalculationError(
            "invalid_chemistry", f"Cannot parameterize current chemistry: {error}"
        ) from error
    validate_separation(structure.active_coordinates)
    return IsolatedInput(
        entry_id,
        structure,
        molecule,
        tuple(i for i, a in enumerate(structure.atoms) if a.id in selected),
        note,
        inferred_sites,
    )


def validate_coordinates_and_identity(structure: NormalizedStructureV1) -> None:
    pairs = [frozenset((b.atom_1_id, b.atom_2_id)) for b in structure.bonds]
    if len(set(pairs)) != len(pairs):
        raise CalculationError("duplicate_bonds", "Resolve duplicate canonical bond pairs")
    if any(a.alternate_location for a in structure.atoms):
        raise CalculationError(
            "alternate_sites", "Resolve alternate sites explicitly before minimization"
        )
    coordinates = structure.active_coordinates
    if any(not isfinite(v) for point in coordinates for v in point):
        raise CalculationError("invalid_coordinates", "Coordinates must be finite")
    if any(a.coordinates != point for a, point in zip(structure.atoms, coordinates, strict=True)):
        raise CalculationError(
            "coordinate_mismatch", "Atom rows must match the captured active conformer"
        )
    try:
        facts = protection_facts(structure)
    except ValueError as error:
        raise CalculationError(
            "identity_uncertain", f"Malformed or conflicting atom identity evidence: {error}"
        ) from error
    for atom in structure.atoms:
        fact = facts.get(atom.id)
        reason = (
            "missing evidence"
            if fact is None
            else "evidence does not match current element/source identity"
            if not fact.matches(atom)
            else "isotope/radical identity is unknown or unsupported"
            if not fact.ordinary
            else None
        )
        if reason:
            raise CalculationError(
                "identity_uncertain",
                f"Atom {atom.id} ({atom.name}, residue {atom.residue_id}): {reason}; "
                "ordinary isotope/radical identity must be established from verified "
                "source or authored atoms, not inferred from coordinates",
                atom_ids=(atom.id,),
                residue_id=atom.residue_id,
            )


def validate_separation(coordinates: list[tuple[float, float, float]]) -> None:
    """Refuse singular starts before expensive native setup, with bounded memory."""
    if len(coordinates) > 1 and any(
        row[1] < 1e-6 for row in cKDTree(coordinates).query(coordinates, k=2)[0]
    ):
        raise CalculationError(
            "singular_geometry", "Coincident atoms require explicit coordinate repair"
        )
