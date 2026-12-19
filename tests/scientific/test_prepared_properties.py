"""Consumer contracts for an observed phenyl phosphate, independent of project state."""

import re

import pytest
from neistra_core.ligand_properties.calculate import calculate_properties
from neistra_core.ligands import prepared_instance
from neistra_core.ligands.ccd_catalog import CCD_CATALOG_UNAVAILABLE, CcdCatalogError, CcdComponent
from neistra_core.ligands.chemistry import depict_qualified, prepare_chemistry

from tests.scientific.test_prepared_instance import _context, _source


@pytest.mark.parametrize("fragment", [True, False])
def test_interpreted_current_values_and_drawing(
    monkeypatch: pytest.MonkeyPatch, fragment: bool,
) -> None:
    ctx = _context(monkeypatch, fragment)
    ids = sorted(ctx.atoms)
    before = ctx.structure.to_bytes()
    original = _source()
    chemistry = prepare_chemistry(ctx.structure, original_bytes=original)
    graph = chemistry.qualify(ids)
    assert graph.formula == "C6H5O4P-2" and graph.formal_charge == -2
    assert graph.interpretation is not None
    assert graph.provenance == ("prepared_fragment:ZZ1:1" if fragment else "prepared_current:ZZ1")
    report = calculate_properties(ctx.structure, ids, original_bytes=original)
    assert report.model_status == "qualified" and report.ccd_reference is None
    assert report.contains_formally_charged_atoms
    assert ("prepared_missing_heavy_1" in report.provenance) == fragment
    assert len(report.values) == 14 and all(row.status == "ready" for row in report.values)
    assert report.get_value("formal_charge").value == -2
    assert report.get_value("heavy_atom_count").value == 11
    assert report.get_value("aromatic_ring_count").value == 1
    assert report.get_value("hbd").value == 0
    drawing = depict_qualified(chemistry.qualify_depiction(ids, qualified=graph))
    assert drawing.svg and drawing.input_hash == graph.input_hash
    assert {int(key) for key in re.findall(r"atom-(\d+)", drawing.svg)} == set(range(11))
    assert graph.molecule.GetNumAtoms() == 16
    assert ctx.structure.to_bytes() == before


def test_source_order_conflict_retires_content_but_retains_counts(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ctx = _context(monkeypatch, False)
    ids = sorted(ctx.atoms)
    before = calculate_properties(ctx.structure, ids, original_bytes=_source())
    changed = _source("order")
    report = calculate_properties(ctx.structure, ids, original_bytes=changed)
    assert report.input_hash != before.input_hash
    assert report.get_value("carbon_count").value == 6
    assert report.get_value("formal_charge").value is None
    assert report.get_value("molecular_weight").value is None
    assert report.model_reason
    assert prepare_chemistry(ctx.structure, original_bytes=changed).qualify_depiction(
        ids,
    ).status == "unavailable"


def test_catalog_read_failure_survives_to_retry_boundary(monkeypatch: pytest.MonkeyPatch) -> None:
    ctx = _context(monkeypatch, False)

    def unavailable(code: str) -> CcdComponent:
        raise CcdCatalogError(code)

    with monkeypatch.context() as patch:
        patch.setattr(prepared_instance, "load_component", unavailable)
        result = calculate_properties(ctx.structure, sorted(ctx.atoms), original_bytes=_source())
        assert result.ccd_reference_reason == CCD_CATALOG_UNAVAILABLE
        assert result.model_reason == CCD_CATALOG_UNAVAILABLE
    recovered = calculate_properties(ctx.structure, sorted(ctx.atoms), original_bytes=_source())
    assert recovered.model_reason is None and recovered.ccd_reference_reason is None
