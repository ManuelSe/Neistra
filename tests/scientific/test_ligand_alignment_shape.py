"""Geometry, chemical overlap and discrete feature support are different objectives."""

import numpy as np
import pytest
from neistra_core.alignment.ligand import LigandOptions, align_ligand
from neistra_core.transforms import transform_structure

from tests.scientific.test_ligand_alignment_mapping import distances, model


@pytest.mark.parametrize("method", ["shape", "combined", "pharmacophore"])
def test_overlap_preserves_mobile_and_reports_only_applicable_scores(method):
    ref = model("Oc1cccc(CO)c1")
    mob = model("Nc1cccc(CO)c1")
    old = mob.to_bytes(), ref.to_bytes()
    options = LigandOptions(kind="ligand", method=method)
    r, result = align_ligand(ref, mob, "B", options)
    assert r.method == method
    assert r.rmsd is None and r.atom_pairs == []
    assert r.reference_coverage is None and r.mobile_coverage is None
    if method == "pharmacophore":
        assert r.shape_score is None
        assert r.matched_features == 5
        assert r.feature_score == pytest.approx(10 / 11)
    else:
        assert 0 < r.shape_score <= 1
        assert r.matched_features is None
        if method == "combined":
            assert 0 < r.feature_score <= 1
        else:
            assert r.feature_score is None
    assert old == (mob.to_bytes(), ref.to_bytes())
    np.testing.assert_allclose(
        distances(result.active_coordinates), distances(mob.active_coordinates), rtol=0, atol=1e-6
    )
    assert (r, result) == align_ligand(ref, mob, "B", options)


def test_combined_objective_changes_orientation_of_divergent_scaffolds():
    ref = model("OCCOc1ccccc1")
    mobile = model("CC(C)(C)C(O)=O")
    shape, a = align_ligand(ref, mobile, "B", LigandOptions(kind="ligand", method="shape"))
    combo, b = align_ligand(ref, mobile, "B", LigandOptions(kind="ligand", method="combined"))
    assert shape.shape_score > 0.5 and combo.feature_score < 0.25
    assert any("Weak chemical" in w for w in combo.warnings)
    assert np.max(np.abs(np.asarray(a.active_coordinates) - b.active_coordinates)) > 0.5


def test_identical_shape_does_not_imply_shared_chemistry():
    ref = model("OCCOc1ccccc1")
    mobile = model("NCCOc1ccccc1")
    shape, _ = align_ligand(ref, mobile, "B", LigandOptions(kind="ligand", method="shape"))
    combo, _ = align_ligand(ref, mobile, "B", LigandOptions(kind="ligand", method="combined"))
    assert shape.shape_score > 0.95 and combo.feature_score < 0.8
    assert any("Symmetry" in w for w in combo.warnings)


def test_do_not_treat_sparse_or_collinear_sites_as_pharmacophore():
    options = LigandOptions(kind="ligand", method="pharmacophore")
    for smiles in ["CCCC", "OCCO"]:
        mol = model(smiles)
        with pytest.raises(ValueError, match=r"feature|pharmacophore"):
            align_ligand(mol, mol, "B", options)
    with pytest.raises(ValueError, match="Feature overlap"):
        align_ligand(
            model("CCCC"), model("CCCC"), "B", LigandOptions(kind="ligand", method="combined")
        )


def test_feature_match_is_spatial_and_does_not_use_an_atom_rmsd():
    ref = model("Nc1ccccc1CO")
    mob = transform_structure(
        ref, [a.id for a in ref.atoms], translation=(4, -6, 8), rotation_degrees=(30, 20, 90)
    )
    r, result = align_ligand(ref, mob, "B", LigandOptions(kind="ligand", method="pharmacophore"))
    assert r.feature_score == 1 and r.rmsd is None
    np.testing.assert_allclose(result.active_coordinates, ref.active_coordinates, atol=1e-6)


def test_repeated_feature_family_does_not_consume_budget_on_duplicate_sites():
    ref = model("C" * 23)
    report, _ = align_ligand(ref, ref, "B", LigandOptions(kind="ligand", method="pharmacophore"))
    assert report.feature_score == pytest.approx(1.0)
    assert any("truncated" in warning for warning in report.warnings)
