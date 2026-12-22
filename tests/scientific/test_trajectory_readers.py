from pathlib import Path

import numpy as np
import pytest
from neistra_core.trajectory.reader import open_trajectory
from numpy.typing import NDArray
from openmm import Vec3
from openmm.app import DCDFile, Topology, XTCFile, element

from tests.support.trajectory_topology import write_topologies


def _trajectory(
    path: Path, particles: int = 15, periodic: bool = True
) -> list[NDArray[np.float64]]:
    topology = Topology()
    residue = topology.addResidue("SYS", topology.addChain())
    for _ in range(particles):
        topology.addAtom("C", element.carbon, residue)
    if periodic:
        topology.setPeriodicBoxVectors((Vec3(4, 0, 0), Vec3(1, 5, 0), Vec3(-1, 2, 6)))
    frames = []
    for i in range(3):
        frame = np.arange(particles * 3, dtype=float).reshape(particles, 3) / 37
        frame[0] = [-1, 0, i * 0.25]
        frame[1] = [0, 0, i * 0.25]
        frames.append(frame)
    if path.suffix == ".xtc":
        xtc = XTCFile(str(path), topology, 0.002, firstStep=100, interval=50)
        for frame in frames:
            xtc.writeModel(frame)
    else:
        with path.open("xb") as stream:
            dcd = DCDFile(stream, topology, 0.002, firstStep=100, interval=50)
            for frame in frames:
                dcd.writeModel(frame)
    return frames


@pytest.mark.parametrize("topology_index", [0, 1])
@pytest.mark.parametrize("extension", ["xtc", "dcd"])
def test_openmm_recordings_keep_particle_order(
    tmp_path: Path, topology_index: int, extension: str
) -> None:
    top = write_topologies(tmp_path)[topology_index]
    path = tmp_path / f"recording.{extension}"
    expected = _trajectory(path)
    originals = {p: p.read_bytes() for p in tmp_path.iterdir()}
    with open_trajectory(top, path) as reader:
        assert reader.topology.atom_count == 15
        assert len(reader.index.offsets) == 3
        assert reader.index.timing == ("recorded" if extension == "xtc" else "inferred")
        assert any("order" in message for message in reader.warnings)
        for i in (2, 0, 1, 0):
            frame = reader.read(i)
            assert frame.index == i
            assert frame.step == 100 + 50 * i
            assert frame.time_ps == pytest.approx(0.2 + 0.1 * i)
            assert not frame.xyz.flags.writeable
            assert frame.box is not None and not frame.box.flags.writeable
            assert not frame.warnings
            np.testing.assert_allclose(
                frame.box, [[40, 0, 0], [10, 50, 0], [-10, 20, 60]], atol=1e-6
            )
            np.testing.assert_allclose(
                frame.xyz, expected[i] * 10, atol=0.00501 if extension == "xtc" else 1e-6
            )
            assert np.linalg.norm(frame.xyz[0] - frame.xyz[1]) == pytest.approx(10)
            structure = reader.topology.structure(frame.xyz)
            assert [atom.source_index for atom in structure.atoms] == list(range(15))
            np.testing.assert_allclose(structure.active_coordinates, frame.xyz)
            assert any({b.atom_1_id, b.atom_2_id} == {1, 2} for b in structure.bonds)
        for invalid in [-1, 3]:
            with pytest.raises(IndexError):
                reader.read(invalid)
    with pytest.raises(ValueError, match="closed"):
        reader.read(0)
    assert originals == {p: p.read_bytes() for p in tmp_path.iterdir()}


@pytest.mark.parametrize("extension", ["xtc", "dcd"])
def test_nonperiodic_and_mismatched_input(tmp_path: Path, extension: str) -> None:
    top, _ = write_topologies(tmp_path)
    path = tmp_path / f"sample.{extension}"
    _trajectory(path, periodic=False)
    with open_trajectory(top, path) as reader:
        assert reader.read(1).box is None
    path.write_bytes(path.read_bytes()[:-1])
    with pytest.raises(ValueError, match="Truncated"):
        open_trajectory(top, path)
    other = tmp_path / f"other.{extension}"
    _trajectory(other, particles=14)
    with pytest.raises(ValueError, match="atom count"):
        open_trajectory(top, other)


def test_ambiguous_dcd_cell_has_no_periodic_basis(tmp_path: Path) -> None:
    top, _ = write_topologies(tmp_path)
    path = tmp_path / "sample.dcd"
    _trajectory(path)
    path.write_bytes(path.read_bytes().replace(b"Created by OpenMM", b"Created by CUSTOM"))
    with open_trajectory(top, path) as reader:
        frame = reader.read(0)
        assert frame.box is None
        assert any("convention" in message for message in frame.warnings)


def test_bad_positions_and_lost_decoder_cannot_publish_coordinates(tmp_path: Path) -> None:
    import struct

    top, _ = write_topologies(tmp_path)
    path = tmp_path / "bad.dcd"
    _trajectory(path, periodic=False)
    with path.open("r+b") as stream:
        stream.seek(280)
        stream.write(struct.pack("<f", float("nan")))
    with open_trajectory(top, path) as reader:
        with pytest.raises(ValueError, match="non-finite"):
            reader.read(0)
        assert reader.read(1).index == 1
        reader._process.kill()
        reader._process.join()
        with pytest.raises(ValueError, match="Cannot read frame 3"):
            reader.read(2)
        with pytest.raises(ValueError, match="closed"):
            reader.read(1)
