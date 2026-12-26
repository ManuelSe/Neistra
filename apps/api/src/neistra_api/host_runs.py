"""Installation-local run journal, independent of changes to workspace visibility."""

from __future__ import annotations

import hashlib
import os
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Literal
from uuid import uuid4

from neistra_core.artifacts import LocalArtifactStore
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import update
from sqlalchemy.orm import Session

from .environment_api import managed
from .environment_policy import Digest
from .host_adapter import PROTOCOL, HostEnvironment, HostError, HostSession, Payload
from .host_monitor import poll
from .models import Project
from .settings import Settings
from .trajectory_files import _check_path, _lock, _write_json


class Run(BaseModel):
    model_config = ConfigDict(extra="forbid", validate_assignment=True)

    schema_version: Literal[1] = 1
    id: str = Field(default_factory=lambda: uuid4().hex, pattern="^[a-f0-9]{32}$")
    project_id: str
    protocol: tuple[int, int] = PROTOCOL
    environment: Digest
    draft: Payload
    review: str
    fingerprint: Digest
    snapshot: Payload
    sources: list[Payload]
    warnings: list[Payload]
    status: str = "REVIEWED"
    job: str | None = None
    logs: list[str] = Field(default_factory=list)
    rows: list[Payload] = Field(default_factory=list)
    error: str | None = None
    complete: bool = False
    cancel: bool = False
    created: float = Field(default_factory=time.time)
    updated: float = Field(default_factory=time.time)

    @property
    def request(self) -> Payload:
        return {"key": self.id, "review": self.review, "fingerprint": self.fingerprint}

    def summary(self) -> Payload:
        return {
            **self.model_dump(
                include={
                    "id",
                    "environment",
                    "status",
                    "error",
                    "complete",
                    "cancel",
                    "created",
                    "updated",
                }
            ),
            "tool_id": self.draft["tool_id"],
            "revision": self.draft["expected_revision"],
        }


def folder(settings: Settings, project: str) -> Path:
    path = settings.data_dir / "host-runs" / hashlib.sha256(project.encode()).hexdigest()
    if path.resolve() != path:
        raise HostError("invalid_run_root")
    return path


def path_for(settings: Settings, project: str, key: str) -> Path:
    if len(key) != 32 or any(c not in "0123456789abcdef" for c in key):
        raise HostError("unknown_run")
    return folder(settings, project) / f"{key}.json"


def read(path: Path) -> Run:
    if not path.is_file():
        raise HostError("unknown_run")
    _check_path(path)
    run = Run.model_validate_json(path.read_bytes())
    if (
        path.stem != run.id
        or path.parent.name != hashlib.sha256(run.project_id.encode()).hexdigest()
    ):
        raise HostError("invalid_run")
    return run


def save(path: Path, run: Run) -> None:
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    run.updated = time.time()
    _write_json(path, run.model_dump(mode="json"))
    fd = os.open(path.parent, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


@contextmanager
def locked(path: Path) -> Iterator[Run]:
    lock = path.with_suffix(".lock")
    if lock.is_symlink() or not path.exists():
        raise HostError("unknown_run")
    with lock.open("a+b") as stream:
        _lock(stream)
        yield read(path)


def admit(settings: Settings, session: Session, path: Path, fingerprint: str) -> Run:
    with locked(path) as run:
        if run.fingerprint != fingerprint or any(w.get("blocking") for w in run.warnings):
            raise HostError("stale_review")
        if run.status != "REVIEWED":
            return run
        # Serialize with project writers only for admission. No molecular history.
        revision = run.draft["expected_revision"]
        try:
            found = session.scalar(
                update(Project)
                .where(Project.id == run.project_id, Project.revision == revision)
                .values(revision=revision)
                .returning(Project.id)
            )
            if not found:
                raise HostError("stale_review")
            store = managed(settings)
            active = store.active()
            if not active or active.digest != run.environment:
                raise HostError("environment_changed")
            path.with_suffix(".pending").touch(mode=0o600)
            try:
                store.pin(run.id, run.environment)
            except ValueError:
                raise HostError("environment_changed") from None
            run.status = "QUEUED"
            save(path, run)
        finally:
            session.rollback()
        return run


def advance(settings: Settings, path: Path) -> None:
    """One bounded observation. An unacknowledged call always uses its original key."""
    with locked(path) as run:
        if run.status == "REVIEWED":
            managed(settings).unpin(run.id)
            path.with_suffix(".pending").unlink(missing_ok=True)
            return
        store = managed(settings)
        if run.complete:
            if store.pinned(run.id):
                store.unpin(run.id)
            path.with_suffix(".pending").unlink(missing_ok=True)
            return
        try:
            if run.status == "QUEUED":
                if run.cancel:
                    run.status = "CANCELLED"
                    run.complete = True
                    save(path, run)
                    store.unpin(run.id)
                    return
                run.status = "DISPATCHING"
                save(path, run)
            pinned = store.pinned(run.id)
            if not pinned or pinned.digest != run.environment or run.protocol != PROTOCOL:
                raise HostError("pinned_environment_unavailable")
            prefix = store.prefix(run.environment)
            root = settings.data_dir / "host-workspaces" / run.environment
            if root.resolve() != root or not (prefix / "bin/python").resolve(
                strict=True
            ).is_relative_to(prefix):
                raise HostError("invalid_environment")
            env = HostEnvironment(prefix / "bin/python", root, run.environment)
            with HostSession(env, timeout=60) as host:
                if not run.job:
                    receipt = host.request("submit", run.request)
                    if not isinstance(receipt.get("job"), str) or not receipt["job"]:
                        raise HostError("submission_uncertain")
                    run.job = receipt["job"]
                    run.status = "PENDING"
                    save(path, run)
                report = poll(
                    host,
                    run.job,
                    run.snapshot,
                    LocalArtifactStore(settings.data_dir / "host-results"),
                    cancel=run.cancel,
                    remaining_bytes=settings.max_archive_uncompressed_bytes,
                )
                run.status = report["status"]
                run.logs = report["logs"] or run.logs
                run.rows = report["rows"] or run.rows
                run.complete = report["complete"]
                run.error = report["error"]
        except HostError as exc:
            run.error = exc.code
            if not run.job and run.status != "QUEUED":
                if exc.code in {
                    "stale_review",
                    "unknown_review",
                    "stale_descriptor",
                    "local_not_ready",
                    "planning_not_ready",
                }:
                    run.status = "REJECTED"
                    run.complete = True
                else:
                    run.status = "UNCERTAIN"
        save(path, run)
        if run.complete:
            store.unpin(run.id)
