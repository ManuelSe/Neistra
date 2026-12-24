"""Database-free alignment worker protocol. Only the server provides artifact paths."""

from pathlib import Path
from typing import Literal, Self
from uuid import UUID

from neistra_core.alignment.protein import Options, Report, align
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.selection import SelectionV1
from pydantic import BaseModel, ConfigDict, Field, model_validator

from neistra_api.edit_execution_data import (
    EditOutput,
    ImmutableEditInput,
    read_immutable_input,
    stage_file,
)


class AlignmentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_revision: int = Field(ge=0)
    reference_id: str
    mobile_ids: list[str] = Field(min_length=1)
    copies: bool = False
    include_preview: bool = True
    options: Options = Field(default_factory=Options)
    selection: SelectionV1 = Field(default_factory=SelectionV1)
    preview_digest: str | None = None
    attempt_id: UUID | None = None

    @model_validator(mode="after")
    def distinct(self) -> Self:
        if self.attempt_id is not None and self.preview_digest is None:
            raise ValueError("Only an alignment Apply accepts an attempt ID.")
        if (
            len(set(self.mobile_ids)) != len(self.mobile_ids)
            or self.reference_id in self.mobile_ids
        ):
            raise ValueError("Choose distinct mobile entries and a fixed reference.")
        return self


class AlignmentAttemptInput(BaseModel):
    """Bind the user request to its server-owned reference for outcome tracking."""

    expected_revision: int
    expected_artifact_id: str
    payload: AlignmentRequest


class Snapshot(BaseModel):
    kind: Literal["alignment"] = "alignment"
    root: Path
    inputs: dict[str, ImmutableEditInput]
    payload: AlignmentRequest


class Results(BaseModel):
    reports: dict[str, Report]
    errors: dict[str, str]


def read_model(snapshot: Snapshot, key: str) -> NormalizedStructureV1:
    return NormalizedStructureV1.from_bytes(
        read_immutable_input(snapshot.root, snapshot.inputs[key])
    )


def compute_alignment(directory: Path, data: bytes) -> EditOutput:
    snapshot = Snapshot.model_validate_json(data)
    payload = snapshot.payload
    ref = read_model(snapshot, payload.reference_id)
    results = Results(reports={}, errors={})
    for key in payload.mobile_ids:
        model = read_model(snapshot, key)
        try:
            results.reports[key] = align(ref, model, key, payload.options)
        except ValueError as exc:
            results.errors[key] = str(exc)
    return EditOutput(
        envelope=stage_file(directory, "response.json", results.model_dump_json().encode())
    )
