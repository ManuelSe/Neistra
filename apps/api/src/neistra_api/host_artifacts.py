"""Bounded retention of server-authorized external results in the native artifact store."""

from __future__ import annotations

import base64
import hashlib
import os
import re
import stat
from collections.abc import Iterator
from contextlib import contextmanager, suppress
from pathlib import Path
from typing import BinaryIO
from urllib.parse import quote

from fastapi.responses import StreamingResponse
from neistra_core.artifacts import ArtifactRecord, LocalArtifactStore
from pydantic import BaseModel, ConfigDict, Field
from starlette.types import Receive, Scope, Send

from .environment_policy import Digest
from .host_adapter import HostSession, Payload
from .import_export import safe_display_filename

CHUNK = 1024 * 1024


class TransferError(Exception):
    """Portable diagnostic for adoption. Do not change the producer job outcome."""

    def __init__(self, code: str) -> None:
        self.code = code
        super().__init__(code)


class ResultProducer(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)
    tool: str = Field(min_length=1, max_length=512)
    job: str = Field(min_length=1, max_length=512)
    attempt: str | None = Field(max_length=512)
    result_path_key: str = Field(min_length=1, max_length=256)
    member: Payload | None = Field(default=None, exclude_if=lambda v: v is None)
    sha256: Digest


class HostAsset(BaseModel):
    """Manifest from an authorized result row, never a client-selected handle."""

    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)
    producer: ResultProducer | None = Field(default=None, exclude_if=lambda v: v is None)
    handle: str = Field(pattern=r"^[0-9a-f]{32}$")
    suffix: str = Field(pattern=r"^(?:\.[a-zA-Z0-9_-]{1,16}){0,2}$")
    sha256: Digest
    size: int = Field(ge=0, lt=2**63)


def _record(size: int, digest: str, remaining: int) -> ArtifactRecord:
    if type(size) is not int or not 0 <= size < 2**63 or not re.fullmatch("[0-9a-f]{64}", digest):
        raise TransferError("invalid_manifest")
    if type(remaining) is not int or size > remaining:
        raise TransferError("retention_quota_exceeded")
    return ArtifactRecord(digest, size, f"artifacts/sha256/{digest[:2]}/{digest}")


@contextmanager
def _directory(root: Path, parts: list[str], *, create: bool = False) -> Iterator[int]:
    """Walk directory descriptors without following redirects in any component."""
    if os.name != "posix" or not root.is_absolute() or root.resolve() != root:
        raise TransferError("invalid_root")
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    fd = os.open(root, flags)
    try:
        for part in parts:
            if create:
                with suppress(FileExistsError):
                    os.mkdir(part, mode=0o700, dir_fd=fd)
            child = os.open(part, flags, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd
    finally:
        os.close(fd)


def _open(directory: int, name: str, size: int) -> BinaryIO:
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise TransferError("unsafe_file")
        if info.st_size != size:
            raise TransferError("size_mismatch")
        return os.fdopen(fd, "rb")
    except BaseException:
        os.close(fd)
        raise


def _read(stream: BinaryIO, size: int) -> Iterator[bytes]:
    while size:
        chunk = stream.read(min(size, CHUNK))
        if not chunk:
            raise TransferError("size_mismatch")
        size -= len(chunk)
        yield chunk
    if stream.read(1):
        raise TransferError("size_mismatch")


def _verified(directory: int, record: ArtifactRecord) -> BinaryIO:
    stream = _open(directory, record.sha256, record.size)
    try:
        digest = hashlib.sha256()
        for chunk in _read(stream, record.size):
            digest.update(chunk)
        if digest.hexdigest() != record.sha256:
            raise TransferError("checksum_mismatch")
        stream.seek(0)
        return stream
    except BaseException:
        stream.close()
        raise


def verify_record(root: Path, record: ArtifactRecord) -> None:
    """Rehash the private retained copy in chunks before reusing an issued handle."""
    if root.resolve() != root or record != _record(record.size, record.sha256, record.size):
        raise TransferError("invalid_manifest")
    with _directory(root, record.relative_path.split("/")[:-1]) as directory:
        _verified(directory, record).close()


def _download(session: HostSession, asset: HostAsset) -> Iterator[bytes]:
    offset = 0
    expected = asset.model_dump()
    while offset < asset.size:
        limit = min(CHUNK, asset.size - offset)
        reply = session.request(
            "download", {"handle": asset.handle, "offset": offset, "limit": limit}
        )
        data = reply.pop("data", None)
        if (
            type(reply.get("offset")) is not int
            or type(reply.get("size")) is not int
            or reply != {**expected, "offset": offset}
            or not isinstance(data, str)
            or len(data) > 4 * ((limit + 2) // 3)
        ):
            raise TransferError("invalid_download")
        try:
            chunk = base64.b64decode(data, validate=True)
        except ValueError:
            raise TransferError("invalid_download") from None
        if len(chunk) != limit:
            raise TransferError("size_mismatch")
        yield chunk
        offset += len(chunk)


def _adopt(
    store: LocalArtifactStore, record: ArtifactRecord, chunks: Iterator[bytes]
) -> ArtifactRecord:
    # The caller reserves the aggregate quota. Serialize each digest bucket so a
    # retry can safely discard its own orphaned staging file after a worker crash.
    with _directory(store.root, record.relative_path.split("/")[:-1], create=True) as directory:
        import fcntl

        try:
            fcntl.flock(directory, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise TransferError("transfer_in_progress") from None
        name = record.sha256
        partial = f".{name}.part"
        with suppress(FileNotFoundError):
            os.unlink(partial, dir_fd=directory)
        try:
            existing = _verified(directory, record)
        except FileNotFoundError:
            pass
        else:
            existing.close()
            return record

        fd = os.open(partial, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=directory)
        try:
            with os.fdopen(fd, "wb") as stream:
                digest = hashlib.sha256()
                size = 0
                for chunk in chunks:
                    size += len(chunk)
                    if size > record.size:
                        raise TransferError("size_mismatch")
                    digest.update(chunk)
                    stream.write(chunk)
                if size != record.size:
                    raise TransferError("size_mismatch")
                if digest.hexdigest() != name:
                    raise TransferError("checksum_mismatch")
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(partial, name, src_dir_fd=directory, dst_dir_fd=directory)
            os.fsync(directory)
        finally:
            with suppress(FileNotFoundError):
                os.unlink(partial, dir_fd=directory)
    return record


def adopt_host_asset(
    store: LocalArtifactStore, session: HostSession, asset: HostAsset, *, remaining_bytes: int
) -> ArtifactRecord:
    """Retry by manifest. No durable reference is created until the caller commits it."""
    record = _record(asset.size, asset.sha256, remaining_bytes)
    try:
        return _adopt(store, record, _download(session, asset))
    except OSError:
        raise TransferError("retention_storage_error") from None


def adopt_run_file(
    store: LocalArtifactStore,
    run_root: Path,
    relative_path: str,
    *,
    size: int,
    sha256: str,
    remaining_bytes: int,
) -> ArtifactRecord:
    """For owned run outputs only. The run root is resolved by the server."""
    record = _record(size, sha256, remaining_bytes)
    parts = relative_path.split("/")
    if any(part in {"", ".", ".."} or re.search(r"[\\:\x00]", part) for part in parts):
        raise TransferError("unsafe_path")
    try:
        with (
            _directory(run_root, parts[:-1]) as directory,
            _open(directory, parts[-1], size) as source,
        ):
            return _adopt(store, record, _read(source, size))
    except OSError:
        raise TransferError("retention_io_error") from None


class _ArtifactResponse(StreamingResponse):
    """Keep the verified descriptor open through streaming, including disconnects."""

    def __init__(self, stream: BinaryIO, size: int, filename: str) -> None:
        self.stream = stream
        super().__init__(
            _read(stream, size),
            media_type="application/octet-stream",
            headers={
                "Content-Disposition": f"attachment; filename*=UTF-8''{filename}",
                "Content-Length": str(size),
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        with self.stream:
            await super().__call__(scope, receive, send)


def artifact_response(
    store: LocalArtifactStore, record: ArtifactRecord, filename: str
) -> StreamingResponse:
    """Call off the event loop after checking ownership of the durable reference."""
    if record != _record(record.size, record.sha256, record.size):
        raise TransferError("invalid_manifest")
    encoded = quote(safe_display_filename(filename), safe="")
    try:
        with _directory(store.root, record.relative_path.split("/")[:-1]) as directory:
            return _ArtifactResponse(_verified(directory, record), record.size, encoded)
    except OSError:
        raise TransferError("retention_storage_error") from None
