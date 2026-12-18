"""Pure designation transitions; project commands own persistence and history."""

from __future__ import annotations

from collections import defaultdict
from datetime import UTC, datetime
from functools import cached_property
from typing import Literal
from uuid import uuid4

from neistra_core.ligands.assignments import (
    LigandAssignmentsV2,
    LigandState,
    PendingGrowth,
    active,
    assigned,
    fallback,
    pack,
)
from neistra_core.ligands.models import LigandDesignationV1, LigandInventoryV1
from neistra_core.ligands.source_evidence import known_covalent_bond_ids
from neistra_core.molecular import NormalizedStructureV1


def select_candidate(
    inventory: LigandInventoryV1,
    candidate_key: str,
    source_artifact_id: str,
    *,
    origin: Literal["automatic_single_candidate", "manual"] = "manual",
) -> LigandDesignationV1:
    candidate = next((c for c in inventory.candidates if c.candidate_key == candidate_key), None)
    if candidate is None or not candidate.selectable:
        raise ValueError("The current exact candidate is unavailable for designation")
    if origin == "automatic_single_candidate" and candidate != inventory.automatic_candidate:
        raise ValueError("Automatic designation requires exactly one qualified eligible instance")
    return LigandDesignationV1(
        status="resolved",
        source_artifact_id=source_artifact_id,
        instance_id=str(uuid4()),
        atom_ids=list(candidate.atom_ids),
        origin=origin,
        selected_at=datetime.now(UTC),
    )


def clear_designation() -> LigandDesignationV1:
    return LigandDesignationV1(status="cleared")


def initial_designation(
    inventory: LigandInventoryV1,
    source_artifact_id: str,
) -> LigandDesignationV1:
    candidate = inventory.automatic_candidate
    if candidate is not None:
        return select_candidate(
            inventory,
            candidate.candidate_key,
            source_artifact_id,
            origin="automatic_single_candidate",
        )
    return _unassigned(inventory, source_artifact_id)


def _unassigned(
    inventory: LigandInventoryV1,
    source_artifact_id: str,
) -> LigandDesignationV1:
    """Reassess availability without creating new intent on edit."""
    potential = [
        c for c in inventory.candidates if c.potential_ligand and c.boundary_status != "ineligible"
    ]
    status: Literal["not_applicable", "selection_required", "unresolved"] = (
        "not_applicable"
        if not potential
        else "selection_required"
        if any(c.selectable for c in potential)
        else "unresolved"
    )
    return LigandDesignationV1(
        status=status,
        source_artifact_id=source_artifact_id,
        reason_code="molecular_boundary_not_qualified" if status == "unresolved" else None,
    )


class _Graph:
    """Transition-local evidence, materialized only for surviving assignments."""

    def __init__(self, structure: NormalizedStructureV1, relevant: set[int]) -> None:
        self.structure = structure
        self.ids = {atom.id for atom in structure.atoms}
        self.relevant = relevant

    @cached_property
    def neighbors(self) -> dict[int, list[tuple[int, bool]]]:
        known = known_covalent_bond_ids(self.structure)
        result: dict[int, list[tuple[int, bool]]] = defaultdict(list)
        for bond in self.structure.bonds:
            a, b = bond.atom_1_id, bond.atom_2_id
            if a in self.relevant:
                result[a].append((b, bond.id in known))
            if b in self.relevant:
                result[b].append((a, bond.id in known))
        return result

    def components(self, members: set[int]) -> dict[int, int]:
        neighbors = self.neighbors
        labels: dict[int, int] = {}
        for root in members:
            if root in labels:
                continue
            labels[root] = root
            pending = [root]
            while pending:
                for other, known in neighbors.get(pending.pop(), ()):
                    if known and other in members and other not in labels:
                        labels[other] = root
                        pending.append(other)
        return labels


class _Transition:
    """Index candidate overlaps once, including unsupported and manual alternatives."""

    def __init__(
        self,
        before: NormalizedStructureV1,
        after: NormalizedStructureV1,
        inventory: LigandInventoryV1,
        items: list[LigandDesignationV1],
        pending: set[int],
    ) -> None:
        previous = {i for item in items if item.status == "resolved" for i in item.atom_ids}
        self.before = _Graph(before, previous)
        self.candidates = inventory.candidates
        self.overlaps: dict[int, list[int]] = defaultdict(list)
        self.members: dict[int, set[int]] = {}
        self.existing_counts: dict[int, int] = {}
        relevant = set(pending)
        for index, candidate in enumerate(self.candidates):
            hits = previous.intersection(candidate.atom_ids)
            if not hits:
                continue
            for atom_id in hits:
                self.overlaps[atom_id].append(index)
            if candidate.selectable:
                current = set(candidate.atom_ids)
                self.members[index] = current
                self.existing_counts[index] = len(current & self.before.ids)
                relevant.update(current)
        self.after = _Graph(after, relevant)


def reconcile_designation(
    designation: LigandDesignationV1,
    before: NormalizedStructureV1,
    after: NormalizedStructureV1,
    inventory: LigandInventoryV1,
    source_artifact_id: str,
    *,
    pending_ids: frozenset[int] = frozenset(),
    manual_boundary: bool = False,
) -> LigandDesignationV1:
    if designation.status in {"cleared", "stale"}:
        return designation.model_copy(update={"source_artifact_id": source_artifact_id})
    if designation.status != "resolved":
        return _unassigned(inventory, source_artifact_id)
    transition = _Transition(before, after, inventory, [designation], set(pending_ids))
    return _reconcile(designation, transition, source_artifact_id, pending_ids, manual_boundary)


def _reconcile(
    designation: LigandDesignationV1,
    transition: _Transition,
    source_artifact_id: str,
    pending_ids: frozenset[int],
    manual_boundary: bool,
) -> LigandDesignationV1:
    if designation.status == "stale":
        return designation.model_copy(update={"source_artifact_id": source_artifact_id})
    previous = set(designation.atom_ids)
    before_ids = transition.before.ids
    after_ids = transition.after.ids

    def stale(reason: str) -> LigandDesignationV1:
        # Preserve intent while recording the current assessed source, including
        # when that source no longer supports the former complete membership.
        return designation.model_copy(
            update={
                "status": "stale",
                "reason_code": reason,
                "source_artifact_id": source_artifact_id,
            }
        )

    if not previous <= before_ids:
        return stale("previous_designation_membership_missing")
    remaining = previous & after_ids
    if not remaining:
        return stale("designated_instance_removed")
    hits = {index for atom_id in remaining for index in transition.overlaps.get(atom_id, ())}
    overlapping = [
        index
        for index in hits
        if index in transition.members
        and (
            manual_boundary
            or "manual_boundary_correction" not in transition.candidates[index].reason_codes
        )
    ]
    if not overlapping and hits:
        return stale("designated_instance_boundary_unresolved")
    if len(overlapping) != 1:
        return stale("designated_instance_split_or_ambiguous")
    index = overlapping[0]
    candidate = transition.candidates[index]
    current = transition.members[index]
    if not candidate.selectable or (
        not candidate.potential_ligand and designation.origin != "manual"
    ):
        return stale("designated_instance_boundary_unresolved")
    if not remaining <= current:
        return stale("designated_instance_split_or_ambiguous")
    # Count only once for a large merged candidate shared by many prior roles.
    allowed = len(remaining) + sum(
        i in current and i in before_ids and i not in previous for i in pending_ids
    )
    if transition.existing_counts[index] > allowed:
        return stale("designated_instance_merged")
    before_components = transition.before.components(previous)
    after_components = transition.after.components(current)
    anchors = {after_components[identity] for identity in remaining}
    if any(after_components[identity] not in anchors for identity in current - previous):
        return stale("designated_instance_new_members_unanchored")
    survivors: dict[int, set[int]] = {}
    for identity in remaining:
        survivors.setdefault(before_components[identity], set()).add(after_components[identity])
    if any(len(components) != 1 for components in survivors.values()):
        return stale("designated_instance_split_or_ambiguous")
    return designation.model_copy(
        update={
            "source_artifact_id": source_artifact_id,
            "atom_ids": list(candidate.atom_ids),
            "reason_code": None,
        }
    )


def reconcile_assignments(
    state: LigandState,
    before: NormalizedStructureV1,
    after: NormalizedStructureV1,
    inventory: LigandInventoryV1,
    source_artifact_id: str,
    *,
    created_atom_ids: frozenset[int] = frozenset(),
) -> LigandState:
    """Reconcile the complete set against one transition, never against a prior role's output."""
    items = assigned(state)
    if not items:
        return reconcile_designation(active(state), before, after, inventory, source_artifact_id)
    manual = state.manual_boundary_ids if isinstance(state, LigandAssignmentsV2) else []
    pending = (
        {group.instance_id: frozenset(group.atom_ids) for group in state.pending}
        if (isinstance(state, LigandAssignmentsV2))
        else {}
    )
    prior = active(state)
    owner = prior.instance_id
    assert owner is not None
    pending_atoms = {i for group in pending.values() for i in group} | set(created_atom_ids)
    transition = _Transition(before, after, inventory, items, pending_atoms)
    manual_ids = set(manual)
    updated = [
        _reconcile(
            item,
            transition,
            source_artifact_id,
            pending_ids=pending.get(str(item.instance_id), frozenset()),
            manual_boundary=item.instance_id in manual_ids,
        )
        for item in items
    ]
    index = items.index(prior)
    if updated[index].status != "resolved" and any(item.status == "resolved" for item in updated):
        owner = fallback(updated, index + 1)

    # Only editor receipts establish pending intent. IDs allocated in other
    # commands or imported as separate molecules are never implicit additions.
    available = transition.after.ids
    if created_atom_ids and prior.status == "resolved":
        if not created_atom_ids <= available or created_atom_ids & transition.before.ids:
            raise ValueError("Invalid editor atom creation receipt")
        assert prior.instance_id is not None
        pending[prior.instance_id] = pending.get(prior.instance_id, frozenset()) | created_atom_ids
    claimed = {i for item in updated if item.status == "resolved" for i in item.atom_ids}
    groups = []
    for item in updated:
        key = item.instance_id
        if not key or item.status != "resolved" or key not in pending:
            continue
        remaining = set(pending[key] & available) - claimed
        if not remaining:
            continue
        # Retire an entire pending fragment if it connects outside its
        # recorded set. A later detachment must not restore intent by accident.
        components = transition.after.components(remaining)
        # Even an untyped crossing retires intent for the whole covalent fragment.
        blocked = {
            components[i]
            for i in remaining
            if any(other not in remaining for other, _ in transition.after.neighbors.get(i, ()))
        }
        kept = sorted(i for i in remaining if components[i] not in blocked)
        if kept:
            groups.append(PendingGrowth(instance_id=key, atom_ids=kept))
    return pack(updated, owner, groups, manual)
