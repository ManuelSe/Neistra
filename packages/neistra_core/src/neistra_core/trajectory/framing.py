"""Validate trajectory record boundaries without materializing coordinate arrays.

This checks framing, not compressed bitstreams or decoded coordinates. Keep
the native decoder isolated and validate each decoded frame before publishing it.
"""

import math
import os
import struct
from array import array
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Literal

import numpy as np
from numpy.typing import NDArray

Progress = Callable[[int, int], None]
# Three eight-byte columns per sample, at most 96 MiB of index data.
MAX_FRAMES = 4_194_304
_XTC_HEADER = struct.Struct(">iiif9fi")
_XTC_PACKED = struct.Struct(">f8i")
_DCD_HEADER = struct.Struct("<i4s9if11i")
_AKMA_PS = 0.04888821


@dataclass(frozen=True)
class FrameIndex:
    offsets: NDArray[np.int64]
    times_ps: NDArray[np.float64] | None
    steps: NDArray[np.int64] | None
    warnings: tuple[str, ...]
    timing: Literal["recorded", "inferred", "unknown"]
    dcd_periodic: bool = False
    dcd_openmm: bool = False


def _exact(file: BinaryIO, count: int) -> bytes:
    data = file.read(count)
    if len(data) != count:
        raise ValueError(f"Truncated trajectory at byte {file.tell()}. Check the source file.")
    return data


def _xtc(file: BinaryIO, size: int, atoms: int, progress: Progress | None) -> FrameIndex:
    offsets = array("q")
    times = array("d")
    steps = array("q")
    monotonic = True
    while file.tell() < size:
        pos = file.tell()
        if len(offsets) >= MAX_FRAMES:
            raise ValueError(f"Trajectory exceeds the index limit of {MAX_FRAMES} frames.")
        magic, count, step, time, *box, repeated = _XTC_HEADER.unpack(
            _exact(file, _XTC_HEADER.size)
        )
        if magic != 1995:
            raise ValueError(f"Invalid XTC frame signature at byte {pos}.")
        if count != atoms or repeated != atoms:
            raise ValueError(
                f"XTC atom count {count}/{repeated} at byte {pos} does not match "
                f"the topology ({atoms}). Check the file pair and particle order."
            )
        if not math.isfinite(time) or not all(map(math.isfinite, box)):
            raise ValueError(f"Non-finite XTC time or box at byte {pos}.")
        if count <= 9:
            length = 12 * count
        else:
            precision, *bounds, small, length = _XTC_PACKED.unpack(_exact(file, _XTC_PACKED.size))
            # The selected codec's integer table has indices 9..72 and also
            # looks ahead by eight slots when initializing a compressed frame.
            if not math.isfinite(precision) or precision <= 0 or not 9 <= small <= 64:
                raise ValueError(f"Invalid or unsupported XTC compression settings at byte {pos}.")
            if any(not 0 <= bounds[i + 3] - bounds[i] < 2**31 - 1 for i in range(3)):
                raise ValueError(f"Invalid XTC coordinate bounds at byte {pos}.")
            # Native scratch allocation reserves three 32-bit words for state.
            if not 0 < length <= 4 * (int(3 * count * 1.2) - 3):
                raise ValueError(f"Invalid XTC compressed record length at byte {pos}.")
            length = (length + 3) & ~3
        if file.tell() + length > size:
            raise ValueError(f"Truncated XTC coordinates at byte {pos}.")
        file.seek(length, os.SEEK_CUR)
        if times and time <= times[-1]:
            monotonic = False
        offsets.append(pos)
        times.append(time)
        steps.append(step)
        if progress:
            progress(file.tell(), size)
    return FrameIndex(
        offsets=np.frombuffer(offsets, dtype=np.int64),
        times_ps=np.frombuffer(times, dtype=np.float64),
        steps=np.frombuffer(steps, dtype=np.int64),
        warnings=()
        if monotonic
        else (
            "XTC times repeat or decrease. Navigate by frame until discontinuities are resolved.",
        ),
        timing="recorded",
    )


def _dcd(file: BinaryIO, size: int, atoms: int, progress: Progress | None) -> FrameIndex:
    fields = _DCD_HEADER.unpack(_exact(file, _DCD_HEADER.size))
    marker, signature, frames, start, stride = fields[:5]
    fixed, delta, box, fourth = fields[10:14]
    version, end = fields[-2:]
    if marker != 84 or end != 84 or signature != b"CORD" or version <= 0:
        raise ValueError("Expected little-endian CHARMM coordinate DCD with 32-bit records.")
    if fixed or fourth or box not in (0, 1):
        raise ValueError("Fixed atoms, 4D data and nonstandard DCD cell flags are unsupported.")
    if not 1 <= frames <= MAX_FRAMES:
        raise ValueError(f"DCD frame count must be between 1 and {MAX_FRAMES}.")
    title_size, lines = struct.unpack("<ii", _exact(file, 8))
    if not 1 <= lines <= 1024 or title_size != lines * 80 + 4:
        raise ValueError("Invalid or unsupported DCD title record length.")
    title = _exact(file, lines * 80)
    openmm = title[:80].rstrip(b"\0 ") == b"Created by OpenMM"
    trailing, before, count, after = struct.unpack("<4i", _exact(file, 16))
    if (trailing, before, after) != (title_size, 4, 4):
        raise ValueError("Invalid DCD header record boundaries.")
    if count != atoms:
        raise ValueError(
            f"DCD atom count {count} does not match the topology ({atoms}). "
            "Check the file pair and particle order."
        )
    first = file.tell()
    record = 4 * atoms
    frame_size = box * 56 + 3 * (record + 8)
    if first + frames * frame_size != size:
        raise ValueError(
            "Truncated DCD, extra data or unsupported frame layout. Check frame count."
        )
    marker_bytes = struct.pack("<i", record)
    for frame in range(frames):
        if box:
            leading, *cell, trailing = struct.unpack("<i6di", _exact(file, 56))
            if leading != 48 or trailing != 48 or not all(map(math.isfinite, cell)):
                raise ValueError(f"Invalid DCD unit cell at frame {frame + 1}.")
        for _ in range(3):
            if _exact(file, 4) != marker_bytes:
                raise ValueError(f"Unexpected DCD coordinate size at frame {frame + 1}.")
            file.seek(record, os.SEEK_CUR)
            if _exact(file, 4) != marker_bytes:
                raise ValueError(f"Invalid DCD coordinate record end at frame {frame + 1}.")
        if progress:
            progress(file.tell(), size)
    offsets = np.arange(frames, dtype=np.int64)
    offsets *= frame_size
    offsets += first
    warnings = []
    if not openmm:
        warnings.append(
            "DCD conventions vary. Verify coordinate units (assumed Å) and cell angles."
        )
    steps = None
    times = None
    if stride > 0:
        steps = np.arange(frames, dtype=np.int64)
        steps *= stride
        steps += start
        if math.isfinite(delta) and delta > 0:
            times = steps * (delta * _AKMA_PS)
    if times is None:
        warnings.append("DCD has no usable time step or interval. Navigate by frame.")
    else:
        warnings.append("DCD times are inferred from the header assuming AKMA time units.")
    return FrameIndex(
        offsets=offsets,
        steps=steps,
        times_ps=times,
        timing="unknown" if times is None else "inferred",
        warnings=tuple(warnings),
        dcd_periodic=bool(box),
        dcd_openmm=openmm,
    )


def scan(path: Path, atom_count: int, progress: Progress | None = None) -> FrameIndex:
    """Report bytes scanned after each frame. Raising from progress cancels the scan."""
    if not 1 <= atom_count <= 1_000_000:
        raise ValueError("Expected a topology containing 1 to 1,000,000 particles.")
    reader = {".xtc": _xtc, ".dcd": _dcd}.get(path.suffix.lower())
    if reader is None:
        raise ValueError("Select an XTC or DCD trajectory.")
    with path.open("rb", buffering=4096) as file:
        initial = os.fstat(file.fileno())
        if not initial.st_size:
            raise ValueError("The trajectory is empty.")
        if progress:
            progress(0, initial.st_size)
        result = reader(file, initial.st_size, atom_count, progress)
        final = os.fstat(file.fileno())
        if (initial.st_size, initial.st_mtime_ns) != (final.st_size, final.st_mtime_ns):
            raise ValueError("Trajectory changed while indexing. Validate the source again.")
        return result
