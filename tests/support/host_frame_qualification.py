"""Check installed frame selection and representatives against synthetic native clocks."""

import argparse
import hashlib
import io
import json
from importlib import import_module
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import numpy as np
from neistra_api.host_adapter import HostEnvironment, HostSession, Payload
from neistra_api.host_catalog import HostCatalogCache

from tests.support.host_structure_qualification import _execute, _sample


def _structure(data: bytes, frame: int) -> None:
    atoms = [r for r in data.splitlines() if r.startswith(b"ATOM  ")]
    assert [(r[21:22], r[12:16].strip()) for r in atoms] == [(b"A", b"CA"), (b"C", b"CA")]
    xyz = [[float(r[j : j + 8]) for j in (30, 38, 46)] for r in atoms]
    np.testing.assert_allclose(xyz, [[2, 0, frame], [6, 0, frame]], rtol=0, atol=0.001)


def _check(files: dict[str, bytes], folder: Path, fmt: str) -> None:
    times = [2.5, 3.0, 3.5] if fmt == "dcd" else [12.5, 12.75, 13.5]
    steps = [1250, 1500, 1750] if fmt == "dcd" else [100, 120, 140]
    selection = json.loads(files["selection"])
    assert selection["index_base"] == 0 and selection["source_atoms"] == [0, 2]
    # A final 0.8 ps window excludes frame zero on both clocks.
    # Allow float32 header precision and one PDB coordinate unit (0.001 Å).
    if "representatives" in selection:
        assert selection["cluster_atoms"] == [0, 1, 2]
        (row,) = selection["representatives"]
        index = row["source_frame"]
        assert index in (1, 2) and row["step"] == steps[index]
        assert row["rank"] == 1 and row["population"] == 2
        np.testing.assert_allclose(row["time_ns"], times[index] / 1000, rtol=2e-7)
        with ZipFile(io.BytesIO(files["representative_files"])) as archive:
            assert archive.namelist() == [row["member"]]
            body = archive.read(row["member"])
        assert hashlib.sha256(body).hexdigest() == row["sha256"]
        assert body == files["complex_structure"]
        _structure(body, index)
        return
    assert selection["source_frames"] == [1, 2] and selection["steps"] == steps[1:]
    assert selection["output_structure_frame"] == 1
    np.testing.assert_allclose(selection["time_ps"], times[1:], rtol=2e-7)
    _structure(files["output_structure"], 1)
    path = folder / f"selected-{fmt}.xtc"
    path.write_bytes(files["output_trajectory"])
    with import_module("MDAnalysis").coordinates.core.reader(str(path)) as reader:
        for ts, index in zip(reader, (1, 2), strict=True):
            assert ts.data["step"] == steps[index]
            np.testing.assert_allclose(ts.time, times[index], rtol=2e-7)
            np.testing.assert_allclose(
                ts.positions, [[2, 0, index], [6, 0, index]], rtol=0, atol=0.001
            )


def qualify(env: HostEnvironment) -> None:
    catalog = HostCatalogCache().discover(env)
    tools = {t["id"]: t for t in catalog.tools}
    folder = env.root.parent
    with HostSession(env, timeout=60) as host:
        for fmt in ("dcd", "xtc"):
            paths = _sample(folder, fmt)
            for name in ("md/extract-frames", "md/cluster-representative"):
                print(fmt, name)
                options: Payload = dict(last_ns=0.0008, extract_selection="index 0 2")
                if name == "md/cluster-representative":
                    options.update(cluster_selection="all")
                files = _execute(host, env, catalog.digest, tools[name], paths, options)
                assert ("representative_files" in files) == (name == "md/cluster-representative")
                _check(files, folder, fmt)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("python", type=Path)
    parser.add_argument("digest")
    args = parser.parse_args()
    with TemporaryDirectory() as root:
        qualify(HostEnvironment(args.python, Path(root) / "host", args.digest, threads=1))
