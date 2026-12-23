from pathlib import Path
from types import SimpleNamespace
from typing import cast

import numpy as np
import pytest
from neistra_core.trajectory.reader import RecordedFrame, TrajectoryReader
from neistra_core.trajectory.topology import read_topology
from neistra_core.trajectory.transforms import DisplaySettings, DisplayTransform, rigid_fit
from numpy.typing import NDArray

from tests.support.trajectory_topology import write_topologies

ROTATION = np.array([[0.0, 1.0, 0.0], [-1.0, 0.0, 0.0], [0.0, 0.0, 1.0]])
SHIFT = np.array([4.0, 2.0, 1.0])


def _samples(tmp_path: Path, positions: list[NDArray[np.float64]]) -> DisplayTransform:
    pdb, _ = write_topologies(tmp_path)
    topology = read_topology(pdb)

    def read(i: int) -> RecordedFrame:
        return RecordedFrame(i, positions[i].astype(np.float32), np.eye(3) * 10, i * 0.1, i, ())

    reader = SimpleNamespace(
        topology=topology,
        read=read,
        index=SimpleNamespace(offsets=range(len(positions)), times_ps=None, steps=None),
    )
    return DisplayTransform(cast(TrajectoryReader, reader))


def _noop() -> None:
    pass


def test_planar_fit_and_reflection() -> None:
    target = np.array([[0.0, 0.0, 0.0], [3.0, 0.0, 0.0], [0.0, 2.0, 0.0], [0.0, 0.0, 1.0]])
    for n in [3, 4]:
        moving = target[:n] @ ROTATION + SHIFT
        rotation, translation = rigid_fit(moving, target[:n])
        np.testing.assert_allclose(moving @ rotation + translation, target[:n], atol=1e-12)
        assert np.linalg.det(rotation) == pytest.approx(1)
    mirrored = target * [-1, 1, 1]
    rotation, translation = rigid_fit(mirrored, target)
    assert np.linalg.det(rotation) == pytest.approx(1)
    assert np.linalg.norm(mirrored @ rotation + translation - target) > 0.1
    for a, b in [(np.zeros_like(target), target), (target, np.zeros_like(target))]:
        with pytest.raises(ValueError, match="noncollinear"):
            rigid_fit(a, b)


def test_selection_fit_center_and_box(tmp_path: Path) -> None:
    base = np.zeros((15, 3))
    base[:3] = np.eye(3)
    base[9:] = [2.0, 1.0, 3.0]
    moved = base @ ROTATION + SHIFT
    transform = _samples(tmp_path, [base, moved])
    settings = DisplaySettings(
        fit="selection", fit_ids=(3, 1, 2), center="molecule", center_ids=(1,), show_box=True
    )
    frame, origin = transform.sample(1, settings, _noop)
    centroid = base[:9].mean(axis=0)
    # One float32 rounding at the viewer boundary.
    np.testing.assert_allclose(frame.xyz, base - centroid, atol=2e-7)
    assert frame.box is not None and origin is not None
    np.testing.assert_allclose(frame.box, ROTATION.T * 10, atol=1e-12)
    np.testing.assert_allclose(origin, -SHIFT @ ROTATION.T - centroid, atol=1e-12)
    assert not frame.xyz.flags.writeable and frame.time_ps == 0.1 and frame.step == 1
    original, hidden = transform.sample(1, DisplaySettings(), _noop)
    np.testing.assert_array_equal(original.xyz, moved)
    assert hidden is None
    for center, expected in [
        ("system", base.mean(axis=0)),
        ("ligand", centroid),
        ("selection", base[1]),
    ]:
        configured = DisplaySettings.model_validate({"center": center, "center_ids": [2]})
        result, _ = transform.sample(0, configured, _noop)
        np.testing.assert_allclose(result.xyz, base - expected, atol=2e-7)
    with pytest.raises(ValueError, match="one molecule"):
        transform.sample(1, DisplaySettings(center="molecule", center_ids=(1, 10)), _noop)
    with pytest.raises(ValueError, match="No atoms"):
        transform.sample(1, DisplaySettings(fit="ca"), _noop)


def test_invalid_identity_and_reference() -> None:
    for invalid in [
        DisplaySettings(fit="selection", fit_ids=(1, 2, 2)),
        DisplaySettings(fit="selection", fit_ids=(1, 2)),
        DisplaySettings(center="selection", center_ids=(99,)),
        DisplaySettings(center="molecule"),
        DisplaySettings(reference=2),
    ]:
        with pytest.raises(ValueError):
            invalid.validate_for(15, 2)


def test_random_continuous_replay_and_cancel(tmp_path: Path) -> None:
    positions = [np.full((15, 3), float((9 + i) % 10)) for i in range(400)]
    transform = _samples(tmp_path, positions)
    settings = DisplaySettings(pbc="continuous")
    calls = 0

    def check() -> None:
        nonlocal calls
        calls += 1
        if calls == 78:
            raise InterruptedError

    with pytest.raises(InterruptedError):
        transform.sample(392, settings, check)
    for i in [0, 1, 2, 399, 398, 397, 3, 261, 16]:
        frame, _ = transform.sample(i, settings, _noop)
        np.testing.assert_allclose(frame.xyz, 9 + i, atol=1e-6)
        assert "undersampled" in frame.warnings[0]
    assert len(transform._anchors) <= 256 and transform._bytes <= 64 * 1024**2


def test_protein_groups_and_nonzero_reference(tmp_path: Path) -> None:
    # Three noncollinear alpha carbons. Deliberately move only H so including it
    # in any protein fit changes the result.
    records = []
    for i in range(15):
        atom = ["N", "CA", "C", "O", "H"][i % 5]
        records.append(
            f"ATOM  {i + 1:5d} {atom:>4} ALA A{i // 5 + 1:4d}    "
            f"{i:8.3f}{0:8.3f}{0:8.3f}{1:6.2f}{0:6.2f}          {atom[0]:>2}"
        )
    pdb = tmp_path / "protein.pdb"
    pdb.write_text("\n".join(records) + "\nEND\n")
    base = np.arange(45, dtype=np.float64).reshape(15, 3)
    base[1::5] = np.eye(3)
    reference = base @ ROTATION + SHIFT
    reference[4::5] += 10

    def read(i: int) -> RecordedFrame:
        return RecordedFrame(i, [base, reference][i].astype(np.float32), None, None, None, ())

    reader = SimpleNamespace(
        topology=read_topology(pdb), read=read, index=SimpleNamespace(offsets=range(2))
    )
    transform = DisplayTransform(cast(TrajectoryReader, reader))
    for fit in ("backbone", "ca", "heavy"):
        settings = DisplaySettings.model_validate(dict(fit=fit, reference=1, center="protein"))
        _, xyz, _, _, _ = transform.coordinates(0, settings, _noop)
        expected = (base - base.mean(axis=0)) @ ROTATION
        np.testing.assert_allclose(xyz, expected, atol=1e-10, rtol=0)
    with pytest.raises(ValueError):
        transform.sample(0, DisplaySettings(show_box=True), _noop)


@pytest.mark.parametrize("reason", ["time", "step", "segment", "unknown"])
def test_continuous_span_boundaries(tmp_path: Path, reason: str) -> None:
    positions = [np.full((15, 3), float(x)) for x in [8, 9, 0, 1, 2]]
    reader = _samples(tmp_path, positions).reader
    table = cast(SimpleNamespace, reader.index)
    if reason == "time":
        table.times_ps = np.array([0.0, 1.0, 1.0, 2.0, 3.0])
    elif reason == "step":
        table.steps = np.array([0, 100, 0, 100, 200])
    transform = DisplayTransform(reader, (2,) if reason == "segment" else ())
    discontinuous = reason != "unknown"
    assert transform.span(1) == (0, 1 if discontinuous else 4)
    assert transform.span(2) == (2 if discontinuous else 0, 4)
    for i in (1, 4, 2, 0, 3):
        frame, _ = transform.sample(i, DisplaySettings(pbc="continuous"), _noop)
        reset = discontinuous and i >= 2
        np.testing.assert_allclose(frame.xyz, i + 8 - (10 if reset else 0), atol=1e-6)
        assert any("reset" in warning for warning in frame.warnings) is reset
