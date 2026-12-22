import hashlib
import io
import os
import shutil
from dataclasses import replace
from itertools import pairwise
from multiprocessing import get_context
from pathlib import Path
from typing import NamedTuple

import pytest
from neistra_api.settings import Settings
from neistra_api.trajectory_store import TrajectoryStore
from neistra_api.trajectory_types import managed_path


@pytest.fixture
def config(tmp_path: Path) -> Settings:
    root = tmp_path / "authorized"
    (root / "simulation").mkdir(parents=True)
    (root / "simulation/run.xtc").write_bytes(b"original")
    return Settings(data_dir=tmp_path / "data", database_url="sqlite://", trajectory_root=root)


def test_grant_reopen_and_identity(config: Settings, tmp_path: Path) -> None:
    store = TrajectoryStore(config)
    events: list[tuple[int, int]] = []
    source = store.link("simulation/run.xtc", lambda n, total: events.append((n, total)))
    store.publish(source)
    assert events == [(0, 8), (8, 8)]
    path = tmp_path / "authorized/simulation/run.xtc"
    assert TrajectoryStore(config).resolve(source) == path
    assert "simulation" not in source.model_dump_json()
    grant = config.data_dir / "trajectories/grants" / source.id
    assert str(tmp_path) not in grant.read_text()
    with pytest.raises(ValueError, match="disabled"):
        TrajectoryStore(replace(config, trajectory_root=None)).resolve(source)
    shutil.copytree(tmp_path / "authorized", tmp_path / "other")
    with pytest.raises(ValueError, match="unavailable"):
        TrajectoryStore(replace(config, trajectory_root=tmp_path / "other")).resolve(source)
    path.unlink()
    with pytest.raises(ValueError, match="unavailable") as missing:
        store.resolve(source)
    assert str(tmp_path) not in str(missing.value)
    path.write_bytes(b"replaced")
    with pytest.raises(ValueError, match="changed"):
        store.resolve(source)
    second = store.link("simulation/run.xtc")
    store.discard(second)
    assert path.read_bytes() == b"replaced"
    with pytest.raises(ValueError, match="unavailable"):
        store.resolve(second)


@pytest.mark.parametrize(
    "relative",
    [
        "../outside.xtc",
        "/etc/passwd",
        "file:///x",
        "C:/run.xtc",
        "x\\run.xtc",
        "./run.xtc",
        "",
        "simulation//run.xtc",
    ],
)
def test_reject_unsafe_links(config: Settings, relative: str) -> None:
    with pytest.raises(ValueError):
        TrajectoryStore(config).link(relative)


def test_unsafe_redirect_and_replacement(config: Settings, tmp_path: Path) -> None:
    target = tmp_path / "outside.xtc"
    target.write_bytes(b"original")
    root = tmp_path / "authorized"
    (root / "redirect").symlink_to(tmp_path, target_is_directory=True)
    (root / "redirect.xtc").symlink_to(target)
    store = TrajectoryStore(config)
    for unsafe in ["redirect/outside.xtc", "redirect.xtc"]:
        with pytest.raises(ValueError, match="redirect"):
            store.link(unsafe)

    def swap(done: int, size: int) -> None:
        if done == size:
            target.replace(root / "simulation/run.xtc")

    with pytest.raises(ValueError, match="changed"):
        store.link("simulation/run.xtc", swap)


def test_managed_copy_survives_reopen_and_restore(config: Settings) -> None:
    store = TrajectoryStore(config)
    data = b"abcde"
    source = store.copy(io.BytesIO(data), "test.dcd", len(data))
    assert source.sha256 == hashlib.sha256(data).hexdigest()
    path = managed_path(config.data_dir, source)
    assert path.read_bytes() == data
    store.publish(source)
    store.discard(source)
    assert TrajectoryStore(config).resolve(source) == path
    (config.data_dir / "trajectories/grants" / source.id).unlink()
    assert TrajectoryStore(config).resolve(source) == path
    path.write_bytes(b"edcba")
    with pytest.raises(ValueError, match="changed"):
        store.resolve(source)


def test_capacity_and_cancellation(config: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    class Disk(NamedTuple):
        free: int

    store = TrajectoryStore(config)
    with monkeypatch.context() as patch:
        patch.setattr(shutil, "disk_usage", lambda path: Disk(3))
        with pytest.raises(ValueError, match="free space"):
            store.copy(io.BytesIO(b"copy"), "file.xtc", 4)

    def cancel(done: int, size: int) -> None:
        if done > 0:
            assert done < size
            raise InterruptedError

    data = bytes(5 * 1024**2)
    with pytest.raises(InterruptedError):
        store.copy(io.BytesIO(data), "file.xtc", len(data), cancel)
    for size in (1, 5):
        with pytest.raises(ValueError):
            store.copy(io.BytesIO(b"copy"), "file.xtc", size)
    assert not any(p.is_file() for p in (config.data_dir / "trajectories").rglob("*"))


def _interrupt(config: Settings) -> None:
    store = TrajectoryStore(config)
    staged = store.copy(io.BytesIO(b"prior"), "prior.xtc", 5)
    (config.data_dir / "retained").write_text(staged.id)
    store.copy(io.BytesIO(b"lost"), "lost.xtc", 4)

    def stop(done: int, size: int) -> None:
        if done:
            os._exit(17)

    store.copy(io.BytesIO(b"data"), "test.dcd", 4, stop)


def test_process_death_recovery_preserves_live_and_retained_files(config: Settings) -> None:
    child = get_context("spawn").Process(target=_interrupt, args=(config,))
    child.start()
    child.join(15)
    assert child.exitcode == 17
    child.close()
    live = TrajectoryStore(config)
    source = live.copy(io.BytesIO(b"live"), "run.xtc", 4)
    retained = (config.data_dir / "retained").read_text()
    root = config.data_dir / "trajectories"
    TrajectoryStore(config).recover_interrupted({retained})
    assert sorted(p.read_bytes() for p in (root / "copies").iterdir()) == [b"live", b"prior"]
    assert live.resolve(source).read_bytes() == b"live"
    live.discard(source)
    assert not list((root / "pending").iterdir())
    assert (root / "copies" / (retained + ".xtc")).read_bytes() == b"prior"


def test_large_copy_beyond_structure_limit_is_bounded(config: Settings, tmp_path: Path) -> None:
    size = config.max_structure_file_bytes + 123
    store = TrajectoryStore(config)
    events: list[int] = []
    with (tmp_path / "large.dcd").open("w+b") as data:
        data.truncate(size)
        data.seek(0)
        source = store.copy(data, "large.dcd", size, lambda done, total: events.append(done))
    assert events[0] == 0 and events[-1] == size
    assert all(0 < b - a <= 4 * 1024**2 for a, b in pairwise(events))
    path = store.resolve(source)
    with path.open("rb") as stream:
        assert hashlib.file_digest(stream, "sha256").hexdigest() == source.sha256
    store.discard(source)
    assert not path.exists()
