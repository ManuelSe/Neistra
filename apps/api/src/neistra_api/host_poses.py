"""Resolve declared pose associations before displaying or adopting any pair."""

from __future__ import annotations

import csv
import hashlib
import io
import re
import stat
import zipfile
import zlib
from collections import Counter
from dataclasses import dataclass
from uuid import NAMESPACE_URL, uuid5

from neistra_core.adapters import AdapterError
from neistra_core.artifacts import ArtifactRecord
from sqlalchemy import select
from sqlalchemy.orm import Session

from .host_adapter import HostError, Payload
from .host_catalog import _fingerprint
from .host_incorporation import _content, _records, _response, pdb_frame
from .host_runs import Run
from .host_tables import _Column, _decimal, _lines, _links, _output, _read
from .import_export import ImportExportService, ImportLimitError, PreparedFile, UploadPayload
from .models import StructureEntry
from .project_publication import lock_project_publication
from .project_service import ImportGroup, ProjectService, RevisionConflictError
from .schemas import ImportRead
from .settings import Settings

_SOURCE = "source_id"
_POSE = "derived_id"
_RANK = "engine order within ligand"
_PORT = "SDF result key"
_POSITION = "one-based pose record"
_FRAME = "coordinate frame"
_POLICY = "static or flexible"
_DIGEST = "receptor state SHA-256"
_ERROR = "unavailable association"
_REQUIRED = {_SOURCE, _POSE, _RANK, _PORT, _POSITION, _FRAME, _POLICY, _DIGEST, _ERROR}
_MEMBER = re.compile(r"([a-f0-9]{64})\.(sdf|pdb|pdbqt)")
_ID = re.compile(r"[\w.-][\w.:-]{0,255}", re.ASCII)


def has_poses(run: Run, index: int) -> bool:
    port = _output(run, index, "csv", "table")
    return bool(
        port and any(c.get("role") == _POSITION for c in port["semantics"].get("columns") or [])
    )


def _artifact(run: Run, key: str, fmt: str, representation: str) -> tuple[Payload, Payload]:
    matches = [
        (i, p)
        for i, row in enumerate(run.rows)
        if row["name"] == key and (p := _output(run, i, fmt, representation))
    ]
    if len(matches) != 1:
        raise HostError("missing_pose_artifact")
    index, port = matches[0]
    return run.rows[index], port["semantics"]


def _states(settings: Settings, data: bytes) -> dict[str, bytes]:
    return structure_bundle(settings, data, None)


def structure_bundle(
    settings: Settings, data: bytes, digests: dict[str, str] | None
) -> dict[str, bytes]:
    """Read only bounded, digest-verified regular members. Never extract a path."""
    result: dict[str, bytes] = {}
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        infos = archive.infolist()
        if len(infos) > min(settings.max_archive_members, 10000) or sum(
            i.file_size for i in infos
        ) > min(settings.max_archive_uncompressed_bytes, 100 * 1024**2):
            raise HostError("receptor_archive_limit")
        if digests is not None and len(infos) != len(digests):
            raise HostError("invalid_representative_bundle")
        for info in infos:
            match = _MEMBER.fullmatch(info.filename)
            expected = (
                (match[1] if match else None) if digests is None else digests.get(info.filename)
            )
            if (
                not expected
                or info.orig_filename != info.filename
                or info.filename in result
                or info.flag_bits & 1
                or info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                or stat.S_IFMT(info.external_attr >> 16) not in (0, stat.S_IFREG)
                or not 0 < info.file_size <= settings.max_structure_file_bytes
                or info.file_size > info.compress_size * settings.max_archive_compression_ratio
            ):
                raise HostError("invalid_receptor_bundle")
            with archive.open(info) as member:
                raw = member.read(info.file_size + 1)
            if len(raw) != info.file_size or hashlib.sha256(raw).hexdigest() != expected:
                raise HostError("receptor_checksum_mismatch")
            result[info.filename] = raw
    return result


@dataclass
class Collection:
    columns: list[_Column]
    rows: list[Payload]
    poses: dict[str, list[bytes]]
    receptors: dict[str, bytes]
    warnings: list[str]


def _depiction(block: bytes) -> bool:
    start = block.find(b"\n") + 1
    header = block[start : start + 22]
    return start > 0 and b"\n" not in header and header[20:].upper() == b"2D"


def _collection(settings: Settings, run: Run, index: int) -> Collection:
    port = _output(run, index, "csv", "table")
    if not port or _fingerprint(run.snapshot) != run.fingerprint:
        raise HostError("invalid_pose_snapshot")
    columns = [_Column.model_validate(c) for c in port["semantics"]["columns"]]
    names = {c.role: c.name for c in columns}
    members = [r for r in names if re.fullmatch(r"[\w.-]+:zip member", r)]
    if (
        len(columns) > 64
        or len(names) != len(columns)
        or not _REQUIRED <= names.keys()
        or len(members) != 1
        or not any(c.role == _RANK and c.ranking == "ascending" for c in columns)
    ):
        raise HostError("ambiguous_pose_manifest")
    member = members[0]
    reader = csv.reader(
        _lines(_read(settings, run.rows[index]).removeprefix(b"\xef\xbb\xbf")), strict=True
    )
    header = next(reader, [])
    if (
        len(set(header)) != len(header)
        or len(header) > 64
        or not set(names.values()) <= set(header)
        or len(set(names.values())) != len(names)
    ):
        raise HostError("invalid_pose_header")
    entries = []
    for ordinal, fields in enumerate(reader, 1):
        if ordinal > 20000 or len(fields) != len(header) or any(len(v) > 512 for v in fields):
            raise HostError("pose_table_limit")
        data = dict(zip(header, fields, strict=True))
        entries.append({role: data[name] for role, name in names.items()})
    ids = Counter(e[_POSE] for e in entries if e[_POSE])
    rank_sets: dict[str, list[str]] = {}
    for e in entries:
        if e[_POSE]:
            rank_sets.setdefault(e[_SOURCE], []).append(e[_RANK])
    invalid_ranks = {
        key
        for key, values in rank_sets.items()
        if set(values) != {str(i) for i in range(1, len(values) + 1)}
    }
    ligand_inputs = {
        p["name"]
        for p in run.snapshot["descriptor"]["inputs"]
        if (p.get("semantics") or {}).get("role") in ("ligand", "ligand_multisdf")
    }
    positions = Counter((e[_PORT], e[_POSITION]) for e in entries if e[_PORT])
    ports = {k for k, _ in positions}
    if len(ports) > 4:
        raise HostError("pose_port_limit")
    poses: dict[str, list[bytes]] = {}
    specs = {}
    warnings: list[str] = []
    receptors = {}
    if ports:
        try:
            bundle, _ = _artifact(run, member.split(":")[0], "zip", "artifact")
            receptors = _states(settings, _content(settings, ArtifactRecord(**bundle["record"])))
        except (HostError, zipfile.BadZipFile, zlib.error, RuntimeError, OSError, ValueError):
            warnings.append("Receptor archive unavailable or invalid. Paired scenes disabled.")
    budget = min(settings.max_structure_file_bytes, 100 * 1024**2)
    for key in sorted(ports):
        try:
            row, spec = _artifact(run, key, "sdf", "pose")
            if spec.get("unit") != "Å" or spec.get("receptor") not in ("static", "flexible"):
                raise HostError("unsupported_pose_declaration")
            budget -= row["record"]["size"]
            if budget < 0:
                raise HostError("pose_table_limit")
            blocks: list[bytes] = []
            for block in _records(_content(settings, ArtifactRecord(**row["record"]))):
                if len(blocks) >= 20000:
                    raise HostError("pose_table_limit")
                blocks.append(block)
            actual = {n: count for (k, n), count in positions.items() if k == key}
            if actual != {str(i): 1 for i in range(1, len(blocks) + 1)}:
                raise HostError("inconsistent_pose_positions")
            poses[key] = blocks
            specs[key] = spec
        except HostError:
            warnings.append("Pose file, units or record positions could not be verified.")
    ambiguous = {
        name
        for name, body in receptors.items()
        if (
            name.endswith(".pdb")
            and sum(line.startswith(b"MODEL ") for line in io.BytesIO(body)) > 1
        )
        or (name.endswith(".sdf") and _depiction(body))
    }
    links = _links(run)
    rows = []
    metrics = [c for c in columns if c.ranking and c.role != _RANK]
    for ordinal, e in enumerate(entries, 1):
        source, pose, key, frame, policy, digest = (
            e[k] for k in (_SOURCE, _POSE, _PORT, _FRAME, _POLICY, _DIGEST)
        )
        spec = specs.get(key, {})
        link = links.get(source)
        problems = []
        rank = int(e[_RANK]) if re.fullmatch("[1-9][0-9]{0,8}", e[_RANK]) else None
        position = int(e[_POSITION]) if key in poses else None
        if not link or link["input"] not in ligand_inputs or not _ID.fullmatch(source):
            link = None
            problems.append("Unknown or ambiguous source.")
        if e[_ERROR]:
            problems.append(
                "Score only" if e[_ERROR] == "Score only" else "Paired scene unavailable."
            )
        elif (
            not _ID.fullmatch(pose)
            or ids[pose] != 1
            or not rank
            or source in invalid_ranks
            or not position
        ):
            problems.append("Pose identity, rank or record unavailable.")
        elif (
            not _ID.fullmatch(frame)
            or frame != spec.get("coordinate_frame")
            or policy != spec.get("receptor")
        ):
            problems.append("Coordinate frame or receptor policy mismatch.")
        elif (
            e[member] not in receptors
            or e[member] in ambiguous
            or e[member].split(".")[0] != digest
            or e[member].endswith(".pdbqt")
        ):
            problems.append("Matching supported receptor state unavailable.")
        elif position is not None and _depiction(poses[key][position - 1]):
            problems.append("2D pose record. Download only.")
        values = {}
        for c in metrics:
            value = e[c.role]
            if value and _decimal(value) is None:
                value = ""
                problems.append("Invalid measurement.")
            values[c.name] = value
        rows.append(
            dict(
                ordinal=ordinal,
                source=source if link and _ID.fullmatch(source) else None,
                pose=pose if _ID.fullmatch(pose) else None,
                rank=rank,
                frame=frame if _ID.fullmatch(frame) else None,
                policy=policy if policy in ("static", "flexible") else None,
                record=position,
                receptor=digest if re.fullmatch("[a-f0-9]{64}", digest) else None,
                warnings=problems,
                available=not problems,
                values=values,
                _member=e[member],
                _key=key,
                evidence=link,
            )
        )
    return Collection(metrics, rows, poses, receptors, warnings)


def resolve(settings: Settings, run: Run, index: int) -> Collection:
    try:
        return _collection(settings, run, index)
    except (KeyError, TypeError, IndexError, ValueError, csv.Error, OverflowError):
        raise HostError("invalid_pose_manifest") from None


def page(
    collection: Collection, offset: int, limit: int, best: bool, rank_by: str | None
) -> Payload:
    if offset < 0 or not 1 <= limit <= 100:
        raise HostError("invalid_pose_page")
    rows = collection.rows
    if best:
        rows = [row for row in rows if row["rank"] == 1]
    if rank_by is not None:
        column = next((c for c in collection.columns if c.name == rank_by), None)
        if not column:
            raise HostError("invalid_pose_ranking")
        filled = [r for r in rows if r["values"][rank_by]]
        rows = sorted(
            filled,
            key=lambda r: _decimal(r["values"][rank_by]) or 0,
            reverse=column.ranking == "descending",
        ) + [r for r in rows if not r["values"][rank_by]]
    return dict(
        total=len(rows),
        columns=[c.model_dump() for c in collection.columns],
        warnings=collection.warnings,
        rows=[
            {k: v for k, v in row.items() if not k.startswith("_")}
            for row in rows[offset : offset + limit]
        ],
    )


def _prepare(
    service: ImportExportService, collection: Collection, ordinals: list[int]
) -> list[tuple[PreparedFile, Payload]]:
    if not 1 <= len(ordinals) <= 25 or len(set(ordinals)) != len(ordinals):
        raise HostError("select_up_to_25_poses")
    payloads = []
    metadata = []
    seen = set()
    for ordinal in ordinals:
        if not 1 <= ordinal <= len(collection.rows):
            raise HostError("invalid_pose_selection")
        row = collection.rows[ordinal - 1]
        if not row["available"]:
            raise HostError("unverified_pose")
        member, digest, key = row["_member"], row["receptor"], row["_key"]
        if digest not in seen:
            seen.add(digest)
            payloads.append(
                UploadPayload(
                    "receptor-" + digest[:12] + "." + member.split(".")[1],
                    collection.receptors[member],
                )
            )
            metadata.append(dict(role="receptor", receptor_sha256=digest))
        block = collection.poses[key][row["record"] - 1]
        payloads.append(UploadPayload(f"pose-{ordinal}.sdf", block))
        metadata.append(
            dict(
                role="pose",
                receptor_sha256=digest,
                pose_id=row["pose"],
                pose_port=key,
                sdf_record=row["record"],
                source_id=row["source"],
            )
        )
    try:
        files = service.prepare(payloads, generate_3d=False, infer_bonds=False)
    except (AdapterError, ImportLimitError) as exc:
        raise HostError(exc.code) from None
    if len(files) != len(payloads) or any(
        len(f.structures) != 1 or len(f.structures[0].conformers) != 1 for f in files
    ):
        raise HostError("ambiguous_pose_structure")
    if any(w.blocking for f in files for w in f.structures[0].warnings):
        raise HostError("blocking_structure_warning")
    return list(zip(files, metadata, strict=True))


def preview(session: Session, settings: Settings, collection: Collection, ordinal: int) -> Payload:
    records = _prepare(ImportExportService(session, settings), collection, [ordinal])
    return _scene([item for item, _ in records])


def pdb_preview(session: Session, settings: Settings, run: Run, index: int) -> Payload:
    if not pdb_frame(run, index) or _fingerprint(run.snapshot) != run.fingerprint:
        raise HostError("ineligible_structure_result")
    try:
        record = ArtifactRecord(**run.rows[index]["record"])
        data = _content(settings, record)
    except (TypeError, ValueError):
        raise HostError("invalid_result_artifact") from None
    return preview_pdb_bytes(session, settings, data)


def preview_pdb_bytes(session: Session, settings: Settings, data: bytes) -> Payload:
    try:
        payload = UploadPayload("preview.pdb", data)
        files = ImportExportService(session, settings).prepare(
            [payload], generate_3d=False, infer_bonds=False
        )
    except (AdapterError, ImportLimitError) as exc:
        raise HostError(exc.code) from None
    except (TypeError, ValueError):
        raise HostError("invalid_result_artifact") from None
    if (
        len(files) != 1
        or len(files[0].structures) != 1
        or len(files[0].structures[0].conformers) != 1
    ):
        raise HostError("ambiguous_structure")
    return _scene(list(files))


def _scene(records: list[PreparedFile]) -> Payload:
    atoms: list[list[float | str]] = []
    bonds: list[list[int]] = []
    warnings: list[str] = []
    for item in records:
        structure = item.structures[0]
        if len(atoms) + len(structure.atoms) > 20000 or len(bonds) + len(structure.bonds) > 30000:
            raise HostError("pose_preview_limit")
        offset = len(atoms)
        indices = {a.id: i + offset for i, a in enumerate(structure.atoms)}
        atoms.extend([*a.coordinates, a.element] for a in structure.atoms)
        bonds.extend([indices[b.atom_1_id], indices[b.atom_2_id]] for b in structure.bonds)
        warnings.extend(w.message for w in structure.warnings)
    return dict(
        atoms=atoms,
        bonds=bonds,
        ligand_start=len(records[0].structures[0].atoms) if len(records) > 1 else 0,
        warnings=warnings,
    )


def incorporate_poses(
    session: Session, settings: Settings, run: Run, index: int, revision: int, ordinals: list[int]
) -> ImportRead:
    if run.status != "COMPLETED" or not run.complete or run.error:
        raise HostError("incomplete_pose_run")
    collection = resolve(settings, run, index)
    service = ImportExportService(session, settings)
    records = _prepare(service, collection, ordinals)
    manifest = run.rows[index]
    project = run.project_id
    group_id = str(uuid5(NAMESPACE_URL, f"neistra:project:{project}:run:{run.id}"))
    group = ImportGroup(
        id=group_id,
        name=f"{run.draft['tool_id'][:100]} · {run.id[:8]}",
        provenance=dict(
            project_id=project,
            run_id=run.id,
            review_fingerprint=run.fingerprint,
            group_id=group_id,
            output=manifest["name"],
            sha256=manifest["record"]["sha256"],
        ),
    )
    lock_project_publication(session, project)
    session.expire_all()
    try:
        existing = {}
        for entry in session.scalars(
            select(StructureEntry).where(StructureEntry.project_id == project)
        ):
            origin = entry.user_metadata.get("import")
            if (
                not isinstance(origin, dict)
                or origin.get("entry_id") != entry.id
                or origin.get("run_id") != run.id
                or origin.get("output") != manifest["name"]
            ):
                continue
            identity = (
                origin.get("pose_id")
                if origin.get("role") == "pose"
                else origin.get("receptor_sha256")
            )
            pair = (origin.get("role"), identity)
            if pair in existing:
                raise HostError("ambiguous_existing_pose")
            existing[pair] = (entry, origin)
        missing = []
        origins = []
        present = []
        for item, meta in records:
            key = (meta["role"], meta.get("pose_id", meta["receptor_sha256"]))
            if key not in existing:
                missing.append(item)
                origins.append(meta)
                continue
            entry, origin = existing[key]
            if any(
                origin.get(k) != v
                for k, v in {**group.provenance, **meta}.items()
                if k != "group_id"
            ):
                raise HostError("conflicting_pose_identity")
            if (
                entry.current_artifact_id is None
                or service.artifacts.load_normalized(entry.current_artifact_id).to_bytes()
                != item.structures[0].to_bytes()
            ):
                raise HostError("previously_imported_structure_changed")
            present.append(entry.id)
        if missing:
            return service.commit_import(
                project, revision, missing, group=group, file_origins=origins
            )
        current = ProjectService(session).get_project(project)
        if revision > current.revision:
            raise RevisionConflictError(current.revision)
        return _response(current, present)
    finally:
        session.rollback()
