from typing import Any

import pytest
from neistra_api.host_adapter import HostError
from neistra_api.host_identity import verify_identity
from rdkit import Chem
from rdkit.Chem import AllChem


def _mol(smiles: str) -> Any:
    mol = Chem.AddHs(Chem.MolFromSmiles(smiles))
    toolkit: Any = AllChem
    assert toolkit.EmbedMolecule(mol, randomSeed=99) == 0
    return mol


def _sdf(mol: Any) -> bytes:
    return (Chem.MolToMolBlock(mol) + "$$$$\n").encode()


def test_reordered_rigid_coordinates_and_explicit_hydrogens() -> None:
    mol = _mol("[NH3+][C@@H](C)C(=O)[O-]")
    original = _sdf(Chem.RemoveHs(mol))
    conf = mol.GetConformer()
    for i in range(mol.GetNumAtoms()):
        x, y, z = conf.GetAtomPosition(i)
        conf.SetAtomPosition(i, (-y + 2, x - 1, z + 5))
    verify_identity(
        original, _sdf(Chem.RenumberAtoms(mol, list(reversed(range(mol.GetNumAtoms())))))
    )
    for i in range(mol.GetNumAtoms()):
        x, y, z = conf.GetAtomPosition(i)
        conf.SetAtomPosition(i, (-x, y, z))
    with pytest.raises(HostError):
        verify_identity(original, _sdf(mol))


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("[NH3+][C@@H](C)C(=O)[O-]", "[NH3+][C@H](C)C(=O)[O-]"),
        ("F/C=C/Cl", "F/C=C\\Cl"),
        ("NCC(=O)O", "[NH3+]CC(=O)[O-]"),
        ("CCO", "CCN"),
        ("CCO", "C[13CH2]O"),
        ("CCC", "CCC"),
    ],
)
def test_changed_or_ambiguous(a: str, b: str) -> None:
    with pytest.raises(HostError):
        verify_identity(_sdf(_mol(a)), _sdf(_mol(b)))


def test_nonrigid_or_extra_records() -> None:
    mol = _mol("CCO")
    original = _sdf(mol)
    mol.GetConformer().SetAtomPosition(0, (2, 1, 5))
    for output in [_sdf(mol), original + original, b"invalid"]:
        with pytest.raises(HostError):
            verify_identity(original, output)
