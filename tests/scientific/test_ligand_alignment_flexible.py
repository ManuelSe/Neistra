"""Independent conformational change, stereochemistry, bounds and failure controls."""

from types import SimpleNamespace

import numpy as np
import pytest
from neistra_core.adapters.rdkit_common import mol_to_normalized
from neistra_core.alignment.ligand import LigandOptions, align_ligand
from neistra_core.alignment.ligand.flexible import TOOLS
from neistra_core.molecular import InferenceRecord
from rdkit import Chem
from rdkit.Chem import AllChem
from scipy.spatial.transform import Rotation

from tests.scientific.test_ligand_alignment_mapping import model

FLEX = LigandOptions(kind="ligand", flexible=True, samples=4)


def test_flexible_only_replaces_active_coordinates_and_replays_exactly():
    mol = Chem.AddHs(Chem.MolFromSmiles("CCOC[C@H](F)Cl"))
    assert AllChem.EmbedMolecule(mol, randomSeed=51) == 0
    mob = mol_to_normalized(mol, filename="mobile.sdf", format_name="sdf")
    original = mob.conformers[0]
    mob = mob.model_copy(
        update={
            "conformers": [original, original.model_copy(update={"id": 47})],
            "active_conformer_id": 47,
        }
    )
    before = mob.to_bytes()
    events = []
    report, after = align_ligand(mob, mob, "B", FLEX, progress=lambda i, n: events.append((i, n)))
    assert mob.to_bytes() == before
    assert events == [(i, 4) for i in range(1, 5)]
    assert report.sampling.seed == 269
    assert report.sampling.active_conformer_id == 47
    assert 0 < report.sampling.accepted <= report.sampling.generated <= 4
    assert "MMFF94" in report.sampling.version
    assert after.active_conformer_id == 47 and after.conformers[0] == original
    assert mob.bonds == after.bonds and mob.annotations == after.annotations
    assert [a.coordinates for a in after.atoms] == after.active_coordinates
    assert [a.model_dump(exclude={"coordinates"}) for a in mob.atoms] == [
        a.model_dump(exclude={"coordinates"}) for a in after.atoms
    ]
    # Independent proper least-squares displacement on the seven heavy sites only.
    x, y = (np.asarray(m.active_coordinates[:7]) for m in (mob, after))
    _, rss = Rotation.align_vectors(x - x.mean(axis=0), y - y.mean(axis=0))
    assert report.sampling.change_rmsd == pytest.approx(rss / np.sqrt(len(x)))
    assert report.sampling.change_rmsd > 0.1
    assert np.linalg.det(x[[3, 5, 6]] - x[4]) * np.linalg.det(y[[3, 5, 6]] - y[4]) > 0
    assert (report, after) == align_ligand(mob, mob, "B", FLEX)


@pytest.mark.parametrize(("smiles", "sign"), [("CCOC/C=C/F", -1), ("CCOC/C=C\\F", 1)])
def test_flexible_preserves_double_bond_geometry(smiles, sign):
    mol = model(smiles)
    _, after = align_ligand(mol, mol, "B", FLEX)
    for frame in (mol, after):
        a, b, c, d = np.asarray(frame.active_coordinates[-4:])
        assert np.sign(np.dot(np.cross(a - b, c - b), np.cross(d - c, c - b))) == sign


@pytest.mark.parametrize("method", ["shape", "combined", "pharmacophore", "manual", "scaffold"])
def test_method_and_manual_constraints_survive_sampling(method):
    mol = model("OCCOc1ccccc1")
    pairs = [(1, 1), (2, 2), (3, 3), (4, 4)] if method == "manual" else []
    options = LigandOptions(kind="ligand", method=method, flexible=True, pairs={"B": pairs})
    report, _ = align_ligand(mol, mol, "B", options)
    assert report.method == method
    assert report.sampling.change_rmsd > 0
    if pairs:
        assert report.atom_pairs == pairs


@pytest.mark.parametrize(
    ("smiles", "error"), [("c1ccccc1", "rotatable"), ("CC1CCCCCCCCC1", "macrocycles")]
)
def test_constrained_mobile_never_reverts_to_rigid(smiles, error):
    mol = model(smiles)
    with pytest.raises(ValueError, match=error):
        align_ligand(mol, mol, "B", FLEX)


def test_declared_deletions_and_unresolved_stereo_are_not_completed():
    mol = model("CCOC/C=C/F")
    removed = mol.model_copy(
        update={
            "inferences": [
                InferenceRecord(code="model_hydrogen_deleted", message="removed", atom_ids=[1])
            ]
        }
    )
    with pytest.raises(ValueError, match="implicit hydrogen"):
        align_ligand(mol, removed, "B", FLEX)
    unresolved = mol.model_copy(
        update={
            "bonds": [
                b.model_copy(update={"stereo": "ANY"}) if b.order == 2 else b for b in mol.bonds
            ]
        }
    )
    with pytest.raises(ValueError, match="ambiguous stereo"):
        align_ligand(mol, unresolved, "B", FLEX)


def test_refuse_failed_generation_or_nonconvergence(monkeypatch):
    mol = model("OCCOc1ccccc1")
    with monkeypatch.context() as m:
        m.setattr(TOOLS, "EmbedMolecule", lambda *args: -1)
        with pytest.raises(ValueError, match="embedding failed"):
            align_ligand(mol, mol, "B", FLEX)
    monkeypatch.setattr(
        TOOLS,
        "MMFFGetMoleculeForceField",
        lambda *args: SimpleNamespace(Minimize=lambda **kwargs: 1),
    )
    with pytest.raises(ValueError, match="did not converge"):
        align_ligand(mol, mol, "B", FLEX)


def test_stop_progress_interrupts_without_mutation():
    mob = model("OCCCC")
    original = mob.to_bytes()

    class Stopped(Exception):
        pass

    def stop(index, total):
        assert (index, total) == (1, 4)
        raise Stopped

    with pytest.raises(Stopped):
        align_ligand(mob, mob, "B", FLEX, progress=stop)
    assert mob.to_bytes() == original
