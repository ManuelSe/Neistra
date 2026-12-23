import hashlib
import struct
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

import numpy as np
import pytest
from neistra_api import trajectory_index
from neistra_api.trajectory_index import indexed
from neistra_api.trajectory_types import TrajectorySource

from tests.support.trajectory_benchmark import generate


def _source(path: Path) -> TrajectorySource:
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    return TrajectorySource(
        id=str(uuid4()), name=path.name, size=path.stat().st_size, mode="link", sha256=digest
    )


@pytest.mark.parametrize("suffix", ["xtc", "dcd"])
def test_reuse_progress_and_rebuild(tmp_path: Path, suffix: str) -> None:
    generate(tmp_path / "run", 20, 5)
    path = tmp_path / f"run/frames.{suffix}"
    source = _source(path)
    cache = tmp_path / "cache"
    events: list[int] = []

    def progress(done: int, total: int) -> None:
        assert total == source.size
        events.append(done)

    initial, hit = indexed(cache, path, source, 20, progress)
    assert not hit and len(events) == 6 and events[-1] == source.size
    events.clear()
    warm, hit = indexed(cache, path, source, 20, progress)
    assert hit and events == [source.size]
    np.testing.assert_array_equal(warm.offsets, initial.offsets)
    np.testing.assert_array_equal(warm.steps, initial.steps)
    np.testing.assert_array_equal(warm.times_ps, initial.times_ps)
    assert (warm.dcd_openmm, warm.dcd_periodic, warm.warnings, warm.timing) == (
        initial.dcd_openmm,
        initial.dcd_periodic,
        initial.warnings,
        initial.timing,
    )
    (entry,) = cache.iterdir()
    original = entry.read_bytes()
    for bad in (original[:-1], original[:-33] + bytes(33), b'{"count":999999999}'):
        entry.write_bytes(bad)
        assert not indexed(cache, path, source, 20)[1]
        assert entry.read_bytes() == original
    with pytest.raises(ValueError, match="atom count"):
        indexed(cache, path, source, 19)
    path.write_bytes(path.read_bytes()[:-1])
    with pytest.raises(ValueError, match="changed"):
        indexed(cache, path, source, 20)
    with pytest.raises(ValueError, match="Truncated"):
        indexed(cache, path, _source(path), 20)


def test_cancel_concurrent_eviction(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    cache = tmp_path / "cache"
    generate(tmp_path / "run", 20, 5)
    path = tmp_path / "run/frames.xtc"
    source = _source(path)

    def cancel(done: int, total: int) -> None:
        if done:
            raise InterruptedError

    with pytest.raises(InterruptedError):
        indexed(cache, path, source, 20, cancel)
    assert not cache.exists()
    with ThreadPoolExecutor(max_workers=4) as pool:
        tables = list(pool.map(lambda _: indexed(cache, path, source, 20)[0], range(12)))
    assert len(list(cache.iterdir())) == 1
    assert all(np.array_equal(t.offsets, tables[0].offsets) for t in tables)
    with pytest.raises(InterruptedError):
        indexed(cache, path, source, 20, cancel)
    monkeypatch.setattr(trajectory_index, "_MAX_BYTES", next(cache.iterdir()).stat().st_size)
    # Different bytes of the same size and name must never reuse an older table.
    data = bytearray(path.read_bytes())
    struct.pack_into(">i", data, 8, 123)
    path.write_bytes(data)
    changed, hit = indexed(cache, path, _source(path), 20)
    assert not hit and changed.steps is not None and changed.steps[0] == 123
    assert len(list(cache.iterdir())) == 1


def test_sparse_dcd_offsets_cross_four_gib(tmp_path: Path) -> None:
    path = tmp_path / "deep.dcd"
    atoms, frames = 1_000_000, 360
    with path.open("wb") as stream:
        stream.write(
            struct.pack("<i4s9if11i", 84, b"CORD", frames, *([0] * 8), 0.0, *([0] * 9), 24, 84)
        )
        stream.write(struct.pack("<ii80s4i", 84, 1, b"test", 84, 4, atoms, 4))
        first = stream.tell()
        marker = struct.pack("<i", 4 * atoms)
        for _ in range(3 * frames):
            stream.write(marker)
            stream.seek(4 * atoms, 1)
            stream.write(marker)
    cache = tmp_path / "index"
    source = _source(path)
    for expected in (False, True):
        index, hit = indexed(cache, path, source, atoms)
        assert hit == expected
        assert index.offsets[0] == first
        assert index.offsets[-1] == source.size - (12 * atoms + 24) > 2**32
        assert index.times_ps is None and index.steps is None


def test_replaced_path_during_scan_is_not_cached(tmp_path: Path) -> None:
    generate(tmp_path / "run", 20, 5)
    path = tmp_path / "run/frames.xtc"
    source = _source(path)
    cache = tmp_path / "cache"

    def replace(done: int, total: int) -> None:
        if done == total:
            replacement = tmp_path / "new.xtc"
            replacement.write_bytes(path.read_bytes())
            replacement.replace(path)

    with pytest.raises(ValueError, match="changed"):
        indexed(cache, path, source, 20, replace)
    assert not cache.exists()
