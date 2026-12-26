"""Read only the correspondence of the latest applied local protein fit."""

from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, ValidationError, model_validator
from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from neistra_api.models import CommandRecord, Project, StructureEntry
from neistra_api.project_service import ProjectNotFoundError

_LocalId = Annotated[int, Field(strict=True, ge=1)]
_Pair = tuple[_LocalId, _LocalId]


class RetainedAtoms(BaseModel):
    retained: list[Annotated[int, Field(strict=True, ge=0)]] = Field(min_length=3)


class Correspondence(BaseModel):
    method: Literal["manual", "identity", "sequence", "structure"]
    mapping: list[_Pair] = Field(min_length=1)
    atom_pairs: list[_Pair] = Field(min_length=3)
    fit: RetainedAtoms

    @model_validator(mode="after")
    def check_indices(self) -> Self:
        indices = self.fit.retained
        if len(set(indices)) != len(indices) or max(indices) >= len(self.atom_pairs):
            raise ValueError("Invalid retained atom pair indices.")
        return self


class AlignedMobile(BaseModel):
    output_entry_id: str
    output_artifact_id: str
    fit: Correspondence


class CurrentAlignment(BaseModel):
    command_id: str
    revision: int
    reference_id: str
    reference_artifact_id: str
    mobiles: list[AlignedMobile] = Field(min_length=1)


def current_alignment(session: Session, project_id: str) -> CurrentAlignment | None:
    # Both publication modes put the batch receipt on the first action. Ligand
    # receipts share command types (and even "manual") but set requested_method.
    actions = CommandRecord.forward_actions
    row = session.execute(
        select(Project.revision, CommandRecord.id, actions[(0, "alignment")])
        .select_from(Project)
        .outerjoin(
            CommandRecord,
            and_(
                CommandRecord.project_id == Project.id,
                CommandRecord.is_applied.is_(True),
                CommandRecord.command_type.in_(("coordinates.align", "coordinates.align_copies")),
                actions[(0, "alignment", "mobiles", 0, "fit", "requested_method")]
                .as_string()
                .is_(None),
            ),
        )
        .where(Project.id == project_id)
        .order_by(CommandRecord.position.desc())
        .limit(1)
    ).first()
    if row is None:
        raise ProjectNotFoundError(project_id)
    revision, command_id, receipt = row
    if not command_id or not isinstance(receipt, dict):
        return None
    # Never fall through a stale or unreadable latest result to a different fit.
    try:
        result = CurrentAlignment.model_validate(
            {**receipt, "revision": revision, "command_id": command_id}
        )
    except ValidationError:
        return None

    bindings = {result.reference_id: result.reference_artifact_id}
    for mobile in result.mobiles:
        if mobile.output_entry_id in bindings:
            return None
        bindings[mobile.output_entry_id] = mobile.output_artifact_id

    # Guard against intervening commits even with separate read snapshots.
    current = session.execute(
        select(StructureEntry.id, StructureEntry.current_artifact_id)
        .join(Project)
        .where(
            Project.id == project_id,
            Project.revision == revision,
            StructureEntry.id.in_(bindings),
            StructureEntry.visible.is_(True),
        )
    ).all()
    actual = {entry_id: artifact_id for entry_id, artifact_id in current}
    return result if actual == bindings else None
