"""Instance-specific, nonportable executable state outside launcher backups."""

from __future__ import annotations

import hashlib
import os
import re
import stat
from pathlib import Path

from .host_adapter import HostEnvironment


def _private(path: Path, *, create: bool = True) -> Path:
    if create:
        path.mkdir(mode=0o700, exist_ok=True)
    info = path.lstat()
    if (
        not stat.S_ISDIR(info.st_mode)
        or path.resolve(strict=True) != path
        or info.st_uid != os.geteuid()
        or info.st_mode & 0o077
    ):
        raise PermissionError("Expected a private runtime directory.")
    return path


def runtime_root(data_dir: Path) -> Path:
    """Derive the installation identity solely from the canonical store location."""
    if (
        os.name != "posix"
        or not data_dir.is_absolute()
        or data_dir.resolve() != data_dir
        or data_dir.parent == data_dir
    ):
        raise ValueError("Expected a canonical local store path.")
    key = hashlib.sha256(os.fsencode(data_dir)).hexdigest()[:32]
    return _private(data_dir.parent / f".neistra-runtime-{key}")


def runtime_environment(
    data_dir: Path, prefix: Path, digest: str, *, create: bool = False
) -> HostEnvironment:
    """Only discovery may create a workspace. Recovery needs its original producer state."""
    if not re.fullmatch("[a-f0-9]{64}", digest):
        raise ValueError("Invalid environment identity.")
    python = prefix / "bin/python"
    if not python.resolve(strict=True).is_relative_to(prefix) or not python.is_file():
        raise ValueError("Expected a managed interpreter.")
    workspaces = _private(runtime_root(data_dir) / "host-workspaces", create=create)
    return HostEnvironment(python, _private(workspaces / digest, create=create), digest)
