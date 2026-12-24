"""Installation-local folder grants. Recheck each directory identity on use."""

from __future__ import annotations

import hashlib
import os
import stat
from pathlib import Path
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field

from .settings import Settings
from .trajectory_files import _check_path, _lock, _write_json

Mode = Literal["copy", "link"]
Identity = Annotated[str, Field(pattern="^[a-f0-9]{64}$")]
_MAX_ROOTS = 32
_INVALID = "Storage settings are unreadable. Restore the installation settings or use uploads."
_MISSING = "Folder unavailable. Check storage settings and select the file again."


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    topology: Mode = "copy"
    segments: Mode = "link"
    infer: bool = True


class Folder(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: Identity
    path: Path


class Registry(Preferences):
    version: Literal[1] = 1
    revision: str = "initial"
    folders: list[Folder] = Field(default_factory=list, max_length=_MAX_ROOTS)


class Update(Preferences):
    revision: str
    keep: list[Identity] = Field(max_length=_MAX_ROOTS)
    add: list[Annotated[str, Field(min_length=1, max_length=4096)]] = Field(max_length=_MAX_ROOTS)
    proof: str | None = Field(default=None, max_length=128)


class StaleSettings(ValueError):
    pass


def directory(settings: Settings) -> Path:
    base = settings.data_dir / "trajectories"
    base.mkdir(parents=True, exist_ok=True, mode=0o700)
    _check_path(base)
    return base


def _identity(root: Path) -> str:
    # Preserve the original managed-root grant ID, including its path spelling.
    info = _check_path(root)
    if not stat.S_ISDIR(info.st_mode):
        raise ValueError("Select a folder.")
    return hashlib.sha256(os.fsencode(root) + f":{info.st_dev}:{info.st_ino}".encode()).hexdigest()


def available(folder: Folder) -> bool:
    try:
        return _identity(folder.path) == folder.id and os.access(folder.path, os.R_OK | os.X_OK)
    except (OSError, ValueError):
        return False


def registry(settings: Settings) -> Registry:
    if settings.trajectory_root is not None:
        path = settings.trajectory_root.absolute()
        try:
            identity = _identity(path)
        except (OSError, ValueError):
            # A disabled managed root never falls through to local grants.
            identity = "0" * 64
        return Registry(folders=[Folder(path=path, id=identity)])
    try:
        path = directory(settings) / "settings.json"
        try:
            info = _check_path(path)
        except FileNotFoundError:
            return Registry()
        if not stat.S_ISREG(info.st_mode) or info.st_size > 2 * 1024**2:
            raise ValueError(_INVALID)
        result = Registry.model_validate_json(path.read_bytes())
        if result.model_fields_set != set(Registry.model_fields):
            raise ValueError(_INVALID)
        return result
    except (OSError, ValueError) as exc:
        raise ValueError(_INVALID) from exc


def link_available(settings: Settings) -> bool:
    try:
        return any(available(f) for f in registry(settings).folders)
    except ValueError:
        # Settings problems must not interfere with upload-only drafts.
        return False


def _new_folder(value: str, settings: Settings) -> Folder:
    path = Path(value)
    if (
        not value.isprintable()
        or path.anchor == "//"
        or not path.is_absolute()
        or not path.name
        or ".." in path.parts
        or path.drive.startswith("\\\\")
    ):
        raise ValueError("Choose an absolute local folder below the filesystem root.")
    for parent in path.parents:
        _check_path(parent)
    private = settings.data_dir.resolve()
    if path.is_relative_to(private) or private.is_relative_to(path):
        raise ValueError("Choose a folder separate from the application data directory.")
    folder = Folder(path=path, id=_identity(path))
    if not available(folder):
        raise ValueError("Choose a readable folder.")
    return folder


def save(settings: Settings, update: Update) -> Registry:
    if settings.trajectory_root is not None:
        raise ValueError("Storage is managed by the server.")
    base = directory(settings)
    with (base / "settings.lock").open("a+b") as lease:
        try:
            _lock(lease)
        except BlockingIOError as exc:
            raise StaleSettings("Storage settings are being saved. Refresh and retry.") from exc
        state = registry(settings)
        previous = {item.id: item for item in state.folders}
        if state.revision != update.revision or not set(update.keep).issubset(previous):
            raise StaleSettings("Storage settings changed. Reopen settings and retry.")
        folders = [previous[key] for key in update.keep]
        folders.extend(_new_folder(value, settings) for value in update.add)
        if len(folders) > _MAX_ROOTS:
            raise ValueError(f"Choose up to {_MAX_ROOTS} folders.")
        if len({f.path for f in folders}) != len(folders):
            raise ValueError("Remove duplicate folders before saving.")
        result = Registry(
            revision=str(uuid4()),
            folders=folders,
            topology=update.topology,
            segments=update.segments,
            infer=update.infer,
        )
        _write_json(base / "settings.json", result.model_dump(mode="json"))
        return result


def safe_name(name: str) -> bool:
    return (
        bool(name)
        and name.isprintable()
        and len(name) <= 255
        and ":" not in name
        and "\\" not in name
        and not name.endswith((" ", "."))
        and not Path(name).is_reserved()
    )


def authorized_path(
    settings: Settings, root_id: str | None, relative: str, *, listing: bool = False
) -> tuple[Path, str]:
    folders = registry(settings).folders
    if not folders:
        raise ValueError("Host linking is disabled. Use a managed copy.")
    if root_id is None and settings.trajectory_root is not None:
        root_id = folders[0].id
    folder = next((f for f in folders if f.id == root_id), None)
    if folder is None or not available(folder):
        raise ValueError(_MISSING)
    if settings.trajectory_root is None:
        # An ancestor can be renamed and symlinked back without changing the
        # directory inode. Do not follow a new redirect after authorization.
        for parent in folder.path.parents:
            _check_path(parent)
    parts = [] if listing and not relative else relative.split("/")
    if len(relative) > 4096 or not all(map(safe_name, parts)):
        raise ValueError("Select a relative path inside the authorized folder.")
    path = folder.path
    for part in parts:
        path /= part
        _check_path(path)
    if not path.resolve(strict=True).is_relative_to(folder.path.resolve(strict=True)):
        raise ValueError("Source outside the authorized folder.")
    return path, folder.id
