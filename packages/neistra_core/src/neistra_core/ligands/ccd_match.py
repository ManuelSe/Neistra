"""Match immutable observed ligand sites to a disposable CCD reference model."""

from __future__ import annotations

from bisect import bisect_left
from collections import Counter, defaultdict
from collections.abc import Mapping, Sequence, Set
from dataclasses import dataclass
from math import dist, isfinite
from types import MappingProxyType
from typing import Any

import numpy as np
from numpy.typing import NDArray
from rdkit import Chem
from rdkit.Chem import rdCIPLabeler

from neistra_core.editing.geometry import covalent_radius
from neistra_core.hydrogen_protection import AtomProtection, protection_facts
from neistra_core.ligands.ccd_catalog import CcdAtom, CcdBond, CcdComponent
from neistra_core.molecular import Atom, Bond, NormalizedStructureV1

_ATOM_LIMIT = 1_024
_BOND_LIMIT = 4_096
_COORDINATE_LIMIT = 100_000
_CIP_ITERATION_LIMIT = 100_000
_BOND_TYPES = {
    1.0: Chem.BondType.SINGLE,
    1.5: Chem.BondType.AROMATIC,
    2.0: Chem.BondType.DOUBLE,
    3.0: Chem.BondType.TRIPLE,
}


@dataclass(frozen=True)
class CcdMatch:
    component_code: str
    component_revision: str
    heavy_atom_ids: Mapping[str, int]
    bonds: Mapping[tuple[int, int], CcdBond]
    charges: Mapping[int, int]
    observed_hydrogens: Mapping[int, tuple[int, ...]]
    reference_hydrogen_counts: Mapping[int, int]
    hydrogen_complete: bool
    reference_molecule: Any


@dataclass(frozen=True)
class CcdMatchResult:
    match: CcdMatch | None = None
    reason: str | None = None


class _MatchRefused(ValueError):
    pass


def _pair(first: int, second: int) -> tuple[int, int]:
    return min(first, second), max(first, second)


def _mapping(
    members: Mapping[int, Atom],
    expected: Mapping[str, CcdAtom],
    source_names: Mapping[int, str],
    source_charges: Mapping[int, int],
) -> tuple[dict[str, Atom], frozenset[int]]:
    alias_groups: dict[str, list[str]] = defaultdict(list)
    for name, row in expected.items():
        if row.alternate_name and row.alternate_name != name:
            alias_groups[row.alternate_name].append(name)
    heavy: dict[str, Atom] = {}
    aliases: set[int] = set()
    for atom in members.values():
        if atom.element == "H":
            continue
        name = source_names.get(atom.id, atom.name)
        if name not in expected:
            candidates = alias_groups.get(name, [])
            if len(candidates) != 1:
                raise _MatchRefused("ccd_atom_mapping_unresolved")
            name = candidates[0]
            aliases.add(atom.id)
        if name in heavy or atom.element != expected[name].element:
            raise _MatchRefused("ccd_atom_mapping_unresolved")
        charge = expected[name].charge
        if (atom.formal_charge not in {None, charge}
            or source_charges.get(atom.id, charge) != charge):
            raise _MatchRefused("ccd_atomic_charge_conflict")
        heavy[name] = atom
    if heavy.keys() != expected.keys():
        raise _MatchRefused("ccd_heavy_atom_inventory_incomplete")
    return heavy, frozenset(aliases)


def _reference_graph(
    component: CcdComponent,
    heavy: Mapping[str, Atom],
) -> tuple[Any, dict[tuple[int, int], CcdBond], dict[int, int]]:
    model = Chem.RWMol()
    positions: dict[str, int] = {}
    expected = {row.name: row for row in component.atoms}
    for atom_row in component.atoms:
        if atom_row.name not in heavy:
            if (atom_row.element, atom_row.charge, atom_row.aromatic, atom_row.stereo) != (
                "H",
                0,
                False,
                "N",
            ):
                raise _MatchRefused("ccd_reference_hydrogen_unsupported")
            continue
        if atom_row.stereo not in {"N", "R", "S"}:
            raise _MatchRefused("ccd_reference_stereo_unsupported")
        atom = Chem.Atom(atom_row.element)
        atom.SetFormalCharge(atom_row.charge)
        atom.SetNoImplicit(True)
        atom.SetProp("ccd_atom_id", atom_row.name)
        positions[atom_row.name] = int(model.AddAtom(atom))

    bonds: dict[tuple[int, int], CcdBond] = {}
    hydrogens: Counter[int] = Counter()
    attached: set[str] = set()
    for row in component.bonds:
        if (
            row.first == row.second
            or row.first not in expected
            or row.second not in expected
            or row.order not in _BOND_TYPES
            or row.stereo not in {"N", "E", "Z"}
        ):
            raise _MatchRefused("ccd_reference_bond_unsupported")
        first, second = (positions.get(name) for name in (row.first, row.second))
        if first is not None and second is not None:
            key = _pair(heavy[row.first].id, heavy[row.second].id)
            if key in bonds or (row.order == 1.5 and not row.aromatic):
                raise _MatchRefused("ccd_reference_bond_unsupported")
            bonds[key] = row
            model.AddBond(first, second, _BOND_TYPES[row.order])
            continue
        if (first is None) == (second is None) or (row.order, row.aromatic, row.stereo) != (
            1.0,
            False,
            "N",
        ):
            raise _MatchRefused("ccd_reference_hydrogen_unsupported")
        parent, hydrogen = (row.second, row.first) if first is None else (row.first, row.second)
        if hydrogen in attached:
            raise _MatchRefused("ccd_reference_hydrogen_unsupported")
        attached.add(hydrogen)
        hydrogens[heavy[parent].id] += 1
    if attached != expected.keys() - heavy.keys():
        raise _MatchRefused("ccd_reference_hydrogen_unsupported")
    for name, index in positions.items():
        model.GetAtomWithIdx(index).SetNumExplicitHs(hydrogens[heavy[name].id])

    molecule = model.GetMol()
    Chem.SanitizeMol(molecule)
    if (
        len(Chem.GetMolFrags(molecule)) != 1
        or any(
            atom.GetNumRadicalElectrons()
            or atom.GetIsAromatic() != expected[atom.GetProp("ccd_atom_id")].aromatic
            for atom in molecule.GetAtoms()
        )
        or any(
            molecule.GetBondBetweenAtoms(
                positions[row.first], positions[row.second]
            ).GetIsAromatic()
            != row.aromatic
            for row in bonds.values()
        )
    ):
        raise _MatchRefused("ccd_reference_graph_not_qualified")
    return molecule, bonds, dict(hydrogens)


def _observed_graph(
    members: Mapping[int, Atom],
    internal_bonds: Sequence[Bond],
    reference_bonds: Mapping[tuple[int, int], CcdBond],
    hydrogen_counts: Mapping[int, int],
) -> tuple[set[tuple[int, int]], frozenset[int], dict[int, tuple[int, ...]]]:
    heavy_pairs: set[tuple[int, int]] = set()
    explicit_neighbors: set[int] = set()
    hydrogen_parent: dict[int, int] = {}
    hydrogens: dict[int, list[int]] = defaultdict(list)
    for bond in internal_bonds:
        first, second = (members.get(n) for n in (bond.atom_1_id, bond.atom_2_id))
        if first is None or second is None or first.id == second.id:
            raise _MatchRefused("ccd_internal_bond_mapping_unresolved")
        if first.element == second.element == "H":
            raise _MatchRefused("ccd_observed_hydrogen_conflict")
        if first.element == "H" or second.element == "H":
            hydrogen, parent = (first, second) if first.element == "H" else (second, first)
            if bond.inferred:
                raise _MatchRefused("ccd_hydrogen_attachment_unresolved")
            if (
                hydrogen.id in hydrogen_parent
                or hydrogen.formal_charge not in {0, None}
                or bond.aromatic
                or bond.order not in {None, 1.0}
                or bond.stereo not in {None, "", "NONE"}
            ):
                raise _MatchRefused("ccd_observed_hydrogen_conflict")
            hydrogen_parent[hydrogen.id] = parent.id
            hydrogens[parent.id].append(hydrogen.id)
            if len(hydrogens[parent.id]) > hydrogen_counts.get(parent.id, 0):
                raise _MatchRefused("ccd_observed_hydrogen_conflict")
            continue

        key = _pair(first.id, second.id)
        reference = reference_bonds.get(key)
        if reference is None or key in heavy_pairs:
            raise _MatchRefused("ccd_observed_bond_conflict")
        if (bond.aromatic and (not reference.aromatic or bond.order not in {None, 1.5})) or (
            bond.order == 1.5 and not bond.aromatic
        ):
            raise _MatchRefused("ccd_observed_bond_conflict")
        if (
            bond.order is not None
            and bond.order != reference.order
            and not (reference.aromatic and bond.order == 1.5 and bond.aromatic)
        ):
            raise _MatchRefused("ccd_observed_bond_conflict")
        if bond.stereo not in {None, "", "NONE", reference.stereo}:
            raise _MatchRefused("ccd_observed_stereo_conflict")
        heavy_pairs.add(key)
        if not bond.inferred:
            explicit_neighbors.update(key)
    if len(hydrogen_parent) != sum(atom.element == "H" for atom in members.values()):
        raise _MatchRefused("ccd_hydrogen_attachment_unresolved")
    return (
        heavy_pairs,
        frozenset(explicit_neighbors),
        {parent: tuple(sorted(h_ids)) for parent, h_ids in hydrogens.items()},
    )


def _orientation(center: NDArray[np.float64], points: NDArray[np.float64]) -> float:
    # Unit-vector normalization makes the degeneracy guard independent of Å scale.
    vectors = points - center if len(points) == 3 else points[:3] - points[3]
    lengths = np.linalg.norm(vectors, axis=1)
    if not np.isfinite(lengths).all() or np.any(lengths == 0):
        return 0.0
    return float(np.linalg.det(vectors / lengths[:, None]))


def _double_bond_geometry_defined(conformer: Any, native: Any) -> bool:
    neighbors = list(native.GetStereoAtoms())
    if len(neighbors) != 2:
        return False
    rows = conformer.GetPositions()
    first = rows[native.GetBeginAtomIdx()]
    second = rows[native.GetEndAtomIdx()]
    axis = second - first
    length = float(np.linalg.norm(axis))
    if not isfinite(length) or length == 0:
        return False
    axis /= length
    left, right = rows[neighbors[0]] - first, rows[neighbors[1]] - second
    left = left - np.dot(left, axis) * axis
    right = right - np.dot(right, axis) * axis
    projected_length = float(np.linalg.norm(left) * np.linalg.norm(right))
    # Exclude a collinear flank and the ambiguous region around a 90° twist.
    return projected_length > 1e-6 and abs(float(np.dot(left, right))) >= 0.5 * projected_length


def _qualify_stereo(
    molecule: Any,
    positions: Mapping[int, int],
    structure: NormalizedStructureV1,
    heavy: Mapping[str, Atom],
    expected: Mapping[str, CcdAtom],
    bonds: Mapping[tuple[int, int], CcdBond],
    attached: Mapping[int, tuple[int, ...]],
) -> None:
    """Transfer only dictionary-declared stereo verified in every observed conformer."""
    indices = {atom.GetProp("ccd_atom_id"): int(atom.GetIdx()) for atom in molecule.GetAtoms()}
    centers = [(name, expected[name].stereo) for name in indices if expected[name].stereo != "N"]
    stereobonds = [row for row in bonds.values() if row.stereo != "N"]
    if not centers and not stereobonds:
        return

    output_atoms = {indices[name] for name, _ in centers}
    output_bonds = {
        molecule.GetBondBetweenAtoms(indices[row.first], indices[row.second]).GetIdx()
        for row in stereobonds
    }
    for source in structure.conformers:
        copy = Chem.Mol(molecule)
        Chem.RemoveStereochemistry(copy)
        view = Chem.Conformer(len(heavy))
        view.Set3D(True)
        points = {name: source.coordinates[positions[atom.id]] for name, atom in heavy.items()}
        for name, index in indices.items():
            view.SetAtomPosition(index, points[name])
        copy.AddConformer(view)
        Chem.AssignStereochemistryFrom3D(copy)
        # Rank only declared atom/bond stereo. Unspecified geometry-dependent
        # flags must not leak into the reference identity returned to consumers.
        for atom in copy.GetAtoms():
            if atom.HasProp("_CIPCode"):
                atom.ClearProp("_CIPCode")
            if atom.GetIdx() not in output_atoms:
                atom.SetChiralTag(Chem.ChiralType.CHI_UNSPECIFIED)
        for bond in copy.GetBonds():
            if bond.HasProp("_CIPCode"):
                bond.ClearProp("_CIPCode")
            if bond.GetIdx() not in output_bonds:
                bond.SetStereo(Chem.BondStereo.STEREONONE)
        rdCIPLabeler.AssignCIPLabels(
            copy,
            atomsToLabel=sorted(output_atoms),
            bondsToLabel=sorted(output_bonds),
            maxRecursiveIterations=_CIP_ITERATION_LIMIT,
        )
        for name, label in centers:
            native = copy.GetAtomWithIdx(indices[name])
            if not native.HasProp("_CIPCode") or native.GetProp("_CIPCode") != label:
                raise _MatchRefused("ccd_observed_stereo_conflict")
            neighbor_points = np.array(
                [points[neighbor.GetProp("ccd_atom_id")] for neighbor in native.GetNeighbors()],
                dtype=np.float64,
            )
            center = np.array(points[name], dtype=np.float64)
            sign = _orientation(center, neighbor_points)
            if not isfinite(sign) or abs(sign) < 0.05:
                raise _MatchRefused("ccd_observed_stereo_conflict")
            observed_h = attached.get(heavy[name].id, ())
            if len(neighbor_points) == 3 and len(observed_h) == 1:
                h_point = source.coordinates[positions[observed_h[0]]]
                sign_with_h = _orientation(center, np.vstack((neighbor_points, h_point)))
                if not isfinite(sign_with_h) or abs(sign_with_h) < 0.05 or sign_with_h * sign < 0:
                    raise _MatchRefused("ccd_observed_stereo_conflict")
            if source.id == structure.active_conformer_id:
                target = molecule.GetAtomWithIdx(indices[name])
                target.SetChiralTag(native.GetChiralTag())
                target.SetProp("_CIPCode", label)
        for row in stereobonds:
            native = copy.GetBondBetweenAtoms(indices[row.first], indices[row.second])
            if (
                not native.HasProp("_CIPCode")
                or native.GetProp("_CIPCode") != row.stereo
                or not _double_bond_geometry_defined(view, native)
            ):
                raise _MatchRefused("ccd_observed_stereo_conflict")
            if source.id == structure.active_conformer_id:
                target = molecule.GetBondWithIdx(native.GetIdx())
                target.SetStereoAtoms(*native.GetStereoAtoms())
                target.SetStereo(native.GetStereo())
                target.SetProp("_CIPCode", row.stereo)
    if stereobonds:
        Chem.SetDoubleBondNeighborDirections(molecule)


def _validate_current_geometry(
    structure: NormalizedStructureV1,
    members: Mapping[int, Atom],
    missing_pairs: Set[tuple[int, int]],
    attached: Mapping[int, tuple[int, ...]],
) -> dict[int, int]:
    # Coordinates are never supplied by the dictionary. A radius check only
    # rejects an implausible missing mapped template edge; it cannot create an
    # edge without the exact independently matched component definition.
    if (
        len(members) * len(structure.conformers) > _COORDINATE_LIMIT
        or structure.source.facts.get("missing_coordinates") is True
        or any(warning.code == "missing_coordinates" for warning in structure.warnings)
    ):
        raise _MatchRefused("ccd_observed_geometry_not_qualified")
    positions = {
        atom_id: bisect_left(structure.atoms, atom_id, key=lambda atom: atom.id)
        for atom_id in members
    }
    if any(
        i >= len(structure.atoms) or structure.atoms[i] != members[atom_id]
        for atom_id, i in positions.items()
    ):
        raise _MatchRefused("ccd_atom_mapping_unresolved")
    active = structure.active_coordinates
    if any(members[atom_id].coordinates != active[i] for atom_id, i in positions.items()):
        raise _MatchRefused("ccd_observed_geometry_not_qualified")
    edge_checks = {
        **dict.fromkeys(missing_pairs, "ccd_missing_edge_geometry_conflict"),
        **{
            (parent, hydrogen): "ccd_observed_hydrogen_geometry_conflict"
            for parent, hydrogens in attached.items()
            for hydrogen in hydrogens
        },
    }
    for source in structure.conformers:
        if any(not all(map(isfinite, source.coordinates[i])) for i in positions.values()):
            raise _MatchRefused("ccd_observed_geometry_not_qualified")
        for (first, second), reason in edge_checks.items():
            left, right = (covalent_radius(members[i].element) for i in (first, second))
            actual = dist(
                source.coordinates[positions[first]], source.coordinates[positions[second]]
            )
            if left is None or right is None or not 0.65 <= actual / (left + right) <= 1.35:
                raise _MatchRefused(reason)
    return positions


def match_ccd_instance(
    structure: NormalizedStructureV1,
    component: CcdComponent,
    atoms: Sequence[Atom],
    internal_bonds: Sequence[Bond],
    *,
    forbidden_pairs: Set[tuple[int, int]] = frozenset(),
    protections: Mapping[int, AtomProtection] | None = None,
    source_names: Mapping[int, str] | None = None,
    source_charges: Mapping[int, int] | None = None,
) -> CcdMatchResult:
    """Return reference chemistry for an independently identified residue instance.

    The caller supplies exact member/edge provenance, optional independently
    verified label names, and external boundary checks. The reference charge
    and H counts describe this model. `observed_hydrogens` contains only current
    IDs and excludes inferred links.
    """
    if (
        not 1 <= len(atoms) <= _ATOM_LIMIT
        or not 1 <= len(component.atoms) <= _ATOM_LIMIT
        or len(internal_bonds) > _BOND_LIMIT
        or len(component.bonds) > _BOND_LIMIT
    ):
        return CcdMatchResult(reason="ccd_instance_limit")
    if (
        structure.source.format.lower() not in {"pdb", "mmcif", "cif"}
        or atoms[0].residue_id is None
        or any(atom.residue_id != atoms[0].residue_id for atom in atoms)
    ):
        return CcdMatchResult(reason="ccd_residue_instance_unresolved")
    members = {atom.id: atom for atom in atoms}
    if len(members) != len(atoms) or len({atom.source_index for atom in atoms}) != len(atoms):
        return CcdMatchResult(reason="ccd_atom_mapping_unresolved")
    for bond in internal_bonds:
        position = bisect_left(structure.bonds, bond.id, key=lambda edge: edge.id)
        if position >= len(structure.bonds) or structure.bonds[position] != bond:
            return CcdMatchResult(reason="ccd_internal_bond_mapping_unresolved")
    if any(
        atom.alternate_location or (atom.occupancy is not None and atom.occupancy != 1.0)
        for atom in atoms
    ):
        return CcdMatchResult(reason="ccd_alternate_or_partial_site_unresolved")

    try:
        facts = protection_facts(structure) if protections is None else protections
    except ValueError:
        return CcdMatchResult(reason="ccd_atomic_identity_not_qualified")
    if any(
        (fact := facts.get(atom.id)) is None
        or not fact.matches(atom)
        or not fact.ordinary
        or atom.element in {"D", "T"}
        for atom in atoms
    ):
        return CcdMatchResult(reason="ccd_atomic_identity_not_qualified")

    expected = {row.name: row for row in component.atoms if row.element != "H"}
    if not expected or len({row.name for row in component.atoms}) != len(component.atoms):
        return CcdMatchResult(reason="ccd_reference_inventory_not_qualified")
    try:
        source_charges = source_charges or {}
        if any(atom.element == "H" and source_charges.get(atom.id, 0) for atom in atoms):
            raise _MatchRefused("ccd_atomic_charge_conflict")
        heavy, aliases = _mapping(members, expected, source_names or {}, source_charges)
        if any(
            atom.stereo not in {None, "", "UNSPECIFIED", expected[name].stereo}
            for name, atom in heavy.items()
        ) or any(
            atom.element == "H" and atom.stereo not in {None, "", "UNSPECIFIED"} for atom in atoms
        ):
            raise _MatchRefused("ccd_observed_stereo_conflict")
        molecule, reference_bonds, hydrogen_counts = _reference_graph(component, heavy)
        observed_bonds, explicit_neighbors, attached = _observed_graph(
            members,
            internal_bonds,
            reference_bonds,
            hydrogen_counts,
        )
        if not aliases <= explicit_neighbors:
            raise _MatchRefused("ccd_alias_evidence_missing")
        if not forbidden_pairs.isdisjoint(reference_bonds):
            raise _MatchRefused("ccd_current_bond_removed")
        positions = _validate_current_geometry(
            structure,
            members,
            reference_bonds.keys() - observed_bonds,
            attached,
        )
        _qualify_stereo(molecule, positions, structure, heavy, expected, reference_bonds, attached)
    except _MatchRefused as refusal:
        return CcdMatchResult(reason=str(refusal))
    except (IndexError, KeyError, RuntimeError, ValueError, OverflowError):
        return CcdMatchResult(reason="ccd_reference_graph_not_qualified")

    return CcdMatchResult(
        match=CcdMatch(
            component_code=component.code,
            component_revision=component.revision,
            heavy_atom_ids=MappingProxyType({name: atom.id for name, atom in heavy.items()}),
            bonds=MappingProxyType(reference_bonds),
            charges=MappingProxyType(
                {atom.id: expected[name].charge for name, atom in heavy.items()}
            ),
            observed_hydrogens=MappingProxyType(attached),
            reference_hydrogen_counts=MappingProxyType(hydrogen_counts),
            hydrogen_complete=sum(map(len, attached.values())) == sum(hydrogen_counts.values()),
            reference_molecule=molecule,
        )
    )
