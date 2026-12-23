"""Independent small-file qualification with the C1 MDTraj environment."""

import argparse
import hashlib
import json
from importlib.metadata import version
from pathlib import Path

import numpy as np

from tests.support.trajectory_benchmark import CANDIDATES, Reader, positions


def compare(root: Path) -> dict[str, object]:
    assert version("mdtraj") == CANDIDATES["mdtraj"]
    results: dict[str, object] = {"mdtraj": version("mdtraj")}
    for ext in ("xtc", "dcd"):
        path = root / ("frames." + ext)
        with Reader(path, "mdtraj") as reader:
            assert reader.index() == 48
            error = max(
                float(np.max(np.abs(reader.read(i) - positions(15, i) * 10))) for i in range(48)
            )
            assert error < (0.0051 if ext == "xtc" else 0.00003)
            results[ext] = {
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "frames": 48,
                "max_error_angstrom": error,
            }
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.write_text(json.dumps(compare(args.directory), indent=2) + "\n")
