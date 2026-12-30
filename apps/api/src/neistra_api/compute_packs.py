"""Immutable, privately published packs on an operator-approved shared filesystem."""

from __future__ import annotations

import hashlib
import os
import re
import shutil
import tempfile
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter

from .environment_builder import _run
from .environment_policy import Digest, _read, _source, _trusted_directory
from .managed_environments import EnvironmentVersion
from .trajectory_files import _lock, _write_json

_ARCHIVE = "environment.tar.gz"
_DIGEST = TypeAdapter(Digest)
_PINS = TypeAdapter(dict[str, Digest])

# The API interpreter never imports anything from the selected environment.
_PRODUCER = """
import json, os, sys
from pathlib import Path
from caddforge.core.pack_info import inspect_env_pack
from caddforge.core.env_pack import create_env_pack

prefix = Path(sys.argv[1])
if Path(sys.prefix).resolve() != prefix:
    raise RuntimeError("Incorrect prefix")
os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
archive = Path("content/environment.tar.gz").resolve()
if sys.argv[2] == "managed":
    create_env_pack(archive, env_prefix=prefix,
                    conda_pack_executable=str(prefix / "bin/conda-pack"))
Path("inspecting").touch()
info = inspect_env_pack(archive, json.loads(Path("packages.json").read_bytes()))
Path("inspection.json").write_text(json.dumps(info))
"""


class Pack(BaseModel):
    model_config = ConfigDict(strict=True, frozen=True, extra="forbid")
    digest: Digest
    environment_digest: Digest
    size_bytes: int = Field(gt=0)
    source: Literal["managed", "administrator"]
    pins: int = 0
    issue: str | None = None


class _Stored(BaseModel):
    pack: Pack
    stamp: tuple[int, int, int, int, int]


def _stamp(path: Path) -> tuple[int, int, int, int, int]:
    with _source(path) as stream:
        info = os.fstat(stream.fileno())
        return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


class _Inspection(BaseModel):
    model_config = ConfigDict(strict=True)
    schema_version: Literal[1] = Field(alias="schema")
    sha256: Digest
    sidecar_verified: bool
    platform: str | None
    architecture: str | None
    packages: dict[str, str | None]


def _checksum(path: Path) -> str:
    parts = _read(Path(f"{path}.sha256"), 4096).decode("ascii").strip().split(maxsplit=1)
    if not parts or (len(parts) > 1 and parts[1].lstrip("*") != path.name):
        raise ValueError("Invalid pack checksum file.")
    return _DIGEST.validate_python(parts[0].lower())


def _verify(path: Path, digest: str, size: int) -> None:
    if _checksum(path) != digest:
        raise ValueError("Pack checksum changed.")
    with _source(path) as stream:
        hasher = hashlib.sha256()
        before = _stamp(path)
        while chunk := stream.read(1024**2):
            hasher.update(chunk)
        if before != _stamp(path) or before[2] != size or hasher.hexdigest() != digest:
            raise ValueError("Pack content changed.")


def _prepare(prefix: Path, version: EnvironmentVersion, work: Path, administrator: bool) -> Pack:
    _trusted_directory(prefix)
    python = prefix / "bin/python"
    if not python.resolve(strict=True).is_relative_to(prefix):
        raise ValueError("Expected Python inside the approved environment.")
    if not administrator and (
        version.external
        or not (prefix / "conda-meta/history").is_file()
        or not (prefix / "bin/conda-pack").resolve(strict=True).is_relative_to(prefix)
    ):
        raise ValueError("Pack creation requires a managed Conda environment with conda-pack.")
    packages = {p.package_id: p.version for p in version.packages if p.kind != "dependency"}
    _write_json(work / "packages.json", dict(packages))
    source: Literal["managed", "administrator"] = "administrator" if administrator else "managed"
    _run(
        [str(python), "-I", "-B", "-c", _PRODUCER, str(prefix), source],
        work,
        time.monotonic() + 3600,
        "Pack creation or inspection",
    )
    evidence = _Inspection.model_validate_json(_read(work / "inspection.json", 1024**2))
    system, _, arch = version.platform.partition("-")
    if (
        not evidence.sidecar_verified
        or evidence.platform != system
        or evidence.architecture != {"64": "x86_64", "32": "x86"}.get(arch, arch)
        or ".".join((evidence.packages.get("python") or "").split(".")[:2]) != version.python
        or not evidence.packages.get("caddforge-core")
        or any(evidence.packages.get(k) != v for k, v in packages.items())
    ):
        raise ValueError("Unverified checksum, incompatible platform, Python or package versions.")
    archive = work / "content" / _ARCHIVE
    pack = Pack(
        digest=evidence.sha256,
        environment_digest=version.digest,
        size_bytes=archive.stat().st_size,
        source=source,
    )
    _verify(archive, pack.digest, pack.size_bytes)
    return pack


@dataclass(frozen=True)
class PackRegistry:
    """One private shared directory. Callers authorize operations and pin the source prefix."""

    root: Path

    def __post_init__(self) -> None:
        if not self.root.is_absolute() or self.root.resolve() != self.root:
            raise ValueError("Expected absolute shared pack storage.")
        self.root.mkdir(mode=0o700, exist_ok=True)
        _trusted_directory(self.root)
        if os.name != "posix" or self.root.stat().st_mode & 0o077:
            raise PermissionError("Expected private POSIX pack storage.")

    @contextmanager
    def _exclusive(self, name: str) -> Iterator[None]:
        lock = self.root / name
        if lock.is_symlink():
            raise ValueError("Unexpected pack lock link.")
        with lock.open("a+b") as handle:
            # Keep the build lock nonblocking. A short registry update can race a status poll.
            deadline = time.monotonic() + 5
            while True:
                try:
                    _lock(handle)
                    break
                except BlockingIOError:
                    if name == "build.lock" or time.monotonic() >= deadline:
                        raise
                    time.sleep(0.02)
            yield

    def _pins(self) -> dict[str, str]:
        path = self.root / "pins.json"
        if not path.exists() and not path.is_symlink():
            return {}
        return _PINS.validate_json(_read(path, 16 * 1024**2))

    def progress(self) -> str | None:
        try:
            with self._exclusive("build.lock"):
                return None
        except BlockingIOError:
            if any((self.root / "building").glob("*/inspecting")):
                return "Checking checksum and installed packages"
            return "Preparing environment archive"

    def create(self, prefix: Path, version: EnvironmentVersion) -> Pack:
        return self._publish(prefix, version, None, None)

    def register(
        self, prefix: Path, version: EnvironmentVersion, archive: Path, sha256: str
    ) -> Pack:
        return self._publish(prefix, version, archive, _DIGEST.validate_python(sha256))

    def _publish(
        self, prefix: Path, version: EnvironmentVersion, archive: Path | None, sha256: str | None
    ) -> Pack:
        with self._exclusive("build.lock"):
            staging = self.root / "building"
            if staging.exists():
                shutil.rmtree(staging)
            staging.mkdir(mode=0o700)
            # An orphaned producer must never write into a later build.
            work = Path(tempfile.mkdtemp(dir=staging))
            content = work / "content"
            try:
                content.mkdir(mode=0o700)
                if archive is not None:
                    if sha256 is None or _checksum(archive) != sha256:
                        raise ValueError("Administrator checksum differs from approved digest.")
                    target = content / _ARCHIVE
                    with _source(archive) as src, target.open("xb") as dst:
                        shutil.copyfileobj(src, dst, 1024**2)
                    Path(f"{target}.sha256").write_text(f"{sha256}  {_ARCHIVE}\n")
                    target.chmod(0o600)
                    Path(f"{target}.sha256").chmod(0o600)
                    _verify(target, sha256, archive.stat().st_size)
                pack = _prepare(prefix, version, work, archive is not None)
                if archive is not None and pack.digest != sha256:
                    raise ValueError("Archive differs from approved digest.")
                stored = _Stored(pack=pack, stamp=_stamp(content / _ARCHIVE))
                _write_json(content / "pack.json", stored.model_dump())
                with self._exclusive("registry.lock"):
                    destination = self.root / pack.digest
                    if destination.exists() or destination.is_symlink():
                        raise ValueError("Pack already registered.")
                    content.rename(destination)
                return pack
            finally:
                shutil.rmtree(staging)

    def _record(
        self, digest: str, version: EnvironmentVersion | None, pins: dict[str, str]
    ) -> Pack:
        folder = self.root / _DIGEST.validate_python(digest)
        stored = _Stored.model_validate_json(_read(folder / "pack.json", 4096))
        pack = stored.pack
        if pack.digest != digest:
            raise ValueError("Unexpected pack identity.")
        issue = None
        if version is None or pack.environment_digest != version.digest:
            issue = "Requires another environment version."
        else:
            try:
                if (
                    _stamp(folder / _ARCHIVE) != stored.stamp
                    or _checksum(folder / _ARCHIVE) != digest
                ):
                    issue = "Archive or checksum changed."
            except (ValueError, OSError):
                issue = "Missing or changed archive or checksum."
        return pack.model_copy(update={"pins": list(pins.values()).count(digest), "issue": issue})

    def list(self, version: EnvironmentVersion | None) -> tuple[Pack, ...]:
        with self._exclusive("registry.lock"):
            pins = self._pins()
            return tuple(
                self._record(p.name, version, pins)
                for p in sorted(self.root.iterdir())
                if re.fullmatch("[0-9a-f]{64}", p.name)
            )

    def verify(self, digest: str, version: EnvironmentVersion) -> Path:
        """Review may race retirement. Admission always verifies again and pins."""
        candidate = self._record(digest, version, {})
        if candidate.issue:
            raise ValueError(candidate.issue)
        # Stream large archives outside the lock, then recheck identity under it.
        archive = self.root / digest / _ARCHIVE
        _verify(archive, digest, candidate.size_bytes)
        return archive

    def pin(self, digest: str, job_id: str, version: EnvironmentVersion) -> Path:
        self.verify(digest, version)
        with self._exclusive("registry.lock"):
            pins = self._pins()
            pack = self._record(digest, version, pins)
            if pack.issue:
                raise ValueError(pack.issue)
            if (
                not job_id
                or len(job_id.encode()) > 256
                or pins.setdefault(job_id, digest) != digest
                or len(pins) > 10000
            ):
                raise ValueError("Invalid or conflicting job pin.")
            _write_json(self.root / "pins.json", dict(pins))
            return self.root / digest / _ARCHIVE

    def unpin(self, job_id: str) -> None:
        with self._exclusive("registry.lock"):
            pins = self._pins()
            if pins.pop(job_id, None) is not None:
                _write_json(self.root / "pins.json", dict(pins))

    def retire(self, digest: str) -> None:
        with self._exclusive("registry.lock"):
            folder = self.root / _DIGEST.validate_python(digest)
            _trusted_directory(folder)
            if digest in self._pins().values():
                raise ValueError("Pack is pinned by a job.")
            trash = self.root / "retired"
            if trash.exists():
                shutil.rmtree(trash)
            folder.rename(trash)
            shutil.rmtree(trash)
