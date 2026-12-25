"""Rigid correspondence controls independent of report scoring."""

from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from neistra_core.adapters.defaults import create_default_registry
from neistra_core.adapters.rdkit_common import mol_to_normalized
from neistra_core.alignment.ligand import LigandOptions, align_ligand
from neistra_core.alignment.ligand.graph import reference_graph
from neistra_core.alignment.ligand.mapping import rdFMCS
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.transforms import transform_structure
from rdkit import Chem
from rdkit.Chem import AllChem


def model(smiles: str, reverse: bool = False) -> NormalizedStructureV1:
    mol = Chem.AddHs(Chem.MolFromSmiles(smiles))
    assert AllChem.EmbedMolecule(mol, randomSeed=261) == 0
    mol = Chem.RemoveHs(mol)
    if reverse:
        mol = Chem.RenumberAtoms(mol, list(reversed(range(mol.GetNumAtoms()))))
    return mol_to_normalized(mol, filename="sites.sdf", format_name="sdf")


EXACT = LigandOptions(kind="ligand", method="identical")
COMMON = LigandOptions(kind="ligand", method="scaffold")


def distances(coords):
    arr = np.asarray(coords)
    return np.linalg.norm(arr[:, None] - arr, axis=2)


def test_permuted_proper_transform_on_all_frames():
    ref = model("F[C@](Cl)(Br)I")
    original = model("F[C@](Cl)(Br)I", reverse=True)
    rotated = transform_structure(
        original, range(1, 6), translation=(3, -4, 2), rotation_degrees=(5, 62, 30)
    )
    other = original.conformers[0].model_copy(update={"id": 12})
    mobile = rotated.model_copy(update={"conformers": [other, *rotated.conformers]})
    before = mobile.to_bytes(), ref.to_bytes()
    report, result = align_ligand(ref, mobile, "B", EXACT)
    assert report.atom_pairs == [(i, 6 - i) for i in range(1, 6)]
    assert report.rmsd < 1e-6
    assert report.reference_coverage == report.mobile_coverage == 1
    np.testing.assert_allclose(result.active_coordinates[::-1], ref.active_coordinates, atol=1e-6)
    for old, new in zip(mobile.conformers, result.conformers, strict=True):
        np.testing.assert_allclose(
            distances(old.coordinates), distances(new.coordinates), atol=1e-6
        )

        def signed(xyz):
            return np.linalg.det(np.asarray(xyz[:3]) - xyz[3])

        assert signed(old.coordinates) == pytest.approx(signed(new.coordinates))
        assert old.coordinates != new.coordinates
    assert before == (mobile.to_bytes(), ref.to_bytes())


def test_symmetry_and_scaffold():
    ring = model("c1ccccc1")
    report, _ = align_ligand(ring, ring, "B", EXACT)
    assert any("Ambiguous" in w for w in report.warnings)
    assert report.rmsd < 1e-6
    report, _ = align_ligand(model("Oc1ccccc1"), model("Fc1ccccc1"), "B", COMMON)
    assert len(report.atom_pairs) == 6
    assert report.reference_coverage == report.mobile_coverage == pytest.approx(6 / 7)
    assert all(a != 1 and b != 1 for a, b in report.atom_pairs)
    with pytest.raises(ValueError, match="Inadequate"):
        align_ligand(ring, model("CCCC"), "B", COMMON)


@pytest.mark.parametrize(
    ("left", "right"),
    [("F/C=C/F", "F/C=C\\F"), ("C[C@@H](F)Cl", "C[C@H](F)Cl"), ("C[13CH2]O", "CCO")],
)
def test_identity_and_common_graph_respect_isotope_and_stereo(left, right):
    ref, mob = model(left), model(right)
    for opt in [EXACT, COMMON]:
        with pytest.raises(ValueError, match="isotope"):
            align_ligand(ref, mob, "B", opt)
    assert align_ligand(ref, ref, "B", EXACT)[0].rmsd < 1e-6


def test_conflicting_geometry_and_incomplete_chemistry():
    mol = model("F/C=C/F")
    bonds = [b.model_copy(update={"stereo": "Z"}) if b.order == 2 else b for b in mol.bonds]
    with pytest.raises(ValueError, match="E/Z"):
        align_ligand(mol, mol.model_copy(update={"bonds": bonds}), "B", EXACT)
    atoms = [a.model_copy(update={"formal_charge": None}) for a in mol.atoms]
    with pytest.raises(ValueError, match="formal charges"):
        align_ligand(mol, mol.model_copy(update={"atoms": atoms}), "B", COMMON)


def test_cancelled_mcs_cannot_produce_result(monkeypatch):
    monkeypatch.setattr(rdFMCS, "FindMCS", lambda *args: SimpleNamespace(canceled=True))
    with pytest.raises(ValueError, match="timed out"):
        align_ligand(model("CCCC"), model("CCCO"), "B", COMMON)


def test_manual_pairs_require_matching_distinct_noncollinear_heavy_atoms():
    mol = model("CCCO")
    for wrong in [[(1, 1), (1, 2), (3, 3)], [(1, 1), (2, 2), (3, 8)], [(1, 1), (2, 2)]]:
        with pytest.raises(ValueError):
            align_ligand(
                mol, mol, "B", LigandOptions(kind="ligand", method="manual", pairs={"B": wrong})
            )
    options = LigandOptions(kind="ligand", method="manual", pairs={"B": [(1, 1), (2, 2), (3, 3)]})
    assert align_ligand(mol, mol, "B", options)[0].rmsd < 1e-6
    coords = [(float(i), 0.0, 0.0) for i in range(4)]
    line = mol.model_copy(
        update={
            "atoms": [
                a.model_copy(update={"coordinates": x})
                for a, x in zip(mol.atoms, coords, strict=True)
            ],
            "conformers": [mol.conformers[0].model_copy(update={"coordinates": coords})],
        }
    )
    for args in [(mol, line), (line, mol)]:
        with pytest.raises(ValueError, match="noncollinear"):
            align_ligand(*args, "B", options)


def test_embedded_btn_uses_only_observed_sites():
    path = Path("tests/fixtures/complex/1stp.pdb")
    data = path.read_bytes()
    model_ = create_default_registry().for_filename(path.name).parse(data, path.name).structures[0]
    rid = next(r.id for r in model_.residues if r.name == "BTN")
    selected = [a.id for a in model_.atoms if a.residue_id == rid]
    original = model_.to_bytes()
    graph = reference_graph(model_, selected, data)
    assert len(graph.ids) == 16
    assert set(graph.ids) == set(selected)
    assert "dictionary" in graph.warnings[0]
    coords = {a.id: a.coordinates for a in model_.atoms}
    assert list(graph.points) == [coords[i] for i in graph.ids]
    unknown = reference_graph(model_, selected, None, manual=True)
    assert unknown.mol is None and "positions only" in unknown.warnings[0]
    assert model_.to_bytes() == original


@pytest.mark.parametrize("method", ["identical", "automatic", "manual"])
def test_opposite_rotamers_get_the_best_proper_rotation(method):
    from rdkit.Chem import rdMolTransforms
    from scipy.spatial.transform import Rotation

    molecule = Chem.AddHs(Chem.MolFromSmiles("CCCO"))
    assert AllChem.EmbedMolecule(molecule, randomSeed=269) == 0
    molecule = Chem.RemoveHs(molecule)

    def rotamer(degrees):
        rdMolTransforms.SetDihedralDeg(molecule.GetConformer(), 0, 1, 2, 3, degrees)
        return mol_to_normalized(molecule, filename="rotamer.sdf", format_name="sdf")

    ref, mob = rotamer(60), rotamer(-60)
    a, b = np.asarray(ref.active_coordinates), np.asarray(mob.active_coordinates)
    # The unconstrained minimum is a reflection. A real rotation must leave residual.
    fit, rss = Rotation.align_vectors(a - a.mean(axis=0), b - b.mean(axis=0))
    assert rss > 0.1
    options = LigandOptions(
        kind="ligand", method=method, pairs={"B": [(i, i) for i in range(1, 5)]}
    )
    report, after = align_ligand(ref, mob, "B", options)
    assert report.rmsd == pytest.approx(rss / 2, abs=1e-8)
    np.testing.assert_allclose(
        after.active_coordinates, fit.apply(b - b.mean(axis=0)) + a.mean(axis=0), atol=1e-8
    )


@pytest.mark.parametrize("method", ["scaffold", "automatic"])
def test_alkene_scaffold_keeps_the_full_matching_e_double_bond(method):
    report, _ = align_ligand(
        model("F/C=C/CC"), model("F/C=C/CCC"), "B", LigandOptions(kind="ligand", method=method)
    )
    assert report.method == "scaffold" and len(report.atom_pairs) == 5


def test_alkene_scaffold_checks_the_relative_sides_of_mapped_substituents():
    with pytest.raises(ValueError):
        align_ligand(model("Cl/C(F)=C/F"), model("Cl/C(Br)=C\\F"), "B", COMMON)


@pytest.mark.parametrize(
    ("left", "right", "count"),
    [
        ("F/C=C/[C@@H](Cl)C", "F/C=C/[C@@H](Cl)CC", 6),
        ("Cl/C(F)=C/F", "Cl/C(Br)=C/F", 4),
    ],
)
def test_scaffold_retains_matching_mapped_sides_across_priority_changes(left, right, count):
    ref, mob = model(left), model(right)
    for a, b in [(ref, mob), (mob, ref)]:
        report, _ = align_ligand(a, b, "B", COMMON)
        assert len(report.atom_pairs) == count


def test_scaffold_rejects_opposite_tetrahedral_geometry_in_analogues():
    with pytest.raises(ValueError, match="stereo"):
        align_ligand(model("F/C=C/[C@@H](Cl)C"), model("F/C=C/[C@H](Cl)CC"), "B", COMMON)
