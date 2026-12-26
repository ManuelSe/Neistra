from __future__ import annotations

from dataclasses import dataclass, replace
from math import cos, isfinite, radians, remainder, sin
from typing import Any, Literal, Protocol

import numpy as np
from rdkit import Chem
from rdkit.Chem import AllChem

from neistra_core.adapters.rdkit_common import normalized_to_mol
from neistra_core.chemistry_intent import record_editor_choices
from neistra_core.editing.reconciliation import update_hydrogen_intent
from neistra_core.hydrogen_protection import authored_protection, protection_facts
from neistra_core.minimization.geometry import geometry_stereo, stereo_intent_issue
from neistra_core.modeling_metadata import (
    InvalidModelingMetadata,
    modeling_metadata,
    update_bond_exclusions,
)
from neistra_core.molecular import (
    Atom,
    Bond,
    Conformer,
    InferenceRecord,
    MolecularWarning,
    NormalizedStructureV1,
)
from neistra_core.retained_chemistry import prune_evidence

ForceFieldName = Literal["auto", "mmff", "uff"]
all_chem: Any = AllChem


class InvalidLigandEditError(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class ForceFieldReport:
    force_field: Literal["MMFF", "UFF"]
    converged: bool
    iterations: int


@dataclass(frozen=True, slots=True)
class EditResult:
    structure: NormalizedStructureV1
    warnings: tuple[MolecularWarning, ...] = ()
    created_atom_ids: tuple[int, ...] = ()
    created_bond_ids: tuple[int, ...] = ()
    deleted_atom_ids: tuple[int, ...] = ()
    deleted_bond_ids: tuple[int, ...] = ()
    changed_atom_ids: tuple[int, ...] = ()
    force_field: ForceFieldReport | None = None


@dataclass(frozen=True)
class BondRotationPlan:
    axis_atom_ids: tuple[int, int]
    moving_endpoint_id: int
    rotating_atom_ids: tuple[int, ...]
    fixed_atom_ids: tuple[int, ...]
    angle_degrees: float


class MolecularEditor(Protocol):
    def add_atom(
        self,
        structure: NormalizedStructureV1,
        *,
        atom_id: int,
        element: str,
        formal_charge: int,
        coordinates: tuple[float, float, float],
    ) -> EditResult: ...


def _warning(
    code: str,
    message: str,
    operation: str,
    field: str,
    *,
    severity: Literal["info", "warning", "error"] = "warning",
) -> MolecularWarning:
    return MolecularWarning(
        code=code,
        message=message,
        operation=operation,
        field=field,
        severity=severity,
    )


def has_observed_coordinates(structure: NormalizedStructureV1) -> bool:
    """Read source coordinate availability independently of numeric validation."""
    return structure.source.facts.get("missing_coordinates") is not True and not any(
        warning.code == "missing_coordinates" for warning in structure.warnings
    )


class StructureValidator:
    def validate(
        self, structure: NormalizedStructureV1, operation: str
    ) -> tuple[MolecularWarning, ...]:
        if structure.structure_type != "ligand":
            raise InvalidLigandEditError("Ligand editing requires a ligand entry")
        try:
            modeling_metadata(structure)
        except InvalidModelingMetadata as error:
            raise InvalidLigandEditError(str(error)) from error
        mol = normalized_to_mol(structure)
        try:
            Chem.SanitizeMol(mol)
        except (ValueError, RuntimeError) as error:
            raise InvalidLigandEditError(
                f"Invalid valence or aromaticity after {operation}: {error}"
            ) from error
        warnings: list[MolecularWarning] = []
        coordinates = np.asarray(structure.active_coordinates, dtype=np.float64)
        if not np.all(np.isfinite(coordinates)):
            raise InvalidLigandEditError("Ligand coordinates must be finite")
        if len(coordinates) > 1 and has_observed_coordinates(structure):
            distances = np.linalg.norm(
                coordinates[:, np.newaxis, :] - coordinates[np.newaxis, :, :],
                axis=2,
            )
            np.fill_diagonal(distances, np.inf)
            if float(np.min(distances)) < 0.4:
                warnings.append(
                    _warning(
                        "severe_atomic_clash",
                        "Two atoms are closer than 0.4 angstrom after this edit.",
                        operation,
                        "coordinates",
                    )
                )
        return tuple(warnings)

    @staticmethod
    def stereochemistry(structure: NormalizedStructureV1) -> dict[int, str]:
        try:
            modeling_metadata(structure)
        except InvalidModelingMetadata as error:
            raise InvalidLigandEditError(str(error)) from error
        mol = normalized_to_mol(structure)
        Chem.SanitizeMol(mol)
        Chem.AssignStereochemistry(mol, cleanIt=True, force=True)
        result: dict[int, str] = {}
        for atom, normalized_atom in zip(mol.GetAtoms(), structure.atoms, strict=True):
            if atom.HasProp("_CIPCode"):
                result[normalized_atom.id] = atom.GetProp("_CIPCode")
        return result

    def stereo_warnings(
        self,
        before: NormalizedStructureV1,
        after: NormalizedStructureV1,
        operation: str,
    ) -> tuple[MolecularWarning, ...]:
        before_stereo = self.stereochemistry(before)
        after_stereo = self.stereochemistry(after)
        common = set(before_stereo) & set(after_stereo)
        changed = sorted(
            atom_id for atom_id in common if before_stereo[atom_id] != after_stereo[atom_id]
        )
        lost = sorted(set(before_stereo) - set(after_stereo))
        gained = sorted(set(after_stereo) - set(before_stereo))
        if not (changed or lost or gained):
            return ()
        details = []
        if changed:
            details.append(f"changed centers {changed}")
        if lost:
            details.append(f"lost centers {lost}")
        if gained:
            details.append(f"new centers {gained}")
        return (
            _warning(
                "stereochemistry_changed",
                "Stereochemistry changed: " + "; ".join(details) + ".",
                operation,
                "stereochemistry",
            ),
        )


class RdkitLigandEditor:
    def __init__(self, validator: StructureValidator | None = None) -> None:
        self.validator = validator or StructureValidator()

    def add_atom(
        self,
        structure: NormalizedStructureV1,
        *,
        atom_id: int,
        element: str,
        formal_charge: int = 0,
        coordinates: tuple[float, float, float],
    ) -> EditResult:
        self._validate_new_id(structure, atom_id, is_atom=True)
        if not all(isfinite(value) for value in coordinates):
            raise InvalidLigandEditError("New atom coordinates must be finite")
        try:
            rd_atom = Chem.Atom(element)
        except RuntimeError as error:
            raise InvalidLigandEditError(f"Unknown chemical element: {element}") from error
        rd_atom.SetFormalCharge(formal_charge)
        rd_atom.SetIntProp("_NeistraAtomId", atom_id)
        mol = Chem.RWMol(normalized_to_mol(structure))
        index = int(mol.AddAtom(rd_atom))
        edited = mol.GetMol()
        for conformer in edited.GetConformers():
            conformer.SetAtomPosition(index, coordinates)
        return self._finish(
            structure,
            edited,
            "atom.add",
            created_atom_ids=(atom_id,),
        )

    def delete_atoms(
        self, structure: NormalizedStructureV1, atom_ids: list[int]
    ) -> EditResult:
        selected = self._atom_indices(structure, atom_ids)
        if len(selected) == len(structure.atoms):
            raise InvalidLigandEditError("A ligand edit cannot delete every atom")
        deleted_bonds = tuple(
            bond.id
            for bond in structure.bonds
            if bond.atom_1_id in atom_ids or bond.atom_2_id in atom_ids
        )
        mol = Chem.RWMol(normalized_to_mol(structure))
        for index in sorted(selected.values(), reverse=True):
            mol.RemoveAtom(index)
        return self._finish(
            structure,
            mol.GetMol(),
            "atom.delete",
            deleted_atom_ids=tuple(sorted(atom_ids)),
            deleted_bond_ids=deleted_bonds,
        )

    def add_bond(
        self,
        structure: NormalizedStructureV1,
        *,
        bond_id: int,
        atom_1_id: int,
        atom_2_id: int,
        order: float,
    ) -> EditResult:
        self._validate_new_id(structure, bond_id, is_atom=False)
        indices = self._atom_indices(structure, [atom_1_id, atom_2_id])
        if atom_1_id == atom_2_id:
            raise InvalidLigandEditError("Bond endpoints must differ")
        mol = Chem.RWMol(normalized_to_mol(structure))
        first, second = indices[atom_1_id], indices[atom_2_id]
        if mol.GetBondBetweenAtoms(first, second) is not None:
            raise InvalidLigandEditError("A bond already exists between those atoms")
        mol.AddBond(first, second, self._bond_type(order))
        bond = mol.GetBondBetweenAtoms(first, second)
        bond.SetIntProp("_NeistraBondId", bond_id)
        return self._finish(
            structure,
            mol.GetMol(),
            "bond.add",
            created_bond_ids=(bond_id,),
        )

    def delete_bond(self, structure: NormalizedStructureV1, bond_id: int) -> EditResult:
        bond = self._bond(structure, bond_id)
        indices = self._atom_indices(structure, [bond.atom_1_id, bond.atom_2_id])
        mol = Chem.RWMol(normalized_to_mol(structure))
        mol.RemoveBond(indices[bond.atom_1_id], indices[bond.atom_2_id])
        return self._finish(
            structure,
            mol.GetMol(),
            "bond.delete",
            deleted_bond_ids=(bond_id,),
        )

    def change_bond_order(
        self, structure: NormalizedStructureV1, bond_id: int, order: float
    ) -> EditResult:
        bond = self._bond(structure, bond_id)
        indices = self._atom_indices(structure, [bond.atom_1_id, bond.atom_2_id])
        mol = Chem.RWMol(normalized_to_mol(structure))
        rd_bond = mol.GetBondBetweenAtoms(indices[bond.atom_1_id], indices[bond.atom_2_id])
        rd_bond.SetBondType(self._bond_type(order))
        rd_bond.SetIsAromatic(order == 1.5)
        return self._finish(structure, mol.GetMol(), "bond.order", assigned_bond_id=bond_id)

    def change_element(
        self, structure: NormalizedStructureV1, atom_id: int, element: str
    ) -> EditResult:
        index = self._atom_indices(structure, [atom_id])[atom_id]
        try:
            atomic_number = Chem.GetPeriodicTable().GetAtomicNumber(element)
        except RuntimeError as error:
            raise InvalidLigandEditError(f"Unknown chemical element: {element}") from error
        mol = Chem.RWMol(normalized_to_mol(structure))
        mol.GetAtomWithIdx(index).SetAtomicNum(atomic_number)
        return self._finish(
            structure,
            mol.GetMol(),
            "atom.element",
            changed_atom_ids=(atom_id,),
        )

    def change_formal_charge(
        self, structure: NormalizedStructureV1, atom_id: int, formal_charge: int
    ) -> EditResult:
        index = self._atom_indices(structure, [atom_id])[atom_id]
        mol = Chem.RWMol(normalized_to_mol(structure))
        mol.GetAtomWithIdx(index).SetFormalCharge(formal_charge)
        return self._finish(
            structure,
            mol.GetMol(),
            "atom.charge",
            changed_atom_ids=(atom_id,),
        )

    def add_hydrogens(
        self,
        structure: NormalizedStructureV1,
        *,
        next_atom_id: int,
        next_bond_id: int,
        atom_ids: list[int] | None = None,
    ) -> EditResult:
        requested = (
            [atom.id for atom in structure.atoms if atom.element != "H"]
            if atom_ids is None else atom_ids
        )
        indices = self._atom_indices(structure, requested)
        place_coordinates = has_observed_coordinates(structure)
        mol = self.qualified_chemistry_mol(structure, "Hydrogen addition")
        if place_coordinates:
            self._check_stereo_conformers(structure, mol)
        before_count = mol.GetNumAtoms()
        before_bonds = mol.GetNumBonds()
        edited = Chem.AddHs(
            mol,
            addCoords=place_coordinates,
            onlyOnAtoms=[indices[atom_id] for atom_id in requested],
        )
        created_atom_ids = tuple(
            range(next_atom_id, next_atom_id + edited.GetNumAtoms() - before_count)
        )
        created_bond_ids = tuple(
            range(next_bond_id, next_bond_id + edited.GetNumBonds() - before_bonds)
        )
        for atom, stable_id in zip(
            list(edited.GetAtoms())[before_count:], created_atom_ids, strict=True
        ):
            atom.SetIntProp("_NeistraAtomId", stable_id)
        original_bond_count = len(structure.bonds)
        for bond, stable_id in zip(
            list(edited.GetBonds())[original_bond_count:], created_bond_ids, strict=True
        ):
            bond.SetIntProp("_NeistraBondId", stable_id)
        if not created_atom_ids:
            raise InvalidLigandEditError("The selected atoms do not need additional hydrogens")
        inference = InferenceRecord(
            code="hydrogens_added",
            message="RDKit inferred explicit hydrogens from sanitized valence.",
            atom_ids=list(created_atom_ids),
            bond_ids=list(created_bond_ids),
        )
        generated = self._from_mol(structure, edited, inference, (), None)
        # AddHs can reinterpret stereo and renumber frames in a disposable
        # projection. Only the generated atoms and bonds belong in this edit.
        missing_positions = [(0.0, 0.0, 0.0)] * len(created_atom_ids)
        conformers = []
        for original, working in zip(structure.conformers, generated.conformers, strict=True):
            positions = (
                working.coordinates[before_count:] if place_coordinates else missing_positions
            )
            if place_coordinates and not all(
                isfinite(value) for point in positions for value in point
            ):
                raise InvalidLigandEditError(
                    "Hydrogen addition produced nonfinite coordinates in "
                    f"conformer {original.id}. No change was saved."
                )
            conformers.append(original.model_copy(update={
                "coordinates": [*original.coordinates, *positions],
            }))
        active = next(c.coordinates for c in conformers if c.id == structure.active_conformer_id)
        atoms = [
            atom.model_copy(update={
                "coordinates": active[index],
                "inferred_fields": ["element", "coordinates"] if place_coordinates else ["element"],
            })
            for index, atom in enumerate(generated.atoms[before_count:], before_count)
        ]
        generated_ids = set(created_bond_ids)
        bonds = [bond for bond in generated.bonds if bond.id in generated_ids]
        after = structure.model_copy(update={
            "atoms": [*structure.atoms, *atoms],
            "bonds": [*structure.bonds, *bonds],
            "conformers": conformers,
            "metadata": generated.metadata,
            "annotations": generated.annotations,
            "inferences": generated.inferences,
        })
        after = prune_evidence(update_hydrogen_intent(structure, after))
        if place_coordinates:
            self._check_stereo_conformers(after, edited)
        warnings = self.validator.validate(after, "hydrogen.add")
        if not place_coordinates:
            warnings = (*warnings, _warning(
                "missing_coordinates",
                "Explicit hydrogens were added. Positions remain unavailable for this source.",
                "hydrogen.add",
                "coordinates",
            ))
        return EditResult(
            structure=self._with_warnings(after, warnings),
            warnings=warnings,
            created_atom_ids=created_atom_ids,
            created_bond_ids=created_bond_ids,
        )

    def remove_hydrogens(
        self,
        structure: NormalizedStructureV1,
        atom_ids: list[int] | None = None,
    ) -> EditResult:
        if structure.structure_type != "ligand":
            raise InvalidLigandEditError("Ligand editing requires a ligand entry")
        hydrogens = [
            atom.id
            for atom in structure.atoms
            if atom.element == "H" and (atom_ids is None or atom.id in atom_ids)
        ]
        if not hydrogens:
            raise InvalidLigandEditError("No explicit hydrogens are selected for removal")
        if len(hydrogens) == len(structure.atoms):
            raise InvalidLigandEditError("A ligand edit cannot delete every atom")

        # Use the same authored deletion as the direct editor, with no automatic
        # H cascade. The direct editor also consumes this module's rotation code.
        from neistra_core.editing.model import DirectMolecularEditor, InvalidModelEdit, ModelDelete

        try:
            result = DirectMolecularEditor().edit(
                structure, hydrogens, ModelDelete(operation="atom.delete"),
                next_atom_id=max(atom.id for atom in structure.atoms) + 1,
                next_bond_id=max((bond.id for bond in structure.bonds), default=0) + 1,
            )
        except InvalidModelEdit as error:
            raise InvalidLigandEditError(str(error)) from error
        return self._restore_verified_removal_stereo(structure, result.edit)

    def _restore_verified_removal_stereo(
        self, before: NormalizedStructureV1, edit: EditResult
    ) -> EditResult:
        after = edit.structure
        if not has_observed_coordinates(before) or not any(
            warning.code == "model_stereo_unassigned" for warning in edit.warnings
        ):
            return edit
        removed_bond_ids = set(edit.deleted_bond_ids)
        changed_sites = {
            atom_id for bond in before.bonds if bond.id in removed_bond_ids
            for atom_id in (bond.atom_1_id, bond.atom_2_id)
        }
        # The axis and its immediate substituents must be outside the deletion.
        local_changes = changed_sites | {
            atom_id for bond in before.bonds
            if bond.atom_1_id in changed_sites or bond.atom_2_id in changed_sites
            for atom_id in (bond.atom_1_id, bond.atom_2_id)
        }
        remaining = {bond.id: bond for bond in after.bonds}
        verified = {
            bond.id: bond for bond in before.bonds
            if bond.stereo in {"E", "Z"}
            and bond.order == 2.0
            and bond.atom_1_id not in local_changes and bond.atom_2_id not in local_changes
            and remaining.get(bond.id) == bond.model_copy(update={"stereo": None})
        }
        if not verified:
            return edit

        try:
            for structure in (before, after):
                mol = self.qualified_chemistry_mol(structure, "Hydrogen removal")
                index_by_id = {
                    bond.id: len(structure.atoms) + index
                    for index, bond in enumerate(structure.bonds)
                }
                for frame in structure.conformers:
                    stereo = geometry_stereo(mol, np.asarray(frame.coordinates, dtype=np.float64))
                    verified = {
                        bond_id: bond for bond_id, bond in verified.items()
                        if stereo[index_by_id[bond_id]] == f"STEREO{bond.stereo}"
                    }
                    if not verified:
                        return edit
        except (ValueError, RuntimeError):
            return edit

        bonds = [verified.get(bond.id, bond) for bond in after.bonds]
        atom_stereo = {atom.id: atom.stereo for atom in after.atoms}
        bond_stereo = {bond.id: bond.stereo for bond in bonds}
        all_resolved = all(
            atom.stereo in {None, "NONE"} or atom_stereo.get(atom.id) == atom.stereo
            for atom in before.atoms
        ) and all(
            bond.stereo in {None, "NONE"} or bond_stereo.get(bond.id) == bond.stereo
            for bond in before.bonds
        )
        warnings = edit.warnings
        saved_warnings = after.warnings
        if all_resolved:
            warnings = tuple(
                warning for warning in warnings if warning.code != "model_stereo_unassigned"
            )
            saved_warnings = [
                warning for warning in saved_warnings
                if warning.code != "model_stereo_unassigned" or warning in before.warnings
            ]
        return replace(
            edit,
            structure=after.model_copy(update={"bonds": bonds, "warnings": saved_warnings}),
            warnings=warnings,
        )

    def _prepare_bond_rotation(
        self,
        structure: NormalizedStructureV1,
        *,
        bond_id: int,
        movable_atom_ids: list[int],
        angle_degrees: float,
    ) -> tuple[
        BondRotationPlan,
        list[tuple[Conformer, np.ndarray[Any, np.dtype[np.float64]]]],
        list[np.ndarray[Any, np.dtype[np.float64]]],
    ]:
        if not isfinite(angle_degrees):
            raise InvalidLigandEditError("Bond rotation angle must be finite")
        if structure.structure_type != "ligand":
            raise InvalidLigandEditError("Ligand editing requires a ligand entry")
        bond = self._bond(structure, bond_id)
        if bond.order != 1.0 or bond.aromatic:
            raise InvalidLigandEditError(
                "Only non-aromatic single bonds with known order can rotate"
            )
        self._require_observed_coordinates(structure, "Bond rotation")
        try:
            modeling_metadata(structure)
        except InvalidModelingMetadata as error:
            raise InvalidLigandEditError(str(error)) from error
        index_by_id = {atom.id: index for index, atom in enumerate(structure.atoms)}
        frames = []
        for conformer in structure.conformers:
            coordinates = np.asarray(conformer.coordinates, dtype=np.float64)
            finite = np.isfinite(coordinates).all(axis=1)
            if not finite.all():
                atom_id = structure.atoms[int(np.flatnonzero(~finite)[0])].id
                raise InvalidLigandEditError(
                    f"Conformer {conformer.id}, atom {atom_id} has nonfinite coordinates; "
                    "bond rotation made no change"
                )
            frames.append((conformer, coordinates))
        components = self._cut_components(structure, bond)
        if any(len(component) <= 1 for component in components):
            raise InvalidLigandEditError("Terminal bond rotation is ambiguous")
        movable = set(movable_atom_ids)
        if movable not in components:
            raise InvalidLigandEditError(
                "The movable selection must define exactly one side of the cut bond"
            )
        first, second = bond.atom_1_id, bond.atom_2_id
        if first in movable:
            fixed_id, moving_axis_id = second, first
        else:
            fixed_id, moving_axis_id = first, second
        angle_radians = radians(remainder(angle_degrees, 360.0))
        rotations = []
        for conformer, coordinates in frames:
            axis_start = coordinates[index_by_id[fixed_id]]
            axis_end = coordinates[index_by_id[moving_axis_id]]
            with np.errstate(over="ignore", invalid="ignore"):
                direction = axis_end - axis_start
                norm = float(np.linalg.norm(direction))
            if not isfinite(norm):
                raise InvalidLigandEditError(
                    f"Conformer {conformer.id}, bond {bond.id} has a nonfinite derived axis; "
                    "bond rotation made no change"
                )
            if norm < 1e-12:
                raise InvalidLigandEditError(
                    f"Conformer {conformer.id}: bond axis has coincident endpoints"
                )
            rotations.append(self._axis_rotation(direction / norm, angle_radians))
        rotated_ids = movable - {first, second}
        return (
            BondRotationPlan(
                axis_atom_ids=(fixed_id, moving_axis_id),
                moving_endpoint_id=moving_axis_id,
                rotating_atom_ids=tuple(sorted(rotated_ids)),
                fixed_atom_ids=tuple(sorted(index_by_id.keys() - rotated_ids)),
                angle_degrees=angle_degrees,
            ),
            frames,
            rotations,
        )

    def describe_bond_rotation(
        self,
        structure: NormalizedStructureV1,
        *,
        bond_id: int,
        moving_endpoint_id: int,
        angle_degrees: float,
    ) -> BondRotationPlan:
        """Qualify the existing method, including zero-angle setup, without an edit."""
        bond = self._bond(structure, bond_id)
        if moving_endpoint_id not in {bond.atom_1_id, bond.atom_2_id}:
            raise InvalidLigandEditError("The moving-side endpoint must belong to the current bond")
        sides = self._cut_components(structure, bond)
        moving = next(side for side in sides if moving_endpoint_id in side)
        plan, _, _ = self._prepare_bond_rotation(
            structure, bond_id=bond_id, movable_atom_ids=sorted(moving),
            angle_degrees=angle_degrees,
        )
        return plan

    def rotate_bond(
        self,
        structure: NormalizedStructureV1,
        *,
        bond_id: int,
        movable_atom_ids: list[int],
        angle_degrees: float,
    ) -> EditResult:
        if not isfinite(angle_degrees) or angle_degrees % 360 == 0:
            raise InvalidLigandEditError("Bond rotation angle must be finite and non-zero")
        plan, frames, rotations = self._prepare_bond_rotation(
            structure, bond_id=bond_id, movable_atom_ids=movable_atom_ids,
            angle_degrees=angle_degrees,
        )
        index_by_id = {atom.id: index for index, atom in enumerate(structure.atoms)}
        fixed_id = plan.axis_atom_ids[0]
        rotated_ids = set(plan.rotating_atom_ids)
        conformers: list[Conformer] = []
        for (conformer, coordinates), rotation in zip(frames, rotations, strict=True):
            conformer_start = coordinates[index_by_id[fixed_id]]
            for atom_id in rotated_ids:
                atom_index = index_by_id[atom_id]
                coordinates[atom_index] = (
                    rotation @ (coordinates[atom_index] - conformer_start)
                ) + conformer_start
            if not np.isfinite(coordinates).all():
                raise InvalidLigandEditError(
                    f"Conformer {conformer.id}: bond rotation produced nonfinite coordinates; "
                    "no change was saved"
                )
            conformers.append(
                conformer.model_copy(
                    update={
                        "coordinates": [
                            tuple(float(value) for value in point) for point in coordinates
                        ]
                    }
                )
            )
        active = next(
            item.coordinates
            for item in conformers
            if item.id == structure.active_conformer_id
        )
        atoms = [
            atom.model_copy(update={"coordinates": active[index]})
            if atom.id in rotated_ids else atom
            for index, atom in enumerate(structure.atoms)
        ]
        edited = structure.model_copy(update={"atoms": atoms, "conformers": conformers})
        warnings = (
            *self.validator.validate(edited, "bond.rotate"),
            *self.validator.stereo_warnings(structure, edited, "bond.rotate"),
        )
        return EditResult(
            structure=self._with_warnings(edited, warnings),
            warnings=warnings,
            changed_atom_ids=tuple(sorted(set(movable_atom_ids))),
        )

    def cleanup(
        self,
        structure: NormalizedStructureV1,
        *,
        force_field: ForceFieldName,
        max_iterations: int,
        atom_ids: list[int] | None = None,
    ) -> EditResult:
        if max_iterations < 1 or max_iterations > 10_000:
            raise InvalidLigandEditError("Cleanup iterations must be between 1 and 10000")
        if atom_ids == []:
            raise InvalidLigandEditError("Select at least one atom for selected cleanup")
        selected_ids = (
            [atom.id for atom in structure.atoms] if atom_ids is None else atom_ids
        )
        selected_indices = set(self._atom_indices(structure, selected_ids).values())
        self._require_observed_coordinates(structure, "Coordinate cleanup")
        mol = self.qualified_chemistry_mol(structure, "Coordinate cleanup")
        self._check_stereo_conformers(structure, mol)
        chosen: Literal["MMFF", "UFF"]
        properties: Any | None = None
        if force_field in {"auto", "mmff"} and all_chem.MMFFHasAllMoleculeParams(mol):
            chosen = "MMFF"
            properties = all_chem.MMFFGetMoleculeProperties(mol)
        elif force_field == "mmff":
            raise InvalidLigandEditError("MMFF parameters are unavailable for this ligand")
        elif force_field in {"auto", "uff"} and all_chem.UFFHasAllMoleculeParams(mol):
            chosen = "UFF"
        else:
            requested = "UFF" if force_field == "uff" else "MMFF and UFF"
            raise InvalidLigandEditError(f"{requested} parameters are unavailable for this ligand")
        warnings: list[MolecularWarning] = []
        if force_field == "auto" and chosen == "UFF":
            warnings.append(
                _warning(
                    "force_field_fallback",
                    "MMFF parameters were unavailable; cleanup used UFF.",
                    "coordinates.cleanup",
                    "force_field",
                    severity="info",
                )
            )
        converged = True
        for conformer in mol.GetConformers():
            if chosen == "MMFF":
                field = all_chem.MMFFGetMoleculeForceField(
                    mol, properties, confId=conformer.GetId()
                )
            else:
                field = all_chem.UFFGetMoleculeForceField(
                    mol, confId=conformer.GetId()
                )
            for index in range(mol.GetNumAtoms()):
                if index not in selected_indices:
                    field.AddFixedPoint(index)
            field.Initialize()
            if int(field.Minimize(maxIts=max_iterations)) != 0:
                converged = False
        if not converged:
            warnings.append(
                _warning(
                    "minimization_not_converged",
                    f"{chosen} did not converge within {max_iterations} iterations.",
                    "coordinates.cleanup",
                    "coordinates",
                )
            )
        conformers = []
        for original, optimized in zip(structure.conformers, mol.GetConformers(), strict=True):
            coordinates = list(original.coordinates)
            for index in selected_indices:
                point = optimized.GetAtomPosition(index)
                coordinates[index] = (float(point.x), float(point.y), float(point.z))
                if not all(isfinite(value) for value in coordinates[index]):
                    raise InvalidLigandEditError("Cleanup produced nonfinite coordinates")
            conformers.append(original.model_copy(update={"coordinates": coordinates}))
        active = next(c.coordinates for c in conformers if c.id == structure.active_conformer_id)
        atoms = [
            atom.model_copy(update={"coordinates": active[index]})
            if index in selected_indices else atom
            for index, atom in enumerate(structure.atoms)
        ]
        edited = structure.model_copy(update={"atoms": atoms, "conformers": conformers})
        self._check_stereo_conformers(edited, mol)
        diagnostics = (*self.validator.validate(edited, "coordinates.cleanup"), *warnings)
        return EditResult(
            structure=self._with_warnings(edited, diagnostics),
            warnings=diagnostics,
            changed_atom_ids=tuple(sorted(selected_ids)),
            force_field=ForceFieldReport(chosen, converged, max_iterations),
        )

    @staticmethod
    def _require_observed_coordinates(structure: NormalizedStructureV1, operation: str) -> None:
        if not has_observed_coordinates(structure):
            raise InvalidLigandEditError(f"{operation} requires available source coordinates")

    @staticmethod
    def _check_stereo_conformers(structure: NormalizedStructureV1, mol: Any) -> None:
        if not any(atom.stereo for atom in structure.atoms) and not any(
            bond.stereo not in {None, "", "NONE", "ANY"} for bond in structure.bonds
        ):
            return
        for frame in structure.conformers:
            perceived = geometry_stereo(mol, np.asarray(frame.coordinates, dtype=np.float64))
            issue = stereo_intent_issue(structure, perceived)
            if issue is not None:
                raise InvalidLigandEditError(f"Conformer {frame.id}: {issue[1]}; no change saved")

    @staticmethod
    def qualified_chemistry_mol(structure: NormalizedStructureV1, operation: str) -> Any:
        if any(atom.formal_charge is None or atom.alternate_location for atom in structure.atoms):
            raise InvalidLigandEditError(
                f"{operation} requires known formal charges and resolved atom sites"
            )
        if any(
            bond.order not in {1.0, 1.5, 2.0, 3.0}
            or bond.aromatic != (bond.order == 1.5)
            for bond in structure.bonds
        ):
            raise InvalidLigandEditError(
                f"{operation} requires known, supported bond orders and aromaticity"
            )
        if not all(np.isfinite(frame.coordinates).all() for frame in structure.conformers):
            raise InvalidLigandEditError(f"{operation} requires finite coordinates")
        try:
            modeling_metadata(structure)
        except InvalidModelingMetadata as error:
            raise InvalidLigandEditError(str(error)) from error
        try:
            facts = protection_facts(structure)
        except ValueError as error:
            raise InvalidLigandEditError(
                f"{operation} requires valid atom identity evidence"
            ) from error
        mol = normalized_to_mol(structure)
        for atom, working_atom in zip(structure.atoms, mol.GetAtoms(), strict=True):
            fact = facts.get(atom.id)
            if fact is None or not fact.matches(atom) or fact.isotope is None:
                raise InvalidLigandEditError(f"{operation} requires known atom isotope states")
            if fact.radical_electrons != 0:
                raise InvalidLigandEditError(
                    f"{operation} requires known non-radical atom states"
                )
            working_atom.SetIsotope(fact.isotope)
        try:
            Chem.SanitizeMol(mol)
        except (ValueError, RuntimeError) as error:
            raise InvalidLigandEditError(
                f"The current ligand has invalid valence or aromaticity: {error}"
            ) from error
        for atom, working_atom in zip(structure.atoms, mol.GetAtoms(), strict=True):
            if working_atom.GetNumRadicalElectrons():
                raise InvalidLigandEditError(f"{operation} does not support radical chemistry")
            if working_atom.GetFormalCharge() != atom.formal_charge:
                raise InvalidLigandEditError(f"{operation} could not preserve the canonical graph")
        indices = {atom.id: index for index, atom in enumerate(structure.atoms)}
        for bond in structure.bonds:
            # The working molecule must represent the supplied canonical graph.
            working = mol.GetBondBetweenAtoms(indices[bond.atom_1_id], indices[bond.atom_2_id])
            if (
                working.GetBondTypeAsDouble() != bond.order
                or working.GetIsAromatic() != bond.aromatic
            ):
                raise InvalidLigandEditError(f"{operation} could not preserve the canonical graph")
        return mol

    def _finish(
        self,
        before: NormalizedStructureV1,
        mol: Any,
        operation: str,
        *,
        created_atom_ids: tuple[int, ...] = (),
        created_bond_ids: tuple[int, ...] = (),
        deleted_atom_ids: tuple[int, ...] = (),
        deleted_bond_ids: tuple[int, ...] = (),
        changed_atom_ids: tuple[int, ...] = (),
        assigned_bond_id: int | None = None,
        inference: InferenceRecord | None = None,
        extra_warnings: tuple[MolecularWarning, ...] = (),
    ) -> EditResult:
        try:
            assigned_charge_ids = changed_atom_ids if operation == "atom.charge" else ()
            after = update_bond_exclusions(
                before,
                self._from_mol(before, mol, inference, assigned_charge_ids, assigned_bond_id),
            )
            after = update_hydrogen_intent(
                before, after, deletion=operation in {"atom.delete", "bond.delete"}
            )
            after = record_editor_choices(
                before,
                after,
                charges=assigned_charge_ids,
                orders=(assigned_bond_id,) if assigned_bond_id is not None else (
                    created_bond_ids if operation == "bond.add" else ()
                ),
            )
        except ValueError as error:
            raise InvalidLigandEditError(str(error)) from error
        warnings = (
            *self.validator.validate(after, operation),
            *self.validator.stereo_warnings(before, after, operation),
            *extra_warnings,
        )
        after = self._with_warnings(after, warnings)
        return EditResult(
            structure=after,
            warnings=warnings,
            created_atom_ids=created_atom_ids,
            created_bond_ids=created_bond_ids,
            deleted_atom_ids=deleted_atom_ids,
            deleted_bond_ids=deleted_bond_ids,
            changed_atom_ids=changed_atom_ids,
        )

    @staticmethod
    def _from_mol(
        before: NormalizedStructureV1,
        mol: Any,
        inference: InferenceRecord | None,
        assigned_charge_ids: tuple[int, ...],
        assigned_bond_id: int | None,
    ) -> NormalizedStructureV1:
        Chem.AssignStereochemistry(mol, cleanIt=True, force=True)
        before_atoms = {atom.id: atom for atom in before.atoms}
        before_bonds = {bond.id: bond for bond in before.bonds}
        valid_residues = {residue.id for residue in before.residues}
        atom_ids: list[int] = []
        for atom in mol.GetAtoms():
            if not atom.HasProp("_NeistraAtomId"):
                raise InvalidLigandEditError("Edited atom is missing a stable identity")
            atom_ids.append(int(atom.GetIntProp("_NeistraAtomId")))
        order = sorted(range(len(atom_ids)), key=atom_ids.__getitem__)
        conformers = [
            Conformer(
                id=index + 1,
                name=(
                    before.conformers[index].name
                    if index < len(before.conformers)
                    else f"Conformer {index + 1}"
                ),
                coordinates=[
                    tuple(
                        float(value)
                        for value in (
                            rd_conformer.GetAtomPosition(rd_index).x,
                            rd_conformer.GetAtomPosition(rd_index).y,
                            rd_conformer.GetAtomPosition(rd_index).z,
                        )
                    )
                    for rd_index in order
                ],
            )
            for index, rd_conformer in enumerate(mol.GetConformers())
        ]
        if not conformers:
            conformers = [
                Conformer(
                    id=1,
                    name="Missing coordinates",
                    coordinates=[(0.0, 0.0, 0.0) for _ in atom_ids],
                )
            ]
        active_index = min(before.active_conformer_id - 1, len(conformers) - 1)
        active = conformers[active_index].coordinates
        new_atom_residue_id = (
            before.residues[0].id
            if before.structure_type == "ligand" and len(before.residues) == 1
            else None
        )
        atoms: list[Atom] = []
        for sorted_index, rd_index in enumerate(order):
            rd_atom = mol.GetAtomWithIdx(rd_index)
            atom_id = atom_ids[rd_index]
            existing = before_atoms.get(atom_id)
            generated_residue_id = new_atom_residue_id
            if existing is None and rd_atom.GetSymbol() == "H":
                parents = list(rd_atom.GetNeighbors())
                if len(parents) == 1 and parents[0].HasProp("_NeistraAtomId"):
                    parent = before_atoms.get(int(parents[0].GetIntProp("_NeistraAtomId")))
                    if parent is not None and parent.element != "H":
                        generated_residue_id = (
                            parent.residue_id if parent.residue_id in valid_residues else None
                        )
            chiral = str(rd_atom.GetChiralTag())
            atoms.append(
                Atom(
                    id=atom_id,
                    name=existing.name if existing else f"{rd_atom.GetSymbol()}{atom_id}",
                    element=rd_atom.GetSymbol(),
                    coordinates=active[sorted_index],
                    residue_id=(
                        existing.residue_id if existing else generated_residue_id
                    ),
                    formal_charge=(
                        None if existing is not None and existing.formal_charge is None
                        and atom_id not in assigned_charge_ids else int(rd_atom.GetFormalCharge())
                    ),
                    source_index=(
                        existing.source_index
                        if existing
                        else max((item.source_index for item in before.atoms), default=-1)
                        + sorted_index
                        + 1
                    ),
                    alternate_location=existing.alternate_location if existing else None,
                    occupancy=existing.occupancy if existing else None,
                    b_factor=existing.b_factor if existing else None,
                    stereo=(
                        chiral.removeprefix("CHI_")
                        if chiral != "CHI_UNSPECIFIED"
                        else None
                    ),
                    inferred_fields=(
                        existing.inferred_fields if existing else ["element", "coordinates"]
                    ),
                )
            )
        bonds: list[Bond] = []
        for rd_bond in mol.GetBonds():
            if not rd_bond.HasProp("_NeistraBondId"):
                raise InvalidLigandEditError("Edited bond is missing a stable identity")
            bond_id = int(rd_bond.GetIntProp("_NeistraBondId"))
            existing_bond = before_bonds.get(bond_id)
            if (
                existing_bond is not None and existing_bond.order is None
                and bond_id != assigned_bond_id
            ):
                bonds.append(existing_bond)
                continue
            stereo = str(rd_bond.GetStereo())
            bonds.append(
                Bond(
                    id=bond_id,
                    atom_1_id=atom_ids[rd_bond.GetBeginAtomIdx()],
                    atom_2_id=atom_ids[rd_bond.GetEndAtomIdx()],
                    order=float(rd_bond.GetBondTypeAsDouble()),
                    aromatic=bool(rd_bond.GetIsAromatic()),
                    stereo=(
                        stereo.removeprefix("STEREO")
                        if stereo != "STEREONONE"
                        else None
                    ),
                    inferred=existing_bond.inferred if existing_bond else inference is not None,
                )
            )
        bonds.sort(key=lambda item: item.id)
        metadata = dict(before.metadata)
        for key in ("canonical_smiles", "formula", "molecular_weight", "descriptors"):
            metadata.pop(key, None)
        return before.model_copy(
            update={
                "active_conformer_id": active_index + 1,
                "atoms": atoms,
                "annotations": authored_protection(
                    before, atoms, {a.id for a in atoms if a.id not in before_atoms}
                ),
                "bonds": bonds,
                "conformers": conformers,
                "metadata": metadata,
                "inferences": [
                    *before.inferences,
                    *([inference] if inference is not None else []),
                ],
            }
        )

    @staticmethod
    def _with_warnings(
        structure: NormalizedStructureV1, warnings: tuple[MolecularWarning, ...]
    ) -> NormalizedStructureV1:
        return structure.model_copy(update={"warnings": [*structure.warnings, *warnings]})

    @staticmethod
    def _atom_indices(
        structure: NormalizedStructureV1, atom_ids: list[int]
    ) -> dict[int, int]:
        if not atom_ids or len(atom_ids) != len(set(atom_ids)):
            raise InvalidLigandEditError("Atom IDs must be a non-empty unique list")
        index_by_id = {atom.id: index for index, atom in enumerate(structure.atoms)}
        missing = sorted(set(atom_ids) - set(index_by_id))
        if missing:
            raise InvalidLigandEditError(f"Atom IDs are missing from the ligand: {missing}")
        return {atom_id: index_by_id[atom_id] for atom_id in atom_ids}

    @staticmethod
    def _bond(structure: NormalizedStructureV1, bond_id: int) -> Bond:
        bond = next((item for item in structure.bonds if item.id == bond_id), None)
        if bond is None:
            raise InvalidLigandEditError(f"Bond {bond_id} is missing from the ligand")
        return bond

    @staticmethod
    def _bond_type(order: float) -> Any:
        types = {
            1.0: Chem.BondType.SINGLE,
            1.5: Chem.BondType.AROMATIC,
            2.0: Chem.BondType.DOUBLE,
            3.0: Chem.BondType.TRIPLE,
        }
        if order not in types:
            raise InvalidLigandEditError("Bond order must be 1, 1.5, 2, or 3")
        return types[order]

    @staticmethod
    def _validate_new_id(
        structure: NormalizedStructureV1, stable_id: int, *, is_atom: bool
    ) -> None:
        existing = structure.atoms if is_atom else structure.bonds
        label = "Atom" if is_atom else "Bond"
        if stable_id < 1 or any(item.id == stable_id for item in existing):
            raise InvalidLigandEditError(f"{label} ID must be new and positive")
        if existing and stable_id <= max(item.id for item in existing):
            raise InvalidLigandEditError(f"{label} ID must increase monotonically")

    @staticmethod
    def _cut_components(structure: NormalizedStructureV1, cut: Bond) -> list[set[int]]:
        adjacency: dict[int, set[int]] = {
            atom.id: set() for atom in structure.atoms
        }
        for bond in structure.bonds:
            if bond.id == cut.id:
                continue
            adjacency[bond.atom_1_id].add(bond.atom_2_id)
            adjacency[bond.atom_2_id].add(bond.atom_1_id)

        def component(seed: int) -> set[int]:
            found: set[int] = set()
            pending = [seed]
            while pending:
                atom_id = pending.pop()
                if atom_id in found:
                    continue
                found.add(atom_id)
                pending.extend(adjacency[atom_id] - found)
            return found

        sides = [component(cut.atom_1_id), component(cut.atom_2_id)]
        if sides[0] & sides[1]:
            raise InvalidLigandEditError("Ring bonds cannot rotate")
        return sides

    @staticmethod
    def _axis_rotation(axis: np.ndarray[Any, np.dtype[np.float64]], angle: float) -> np.ndarray:
        x, y, z = axis
        c = cos(angle)
        s = sin(angle)
        one_minus_c = 1 - c
        return np.asarray(
            [
                [c + x * x * one_minus_c, x * y * one_minus_c - z * s, x * z * one_minus_c + y * s],
                [y * x * one_minus_c + z * s, c + y * y * one_minus_c, y * z * one_minus_c - x * s],
                [z * x * one_minus_c - y * s, z * y * one_minus_c + x * s, c + z * z * one_minus_c],
            ],
            dtype=np.float64,
        )
