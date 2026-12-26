"""Explicit, undoable import of a retained primary structure artifact."""

from __future__ import annotations

import hashlib
import io
from collections.abc import Iterator
from uuid import NAMESPACE_URL, uuid5

from neistra_core.adapters import AdapterError
from neistra_core.artifacts import ArtifactRecord, LocalArtifactStore
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .host_adapter import HostError, Payload
from .host_artifacts import TransferError, _directory, _open, _record
from .host_catalog import _fingerprint
from .host_runs import Run, path_for, read
from .host_snapshots import EntryBinding, capture_molecular_snapshot
from .import_export import ImportExportService, ImportLimitError, UploadPayload, safe_filename_stem
from .models import Project, StructureEntry
from .project_publication import lock_project_publication
from .project_service import ImportGroup, ProjectService, RevisionConflictError
from .schemas import ImportRead, ProjectRead
from .settings import Settings


def supported_sdf_coordinates(spec: Payload) -> bool:
    """The native SDF reader interprets unlabelled coordinates as angstroms."""
    return spec.get("coordinate_frame") != "generated 2D" and spec.get("unit") in (
        None,
        "Å",
        "angstrom",
        "Angstrom",
    )


def is_primary_sdf(run: Run, index: int) -> bool:
    spec = _primary_sdf(run, index)
    return spec is not None and supported_sdf_coordinates(spec)


def sdf_warning(run: Run, index: int) -> str | None:
    spec = _primary_sdf(run, index)
    if spec and spec.get("coordinate_frame") == "generated 2D":
        return "Download only. Generated 2D depictions have no 3D coordinates."
    if spec and not supported_sdf_coordinates(spec):
        return "Download only. Import requires coordinates in angstroms."
    return None


def _primary_sdf(run: Run, index: int) -> Payload | None:
    return _primary_structure(run, index, "sdf")


def pdb_frame(run: Run, index: int) -> str | None:
    """Separate copy only. The frame declaration does not establish atom identity."""
    spec = _primary_structure(run, index, "pdb")
    if (
        spec
        and not run.error
        and not run.cancel
        and spec.get("coordinate_frame") in ("input", "workflow output")
        and spec.get("unit") in ("Å", "angstrom", "Angstrom")
    ):
        return str(spec["coordinate_frame"])
    return None


def _primary_structure(run: Run, index: int, fmt: str) -> Payload | None:
    if not run.complete or run.status != "COMPLETED" or not 0 <= index < len(run.rows):
        return None
    row = run.rows[index]
    if (
        row.get("kind") != "artifact"
        or row.get("available") is not True
        or row.get("suffix") != f".{fmt}"
        or not row.get("record")
    ):
        return None
    outputs = run.snapshot.get("descriptor", {}).get("outputs", [])
    ports = [port for port in outputs if port.get("result_path_key") == row.get("name")]
    if len(ports) != 1:
        return None
    declaration = ports[0].get("semantics")
    if (
        isinstance(declaration, dict)
        and declaration.get("purpose") == "primary"
        and declaration.get("format") == fmt
        and declaration.get("representation") == "structure"
    ):
        return dict(declaration)
    return None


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


def _existing_records(
    session: Session, project_id: str, group: ImportGroup, count: int
) -> dict[int, str]:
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
        # Membership can change after import. Legacy entries also lack this
        # presentation hint. Neither case makes a new molecular record.
        if any(origin.get(k) != group.provenance[k] for k in ("run_id", "output")):
            continue
        if any(origin.get(k) != v for k, v in group.provenance.items() if k != "group_id"):
            raise HostError("conflicting_import_target")
        index = origin.get("record_index")
        if (
            type(index) is not int
            or index in found
            or not 0 <= index < count
            or type(origin.get("record_count")) is not int
            or origin["record_count"] != count
        ):
            raise HostError("ambiguous_import_records")
        found[index] = entry_id
    return found


def _response(project: ProjectRead, ordered: list[str]) -> ImportRead:
    ids = set(ordered)
    warnings = [
        warning for entry in project.entries if entry.id in ids for warning in entry.warnings
    ]
    return ImportRead(project=project, imported_entry_ids=ordered, warnings=warnings)


def _existing(
    session: Session, project_id: str, group: ImportGroup, count: int
) -> ImportRead | None:
    found = _existing_records(session, project_id, group, count)
    if not found:
        return None
    if len(found) != count:
        raise HostError("partial_import_already_present")
    return _response(
        ProjectService(session).get_project(project_id), [found[i] for i in range(count)]
    )


def _selected_records(
    settings: Settings, run: Run, index: int, table_index: int, ordinals: list[int]
) -> tuple[frozenset[int], list[Payload]]:
    from .host_tables import result_table

    if (
        not ordinals
        or len(ordinals) > 50
        or min(ordinals) < 1
        or len(set(ordinals)) != len(ordinals)
        or run.error
        or run.cancel
        or not is_primary_sdf(run, index)
    ):
        raise HostError("invalid_record_selection")
    table = result_table(settings, run, table_index, selected=frozenset(ordinals))
    if table["warnings"]:
        raise HostError("unverified_record_mapping")
    rows = {item["ordinal"]: item for item in table["rows"]}
    selected: set[int] = set()
    sources: list[Payload] = []
    for ordinal in ordinals:
        item = rows.get(ordinal)
        if (
            not item
            or item["warnings"]
            or not item["record"]
            or not (item["joinable"] or item.get("derived"))
        ):
            raise HostError("unverified_record_mapping")
        record = item["record"]
        position = record["one_based_record"] - 1
        if record["index"] != index or position in selected:
            raise HostError("conflicting_import_target")
        selected.add(position)
        if item["source"]["entry_id"] is not None:
            sources.append(item["source"])
        if item["reference"] and item["reference"]["entry_id"] is not None:
            sources.append(item["reference"])
    return frozenset(selected), sources


def incorporate(
    session: Session,
    settings: Settings,
    project_id: str,
    key: str,
    index: int,
    expected_revision: int,
    *,
    table_index: int | None = None,
    ordinals: list[int] | None = None,
) -> ImportRead:
    """One manual selection, with one group per run and one import command per file."""
    run = read(path_for(settings, project_id, key))
    if table_index is None and ordinals is None:
        return _import(session, settings, run, index, expected_revision)
    if table_index is None or ordinals is None:
        raise HostError("invalid_record_selection")
    selection = _selected_records(settings, run, index, table_index, ordinals)
    return _import(session, settings, run, index, expected_revision, selection=selection)


def _import(
    session: Session,
    settings: Settings,
    run: Run,
    index: int,
    expected_revision: int,
    *,
    links: list[Payload] | None = None,
    recovery: bool = False,
    selection: tuple[frozenset[int], list[Payload]] | None = None,
) -> ImportRead:
    project_id, key = run.project_id, run.id
    pdb = links is None and selection is None and not recovery and pdb_frame(run, index) is not None
    if not (pdb or is_primary_sdf(run, index)) or run.fingerprint != _fingerprint(run.snapshot):
        raise HostError("ineligible_structure_result")
    row = run.rows[index]
    try:
        record = ArtifactRecord(**row["record"])
    except TypeError:
        raise HostError("invalid_result_artifact") from None
    group_id = str(uuid5(NAMESPACE_URL, f"neistra:project:{project_id}:run:{key}"))
    group = ImportGroup(
        id=group_id,
        name=f"{run.draft['tool_id'][:100]} · {key[:8]}",
        provenance={
            "project_id": project_id,
            "run_id": key,
            "group_id": group_id,
            "review_fingerprint": run.fingerprint,
            "output": row["name"],
            "sha256": record.sha256,
        },
    )
    if recovery:
        assert links is not None
        existing = _existing(session, project_id, group, len(links))
        if not existing:
            raise HostError("import_interrupted_review_again")
        return existing
    service = ImportExportService(session, settings)
    payload = UploadPayload(
        f"{safe_filename_stem(row['name'])}{row['suffix']}", _content(settings, record)
    )
    records = list(_records(payload.data)) if links is not None else []
    try:
        prepared = service.prepare([payload], generate_3d=False, infer_bonds=False)
    except (AdapterError, ImportLimitError) as exc:
        raise HostError(exc.code) from None

    if selection is not None and len(prepared[0].structures) != sum(
        1 for _ in _records(payload.data)
    ):
        raise HostError("unverified_record_mapping")
    if links is not None:
        structures = prepared[0].structures
        if len(structures) != len(links):
            raise HostError("unverified_record_mapping")
        if sum(len(s.atoms) for s in structures) > 10_000:
            raise HostError("large_result_review_required")
        if any(w.blocking for s in structures for w in s.warnings):
            raise HostError("structure_warnings_review_required")
        _verify_records(service, run, records, links)

    # Parsing and content verification run before taking the workspace writer lock.
    lock_project_publication(session, project_id)
    session.expire_all()
    try:
        if links is not None:
            revision = session.scalar(select(Project.revision).where(Project.id == project_id))
            if revision != expected_revision:
                raise HostError("project_changed_review_again")
        sources = selection[1] if selection is not None else links
        if sources is not None:
            ids = {link["entry_id"] for link in sources}
            current = dict(
                session.execute(
                    select(StructureEntry.id, StructureEntry.current_artifact_id).where(
                        StructureEntry.project_id == project_id, StructureEntry.id.in_(ids)
                    )
                )
                .tuples()
                .all()
            )
            if any(
                not link["artifact_id"] or current.get(link["entry_id"]) != link["artifact_id"]
                for link in sources
            ):
                raise HostError("source_changed_review_again")
        if selection is not None:
            requested = selection[0]
            count = len(prepared[0].structures)
            if not requested.issubset(range(count)):
                raise HostError("unverified_record_mapping")
            found = _existing_records(session, project_id, group, count)
            missing = requested.difference(found)
            if missing:
                added = service.commit_import(
                    project_id, expected_revision, prepared, group=group, record_indices=missing
                )
                found.update(zip(sorted(missing), added.imported_entry_ids, strict=True))
                project = added.project
            else:
                project = ProjectService(session).get_project(project_id)
                if expected_revision > project.revision:
                    raise RevisionConflictError(project.revision)
            return _response(project, [found[i] for i in sorted(requested)])
        existing = _existing(session, project_id, group, len(prepared[0].structures))
        if existing:
            if expected_revision > existing.project.revision:
                raise RevisionConflictError(existing.project.revision)
            return existing
        return service.commit_import(project_id, expected_revision, prepared, group=group)
    finally:
        # Native import commits its command. Release the lock on replays and errors.
        session.rollback()


def _records(data: bytes) -> Iterator[bytes]:
    """Preserve exact record bytes, accepting only complete SDF separator lines."""
    start = 0
    stream = io.BytesIO(data)
    for line in stream:
        if line not in (b"$$$$\n", b"$$$$\r\n", b"$$$$"):
            if line.strip() == b"$$$$" or b"\x00" in line:
                raise HostError("structure_identity_unverified")
            continue
        end = stream.tell()
        if end - start == len(line):
            raise HostError("structure_identity_unverified")
        yield data[start:end]
        start = end
    if not start or start != len(data):
        raise HostError("structure_identity_unverified")


def _explicit_3d(block: bytes) -> bool:
    header = block.find(b"\n") + 1
    line = block[header : header + 22]
    return header > 0 and b"\n" not in line and line[20:] == b"3D"


def _verify_records(
    service: ImportExportService, run: Run, records: list[bytes], links: list[Payload]
) -> None:
    from .host_identity import verify_identity

    dimensions: dict[str, bytes] = {}
    if len(records) != len(links):
        raise HostError("structure_identity_unverified")
    evidence = {(item["input"], item["ordinal"]): item for item in run.sources}
    if len(evidence) != len(run.sources):
        raise HostError("structure_identity_unverified")
    for link, output in zip(links, records, strict=True):
        key, ordinal = link["input"], link["ordinal"]
        source = evidence[key, ordinal]
        snapshot = capture_molecular_snapshot(
            service.session,
            service.settings,
            project_id=run.project_id,
            expected_revision=run.draft["expected_revision"],
            binding=EntryBinding(entry_id=link["entry_id"], artifact_id=link["artifact_id"]),
            role=source["role"],
            ordinal=ordinal,
        )
        submitted = run.snapshot["inputs"][key][ordinal]["asset"]
        if (
            snapshot.sha256 != submitted["sha256"]
            or snapshot.sha256 != source["sha256"]
            or snapshot.artifact_sha256 != source["artifact_sha256"]
            or list(snapshot.atom_ids) != source["atom_ids"]
            or any(w.blocking for w in snapshot.warnings)
        ):
            raise HostError("structure_identity_unverified")
        # Native export sets the 3D flag on every conformer. Require affirmative
        # geometry evidence from the original record before trusting that flag.
        if (
            not snapshot.original_artifact_id
            or snapshot.original_sha256 != source["original_sha256"]
            or snapshot.original_artifact_id != source["original_artifact_id"]
            or snapshot.original_record_index != source["original_record_index"]
        ):
            raise HostError("structure_identity_unverified")
        original_id = snapshot.original_artifact_id
        if original_id not in dimensions:
            original = service.artifacts.read_bounded_verified_bytes(
                original_id, service.settings.max_structure_file_bytes
            )
            fmt = service.artifacts.load_normalized(snapshot.artifact_id).source.format
            if fmt not in {"mol", "sdf"}:
                raise HostError("structure_identity_unverified")
            blocks = _records(original) if fmt == "sdf" else iter([original])
            dimensions[original_id] = bytes(_explicit_3d(block) for block in blocks)
        flags = dimensions[original_id]
        idx = snapshot.original_record_index
        if not 0 <= idx < len(flags) or not flags[idx] or not _explicit_3d(output):
            raise HostError("structure_identity_unverified")
        verify_identity(snapshot.data, output)


def _automatic_target(settings: Settings, run: Run) -> tuple[int, list[Payload]]:
    """Require the producer's exact source-to-record mapping, never title or order."""
    from .host_tables import result_table

    candidates = [i for i in range(len(run.rows)) if is_primary_sdf(run, i)]
    if len(candidates) != 1 or run.error:
        raise HostError("select_primary_structure_result")
    index = candidates[0]
    row = run.rows[index]
    if row["record"]["size"] > 1024 * 1024:
        raise HostError("large_result_review_required")
    ports = run.snapshot["descriptor"]["outputs"]
    primary = next(port for port in ports if port["result_path_key"] == row["name"])
    role = primary["name"] + ":one_based_record"
    manifests = [
        port["result_path_key"]
        for port in ports
        if any(c.get("role") == role for c in (port.get("semantics") or {}).get("columns", []))
    ]
    tables = [
        i
        for i, item in enumerate(run.rows)
        if item.get("kind") == "artifact" and item["name"] in manifests
    ]
    if len(manifests) != 1 or len(tables) != 1:
        raise HostError("unverified_record_mapping")
    table = result_table(settings, run, tables[0], limit=100)
    if table["total"] > 100:
        raise HostError("large_result_review_required")
    if table["warnings"] or not table["rows"]:
        raise HostError("unverified_record_mapping")
    frames = {item["frame"] for item in table["rows"]}
    declared = primary["semantics"].get("coordinate_frame")
    if declared == "regenerated" or "regenerated" in frames:
        raise HostError("regenerated_coordinates_require_review")
    if len(frames) != 1 or (
        declared is not None
        and (
            not isinstance(declared, str)
            or not declared.strip()
            or frames not in ({None}, {declared})
        )
    ):
        raise HostError("structure_identity_unverified")
    references = {item["reference"]["id"] for item in table["rows"] if item["reference"]}
    if len(references) > 1 or any(frame is not None and not frame.strip() for frame in frames):
        raise HostError("structure_identity_unverified")
    links = {}
    for item in table["rows"]:
        source, record = item["source"], item["record"]
        if (
            item["warnings"]
            or not source
            or not source["entry_id"]
            or not source["artifact_id"]
            or not record
            or record["index"] != index
        ):
            raise HostError("unverified_record_mapping")
        links[record["one_based_record"]] = source
    if sorted(links) != list(range(1, table["total"] + 1)):
        raise HostError("unverified_record_mapping")
    return index, [links[i] for i in sorted(links)]


def automatic_import(session: Session, settings: Settings, run: Run, *, recovery: bool) -> None:
    """Set a separate adoption outcome. Never turn retention success into a failed run."""
    try:
        index, links = _automatic_target(settings, run)
        _import(
            session,
            settings,
            run,
            index,
            run.draft["expected_revision"],
            links=links,
            recovery=recovery,
        )
    except HostError as exc:
        run.import_error = exc.code
    except RevisionConflictError:
        run.import_error = "project_changed_review_again"
    except (
        SQLAlchemyError,
        OSError,
        LookupError,
        TypeError,
        ValueError,
        RuntimeError,
        AttributeError,
    ):
        run.import_error = "unable_to_import_result"
    else:
        run.import_state = "imported"
        return
    run.import_state = "review"
