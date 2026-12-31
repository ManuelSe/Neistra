"""Project-scoped pairing, validation and atomic publication of simulation sources."""

from __future__ import annotations

import io
import re
import time
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from threading import Event, Lock
from typing import BinaryIO, Literal, cast

import anyio
from fastapi import APIRouter, HTTPException, Request
from neistra_core.artifacts import LocalArtifactStore
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.trajectory.connectivity import ConnectivityOptions
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import event, select
from sqlalchemy.orm import Session, sessionmaker
from starlette.requests import ClientDisconnect
from uuid6 import uuid7

from neistra_api.import_export import ArtifactService
from neistra_api.models import CommandRecord, Project, StructureEntry
from neistra_api.project_service import ProjectService, RevisionConflictError
from neistra_api.schemas import ProjectRead
from neistra_api.settings import Settings
from neistra_api.trajectory_connectivity import preview, saved_frame, saved_options
from neistra_api.trajectory_folders import link_available, registry
from neistra_api.trajectory_presentation import register_presentation
from neistra_api.trajectory_publication import inspect_segments, publish, validate_recording
from neistra_api.trajectory_snapshot import register_snapshot
from neistra_api.trajectory_store import TrajectoryStore
from neistra_api.trajectory_stream import FrameStream
from neistra_api.trajectory_types import TrajectoryDescriptor, TrajectorySource


def recover_sources(settings: Settings, factory: sessionmaker[Session]) -> None:
    """Reclaim only interrupted publications, preserving saved and undoable references."""
    pending = settings.data_dir / "trajectories" / "pending"
    if not pending.is_dir() or not any(pending.iterdir()):
        return
    TrajectoryStore(settings).recover_interrupted(lambda: _reachable(factory))


def _reachable(factory: sessionmaker[Session]) -> set[str]:
    retained: set[str] = set()

    def keep(raw: object) -> None:
        if raw is not None:
            retained.update(s.id for s in TrajectoryDescriptor.model_validate(raw).sources)

    with factory() as session:
        for item in session.scalars(select(StructureEntry.trajectory)):
            keep(item)
        for checkpoint in session.scalars(select(Project.checkpoint_state)):
            for entry in checkpoint.get("entries", []):
                keep(entry.get("trajectory"))
        for forward, inverse in session.execute(
            select(CommandRecord.forward_actions, CommandRecord.inverse_actions)
        ):
            for action in (*forward, *inverse):
                if action.get("kind") == "entry.create":
                    keep(action["entry"].get("trajectory"))
                elif action.get("kind") == "trajectory.relink":
                    keep(action["trajectory"])
    return retained


class PairRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_revision: int = Field(ge=0)
    entry_id: str | None = None


class ResultPair(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_revision: int = Field(ge=0)
    run_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    index: int = Field(ge=0)


class SegmentOrder(BaseModel):
    model_config = ConfigDict(extra="forbid")
    connectivity: ConnectivityOptions | None = None
    segments: list[str] = Field(min_length=1, max_length=1024)


class Confirmation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    confirm_order: bool


def segment_role(index: int) -> str:
    return "segment" if not index else f"segment{index + 1}"


def check_role(role: str) -> None:
    if role in ("topology", "segment"):
        return
    if not re.fullmatch(r"segment[1-9][0-9]{0,3}", role) or not 2 <= int(role[7:]) <= 1024:
        raise _error(422, "Invalid segment slot.")


class LinkRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    root: str | None = Field(default=None, pattern="^[a-f0-9]{64}$")
    mode: Literal["link", "copy"] = "link"
    relative: str = Field(min_length=1, max_length=4096)


class DraftRead(BaseModel):
    id: str
    link_available: bool
    sources: dict[str, TrajectorySource]
    done: int
    total: int
    preview: TrajectoryDescriptor | None
    connectivity: dict[str, object] | None


@dataclass
class Draft:
    project: str
    request: PairRequest
    store: TrajectoryStore
    previous: TrajectoryDescriptor | None
    sources: dict[str, TrajectorySource]
    id: str = field(default_factory=lambda: str(uuid7()))
    busy: Lock = field(default_factory=Lock)
    cancelled: Event = field(default_factory=Event)
    committing: bool = False
    touched: float = field(default_factory=time.monotonic)
    progress: tuple[int, int] = (0, 0)
    result_pair: bool = False
    preview: TrajectoryDescriptor | None = None
    structure: NormalizedStructureV1 | None = None

    def report(self, done: int, total: int) -> None:
        self.progress = (done, total)
        if self.cancelled.is_set():
            raise InterruptedError

    def release(self, source: TrajectorySource, committed: bool = False) -> None:
        if self.previous and source in self.previous.sources:
            return
        if committed:
            self.store.publish(source)
        else:
            self.store.discard(source)

    def replace(self, role: str, source: TrajectorySource) -> None:
        old = self.sources.get(role)
        if old:
            self.release(old)
        self.sources[role] = source
        self.preview = self.structure = None


class _RequestStream:
    """Read ASGI chunks on demand from an AnyIO worker, with backpressure."""

    def __init__(self, chunks: AsyncIterator[bytes]):
        self.chunks = chunks
        self.pending = memoryview(b"")

    async def _next(self) -> bytes:
        return await anext(self.chunks, b"")

    def read(self, size: int) -> bytes:
        if size < 1:
            raise ValueError("Expected a bounded copy buffer")
        if not self.pending:
            self.pending = memoryview(anyio.from_thread.run(self._next))
        part = self.pending[:size]
        self.pending = self.pending[size:]
        return part.tobytes()


def _error(status: int, message: str) -> HTTPException:
    return HTTPException(status, detail={"code": "trajectory_source", "message": message})


def trajectory_router(
    settings: Settings, factory: sessionmaker[Session]
) -> tuple[APIRouter, Callable[[bool], None]]:
    router = APIRouter(prefix="/api/v1/projects/{project_id}/trajectories")
    stream = FrameStream(settings, factory)
    stream.register(router)
    register_presentation(router, factory)
    register_snapshot(router, factory, settings)
    drafts: dict[str, Draft] = {}
    guard = Lock()

    def view(draft: Draft) -> DraftRead:
        done, total = draft.progress
        return DraftRead(
            id=draft.id,
            link_available=link_available(settings),
            sources=draft.sources.copy(),
            done=done,
            total=total,
            preview=draft.preview,
            connectivity=preview(draft.structure),
        )

    def lookup(project_id: str, draft_id: str) -> Draft:
        draft = drafts.get(draft_id)
        if not draft or draft.project != project_id:
            raise _error(404, "Trajectory pairing expired. Choose the files again.")
        return draft

    def remove(draft: Draft, committed: bool = False) -> None:
        with guard:
            if drafts.pop(draft.id, None) is None:
                return
        for source in draft.sources.values():
            draft.release(
                source, committed and draft.preview is not None and source in draft.preview.sources
            )

    @contextmanager
    def working(project_id: str, draft_id: str) -> Iterator[Draft]:
        draft = lookup(project_id, draft_id)
        if not draft.busy.acquire(blocking=False):
            raise _error(409, "Another file operation is running.")
        try:
            draft.report(0, 0)
            yield draft
        except (InterruptedError, ClientDisconnect) as exc:
            draft.cancelled.set()
            raise _error(499, "Trajectory operation cancelled.") from exc
        except (RevisionConflictError, LookupError) as exc:
            raise _error(409, "Project changed. Refresh before importing.") from exc
        except ValueError as exc:
            raise _error(422, str(exc)) from exc
        except OSError as exc:
            raise _error(
                422, "Cannot read or store the source. Check permissions and space."
            ) from exc
        finally:
            draft.committing = False
            draft.touched = time.monotonic()
            if draft.cancelled.is_set():
                remove(draft)
            draft.busy.release()

    def cleanup(all_drafts: bool = False) -> None:
        stream.expire(all_drafts)
        with guard:
            candidates = list(drafts.values())
        for old in candidates:
            if old.busy.acquire(blocking=False):
                try:
                    if all_drafts or time.monotonic() - old.touched > 1800:
                        old.cancelled.set()
                        remove(old)
                finally:
                    old.busy.release()

    @router.post("/drafts")
    def start(project_id: str, payload: PairRequest) -> DraftRead:
        previous = None
        sources = {}
        with factory() as session:
            project = session.get(Project, project_id)
            if not project:
                raise _error(404, "Project unavailable.")
            if project.revision != payload.expected_revision:
                raise _error(409, "Project changed. Refresh before importing.")
            if payload.entry_id:
                entry = session.get(StructureEntry, payload.entry_id)
                if not entry or entry.project_id != project_id or not entry.trajectory:
                    raise _error(404, "Trajectory unavailable.")
                previous = TrajectoryDescriptor.model_validate(entry.trajectory)
                sources = {
                    "topology": previous.topology,
                    **{segment_role(i): source for i, source in enumerate(previous.segments)},
                }
        draft = Draft(project_id, payload, TrajectoryStore(settings), previous, sources)
        cleanup()
        with guard:
            if len(drafts) >= 8:
                raise _error(429, "Finish an active trajectory import first.")
            drafts[draft.id] = draft
        return view(draft)

    @router.post("/drafts/from-result")
    def from_result(project_id: str, payload: ResultPair) -> DraftRead:
        from .host_adapter import HostError
        from .host_runs import path_for, read
        from .host_trajectory_map import resolve_pair

        initial = start(project_id, PairRequest(expected_revision=payload.expected_revision))
        draft = lookup(project_id, initial.id)
        try:
            with working(project_id, initial.id):
                run = read(path_for(settings, project_id, payload.run_id))
                if (
                    run.project_id != project_id
                    or not run.complete
                    or run.status != "COMPLETED"
                    or run.error
                ):
                    raise HostError("incomplete_trajectory_run")
                pair = resolve_pair(settings, run, payload.index)
                for role, name, content in (
                    ("topology", "topology" + pair.topology_suffix, pair.topology),
                    ("segment", "trajectory-" + run.id[:8] + pair.suffix, pair.segment),
                ):
                    draft.replace(
                        role,
                        draft.store.copy(io.BytesIO(content), name, len(content), draft.report),
                    )
                draft.result_pair = True
            return validate(project_id, initial.id)
        except HostError as exc:
            remove(draft)
            raise _error(422, exc.code.replace("_", " ").capitalize() + ".") from None
        except BaseException:
            remove(draft)
            raise

    @router.get("/drafts/{draft_id}")
    def status(project_id: str, draft_id: str) -> DraftRead:
        return view(lookup(project_id, draft_id))

    @router.delete("/drafts/{draft_id}")
    def cancel(project_id: str, draft_id: str) -> dict[str, bool]:
        draft = lookup(project_id, draft_id)
        with guard:
            if draft.committing:
                raise _error(409, "Publication already started. Refresh the project.")
            draft.cancelled.set()
        if draft.busy.acquire(blocking=False):
            try:
                remove(draft)
            finally:
                draft.busy.release()
        return {"cancelled": True}

    @router.post("/drafts/{draft_id}/link/{role}")
    def link(project_id: str, draft_id: str, role: str, payload: LinkRequest) -> DraftRead:
        with working(project_id, draft_id) as draft:
            if draft.result_pair:
                raise _error(409, "Verified result pairs cannot be replaced.")
            check_role(role)
            stage = draft.store.link if payload.mode == "link" else draft.store.copy_local
            draft.replace(role, stage(payload.relative, draft.report, root_id=payload.root))
            return view(draft)

    @router.put("/drafts/{draft_id}/copy/{role}")
    def copy(
        project_id: str,
        draft_id: str,
        role: str,
        name: str,
        request: Request,
    ) -> DraftRead:
        with working(project_id, draft_id) as draft:
            if draft.result_pair:
                raise _error(409, "Verified result pairs cannot be replaced.")
            check_role(role)
            size = int(request.headers.get("content-length", "0"))
            stream = _RequestStream(request.stream())
            draft.replace(role, draft.store.copy(cast(BinaryIO, stream), name, size, draft.report))
            return view(draft)

    @router.post("/drafts/{draft_id}/validate")
    def validate(project_id: str, draft_id: str, order: SegmentOrder | None = None) -> DraftRead:
        with working(project_id, draft_id) as draft:
            draft.preview = draft.structure = None
            roles = (
                order.segments
                if order
                else (
                    [segment_role(i) for i in range(len(draft.previous.segments))]
                    if draft.previous
                    else ["segment"]
                )
            )
            if (
                len(set(roles)) != len(roles)
                or "topology" in roles
                or not {"topology", *roles} <= draft.sources.keys()
            ):
                raise _error(422, "Choose a topology and an ordered list of trajectory files.")
            options = order.connectivity if order else None
            if draft.request.entry_id:
                options = saved_options(
                    saved_frame(factory, settings, project_id, draft.request.entry_id)
                )
            elif options is None:
                try:
                    options = ConnectivityOptions(infer=registry(settings).infer)
                except ValueError:
                    # Preserve uploads if installation preferences need repair.
                    options = ConnectivityOptions(infer=False)
            descriptor, structure = inspect_segments(
                draft.store,
                draft.sources["topology"],
                tuple(draft.sources[r] for r in roles),
                draft.report,
                options,
            )
            if draft.previous and not draft.previous.same_recording(descriptor):
                raise _error(422, "Source content changed. Import as a new trajectory.")
            draft.preview = descriptor
            draft.structure = structure
            return view(draft)

    @router.post("/drafts/{draft_id}/commit")
    def commit(
        project_id: str, draft_id: str, confirmation: Confirmation | None = None
    ) -> ProjectRead:
        with working(project_id, draft_id) as draft, factory() as session:
            if draft.preview is None or draft.structure is None:
                raise _error(422, "Validate this file pair before importing.")
            if (draft.result_pair or draft.preview.seams) and not (
                confirmation and confirmation.confirm_order
            ):
                raise _error(422, "Confirm the simulation, particle order and segment boundaries.")
            for source in draft.preview.sources:
                draft.store.resolve(source)
            with guard:
                draft.report(1, 1)
                draft.committing = True
            revision = draft.request.expected_revision
            event.listen(
                session, "after_commit", lambda _: remove(draft, committed=True), once=True
            )
            if draft.request.entry_id:
                entry = session.get(StructureEntry, draft.request.entry_id)
                if not entry or entry.project_id != project_id or not entry.current_artifact_id:
                    raise _error(409, "The selected entry is no longer available.")
                artifacts = ArtifactService(session, LocalArtifactStore(settings.data_dir))
                validate_recording(
                    artifacts.load_normalized(entry.current_artifact_id), draft.structure
                )
                result = ProjectService(session).relink_trajectory(
                    project_id, draft.request.entry_id, revision, draft.preview
                )
            else:
                result = publish(
                    session, settings, project_id, revision, draft.preview, draft.structure
                )
            return result

    return router, cleanup
