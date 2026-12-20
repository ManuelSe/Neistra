"""Reversible, site-specific choices stored alongside the authored molecular graph."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    FiniteFloat,
    StrictBool,
    StrictInt,
    model_validator,
)

from neistra_core.molecular import Atom, Bond, NormalizedStructureV1

KEY = "neistra_chemistry"


class _Record(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class ChargeChoice(_Record):
    value: StrictInt | None
    previous: StrictInt | None
    previous_flags: list[Literal["chemistry", "formal_charge"]]


class OrderChoice(_Record):
    value: Annotated[FiniteFloat, Field(strict=True)] | None
    endpoints: tuple[StrictInt, StrictInt]
    previous: Annotated[FiniteFloat, Field(strict=True)] | None
    aromatic: StrictBool
    inferred: StrictBool
    # Restore only a supplied absence marker. Never resurrect an E/Z assignment
    # after a change to the graph on which it depended.
    previous_stereo_none: StrictBool


class ChemistryIntent(_Record):
    schema_version: Literal[1] = 1
    charges: dict[int, ChargeChoice]
    orders: dict[int, OrderChoice]

    @model_validator(mode="after")
    def supported(self) -> ChemistryIntent:
        if any(o.value not in (None, 1.0, 1.5, 2.0, 3.0) for o in self.orders.values()):
            raise ValueError("Unsupported authored bond order.")
        return self


def read_intent(structure: NormalizedStructureV1) -> ChemistryIntent:
    if KEY not in structure.metadata:
        return ChemistryIntent(charges={}, orders={})
    raw = structure.metadata[KEY]
    result = ChemistryIntent.model_validate(raw)
    # Require canonical decimal keys. In particular, two spellings of the
    # same atom ID must never silently collapse to a single choice.
    if (
        type(raw.get("schema_version")) is not int
        or raw != result.model_dump(mode="json")
        or not (result.charges or result.orders)
    ):
        raise ValueError("Invalid chemical choices.")
    return result


def endpoints(bond: Bond) -> tuple[int, int]:
    a, b = bond.atom_1_id, bond.atom_2_id
    return (a, b) if a < b else (b, a)


def validate_intent(structure: NormalizedStructureV1) -> None:
    deleted = [r for r in structure.inferences if r.code == "model_hydrogen_deleted"]
    if deleted:
        parents = deleted[0].atom_ids
        if (
            len(deleted) != 1 or not parents or parents != sorted(set(parents))
            or deleted[0].bond_ids
            or not set(parents) <= {
                a.id for a in structure.atoms if a.element not in {"H", "D", "T"}
            }
        ):
            raise ValueError("Invalid hydrogen removal sites.")
    if KEY not in structure.metadata:
        return
    intent = read_intent(structure)
    charges = {a.id: a.formal_charge for a in structure.atoms if a.id in intent.charges}
    orders = {
        b.id: (b.order, endpoints(b), b.aromatic, b.inferred)
        for b in structure.bonds
        if b.id in intent.orders
    }
    if charges != {i: c.value for i, c in intent.charges.items()} or orders != {
        i: (o.value, o.endpoints, o.value == 1.5, False) for i, o in intent.orders.items()
    }:
        raise ValueError("Chemical choices disagree with the current atoms or bonds.")


def store_intent(
    structure: NormalizedStructureV1, intent: ChemistryIntent
) -> NormalizedStructureV1:
    metadata = dict(structure.metadata)
    if intent.charges or intent.orders:
        metadata[KEY] = intent.model_dump(mode="json")
    else:
        metadata.pop(KEY, None)
    return structure.model_copy(update={"metadata": metadata})


def prune_intent(structure: NormalizedStructureV1) -> NormalizedStructureV1:
    """Prune deleted sites, including a bond replaced by a new identity."""
    if KEY not in structure.metadata:
        return structure
    intent = read_intent(structure)
    ids = {a.id for a in structure.atoms}
    pairs = {b.id: endpoints(b) for b in structure.bonds if b.id in intent.orders}
    return store_intent(
        structure,
        ChemistryIntent(
            charges={i: c for i, c in intent.charges.items() if i in ids},
            orders={i: o for i, o in intent.orders.items() if pairs.get(i) == o.endpoints},
        ),
    )


def choose_charge(intent: ChemistryIntent, atom: Atom, value: int | None, automatic: bool) -> Atom:
    old = intent.charges.get(atom.id)
    if automatic:
        if old is None or value is not None:
            raise ValueError("To reset a charge, select an overridden atom and omit the value.")
        del intent.charges[atom.id]
        return atom.model_copy(
            update={
                "formal_charge": old.previous,
                "inferred_fields": [
                    f for f in atom.inferred_fields if f not in ("chemistry", "formal_charge")
                ]
                + old.previous_flags,
            }
        )
    if old and old.value == value:
        raise ValueError("The atom already has the requested value.")
    intent.charges[atom.id] = ChargeChoice(
        value=value,
        previous=old.previous if old else atom.formal_charge,
        previous_flags=old.previous_flags
        if old
        else [f for f in atom.inferred_fields if f in ("chemistry", "formal_charge")],
    )
    return atom.model_copy(
        update={
            "formal_charge": value,
            "inferred_fields": [
                f for f in atom.inferred_fields if f not in ("chemistry", "formal_charge")
            ],
        }
    )


def choose_order(intent: ChemistryIntent, bond: Bond, value: float | None, automatic: bool) -> Bond:
    old = intent.orders.get(bond.id)
    if automatic:
        if old is None or value is not None:
            raise ValueError("To reset an order, select an overridden bond and omit the value.")
        del intent.orders[bond.id]
        return bond.model_copy(
            update={
                "order": old.previous,
                "aromatic": old.aromatic,
                "inferred": old.inferred,
                "stereo": bond.stereo if old.previous == bond.order else (
                    "NONE" if old.previous_stereo_none else None
                ),
            }
        )
    if old and old.value == value:
        raise ValueError("The bond already has the requested order.")
    intent.orders[bond.id] = OrderChoice(
        value=value,
        endpoints=endpoints(bond),
        previous=old.previous if old else bond.order,
        aromatic=old.aromatic if old else bond.aromatic,
        inferred=old.inferred if old else bond.inferred,
        previous_stereo_none=old.previous_stereo_none if old else bond.stereo == "NONE",
    )
    return bond.model_copy(
        update={
            "order": value,
            "aromatic": value == 1.5,
            "inferred": False,
            "stereo": bond.stereo if bond.order == value else None,
        }
    )


def record_editor_choices(
    before: NormalizedStructureV1,
    after: NormalizedStructureV1,
    *,
    charges: tuple[int, ...] = (),
    orders: tuple[int, ...] = (),
) -> NormalizedStructureV1:
    """Carry choices across editors which rebuild atom and bond objects."""
    from neistra_core.retained_chemistry import prune_evidence

    if KEY not in before.metadata and not charges and not orders:
        return prune_evidence(after)
    intent = read_intent(before)
    if charges:
        prior = {a.id: a for a in before.atoms}
        for atom in after.atoms:
            if atom.id in charges:
                choose_charge(intent, prior[atom.id], atom.formal_charge, False)
    if orders:
        existing = {b.id: b for b in before.bonds}
        updated = []
        for bond in after.bonds:
            if bond.id in orders:
                previous = existing.get(bond.id) or bond.model_copy(
                    update={"order": None, "aromatic": False, "inferred": False}
                )
                choose_order(intent, previous, bond.order, False)
                bond = bond.model_copy(update={"inferred": False})
            updated.append(bond)
        after = after.model_copy(update={"bonds": updated})
    current = prune_intent(store_intent(after, intent))
    validate_intent(current)
    return prune_evidence(current)
