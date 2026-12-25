"""Database-free alignment worker protocol. Only the server provides artifact paths."""

from collections.abc import Callable
from pathlib import Path
from typing import Literal, Self
from uuid import UUID

from neistra_core.alignment.ligand import (
    LigandOptions,
    LigandReport,
    align_ligand,
    prepare_reference,
)
from neistra_core.alignment.protein import Options, Report, align
from neistra_core.ligands.candidates import resolve_candidates
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.selection import SelectionV1
from pydantic import BaseModel, ConfigDict, Field, model_validator

from neistra_api.edit_execution_data import (
    EditOutput,
    FileDescriptor,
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
    options: Options | LigandOptions = Field(default_factory=Options)
    selection: SelectionV1 = Field(default_factory=SelectionV1)
    preview_digest: str | None = None
    attempt_id: UUID | None = None
    progress_id: UUID | None = None

    @model_validator(mode="after")
    def distinct(self) -> Self:
        if self.attempt_id is not None and self.preview_digest is None:
            raise ValueError("Only an alignment Apply accepts an attempt ID.")
        if (
            len(set(self.mobile_ids)) != len(self.mobile_ids)
            or self.reference_id in self.mobile_ids
        ):
            raise ValueError("Choose distinct mobile entries and a fixed reference.")
        options = self.options
        if isinstance(options, LigandOptions):
            if not self.include_preview:
                raise ValueError("Review the ligand poses before applying.")
            if (options.candidate_key is None) != (options.input_hash is None):
                raise ValueError("Choose the embedded reference again.")
            if options.pairs.keys() - set(self.mobile_ids):
                raise ValueError("Choose atom pairs only for the requested mobiles.")
            if len(self.mobile_ids) > 64 or (
                options.flexible and len(self.mobile_ids) * options.samples > 128
            ):
                raise ValueError("Choose at most 64 mobiles and 128 total flexible samples.")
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
    original: ImmutableEditInput | None = None
    payload: AlignmentRequest


class AlignmentProgress(BaseModel):
    mobile: int = Field(ge=1)
    total: int = Field(ge=1)
    sample: int = Field(ge=0)
    samples: int = Field(ge=0)


class Results(BaseModel):
    reports: dict[str, Report | LigandReport]
    errors: dict[str, str]


class WorkerResults(Results):
    # Only verified worker files can supply proposed nonrigid coordinates.
    proposals: dict[str, FileDescriptor] = Field(default_factory=dict)
    reference_atom_ids: list[int] | None = None


def read_model(snapshot: Snapshot, key: str) -> NormalizedStructureV1:
    return NormalizedStructureV1.from_bytes(
        read_immutable_input(snapshot.root, snapshot.inputs[key])
    )


def compute_alignment(
    directory: Path, data: bytes, progress: Callable[[AlignmentProgress], None]
) -> EditOutput:
    snapshot = Snapshot.model_validate_json(data)
    payload = snapshot.payload
    ref = read_model(snapshot, payload.reference_id)
    results = WorkerResults(reports={}, errors={})
    options = payload.options
    prepared = None
    original = None
    if isinstance(options, LigandOptions):
        if options.candidate_key is not None:
            if ref.structure_type not in {"protein", "complex"}:
                raise ValueError("Choose a ligand from an included protein complex.")
            if snapshot.original:
                original = read_immutable_input(snapshot.root, snapshot.original)
            inventory = resolve_candidates(ref, original_bytes=original)
            candidate = next(
                (
                    c
                    for c in inventory.candidates
                    if c.candidate_key == options.candidate_key and c.selectable
                ),
                None,
            )
            if options.input_hash != inventory.input_hash or not candidate:
                raise ValueError("The embedded reference is unavailable. Choose it again.")
            results.reference_atom_ids = candidate.atom_ids
        elif ref.structure_type != "ligand":
            raise ValueError("Choose a standalone ligand or a specific embedded reference.")
        prepared = prepare_reference(ref, options, results.reference_atom_ids, original)
    for index, key in enumerate(payload.mobile_ids):
        model = read_model(snapshot, key)
        try:
            if isinstance(options, Options):
                results.reports[key] = align(ref, model, key, options)
                continue
            if model.structure_type != "ligand":
                raise ValueError("Only standalone ligands can move.")

            def update(sample: int, samples: int, mobile: int = index + 1) -> None:
                progress(
                    AlignmentProgress(
                        mobile=mobile, total=len(payload.mobile_ids), sample=sample, samples=samples
                    )
                )

            update(0, options.samples if options.flexible else 0)
            report, after = align_ligand(
                ref,
                model,
                key,
                options,
                progress=update,
                prepared_reference=prepared,
            )
        except ValueError as exc:
            results.errors[key] = str(exc)
            continue
        folder = directory / str(index)
        folder.mkdir()
        results.proposals[key] = stage_file(folder, "normalized.json", after.to_bytes())
        results.reports[key] = report
    return EditOutput(
        envelope=stage_file(directory, "response.json", results.model_dump_json().encode())
    )
