"""Linux qualification CLI for isolated XTC and DCD reader environments.

Run generate with the development environment. For each candidate, copy pyproject.toml
and uv.lock to a new directory and run uv add --directory DIR mdtraj==1.11.2 or
MDAnalysis==2.11.0. Run probe once per file with DIR/.venv/bin/python so process
high-water memory and first-open timings remain independent.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import random
from importlib import import_module, metadata
from pathlib import Path
from time import perf_counter_ns
from typing import Any, Self

import numpy as np
from numpy.typing import NDArray

CANDIDATES = {"mdtraj": "1.11.2", "MDAnalysis": "2.11.0"}


class Reader:
    """Low-level benchmark adapter, one owner per open handle. No source sidecars."""

    def __init__(self, path: Path, candidate: str):
        self.xtc = path.suffix == ".xtc"
        self.mdtraj = candidate == "mdtraj"
        if candidate not in CANDIDATES or path.suffix not in (".xtc", ".dcd"):
            raise ValueError("Unknown reader or format")
        self.handle: Any
        if self.mdtraj:
            formats = import_module("mdtraj.formats")
            factory = formats.XTCTrajectoryFile if self.xtc else formats.DCDTrajectoryFile
        else:
            module = import_module(
                "MDAnalysis.lib.formats." + ("libmdaxdr" if self.xtc else "libdcd")
            )
            factory = module.XTCFile if self.xtc else module.DCDFile
        self.handle = factory(str(path), "r")
        self.count = 0

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *args: object) -> None:
        self.handle.close()

    def index(self) -> int:
        self.count = len(self.handle)
        return self.count

    def read(self, index: int) -> NDArray[np.float32]:
        if index < 0 or index >= self.count:
            raise IndexError(index)
        self.handle.seek(index)
        if self.mdtraj:
            data = self.handle.read(1)[0][0]
        else:
            frame = self.handle.read()
            data = frame.x if self.xtc else frame.xyz
        xyz = np.array(data, dtype="<f4", order="C", copy=True)
        if self.xtc:
            xyz *= 10
        return xyz


def positions(atoms: int, frame: int) -> NDArray[np.float64]:
    """Analytic asymmetric particle motion in nm, independent of the codecs."""
    i = np.arange(atoms, dtype=np.float64)
    return np.column_stack(
        (
            (i % 100) * 0.2 + np.sin(i + frame * 0.11) * 0.04,
            (i // 100 % 100) * 0.2 + np.cos(i + frame * 0.17) * 0.03,
            (i // 10000) * 0.2 + np.sin(i + frame * 0.23) * 0.02,
        )
    )


def generate(directory: Path, atoms: int, frames: int) -> None:
    from openmm import Vec3
    from openmm.app import DCDFile, Topology, XTCFile, element

    if atoms < 10 or frames < 3:
        raise ValueError("Use >=10 atoms for compressed XTC and >=3 frames")
    directory.mkdir()
    topology = Topology()
    residue = topology.addResidue("BEN", topology.addChain())
    for i in range(atoms):
        topology.addAtom(f"C{i}", element.carbon, residue)
    topology.setPeriodicBoxVectors((Vec3(22, 0, 0), Vec3(1, 22, 0), Vec3(2, 3, 22)))
    xtc = XTCFile(str(directory / "frames.xtc"), topology, 0.002, firstStep=100, interval=50)
    with (directory / "frames.dcd").open("xb") as stream:
        dcd = DCDFile(stream, topology, 0.002, firstStep=100, interval=50)
        for index in range(frames):
            xyz = positions(atoms, index)
            xtc.writeModel(xyz)
            dcd.writeModel(xyz)
    (directory / "dataset.json").write_text(
        json.dumps({"atoms": atoms, "frames": frames, "openmm": metadata.version("openmm")})
    )


def summary(values: list[float]) -> dict[str, float]:
    if not values or not np.isfinite(values).all() or min(values) < 0:
        raise ValueError("Invalid timings")
    return {"p50_ms": float(np.percentile(values, 50)), "p95_ms": float(np.percentile(values, 95))}


def elapsed(start: int) -> float:
    return (perf_counter_ns() - start) / 1e6


def cold_seeks(path: Path, reader: Reader, targets: list[int]) -> dict[str, Any]:
    """Linux-only diagnostic on disposable generated files, never drop global caches."""

    def bytes_read() -> int:
        lines = Path("/proc/self/io").read_text().splitlines()
        return int(next(line.split()[1] for line in lines if line.startswith("read_bytes:")))

    cold, warm, reads = [], [], []
    with path.open("rb") as source:
        os.fsync(source.fileno())
        for target in targets:
            os.posix_fadvise(source.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)
            before = bytes_read()
            start = perf_counter_ns()
            xyz = reader.read(target)
            cold.append(elapsed(start))
            reads.append(bytes_read() - before)
            start = perf_counter_ns()
            repeated = reader.read(target)
            warm.append(elapsed(start))
            np.testing.assert_array_equal(xyz, repeated)
    if min(reads) <= 0:
        raise RuntimeError("No storage read recorded for at least one cold seek")
    return {
        "cold": summary(cold),
        "immediate_repeat": summary(warm),
        "minimum_process_read_bytes": min(reads),
        "samples": len(reads),
    }


def probe(path: Path, candidate: str, samples: int, cold: bool = False) -> dict[str, Any]:
    import resource

    if samples < 1:
        raise ValueError("Need at least one sample")
    dataset = json.loads((path.parent / "dataset.json").read_text())
    atoms, frames = dataset["atoms"], dataset["frames"]
    version = metadata.version(candidate)
    if version != CANDIDATES[candidate]:
        raise ValueError("Unexpected candidate version")
    result: dict[str, Any] = {
        **dataset,
        "reader": candidate,
        "version": version,
        "platform": platform.platform(),
        "python": platform.python_version(),
        "numpy": np.__version__,
        "bytes": path.stat().st_size,
        "format": path.suffix,
        "cache": "No application frame cache. OS page cache uncontrolled.",
    }
    start = perf_counter_ns()
    import_module(
        "mdtraj.formats"
        if candidate == "mdtraj"
        else "MDAnalysis.lib.formats." + ("libmdaxdr" if path.suffix == ".xtc" else "libdcd")
    )
    result["import_ms"] = elapsed(start)
    start = perf_counter_ns()
    with Reader(path, candidate) as reader:
        result["open_ms"] = elapsed(start)
        start = perf_counter_ns()
        if reader.index() != frames:
            raise ValueError("Frame count mismatch")
        result["index_ms"] = elapsed(start)
        # A constructor can build an eager index before len() is called.
        result["open_index_ms"] = result["open_ms"] + result["index_ms"]
        start = perf_counter_ns()
        first = reader.read(0)
        result["first_decode_ms"] = elapsed(start)
        result["frame_bytes"] = first.nbytes
        size = min(samples, frames)
        order = random.Random(242).sample(range(frames), size)
        result["samples_per_pass"] = size
        for name, targets in (
            ("random", order),
            ("repeat", order),
            ("forward", range(size)),
            ("reverse", range(frames - 1, frames - size - 1, -1)),
        ):
            times = []
            for target in targets:
                start = perf_counter_ns()
                xyz = reader.read(target)
                times.append(elapsed(start))
                if xyz.shape != (atoms, 3) or not np.isfinite(xyz).all():
                    raise ValueError(f"Malformed frame {target}")
            result[name] = summary(times)
        if cold:
            result["linux_file_cache"] = cold_seeks(path, reader, order)
        errors = []
        for index in {0, frames // 2, frames - 1, *order}:
            xyz = reader.read(index)
            expected = positions(atoms, index) * 10
            np.testing.assert_allclose(
                xyz, expected, rtol=0, atol=0.00505 if reader.xtc else 0.00002
            )
            errors.append(float(np.max(np.abs(xyz - expected))))
        result["max_sample_error_angstrom"] = max(errors)
    start = perf_counter_ns()
    with Reader(path, candidate) as reader:
        if reader.index() != frames:
            raise ValueError("Frame count changed")
        result["warm_reopen_index_ms"] = elapsed(start)
    result["process_peak_rss_kib_linux"] = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("generate")
    create.add_argument("directory", type=Path)
    create.add_argument("--atoms", type=int, default=100000)
    create.add_argument("--frames", type=int, default=256)
    measure = commands.add_parser("probe")
    measure.add_argument("candidate", choices=CANDIDATES)
    measure.add_argument("path", type=Path)
    measure.add_argument("--cold", action="store_true", help="Evict generated file pages only")
    measure.add_argument("--samples", type=int, default=64)
    measure.add_argument(
        "--output", type=Path, required=True, help="New JSON file. Native codecs may log to stdout."
    )
    args = parser.parse_args()
    if args.command == "generate":
        generate(args.directory, args.atoms, args.frames)
    else:
        report = probe(args.path, args.candidate, args.samples, args.cold)
        with args.output.open("x") as output:
            json.dump(report, output, indent=2, allow_nan=False)


if __name__ == "__main__":
    main()
