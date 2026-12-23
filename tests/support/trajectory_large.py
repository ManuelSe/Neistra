"""Generate nonperiodic, deterministic DCD I/O load. Motion is synthetic, not a simulation.

PYTHONPATH=packages/neistra_core/src .venv/bin/python -m tests.support.trajectory_large DIR
"""

import argparse
import hashlib
import io
import json
import os
import struct
from pathlib import Path
from time import perf_counter

import numpy as np
from neistra_core.trajectory.topology import read_topology
from numpy.typing import NDArray
from openmm.app import DCDFile, PDBFile

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures" / "complex" / "1stp.pdb"
FRAMES = 832_000
WATERS = 3_000
SOURCE = 1001
_PERIODS = (127, 131, 137)


def _base(waters: int) -> NDArray[np.float32]:
    # Preserve every crystal particle including the 84 single-oxygen water sites.
    coords = [
        [float(line[i : i + 8]) for i in (30, 38, 46)]
        for line in FIXTURE.read_text().splitlines()
        if line.startswith(("ATOM  ", "HETATM"))
    ]
    if len(coords) != SOURCE:
        raise ValueError("Unexpected 1stp fixture")
    for i in range(waters):
        x, y, z = -44 + 4 * (i % 15), -30 + 4 * (i // 15 % 15), 45 + 4 * (i // 225)
        coords.extend(([x, y, z], [x + 0.957, y, z], [x - 0.240, y + 0.927, z]))
    return np.asarray(coords, dtype="<f4")


def positions(frame: int, waters: int = WATERS) -> NDArray[np.float32]:
    """Independent scalar oracle for Cartesian Å, zero-based frame, shape (atoms, 3)."""
    xyz = _base(waters)
    for axis, period in enumerate(_PERIODS):
        phase = frame % period
        # Ascend through even values and return through odd values. The three
        # coprime periods make each translation unique for over 2 million frames.
        shift = min(2 * phase, 2 * (period - phase) - 1) / 32
        xyz[:SOURCE, axis] += shift
        xyz[SOURCE:, axis] -= shift
    return xyz


def _pdb(path: Path, xyz: NDArray[np.float32]) -> None:
    lines = [line.rstrip() for line in FIXTURE.read_text().splitlines()]
    with path.open("x", encoding="ascii", newline="\n") as out:
        out.write("REMARK   1 SYNTHETIC NONPERIODIC LOAD FIXTURE FROM 1STP\n")
        for line in lines:
            if line.startswith(("ATOM  ", "TER ", "HETATM")):
                out.write(line + "\n")
        for i, (x, y, z) in enumerate(xyz[SOURCE:]):
            name = ("O", "H1", "H2")[i % 3]
            out.write(
                f"HETATM{1003 + i:5d} {name:>4} HOH W{1 + i // 3:4d}    "
                f"{x:8.3f}{y:8.3f}{z:8.3f}{1:6.2f}{0:6.2f}          {name[0]:>2}\n"
            )
        for line in lines:
            if line.startswith("CONECT"):
                out.write(line + "\n")
        for oxygen in range(1003, len(xyz) + 2, 3):
            out.write(f"CONECT{oxygen:5d}{oxygen + 1:5d}{oxygen + 2:5d}\n")
        out.write("END\n")
    topology = read_topology(path)
    if (
        topology.atom_count != len(xyz)
        or topology.residues[topology.sites[901].residue_id - 1].name != "BTN"
    ):
        raise ValueError("Unexpected particle mapping")


def _header(path: Path, frames: int, atoms: int) -> bytes:
    topology = PDBFile(str(path)).topology
    if topology.getNumAtoms() != atoms or topology.getUnitCellDimensions() is not None:
        raise ValueError("OpenMM topology mismatch")
    buffer = io.BytesIO()
    DCDFile(buffer, topology, 0.002, interval=500)
    header = bytearray(buffer.getvalue())
    if len(header) != 276:
        raise ValueError("Unknown OpenMM DCD header")
    struct.pack_into("<i", header, 8, frames)
    struct.pack_into("<i", header, 20, (frames - 1) * 500)
    struct.pack_into("<80s", header, 180, b"Deterministic synthetic Neistra qualification")
    return bytes(header)


def generate(
    directory: Path, frames: int = FRAMES, waters: int = WATERS
) -> dict[str, int | float | str]:
    if not 1 <= frames <= FRAMES or not 0 <= waters <= WATERS:
        raise ValueError("Unsupported fixture size")
    start = perf_counter()
    directory.mkdir(parents=True, exist_ok=True)
    pdb, dcd = directory / "large.pdb", directory / "large.dcd"
    xyz = _base(waters)
    _pdb(pdb, xyz)
    atoms = len(xyz)
    header = _header(pdb, frames, atoms)
    size = 12 * (atoms + 2)
    batch = min(frames, 16 * 1024**2 // size)
    data = np.empty((batch, 3, atoms + 2), dtype="<f4")
    data.view("<i4")[:, :, [0, -1]] = atoms * 4
    digest = hashlib.sha256(header)
    with dcd.open("xb") as out:
        out.write(header)
        for begin in range(0, frames, batch):
            end = min(begin + batch, frames)
            block = data[: end - begin]
            phase = np.arange(begin, end)[:, None] % _PERIODS
            shift = (
                np.minimum(2 * phase, 2 * np.asarray(_PERIODS) - 1 - 2 * phase).astype("<f4") / 32
            )
            np.add(xyz[:SOURCE].T, shift[:, :, None], out=block[:, :, 1 : SOURCE + 1])
            np.subtract(xyz[SOURCE:].T, shift[:, :, None], out=block[:, :, SOURCE + 1 : -1])
            raw = memoryview(block).cast("B")
            out.write(raw)
            digest.update(raw)
        out.flush()
        os.fsync(out.fileno())
    stat = dcd.stat()
    allocated = stat.st_blocks * 512
    if stat.st_size != len(header) + size * frames or allocated < stat.st_size:
        raise ValueError("Unexpected size or sparse allocation")
    return dict(
        atoms=atoms,
        frames=frames,
        bytes=stat.st_size,
        allocated=allocated,
        pdb_sha256=hashlib.sha256(pdb.read_bytes()).hexdigest(),
        dcd_sha256=digest.hexdigest(),
        seconds=perf_counter() - start,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    print(json.dumps(generate(args.directory), indent=2))
