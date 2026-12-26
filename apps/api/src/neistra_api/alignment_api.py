"""Capture, run bounded correspondence, then publish through a fresh transaction."""

import hashlib
import shutil
import tempfile
from pathlib import Path

from fastapi import Request
from neistra_core.alignment.ligand import LigandOptions, LigandReport
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.transforms import apply_rigid_transform
from pydantic import Field
from sqlalchemy import select

from neistra_api.alignment_compute import (
    AlignmentAttemptInput,
    AlignmentRequest,
    Results,
    Snapshot,
    WorkerResults,
    read_model,
)
from neistra_api.alignment_publication import PreparedMobile, publish_alignment
from neistra_api.async_work import offload_owned_work
from neistra_api.edit_artifacts import StagedArtifact
from neistra_api.edit_execution import EditExecutionController, EditExecutionError, EditKind
from neistra_api.edit_execution_data import (
    FileDescriptor,
    ImmutableEditInput,
    read_verified_file,
    stage_file,
)
from neistra_api.models import Artifact, StructureEntry
from neistra_api.project_service import (
    InvalidProjectOperationError,
    ProjectService,
    _require_static,
    require_included,
)
from neistra_api.schemas import CoordinatePatch, ProjectRead


class AlignmentResponse(Results):
    digest: str
    patches: list[CoordinatePatch] = Field(default_factory=list)
    project: ProjectRead | None = None


def capture(
    controller: EditExecutionController, project_id: str, payload: AlignmentRequest
) -> Snapshot:
    with controller.factory() as session:
        service = ProjectService(session)
        project = service._project(project_id)
        service._check_revision(project, payload.expected_revision)
        inputs = {}
        original = None
        # Both decoded models and all conformers survive until the atomic commit.
        # Reserve 16x the serialized input for models, coordinate spans and staging.
        remaining = controller.settings.edit_worker_max_rss_bytes // 16
        for key in [payload.reference_id, *payload.mobile_ids]:
            entry = require_included(service._entry(project, key))
            _require_static(entry)
            if key != payload.reference_id and entry.locked and not payload.copies:
                raise InvalidProjectOperationError(f"Unlock {entry.name} or align a copy.")
            if (
                isinstance(payload.options, LigandOptions)
                and key == payload.reference_id
                and payload.options.candidate_key is not None
                and entry.original_artifact_id
            ):
                source = session.get(Artifact, entry.original_artifact_id)
                if source is None:
                    raise InvalidProjectOperationError("Missing reference source.")
                remaining -= source.size
                original = ImmutableEditInput(
                    artifact_id=source.id,
                    relative_path=source.relative_path,
                    size=source.size,
                    sha256=source.sha256,
                )
            artifact = (
                session.get(Artifact, entry.current_artifact_id)
                if entry.current_artifact_id
                else None
            )
            if not artifact:
                raise InvalidProjectOperationError(f"Missing coordinates for {entry.name}.")
            remaining -= artifact.size
            if remaining < 0:
                raise InvalidProjectOperationError(
                    "Alignment exceeds the batch memory budget. Choose fewer mobile entries."
                )
            inputs[key] = ImmutableEditInput(
                artifact_id=artifact.id,
                relative_path=artifact.relative_path,
                size=artifact.size,
                sha256=artifact.sha256,
            )
        return Snapshot(
            root=controller.settings.data_dir.resolve(),
            inputs=inputs,
            payload=payload,
            original=original,
        )


async def prepare(
    controller: EditExecutionController,
    request: Request,
    directory: Path,
    snapshot: Snapshot,
    file: FileDescriptor,
) -> tuple[AlignmentResponse, list[PreparedMobile]]:
    raw = await offload_owned_work(read_verified_file, directory, file)
    results = await offload_owned_work(WorkerResults.model_validate_json, raw)
    p = snapshot.payload
    digest = hashlib.sha256(
        snapshot.model_dump_json(
            exclude={"payload": {"preview_digest", "selection", "attempt_id", "progress_id"}}
        ).encode()
        + raw
    ).hexdigest()
    response = AlignmentResponse(reports=results.reports, errors=results.errors, digest=digest)
    if p.preview_digest is not None and digest != p.preview_digest:
        raise InvalidProjectOperationError("The alignment changed. Preview again.")
    ligand = isinstance(p.options, LigandOptions)
    if results.errors and not ligand:
        return response, []
    if results.errors and p.preview_digest is not None:
        raise InvalidProjectOperationError("Remove failed mobiles and preview again.")
    if (
        set(p.mobile_ids) != results.reports.keys() | results.errors.keys()
        or results.reports.keys() & results.errors.keys()
        or (ligand and results.proposals.keys() != results.reports.keys())
    ):
        raise InvalidProjectOperationError("Incomplete batch. No changes applied.")
    if not p.include_preview and p.preview_digest is None:
        return response, []

    def transform(index: int, key: str) -> PreparedMobile | CoordinatePatch:
        report = response.reports[key]
        before = read_model(snapshot, key)
        ids = [a.id for a in before.atoms]
        folder = directory / str(index)
        proposal = results.proposals.get(key)
        receipt = report.model_dump(mode="json")
        if isinstance(report, LigandReport):
            if not isinstance(p.options, LigandOptions) or proposal is None:
                raise InvalidProjectOperationError("Invalid ligand response.")
            after = NormalizedStructureV1.from_bytes(read_verified_file(folder, proposal))
            receipt.update(
                candidate_key=p.options.candidate_key,
                input_hash=p.options.input_hash,
                reference_atom_ids=results.reference_atom_ids,
                requested_method=p.options.method,
            )
        else:
            after = apply_rigid_transform(before, ids, report.fit.rotation, report.fit.translation)
        artifact_id = snapshot.inputs[key].artifact_id
        if p.preview_digest is None:
            return CoordinatePatch(
                entry_id=key,
                artifact_id=artifact_id,
                atom_ids=ids,
                coordinates=after.active_coordinates,
            )

        if proposal is None:
            folder.mkdir()
            proposal = stage_file(folder, "normalized.json", after.to_bytes())
            read_verified_file(folder, proposal)
        desc = proposal
        relative = Path("artifacts") / "sha256" / desc.sha256[:2] / desc.sha256
        destination = (snapshot.root / relative).resolve()
        if not destination.is_relative_to(snapshot.root):
            raise InvalidProjectOperationError("Invalid artifact store.")
        staged = StagedArtifact(
            folder / desc.filename, destination, relative.as_posix(), desc.size, desc.sha256
        )
        return PreparedMobile(key, artifact_id, before, after, staged, receipt)

    mobiles = []
    for index, key in enumerate(p.mobile_ids):
        if key in results.errors:
            continue
        await controller._check_disconnect(request)
        item = await offload_owned_work(transform, index, key)
        if isinstance(item, CoordinatePatch):
            response.patches.append(item)
        else:
            mobiles.append(item)
    return response, mobiles


async def execute_alignment(
    controller: EditExecutionController,
    request: Request,
    project_id: str,
    payload: AlignmentRequest,
) -> bytes:
    kind: EditKind = "preview" if payload.preview_digest is None else "model"
    attempt = None
    if payload.attempt_id is not None:
        # Reserve before admission so a duplicate cannot dispatch while the first
        # request computes or finishes. Never take an artifact ID from the client.
        with controller.factory() as session:
            artifact_id = session.scalar(
                select(StructureEntry.current_artifact_id).where(
                    StructureEntry.project_id == project_id,
                    StructureEntry.id == payload.reference_id,
                )
            )
        if not artifact_id:
            raise InvalidProjectOperationError("Missing alignment reference. Preview again.")
        attempt = await controller._register_attempt(
            str(payload.attempt_id),
            "alignment",
            project_id,
            payload.reference_id,
            AlignmentAttemptInput(
                expected_revision=payload.expected_revision,
                expected_artifact_id=artifact_id,
                payload=payload,
            ),
        )
    directory = None
    progress_key = (project_id, payload.progress_id) if payload.progress_id else None
    admitted = False
    try:
        await controller._admit(kind, request)
        admitted = True
        controller.work_root.mkdir(parents=True, exist_ok=True)
        directory = Path(tempfile.mkdtemp(prefix="align-", dir=controller.work_root))
        snapshot = await offload_owned_work(capture, controller, project_id, payload)
        if (
            attempt
            and attempt.expected_artifact_id != snapshot.inputs[payload.reference_id].artifact_id
        ):
            raise InvalidProjectOperationError("Alignment reference changed. Preview again.")
        manifest = stage_file(directory, "request.json", snapshot.model_dump_json().encode())
        output = await controller._run_child(directory, manifest, request, kind, {}, progress_key)
        response, mobiles = await prepare(controller, request, directory, snapshot, output.envelope)
        await controller._check_disconnect(request)
        if mobiles:
            response.project = publish_alignment(
                controller.factory,
                controller.settings,
                project_id=project_id,
                expected_revision=payload.expected_revision,
                reference_id=payload.reference_id,
                reference_artifact_id=snapshot.inputs[payload.reference_id].artifact_id,
                mobiles=mobiles,
                copies=payload.copies,
                selection=payload.selection,
                attempt=attempt,
            )
        elif await offload_owned_work(capture, controller, project_id, payload) != snapshot:
            raise InvalidProjectOperationError("Inputs changed. Preview again.")
        try:
            return (await offload_owned_work(response.model_dump_json)).encode()
        except Exception as error:
            raise EditExecutionError(
                500,
                "edit_response_failed",
                "Alignment response unavailable. Check the outcome before retrying.",
            ) from error
    except Exception as error:
        # A response projection error after commit must not look like an input
        # rejection to the client. The receipt is authoritative in this window.
        if attempt is not None and attempt.publication_started:
            raise EditExecutionError(
                500,
                "alignment_confirmation_failed",
                "Alignment confirmation failed. Check the outcome before retrying.",
            ) from error
        raise
    finally:
        try:
            if directory is not None:
                await offload_owned_work(shutil.rmtree, directory, True)
        finally:
            if admitted:
                if progress_key is not None:
                    controller.alignment_progress.pop(progress_key, None)
                controller.active = False
            if attempt is not None:
                controller.attempts.finish(attempt)
