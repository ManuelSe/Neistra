import weakref
from pathlib import Path
from types import SimpleNamespace
from typing import cast

import numpy as np
import pytest
from neistra_core.trajectory.averaging import averaged
from neistra_core.trajectory.reader import RecordedFrame, TrajectoryReader
from neistra_core.trajectory.topology import read_topology
from neistra_core.trajectory.transforms import DisplaySettings, DisplayTransform

from tests.support.trajectory_topology import write_topologies


def _reader(
    path: Path,
    values: list[float],
    boxes: list[float | None] | None = None,
    boundaries: tuple[int, ...] = (),
) -> DisplayTransform:
    pdb, _ = write_topologies(path)

    def read(i: int) -> RecordedFrame:
        cell = boxes[i] if boxes is not None else None
        box = np.eye(3) * cell if cell else None
        xyz = np.zeros((15, 3), dtype=np.float32)
        xyz[:, 0] = values[i]
        warnings = ("Invalid periodic cell.",) if cell == 0 else ()
        return RecordedFrame(i, xyz, box, i * 0.5, i, warnings)

    table = SimpleNamespace(offsets=range(len(values)), times_ps=None, steps=None)
    reader = SimpleNamespace(read=read, index=table, topology=read_topology(pdb))
    return DisplayTransform(cast(TrajectoryReader, reader), boundaries)


def _noop() -> None:
    pass


@pytest.mark.parametrize("mode", ["off", "whole", "wrap", "continuous", "solvent"])
def test_crossing(tmp_path: Path, mode: str) -> None:
    transform = _reader(tmp_path, [9, 0, 1], [10, 10, 10])
    settings = DisplaySettings.model_validate({"pbc": mode, "show_box": True})
    sample, origin, count = averaged(transform, 1, settings, 3, 0, 2, _noop)
    assert count == 3 and sample.step == 1 and sample.time_ps == 0.5
    assert sample.box is not None and origin is not None
    np.testing.assert_allclose(sample.box, np.eye(3) * 10)
    np.testing.assert_allclose(origin, 0.0)
    assert not sample.xyz.flags.writeable
    np.testing.assert_allclose(sample.xyz[:, 0], 10 if mode == "continuous" else 0, atol=1e-6)
    if mode == "off":
        assert "automatically" in sample.warnings[0]


def test_changing_box(tmp_path: Path) -> None:
    # 9 -> 0 in an 11 Å box advances by 2, then 0 -> 1 advances by 1.
    transform = _reader(tmp_path, [9, 0, 1], [10, 11, 12])
    sample, _, _ = averaged(transform, 1, DisplaySettings(), 3, 0, 2, _noop)
    np.testing.assert_allclose(sample.xyz[:, 0], -1 / 3, atol=1e-7)


def test_range_and_seams(tmp_path: Path) -> None:
    transform = _reader(tmp_path, [0, 1, 4, 9, 16, 25, 36, 49, 64], boundaries=(5,))
    for index, start, end, count, expected in [
        (0, 0, 8, 1, 0),
        (1, 0, 8, 3, 5 / 3),
        (2, 0, 8, 5, 6),
        (2, 1, 7, 3, 14 / 3),
        (4, 0, 8, 1, 16),
        (5, 0, 8, 1, 25),
        (6, 0, 8, 3, 110 / 3),
        (6, 0, 4, 1, 36),
        (8, 0, 8, 1, 64),
    ]:
        frame, _, size = averaged(transform, index, DisplaySettings(), 33, start, end, _noop)
        assert count == size
        np.testing.assert_allclose(frame.xyz[:, 0], expected, rtol=1e-7)
    for window in (-1, 0, 2, 34, 35, True):
        with pytest.raises(ValueError, match="odd"):
            averaged(transform, 2, DisplaySettings(), window, 0, 8, _noop)


@pytest.mark.parametrize(
    "boxes,reason",
    [([10, 10, 10], "Ambiguous"), ([10, None, 10], "nonperiodic"), ([0, 0, 0], "invalid")],
)
def test_unresolved(tmp_path: Path, boxes: list[float | None], reason: str) -> None:
    transform = _reader(tmp_path, [0, 5, 1], boxes)
    with pytest.raises(ValueError, match=reason):
        averaged(transform, 1, DisplaySettings(), 3, 0, 2, _noop)
    frame, _, count = averaged(transform, 1, DisplaySettings(), 1, 0, 2, _noop)
    assert count == 1 and frame.xyz[0, 0] == 5


def test_fitted_stationary(tmp_path: Path) -> None:
    transform = _reader(tmp_path, [0, 1, 2])
    old = transform.reader.read
    base = np.zeros((15, 3), dtype=np.float32)
    base[:3] = np.eye(3)

    def moving(i: int) -> RecordedFrame:
        raw = old(i)
        rotation = np.linalg.matrix_power(
            np.array([[0.0, 1.0, 0.0], [-1.0, 0.0, 0.0], [0.0, 0.0, 1.0]]), i
        )
        raw.xyz[:] += base @ rotation
        return raw

    cast(SimpleNamespace, transform.reader).read = moving
    settings = DisplaySettings(fit="selection", fit_ids=(1, 2, 3))
    frame, _, _ = averaged(transform, 1, settings, 3, 0, 2, _noop)
    np.testing.assert_allclose(frame.xyz, base, atol=1e-7)


def test_cancel_midwindow(tmp_path: Path) -> None:
    transform = _reader(tmp_path, [0] * 33, [10] * 33)
    checks = 0

    def check() -> None:
        nonlocal checks
        checks += 1
        if checks == 21:
            raise InterruptedError

    with pytest.raises(InterruptedError):
        averaged(transform, 16, DisplaySettings(), 33, 0, 32, check)
    assert checks == 21


def test_live_recorded_buffers_are_bounded(tmp_path: Path) -> None:

    transform = _reader(tmp_path, [0] * 33, [10] * 33)
    original = transform.reader.read
    live: weakref.WeakValueDictionary[int, np.ndarray[tuple[int, int], np.dtype[np.float32]]] = (
        weakref.WeakValueDictionary()
    )
    peak = 0

    def track(i: int) -> RecordedFrame:
        nonlocal peak
        raw = original(i)
        live[id(raw.xyz)] = raw.xyz
        peak = max(peak, sum(a.nbytes for a in live.values()))
        return raw

    cast(SimpleNamespace, transform.reader).read = track
    frame, _, count = averaged(transform, 16, DisplaySettings(), 33, 0, 32, _noop)
    assert count == 33 and peak <= 5 * frame.xyz.nbytes


def test_average_retains_selected_solvent_image(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    transform = _reader(tmp_path, [9, 0, 1], [10, 10, 10])
    original = transform.reader.read

    def sample(index: int) -> RecordedFrame:
        frame = original(index)
        frame.xyz[:9, 0] = 9
        return frame

    monkeypatch.setattr(transform.reader, "read", sample)
    for mode, expected in [("wrap", 0), ("solvent", 10)]:
        settings = DisplaySettings.model_validate({"pbc": mode})
        frame, _, _ = averaged(transform, 1, settings, 3, 0, 2, _noop)
        np.testing.assert_allclose(frame.xyz[:9, 0], 9, atol=1e-6)
        np.testing.assert_allclose(frame.xyz[9:, 0], expected, atol=1e-6)
