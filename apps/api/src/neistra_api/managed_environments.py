"""Private versioned Conda prefixes and atomic activation for authorized callers."""

from __future__ import annotations

import hashlib
import os
import secrets
import shutil
import stat
import tempfile
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import KW_ONLY, dataclass
from pathlib import Path
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .environment_policy import (
    Digest,
    LockedPackage,
    PackageSelection,
    load_catalog,
    load_policy,
    stage_artifact,
)
from .trajectory_files import _check_path, _lock

Builder = Callable[[Path, tuple[tuple[LockedPackage, Path], ...]], None]
Verifier = Callable[[Path, tuple[LockedPackage, ...]], None]
JobId = Annotated[str, Field(min_length=1, max_length=256)]
_MAX_REGISTRY = 64 * 1024**2


class EngineArtifactError(ValueError):
    """Report the approved engine ID without exposing storage paths or raw errors."""


class EnvironmentVersion(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    digest: Digest
    selection: PackageSelection
    packages: tuple[LockedPackage, ...]
    platform: str
    python: str
    host_api: int
    external: bool
    location_sha256: Digest | None = None


class _Registry(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    schema_version: int = Field(ge=1, le=1)
    active: Digest | None
    versions: tuple[EnvironmentVersion, ...]
    pins: dict[JobId, Digest]
    pending: Digest | None

    @model_validator(mode="after")
    def _validate_links(self) -> Self:
        ids = {version.digest for version in self.versions}
        if (
            len(ids) != len(self.versions)
            or self.pending in ids
            or (self.active is not None and self.active not in ids)
            or not ids.issuperset(self.pins.values())
        ):
            raise ValueError("Inconsistent environment registry.")
        return self

    def version(self, digest: str) -> EnvironmentVersion:
        for version in self.versions:
            if version.digest == digest:
                return version
        raise ValueError("Unknown environment version.")


def _directory(path: Path) -> None:
    if not path.is_absolute() or path.resolve(strict=True) != path or not path.is_dir():
        raise ValueError("Expected an absolute directory without redirects.")


@dataclass(frozen=True, slots=True)
class ManagedEnvironments:
    """One managed profile. Keep job results and operator configuration elsewhere."""

    root: Path
    directory: Path
    _: KW_ONLY
    platform: str
    python: str
    host_api: int
    build: Builder
    probe: Callable[[Path], None]
    external_prefix: Path | None = None
    verify_external: Verifier | None = None

    def __post_init__(self) -> None:
        if not self.root.is_absolute() or self.root.resolve() != self.root:
            raise ValueError("Invalid environment root.")
        if self.directory.resolve().is_relative_to(self.root):
            raise ValueError("Keep operator policy outside the managed root.")
        if self.external_prefix is not None:
            external = self.external_prefix.resolve()
            if external.is_relative_to(self.root) or self.root.is_relative_to(external):
                raise ValueError("Keep external and managed prefixes separate.")
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        _directory(self.root)
        info = self.root.stat()
        if os.name == "posix" and (info.st_uid != os.geteuid() or info.st_mode & 0o077):
            raise PermissionError("Environment root must be private.")

    @contextmanager
    def _exclusive(self, name: str) -> Iterator[None]:
        path = self.root / name
        if path.is_symlink():
            raise ValueError("Invalid environment lock.")
        with path.open("a+b") as stream:
            stream.seek(0)
            try:
                _lock(stream)
            except OSError as exc:
                raise BlockingIOError("Environment operation in progress.") from exc
            yield

    def _read(self) -> _Registry:
        path = self.root / "registry.json"
        try:
            info = _check_path(path)
        except FileNotFoundError:
            return _Registry(schema_version=1, active=None, versions=(), pins={}, pending=None)
        if not stat.S_ISREG(info.st_mode) or info.st_size > _MAX_REGISTRY:
            raise ValueError("Invalid environment registry.")
        return _Registry.model_validate_json(path.read_bytes())

    @contextmanager
    def _edit(self) -> Iterator[_Registry]:
        # Short writes including pins serialize independently of long builds and probes.
        with self._exclusive("registry.lock"):
            registry = self._read()
            yield registry
            data = registry.model_dump_json().encode()
            if len(data) > _MAX_REGISTRY:
                raise ValueError("Environment registry capacity exceeded.")
            _Registry.model_validate_json(data)
            with tempfile.NamedTemporaryFile(
                dir=self.root, delete=False, delete_on_close=False
            ) as out:
                tmp = Path(out.name)
                try:
                    out.write(data)
                    out.flush()
                    os.fsync(out.fileno())
                    out.close()
                    os.replace(tmp, self.root / "registry.json")
                    if os.name == "posix":
                        fd = os.open(self.root, os.O_RDONLY)
                        try:
                            os.fsync(fd)
                        finally:
                            os.close(fd)
                finally:
                    tmp.unlink(missing_ok=True)

    def _collect(self) -> None:
        pending = self._read().pending
        if pending is None:
            return
        path = self.root / pending
        if path.exists() or path.is_symlink():
            _directory(path)
            shutil.rmtree(path)
        with self._edit() as registry:
            registry.pending = None

    @contextmanager
    def _transaction(self) -> Iterator[None]:
        with self._exclusive("management.lock"):
            self._collect()
            try:
                yield
            finally:
                self._collect()

    def recover(self) -> None:
        """Collect an interrupted build or removal without touching any published prefix."""
        with self._exclusive("management.lock"):
            self._collect()

    def active(self) -> EnvironmentVersion | None:
        registry = self._read()
        return registry.version(registry.active) if registry.active else None

    def snapshot(self) -> tuple[str | None, tuple[EnvironmentVersion, ...]]:
        registry = self._read()
        return registry.active, registry.versions

    def versions(self) -> tuple[EnvironmentVersion, ...]:
        return self._read().versions

    def _external(self) -> Path:
        path = self.external_prefix
        if path is None or path.is_relative_to(self.root) or self.root.is_relative_to(path):
            raise ValueError("Expected an independently managed Conda prefix.")
        _directory(path)
        return path

    def _path(self, version: EnvironmentVersion) -> Path:
        if version.external:
            path = self._external()
            if hashlib.sha256(os.fsencode(path)).hexdigest() != version.location_sha256:
                raise ValueError("Configured external prefix changed.")
        else:
            path = self.root / version.digest / "prefix"
        _directory(path)
        _directory(path / "conda-meta")
        if not stat.S_ISREG(_check_path(path / "conda-meta" / "history").st_mode):
            raise ValueError("Expected Conda metadata.")
        return path

    def prefix(self, digest: str) -> Path:
        return self._path(self._read().version(digest))

    def _probe(self, version: EnvironmentVersion) -> None:
        if (version.platform, version.python, version.host_api) != (
            self.platform,
            self.python,
            self.host_api,
        ):
            raise ValueError("Incompatible environment target.")
        path = self._path(version)
        if version.external:
            if self.verify_external is None:
                raise ValueError("External package verification required.")
            self.verify_external(path, version.packages)
        self.probe(path)

    def _install(self, selection: PackageSelection, *, external: bool) -> EnvironmentVersion:
        policy = load_policy(self.directory)
        packages = load_catalog(self.directory, policy).select(
            selection, platform=self.platform, python=self.python, host_api=self.host_api
        )
        # Include an installation nonce so repair cannot replace a pinned build.
        identity = hashlib.sha256(secrets.token_bytes(32))
        identity.update(selection.model_dump_json().encode())
        version = EnvironmentVersion(
            digest=identity.hexdigest(),
            selection=selection,
            packages=packages,
            platform=self.platform,
            python=self.python,
            host_api=self.host_api,
            external=external,
            location_sha256=hashlib.sha256(os.fsencode(self._external())).hexdigest()
            if external
            else None,
        )
        if not external:
            work = self.root / version.digest
            if work.exists() or work.is_symlink():
                raise FileExistsError("Installation directory already exists.")
            with self._edit() as registry:
                registry.pending = version.digest
            work.mkdir(mode=0o700)
            staged = work / "staged"
            staged.mkdir(mode=0o700)
            artifacts = []
            for package in packages:
                try:
                    path = stage_artifact(self.directory, package, staged)
                except (OSError, ValueError):
                    if package.kind != "engine":
                        raise
                    raise EngineArtifactError(
                        f"Could not stage {package.package_id}. Ask the operator to check the "
                        "locked engine file and available disk space."
                    ) from None
                artifacts.append((package, path))
            self.build(work / "prefix", tuple(artifacts))
            shutil.rmtree(staged)
        self._probe(version)
        if load_policy(self.directory) != policy:
            raise ValueError("Environment policy changed during installation.")
        with self._edit() as registry:
            registry.versions += (version,)
            registry.active = version.digest
            registry.pending = None
        return version

    def install(self, selection: PackageSelection) -> EnvironmentVersion:
        with self._transaction():
            return self._install(selection, external=False)

    def adopt(self, selection: PackageSelection) -> EnvironmentVersion:
        with self._transaction():
            return self._install(selection, external=True)

    def repair(self, expected: str | None = None) -> EnvironmentVersion:
        with self._transaction():
            version = self.active()
            if version is None or version.external:
                raise ValueError("Repair requires an active managed environment.")
            if expected is not None and version.digest != expected:
                raise ValueError("Active version changed. Review the current installation.")
            return self._install(version.selection, external=False)

    def rollback(self, digest: str) -> EnvironmentVersion:
        with self._transaction():
            version = self._read().version(digest)
            self._probe(version)
            with self._edit() as registry:
                registry.active = version.digest
            return version

    def remove(self, digest: str) -> None:
        with self._transaction(), self._edit() as registry:
            version = registry.version(digest)
            if digest in registry.pins.values():
                raise ValueError("Environment pinned by queued or running jobs.")
            registry.versions = tuple(v for v in registry.versions if v.digest != digest)
            if registry.active == digest:
                registry.active = None
            if not version.external:
                registry.pending = digest

    def pin(self, job_id: str, digest: str) -> EnvironmentVersion:
        with self._edit() as registry:
            version = registry.version(digest)
            previous = registry.pins.get(job_id)
            if previous != digest and (previous is not None or registry.active != digest):
                raise ValueError("Job or environment version changed.")
            self._path(version)
            registry.pins[job_id] = digest
        return version

    def pinned(self, job_id: str) -> EnvironmentVersion | None:
        registry = self._read()
        digest = registry.pins.get(job_id)
        return registry.version(digest) if digest else None

    def unpin(self, job_id: str) -> None:
        with self._edit() as registry:
            registry.pins.pop(job_id, None)
