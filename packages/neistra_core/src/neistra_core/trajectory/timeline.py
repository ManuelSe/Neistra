"""Ordered fixed-topology segments with unmodified local clocks and one active codec."""

from bisect import bisect_right
from dataclasses import replace
from itertools import accumulate, pairwise
from pathlib import Path
from typing import Literal, Self

import numpy as np

from .framing import MAX_FRAMES, FrameIndex
from .reader import RecordedFrame, TrajectoryReader
from .topology import TrajectoryTopology

Seam = Literal["continuous", "gap", "overlap", "restart", "uncertain"]


def _seam(left: FrameIndex, right: FrameIndex) -> Seam:
    """Require compatible local cadence on both clocks before joining a display span."""
    if (
        left.timing != right.timing
        or left.timing == "unknown"
        or left.steps is None
        or right.steps is None
        or left.times_ps is None
        or right.times_ps is None
        or min(len(left.offsets), len(right.offsets)) < 2
    ):
        return "uncertain"
    steps = [int(x) for x in (*left.steps[-2:], *right.steps[:2])]
    times = [float(x) for x in (*left.times_ps[-2:], *right.times_ps[:2])]
    before, across, after = [b - a for a, b in pairwise(steps)]
    dt, elapsed, next_dt = [b - a for a, b in pairwise(times)]
    if across < 0 or elapsed < 0:
        return "restart"
    if not across or not elapsed:
        return "overlap"
    if before <= 0 or before != after or dt <= 0 or next_dt <= 0:
        return "uncertain"
    # XTC timestamps have float32 precision. Account for subtraction on both
    # sides but refuse to infer cadence when rounding exceeds 1% of a period.
    tolerance = 1e-6 * dt
    if left.timing == "recorded":
        tolerance = max(tolerance, 4 * float(np.finfo(np.float32).eps) * max(map(abs, times)))
    if tolerance > 0.01 * dt or abs(dt - next_dt) > tolerance:
        return "uncertain"
    if across == before and abs(elapsed - dt) <= tolerance:
        return "continuous"
    if across > before and elapsed > dt + tolerance:
        return "gap"
    if across < before and elapsed < dt - tolerance:
        return "overlap"
    return "uncertain"


def _aggregate(indices: tuple[FrameIndex, ...]) -> FrameIndex:
    """Offsets stay relative to each file. Never synthesize absent times or steps."""
    if len(indices) == 1:
        return indices[0]
    times = [index.times_ps for index in indices if index.times_ps is not None]
    steps = [index.steps for index in indices if index.steps is not None]
    warnings = dict.fromkeys(w for index in indices for w in index.warnings)
    mixed = len({index.timing for index in indices}) > 1
    if mixed:
        warnings["Segments use different timing conventions. Verify times before analysis."] = None
    return FrameIndex(
        offsets=np.concatenate([index.offsets for index in indices]),
        times_ps=np.concatenate(times) if len(times) == len(indices) else None,
        steps=np.concatenate(steps) if len(steps) == len(indices) else None,
        warnings=tuple(warnings),
        timing="unknown" if mixed else indices[0].timing,
    )


class TimelineReader:
    """Take prevalidated per-file indexes scanned with the same topology atom count."""

    def __init__(self, topology: TrajectoryTopology, parts: list[tuple[Path, FrameIndex]]):
        self.topology = topology
        self._paths = tuple(path for path, _ in parts)
        self.indices = tuple(index for _, index in parts)
        counts = [len(index.offsets) for index in self.indices]
        if not counts or not all(counts):
            raise ValueError("Expected at least one nonempty trajectory segment.")
        if sum(counts) > MAX_FRAMES:
            raise ValueError(f"Timeline exceeds the index limit of {MAX_FRAMES} frames.")
        self.segment_frames = tuple(counts)
        self._starts = tuple(accumulate(counts, initial=0))[:-1]
        self.index = _aggregate(self.indices)
        self.warnings = (*topology.warnings, *self.index.warnings)
        self.seams = tuple(_seam(a, b) for a, b in pairwise(self.indices))
        self.boundaries = tuple(
            self._starts[i] for i, seam in enumerate(self.seams, 1) if seam != "continuous"
        )
        self._active: TrajectoryReader | None = None
        self._segment = -1
        self._closed = False

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *args: object) -> None:
        self.close()

    def _retire(self) -> None:
        if self._active is not None:
            self._active.close()
            self._active = None

    def close(self) -> None:
        self._closed = True
        self._retire()

    def locate(self, frame: int) -> tuple[int, int]:
        """Map the global sample to zero-based segment and source frame."""
        if not 0 <= frame < len(self.index.offsets):
            raise IndexError("Frame outside recorded range")
        segment = bisect_right(self._starts, frame) - 1
        return segment, frame - self._starts[segment]

    def read(self, frame: int) -> RecordedFrame:
        if self._closed:
            raise ValueError("Trajectory reader is closed")
        segment, local = self.locate(frame)
        if self._active is None or self._segment != segment:
            self._retire()
            self._active = TrajectoryReader(
                self._paths[segment], self.topology, self.indices[segment]
            )
            self._segment = segment
        try:
            return replace(self._active.read(local), index=frame)
        except ValueError as exc:
            self._retire()
            raise ValueError(f"Segment {segment + 1}, timeline frame {frame + 1}: {exc}") from exc
