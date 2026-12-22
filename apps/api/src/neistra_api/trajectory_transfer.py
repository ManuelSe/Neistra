"""Bounded archive transport for projects with managed trajectory sources."""

import hashlib
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Literal

from sqlalchemy import select
from uuid6 import uuid7

from neistra_api.archive_service import (
    ARCHIVE_MEDIA_TYPE,
    ProjectArchiveService,
)
from neistra_api.import_export import safe_filename_stem
from neistra_api.models import Artifact
from neistra_api.schemas import ArchiveExportRead
from neistra_api.trajectory_archive import check_cancelled


def export_zip(
    service: ProjectArchiveService,
    project_id: str,
    style: Literal["legacy", "neistra"],
    cancelled: Callable[[], bool],
) -> ArchiveExportRead:
    store = service.artifacts.store
    with tempfile.TemporaryDirectory(dir=store.work_root) as scratch:
        path = Path(scratch) / "project.zip"
        build = service.export_trajectory_archive(project_id, path, cancelled)
        suffix = "neistra" if style == "neistra" else "molweave"
        name = f"{safe_filename_stem(build.manifest.name)}.{suffix}.zip"
        digest = hashlib.sha256()
        with path.open("rb") as stream:
            while part := stream.read(4 * 1024**2):
                check_cancelled(cancelled)
                digest.update(part)
        checksum = digest.hexdigest()
        relative = Path("artifacts") / "sha256" / checksum[:2] / checksum
        target = store.root / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        check_cancelled(cancelled)
        artifact = service.session.scalar(select(Artifact).where(Artifact.sha256 == checksum))
        if artifact is None:
            artifact = Artifact(
                id=str(uuid7()),
                filename=name,
                sha256=checksum,
                size=path.stat().st_size,
                relative_path=relative.as_posix(),
                media_type=ARCHIVE_MEDIA_TYPE,
            )
            service.session.add(artifact)
            service.session.flush()
        path.replace(target)
        service.session.commit()
        return ArchiveExportRead(
            artifact=service.artifacts.response(artifact, filename=name),
            manifest_schema_version=7,
            source_revision=build.manifest.source_revision,
        )
