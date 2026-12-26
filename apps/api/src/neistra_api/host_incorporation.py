"""Explicit, undoable import of a retained primary structure artifact."""

from __future__ import annotations

import hashlib
from uuid import NAMESPACE_URL, uuid5

from neistra_core.adapters import AdapterError
from neistra_core.artifacts import ArtifactRecord, LocalArtifactStore
from sqlalchemy import select
from sqlalchemy.orm import Session

from .host_adapter import HostError
from .host_artifacts import TransferError, _directory, _open, _record
from .host_catalog import _fingerprint
from .host_runs import Run, path_for, read
from .import_export import ImportExportService, ImportLimitError, UploadPayload, safe_filename_stem
from .models import StructureEntry
from .project_publication import lock_project_publication
from .project_service import ImportGroup, ProjectService, RevisionConflictError
from .schemas import ImportRead
from .settings import Settings


def is_primary_sdf(run: Run, index: int) -> bool:
    if not run.complete or run.status != "COMPLETED" or not 0 <= index < len(run.rows):
        return False
    row = run.rows[index]
    if (
        row.get("kind") != "artifact"
        or row.get("available") is not True
        or row.get("suffix") != ".sdf"
        or not row.get("record")
    ):
        return False
    outputs = run.snapshot.get("descriptor", {}).get("outputs", [])
    ports = [port for port in outputs if port.get("result_path_key") == row.get("name")]
    if len(ports) != 1:
        return False
    declaration = ports[0].get("semantics")
    return (
        isinstance(declaration, dict)
        and declaration.get("purpose") == "primary"
        and declaration.get("format") == "sdf"
        and declaration.get("representation") == "structure"
    )


def _content(settings: Settings, record: ArtifactRecord) -> bytes:
    limit = min(settings.max_structure_file_bytes, settings.max_upload_request_bytes)
    root = settings.data_dir / "host-results"
    try:
        if root.resolve() != root or record != _record(record.size, record.sha256, limit):
            raise HostError("invalid_result_artifact")
        store = LocalArtifactStore(root)
        with (
            _directory(store.root, record.relative_path.split("/")[:-1]) as directory,
            _open(directory, record.sha256, record.size) as stream,
        ):
            data = stream.read(record.size + 1)
        if len(data) != record.size or hashlib.sha256(data).hexdigest() != record.sha256:
            raise HostError("checksum_mismatch")
        return data
    except TransferError as exc:
        raise HostError(exc.code) from None
    except (OSError, TypeError, ValueError):
        raise HostError("invalid_result_artifact") from None


def _existing(
    session: Session, project_id: str, group: ImportGroup, count: int
) -> ImportRead | None:
    # Entries may be renamed or regrouped. Copies carry the original provenance
    # but their new IDs must never stand in for the imported records.
    found: dict[int, str] = {}
    for entry_id, metadata in session.execute(
        select(StructureEntry.id, StructureEntry.user_metadata).where(
            StructureEntry.project_id == project_id
        )
    ):
        origin = metadata.get("import")
        if not isinstance(origin, dict) or origin.get("entry_id") != entry_id:
            continue
        if any(origin.get(k) != v for k, v in group.provenance.items()):
            continue
        index = origin.get("record_index")
        if type(index) is not int or index in found or origin.get("record_count") != count:
            raise HostError("ambiguous_import_records")
        found[index] = entry_id
    if not found:
        return None
    if len(found) != count or sorted(found) != list(range(count)):
        raise HostError("partial_import_already_present")
    project = ProjectService(session).get_project(project_id)
    ids = set(found.values())
    warnings = [
        warning for entry in project.entries if entry.id in ids for warning in entry.warnings
    ]
    return ImportRead(
        project=project, imported_entry_ids=[found[i] for i in range(count)], warnings=warnings
    )


def incorporate(
    session: Session,
    settings: Settings,
    project_id: str,
    key: str,
    index: int,
    expected_revision: int,
) -> ImportRead:
    """One manual selection, with one group per run and one import command per file."""
    run = read(path_for(settings, project_id, key))
    if not is_primary_sdf(run, index) or run.fingerprint != _fingerprint(run.snapshot):
        raise HostError("ineligible_structure_result")
    row = run.rows[index]
    try:
        record = ArtifactRecord(**row["record"])
    except TypeError:
        raise HostError("invalid_result_artifact") from None
    group = ImportGroup(
        id=str(uuid5(NAMESPACE_URL, f"neistra:project:{project_id}:run:{key}")),
        name=f"{run.draft['tool_id'][:100]} · {key[:8]}",
        provenance={
            "project_id": project_id,
            "run_id": key,
            "review_fingerprint": run.fingerprint,
            "output": row["name"],
            "sha256": record.sha256,
        },
    )
    service = ImportExportService(session, settings)
    payload = UploadPayload(f"{safe_filename_stem(row['name'])}.sdf", _content(settings, record))
    try:
        prepared = service.prepare([payload], generate_3d=False, infer_bonds=False)
    except (AdapterError, ImportLimitError) as exc:
        raise HostError(exc.code) from None

    # Parsing and content verification run before taking the workspace writer lock.
    lock_project_publication(session, project_id)
    session.expire_all()
    try:
        existing = _existing(session, project_id, group, len(prepared[0].structures))
        if existing:
            if expected_revision > existing.project.revision:
                raise RevisionConflictError(existing.project.revision)
            return existing
        return service.commit_import(project_id, expected_revision, prepared, group=group)
    finally:
        # Native import commits its command. Release the lock on replays and errors.
        session.rollback()
