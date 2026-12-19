import pytest
from neistra_core.chemistry_intent import KEY, read_intent, validate_intent
from neistra_core.editing.model import (
    DirectMolecularEditor,
    InvalidModelEdit,
    ModelAction,
    ModelBondDelete,
    ModelBondSet,
    ModelCharge,
    ModelDelete,
)
from neistra_core.molecular import NormalizedStructureV1

from tests.support.hydrogen_fixture import model


def apply(
    source: NormalizedStructureV1, ids: list[int], action: ModelAction
) -> NormalizedStructureV1:
    result = (
        DirectMolecularEditor()
        .edit(
            source,
            ids,
            action,
            next_atom_id=100,
            next_bond_id=max(100, max((b.id for b in source.bonds), default=0) + 1),
        )
        .edit.structure
    )
    reopened = NormalizedStructureV1.from_bytes(result.to_bytes())
    validate_intent(reopened)
    return reopened


def test_pin_same_charge_unknown_and_restore_original() -> None:
    source = model("CC")
    pin = ModelCharge(operation="atom.charge.set", charge=0)
    pinned = apply(source, [1], pin)
    assert read_intent(pinned).charges[1].value == 0
    assert KEY not in source.metadata
    with pytest.raises(InvalidModelEdit, match="already"):
        apply(pinned, [1], pin)
    unknown = apply(pinned, [1], ModelCharge(operation="atom.charge.set", charge=None))
    assert unknown.atoms[0].formal_charge is None
    assert read_intent(unknown).charges[1].value is None
    reset = ModelCharge(operation="atom.charge.set", charge=None, automatic=True)
    restored = apply(unknown, [1], reset)
    assert KEY not in restored.metadata and restored.atoms[0] == source.atoms[0]
    assert KEY not in apply(unknown, [1], ModelDelete(operation="atom.delete")).metadata
    with pytest.raises(InvalidModelEdit, match="reset"):
        apply(source, [1], reset)


def test_order_choice_follows_specific_edge_only() -> None:
    source = model("CC")
    pinned = apply(source, [2, 1], ModelBondSet(operation="bond.set", order=1.0))
    unknown = apply(pinned, [1, 2], ModelBondSet(operation="bond.set", order=None))
    assert read_intent(unknown).orders[1].value is None
    reset = ModelBondSet(operation="bond.set", order=None, automatic=True)
    assert apply(unknown, [1, 2], reset).bonds == source.bonds
    cut = apply(unknown, [1, 2], ModelBondDelete(operation="bond.delete"))
    assert KEY not in cut.metadata
    new = apply(cut, [1, 2], ModelBondSet(operation="bond.set", order=2.0))
    assert read_intent(new).orders[100].previous is None
    assert apply(new, [1, 2], reset).bonds[-1].order is None
    with pytest.raises(ValueError, match="disagree"):
        validate_intent(source.model_copy(update={"metadata": new.metadata}))
