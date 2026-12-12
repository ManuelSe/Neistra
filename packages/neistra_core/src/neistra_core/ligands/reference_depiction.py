"""Attributed reference drawings for fully matched, supported ligand graphs."""

from __future__ import annotations

import hashlib
from collections import Counter, defaultdict
from dataclasses import dataclass
from functools import lru_cache
from importlib.resources import files
from math import isfinite
from typing import Any

import gemmi
import numpy as np
from rdkit import Chem

from neistra_core.molecular import Atom, Bond, NormalizedStructureV1

_POLICY = "ccd-reference-depiction-v1"
_SOURCES = {
    "PN0": "3862040cfc6100e796b0a9a62ec417b8db54f2ca31a3cde07497f3443162c242",
}
REFERENCE_DEPICTION_POLICY_KEY = (_POLICY, tuple(sorted(_SOURCES.items())))
_ORDERS = {"SING": 1.0, "DOUB": 2.0, "TRIP": 3.0}
_RD_ORDERS = {1.0: Chem.BondType.SINGLE, 2.0: Chem.BondType.DOUBLE, 3.0: Chem.BondType.TRIPLE}


@dataclass(frozen=True)
class ReferenceDrawing:
    molecule: Any
    provenance: str
    reference_key: tuple[str, str, str]


@dataclass(frozen=True)
class _Reference:
    drawing: ReferenceDrawing
    elements: dict[str, str]
    charges: dict[str, int]
    hydrogen_counts: Counter[str]
    bonds: dict[tuple[str, str], tuple[float, bool]]
    stereo: dict[str, tuple[tuple[str, ...], float, float | None]]


def _orientation(
    points: dict[str, tuple[float, float, float]], center: str, neighbors: tuple[str, ...],
) -> float:
    origin = np.asarray(points[center])
    vectors = np.asarray([points[name] for name in neighbors]) - origin
    if len(neighbors) == 4:
        vectors = vectors[:3] - vectors[3]
    lengths = np.linalg.norm(vectors, axis=1)
    if not np.isfinite(lengths).all() or np.any(lengths == 0):
        return 0
    return float(np.linalg.det(vectors / lengths[:, None]))


def _same_orientation(observed: float, reference: float) -> bool:
    return isfinite(observed) and abs(observed) >= 0.05 and observed * reference > 0


@lru_cache(maxsize=len(_SOURCES))
def _reference(component: str) -> _Reference:
    root = files("neistra_core.ligands").joinpath("reference_data")
    payload = root.joinpath(f"{component}.cif").read_bytes()
    digest = hashlib.sha256(payload).hexdigest()
    if digest != _SOURCES[component]:
        raise ValueError("Reference file checksum differs")
    block = gemmi.cif.read_string(payload.decode("ascii")).sole_block()
    atoms = block.get_mmcif_category("_chem_comp_atom.")
    bonds = block.get_mmcif_category("_chem_comp_bond.")
    editable = Chem.RWMol()
    ids: dict[str, int] = {}
    elements, charges, ideal, stereos = {}, {}, {}, {}
    for name, element, charge, x, y, z, config in zip(
        atoms["atom_id"], atoms["type_symbol"], atoms["charge"],
        atoms["pdbx_model_Cartn_x_ideal"], atoms["pdbx_model_Cartn_y_ideal"],
        atoms["pdbx_model_Cartn_z_ideal"], atoms["pdbx_stereo_config"], strict=True,
    ):
        ideal[name] = float(x), float(y), float(z)
        if element == "H":
            continue
        native = Chem.Atom(str(element))
        native.SetProp("ccd_atom_id", str(name))
        native.SetFormalCharge(int(charge))
        native.SetNoImplicit(True)
        ids[name] = int(editable.AddAtom(native))
        elements[name], charges[name] = str(element), int(charge)
        if config in {"R", "S"}:
            stereos[name] = config
    hydrogen_counts: Counter[str] = Counter()
    reference_hydrogens: dict[str, str] = {}
    heavy_bonds = {}
    neighbors: dict[str, list[str]] = defaultdict(list)
    for first, second, order, aromatic, stereo in zip(
        bonds["atom_id_1"], bonds["atom_id_2"], bonds["value_order"],
        bonds["pdbx_aromatic_flag"], bonds["pdbx_stereo_config"], strict=True,
    ):
        if first in ids and second in ids:
            if stereo != "N":
                raise ValueError("Reference bond stereochemistry requires a qualified mapping")
            numeric = _ORDERS[order]
            editable.AddBond(ids[first], ids[second], _RD_ORDERS[numeric])
            a, b = sorted((first, second))
            heavy_bonds[a, b] = numeric, aromatic == "Y"
            neighbors[first].append(second)
            neighbors[second].append(first)
        else:
            if order != "SING" or (first in ids) == (second in ids):
                raise ValueError("Reference hydrogen connectivity is unsupported")
            parent, hydrogen = (first, second) if first in ids else (second, first)
            hydrogen_counts[parent] += 1
            reference_hydrogens[parent] = hydrogen
    for name, count in hydrogen_counts.items():
        editable.GetAtomWithIdx(ids[name]).SetNumExplicitHs(count)
    molecule = editable.GetMol()
    Chem.SanitizeMol(molecule)
    conformer = Chem.Conformer(len(ids))
    for name, atom_id in ids.items():
        conformer.SetAtomPosition(atom_id, ideal[name])
    molecule.AddConformer(conformer)
    Chem.AssignStereochemistryFrom3D(molecule)
    stereo_sites = {}
    for name in ids:
        atom = molecule.GetAtomWithIdx(ids[name])
        expected = stereos.get(name)
        if atom.HasProp("_CIPCode") != bool(expected):
            raise ValueError("Reference configuration does not match its coordinates")
        if expected:
            if atom.GetProp("_CIPCode") != expected:
                raise ValueError("Reference configuration conflicts with the dictionary")
            adjacent = tuple(sorted(neighbors[name]))
            if len(adjacent) not in {3, 4}:
                raise ValueError("Reference tetrahedral neighborhood is incomplete")
            with_hydrogen = (
                _orientation(ideal, name, (*adjacent, reference_hydrogens[name]))
                if len(adjacent) == 3 and hydrogen_counts[name] == 1 else None
            )
            stereo_sites[name] = adjacent, _orientation(ideal, name, adjacent), with_hydrogen
    return _Reference(
        ReferenceDrawing(
            molecule, f"wwpdb_ccd_reference:{component}", (_POLICY, component, digest),
        ),
        elements, charges, hydrogen_counts, heavy_bonds, stereo_sites,
    )


def match_reference_drawing(
    structure: NormalizedStructureV1, atoms: list[Atom], internal_bonds: list[Bond],
) -> ReferenceDrawing | None:
    if structure.source.format.lower() not in {"pdb", "mmcif", "cif"}:
        return None
    residue_ids = {atom.residue_id for atom in atoms}
    if len(residue_ids) != 1:
        return None
    component = next((r.name for r in structure.residues if r.id in residue_ids), "")
    if component not in _SOURCES:
        return None
    reference = _reference(component)
    by_id = {atom.id: atom for atom in atoms}
    heavy = {atom.name: atom for atom in atoms if atom.element != "H"}
    if len(heavy) != sum(atom.element != "H" for atom in atoms):
        return None
    if reference.elements != {name: atom.element for name, atom in heavy.items()}:
        return None
    if any(atom.stereo for atom in atoms) or any(
        atom.formal_charge not in (None, 0 if atom.element == "H" else reference.charges[atom.name])
        for atom in atoms
    ):
        return None

    matched = set()
    hydrogen_counts: Counter[str] = Counter()
    attached_hydrogens: Counter[int] = Counter()
    hydrogen_by_parent: dict[str, Atom] = {}
    for bond in internal_bonds:
        first, second = by_id[bond.atom_1_id], by_id[bond.atom_2_id]
        if bond.inferred or bond.stereo not in {None, "NONE"}:
            return None
        if "H" in {first.element, second.element}:
            hydrogen, parent = (first, second) if first.element == "H" else (second, first)
            if parent.element == "H" or bond.aromatic or bond.order not in {None, 1.0}:
                return None
            attached_hydrogens[hydrogen.id] += 1
            hydrogen_counts[parent.name] += 1
            hydrogen_by_parent[parent.name] = hydrogen
            continue
        a, b = sorted((first.name, second.name))
        pair = a, b
        expected = reference.bonds.get(pair)
        if expected is None or pair in matched:
            return None
        order, aromatic = expected
        if bond.order is not None and (bond.order, bond.aromatic) not in {
            (order, False), (1.5, True) if aromatic else (order, False),
        }:
            return None
        if bond.order is None and bond.aromatic and not aromatic:
            return None
        matched.add(pair)
    if matched != reference.bonds.keys():
        return None
    if len(heavy) != len(atoms) and (
        hydrogen_counts != reference.hydrogen_counts
        or attached_hydrogens != Counter(atom.id for atom in atoms if atom.element == "H")
    ):
        return None
    positions = {atom.id: i for i, atom in enumerate(structure.atoms) if atom.id in by_id}
    active = structure.active_coordinates
    if any(atom.coordinates != active[positions[atom.id]] for atom in atoms):
        return None
    for conformer in structure.conformers:
        points = {name: conformer.coordinates[positions[atom.id]] for name, atom in heavy.items()}
        for center, (neighbors, expected_heavy, expected_with_h) in reference.stereo.items():
            if not _same_orientation(_orientation(points, center, neighbors), expected_heavy):
                return None
            chiral_h = hydrogen_by_parent.get(center)
            if expected_with_h is not None and chiral_h is not None:
                # Use an internal key rather than the editable H display name.
                points[""] = conformer.coordinates[positions[chiral_h.id]]
                actual = _orientation(points, center, (*neighbors, ""))
                if not _same_orientation(actual, expected_with_h):
                    return None
    return reference.drawing
