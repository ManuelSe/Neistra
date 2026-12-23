"""Read-only, single-owner frame access with a separate native decoder process."""

from __future__ import annotations

import math
import multiprocessing as mp
import struct
from collections.abc import Callable
from dataclasses import dataclass
from importlib import import_module
from multiprocessing.connection import Connection
from pathlib import Path
from typing import Protocol, Self

import numpy as np
from numpy.typing import NDArray

from .framing import FrameIndex, scan
from .topology import TrajectoryTopology, read_topology

# Replies are fixed-size buffers. Never deserialize objects from native code.
_REQUEST = struct.Struct("<Q")
_BOX = struct.Struct("<9d")


@dataclass(frozen=True, slots=True)
class RecordedFrame:
    index: int
    xyz: NDArray[np.float32]
    box: NDArray[np.float64] | None
    time_ps: float | None
    step: int | None
    warnings: tuple[str, ...]


def _dcd_box(values: NDArray[np.float64]) -> NDArray[np.float64]:
    """OpenMM writes A, cos(gamma), B, cos(beta), cos(alpha), C in Å."""
    a, cg, b, cb, ca, c = values[:6]
    if min(a, b, c) <= 0 or max(abs(cg), abs(cb), abs(ca)) >= 1:
        raise ValueError("Invalid lengths or angles")
    sg = math.sqrt(1 - cg * cg)
    cy = (ca - cb * cg) / sg
    cz = math.sqrt(1 - cb * cb - cy * cy)
    return np.array([[a, 0, 0], [b * cg, b * sg, 0], [c * cb, c * cy, c * cz]])


def _box(
    values: NDArray[np.float64], xtc: bool, index: FrameIndex
) -> tuple[NDArray[np.float64] | None, tuple[str, ...]]:
    if (xtc and not values.any()) or (not xtc and not index.dcd_periodic):
        return None, ()
    if not xtc and not index.dcd_openmm:
        return None, ("Unverified DCD box convention. Periodic operations are unavailable.",)
    if np.isfinite(values).all():
        try:
            box = values.reshape(3, 3) * 10 if xtc else _dcd_box(values)
            if np.isfinite(box).all() and np.linalg.det(box) > 0 and np.linalg.cond(box) < 1e8:
                box.setflags(write=False)
                return box, ()
        except (ValueError, np.linalg.LinAlgError):
            pass
    return None, ("Invalid periodic cell. Periodic operations are unavailable.",)


def _decode(
    channel: Connection,
    path: Path,
    atoms: int,
    offsets: NDArray[np.int64],
) -> None:
    """Confine a native codec failure to this short-lived reader."""
    xtc = path.suffix.lower() == ".xtc"
    with channel:
        try:
            module = import_module("MDAnalysis.lib.formats." + ("libmdaxdr" if xtc else "libdcd"))
            factory = module.XTCFile if xtc else module.DCDFile
            with factory(str(path), "r") as handle:
                if xtc:
                    handle.set_offsets(offsets)
                count = handle.n_atoms if xtc else handle.header["natoms"]
                if count != atoms or len(handle) != len(offsets):
                    return
                channel.send_bytes(b"ready")
                while True:
                    request = channel.recv_bytes(_REQUEST.size)
                    if not request:
                        return
                    (i,) = _REQUEST.unpack(request)
                    handle.seek(i)
                    sample = handle.read()
                    data = sample.x if xtc else sample.xyz
                    if data.shape != (atoms, 3):
                        return
                    coords = np.asarray(data, dtype="<f4", order="C")
                    if xtc:
                        coords = coords * 10
                    cell = sample.box.ravel() if xtc else (*sample.unitcell, 0, 0, 0)
                    channel.send_bytes(_BOX.pack(*cell))
                    channel.send_bytes(coords.tobytes())
        except (OSError, ValueError, EOFError, StopIteration, RuntimeError):
            return


class FrameReader(Protocol):
    """A serialized source of simulation samples in topology order."""

    topology: TrajectoryTopology
    index: FrameIndex

    @property
    def warnings(self) -> tuple[str, ...]: ...

    def read(self, frame: int) -> RecordedFrame: ...

    def close(self) -> None: ...

    def __enter__(self) -> Self: ...

    def __exit__(self, *args: object) -> None: ...


class TrajectoryReader:
    """One isolated decoder per open source. Callers serialize reads and close on eviction."""

    def __init__(self, path: Path, topology: TrajectoryTopology, index: FrameIndex) -> None:
        self.topology = topology
        self.index = index
        self.warnings = (*topology.warnings, *index.warnings)
        self._xtc = path.suffix.lower() == ".xtc"
        ctx = mp.get_context("spawn")
        self._channel, peer = ctx.Pipe()
        self._process = ctx.Process(
            target=_decode, args=(peer, path, topology.atom_count, index.offsets), daemon=True
        )
        try:
            self._process.start()
        finally:
            peer.close()
        try:
            if self._receive(5) != b"ready":
                raise ValueError("Decoder did not confirm the trajectory header")
        except BaseException:
            self.close()
            raise

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *args: object) -> None:
        self.close()

    def close(self) -> None:
        if self._channel.closed:
            return
        self._channel.close()
        self._process.join(0.5)
        if self._process.is_alive():
            self._process.kill()
            self._process.join()
        self._process.close()

    def _receive(self, size: int) -> bytes:
        try:
            if not self._channel.poll(30):
                raise ValueError("Trajectory decoder timed out")
            data = self._channel.recv_bytes(size)
            if len(data) != size:
                raise ValueError("Incomplete trajectory sample")
            return data
        except (OSError, EOFError) as exc:
            raise ValueError(
                "Decoder stopped. Check the trajectory for damage or changes."
            ) from exc

    def read(self, frame: int) -> RecordedFrame:
        if self._channel.closed:
            raise ValueError("Trajectory reader is closed")
        if not 0 <= frame < len(self.index.offsets):
            raise IndexError("Frame outside recorded range")
        try:
            self._channel.send_bytes(_REQUEST.pack(frame))
            raw = np.frombuffer(self._receive(_BOX.size), dtype="<f8")
            data = self._receive(12 * self.topology.atom_count)
        except (ValueError, OSError) as exc:
            self.close()
            raise ValueError(f"Cannot read frame {frame + 1}. {exc}") from exc
        xyz = np.frombuffer(data, dtype="<f4").reshape(-1, 3)
        if not np.isfinite(xyz).all():
            raise ValueError(f"Frame {frame + 1} contains non-finite coordinates")
        box, warnings = _box(raw, self._xtc, self.index)
        times, steps = self.index.times_ps, self.index.steps
        return RecordedFrame(
            frame,
            xyz,
            box,
            None if times is None else float(times[frame]),
            None if steps is None else int(steps[frame]),
            warnings,
        )


def open_trajectory(
    topology_path: Path, path: Path, progress: Callable[[int, int], None] | None = None
) -> TrajectoryReader:
    topology = read_topology(topology_path)
    index = scan(path, topology.atom_count, progress=progress)
    return TrajectoryReader(path, topology, index)
