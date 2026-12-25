"""Per-mobile decisions on the same fixed, immutable reference."""

from types import SimpleNamespace

import pytest
from neistra_core.alignment.ligand import LigandOptions, align_ligand, prepare_reference
from neistra_core.alignment.ligand.mapping import rdFMCS

from tests.scientific.test_ligand_alignment_mapping import model

AUTO = LigandOptions(kind="ligand")


def test_mixed_mobile_suitability_is_independent():
    ref = model("OCCOc1ccccc1")
    prepared = prepare_reference(ref, AUTO)
    original = ref.to_bytes()
    for smiles, expected in [
        ("OCCOc1ccccc1", "identical"),
        ("OCCOc1ccc(F)cc1", "scaffold"),
        ("CC(C)(C)C(=O)O", "combined"),
        ("CCCCCC", "shape"),
    ]:
        mob = model(smiles, reverse=True)
        report, result = align_ligand(ref, mob, "mobile", AUTO, prepared_reference=prepared)
        assert report.method == expected and report.reason
        assert (report.rmsd is None) == (expected in {"shape", "combined"})
        assert (report, result) == align_ligand(ref, mob, "mobile", AUTO)
    with pytest.raises(ValueError, match="connected"):
        align_ligand(ref, model("CCC.CCC"), "bad", AUTO, prepared_reference=prepared)
    assert ref.to_bytes() == original


def test_automatic_does_not_hide_stereo_difference_or_timeout(monkeypatch):
    ref = model("F/C=C/F")
    report, _ = align_ligand(ref, model("F/C=C\\F"), "other", AUTO)
    assert report.method == "shape" and report.rmsd is None
    assert any("Stereo" in w for w in report.warnings)
    monkeypatch.setattr(rdFMCS, "FindMCS", lambda *args: SimpleNamespace(canceled=True))
    with pytest.raises(ValueError, match="timed out"):
        align_ligand(ref, model("CCC"), "bad", AUTO)


def test_user_override_does_not_reselect_by_score():
    ref = model("Fc1ccccc1")
    mob = model("Oc1ccccc1")
    report, _ = align_ligand(ref, mob, "mobile", LigandOptions(kind="ligand", method="shape"))
    assert report.method == "shape" and report.rmsd is None
    with pytest.raises(ValueError, match="differ"):
        align_ligand(ref, mob, "mobile", LigandOptions(kind="ligand", method="identical"))
