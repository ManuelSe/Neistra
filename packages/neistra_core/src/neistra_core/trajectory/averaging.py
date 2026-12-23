"""Contiguous, symmetric means of displayed samples, with bounded memory."""

from collections.abc import Callable, Iterator
from dataclasses import replace

import numpy as np

from .reader import RecordedFrame
from .transforms import Array, DisplaySettings, DisplayTransform


def _periodic(frame: RecordedFrame) -> bool:
    if frame.box is None and frame.warnings:
        raise ValueError("Cannot average samples with an invalid or unverified cell.")
    return frame.box is not None


def _replay(
    transform: DisplayTransform, start: int, end: int, check: Callable[[], None]
) -> Iterator[tuple[RecordedFrame, Array]]:
    previous = None
    for i in range(start, end + 1):
        check()
        frame = transform.reader.read(i)
        if not _periodic(frame):
            raise ValueError("Periodic and nonperiodic samples cannot be averaged together.")
        xyz, previous = transform.periodic.apply(
            frame.xyz.astype(np.float64), frame.box, "continuous", previous
        )
        yield frame, xyz


def _anchor_shift(
    transform: DisplayTransform, first: int, center: int, mode: str, check: Callable[[], None]
) -> Array:
    # One extra half-window pass keeps memory independent of radius. The
    # centroid translation is constant across the window even for changing cells.
    for frame, xyz in _replay(transform, first, center, check):
        if frame.index == center:
            anchor, _ = transform.periodic.apply(frame.xyz.astype(np.float64), frame.box, mode)
            return anchor - xyz
    raise ValueError("Missing center sample.")


def averaged(
    transform: DisplayTransform,
    index: int,
    settings: DisplaySettings,
    window: int,
    start: int,
    end: int,
    check: Callable[[], None],
) -> tuple[RecordedFrame, Array | None, int]:
    """Return a single display frame in Å and the effective odd sample count."""
    if type(window) is not int or not 1 <= window <= 33 or not window % 2:
        raise ValueError("Choose an odd averaging window between 1 and 33.")
    if not 0 <= start <= end < len(transform.reader.index.offsets):
        raise ValueError("Invalid playback range.")
    lower, upper = transform.span(index)
    radius = max(0, min(window // 2, index - max(start, lower), min(end, upper) - index))
    if not radius:
        sample, origin = transform.sample(index, settings, check)
        return sample, origin, 1

    first, last = index - radius, index + radius
    check()
    central = transform.reader.read(index)
    periodic = _periodic(central)
    warnings: list[str] = []
    images = None
    shift = None
    if periodic and settings.pbc != "continuous":
        if settings.pbc == "off":
            warnings.append("Periodic correction applied automatically for averaging.")
            settings = settings.model_copy(update={"pbc": "whole"})
        warnings.append("Averaging assumes nearest molecular jumps. Undersampled motion may alias.")
        shift = _anchor_shift(transform, first, index, settings.pbc, check)
        images = _replay(transform, first, last, check)

    total = np.zeros(central.xyz.shape, dtype=np.float64)
    origin = None
    for i in range(first, last + 1):
        imaged = None
        if images is not None and shift is not None:
            raw, positions = next(images)
            imaged = raw, positions + shift
        sample, xyz, box, position, notes = transform.coordinates(i, settings, check, imaged=imaged)
        if _periodic(sample) != periodic:
            raise ValueError("Periodic and nonperiodic samples cannot be averaged together.")
        if i == index:
            central = replace(sample, box=box)
            origin = position
        total += xyz
        warnings.extend(notes)
    count = 2 * radius + 1
    total /= count
    if not np.isfinite(total).all() or np.abs(total).max() > np.finfo(np.float32).max:
        raise ValueError("Invalid mean coordinates.")
    packed = total.astype(np.float32)
    packed.flags.writeable = False
    return replace(central, xyz=packed, warnings=tuple(dict.fromkeys(warnings))), origin, count
