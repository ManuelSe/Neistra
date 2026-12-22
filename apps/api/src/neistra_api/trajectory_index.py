"""Rebuildable, content-bound frame tables. Never write beside a recording."""

import hashlib
import os
import tempfile
import time
from contextlib import suppress
from pathlib import Path
from typing import Literal

import numpy as np
from neistra_core.trajectory.framing import MAX_FRAMES, FrameIndex, Progress, scan
from pydantic import BaseModel, ConfigDict, Field

from neistra_api.trajectory_types import TrajectorySource

_MAX_BYTES = 512 * 1024**2
_MAX_FILES = 1024


class _Header(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    key: str
    count: int = Field(ge=1, le=MAX_FRAMES)
    timing: Literal["recorded", "inferred", "unknown"]
    steps: bool
    warnings: tuple[str, ...]
    periodic: bool
    openmm: bool


def _load(target: Path, key: str, size: int) -> FrameIndex:
    with target.open("rb") as stream:
        line = stream.readline(4096)
        header = _Header.model_validate_json(line)
        timed = header.timing != "unknown"
        length = len(line) + header.count * 8 * (1 + timed + header.steps) + 32
        if header.key != key or length != os.fstat(stream.fileno()).st_size:
            raise ValueError("Unexpected index identity or size")
        digest = hashlib.sha256(line)
        offsets = np.empty(header.count, dtype="<i8")
        times = np.empty(header.count, dtype="<f8") if timed else None
        steps = np.empty(header.count, dtype="<i8") if header.steps else None
        for column in (offsets, times, steps):
            if column is not None:
                if stream.readinto(column) != column.nbytes:
                    raise ValueError("Incomplete index")
                digest.update(column)
        if digest.digest() != stream.read(32):
            raise ValueError("Damaged index")
        if offsets[0] < 0 or offsets[-1] >= size or np.any(offsets[1:] <= offsets[:-1]):
            raise ValueError("Invalid frame offsets")
        if times is not None and not np.isfinite(times).all():
            raise ValueError("Invalid time column")
        return FrameIndex(
            offsets, times, steps, header.warnings, header.timing, header.periodic, header.openmm
        )


def _trim(cache: Path) -> None:
    # Concurrent readers may retain open descriptors. Atomic replacement and
    # eviction leave them usable. Ignore files removed by another writer.
    entries: list[tuple[int, Path, int]] = []
    for path in cache.glob("frames-*"):
        with suppress(OSError):
            info = path.lstat()
            if path.suffix == ".idx":
                entries.append((info.st_mtime_ns, path, info.st_size))
            elif path.suffix == ".partial" and info.st_mtime < time.time() - 86400:
                path.unlink()
    used = 0
    for i, (_, path, size) in enumerate(sorted(entries, reverse=True)):
        used += size
        if used > _MAX_BYTES or i >= _MAX_FILES:
            with suppress(OSError):
                path.unlink()


def _save(target: Path, key: str, index: FrameIndex) -> None:
    header = _Header(
        key=key,
        count=len(index.offsets),
        timing=index.timing,
        steps=index.steps is not None,
        warnings=index.warnings,
        periodic=index.dcd_periodic,
        openmm=index.dcd_openmm,
    )
    line = header.model_dump_json().encode() + b"\n"
    target.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
    with tempfile.NamedTemporaryFile(
        dir=target.parent, prefix="frames-", suffix=".partial", delete_on_close=False
    ) as out:
        digest = hashlib.sha256(line)
        out.write(line)
        for column in (index.offsets, index.times_ps, index.steps):
            if column is not None:
                data = column.astype(column.dtype.newbyteorder("<"), copy=False)
                out.write(data)
                digest.update(data)
        out.write(digest.digest())
        out.close()
        os.replace(out.name, target)
    _trim(target.parent)


def _stamp(path: Path) -> tuple[int, int, int, int]:
    info = path.stat()
    return info.st_dev, info.st_ino, info.st_mtime_ns, info.st_ctime_ns


def indexed(
    cache: Path,
    path: Path,
    source: TrajectorySource,
    atoms: int,
    progress: Progress | None = None,
) -> tuple[FrameIndex, bool]:
    """Caller verifies the source grant before and after use. Return table and hit flag."""
    stamp = _stamp(path)
    if path.stat().st_size != source.size or path.suffix.lower() != source.suffix:
        raise ValueError("Trajectory changed. Validate the source again.")
    # Bump the version whenever framing, warnings or timing interpretation changes.
    identity = f"v1:{source.sha256}:{source.size}:{source.suffix}:{atoms}:{stamp}"
    key = hashlib.sha256(identity.encode()).hexdigest()
    target = cache / f"frames-{key}.idx"
    try:
        table = _load(target, key, source.size)
    except (OSError, ValueError):
        table = scan(path, atoms, progress)
        # A replacement during scanning must not poison a future warm open.
        if _stamp(path) != stamp:
            raise ValueError(
                "Trajectory changed while indexing. Validate the source again."
            ) from None
        # The cache is optional, e.g. a read-only filesystem or a full scratch volume.
        with suppress(OSError):
            _save(target, key, table)
        return table, False
    if progress:
        progress(source.size, source.size)
    with suppress(OSError):
        os.utime(target, follow_symlinks=False)
    return table, True
