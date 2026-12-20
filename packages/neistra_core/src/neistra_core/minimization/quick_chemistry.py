"""Bounded temporary ligand interpretation; failed drafts remain explicit repair models."""

from __future__ import annotations

from typing import Any

import numpy as np
from rdkit import Chem
from rdkit.Chem import AllChem
from scipy.spatial import cKDTree  # type: ignore[import-untyped]

from neistra_core.adapters.rdkit_common import normalized_to_mol
from neistra_core.hydrogen_protection import protection_facts
from neistra_core.minimization.contracts import CalculationError
from neistra_core.minimization.quick_protein import cap_boundaries
from neistra_core.molecular import NormalizedStructureV1

all_chem: Any = AllChem


def interpret(
    source: NormalizedStructureV1,
    projected: NormalizedStructureV1,
    members: set[int],
    protein: set[int],
    allow_repair: bool,
    coordination: frozenset[int] = frozenset(),
) -> tuple[Any, str, int, list[str]]:
    mol = normalized_to_mol(projected)
    assumptions = []
    facts = protection_facts(source)
    for atom, native in zip(projected.atoms, mol.GetAtoms(), strict=True):
        fact = facts.get(atom.id)
        if fact and fact.matches(atom):
            if fact.isotope is not None:
                native.SetIsotope(fact.isotope)
            if fact.radical_electrons is not None:
                native.SetNumRadicalElectrons(fact.radical_electrons)
    original = Chem.Mol(mol)
    cap_count = 0
    try:
        if cKDTree(np.asarray(projected.active_coordinates)).query_pairs(1e-6):
            raise ValueError("Coincident sites require geometric repair")
        for bond in projected.bonds:
            if bond.id in coordination:
                raise ValueError(
                    f"Unsupported metal coordination at bond {bond.id} "
                    f"(atoms {bond.atom_1_id}, {bond.atom_2_id})."
                )
        for bond in projected.bonds:
            if bond.order not in {1.0, 1.5, 2.0, 3.0} or bond.aromatic != (bond.order == 1.5):
                raise ValueError(
                    f"Assign or reset order at bond {bond.id} "
                    f"(atoms {bond.atom_1_id}, {bond.atom_2_id})"
                )
        for site in projected.atoms:
            if site.formal_charge is None:
                raise ValueError(f"Assign or reset formal charge at atom {site.id}")
        mol, cap_count = cap_boundaries(mol, source, members, protein)
        Chem.SanitizeMol(mol)
        deleted = {
            i for r in source.inferences if r.code == "model_hydrogen_deleted" for i in r.atom_ids
        }
        for i, atom in enumerate(projected.atoms):
            fact = facts.get(atom.id)
            native = mol.GetAtomWithIdx(i)
            if native.GetFormalCharge() != atom.formal_charge:
                raise ValueError(f"Sanitization changed charge at atom {atom.id}. Check order.")
            if atom.element == "C" and atom.formal_charge and native.GetNumImplicitHs():
                raise ValueError(f"Complete charged carbon {atom.id} explicitly before minimizing.")
            if atom.id in deleted and native.GetNumImplicitHs():
                raise ValueError(f"Atom {atom.id} has deliberately removed H. Review its valence.")
            if (
                fact
                and fact.matches(atom)
                and (
                    (fact.isotope is not None and fact.isotope != native.GetIsotope())
                    or (
                        fact.radical_electrons is not None
                        and fact.radical_electrons != native.GetNumRadicalElectrons()
                    )
                )
            ):
                raise ValueError("Interpretation conflicts with known isotope/radical state")
        before = mol.GetNumAtoms()
        mol = Chem.AddHs(mol, addCoords=True)
        if mol.GetNumAtoms() > before:
            assumptions.append(f"Added {mol.GetNumAtoms() - before} calculation-only hydrogens")
        if any(a.GetNumRadicalElectrons() for a in mol.GetAtoms()):
            raise ValueError("Radical force-field coverage is not established")
        if all_chem.MMFFHasAllMoleculeParams(mol):
            return mol, "MMFF94", cap_count, assumptions
        if all_chem.UFFHasAllMoleculeParams(mol):
            assumptions.append(
                "MMFF94 parameters unavailable; UFF omits electrostatic interactions"
            )
            return mol, "UFF", cap_count, assumptions
        raise ValueError("Native MMFF94/UFF parameters unavailable")
    except (ValueError, RuntimeError) as error:
        if not allow_repair:
            raise CalculationError(
                "chemistry_unresolved", f"Quick chemistry requires approximate repair: {error}"
            ) from error
        # Use exactly the observed source graph in repair, including stale aromatic flags.
        original.UpdatePropertyCache(strict=False)
        Chem.GetSymmSSSR(original)
        assumptions.append(
            f"Approximate repair: {error}; no force-field/protonation or metal coordination claim"
        )
        if any(b.order is None for b in projected.bonds):
            assumptions.append("Unknown bonds use single-like covalent-radius repair lengths")
        return original, "repair", 0, assumptions
