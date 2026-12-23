"""A small CI replica of the local ~100 GB DCD qualification."""

import hashlib
from pathlib import Path

import numpy as np
import pytest
from neistra_core.trajectory.reader import open_trajectory
from openmm import unit
from openmm.app import DCDFile, PDBFile

from tests.support.trajectory_large import generate, positions


def test_large_replica(tmp_path: Path) -> None:
    waters, frames = 5, 1450
    result = generate(tmp_path, frames, waters)
    pdb, dcd = tmp_path / "large.pdb", tmp_path / "large.dcd"
    assert result["dcd_sha256"] == hashlib.sha256(dcd.read_bytes()).hexdigest()
    assert dcd.stat().st_size == 276 + frames * (12 * 1016 + 24)
    assert dcd.stat().st_blocks * 512 >= dcd.stat().st_size
    reference = PDBFile(str(pdb))
    # Half a binary32 ULP around the largest PDB coordinate (46 Å).
    np.testing.assert_allclose(
        np.asarray(reference.positions.value_in_unit(unit.angstrom)),
        positions(0, waters),
        rtol=0,
        atol=2e-6,
    )
    expected = tmp_path / "openmm.dcd"
    with expected.open("xb") as stream:
        writer = DCDFile(stream, reference.topology, 0.002, interval=500)
        writer.writeModel(positions(0, waters).astype(np.float64) / 10)
        writer.writeModel(positions(1, waters).astype(np.float64) / 10)
    with dcd.open("rb") as stream:
        stream.seek(276)
        payload = expected.read_bytes()[276:]
        assert stream.read(len(payload)) == payload
    with open_trajectory(pdb, dcd) as reader:
        assert reader.topology.sites[901].name == "C11"
        for i in [1449, 0, 65, 137, 1, 1400]:
            sample = reader.read(i)
            assert sample.step == 500 * i and sample.time_ps == pytest.approx(i)
            assert sample.box is None
            np.testing.assert_array_equal(sample.xyz, positions(i, waters))


def test_reproducible_headers_and_payload(tmp_path: Path) -> None:
    first = generate(tmp_path / "one", 3, 1)
    second = generate(tmp_path / "two", 3, 1)
    for key in ["pdb_sha256", "dcd_sha256"]:
        assert first[key] == second[key]
