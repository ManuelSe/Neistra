"""Installation settings and restricted browsing for trajectory import."""

from __future__ import annotations

import os
import re
import secrets
import stat
from itertools import islice
from pathlib import Path
from threading import Lock
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel

from .settings import Settings
from .trajectory_files import _check_path
from .trajectory_folders import (
    Identity,
    Preferences,
    Registry,
    StaleSettings,
    Update,
    authorized_path,
    available,
    directory,
    registry,
    safe_name,
    save,
)

_LOCAL = "Open Settings on the server computer to authorize folders."
_MANAGED = "The server manages trajectory storage."
_UNAVAILABLE = "Cannot read this folder. Check access and select it again."
_STORAGE = "Cannot access storage settings. Check data directory permissions."
_PAGE_SIZE = 200
_SCAN_LIMIT = 100_000
_KEY_LOCK = Lock()


class FolderRead(BaseModel):
    id: Identity
    name: str
    path: str | None
    available: bool


class SettingsRead(Preferences):
    revision: str
    editable: bool
    proof_required: bool
    managed: bool
    reason: str | None
    folders: list[FolderRead]


class ListingItem(BaseModel):
    name: str
    directory: bool
    size: int


class Listing(BaseModel):
    entries: list[ListingItem]
    next: int | None


def _error(status: int, message: str) -> HTTPException:
    return HTTPException(status, detail={"code": "trajectory_settings", "message": message})


def _local(settings: Settings, request: Request) -> bool:
    # The launcher verifies the exact authority and disables proxy headers.
    # A generic ASGI server may have rewritten peer information. Require a
    # private operator key as well in that case, including through Vite.
    headers = request.headers
    if (
        not request.client
        or request.client.host not in {"127.0.0.1", "::1"}
        or any(
            h.startswith("x-forwarded") or h in {"forwarded", "via", "x-real-ip"} for h in headers
        )
    ):
        return False
    hosts = headers.getlist("host")
    if len(hosts) != 1 or not re.fullmatch(
        r"(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?", hosts[0]
    ):
        return False
    origin = f"{request.scope['scheme']}://{hosts[0]}"
    if settings.standalone_origin and (
        not settings.local_settings or settings.standalone_origin != origin
    ):
        return False
    return (request.method == "GET" and "origin" not in headers) or headers.getlist("origin") == [
        origin
    ]


def _operator_key(settings: Settings) -> str:
    path = directory(settings) / "settings.key"
    with _KEY_LOCK:
        try:
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except FileExistsError:
            pass
        else:
            with os.fdopen(fd, "w", encoding="ascii") as stream:
                stream.write(secrets.token_hex(32))
    info = _check_path(path)
    if (
        not stat.S_ISREG(info.st_mode)
        or info.st_size != 64
        or (os.name == "posix" and (info.st_mode & 0o077 or info.st_uid != os.getuid()))
    ):
        raise _error(403, "Check the private storage key in the data directory.")
    key = path.read_bytes().decode("ascii", errors="replace")
    if not re.fullmatch("[0-9a-f]{64}", key):
        raise _error(403, "Check the private storage key in the data directory.")
    return key


def _view(settings: Settings, state: Registry, local: bool) -> SettingsRead:
    managed = settings.trajectory_root is not None
    editable = local and not managed
    proof = editable and settings.standalone_origin is None
    if proof:
        _operator_key(settings)
    return SettingsRead(
        revision=state.revision,
        topology=state.topology,
        segments=state.segments,
        infer=state.infer,
        managed=managed,
        editable=editable,
        proof_required=proof,
        reason=_MANAGED if managed else None if local else _LOCAL,
        folders=[
            FolderRead(
                id=f.id,
                name=f.path.name or "Trajectory files",
                path=str(f.path) if editable and not proof else None,
                available=available(f),
            )
            for f in state.folders
        ],
    )


def _list(path: Path, suffixes: set[str], offset: int) -> Listing:
    entries: list[ListingItem] = []
    cursor = None
    # Bound both the response and work in directories with mostly unrelated files.
    with os.scandir(path) as files:
        checked = 0
        for item in islice(files, offset, None):
            if len(entries) == _PAGE_SIZE or checked == 2048:
                cursor = offset + checked
                if cursor >= _SCAN_LIMIT:
                    raise ValueError("Folder is too large. Select a smaller folder.")
                break
            checked += 1
            if not safe_name(item.name):
                continue
            candidate = path / item.name
            try:
                info = _check_path(candidate)
            except (OSError, ValueError):
                continue
            folder = stat.S_ISDIR(info.st_mode)
            if folder or (
                stat.S_ISREG(info.st_mode)
                and candidate.suffix.lower() in suffixes
                and 0 < info.st_size <= 256 * 1024**3
            ):
                entries.append(
                    ListingItem(
                        name=item.name, directory=folder, size=0 if folder else info.st_size
                    )
                )
    entries.sort(key=lambda e: (not e.directory, e.name.casefold()))
    return Listing(entries=entries, next=cursor)


def settings_router(settings: Settings) -> APIRouter:
    router = APIRouter(prefix="/api/v1/settings/trajectories")

    @router.get("")
    def read(request: Request, response: Response) -> SettingsRead:
        response.headers["Cache-Control"] = "no-store"
        try:
            return _view(settings, registry(settings), _local(settings, request))
        except OSError as exc:
            raise _error(422, _STORAGE) from exc
        except ValueError as exc:
            raise _error(422, str(exc)) from exc

    @router.put("")
    def write(request: Request, response: Response, update: Update) -> SettingsRead:
        response.headers["Cache-Control"] = "no-store"
        if settings.trajectory_root is not None:
            raise _error(403, _MANAGED)
        if (
            not _local(settings, request)
            or request.headers.get("content-type", "").partition(";")[0] != "application/json"
        ):
            raise _error(403, _LOCAL)
        try:
            if settings.standalone_origin is None and not secrets.compare_digest(
                _operator_key(settings).encode(), (update.proof or "").encode()
            ):
                raise _error(403, "Enter the private storage key from the server data directory.")
            return _view(settings, save(settings, update), True)
        except StaleSettings as exc:
            raise _error(409, str(exc)) from exc
        except OSError as exc:
            raise _error(422, "Check folder names, permissions and settings access.") from exc
        except ValueError as exc:
            raise _error(422, str(exc)) from exc

    @router.get("/browse")
    def browse(
        response: Response,
        root: Identity,
        kind: Literal["topology", "segment"],
        relative: str = Query("", max_length=4096),
        offset: int = Query(0, ge=0, le=_SCAN_LIMIT),
    ) -> Listing:
        response.headers["Cache-Control"] = "no-store"
        try:
            path, _ = authorized_path(settings, root, relative, listing=True)
            suffixes = {".pdb", ".prmtop"} if kind == "topology" else {".xtc", ".dcd"}
            result = _list(path, suffixes, offset)
            authorized_path(settings, root, relative, listing=True)
            return result
        except OSError as exc:
            raise _error(422, _UNAVAILABLE) from exc
        except ValueError as exc:
            raise _error(422, str(exc)) from exc

    return router
