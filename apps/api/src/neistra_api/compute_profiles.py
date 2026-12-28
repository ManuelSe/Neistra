"""Personal compute presets. Scheduler authorization and pack checks belong at use time."""

from __future__ import annotations

import os
import stat
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .environment_policy import Digest, _parse
from .environment_policy import _Record as _StoredRecord
from .trajectory_files import _check_path, _lock, _write_json

Identifier = Annotated[str, Field(max_length=64, pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]*$")]
ProfileName = Annotated[
    str, Field(max_length=64, pattern=r"^[A-Za-z0-9](?:[A-Za-z0-9 ._-]*[A-Za-z0-9_-])?$")
]
Positive = Annotated[int, Field(ge=1, le=2**31 - 1)]


class _Record(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        strict=True,
        frozen=True,
        hide_input_in_errors=True,
        revalidate_instances="always",
    )


class LocalProfile(_Record):
    backend: Literal["local"]
    name: ProfileName
    cpus: Positive = 1


class SlurmProfile(_Record):
    backend: Literal["slurm"]
    name: ProfileName
    partition: Identifier
    account: Identifier
    pack_digest: Digest
    nodes: Positive = 1
    tasks: Positive = 1
    cpus: Positive = 1
    gpus: int = Field(default=0, ge=0, le=2**31 - 1)
    memory_mb: Positive = 1024
    time_minutes: Positive = 60
    distribution: Literal["block", "cyclic"] = "block"
    qos: Identifier | None = None
    constraint: Identifier | None = None
    cache: bool = True


ComputeProfile = Annotated[LocalProfile | SlurmProfile, Field(discriminator="backend")]


class ProfileState(_Record):
    revision: int = Field(ge=0, le=2**53 - 1)
    # HTTP JSON arrays arrive as lists. Keep all entries strict and immutable.
    profiles: tuple[ComputeProfile, ...] = Field(strict=False, max_length=256)
    default: ProfileName | None

    @model_validator(mode="after")
    def _check_names(self) -> Self:
        names = {profile.name.lower() for profile in self.profiles}
        if len(names) != len(self.profiles):
            raise ValueError("Use unique compute profile names.")
        if self.default is not None:
            self.resolve()
        return self

    def resolve(self, name: str | None = None) -> ComputeProfile:
        """Return the immutable settings snapshot, independent of later edits or deletion."""
        selected = self.default if name is None else name
        for profile in self.profiles:
            if profile.name == selected:
                return profile
        raise ValueError("Select an existing compute profile.")


class ProfileConflict(ValueError):
    """Refresh the registry and review edits before submitting again."""


class _RegistryFile(_StoredRecord):
    schema_version: int = Field(ge=1, le=1)
    state: ProfileState


@dataclass(frozen=True, slots=True)
class ProfileRegistry:
    data_dir: Path

    def _root(self) -> Path:
        root = self.data_dir / "compute-profiles"
        if root.resolve() != root:
            raise ValueError("Expected a canonical compute profile directory.")
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        info = _check_path(root)
        if os.name == "posix" and (info.st_uid != os.geteuid() or info.st_mode & 0o077):
            raise PermissionError("Compute profile storage must be private.")
        return root

    def read(self) -> ProfileState:
        path = self._root() / "registry.json"
        try:
            info = _check_path(path)
        except FileNotFoundError:
            return ProfileState(revision=0, profiles=(), default=None)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > 1024**2:
            raise ValueError("Invalid compute profile registry.")
        return _parse(_RegistryFile, path.read_bytes()).state

    def replace(self, state: ProfileState) -> ProfileState:
        """Replace all presets and default together, including rename, copy and deletion."""
        root = self._root()
        lock = root / "registry.lock"
        if lock.is_symlink() or lock.is_junction():
            raise ValueError("Invalid compute profile lock.")
        with lock.open("a+b") as stream:
            stream.seek(0)
            try:
                _lock(stream)
            except OSError as exc:
                raise ProfileConflict("Profiles are being saved. Refresh and try again.") from exc
            if self.read().revision != state.revision:
                raise ProfileConflict("Profiles have changed. Refresh and review your edits.")
            updated = ProfileState(
                revision=state.revision + 1, profiles=state.profiles, default=state.default
            )
            record = _RegistryFile(schema_version=1, state=updated)
            _write_json(root / "registry.json", record.model_dump(mode="json"))
            if os.name == "posix":
                fd = os.open(root, os.O_RDONLY)
                try:
                    os.fsync(fd)
                finally:
                    os.close(fd)
            return updated
