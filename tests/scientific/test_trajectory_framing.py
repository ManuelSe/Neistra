import struct
from pathlib import Path

import numpy as np
import pytest
from neistra_core.trajectory import framing
from openmm.app import DCDFile, Topology, XTCFile

from tests.support.trajectory_benchmark import generate


@pytest.mark.parametrize("extension", ["xtc", "dcd"])
def test_openmm_frame_index(tmp_path: Path, extension: str) -> None:
    folder = tmp_path / "case"
    generate(folder, 15, 5)
    path = folder / f"frames.{extension}"
    original = path.read_bytes()
    events = []
    result = framing.scan(path, 15, lambda done, size: events.append((done, size)))
    assert events[0] == (0, len(original))
    assert events[-1] == (len(original), len(original))
    assert result.offsets.dtype == np.int64
    assert len(result.offsets) == 5
    assert result.times_ps is not None
    assert result.steps is not None
    np.testing.assert_allclose(result.times_ps, [0.2, 0.3, 0.4, 0.5, 0.6], rtol=1e-6)
    np.testing.assert_array_equal(result.steps, [100, 150, 200, 250, 300])
    if extension == "xtc":
        assert result.timing == "recorded"
        for offset in result.offsets:
            assert struct.unpack_from(">ii", original, offset) == (1995, 15)
    else:
        assert result.dcd_openmm and result.dcd_periodic
        assert result.timing == "inferred"
        np.testing.assert_array_equal(result.offsets, 276 + 260 * np.arange(5))
    with pytest.raises(ValueError, match="atom count"):
        framing.scan(path, 16)
    assert path.read_bytes() == original
    path.write_bytes(original[:-1])
    with pytest.raises(ValueError, match="Truncated"):
        framing.scan(path, 15)
    path.write_bytes(original + b"!")
    with pytest.raises(ValueError):
        framing.scan(path, 15)


@pytest.mark.parametrize("atoms", [1, 9, 10])
def test_small_nonperiodic_openmm(tmp_path: Path, atoms: int) -> None:
    top = Topology()
    residue = top.addResidue("SYS", top.addChain())
    for _ in range(atoms):
        top.addAtom("C", None, residue)
    xtc = XTCFile(str(tmp_path / "frames.xtc"), top, 0.002)
    with (tmp_path / "frames.dcd").open("wb") as file:
        dcd = DCDFile(file, top, 0.002)
        for frame in range(3):
            coords = np.arange(atoms * 3).reshape((-1, 3)) * 0.1 + frame
            dcd.writeModel(coords)
            xtc.writeModel(coords)
    result = framing.scan(tmp_path / "frames.xtc", atoms)
    assert len(result.offsets) == 3
    if atoms <= 9:
        np.testing.assert_array_equal(result.offsets, np.arange(3) * (56 + 12 * atoms))
    assert not framing.scan(tmp_path / "frames.dcd", atoms).dcd_periodic


@pytest.mark.parametrize(
    ("extension", "offset", "value"),
    [
        ("xtc", 0, 100),
        ("xtc", 4, 14),
        ("xtc", 52, 20),
        ("xtc", 56, 0),
        ("xtc", 60, 2**31 - 1),
        ("xtc", 84, 8),
        ("xtc", 88, 2**31 - 1),
        ("dcd", 0, 164),
        ("dcd", 8, 99999),
        ("dcd", 40, 1),
        ("dcd", 52, 1),
        ("dcd", 96, -1),
        ("dcd", 276, 40),
        ("dcd", 332, 56),
        ("dcd", 396, 56),
    ],
)
def test_reject_bad_framing(tmp_path: Path, extension: str, offset: int, value: int) -> None:
    folder = tmp_path / "case"
    generate(folder, 15, 3)
    path = folder / f"frames.{extension}"
    source = bytearray(path.read_bytes())
    struct.pack_into(">i" if extension == "xtc" else "<i", source, offset, value)
    path.write_bytes(source)
    with pytest.raises(ValueError):
        framing.scan(path, 15)


def test_ambiguous_metadata_and_changed_count(tmp_path: Path) -> None:
    folder = tmp_path / "case"
    generate(folder, 15, 3)
    dcd = folder / "frames.dcd"
    source = bytearray(dcd.read_bytes())
    source[100] = 0
    struct.pack_into("<f", source, 44, float("nan"))
    dcd.write_bytes(source)
    result = framing.scan(dcd, 15)
    assert not result.dcd_openmm and result.timing == "unknown"
    assert result.times_ps is None and len(result.warnings) == 2
    xtc = folder / "frames.xtc"
    offset = int(framing.scan(xtc, 15).offsets[1])
    source = bytearray(xtc.read_bytes())
    struct.pack_into(">f", source, offset + 12, 0)
    xtc.write_bytes(source)
    assert framing.scan(xtc, 15).warnings
    struct.pack_into(">i", source, offset + 4, 16)
    xtc.write_bytes(source)
    with pytest.raises(ValueError, match="atom count"):
        framing.scan(xtc, 15)


@pytest.mark.parametrize("extension", ["xtc", "dcd"])
def test_abort_during_index(
    tmp_path: Path, extension: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    folder = tmp_path / "case"
    generate(folder, 15, 3)
    path = folder / f"frames.{extension}"

    def cancel(done: int, total: int) -> None:
        if done:
            assert done < total
            raise InterruptedError

    with pytest.raises(InterruptedError):
        framing.scan(path, 15, cancel)
    monkeypatch.setattr(framing, "MAX_FRAMES", 2)
    with pytest.raises(ValueError, match="2"):
        framing.scan(path, 15)
