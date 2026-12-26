"""Operator-only login node policy. No scheduler command comes from an HTTP request."""

from __future__ import annotations

import os
import platform
import stat
import subprocess
import tempfile
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field

from .environment_policy import Digest, _parse, _read, _Record, _trusted_directory
from .host_adapter import HostError
from .settings import Settings

Label = Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")]
Positive = Annotated[int, Field(ge=1, le=2**31 - 1)]


class PackSource(_Record):
    archive: Path
    sha256: Digest
    environment_digest: Digest


class Site(_Record):
    schema_version: Literal[1]
    user: Label
    command_directory: Path
    shared_root: Path
    platform: Literal["linux-64", "linux-aarch64"]
    partitions: tuple[Label, ...] = Field(min_length=1)
    accounts: tuple[Label, ...] = Field(min_length=1)
    qos: tuple[Label, ...] = ()
    constraints: tuple[Label, ...] = ()
    max_nodes: Positive
    max_tasks: Positive
    max_cpus: Positive
    max_gpus: int = Field(ge=0)
    max_memory_mb: Positive
    max_time_minutes: Positive
    allow_local: bool = False
    allow_builds: bool = False
    sources: dict[Label, PackSource] = Field(default_factory=dict)

    def command(self, name: Literal["sbatch", "squeue", "scancel", "sacct", "sinfo"]) -> Path:
        path = self.command_directory / name
        try:
            _trusted_directory(path.parent)
            info = path.lstat()
            if (
                not stat.S_ISREG(info.st_mode)
                or info.st_uid not in {0, os.geteuid()}
                or info.st_mode & 0o022
                or not os.access(path, os.X_OK)
            ):
                raise ValueError
        except (ValueError, OSError):
            raise HostError("scheduler_command_unavailable") from None
        return path

    def validate_storage(self, settings: Settings) -> None:
        if (
            platform.system() != "Linux"
            or {"x86_64": "linux-64", "aarch64": "linux-aarch64"}.get(platform.machine())
            != self.platform
        ):
            raise HostError("incompatible_scheduler_platform")
        import pwd

        if pwd.getpwuid(os.geteuid()).pw_name != self.user or os.getuid() != os.geteuid():
            raise HostError("scheduler_identity_mismatch")
        root = self.shared_root
        try:
            _trusted_directory(root)
            info = root.lstat()
            if (
                info.st_uid != os.geteuid()
                or info.st_mode & 0o077
                or not info.st_mode & stat.S_IWUSR
                or root.is_relative_to(settings.data_dir.resolve())
                or settings.data_dir.resolve().is_relative_to(root)
            ):
                raise ValueError
            with tempfile.TemporaryFile(dir=root) as check:
                check.write(b"check")
                check.flush()
        except (OSError, ValueError):
            raise HostError("shared_storage_unavailable") from None

    def probe(self, settings: Settings) -> list[str]:
        self.validate_storage(settings)
        for name in ("sbatch", "scancel", "squeue", "sacct"):
            self.command(name)
        sinfo = self.command("sinfo")
        try:
            result = subprocess.run(
                [sinfo, "--noheader", "--format=%P"],
                cwd=self.shared_root,
                stdin=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                check=True,
                timeout=5,
                env={"PATH": os.defpath, "LANG": "C", "HOME": str(Path.home())},
            )
            labels = {line.rstrip("*") for line in result.stdout.decode("ascii").splitlines()}
        except (subprocess.SubprocessError, OSError, UnicodeError):
            raise HostError("scheduler_unavailable") from None
        available = [name for name in self.partitions if name in labels]
        if not available:
            raise HostError("no_approved_partition_visible")
        return available


def site_policy(settings: Settings) -> Site | None:
    if not settings.environment_policy:
        return None
    path = settings.environment_policy / "compute.json"
    try:
        path.lstat()
    except FileNotFoundError:
        return None
    except OSError:
        raise HostError("invalid_compute_policy") from None
    try:
        return _parse(Site, _read(path, 65536))
    except (ValueError, OSError):
        raise HostError("invalid_compute_policy") from None


def require_local(settings: Settings, *, build: bool = False) -> None:
    site = site_policy(settings)
    if site and not (site.allow_builds if build else site.allow_local):
        raise HostError(
            "login_node_builds_disabled" if build else "login_node_computation_disabled"
        )
