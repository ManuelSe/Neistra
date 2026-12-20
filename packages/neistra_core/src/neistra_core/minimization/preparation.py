"""Resolve real organic inputs against complete captured evidence before parameterization."""

from __future__ import annotations

from neistra_core.chemistry_intent import read_intent
from neistra_core.minimization.contracts import CalculationError
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.working_chemistry import POLICY_VERSION, interpret


def check_unknown_choices(source: NormalizedStructureV1, members: set[int], entry: str) -> None:
    """Explicit unknowns cannot be filled by strict residue or water templates."""
    intent = read_intent(source)
    unknown = {i for i, choice in intent.charges.items() if i in members and choice.value is None}
    for order in intent.orders.values():
        if order.value is None and members.intersection(order.endpoints):
            unknown.update(order.endpoints)
    if unknown:
        sites = tuple(sorted(unknown)[:12])
        raise CalculationError(
            "chemistry_unknown",
            f"Assign or reset the intentionally unknown charge or order at atoms {sites}.",
            entry_id=entry,
            atom_ids=sites,
        )


def prepare_organic(
    source: NormalizedStructureV1,
    current: NormalizedStructureV1,
    members: set[int],
) -> tuple[NormalizedStructureV1, str | None, frozenset[int]]:
    """Project only inferred fields. Keep the operation's actual edges and coordinate frame.

    Read the complete normalized source to qualify retained proofs, deliberate
    exclusions and all conformers. The calculation may use a smaller atom set
    or apply an independent qualified protein template.
    """
    if not members:
        return current, None, frozenset()
    result = interpret(source, members)
    charges = {a.id: a.formal_charge for a in result.structure.atoms if a.id in members}
    orders = {
        b.id: b for b in result.structure.bonds if b.atom_1_id in members and b.atom_2_id in members
    }
    updated = current.model_copy(
        update={
            "atoms": [
                a.model_copy(update={"formal_charge": charges[a.id]})
                if a.id in charges and a.formal_charge is None and charges[a.id] is not None
                else a
                for a in current.atoms
            ],
            "bonds": [
                orders[b.id] if b.id in orders and b.order is None else b for b in current.bonds
            ],
        }
    )
    inferred = [
        f
        for f in result.facts
        if f.value is not None
        and f.source not in {"explicit", "conflict", "coordination"}
        and (f.bond_id is None or f.bond_id in orders)
    ]
    note = None
    if inferred:
        sites = sorted({i for f in inferred for i in f.atom_ids})
        sources = ", ".join(sorted({f.source for f in inferred}))
        note = (
            f"Bounded bond-order perception and formal charge assignment ({POLICY_VERSION}, "
            f"{sources}) on unchanged connectivity at {len(sites)} atoms, "
            f"including {sites[:12]}. Review inferred chemistry."
        )
    return updated, note, result.coordination
