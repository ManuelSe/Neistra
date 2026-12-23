"""An ordered timeline never drops, sorts or retimes source frames."""

from dataclasses import replace
from pathlib import Path

import numpy as np
import pytest
from neistra_core.trajectory.averaging import averaged
from neistra_core.trajectory.framing import MAX_FRAMES, FrameIndex, scan
from neistra_core.trajectory.timeline import TimelineReader
from neistra_core.trajectory.topology import read_topology
from neistra_core.trajectory.transforms import DisplaySettings, DisplayTransform
from openmm.app import DCDFile, Topology, XTCFile, element

from tests.support.trajectory_topology import write_topologies


def _index(*steps: int) -> FrameIndex:
    return FrameIndex(
        np.arange(len(steps), dtype=np.int64) * 500,
        np.array(steps, dtype=np.float32).astype(np.float64) / 10,
        np.array(steps, dtype=np.int64),
        (),
        "recorded",
    )


@pytest.mark.parametrize(
    ("right", "expected"),
    [
        (_index(6, 8), "continuous"),
        (_index(4, 6), "overlap"),
        (_index(5, 7), "overlap"),
        (_index(1, 3), "restart"),
        (_index(8, 10), "gap"),
        (_index(6, 9), "uncertain"),
        (_index(6), "uncertain"),
        (replace(_index(6, 8), timing="inferred"), "uncertain"),
        (replace(_index(6, 8), steps=None), "uncertain"),
        (replace(_index(6, 8), times_ps=np.array([0.8, 1.0])), "uncertain"),
    ],
)
def test_seams(tmp_path: Path, right: FrameIndex, expected: str) -> None:
    topology = read_topology(write_topologies(tmp_path)[0])
    left = _index(0, 2, 4)
    with TimelineReader(topology, [(Path("a"), left), (Path("b"), right)]) as timeline:
        assert timeline.seams == (expected,)
        assert timeline.boundaries == (() if expected == "continuous" else (3,))
        end = 2 + len(right.offsets) if expected == "continuous" else 2
        assert DisplayTransform(timeline).span(2) == (0, end)
        assert left.times_ps is not None and right.times_ps is not None
        np.testing.assert_array_equal(timeline.index.times_ps, [*left.times_ps, *right.times_ps])


def test_incomplete_clock_preserves_internal_resets(tmp_path: Path) -> None:
    topology = read_topology(write_topologies(tmp_path)[0])
    left = replace(_index(1, 2, 3, 4), times_ps=np.array([0.1, 0.2, 0.1, 0.2]))
    right = replace(_index(5, 6), timing="unknown", steps=None, times_ps=None)
    with TimelineReader(topology, [(Path("a"), left), (Path("b"), right)]) as timeline:
        assert timeline.seams == ("uncertain",)
        assert timeline.index.times_ps is None and timeline.index.steps is None
        assert DisplayTransform(timeline).span(2) == (2, 3)


def test_limits(tmp_path: Path) -> None:
    topology = read_topology(write_topologies(tmp_path)[0])
    with pytest.raises(ValueError, match="nonempty"):
        TimelineReader(topology, [])
    with pytest.raises(ValueError, match="nonempty"):
        TimelineReader(topology, [(Path("a"), _index())])
    huge = replace(_index(), offsets=np.broadcast_to(np.int64(0), (MAX_FRAMES,)))
    with pytest.raises(ValueError, match="limit"):
        TimelineReader(topology, [(Path("a"), huge), (Path("b"), _index(1))])


def test_real_codecs_reverse_and_average_at_gap(tmp_path: Path) -> None:
    topology = read_topology(write_topologies(tmp_path)[0])
    model = Topology()
    residue = model.addResidue("SYS", model.addChain())
    for _ in range(15):
        model.addAtom("C", element.carbon, residue)
    parts = []
    for first, suffix in [(0, "xtc"), (3, "xtc"), (8, "xtc"), (11, "dcd")]:
        path = tmp_path / f"part-{first}.{suffix}"
        frames = [np.full((15, 3), step / 10) for step in range(first, first + 3)]
        if suffix == "xtc":
            xtc = XTCFile(str(path), model, 0.1, firstStep=first, interval=1)
            for xyz in frames:
                xtc.writeModel(xyz)
        else:
            with path.open("xb") as out:
                dcd = DCDFile(out, model, 0.1, firstStep=first, interval=1)
                for xyz in frames:
                    dcd.writeModel(xyz)
        parts.append((path, scan(path, topology.atom_count)))

    with TimelineReader(topology, parts) as reader:
        assert reader.segment_frames == (3, 3, 3, 3)
        assert reader.seams == ("continuous", "gap", "uncertain")
        assert reader.boundaries == (6, 9)
        assert reader.index.timing == "unknown"
        transform = DisplayTransform(reader)
        assert transform.span(2) == (0, 5)
        assert transform.span(6) == (6, 8)
        for i, expected in [(11, 13), (9, 11), (8, 10), (6, 8), (5, 5), (3, 3), (0, 0)]:
            assert reader.locate(i) == divmod(i, 3)
            frame = reader.read(i)
            assert frame.index == i and frame.step == expected
            assert frame.time_ps == pytest.approx(expected / 10)
            # OpenMM XTC precision is 0.001 nm. The output is in angstroms.
            np.testing.assert_allclose(frame.xyz, expected, atol=0.00501)
        for i in (-1, 12):
            with pytest.raises(IndexError):
                reader.read(i)
        frame, _, count = averaged(transform, 5, DisplaySettings(), 3, 0, 11, lambda: None)
        assert count == 1
        np.testing.assert_allclose(frame.xyz, 5, atol=0.00501)
    reader.close()
    with pytest.raises(ValueError, match="closed"):
        reader.read(0)
