"""Installation-local run journal, independent of changes to workspace visibility."""

from __future__ import annotations

import hashlib
import os
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import replace
from pathlib import Path
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import HTTPException
from neistra_core.artifacts import LocalArtifactStore
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter
from sqlalchemy import update
from sqlalchemy.orm import Session

from . import host_scheduler
from .compute_api import validate_target
from .compute_policy import require_local, site_policy
from .compute_profiles import ComputeProfile, SlurmProfile
from .environment_api import managed
from .environment_policy import Digest
from .host_adapter import PROTOCOL, HostError, HostSession, Payload
from .host_catalog import _fingerprint
from .host_editors import reserve
from .host_monitor import poll
from .host_runtime import runtime_environment
from .models import Project
from .settings import Settings
from .trajectory_files import _check_path, _lock, _write_json

_COMPUTE: TypeAdapter[ComputeProfile] = TypeAdapter(ComputeProfile)


def validate_compute(settings: Settings, profile: ComputeProfile | None) -> None:
    if profile is None:
        require_local(settings)
    else:
        validate_target(profile, site_policy(settings))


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
    scheduler_root: Digest | None = None
    monitor: Payload | None = None
    stages: list[Payload] = Field(default_factory=list, max_length=32)
    resume: Payload | None = None
    logs: list[str] = Field(default_factory=list)
    log_offsets: list[Annotated[int, Field(strict=True, ge=0, lt=2**63)]] = Field(
        default_factory=list, max_length=8
    )
    rows: list[Payload] = Field(default_factory=list)
    error: str | None = None
    complete: bool = False
    archived: bool = False
    import_state: Literal["off", "pending", "importing", "imported", "review", "skipped"] = "off"
    import_error: str | None = None
    cancel: bool = False
    created: float = Field(default_factory=time.time)
    updated: float = Field(default_factory=time.time)

    @property
    def compute(self) -> ComputeProfile | None:
        raw = self.draft.get("compute")
        if raw is None:
            return None
        try:
            return _COMPUTE.validate_python(raw)
        except ValueError:
            raise HostError("invalid_compute_profile") from None

    @property
    def confirmation(self) -> str:
        # Bind the browser confirmation to the exact per-run overrides without
        # changing the producer's fingerprint or its durable retry identity.
        profile = self.compute
        if profile is None:
            return self.fingerprint
        return _fingerprint({"fingerprint": self.fingerprint, "compute": profile.model_dump()})

    @property
    def request(self) -> Payload:
        digest = (
            _fingerprint(self.snapshot["pipeline"])
            if "pipeline" in self.snapshot
            else self.fingerprint
        )
        return {"key": self.id, "review": self.review, "fingerprint": digest}

    @property
    def retention_paused(self) -> bool:
        return bool(
            self.job
            and not self.complete
            and self.error
            and self.status in {"COMPLETED", "FAILED", "CANCELLED"}
        )

    @property
    def can_review_recovery(self) -> bool:
        return (
            not self.archived
            and self.complete
            and self.status in ("CANCELLED", "FAILED")
            and "pipeline" in self.snapshot
            and bool(self.job)
            and all("record" in row for row in self.rows)
        )

    def summary(self) -> Payload:
        return {
            **self.model_dump(
                include={
                    "id",
                    "environment",
                    "status",
                    "error",
                    "complete",
                    "archived",
                    "import_state",
                    "import_error",
                    "cancel",
                    "created",
                    "updated",
                }
            ),
            "pipeline": "pipeline" in self.snapshot,
            "retention_paused": self.retention_paused,
            "auto_import": self.draft.get("auto_import") is True and not self.archived,
            "compute": self.draft.get("compute"),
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


def _require_capacity(settings: Settings, selected: Path) -> None:
    # Admission holds the project database write transaction. Reserve capacity
    # with the same durable markers used for startup recovery. An uncertain
    # receipt may represent a live process and must still consume a slot.
    remaining = 2
    for marker in (settings.data_dir / "host-runs").glob("*/*.pending"):
        path = marker.with_suffix(".json")
        if path == selected:
            continue
        run = read(path)
        # A marker can precede admission while the archive is verified.
        # Only the serialized transition out of REVIEWED takes a slot.
        if run.status != "REVIEWED" and not run.complete and not run.retention_paused:
            remaining -= 1
            if remaining == 0:
                raise HostError("installed_job_capacity_reached")


def admit(settings: Settings, session: Session, path: Path, fingerprint: str) -> Run:
    with locked(path) as run:
        if run.archived:
            raise HostError("archived_run")
        if run.confirmation != fingerprint or any(w.get("blocking") for w in run.warnings):
            raise HostError("stale_review")
        if run.status != "REVIEWED":
            return run
        profile = run.compute
        validate_compute(settings, profile)
        if isinstance(profile, SlurmProfile):
            # Hash the potentially large archive before taking the database write lock.
            store = managed(settings)
            version = store.active()
            if not version or version.digest != run.environment:
                raise HostError("environment_changed")
            env = runtime_environment(
                settings.data_dir, store.prefix(run.environment), run.environment
            )
            host_scheduler.verify(profile, run.snapshot["compute"])
            host_scheduler.prepare(settings, env, profile, version, path, run.scheduler_root)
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
            _require_capacity(settings, path)
            store = managed(settings)
            active = store.active()
            if not active or active.digest != run.environment:
                raise HostError("environment_changed")
            with reserve(settings, run):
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


def _receipt(host: HostSession, run: Run, *, lookup_only: bool = False) -> Payload:
    if not run.cancel and not lookup_only:
        return host.request("submit", run.request)

    # Replaying even an identical submit can launch a job if the first attempt
    # never arrived. Cancellation may only observe the exact durable request.
    if "lookup" not in host.capabilities:
        raise HostError("cancellation_lookup_unavailable")
    receipt = host.request("lookup", run.request)
    if receipt == {"phase": "unobserved"}:
        # An in-flight submission can still arrive. Retain the pin and recheck.
        raise HostError("submission_unobserved")
    if receipt.get("phase") not in ("prepared", "preparation_failed", "submitted"):
        raise HostError("submission_uncertain")
    return receipt


def _finish_import(
    settings: Settings,
    path: Path,
    run: Run,
    factory: Callable[[], Session] | None,
    *,
    recovery: bool,
) -> None:
    if run.import_state not in {"pending", "importing"}:
        return
    if run.status != "COMPLETED" or run.cancel or run.draft.get("auto_import") is not True:
        run.import_state = "skipped"
    elif factory is None:
        run.import_state = "review"
        run.import_error = "workspace_unavailable"
    else:
        from .host_incorporation import automatic_import

        # Journal intent before opening a project transaction. A subsequent
        # monitor may reconcile the commit, but must never replay a mutation.
        if not recovery:
            run.import_state = "importing"
            save(path, run)
        with factory() as session:
            automatic_import(session, settings, run, recovery=recovery)
    save(path, run)


def retention_action(path: Path, action: Literal["retry", "stop"], updated: float) -> Run:
    """Only terminal receipts can retire their pin without complete downloads."""
    with locked(path) as run:
        if not run.retention_paused or run.archived or run.updated != updated:
            raise HostError("refresh_retention_state")
        # Durable marker first. A crash before save leaves the paused state intact.
        path.with_suffix(".pending").touch(mode=0o600)
        if action == "retry":
            run.error = None
        else:
            run.error = "retention_stopped"
            run.complete = True
            if run.import_state == "pending":
                run.import_state = "skipped"
        save(path, run)
        return run


def advance(settings: Settings, path: Path, factory: Callable[[], Session] | None = None) -> None:
    """One bounded observation. An unacknowledged call always uses its original key."""
    with locked(path) as run:
        if run.archived or run.retention_paused:
            path.with_suffix(".pending").unlink(missing_ok=True)
            return
        if run.complete:
            _finish_import(settings, path, run, factory, recovery=True)
        try:
            store = managed(settings)
            if run.status == "REVIEWED" or run.complete:
                if run.scheduler_root:
                    host_scheduler.release(settings, run.id, run.environment, run.scheduler_root)
                if store.pinned(run.id):
                    store.unpin(run.id)
                path.with_suffix(".pending").unlink(missing_ok=True)
                return
            if run.resume and run.cancel and not run.resume["sent"]:
                run.status = run.resume["previous"]
                run.complete = True
                run.resume = None
                save(path, run)
                store.unpin(run.id)
                return
            if run.status == "QUEUED" and run.cancel:
                run.status = "CANCELLED"
                if run.import_state == "pending":
                    run.import_state = "skipped"
                run.complete = True
                save(path, run)
                if run.scheduler_root:
                    host_scheduler.release(settings, run.id, run.environment, run.scheduler_root)
                store.unpin(run.id)
                return
            pinned = store.pinned(run.id)
            if not pinned or pinned.digest != run.environment or run.protocol != PROTOCOL:
                raise ValueError("Missing matching runtime pin.")
            env = runtime_environment(
                settings.data_dir, store.prefix(run.environment), run.environment
            )
        except BlockingIOError:
            raise
        except (HostError, OSError, HTTPException, ValueError, RuntimeError):
            # A restored journal may outlive the installation. Preserve the last
            # producer state and pending marker for reconciliation, never resubmit.
            if (
                not run.complete
                and run.status != "REVIEWED"
                and run.error != "pinned_environment_unavailable"
            ):
                run.error = "pinned_environment_unavailable"
                save(path, run)
            return
        try:
            profile = run.compute
            first = run.status == "QUEUED"
            scheduled = isinstance(profile, SlurmProfile)
            if not run.job and not run.cancel and (first or not scheduled):
                validate_compute(settings, profile)
            if isinstance(profile, SlurmProfile):
                env = host_scheduler.recover(settings, env, profile)
                if run.scheduler_root != _fingerprint(str(env.root)):
                    raise HostError("scheduler_workspace_changed")
                if first:
                    host_scheduler.verify(profile, run.snapshot["compute"])
                    if not env.scheduler or profile.partition not in env.scheduler.probe(settings):
                        raise HostError("partition_unavailable")
            elif profile is not None:
                env = replace(env, threads=profile.cpus)
            with HostSession(env, timeout=60) as host:
                if scheduled:
                    host_scheduler.require_capabilities(host)
                if run.resume:
                    from .host_pipeline_execution import resume_attempt

                    resume_attempt(settings, path, run, host)
                if first:
                    # Persist the intent only after a successful handshake. Before this
                    # point connection failures are safe to retry without lookup.
                    run.status = "DISPATCHING"
                    save(path, run)
                if not run.job:
                    receipt = _receipt(
                        host,
                        run,
                        lookup_only=(scheduled or "pipeline" in run.snapshot) and not first,
                    )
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
                    cancel=run.cancel and run.status not in {"COMPLETED", "FAILED", "CANCELLED"},
                    remaining_bytes=settings.max_archive_uncompressed_bytes,
                    log_offsets=run.log_offsets,
                    slurm=scheduled,
                )
                if "pipeline" in run.snapshot:
                    from .host_pipeline_execution import retain

                    retain(
                        host,
                        run,
                        LocalArtifactStore(settings.data_dir / "host-results"),
                        settings.max_archive_uncompressed_bytes,
                        report,
                    )
                run.monitor = report.get("monitor")
                run.status = report["status"]
                run.logs = report["logs"] or run.logs
                run.log_offsets = report.get("log_offsets", run.log_offsets)
                # A retry may fail earlier. Preserve every verified prefix of
                # an immutable manifest without mixing conflicting versions.
                rows = report["rows"]
                if run.rows and rows[: len(run.rows)] != run.rows:
                    if report["complete"] or rows != run.rows[: len(rows)]:
                        raise HostError("changed_result_manifest")
                else:
                    run.rows = rows
                run.complete = report["complete"]
                run.error = report["error"]
        except HostError as exc:
            run.error = exc.code
            if not run.job and run.status != "QUEUED":
                if not run.cancel and exc.code in {
                    "stale_review",
                    "unknown_review",
                    "stale_editor",
                    "expired_editor",
                    "unknown_editor",
                    "editor_required",
                    "stale_descriptor",
                    "local_not_ready",
                    "planning_not_ready",
                    "login_not_ready",
                    "unsupported_worker",
                    "incompatible_pack",
                    "incompatible_engine",
                    "invalid_pack",
                    "invalid_pin",
                }:
                    run.status = "REJECTED"
                    run.complete = True
                else:
                    run.status = "UNCERTAIN"
        save(path, run)
        if run.retention_paused:
            path.with_suffix(".pending").unlink(missing_ok=True)
        if run.complete:
            _finish_import(settings, path, run, factory, recovery=False)
            if run.scheduler_root:
                host_scheduler.release(settings, run.id, run.environment, run.scheduler_root)
            store.unpin(run.id)
