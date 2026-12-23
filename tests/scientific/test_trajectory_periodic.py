from dataclasses import replace
from itertools import product
from pathlib import Path

import numpy as np
import pytest
from neistra_core.trajectory.periodic import Periodic, checked_box, nearest
from neistra_core.trajectory.topology import TrajectoryTopology, read_topology

from tests.support.trajectory_topology import write_topologies


@pytest.fixture
def topology(tmp_path: Path) -> TrajectoryTopology:
    return read_topology(write_topologies(tmp_path)[0])


def test_skew_cell_nearest_image() -> None:
    cell = np.array([[10.0, 0, 0], [4, 10, 0], [0, 0, 10]])
    d = np.array([[6.86, 4.9, 0]])
    np.testing.assert_allclose(nearest(d, cell), [[-3.14, 4.9, 0]], atol=1e-12)
    rng = np.random.default_rng(4242)
    for _ in range(12):
        cell = np.eye(3) * 10 + np.tril(rng.uniform(-5, 5, (3, 3)), k=-1)
        delta = rng.uniform(-2, 2, (40, 3)) @ cell
        # Exhaustively compare translations well outside the sampled fractional range.
        shifts = np.array(list(product(range(-6, 7), repeat=3))) @ cell
        distance = np.linalg.norm(delta[:, None] - shifts, axis=2)
        expected = delta - shifts[distance.argmin(axis=1)]
        np.testing.assert_allclose(nearest(delta, cell), expected, atol=1e-12, rtol=0)


def test_bad_cells_and_ambiguous_jumps() -> None:
    for invalid in (None, np.zeros((3, 3)), np.eye(3) * np.nan, np.diag([1.0, 1.0, -1.0])):
        with pytest.raises(ValueError, match="cell"):
            checked_box(invalid)
    for tilt in (0.0, 4.0):
        with pytest.raises(ValueError, match="Ambiguous"):
            nearest(np.array([[5.0, 0, 0]]), np.array([[10.0, 0, 0], [tilt, 10, 0], [0, 0, 10]]))


def test_whole_wrap_and_reimage(topology: TrajectoryTopology) -> None:
    p = Periodic(topology)
    cell = 10 * np.eye(3)
    xyz = np.zeros((15, 3))
    xyz[:9, 0] = 11.0
    xyz[9:12, 0] = [9.9, 0.1, 0.3]
    xyz[12:, 0] = [2.0, 2.2, 1.8]
    original = xyz.copy()
    whole, _ = p.apply(xyz, cell, "whole")
    np.testing.assert_allclose(whole[9:12, 0], [9.9, 10.1, 10.3])
    wrapped, _ = p.apply(xyz, cell, "wrap")
    np.testing.assert_allclose(wrapped[9:12, 0], [-0.1, 0.1, 0.3])
    imaged, _ = p.apply(xyz, cell, "solvent")
    np.testing.assert_allclose(imaged[:9], xyz[:9])
    np.testing.assert_allclose(imaged[12:, 0], [12.0, 12.2, 11.8])
    np.testing.assert_array_equal(xyz, original)


def test_changing_cell_continuity(topology: TrajectoryTopology) -> None:
    p = Periodic(topology)
    xyz = np.zeros((15, 3))
    xyz[9:12, 0] = [9.0, 9.1, 8.9]
    _, state = p.apply(xyz, 10 * np.eye(3), "continuous")
    xyz[9:12, 0] = [0.0, 0.1, 9.9]
    result, state = p.apply(xyz, 10 * np.eye(3), "continuous", state)
    np.testing.assert_allclose(result[9:12, 0], [10.0, 10.1, 9.9])
    xyz[9:12, 0] = [11.0, 11.1, 10.9]
    result, _ = p.apply(xyz, 12 * np.eye(3), "continuous", state)
    np.testing.assert_allclose(result[9:12, 0], [9.0, 9.1, 8.9])


def test_connectivity_and_cycle(topology: TrajectoryTopology) -> None:
    with pytest.raises(ValueError, match="connectivity"):
        Periodic(replace(topology, edges=topology.edges[:-1]))
    line = np.arange(9) * 3.1
    xyz = np.zeros((15, 3))
    xyz[:9, 0] = line % 10
    chain = tuple((i, i + 1) for i in range(1, 9)) + tuple(e for e in topology.edges if e[0] > 9)
    p = Periodic(replace(topology, edges=chain))
    result, _ = p.apply(xyz, 10 * np.eye(3), "whole")
    np.testing.assert_allclose(result[:9, 0], line, atol=1e-12)
    cycle = Periodic(replace(topology, edges=(*chain, (1, 9))))
    with pytest.raises(ValueError, match="cycle"):
        cycle.apply(xyz, 10 * np.eye(3), "whole")
