"""Conservative automatic adoption of rigidly placed molecular records."""

from __future__ import annotations

from typing import Any

import numpy as np
from rdkit import Chem

from .host_adapter import HostError


def _read(record: bytes) -> Any:
    block, _, rest = record.replace(b"\r\n", b"\n").partition(b"\n$$$$")
    if rest.strip() or b"\x00" in block or block.count(b"\nM  END") != 1:
        raise ValueError
    mol = Chem.MolFromMolBlock(block.decode(), sanitize=True, removeHs=False, strictParsing=True)
    if (
        mol is None
        or mol.GetNumAtoms() > 512
        or mol.GetNumConformers() != 1
        or not mol.GetConformer().Is3D()
        or not np.isfinite(mol.GetConformer().GetPositions()).all()
        or mol.GetStereoGroups()
        or len(Chem.GetMolFrags(mol)) != 1
    ):
        raise ValueError
    for atom in mol.GetAtoms():
        if atom.GetAtomicNum() == 0 or atom.GetNumRadicalElectrons() or atom.GetAtomMapNum():
            raise ValueError
    for bond in mol.GetBonds():
        if bond.GetBondTypeAsDouble() not in (1, 1.5, 2, 3):
            raise ValueError
    mol = Chem.RemoveHs(mol)
    if any(atom.GetAtomicNum() == 1 for atom in mol.GetAtoms()):
        raise ValueError
    for stereo in Chem.FindPotentialStereo(mol):
        if stereo.specified != Chem.StereoSpecified.Specified or stereo.type not in {
            Chem.StereoType.Atom_Tetrahedral,
            Chem.StereoType.Bond_Double,
        }:
            raise ValueError
    geometry = Chem.Mol(mol)
    Chem.RemoveStereochemistry(geometry)
    Chem.AssignStereochemistryFrom3D(geometry, replaceExistingTags=True)
    if Chem.MolToSmiles(mol) != Chem.MolToSmiles(geometry):
        raise ValueError
    return mol


def verify_identity(source: bytes, output: bytes) -> None:
    """Only a unique heavy-atom match and proper rigid movement qualify automatically.

    SDF coordinate rounding to four decimal places can perturb each pair by
    0.0001 Å per axis. Changed conformers require explicit manual inspection.
    """
    try:
        before, after = _read(source), _read(output)
        if Chem.MolToSmiles(before) != Chem.MolToSmiles(after):
            raise ValueError
        matches = after.GetSubstructMatches(before, useChirality=True, uniquify=False, maxMatches=2)
        if len(matches) != 1 or before.GetNumAtoms() != after.GetNumAtoms():
            raise ValueError
        x = before.GetConformer().GetPositions()
        y = after.GetConformer().GetPositions()[list(matches[0])]
        x -= x.mean(axis=0)
        y -= y.mean(axis=0)
        u, _, vt = np.linalg.svd(x.T @ y)
        if np.linalg.det(u @ vt) < 0:
            u[:, -1] *= -1
        residual = x @ (u @ vt) - y
        if np.mean(np.sum(residual**2, axis=1)) > 3e-8:
            raise ValueError
    except (RuntimeError, ValueError, TypeError, OverflowError, np.linalg.LinAlgError):
        raise HostError("structure_identity_unverified") from None
