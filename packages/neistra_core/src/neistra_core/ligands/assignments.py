"""One entry-owned ligand state, encoded as a legacy designation when lossless."""

from __future__ import annotations

from collections.abc import Callable, Iterable
from typing import Any, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, PositiveInt, model_validator

from neistra_core.ligands.models import LigandDesignationV1


class PendingGrowth(BaseModel):
    """Unattached editor additions, scoped to the ligand active at creation."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)
    instance_id: str
    atom_ids: list[PositiveInt] = Field(min_length=1)


class LigandAssignmentsV2(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)
    schema_version: Literal[2]
    assignments: list[LigandDesignationV1] = Field(min_length=1)
    active_id: str
    pending: list[PendingGrowth] = Field(default_factory=list)
    manual_boundary_ids: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_collection(self) -> LigandAssignmentsV2:
        sources = {item.source_artifact_id for item in self.assignments}
        owners = {item.instance_id: item for item in self.assignments}
        if None in owners or len(owners) != len(self.assignments) or len(sources) != 1:
            raise ValueError("Assignments require distinct instances and one current source")
        if self.active_id not in owners:
            raise ValueError("Active ligand must be assigned")
        if owners[self.active_id].status != "resolved" and any(
            item.status == "resolved" for item in self.assignments
        ):
            raise ValueError("Choose a resolved assignment when available")
        claimed: set[int] = set()
        for item in self.assignments:
            if item.status == "resolved":
                if claimed.intersection(item.atom_ids):
                    raise ValueError("Assigned molecules cannot overlap")
                claimed.update(item.atom_ids)
        manual = set(self.manual_boundary_ids)
        if len(manual) != len(self.manual_boundary_ids) or any(
            key not in owners or owners[key].origin != "manual" for key in manual
        ):
            raise ValueError("Boundary corrections require a manual assignment")
        pending_owners: set[str] = set()
        for group in self.pending:
            owner = owners.get(group.instance_id)
            if (
                owner is None
                or owner.status != "resolved"
                or group.instance_id in pending_owners
                or group.atom_ids != sorted(set(group.atom_ids))
                or claimed.intersection(group.atom_ids)
            ):
                raise ValueError("Invalid pending ligand additions")
            claimed.update(group.atom_ids)
            pending_owners.add(group.instance_id)
        return self


LigandState = LigandDesignationV1 | LigandAssignmentsV2


def decode(value: Any) -> LigandState:
    if isinstance(value, LigandAssignmentsV2):
        return value
    if isinstance(value, dict) and value.get("schema_version") == 2:
        return LigandAssignmentsV2.model_validate(value)
    return LigandDesignationV1.model_validate(value)


def assigned(state: LigandState) -> list[LigandDesignationV1]:
    if isinstance(state, LigandAssignmentsV2):
        return state.assignments
    return [state] if state.instance_id else []


def active(state: LigandState) -> LigandDesignationV1:
    if isinstance(state, LigandDesignationV1):
        return state
    return next(item for item in state.assignments if item.instance_id == state.active_id)


def validate_source(state: LigandState, artifact_id: str | None, atom_ids: Iterable[int]) -> None:
    if active(state).source_artifact_id not in {None, artifact_id}:
        raise ValueError("Ligand source is no longer current")
    current = set(atom_ids)
    for item in assigned(state):
        if item.status == "resolved" and not current.issuperset(item.atom_ids):
            raise ValueError("Ligand membership is no longer current")
    if isinstance(state, LigandAssignmentsV2):
        if any(not current.issuperset(group.atom_ids) for group in state.pending):
            raise ValueError("Pending ligand additions are no longer current")


def pack(
    items: list[LigandDesignationV1],
    active_id: str,
    pending: Iterable[PendingGrowth] = (),
    manual_boundary_ids: Iterable[str] = (),
) -> LigandState:
    groups = list(pending)
    manual = list(manual_boundary_ids)
    if len(items) == 1 and not groups and not manual and items[0].instance_id == active_id:
        return items[0]
    return LigandAssignmentsV2(
        schema_version=2,
        assignments=items,
        active_id=active_id,
        pending=groups,
        manual_boundary_ids=manual,
    )


def remap(
    state: LigandState,
    artifact_id: str | None,
    new_id: Callable[[], str] = lambda: str(uuid4()),
) -> LigandState:
    items = assigned(state)
    if not items:
        return active(state).model_copy(update={"source_artifact_id": artifact_id})
    ids = {str(item.instance_id): new_id() for item in items}
    copies = [
        item.model_copy(
            update={
                "instance_id": ids[str(item.instance_id)],
                "source_artifact_id": artifact_id,
            }
        )
        for item in items
    ]
    if isinstance(state, LigandDesignationV1):
        return copies[0]
    return pack(
        copies,
        ids[state.active_id],
        [
            group.model_copy(update={"instance_id": ids[group.instance_id]})
            for group in state.pending
        ],
        [ids[key] for key in state.manual_boundary_ids],
    )


def fallback(items: list[LigandDesignationV1], start: int) -> str:
    """Prefer the next resolved role, then the preceding one, then reviewable intent."""
    order = [*items[start:], *reversed(items[:start])]
    choice = next((item for item in order if item.status == "resolved"), order[0])
    assert choice.instance_id is not None
    return choice.instance_id


def update_assignment(
    state: LigandState,
    action: Literal["assign", "activate", "change", "remove"],
    instance_id: str | None,
    replacement: LigandDesignationV1 | None = None,
    *,
    manual_boundary: bool = False,
) -> LigandState:
    items = list(assigned(state))
    pending = list(state.pending) if isinstance(state, LigandAssignmentsV2) else []
    manual = list(state.manual_boundary_ids) if isinstance(state, LigandAssignmentsV2) else []
    current = active(state)
    owner = current.instance_id
    if action == "assign":
        if not replacement or not replacement.instance_id or instance_id is not None:
            raise ValueError("Choose a new ligand")
        items.append(replacement)
        owner = replacement.instance_id
    else:
        index = next((i for i, item in enumerate(items) if item.instance_id == instance_id), None)
        if index is None or instance_id is None:
            raise ValueError("The chosen ligand is no longer assigned")
        if action == "activate":
            if items[index].status != "resolved":
                raise ValueError("Review the ligand before activation")
            return pack(items, instance_id, pending, manual)
        # Confirming an automatic role manually retains the same molecular identity.
        if not replacement or replacement.instance_id != instance_id:
            pending = [group for group in pending if group.instance_id != instance_id]
        manual = [key for key in manual if key != instance_id]
        if action == "remove":
            items.pop(index)
            if not items:
                return LigandDesignationV1(
                    status="cleared",
                    source_artifact_id=current.source_artifact_id,
                )
            if owner == instance_id:
                owner = fallback(items, index)
        elif action == "change" and replacement and replacement.instance_id:
            items[index] = replacement
            if owner == instance_id or current.status != "resolved":
                owner = replacement.instance_id
        else:
            raise ValueError("Choose a replacement ligand")
    if replacement and replacement.instance_id:
        if manual_boundary:
            manual.append(replacement.instance_id)
        # A deliberate assignment of a complete detached molecule supersedes
        # pending growth for just that molecule, leaving other additions alone.
        claimed = set(replacement.atom_ids)
        pending = [
            PendingGrowth(instance_id=group.instance_id, atom_ids=remaining)
            for group in pending
            if (remaining := [i for i in group.atom_ids if i not in claimed])
        ]
    assert owner is not None
    return pack(items, owner, pending, manual)
