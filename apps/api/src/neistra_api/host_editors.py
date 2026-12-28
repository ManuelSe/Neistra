"""Private correlation between project drafts and the producer's revisioned editor."""

from __future__ import annotations

import hashlib
import json
import re
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import TYPE_CHECKING, Annotated, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from .environment_policy import Digest
from .host_adapter import HostEnvironment, HostError, HostSession, Payload
from .host_api import _active, _public
from .host_catalog import _catalog, _fingerprint
from .host_runtime import _private, runtime_root
from .host_snapshots import _check_revision
from .settings import Settings
from .trajectory_files import _check_path, _lock, _write_json

if TYPE_CHECKING:
    from .host_runs import Run

Key = Annotated[str, Field(pattern="^[a-f0-9]{32}$")]
Revision = Annotated[int, Field(ge=0, le=2**53 - 1)]


class _Record(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)


class Action(_Record):
    action: Literal["resume", "update", "save", "cancel"]
    revision: Revision
    state: Payload | None = None


class Proof(_Record):
    session: Key
    revision: Revision
    digest: Digest


class View(_Record):
    session: Key
    revision: Revision
    expires: int
    saved: bool
    dirty: bool
    state: Payload
    document: str | None = None
    draft: Payload | None = None

    def public(self, key: str) -> Payload:
        return {"id": key, **self.model_dump(exclude={"session", "draft"}, exclude_none=True)}


class Editor(_Record):
    project: str
    environment: Digest
    draft: Payload
    spec: Payload
    request: Payload
    expected: dict[str, list[Payload]]
    sources: list[Payload]
    warnings: list[Payload]
    view: View
    pending: Action | None = None
    reserved: Key | None = None

    def check(self, project: str, environment: str, draft: Payload) -> None:
        if (
            project != self.project
            or environment != self.environment
            or draft.get("editor_revision") != self.view.revision
            or _fingerprint({**draft, "editor_id": None, "editor_revision": None})
            != _fingerprint(self.draft)
            or self.pending
            or not self.view.saved
            or self.view.dirty
            or not self.view.draft
        ):
            raise HostError("stale_editor")

    def verify(self, snapshot: Payload) -> None:
        # Version 1 fingerprints the normalized scope, not the caller's unnormalized settings.
        keys = (
            "environment",
            "descriptor",
            "inputs",
            "settings",
            "config_fingerprint",
            "workbench",
        )
        if any(key not in snapshot for key in keys):
            raise HostError("invalid_editor_receipt")
        proof = Proof.model_validate(snapshot.get("editor"))
        _check_projection(snapshot["settings"], self.view.session, self.expected)
        if not self.view.draft or self.view.draft["editor"] != proof.model_dump():
            raise HostError("stale_editor")
        scope = _fingerprint({key: snapshot[key] for key in keys})
        if proof.digest != _fingerprint([scope, self.view.state]):
            raise HostError("invalid_editor_receipt")


def _root(settings: Settings) -> Path:
    return _private(runtime_root(settings.data_dir) / "editor-sessions")


def _save(path: Path, editor: Editor) -> None:
    _write_json(path, editor.model_dump(exclude={"view": {"document"}}))


@contextmanager
def locked_editor(settings: Settings, project: str, key: str) -> Iterator[tuple[Path, Editor]]:
    if not re.fullmatch("[a-f0-9]{32}", key):
        raise HostError("unknown_editor")
    root = _root(settings)
    path = root / f"{key}.json"
    lock = root / f"{key[:2]}.lock"
    if lock.is_symlink():
        raise HostError("invalid_editor_lock")
    with lock.open("a+b") as stream:
        try:
            _lock(stream)
        except BlockingIOError:
            raise HostError("editor_busy") from None
        try:
            _check_path(path)
            editor = Editor.model_validate_json(path.read_bytes())
        except FileNotFoundError:
            raise HostError("unknown_editor") from None
        if editor.project != project:
            raise HostError("unknown_editor")
        if editor.view.expires <= time.time():
            path.unlink()
            raise HostError("expired_editor")
        yield path, editor


def _bounded(value: Payload) -> None:
    if len(json.dumps(value, allow_nan=False)) > 1024**2:
        raise HostError("invalid_editor_payload")
    _public(value)


def _check_projection(value: Payload, session: str, expected: dict[str, list[Payload]]) -> None:
    private = {session}
    for items in expected.values():
        for item in items:
            if "asset" in item:
                private.add(item["asset"]["handle"])
    if any(key in private for key in re.findall("[a-f0-9]{32}", json.dumps(value))):
        raise HostError("private_editor_reference")


def _validate(
    view: View, spec: Payload, request: Payload, expected: dict[str, list[Payload]], document: bool
) -> None:
    _check_projection(view.state, view.session, expected)
    _bounded(view.state)
    if view.expires <= time.time() or view.expires > time.time() + 3600:
        raise HostError("expired_editor")
    if document:
        if (
            not view.document
            or len(view.document.encode()) > 1024**2
            or hashlib.sha256(view.document.encode()).hexdigest() != spec["sha256"]
        ):
            raise HostError("invalid_editor_document")
    elif view.document is not None:
        raise HostError("unexpected_editor_document")
    if view.saved:
        draft = view.draft
        if not draft or view.dirty:
            raise HostError("invalid_editor_receipt")
        proof = Proof.model_validate(draft.get("editor"))
        values = draft.get("settings")
        if (
            proof.session != view.session
            or proof.revision != view.revision
            or not isinstance(values, dict)
            or _fingerprint({k: v for k, v in draft.items() if k not in ("settings", "editor")})
            != _fingerprint({k: v for k, v in request.items() if k != "settings"})
            or _fingerprint({k: v for k, v in values.items() if k not in spec["fields"]})
            != _fingerprint(request["settings"])
        ):
            raise HostError("invalid_editor_receipt")
        _bounded({k: v for k, v in values.items() if k in spec["fields"]})
    elif view.draft is not None:
        raise HostError("invalid_editor_receipt")


def start(
    settings: Settings,
    host: HostSession,
    project: str,
    env: HostEnvironment,
    draft: Payload,
    spec: Payload,
    request: Payload,
    expected: dict[str, list[Payload]],
    sources: list[Payload],
    warnings: list[Payload],
) -> Payload:
    if any(w.get("blocking") for w in warnings):
        raise HostError("structure_warnings_review_required")
    view = View.model_validate(
        host.request("editor", {"version": 1, "action": "start", "draft": request})
    )
    _validate(view, spec, request, expected, True)
    if view.revision != 0 or view.dirty or view.saved:
        raise HostError("invalid_editor_response")
    key = uuid4().hex
    editor = Editor(
        project=project,
        environment=env.digest,
        draft=draft,
        spec=spec,
        request=request,
        expected=expected,
        sources=sources,
        warnings=warnings,
        view=view,
    )
    _save(_root(settings) / f"{key}.json", editor)
    return view.public(key)


def _transition(editor: Editor, view: View, action: Action) -> None:
    old = editor.view
    if view.session != old.session or view.expires != old.expires:
        raise HostError("stale_editor")
    if action.action == "resume" and view.revision == old.revision:
        if _fingerprint(view.model_dump(exclude={"document"})) != _fingerprint(
            old.model_dump(exclude={"document"})
        ):
            raise HostError("stale_editor")
        return
    pending = editor.pending
    if not pending or view.revision != old.revision + 1:
        raise HostError("stale_editor")
    if pending.action == "save":
        if not view.saved or _fingerprint(view.state) != _fingerprint(old.state):
            raise HostError("invalid_editor_receipt")
    elif (
        pending.action != "update"
        or not view.dirty
        or view.saved
        or _fingerprint(view.state) != _fingerprint(pending.state)
    ):
        raise HostError("invalid_editor_response")


def change(session: Session, settings: Settings, project: str, key: str, action: Action) -> Payload:
    if (action.action == "update") != (action.state is not None):
        raise HostError("invalid_editor_payload")
    if action.state is not None:
        _bounded(action.state)
    with locked_editor(settings, project, key) as (path, editor):
        if editor.reserved:
            raise HostError("editor_submitted")
        draft = editor.draft
        env = _active(settings)
        if env.digest != editor.environment:
            raise HostError("environment_changed")
        if action.action != "cancel":
            _check_revision(session, project, draft["expected_revision"])
        if action.action != "resume" and (
            editor.pending or editor.view.revision != action.revision
        ):
            raise HostError("stale_editor")
        with HostSession(env) as host:
            if action.action != "cancel":
                _catalog(host).resolve(
                    draft["tool_id"], draft["catalog_digest"], draft["descriptor_fingerprint"]
                )
            if action.action != "resume":
                # An interrupted mutation must be reconciled by resume, never replayed.
                editor.pending = action
                _save(path, editor)
            result = host.request(
                "editor",
                {
                    "version": 1,
                    "session": editor.view.session,
                    **action.model_dump(exclude_none=True),
                },
            )
            if action.action == "cancel":
                if result.keys() != {"cancelled"} or result["cancelled"] is not True:
                    raise HostError("invalid_editor_response")
                path.unlink()
                return result
            view = View.model_validate(result)
            _validate(view, editor.spec, editor.request, editor.expected, action.action == "resume")
            _transition(editor, view, action)
            editor.pending = None
            editor.view = view
            _save(path, editor)
            _check_revision(session, project, draft["expected_revision"])
            if _active(settings) != env:
                raise HostError("environment_changed")
            return view.public(key)


@contextmanager
def reserve(settings: Settings, run: Run) -> Iterator[None]:
    """Hold the editor revision stable while pinning and before queuing."""
    key = run.draft.get("editor_id")
    if not key:
        if "editor" in run.snapshot:
            raise HostError("editor_required")
        yield
        return
    with locked_editor(settings, run.project_id, key) as (path, editor):
        editor.check(run.project_id, run.environment, run.draft)
        editor.verify(run.snapshot)
        if editor.reserved and editor.reserved != run.id:
            raise HostError("editor_submitted")
        yield
        editor.reserved = run.id
        _save(path, editor)
