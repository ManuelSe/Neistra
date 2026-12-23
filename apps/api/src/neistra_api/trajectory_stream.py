"""Serialized access to one live recording, independent of project edit history."""

import json
import struct
import time
from collections.abc import Callable
from threading import BoundedSemaphore, Lock

import anyio
import numpy as np
from fastapi import APIRouter, HTTPException, Request, Response
from neistra_core.trajectory.reader import RecordedFrame, TrajectoryReader
from neistra_core.trajectory.transforms import DisplaySettings, DisplayTransform
from numpy.typing import NDArray
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from .models import StructureEntry
from .settings import Settings
from .trajectory_store import TrajectoryStore
from .trajectory_types import TrajectoryDescriptor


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
) -> bytes:
    info = json.dumps(
        dict(
            index=frame.index,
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
        self.store = TrajectoryStore(settings)
        self.factory = factory
        self.transform: DisplayTransform | None = None
        self.reader: TrajectoryReader | None = None
        self.active: TrajectoryDescriptor | None = None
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
        display: DisplaySettings | None = None,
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
                source = binding.segments[0]
                if topology != binding.topology.id or segment != source.id:
                    raise _error(409, "Recording changed. Refresh the project.")
                if not 0 <= index < binding.frame_count:
                    raise _error(416, "Frame outside recorded range.")
                try:
                    access = "active"
                    if self.active != binding or not self.reader:
                        self._reset()
                        self.reader, warm = self.store.open_reader(
                            binding.topology, source, progress
                        )
                        if (
                            len(self.reader.index.offsets) != binding.frame_count
                            or self.reader.topology.atom_count != binding.atom_count
                        ):
                            raise ValueError("Recording size changed. Locate the original files.")
                        self.active = binding
                        access = "warm" if warm else "cold"
                    else:
                        self.store.resolve(binding.topology)
                        self.store.resolve(source)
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
                    if display is None:
                        frame = self.reader.read(index)
                    else:
                        display.validate_for(binding.atom_count, binding.frame_count)
                        if self.transform is None:
                            self.transform = DisplayTransform(self.reader)
                        frame, origin = self.transform.sample(
                            index, display, lambda: progress(0, 1)
                        )
                    self.store.resolve(binding.topology)
                    self.store.resolve(source)
                    if self._binding(project, entry) != binding:
                        raise _error(409, "Recording changed. Refresh the project.")
                    self.touched = time.monotonic()
                    return _packet(frame, topology, segment, access, origin)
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
            display: DisplaySettings,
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
