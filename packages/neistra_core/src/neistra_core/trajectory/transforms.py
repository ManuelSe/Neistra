"""Reversible Cartesian display of fixed-topology samples in original atom order (Å)."""

from collections import OrderedDict
from collections.abc import Callable
from dataclasses import replace
from typing import Annotated, Literal

import numpy as np
from numpy.typing import NDArray
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from .periodic import ImageState, Periodic, checked_box
from .reader import FrameReader, RecordedFrame
from .timeline import TimelineReader

Array = NDArray[np.float64]
Indices = NDArray[np.int64]
AtomId = Annotated[int, Field(strict=True, ge=1)]
_Ids = Annotated[tuple[AtomId, ...], Field(max_length=1_000_000)]
_UNDERSAMPLED = (
    "Continuous imaging assumes the nearest molecular displacement between recorded frames. "
    "Larger jumps cannot be recovered from undersampled motion."
)


class DisplaySettings(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    pbc: Literal["off", "whole", "wrap", "solvent", "continuous"] = "off"
    center: Literal["off", "system", "protein", "ligand", "molecule", "selection"] = "off"
    center_ids: _Ids = ()
    fit: Literal["off", "backbone", "ca", "heavy", "selection"] = "off"
    fit_ids: _Ids = ()
    reference: int = Field(default=0, ge=0, strict=True)
    show_box: StrictBool = False

    def validate_for(self, atom_count: int, frame_count: int) -> None:
        if self.reference >= frame_count:
            raise ValueError("Reference outside the trajectory.")
        for ids in (self.center_ids, self.fit_ids):
            if len(ids) != len(set(ids)) or any(i > atom_count for i in ids):
                raise ValueError("Use unique atom IDs from this recording.")
        if self.center in ("molecule", "selection") and not self.center_ids:
            raise ValueError("Select atoms for centering.")
        if self.fit == "selection" and len(self.fit_ids) < 3:
            raise ValueError("Select at least three noncollinear atoms for fitting.")


def rigid_fit(moving: Array, target: Array) -> tuple[Array, Array]:
    """Unweighted proper least-squares rotation and translation for row vectors."""
    if (
        moving.shape != target.shape
        or moving.ndim != 2
        or moving.shape[1] != 3
        or len(moving) < 3
        or not np.isfinite(moving).all()
        or not np.isfinite(target).all()
    ):
        raise ValueError("Fit requires at least three finite matching atoms.")
    source_center = moving.mean(axis=0)
    target_center = target.mean(axis=0)
    covariance = (moving - source_center).T @ (target - target_center)
    try:
        u, s, vt = np.linalg.svd(covariance)
    except np.linalg.LinAlgError as exc:
        raise ValueError("Fit did not converge. Choose a different selection.") from exc
    # Rank two admits a unique proper rotation. Reject unresolved axes below
    # a relative threshold and nonunique corrections of reflected geometries.
    if s[1] <= 1e-12 * s[0]:
        raise ValueError("Fit is degenerate. Select noncollinear atoms in both frames.")
    if np.linalg.det(u @ vt) < 0:
        if s[1] - s[2] <= 1e-12 * s[0]:
            raise ValueError("Fit has no unique proper rotation. Change the selection.")
        u[:, 2] *= -1
    rotation = u @ vt
    return rotation, target_center - source_center @ rotation


class DisplayTransform:
    """One serialized reader, with replay anchors independent of fit and center choices."""

    def __init__(self, reader: FrameReader, boundaries: tuple[int, ...] = ()):
        self.reader = reader
        self._boundaries = boundaries
        self._starts: Indices | None = None
        self._periodic: Periodic | None = None
        self._anchors: OrderedDict[int, ImageState] = OrderedDict()
        self._bytes = 0
        self._selection: DisplaySettings | None = None
        self._fit: Indices | None = None
        self._center: Indices | None = None
        self._target: Array | None = None

    def span(self, index: int) -> tuple[int, int]:
        """Inclusive run delimited by clock resets or explicit segment starts."""
        table = self.reader.index
        count = len(table.offsets)
        if not 0 <= index < count:
            raise IndexError("Frame outside recording.")
        if self._starts is None:
            starts = np.zeros(count + 1, dtype=np.bool_)
            starts[0] = starts[count] = True
            if isinstance(self.reader, TimelineReader):
                # A missing clock in one segment must not mask a reset in another.
                tables = self.reader.indices
                starts[list(self.reader.boundaries)] = True
            else:
                tables = (table,)
            for boundary in self._boundaries:
                if not 0 <= boundary < count:
                    raise ValueError("Invalid segment boundary.")
                starts[boundary] = True
            offset = 0
            for part in tables:
                end = offset + len(part.offsets)
                for values in (part.times_ps, part.steps):
                    if values is not None:
                        starts[offset + 1 : end] |= values[1:] <= values[:-1]
                offset = end
            self._starts = np.flatnonzero(starts)
        right = int(np.searchsorted(self._starts, index, side="right"))
        return int(self._starts[right - 1]), int(self._starts[right]) - 1

    @property
    def periodic(self) -> Periodic:
        if self._periodic is None:
            self._periodic = Periodic(self.reader.topology)
        return self._periodic

    def _select(self, mode: str, ids: tuple[int, ...]) -> Indices | None:
        if mode == "off":
            return None
        topology = self.reader.topology
        if mode == "system":
            return np.arange(topology.atom_count, dtype=np.int64)
        if mode in ("selection", "molecule"):
            indices = np.asarray(ids, dtype=np.int64) - 1
            if mode == "selection":
                return indices
            groups = self.periodic.groups
            molecule = groups[indices[0]]
            if np.any(groups[indices] != molecule):
                raise ValueError("Select atoms in just one molecule for centering.")
            return np.flatnonzero(groups == molecule)
        target = "ligand" if mode == "ligand" else "protein"
        residues = {rid for rid, group in topology.display_residues() if group == target}
        selected = np.fromiter(
            (
                i
                for i, site in enumerate(topology.sites)
                if site.residue_id in residues
                and (mode != "ca" or site.name.upper() == "CA")
                and (mode != "backbone" or site.name.upper() in {"N", "CA", "C", "O"})
                and (mode != "heavy" or site.element.upper() not in {"H", "D", "T"})
            ),
            dtype=np.int64,
        )
        if not len(selected):
            raise ValueError(f"No atoms match {mode}. Choose an explicit selection.")
        return selected

    def _remember(self, index: int, state: ImageState) -> None:
        if index in self._anchors:
            self._bytes -= self._anchors.pop(index).nbytes
        self._anchors[index] = state
        self._bytes += state.nbytes
        while self._bytes > 64 * 1024**2 or len(self._anchors) > 256:
            self._bytes -= self._anchors.popitem(last=False)[1].nbytes

    def _image(
        self, index: int, mode: str, check: Callable[[], None]
    ) -> tuple[RecordedFrame, Array]:
        previous = None
        if mode == "continuous":
            lower, _ = self.span(index)
            anchor = max((i for i in self._anchors if lower <= i < index), default=lower - 1)
            if anchor >= lower:
                previous = self._anchors[anchor]
            for i in range(anchor + 1, index):
                check()
                sample = self.reader.read(i)
                _, previous = self.periodic.apply(
                    sample.xyz.astype(np.float64), sample.box, mode, previous
                )
                if previous is not None and i % 64 == 0:
                    self._remember(i, previous)
        check()
        frame = self.reader.read(index)
        xyz = frame.xyz.astype(np.float64)
        if mode != "off":
            xyz, state = self.periodic.apply(xyz, frame.box, mode, previous)
            if state is not None and mode == "continuous":
                self._remember(index, state)
        return frame, xyz

    def coordinates(
        self,
        index: int,
        settings: DisplaySettings,
        check: Callable[[], None],
        *,
        imaged: tuple[RecordedFrame, Array] | None = None,
    ) -> tuple[RecordedFrame, Array, Array | None, Array | None, tuple[str, ...]]:
        if self._selection != settings:
            settings.validate_for(self.reader.topology.atom_count, len(self.reader.index.offsets))
            fit = self._select(settings.fit, settings.fit_ids)
            center = self._select(settings.center, settings.center_ids)
            target = None
            if fit is not None:
                _, reference = self._image(settings.reference, settings.pbc, check)
                target = reference[fit]
            self._fit, self._center, self._target = fit, center, target
            self._selection = settings
        frame, xyz = imaged if imaged is not None else self._image(index, settings.pbc, check)
        box = checked_box(frame.box) if settings.show_box else frame.box
        origin = np.zeros(3, dtype=np.float64)
        if self._fit is not None and self._target is not None:
            rotation, origin = rigid_fit(xyz[self._fit], self._target)
            xyz = xyz @ rotation + origin
            if box is not None:
                box = box @ rotation
        if self._center is not None:
            offset = xyz[self._center].mean(axis=0)
            xyz -= offset
            origin -= offset
        warnings = frame.warnings + ((_UNDERSAMPLED,) if settings.pbc == "continuous" else ())
        if settings.pbc == "continuous":
            lower, _ = self.span(index)
            if lower:
                warnings += (
                    f"Continuous imaging reset at discontinuity before frame {lower + 1}.",
                )
        return frame, xyz, box, origin if settings.show_box else None, warnings

    def sample(
        self, index: int, settings: DisplaySettings, check: Callable[[], None]
    ) -> tuple[RecordedFrame, Array | None]:
        frame, xyz, box, origin, warnings = self.coordinates(index, settings, check)
        if not np.isfinite(xyz).all() or np.abs(xyz).max() > np.finfo(np.float32).max:
            raise ValueError("Invalid transformed coordinates.")
        packed = xyz.astype(np.float32)
        packed.flags.writeable = False
        return replace(frame, xyz=packed, box=box, warnings=warnings), origin
