import json
import struct
from pathlib import Path

import numpy as np
import pytest
from openmm.app.internal.xtc_utils import read_xtc

from tests.support.trajectory_benchmark import Reader, generate, positions, summary


def test_qualification_fixture_has_known_sample_order_time_and_units(tmp_path: Path) -> None:
    folder = tmp_path / "generated"
    generate(folder, atoms=15, frames=5)
    assert json.loads((folder / "dataset.json").read_text())["frames"] == 5
    # Only the small regression fixture uses the all-frames OpenMM helper.
    xyz, box, times, steps = read_xtc(bytes(folder / "frames.xtc"))
    np.testing.assert_array_equal(steps, [100, 150, 200, 250, 300])
    np.testing.assert_allclose(times, [0.2, 0.3, 0.4, 0.5, 0.6])
    np.testing.assert_allclose(box[:, :, 0], [[22, 0, 0], [1, 22, 0], [2, 3, 22]])
    dcd = (folder / "frames.dcd").read_bytes()
    assert dcd[4:8] == b"CORD"
    assert struct.unpack_from("<3i", dcd, 8) == (5, 100, 50)
    # Parse the Fortran records directly, independent of either candidate library.
    offset = 0

    def record() -> bytes:
        nonlocal offset
        (size,) = struct.unpack_from("<i", dcd, offset)
        data = dcd[offset + 4 : offset + 4 + size]
        offset += size + 8
        assert struct.unpack_from("<i", dcd, offset - 4) == (size,)
        return data

    record()
    record()
    assert struct.unpack("<i", record()) == (15,)
    for frame in range(5):
        assert len(record()) == 48
        decoded = np.column_stack([np.frombuffer(record(), dtype="<f4") for _ in range(3)])
        np.testing.assert_allclose(decoded, positions(15, frame) * 10, atol=1e-6)
        np.testing.assert_allclose(xyz[:, :, frame], positions(15, frame), atol=0.000501)
    assert offset == len(dcd)
    with pytest.raises(FileExistsError):
        generate(folder, atoms=15, frames=5)


def test_benchmark_rejects_invalid_inputs(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="compressed"):
        generate(tmp_path / "tiny", atoms=9, frames=5)
    with pytest.raises(ValueError, match="Unknown"):
        Reader(tmp_path / "invalid.dcd", "other")
    with pytest.raises(ValueError, match="Unknown"):
        Reader(tmp_path / "invalid.pdb", "mdtraj")
    for values in ([], [-1.0], [np.nan], [np.inf]):
        with pytest.raises(ValueError, match="Invalid timings"):
            summary(values)
    assert summary([0.0, 10.0, 20.0]) == {"p50_ms": 10.0, "p95_ms": 19.0}


@pytest.mark.parametrize("candidate", ["mdtraj", "MDAnalysis"])
@pytest.mark.parametrize("extension", ["xtc", "dcd"])
def test_reader_converts_and_detaches_the_requested_frame(
    monkeypatch: pytest.MonkeyPatch, candidate: str, extension: str
) -> None:
    from types import SimpleNamespace
    from unittest.mock import MagicMock

    source = np.arange(30, dtype=np.float32).reshape((10, 3))
    handle = MagicMock()
    handle.__len__.return_value = 5
    handle.read.return_value = (
        (source[None, :, :],) if candidate == "mdtraj" else SimpleNamespace(x=source, xyz=source)
    )
    module = MagicMock()
    for factory in ("XTCTrajectoryFile", "DCDTrajectoryFile", "XTCFile", "DCDFile"):
        getattr(module, factory).return_value = handle
    monkeypatch.setattr("tests.support.trajectory_benchmark.import_module", lambda _: module)
    with Reader(Path(f"frames.{extension}"), candidate) as reader:
        assert reader.index() == 5
        for index in [-1, 5]:
            with pytest.raises(IndexError):
                reader.read(index)
        xyz = reader.read(3)
        handle.seek.assert_called_once_with(3)
        assert xyz.flags.c_contiguous and xyz.dtype == np.dtype("<f4")
        assert not np.shares_memory(xyz, source)
        np.testing.assert_array_equal(xyz, source * (10 if extension == "xtc" else 1))
    handle.close.assert_called_once()
