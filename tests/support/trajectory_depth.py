"""Separate random-access depth from the cost of decoding a large frame."""

import argparse
from pathlib import Path
from statistics import median
from time import perf_counter_ns

import numpy as np

from tests.support.trajectory_benchmark import CANDIDATES, Reader


def generate(path: Path, frames: int) -> None:
    from openmm.app import DCDFile, Topology

    topology = Topology()
    residue = topology.addResidue("SYS", topology.addChain())
    for _ in range(10):
        topology.addAtom("C", None, residue)
    with path.open("xb") as out:
        writer = DCDFile(out, topology, 0.002)
        xyz = np.zeros((10, 3))
        for index in range(frames):
            xyz[0, 0] = (index % 10000) / 1000
            writer.writeModel(xyz)


def measure(path: Path, candidate: str) -> None:
    with Reader(path, candidate) as reader:
        if reader.index() != 250001:
            raise ValueError("Expected 250001 frames")
        for index in (10, 10000, 100000, 249999):
            times = []
            for _ in range(10):
                reader.read(0)
                start = perf_counter_ns()
                xyz = reader.read(index)
                times.append((perf_counter_ns() - start) / 1e6)
                if abs(xyz[0, 0] - (index % 10000) / 100) > 1e-4:
                    raise ValueError("Unexpected sample")
            print(candidate, index, median(times))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path)
    parser.add_argument("action", choices=["generate", *CANDIDATES])
    args = parser.parse_args()
    if args.action == "generate":
        generate(args.path, 250001)
    else:
        measure(args.path, args.action)
