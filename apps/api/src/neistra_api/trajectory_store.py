"""Local, nonportable trajectory file authority, separate from project descriptors."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import stat
import sys
import tempfile
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import BinaryIO
from uuid import UUID, uuid4

from neistra_core.trajectory.framing import MAX_FRAMES, FrameIndex
from neistra_core.trajectory.reader import TrajectoryReader
from neistra_core.trajectory.timeline import TimelineReader
from neistra_core.trajectory.topology import read_topology

from .settings import Settings
from .trajectory_index import indexed
from .trajectory_types import TrajectorySource, managed_path

Progress = Callable[[int, int], None]
_CHUNK = 4 * 1024**2
_FORMATS = {".xtc", ".dcd", ".pdb", ".prmtop"}
_CHANGED = "Source changed. Locate the original file or import a new trajectory."
_MISSING = "Source unavailable. Check permissions or locate the original file."


@contextmanager
def _private(message: str) -> Iterator[None]:
    """Do not include local paths in public diagnostics."""
    try:
        yield
    except InterruptedError:
        raise
    except OSError as error:
        raise ValueError(message) from error


def _stamp(info: os.stat_result) -> list[int]:
    if not stat.S_ISREG(info.st_mode):
        raise ValueError("Select a regular trajectory or topology file.")
    return [info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns]


def _check_path(path: Path) -> os.stat_result:
    info = path.lstat()
    if (
        stat.S_ISLNK(info.st_mode)
        or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    ):
        raise ValueError("File links and directory redirects are unsupported.")
    return info


def _digest(
    stream: BinaryIO, size: int, progress: Progress | None, output: BinaryIO | None = None
) -> str:
    digest = hashlib.sha256()
    done = 0
    if progress:
        progress(done, size)
    while done < size:
        chunk = stream.read(min(_CHUNK, size - done))
        if not chunk:
            raise ValueError("File ended before the declared size.")
        if output is not None:
            output.write(chunk)
        digest.update(chunk)
        done += len(chunk)
        if progress:
            progress(done, size)
    if stream.read(1):
        raise ValueError("File exceeds the declared size.")
    return digest.hexdigest()


def _lock(stream: BinaryIO) -> None:
    if sys.platform == "win32":
        import msvcrt

        msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
    else:
        import fcntl

        fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)


def _check_name(name: str, size: int) -> None:
    if (
        not name.isprintable()
        or len(name) > 255
        or any(c in name for c in "/\\:")
        or Path(name).suffix.lower() not in _FORMATS
    ):
        raise ValueError("Choose a PDB, PRMTOP, XTC or DCD filename without a path.")
    if not 0 < size <= 256 * 1024**3:
        raise ValueError("Choose a nonempty file of at most 256 GiB.")


def _write_json(path: Path, data: dict[str, object]) -> None:
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False, delete_on_close=False) as out:
        tmp = Path(out.name)
        try:
            out.write(json.dumps(data).encode())
            out.flush()
            os.fsync(out.fileno())
            out.close()
            os.replace(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)


class TrajectoryStore:
    """Keep one writer per pending import. Resolvers can be recreated on demand."""

    def __init__(self, settings: Settings):
        self._settings = settings
        self._base = settings.data_dir / "trajectories"
        self._pending: dict[str, BinaryIO] = {}

    def _directory(self, name: str) -> Path:
        folder = self._base / name
        self._base.mkdir(parents=True, exist_ok=True, mode=0o700)
        _check_path(self._base)
        folder.mkdir(exist_ok=True, mode=0o700)
        _check_path(folder)
        return folder

    def _linked(self, relative: str) -> tuple[Path, str]:
        root = self._settings.trajectory_root
        if root is None:
            raise ValueError("Host linking is disabled. Use a managed copy.")
        parts = relative.split("/")
        if (
            not relative.isprintable()
            or len(relative) > 4096
            or ":" in relative
            or "\\" in relative
            or any(not p or p in {".", ".."} or p.endswith((" ", ".")) for p in parts)
        ):
            raise ValueError("Select a relative path inside the authorized folder.")
        root = root.absolute()
        info = _check_path(root)
        identity = hashlib.sha256(os.fsencode(root) + f":{info.st_dev}:{info.st_ino}".encode())
        path = root
        for part in parts:
            path /= part
            _check_path(path)
        if not path.resolve(strict=True).is_relative_to(root.resolve(strict=True)):
            raise ValueError("Source outside the authorized folder.")
        return path, identity.hexdigest()

    def _begin(self, identity: str) -> None:
        marker = self._directory("pending") / identity
        stream = marker.open("xb")
        try:
            _lock(stream)
        except BaseException:
            stream.close()
            raise
        self._pending[identity] = stream

    def _release(self, identity: str) -> None:
        marker = self._pending.pop(identity)
        marker.close()
        (self._directory("pending") / identity).unlink(missing_ok=True)

    def publish(self, source: TrajectorySource) -> None:
        """Forget ownership only after project publication succeeds."""
        if source.id in self._pending:
            self._release(source.id)

    def _remove(self, identity: str) -> None:
        (self._directory("grants") / identity).unlink(missing_ok=True)
        copies = self._directory("copies")
        for suffix in (*_FORMATS, ".partial"):
            (copies / (identity + suffix)).unlink(missing_ok=True)

    def _rollback(self, identity: str) -> None:
        if identity in self._pending:
            self._remove(identity)
            self._release(identity)

    def discard(self, source: TrajectorySource) -> None:
        self._rollback(source.id)

    def recover_interrupted(
        self, retained: set[str] | Callable[[], set[str]] | None = None
    ) -> None:
        """Supply all reachable IDs including undo/checkpoints to reclaim completed drafts."""
        for marker in self._directory("pending").iterdir():
            try:
                identity = str(UUID(marker.name))
            except ValueError:
                continue
            if identity != marker.name:
                continue
            try:
                _check_path(marker)
                with marker.open("r+b") as stream:
                    _lock(stream)
                    if retained is None:
                        (self._directory("copies") / (identity + ".partial")).unlink(
                            missing_ok=True
                        )
                        continue
                    # Read committed identities only after acquiring the writer's lock.
                    live = retained() if callable(retained) else retained
                    if identity not in live:
                        self._remove(identity)
                marker.unlink(missing_ok=True)
            except (FileNotFoundError, PermissionError, BlockingIOError):
                continue

    def link(self, relative: str, progress: Progress | None = None) -> TrajectorySource:
        with _private(_MISSING):
            path, root = self._linked(relative)
            stamp = _stamp(_check_path(path))
            size = stamp[2]
            _check_name(path.name, size)
            with path.open("rb") as stream:
                if _stamp(os.fstat(stream.fileno())) != stamp:
                    raise ValueError(_CHANGED)
                digest = _digest(stream, size, progress)
            if (path, root) != self._linked(relative) or stamp != _stamp(_check_path(path)):
                raise ValueError(_CHANGED)
            source = TrajectorySource(
                id=str(uuid4()), name=path.name, mode="link", size=size, sha256=digest
            )
            self._begin(source.id)
            try:
                _write_json(
                    self._directory("grants") / source.id,
                    {"relative": relative, "root": root, "stamp": stamp, "sha256": digest},
                )
            except BaseException:
                self._rollback(source.id)
                raise
            return source

    def copy(
        self, file: BinaryIO, name: str, size: int, progress: Progress | None = None
    ) -> TrajectorySource:
        _check_name(name, size)
        with _private("Copy failed. Check free space and file permissions."):
            copies = self._directory("copies")
            if shutil.disk_usage(copies).free < size:
                raise ValueError("Insufficient free space for this managed copy.")
            identity = str(uuid4())
            self._begin(identity)
            try:
                staging = copies / (identity + ".partial")
                with staging.open("xb") as output:
                    digest = _digest(file, size, progress, output)
                    output.flush()
                    os.fsync(output.fileno())
                source = TrajectorySource(
                    id=identity, name=name, size=size, mode="copy", sha256=digest
                )
                path = managed_path(self._settings.data_dir, source)
                staging.replace(path)
                self._record_copy(source, _stamp(_check_path(path)))
                return source
            except BaseException:
                self._rollback(identity)
                raise

    def _record_copy(self, source: TrajectorySource, stamp: list[int]) -> None:
        _write_json(
            self._directory("grants") / source.id, {"stamp": stamp, "sha256": source.sha256}
        )

    def resolve(self, source: TrajectorySource) -> Path:
        try:
            return self._resolve(source)
        except ValueError as exc:
            role = "Topology" if source.suffix in {".pdb", ".prmtop"} else "Trajectory"
            raise ValueError(f"{role} file {source.name}. {exc}") from exc

    def _resolve(self, source: TrajectorySource) -> Path:
        with _private(_MISSING):
            grant = self._directory("grants") / source.id
            try:
                _check_path(grant)
                facts = json.loads(grant.read_bytes())
            except FileNotFoundError:
                facts = {}
            if source.mode == "link":
                relative = facts.get("relative")
                if not isinstance(relative, str):
                    raise ValueError(_MISSING)
                path, root = self._linked(relative)
                if root != facts.get("root") or source.name != path.name:
                    raise ValueError(_MISSING)
            else:
                self._directory("copies")
                path = managed_path(self._settings.data_dir, source)
            stamp = _stamp(_check_path(path))
            if stamp[2] != source.size:
                raise ValueError(_CHANGED)
            if facts.get("stamp") == stamp and facts.get("sha256") == source.sha256:
                return path
            if source.mode == "link":
                raise ValueError(_CHANGED)
            # First use after an archive restore, or a changed managed file.
            with path.open("rb") as stream:
                digest = _digest(stream, source.size, None)
            if digest != source.sha256 or stamp != _stamp(_check_path(path)):
                raise ValueError(_CHANGED)
            self._record_copy(source, stamp)
            return path

    def open_timeline(
        self, topology: TrajectorySource, segments: tuple[TrajectorySource, ...], progress: Progress
    ) -> tuple[TimelineReader, bool]:
        model = read_topology(self.resolve(topology))
        parts: list[tuple[Path, FrameIndex]] = []
        frames = 0
        warm = True
        for source in segments:
            progress(0, source.size)
            path = self.resolve(source)
            index, hit = indexed(
                self._directory("indexes"), path, source, model.atom_count, progress
            )
            frames += len(index.offsets)
            if frames > MAX_FRAMES:
                raise ValueError(f"Combined trajectory exceeds {MAX_FRAMES} frames.")
            self.resolve(source)
            parts.append((path, index))
            warm = warm and hit
        self.resolve(topology)
        return TimelineReader(model, parts), warm

    def open_reader(
        self, topology: TrajectorySource, segment: TrajectorySource, progress: Progress
    ) -> tuple[TrajectoryReader, bool]:
        model = read_topology(self.resolve(topology))
        path = self.resolve(segment)
        index, warm = indexed(self._directory("indexes"), path, segment, model.atom_count, progress)
        self.resolve(topology)
        self.resolve(segment)
        return TrajectoryReader(path, model, index), warm
