"""Capture, run bounded correspondence, then publish through a fresh transaction."""

import hashlib
import shutil
import tempfile
from pathlib import Path

from fastapi import Request
from neistra_core.transforms import apply_rigid_transform
from pydantic import Field

from neistra_api.alignment_compute import AlignmentRequest, Results, Snapshot, read_model
from neistra_api.alignment_publication import PreparedMobile, publish_alignment
from neistra_api.async_work import offload_owned_work
from neistra_api.edit_artifacts import StagedArtifact
from neistra_api.edit_execution import EditExecutionController, EditKind
from neistra_api.edit_execution_data import (
    FileDescriptor,
    ImmutableEditInput,
    read_verified_file,
    stage_file,
)
from neistra_api.models import Artifact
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
        # Both decoded models and all conformers survive until the atomic commit.
        # Reserve 16x the serialized input for models, coordinate spans and staging.
        remaining = controller.settings.edit_worker_max_rss_bytes // 16
        for key in [payload.reference_id, *payload.mobile_ids]:
            entry = require_included(service._entry(project, key))
            _require_static(entry)
            if key != payload.reference_id and entry.locked and not payload.copies:
                raise InvalidProjectOperationError(f"Unlock {entry.name} or align a copy.")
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
                    "Alignment exceeds the batch memory budget. Choose fewer mobile proteins."
                )
            inputs[key] = ImmutableEditInput(
                artifact_id=artifact.id,
                relative_path=artifact.relative_path,
                size=artifact.size,
                sha256=artifact.sha256,
            )
        return Snapshot(root=controller.settings.data_dir.resolve(), inputs=inputs, payload=payload)


async def prepare(
    controller: EditExecutionController,
    request: Request,
    directory: Path,
    snapshot: Snapshot,
    file: FileDescriptor,
) -> tuple[AlignmentResponse, list[PreparedMobile]]:
    raw = await offload_owned_work(read_verified_file, directory, file)
    results = await offload_owned_work(Results.model_validate_json, raw)
    p = snapshot.payload
    digest = hashlib.sha256(
        snapshot.model_dump_json(exclude={"payload": {"preview_digest"}}).encode() + raw
    ).hexdigest()
    response = AlignmentResponse(reports=results.reports, errors=results.errors, digest=digest)
    if p.preview_digest is not None and digest != p.preview_digest:
        raise InvalidProjectOperationError("The alignment changed. Preview again.")
    if results.errors:
        return response, []
    if set(p.mobile_ids) != results.reports.keys():
        raise InvalidProjectOperationError("Incomplete batch. No changes applied.")
    if not p.include_preview and p.preview_digest is None:
        return response, []

    def transform(index: int, key: str) -> PreparedMobile | CoordinatePatch:
        report = response.reports[key]
        before = read_model(snapshot, key)
        ids = [a.id for a in before.atoms]
        after = apply_rigid_transform(before, ids, report.fit.rotation, report.fit.translation)
        artifact_id = snapshot.inputs[key].artifact_id
        if p.preview_digest is None:
            return CoordinatePatch(
                entry_id=key,
                artifact_id=artifact_id,
                atom_ids=ids,
                coordinates=after.active_coordinates,
            )

        folder = directory / str(index)
        folder.mkdir()
        desc = stage_file(folder, "normalized.json", after.to_bytes())
        read_verified_file(folder, desc)
        relative = Path("artifacts") / "sha256" / desc.sha256[:2] / desc.sha256
        destination = (snapshot.root / relative).resolve()
        if not destination.is_relative_to(snapshot.root):
            raise InvalidProjectOperationError("Invalid artifact store.")
        staged = StagedArtifact(
            folder / desc.filename, destination, relative.as_posix(), desc.size, desc.sha256
        )
        return PreparedMobile(
            key, artifact_id, before, after, staged, report.model_dump(mode="json")
        )

    mobiles = []
    for index, key in enumerate(p.mobile_ids):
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
    await controller._admit(kind, request)
    directory = None
    try:
        controller.work_root.mkdir(parents=True, exist_ok=True)
        directory = Path(tempfile.mkdtemp(prefix="align-", dir=controller.work_root))
        snapshot = await offload_owned_work(capture, controller, project_id, payload)
        manifest = stage_file(directory, "request.json", snapshot.model_dump_json().encode())
        output = await controller._run_child(directory, manifest, request, kind, {})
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
            )
        elif capture(controller, project_id, payload) != snapshot:
            raise InvalidProjectOperationError("Inputs changed. Preview again.")
        return (await offload_owned_work(response.model_dump_json)).encode()
    finally:
        controller.active = False
        if directory is not None:
            await offload_owned_work(shutil.rmtree, directory, True)
