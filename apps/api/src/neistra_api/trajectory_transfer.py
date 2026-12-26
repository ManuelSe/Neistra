"""Bounded archive transport for projects with managed trajectory sources."""

import hashlib
import os
import re
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import BinaryIO, Literal

from neistra_core.artifacts import LocalArtifactStore
from sqlalchemy import select
from sqlalchemy.orm import Session
from uuid6 import uuid7

from neistra_api.archive_service import ARCHIVE_MEDIA_TYPE, ProjectArchiveService
from neistra_api.import_export import safe_filename_stem
from neistra_api.models import Artifact
from neistra_api.schemas import ArchiveExportRead
from neistra_api.trajectory_archive import check_cancelled
from neistra_api.trajectory_store import _lock


def _target(store: LocalArtifactStore, digest: str) -> Path:
    relative = f"artifacts/sha256/{digest[:2]}/{digest}"
    target = store._resolve(relative)
    if target != store.root / relative:
        raise OSError("Archive destination is redirected.")
    return target


def _finish(store: LocalArtifactStore, session: Session, marker: Path, digest: str | None) -> None:
    staging = marker.with_suffix(".zip")
    if staging.is_symlink():
        raise OSError("Unexpected archive staging link.")
    if staging.exists() and digest:
        target = _target(store, digest)
        # Only remove a publication that is still our staging inode. Never infer
        # ownership from the hash alone. Serialize with another SQLite adopter.
        if target.exists() and staging.samefile(target):
            with session.get_bind().engine.connect() as conn:
                if conn.dialect.name == "sqlite":
                    conn.exec_driver_sql("BEGIN IMMEDIATE")
                retained = conn.scalar(select(Artifact.id).where(Artifact.sha256 == digest))
                if retained is None and target.exists() and staging.samefile(target):
                    target.unlink()
    staging.unlink(missing_ok=True)


def recover_exports(service: ProjectArchiveService) -> None:
    store = service.artifacts.store
    work = store._resolve("work")
    for marker in work.glob("trajectory-*.pending"):
        if (
            not re.fullmatch(r"trajectory-[0-9a-f]{32}\.pending", marker.name)
            or marker.is_symlink()
        ):
            continue
        try:
            with marker.open("r+b") as lease:
                _lock(lease)
                data = lease.read(65)
                digest = data.decode("ascii") if re.fullmatch(b"[0-9a-f]{64}", data) else None
                _finish(store, service.session, marker, digest)
            marker.unlink(missing_ok=True)
        except (FileNotFoundError, PermissionError, BlockingIOError):
            # A live export or another recovery owns this marker.
            continue


@contextmanager
def _staging(service: ProjectArchiveService) -> Iterator[tuple[Path, BinaryIO]]:
    store = service.artifacts.store
    marker = store._resolve(f"work/trajectory-{uuid7().hex}.pending")
    with marker.open("xb+") as lease:
        _lock(lease)
        if not marker.exists():
            raise OSError("Archive lease was reclaimed before acquisition.")
        try:
            yield marker.with_suffix(".zip"), lease
        except BaseException:
            service.session.rollback()
            lease.seek(0)
            data = lease.read(65)
            digest = data.decode("ascii") if re.fullmatch(b"[0-9a-f]{64}", data) else None
            _finish(store, service.session, marker, digest)
            lease.close()
            marker.unlink(missing_ok=True)
            raise
        else:
            marker.with_suffix(".zip").unlink()
    marker.unlink(missing_ok=True)


def _checksum(path: Path, cancelled: Callable[[], bool]) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while part := stream.read(4 * 1024**2):
            check_cancelled(cancelled)
            digest.update(part)
    return digest.hexdigest()


def export_zip(
    service: ProjectArchiveService,
    project_id: str,
    style: Literal["legacy", "neistra"],
    cancelled: Callable[[], bool],
) -> ArchiveExportRead:
    store = service.artifacts.store
    with _staging(service) as (path, lease):
        build = service.export_trajectory_archive(project_id, path, cancelled)
        suffix = "neistra" if style == "neistra" else "molweave"
        name = f"{safe_filename_stem(build.manifest.name)}.{suffix}.zip"
        checksum = _checksum(path, cancelled)
        target = _target(store, checksum)
        target.parent.mkdir(parents=True, exist_ok=True)
        check_cancelled(cancelled)
        artifact = service.session.scalar(select(Artifact).where(Artifact.sha256 == checksum))
        if artifact is None:
            artifact = Artifact(
                id=str(uuid7()),
                filename=name,
                sha256=checksum,
                size=path.stat().st_size,
                relative_path=target.relative_to(store.root).as_posix(),
                media_type=ARCHIVE_MEDIA_TYPE,
            )
            service.session.add(artifact)
            service.session.flush()
        # Keep staging until the commit is durable. A second hard link costs
        # no additional archive bytes and never overwrites an existing file.
        lease.write(checksum.encode("ascii"))
        lease.flush()
        os.fsync(lease.fileno())
        try:
            os.link(path, target)
        except FileExistsError:
            if _checksum(target, cancelled) != checksum:
                raise OSError("Existing archive failed verification.") from None
        check_cancelled(cancelled)
        service.session.commit()
        return ArchiveExportRead(
            artifact=service.artifacts.response(artifact, filename=name),
            manifest_schema_version=build.envelope_version,
            source_revision=build.manifest.source_revision,
        )
