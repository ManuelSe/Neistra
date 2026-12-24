"""Serialized access to one live recording, independent of project edit history."""

import json
import struct
import time
from collections.abc import Callable
from threading import BoundedSemaphore, Lock

import anyio
import numpy as np
from fastapi import APIRouter, HTTPException, Request, Response
from neistra_core.trajectory.averaging import averaged
from neistra_core.trajectory.reader import FrameReader, RecordedFrame
from neistra_core.trajectory.timeline import TimelineReader
from neistra_core.trajectory.transforms import DisplaySettings, DisplayTransform
from numpy.typing import NDArray
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from .models import StructureEntry
from .settings import Settings
from .trajectory_connectivity import reviewed_graph, saved_frame
from .trajectory_store import TrajectoryStore
from .trajectory_types import TrajectoryDescriptor


class DisplayRequest(DisplaySettings):
    window: int = Field(default=1, ge=1, le=33, strict=True)
    start: int = Field(default=0, ge=0, strict=True)
    end: int | None = Field(default=None, ge=0, strict=True)


def _error(status: int, message: str) -> HTTPException:
    return HTTPException(status, detail={"code": "trajectory_frame", "message": message})


def nearest_time(times: NDArray[np.float64] | None, target: float) -> int:
    """Use original timestamps. Equal distances select the earlier sample."""
    if (
        times is None
        or not len(times)
        or not np.isfinite(times).all()
        or np.any(times[1:] <= times[:-1])
    ):
        raise ValueError("Time navigation requires strictly increasing timestamps.")
    if not times[0] <= target <= times[-1]:
        raise ValueError(f"Choose a time from {times[0]} to {times[-1]} ps.")
    index = int(np.searchsorted(times, target))
    if index and target - times[index - 1] <= times[index] - target:
        return index - 1
    return index


def _packet(
    frame: RecordedFrame,
    topology: str,
    segment: str,
    access: str,
    origin: NDArray[np.float64] | None = None,
    effective: int = 1,
    local: int | None = None,
    timing: str = "unknown",
) -> bytes:
    info = json.dumps(
        dict(
            index=frame.index,
            local=local,
            timing=timing,
            effective=effective,
            origin=None if origin is None else origin.tolist(),
            topology=topology,
            segment=segment,
            access=access,
            step=frame.step,
            time_ps=frame.time_ps,
            warnings=frame.warnings,
            box=None if frame.box is None else frame.box.ravel().tolist(),
        ),
        allow_nan=False,
        separators=(",", ":"),
    ).encode()
    info += b" " * (-len(info) % 4)
    return b"".join((struct.pack("<I", len(info)), info, memoryview(frame.xyz).cast("B")))


class FrameStream:
    def __init__(self, settings: Settings, factory: sessionmaker[Session]) -> None:
        self.settings = settings
        self.store = TrajectoryStore(settings)
        self.factory = factory
        self.transform: DisplayTransform | None = None
        self.reader: FrameReader | None = None
        self.active: tuple[str, str, TrajectoryDescriptor] | None = None
        self.touched = 0.0
        self.lock = Lock()
        self.slots = BoundedSemaphore(8)

    def _reset(self) -> None:
        if self.reader:
            self.reader.close()
        self.reader = self.active = self.transform = None

    def expire(self, shutdown: bool) -> None:
        if self.lock.acquire(blocking=shutdown):
            try:
                if shutdown or time.monotonic() - self.touched > 120:
                    self._reset()
            finally:
                self.lock.release()

    def _binding(self, project: str, entry: str) -> TrajectoryDescriptor:
        # Avoid fetching the full atom list or holding a transaction across decoding.
        with self.factory() as session:
            raw = session.scalar(
                select(StructureEntry.trajectory).where(
                    StructureEntry.id == entry, StructureEntry.project_id == project
                )
            )
        if not raw:
            raise _error(404, "Trajectory unavailable. Refresh the project.")
        return TrajectoryDescriptor.model_validate(raw)

    def fetch(
        self,
        project: str,
        entry: str,
        index: int,
        topology: str,
        segment: str,
        disconnected: Callable[[], bool],
        time_ps: float | None = None,
        display: DisplayRequest | None = None,
    ) -> bytes:
        if not self.slots.acquire(blocking=False):
            raise _error(429, "Trajectory busy. Retry this frame.")

        last_check = 0.0

        def progress(done: int, total: int) -> None:
            nonlocal last_check
            now = time.monotonic()
            if now - last_check >= 0.1 or done == total:
                last_check = now
                if disconnected():
                    raise _error(499, "Seek cancelled.")

        try:
            with self.lock:
                progress(0, 1)
                binding = self._binding(project, entry)
                if topology != binding.topology.id or segment != binding.binding:
                    raise _error(409, "Recording changed. Refresh the project.")
                if not 0 <= index < binding.frame_count:
                    raise _error(416, "Frame outside recorded range.")
                try:
                    ordinal, local = binding.locate(index)
                    source = binding.segments[ordinal]
                    # A fit reference, mean or replay anchor can involve other files.
                    inputs = binding.segments if display or time_ps is not None else (source,)
                    access = "active"
                    # An archive can share source IDs across entries whose reviewed
                    # graphs differ. A transform belongs to just one of those entries.
                    owner = (project, entry, binding)
                    if self.active != owner or not self.reader:
                        self._reset()
                        if binding.seams:
                            timeline, warm = self.store.open_timeline(
                                binding.topology, binding.segments, progress
                            )
                            self.reader = timeline
                            if (
                                timeline.seams != binding.seams
                                or timeline.segment_frames != binding.segment_frames
                            ):
                                raise ValueError(
                                    "Segment boundaries changed. Verify the recording."
                                )
                        else:
                            self.reader, warm = self.store.open_reader(
                                binding.topology, source, progress
                            )
                        if (
                            len(self.reader.index.offsets) != binding.frame_count
                            or self.reader.topology.atom_count != binding.atom_count
                        ):
                            raise ValueError("Recording size changed. Locate the original files.")
                        self.active = owner
                        access = "warm" if warm else "cold"
                    else:
                        self.store.resolve(binding.topology)
                        for item in inputs:
                            self.store.resolve(item)
                    if time_ps is not None:
                        if binding.duration_ps is None:
                            raise _error(422, "Time navigation is unavailable for this recording.")
                        try:
                            target = nearest_time(self.reader.index.times_ps, time_ps)
                        except ValueError as exc:
                            raise _error(422, str(exc)) from exc
                        self.touched = time.monotonic()
                        return json.dumps({"index": target}).encode()
                    origin = None
                    effective = 1
                    if display is None:
                        frame = self.reader.read(index)
                    else:
                        display.validate_for(binding.atom_count, binding.frame_count)
                        if self.transform is None:
                            if binding.topology.suffix == ".pdb":
                                self.reader.topology = reviewed_graph(
                                    self.reader.topology,
                                    saved_frame(self.factory, self.settings, project, entry),
                                )
                            self.transform = DisplayTransform(self.reader, binding.boundaries)
                        end = binding.frame_count - 1 if display.end is None else display.end
                        if (
                            display.window % 2 == 0
                            or not display.start <= end < binding.frame_count
                        ):
                            raise ValueError("Check the odd window and playback bounds.")
                        frame, origin, effective = averaged(
                            self.transform,
                            index,
                            display,
                            display.window,
                            display.start,
                            end,
                            lambda: progress(0, 1),
                        )
                    self.store.resolve(binding.topology)
                    for item in inputs:
                        self.store.resolve(item)
                    if self._binding(project, entry) != binding:
                        raise _error(409, "Recording changed. Refresh the project.")
                    self.touched = time.monotonic()
                    clock = (
                        self.reader.indices[ordinal]
                        if isinstance(self.reader, TimelineReader)
                        else self.reader.index
                    )
                    return _packet(
                        frame, topology, source.id, access, origin, effective, local, clock.timing
                    )
                except BaseException:
                    self._reset()
                    raise
        except ValueError as exc:
            raise _error(422, str(exc)) from exc
        except OSError as exc:
            raise _error(422, "Cannot open recording. Check storage and retry.") from exc
        finally:
            self.slots.release()

    def register(self, router: APIRouter) -> None:
        @router.get("/{entry_id}/time")
        def at_time(
            request: Request,
            project_id: str,
            entry_id: str,
            topology: str,
            segment: str,
            time_ps: float,
        ) -> Response:
            body = self.fetch(
                project_id,
                entry_id,
                0,
                topology,
                segment,
                lambda: anyio.from_thread.run(request.is_disconnected),
                time_ps,
            )
            return Response(
                body, media_type="application/json", headers={"Cache-Control": "no-store"}
            )

        @router.post("/{entry_id}/frames/{index}/display")
        def transformed(
            request: Request,
            project_id: str,
            entry_id: str,
            index: int,
            topology: str,
            segment: str,
            display: DisplayRequest,
        ) -> Response:
            body = self.fetch(
                project_id,
                entry_id,
                index,
                topology,
                segment,
                lambda: anyio.from_thread.run(request.is_disconnected),
                display=display,
            )
            return Response(
                body, media_type="application/octet-stream", headers={"Cache-Control": "no-store"}
            )

        @router.get("/{entry_id}/frames/{index}")
        def read(
            request: Request,
            project_id: str,
            entry_id: str,
            index: int,
            topology: str,
            segment: str,
        ) -> Response:
            body = self.fetch(
                project_id,
                entry_id,
                index,
                topology,
                segment,
                lambda: anyio.from_thread.run(request.is_disconnected),
            )
            return Response(
                body,
                media_type="application/octet-stream",
                headers={
                    "Cache-Control": "no-store",
                },
            )
