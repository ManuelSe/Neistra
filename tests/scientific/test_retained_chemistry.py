"""Site continuity on prepared coordinates and independent phosphate controls."""

from pathlib import Path

import pytest
from neistra_core.adapters.macromolecular import MmcifAdapter, PdbAdapter
from neistra_core.chemistry_intent import choose_order, read_intent, store_intent
from neistra_core.modeling_metadata import update_bond_exclusions
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.retained_chemistry import (
    prune_evidence,
    retained_facts,
    validate_evidence,
    with_evidence,
)

from .test_prepared_instance import _context, _source


@pytest.fixture(scope="module")
def pn0() -> tuple[bytes, NormalizedStructureV1, NormalizedStructureV1]:
    raw = (Path(__file__).parents[1] / "fixtures/hydrogens/3tda-prepared.pdb").read_bytes()
    model = PdbAdapter().parse(raw, "3tda-prepared.pdb").structures[0]
    h181 = next(a.id for a in model.atoms if a.name == "H181" and a.id == 7494)
    return raw, model, with_evidence(model, raw, [h181])


def _replace(s: NormalizedStructureV1, i: int, element: str) -> NormalizedStructureV1:
    return s.model_copy(
        update={
            "atoms": [
                a.model_copy(update={"element": element}) if a.id == i else a for a in s.atoms
            ]
        }
    )


def test_source_replay_after_substitution(
    pn0: tuple[bytes, NormalizedStructureV1, NormalizedStructureV1],
) -> None:
    raw, model, s = pn0
    assert "neistra_retained" not in model.metadata
    charges, orders, links = retained_facts(s)
    assert len(charges) == 49 and set(charges.values()) == {0}
    assert len(orders) == 51 and list(orders.values()).count(1.5) == 12 and links == {88}
    edited = prune_evidence(_replace(s, 7494, "C"))
    validate_evidence(edited, raw)
    charges, orders, links = retained_facts(edited)
    assert 7494 not in charges and 7477 not in charges and charges[7470] == 0
    assert 137 not in orders and orders[135] == orders[127] == orders[128] == 2
    assert list(orders.values()).count(1.5) == 12 and links == {88}
    legacy = with_evidence(_replace(model, 7494, "C"), raw, [7494])
    assert legacy.metadata == edited.metadata
    assert retained_facts(legacy, [7494])[2] == {88}
    assert retained_facts(legacy, [7470]) == ({7470: 0}, {111: 1.5, 133: 1.5}, frozenset({88}))
    assert retained_facts(prune_evidence(_replace(edited, 7417, "C")))[2] == set()


def test_ring_cut_and_recreation(
    pn0: tuple[bytes, NormalizedStructureV1, NormalizedStructureV1],
) -> None:
    _, _, s = pn0
    ring = next(b for b in s.bonds if b.id == 99)
    shortened = s.model_copy(update={"bonds": [b for b in s.bonds if b != ring]})
    cut = update_bond_exclusions(s, shortened)
    with pytest.raises(ValueError):
        validate_evidence(cut)
    cut = prune_evidence(cut)
    validate_evidence(cut)
    _, orders, _ = retained_facts(cut)
    assert 99 not in orders and 1.5 not in orders.values() and orders[135] == 2
    replacement = ring.model_copy(update={"id": s.bonds[-1].id + 1})
    added = cut.model_copy(update={"bonds": [*cut.bonds, replacement]})
    after = prune_evidence(update_bond_exclusions(cut, added))
    assert replacement.id not in retained_facts(after)[1]


def test_explicit_unknown_then_reset(
    pn0: tuple[bytes, NormalizedStructureV1, NormalizedStructureV1],
) -> None:
    _, _, s = pn0

    def change(model: NormalizedStructureV1, reset: bool) -> NormalizedStructureV1:
        intent = read_intent(model)
        bonds = [choose_order(intent, b, None, reset) if b.id == 99 else b for b in model.bonds]
        return prune_evidence(store_intent(model.model_copy(update={"bonds": bonds}), intent))

    overridden = change(s, False)
    validate_evidence(overridden)
    assert 1.5 not in retained_facts(overridden)[1].values()
    assert retained_facts(change(overridden, True)) == retained_facts(s)


def test_forged_source_or_facts(
    pn0: tuple[bytes, NormalizedStructureV1, NormalizedStructureV1],
) -> None:
    raw, _, s = pn0
    forged = s.model_copy(deep=True)
    forged.metadata["neistra_retained"]["groups"][0]["sites"][0]["charge"] = 2
    with pytest.raises(ValueError):
        validate_evidence(forged)
    forged = s.model_copy(deep=True)
    forged.metadata["neistra_retained"]["source"] = "0" * 64
    with pytest.raises(ValueError):
        validate_evidence(forged, raw)


@pytest.mark.parametrize("fragment", [True, False])
def test_prepared_phosphate(monkeypatch: pytest.MonkeyPatch, fragment: bool) -> None:
    ctx = _context(monkeypatch, fragment)
    model = with_evidence(ctx.structure, _source(), [1])
    charges, orders, _ = retained_facts(model)
    assert charges[15] == charges[16] == -1
    assert list(orders.values()).count(1.5) == 6
    assert list(orders.values()).count(2.0) == 1
    validate_evidence(model, _source())
    partial = _context(monkeypatch, fragment, "partial")
    assert retained_facts(with_evidence(partial.structure, _source("partial"), [1])) == (
        {},
        {},
        frozenset(),
    )


def test_mmcif_coordination_without_inventing_internal_edges() -> None:
    raw = (Path(__file__).parents[1] / "fixtures/complex/3hs4.cif").read_bytes()
    model = MmcifAdapter().parse(raw, "3hs4.cif").structures[0]
    supported = with_evidence(model, raw, [2098])
    validate_evidence(supported, raw)
    charges, orders, links = retained_facts(supported)
    assert charges[2098] == 0 and orders == {}
    assert {(b.atom_1_id, b.atom_2_id) for b in model.bonds if b.id in links} == {(2087, 2098)}
