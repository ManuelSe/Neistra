"""Loopback-only transfer probe for the trajectory qualification browser."""

import argparse
import json
import os
import re
import sys
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from time import perf_counter

import numpy as np
from numpy.typing import NDArray

_FIXTURE = Path(__file__).parents[1] / "fixtures/complex/1stp.pdb"
_ORIGIN = "http://127.0.0.1:52442"


def reference(copies: int) -> NDArray[np.float64]:
    """Replicate the native complex in file order, retaining waters and ligand."""
    xyz = np.array(
        [
            [float(line[start : start + 8]) for start in (30, 38, 46)]
            for line in _FIXTURE.read_text().splitlines()
            if line.startswith(("ATOM  ", "HETATM"))
        ]
    )
    offsets = np.array([(i % 10, i // 10 % 10, i // 100) for i in range(copies)])
    result: NDArray[np.float64] = xyz[None, :, :] + 60 * offsets[:, None, :]
    return result.reshape(-1, 3)


def sample(base: NDArray[np.float64], frame: int) -> NDArray[np.float64]:
    result = base.copy()
    result[:, 0] += 0.3 * np.sin(frame * 0.35 + np.arange(len(base)) * 0.01)
    return result


def generate(path: Path, copies: int, count: int) -> None:
    """Generate coordinate-only benchmark files. No dynamics are simulated."""
    from openmm.app import DCDFile, Topology, XTCFile

    if path.suffix not in {".xtc", ".dcd"} or path.exists():
        raise ValueError("Choose a new .xtc or .dcd file")
    base = reference(copies)
    topology = Topology()
    residue = topology.addResidue("SYS", topology.addChain())
    for _ in base:
        topology.addAtom("X", None, residue)
    if path.suffix == ".xtc":
        xtc = XTCFile(str(path), topology, 0.002)
        for frame in range(count):
            xtc.writeModel(sample(base, frame) / 10)
    else:
        with path.open("xb") as output:
            dcd = DCDFile(output, topology, 0.002)
            for frame in range(count):
                dcd.writeModel(sample(base, frame) / 10)


def handler(
    read: Callable[[int], NDArray[np.float32]], atoms: int, frames: int
) -> type[BaseHTTPRequestHandler]:
    class FrameHandler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            match = re.fullmatch(rf"/{atoms}/([0-9]{{1,12}})", self.path)
            if self.headers.get("Origin") != _ORIGIN:
                self.send_error(403)
                return
            if not match or (index := int(match[1])) >= frames:
                self.send_error(404)
                return
            start = perf_counter()
            data = read(index)
            if data.shape != (atoms, 3) or not np.isfinite(data).all():
                self.send_error(500)
                return
            payload = data.astype("<f4", copy=False).tobytes()
            elapsed = (perf_counter() - start) * 1000
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Access-Control-Allow-Origin", _ORIGIN)
            self.send_header("Timing-Allow-Origin", _ORIGIN)
            self.send_header("Server-Timing", f"decode;dur={elapsed:.4f}")
            self.end_headers()
            self.wfile.write(payload)

    return FrameHandler


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--generate", type=int, metavar="FRAMES")
    action.add_argument("--serve", choices=["mdtraj", "MDAnalysis"])
    parser.add_argument("--copies", type=int, default=6)
    parser.add_argument("--port", type=int, default=0)
    args = parser.parse_args()
    if args.generate is not None:
        if args.generate <= 0 or not 1 <= args.copies <= 500:
            parser.error("Use a positive frame count and 1-500 copies")
        generate(args.path, args.copies, args.generate)
        return
    from tests.support.trajectory_benchmark import Reader

    # Keep native codec diagnostics out of the startup handshake.
    ready = os.fdopen(os.dup(sys.stdout.fileno()), "w")
    os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
    with ready, Reader(args.path, args.serve) as reader:
        frames = reader.index()
        atoms = len(reader.read(0))
        with HTTPServer(("127.0.0.1", args.port), handler(reader.read, atoms, frames)) as server:
            print(
                json.dumps({"port": server.server_port, "atoms": atoms, "frames": frames}),
                file=ready,
                flush=True,
            )
            server.serve_forever()


if __name__ == "__main__":
    main()
