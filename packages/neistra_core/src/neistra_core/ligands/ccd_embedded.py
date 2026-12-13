"""Use explicit deposited component chemistry as a compatibility constraint."""

from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass

import gemmi
from rdkit import Chem

from neistra_core.ligands.ccd_catalog import CcdComponent

_ATOM_CONFLICT = "ccd_embedded_atom_conflict"
_BOND_CONFLICT = "ccd_embedded_bond_conflict"
_ORDER = {"SING": 1.0, "DOUB": 2.0, "TRIP": 3.0, "AROM": 1.5}
_BOND_TYPE = {
    1.0: Chem.BondType.SINGLE,
    2.0: Chem.BondType.DOUBLE,
    3.0: Chem.BondType.TRIPLE,
    1.5: Chem.BondType.AROMATIC,
}


def _component_rows(
    block: gemmi.cif.Block, category: str, fields: tuple[str, ...], codes: set[str],
) -> tuple[dict[str, list[tuple[str, ...]]], bool]:
    rows = block.find(category, ["comp_id", *(f"?{field}" for field in fields)])
    if not len(rows):
        return {}, not len(block.find_mmcif_category(category))
    by_code: dict[str, list[tuple[str, ...]]] = defaultdict(list)
    for row in rows:
        code = gemmi.cif.as_string(row[0]).upper()
        if not code:
            # An unowned explicit row cannot be ruled out for any candidate.
            return {}, False
        if code in codes:
            by_code[code].append(tuple(
                gemmi.cif.as_string(row[i]) if row.has(i) else ""
                for i in range(1, len(fields) + 1)
            ))
    return by_code, True


def _atom_rows_agree(component: CcdComponent, rows: list[tuple[str, ...]]) -> bool:
    atoms = {atom.name: atom for atom in component.atoms}
    seen: set[str] = set()
    for name, element, charge, aromatic, stereo in rows:
        atom = atoms.get(name)
        if (
            atom is None or name in seen
            or element.capitalize() not in {"", atom.element}
            or aromatic.upper() not in {"", "Y" if atom.aromatic else "N"}
            or stereo.upper() not in {"", atom.stereo}
        ):
            return False
        if charge and (
            re.fullmatch(r"[+-]?[0-9]{1,8}", charge) is None or int(charge) != atom.charge
        ):
            return False
        seen.add(name)
    return True


def _equivalent_aromatic_orders(
    component: CcdComponent, alternatives: dict[tuple[str, str], float],
) -> bool:
    # All atom identities, charges and explicit hydrogens retain their CCD values.
    # Reperception must recover the same named aromatic atoms and bonds.
    graph = Chem.RWMol()
    positions: dict[str, int] = {}
    try:
        for atom in component.atoms:
            site = Chem.Atom(atom.element)
            site.SetFormalCharge(atom.charge)
            site.SetNoImplicit(True)
            positions[atom.name] = int(graph.AddAtom(site))
        for bond in component.bonds:
            key = (bond.first, bond.second)
            graph.AddBond(positions[bond.first], positions[bond.second],
                          _BOND_TYPE[alternatives.get(key, bond.order)])
        Chem.SanitizeMol(graph)
    except (KeyError, RuntimeError, ValueError):
        return False
    return all(
        graph.GetAtomWithIdx(positions[atom.name]).GetIsAromatic() == atom.aromatic
        and graph.GetAtomWithIdx(positions[atom.name]).GetNumRadicalElectrons() == 0
        for atom in component.atoms
    ) and all(
        graph.GetBondBetweenAtoms(positions[bond.first], positions[bond.second]).GetIsAromatic()
        == bond.aromatic for bond in component.bonds
    )


def _bond_rows_agree(component: CcdComponent, rows: list[tuple[str, ...]]) -> bool:
    bonds = {(bond.first, bond.second): bond for bond in component.bonds}
    seen: set[tuple[str, str]] = set()
    alternatives: dict[tuple[str, str], float] = {}
    changed_kekule_order = False
    for first, second, order_text, aromatic, stereo in rows:
        key = (first, second) if first < second else (second, first)
        bond = bonds.get(key)
        if (
            bond is None or key in seen
            or aromatic.upper() not in {"", "Y" if bond.aromatic else "N"}
            or stereo.upper() not in {"", bond.stereo}
        ):
            return False
        seen.add(key)
        if not order_text:
            continue
        order = _ORDER.get(order_text.upper())
        if order is None or (order == 1.5 and not bond.aromatic):
            return False
        if order == bond.order:
            continue
        if order != 1.5:
            if not bond.aromatic or aromatic.upper() != "Y" or order not in {1.0, 2.0}:
                return False
            changed_kekule_order = True
        alternatives[key] = order
    return not changed_kekule_order or _equivalent_aromatic_orders(component, alternatives)


@dataclass(frozen=True)
class EmbeddedCcdChemistry:
    """Index native component rows once per original source and candidate set."""

    atoms: dict[str, list[tuple[str, ...]]]
    bonds: dict[str, list[tuple[str, ...]]]
    atoms_attributed: bool
    bonds_attributed: bool

    @classmethod
    def from_block(cls, block: gemmi.cif.Block, codes: set[str]) -> EmbeddedCcdChemistry:
        atoms, atoms_attributed = _component_rows(
            block, "_chem_comp_atom.",
            ("atom_id", "type_symbol", "charge", "pdbx_aromatic_flag", "pdbx_stereo_config"),
            codes,
        )
        bonds, bonds_attributed = _component_rows(
            block, "_chem_comp_bond.",
            ("atom_id_1", "atom_id_2", "value_order", "pdbx_aromatic_flag", "pdbx_stereo_config"),
            codes,
        )
        return cls(atoms, bonds, atoms_attributed, bonds_attributed)

    def conflict(self, component: CcdComponent) -> str | None:
        atoms, bonds = self.atoms.get(component.code), self.bonds.get(component.code)
        if not self.atoms_attributed or (atoms and not _atom_rows_agree(component, atoms)):
            return _ATOM_CONFLICT
        if not self.bonds_attributed or (bonds and not _bond_rows_agree(component, bonds)):
            return _BOND_CONFLICT
        return None
