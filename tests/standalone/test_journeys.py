"""Cross-command acceptance with isolated application state and real recovery files."""

import os
import sqlite3
from pathlib import Path

import pytest

from launcher import config, storage, update


def test_recover_before_normal_discovery(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    for key in list(os.environ):
        if key.startswith(("NEISTRA_", "MOLWEAVE_")):
            monkeypatch.delenv(key)
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    home, root, data = tmp_path / "home", tmp_path / "app", tmp_path / "data"
    data.mkdir()
    db = data / "neistra.db"
    identity = dict(data=str(data), root=str(root), db_path=str(db))
    with sqlite3.connect(db) as c:
        c.execute("create table projects (title)")
        c.execute("insert into projects values ('protein and ligand')")
    with storage.lease(home, root, data, db):
        snapshot = storage.backup(home, data, db)
        journal = storage._state() / (storage._identity(db) + ".migration")
        journal.write_text(str(snapshot), encoding="utf8")
    db.write_bytes(b"interrupted")
    assert config.store(home, root, identity) == (data, db)
    with storage.lease(home, root, data, db):
        storage.restore(snapshot, data, db)
        journal.unlink()
    assert config.store(home, root, identity) == (data, db)
    with sqlite3.connect(db) as c:
        assert c.execute("select title from projects").fetchone() == ("protein and ligand",)


def test_committed_pointer_never_reverts_new_data(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    root, data = tmp_path / "new", tmp_path / "data"
    db = data / "db"
    data.mkdir()
    with storage.lease(tmp_path, root, data, db):
        snap = storage.backup(tmp_path, data, db)
        config.save(
            storage.activation(tmp_path),
            dict(
                old=str(tmp_path / "old"),
                new=str(root),
                data=str(data),
                db=str(db),
                snapshot=str(snap),
            ),
        )
        (data / "saved").write_bytes(b"new")
        update.recover(tmp_path, root, data, db)
    assert (data / "saved").read_bytes() == b"new"


def test_failed_probe_cannot_block_other_stores(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))

    def fail(*args: Path) -> None:
        raise OSError("disk full")

    monkeypatch.setattr(storage, "_upgrade", fail)
    with pytest.raises(OSError, match="disk full"):
        update.smoke(tmp_path, tmp_path, ())
    assert not list(storage._state().glob("*.migration"))
    with storage.lease(tmp_path, tmp_path, tmp_path / "other", tmp_path / "other/db"):
        assert storage.pending_database(tmp_path / "other") is None


def test_diagnostic_write_failure_never_prevents_restore(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import subprocess

    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    data = tmp_path / "data"
    data.mkdir()
    db = data / "neistra.db"
    with sqlite3.connect(db) as c:
        c.execute("create table alembic_version(version_num text)")
        c.execute("insert into alembic_version values ('0019')")

    def fail(*args: Path) -> None:
        db.unlink()
        raise subprocess.CalledProcessError(1, "alembic", output=b"failed")

    def full(path: Path, value: bytes) -> int:
        raise OSError("disk full")

    monkeypatch.setattr(storage, "_upgrade", fail)
    monkeypatch.setattr(Path, "write_bytes", full)
    with pytest.raises(subprocess.CalledProcessError):
        storage.migrate(tmp_path, Path(__file__).resolve().parents[2], data, db)
    assert storage._revision(db) == "0019"
