"""Managed inputs scoped to one project without mutating the structure history."""

from __future__ import annotations

import hashlib
import os
import stat
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import IO
from uuid import uuid4

import anyio
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Project
from .project_service import InvalidProjectOperationError
from .settings import Settings
from .trajectory_files import _check_path
from .trajectory_folders import safe_name


class UploadBinding(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)
    upload_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    name: str
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")

    @field_validator("name")
    @classmethod
    def validate_name(cls, name: str) -> str:
        if "/" in name or not safe_name(name) or len(name.encode()) > 255:
            raise ValueError("Choose a filename without a path.")
        return name


def _limit(settings: Settings) -> int:
    return min(settings.max_structure_file_bytes, settings.max_upload_request_bytes)


def _folder(settings: Settings, project_id: str, *, create: bool = False) -> Path:
    root = settings.data_dir / "host-uploads"
    folder = root / hashlib.sha256(project_id.encode()).hexdigest()
    for directory in (root, folder):
        if create:
            directory.mkdir(mode=0o700, exist_ok=True)
        _check_path(directory)
    return folder


def _path(folder: Path, binding: UploadBinding) -> Path:
    # A renamed or rehashed draft cannot resolve to a previously admitted object.
    key = f"{binding.upload_id}:{binding.sha256}:{binding.name}"
    return folder / hashlib.sha256(key.encode()).hexdigest()


def resolve_upload(settings: Settings, project_id: str, binding: UploadBinding) -> Path:
    """Verify bytes before staging. Callers must retain the digest through dispatch."""
    try:
        path = _path(_folder(settings, project_id), binding)
        info = _check_path(path)
        if (
            not stat.S_ISREG(info.st_mode)
            or info.st_nlink != 1
            or not 0 < info.st_size <= _limit(settings)
        ):
            raise ValueError
        with path.open("rb") as stream:
            if not os.path.samestat(info, os.fstat(stream.fileno())):
                raise ValueError
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if digest != binding.sha256 or not os.path.samestat(info, _check_path(path)):
            raise ValueError
        return path
    except (OSError, ValueError):
        raise InvalidProjectOperationError(
            "The managed input changed or is unavailable. Upload it again."
        ) from None


def _project(session: Session, project_id: str) -> None:
    if session.scalar(select(Project.id).where(Project.id == project_id)) is None:
        raise HTTPException(404, "Project not found.")


def _flush(stream: IO[bytes]) -> None:
    stream.flush()
    os.fsync(stream.fileno())


def upload_router(settings: Settings, session_dependency: Callable[..., object]) -> APIRouter:
    router = APIRouter(prefix="/api/v1/projects/{project_id}/host")

    @router.post("/uploads", status_code=201)
    async def upload(
        project_id: str, name: str, request: Request, session: Session = Depends(session_dependency)
    ) -> UploadBinding:
        _project(session, project_id)
        session.rollback()  # Release the database connection while the request streams.
        if request.headers.get("content-type") != "application/octet-stream":
            raise HTTPException(415, "Send one binary file.")
        try:
            UploadBinding.validate_name(name)
        except ValueError:
            raise HTTPException(422, "Choose a filename without a path.") from None

        limit = _limit(settings)
        too_large = HTTPException(413, f"Choose a file of at most {limit} bytes.")
        length = request.headers.get("content-length")
        if length is not None:
            if not length.isdecimal() or len(length) > 20:
                raise HTTPException(400, "Invalid upload size.")
            if int(length) > limit:
                raise too_large
        try:
            folder = _folder(settings, project_id, create=True)
            digest = hashlib.sha256()
            count = 0
            with tempfile.NamedTemporaryFile(dir=folder, delete_on_close=False) as stream:
                async for chunk in request.stream():
                    count += len(chunk)
                    if count > limit:
                        raise too_large
                    digest.update(chunk)
                    await anyio.to_thread.run_sync(stream.write, chunk)
                if not count or (length is not None and count != int(length)):
                    raise HTTPException(422, "Empty or incomplete upload.")
                await anyio.to_thread.run_sync(_flush, stream.file)
                stream.close()
                _project(session, project_id)
                binding = UploadBinding(upload_id=uuid4().hex, name=name, sha256=digest.hexdigest())
                os.link(stream.name, _path(folder, binding))
                return binding
        except (OSError, ValueError):
            raise HTTPException(503, "Managed input storage is unavailable.") from None

    return router
