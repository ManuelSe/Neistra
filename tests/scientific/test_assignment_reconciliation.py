from __future__ import annotations

from unittest.mock import patch

import pytest
from neistra_core.ligands import reconcile
from neistra_core.ligands.assignments import (
    LigandAssignmentsV2,
    LigandState,
    active,
    assigned,
    decode,
    pack,
    update_assignment,
)
from neistra_core.ligands.candidates import resolve_candidates
from neistra_core.ligands.reconcile import (
    initial_designation,
    reconcile_assignments,
    select_candidate,
)
from neistra_core.ligands.source_evidence import known_covalent_bond_ids
from neistra_core.molecular import Bond, NormalizedStructureV1

from tests.scientific.test_ligand_instances import cif, molecule
from tests.scientific.test_ligand_source_boundaries import parsed
from tests.scientific.test_manual_candidates import _CONNECTION


def _roles(source: NormalizedStructureV1, count: int) -> LigandState:
    inventory = resolve_candidates(source)
    items = [
        select_candidate(inventory, candidate.candidate_key, "before")
        for candidate in inventory.candidates[:count]
    ]
    assert items[0].instance_id
    return pack(items, items[0].instance_id)


@pytest.mark.parametrize("count", [1, 32])
def test_two_evidence_passes_for_all_assignments_and_pending_fragments(count: int) -> None:
    before = molecule(".".join(["CC"] * count))
    after = molecule(".".join(["CC"] * count + ["F", "CC"]))
    state = _roles(before, count)
    inventory = resolve_candidates(after)
    start = count * 2 + 1
    created = frozenset(range(start, start + 3))
    with patch.object(reconcile, "known_covalent_bond_ids", wraps=known_covalent_bond_ids) as calls:
        result = reconcile_assignments(
            state, before, after, inventory, "next", created_atom_ids=created
        )
    assert [call.args[0] for call in calls.call_args_list] == [before, after]
    assert isinstance(result, LigandAssignmentsV2)
    assert result.pending[0].atom_ids == sorted(created)
    assert [role.atom_ids for role in assigned(result)] == [[i, i + 1] for i in range(1, start, 2)]


def _pending() -> tuple[LigandAssignmentsV2, NormalizedStructureV1]:
    before = molecule("CC.CO")
    after = molecule("CC.CO.F")
    state = reconcile_assignments(
        _roles(before, 2),
        before,
        after,
        resolve_candidates(after),
        "added",
        created_atom_ids=frozenset({5}),
    )
    assert isinstance(state, LigandAssignmentsV2)
    assert state.pending[0].instance_id == state.active_id
    return state, after


@pytest.mark.parametrize("target", [1, 3])
def test_switch_does_not_transfer_pending_growth_and_snapshot_restores_intent(target: int) -> None:
    state, before = _pending()
    second_id = state.assignments[1].instance_id
    switched = update_assignment(state, "activate", second_id)
    after = before.model_copy(
        update={"bonds": [*before.bonds, Bond(id=3, atom_1_id=target, atom_2_id=5, order=1.0)]}
    )
    inventory = resolve_candidates(after)
    snapshot = switched.model_dump(mode="json")
    for prior in [switched, decode(snapshot)]:
        result = reconcile_assignments(prior, before, after, inventory, "bonded")
        assert isinstance(result, LigandAssignmentsV2)
        first, second = result.assignments
        assert not result.pending
        if target == 1:
            assert first.atom_ids == [1, 2, 5] and first.status == "resolved"
            assert active(result) == second and second.status == "resolved"
        else:
            assert first.atom_ids == [1, 2] and active(result) == first
            assert second.reason_code == "designated_instance_merged"
    assert switched.model_dump(mode="json") == snapshot


def test_preexisting_free_f_is_not_pending() -> None:
    before = molecule("CC.F")
    after = molecule("CCF")
    result = reconcile_assignments(
        _roles(before, 1), before, after, resolve_candidates(after), "bonded"
    )
    assert active(result).reason_code == "designated_instance_merged"


def test_owner_deletion_retires_pending_and_activates_next() -> None:
    state, before = _pending()
    after = before.model_copy(update={"atoms": before.atoms[2:], "bonds": before.bonds[1:]})
    result = reconcile_assignments(state, before, after, resolve_candidates(after), "next")
    assert isinstance(result, LigandAssignmentsV2)
    assert not result.pending
    assert result.assignments[0].reason_code == "designated_instance_removed"
    assert active(result).atom_ids == [3, 4]


def test_any_crossing_retires_entire_pending_fragment_only() -> None:
    before = molecule("CC.O")
    added = molecule("CC.O.CC.F")
    pending = reconcile_assignments(
        _roles(before, 1),
        before,
        added,
        resolve_candidates(added),
        "added",
        created_atom_ids=frozenset({4, 5, 6}),
    )
    after = added.model_copy(update={"bonds": [*added.bonds, Bond(id=3, atom_1_id=3, atom_2_id=4)]})
    result = reconcile_assignments(pending, added, after, resolve_candidates(after), "next")
    assert isinstance(result, LigandAssignmentsV2)
    assert result.pending[0].atom_ids == [6]
    detached = reconcile_assignments(result, after, added, resolve_candidates(added), "removed")
    assert isinstance(detached, LigandAssignmentsV2)
    assert detached.pending == result.pending


def test_split_is_detected_inside_a_retained_source_instance() -> None:
    before = molecule("CCC.CO")
    # Inventory still claims one complete unit. An unknown-order edge cannot prove continuity.
    after = before.model_copy(
        update={
            "bonds": [
                before.bonds[0],
                before.bonds[1].model_copy(update={"order": None}),
                before.bonds[2],
            ]
        }
    )
    result = reconcile_assignments(
        _roles(before, 2), before, after, resolve_candidates(after), "split"
    )
    assert assigned(result)[0].reason_code == "designated_instance_split_or_ambiguous"
    assert active(result).atom_ids == [4, 5]


def test_edit_does_not_auto_promote_the_last_candidate() -> None:
    before = molecule("CC.CO")
    after = molecule("CC")
    state = initial_designation(resolve_candidates(before), "before")
    assert initial_designation(resolve_candidates(after), "import").status == "resolved"
    result = reconcile_assignments(state, before, after, resolve_candidates(after), "after")
    assert not assigned(result)
    assert active(result).status == "selection_required"


def test_coordination_does_not_merge_assigned_units() -> None:
    original = cif(repeated=True).replace(b"4 C C1", b"4 Zn C1") + _CONNECTION.replace(
        b"covale", b"metalc"
    )
    source = parsed(original)
    inventory = resolve_candidates(source, original_bytes=original)
    roles = [
        select_candidate(inventory, candidate.candidate_key, "before")
        for candidate in inventory.candidates
        if candidate.selectable
    ]
    assert len(roles) == 2
    assert roles[0].instance_id
    state = pack(roles, roles[0].instance_id)
    result = reconcile_assignments(state, source, source, inventory, "after")
    assert [item.atom_ids for item in assigned(result) if item.status == "resolved"] == [
        [2, 3],
        [4, 5],
    ]


def test_manual_confirmation_keeps_pending_until_explicit_new_assignment() -> None:
    before = molecule("CC")
    after = molecule("CC.CO.CN")
    inventory = resolve_candidates(after)
    initial = initial_designation(resolve_candidates(before), "before")
    state = reconcile_assignments(
        initial, before, after, inventory, "after", created_atom_ids=frozenset({3, 4, 5, 6}),
    )
    assert isinstance(state, LigandAssignmentsV2)
    current = active(state)
    manual = current.model_copy(update={"origin": "manual"})
    confirmed = update_assignment(state, "change", current.instance_id, manual)
    assert isinstance(confirmed, LigandAssignmentsV2)
    assert confirmed.pending == state.pending
    second = select_candidate(inventory, inventory.candidates[1].candidate_key, "after")
    result = update_assignment(confirmed, "assign", None, second)
    assert isinstance(result, LigandAssignmentsV2)
    assert assigned(result) == [manual, second]
    assert result.pending[0].atom_ids == [5, 6]
