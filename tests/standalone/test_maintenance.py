import os
import sqlite3
import subprocess
import sys
from contextlib import closing
from pathlib import Path

import pytest

from launcher import storage

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture(autouse=True)
def isolated_home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))


def test_installation_store_and_external_db_exclude_independently(tmp_path: Path) -> None:
    args = [tmp_path / name for name in ("home", "source", "data", "db")]
    with storage.lease(*args):
        for index, shared in enumerate(args):
            other = [tmp_path / "second" / name.name for name in args]
            other[index] = shared
            with pytest.raises(BlockingIOError), storage.lease(*other):
                pytest.fail("Concurrent writer")
    with storage.lease(*args):
        pass


@pytest.mark.skipif(os.name == "nt", reason="POSIX descriptor inheritance")
def test_orphan_keeps_lease(tmp_path: Path) -> None:
    args = [tmp_path / name for name in ("home", "source", "data", "db")]
    with storage.lease(*args) as fds:
        child = subprocess.Popen(
            [sys.executable, "-c", "import sys; sys.stdin.read()"],
            pass_fds=fds,
            stdin=subprocess.PIPE,
        )
    try:
        with pytest.raises(BlockingIOError), storage.lease(*args):
            pytest.fail("Orphan writer ignored")
    finally:
        child.communicate(timeout=10)
    with storage.lease(*args):
        pass


def test_wal_external_db_and_artifact_recovery(tmp_path: Path) -> None:
    data, db = tmp_path / "project", tmp_path / "db"
    data.mkdir()
    original = data / "original"
    original.write_bytes(b"unmodified")
    with closing(sqlite3.connect(db)) as con:
        con.execute("PRAGMA journal_mode=WAL")
        con.execute("CREATE TABLE jobs (status TEXT)")
        con.execute("INSERT INTO jobs VALUES ('running')")
        with pytest.raises(sqlite3.OperationalError, match="locked"):
            storage.backup(tmp_path, data, db)
        con.commit()
        with pytest.raises(RuntimeError, match="Running jobs"):
            storage.backup(tmp_path, data, db)
        con.execute("UPDATE jobs SET status='completed'")
        con.commit()
        snapshot = storage.backup(tmp_path, data, db)
        con.execute("DELETE FROM jobs")
        con.commit()
    original.write_bytes(b"changed")
    storage.restore(snapshot, data, db)
    assert original.read_bytes() == b"unmodified"
    with closing(sqlite3.connect(db)) as con:
        assert con.execute("SELECT status FROM jobs").fetchall() == [("completed",)]
    (snapshot / "files/original").write_bytes(b"bad")
    with pytest.raises(RuntimeError, match="verification"):
        storage.restore(snapshot, data, db)
    assert original.read_bytes() == b"unmodified"


def test_failed_migration_and_unknown_schema(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data = tmp_path / "project"
    db = data / "db"
    data.mkdir()
    with closing(sqlite3.connect(db)) as con:
        con.execute("CREATE TABLE alembic_version(version_num TEXT)")
        con.execute("INSERT INTO alembic_version VALUES ('9999')")
        con.commit()
    with pytest.raises(RuntimeError, match="Unsupported"):
        storage.migrate(tmp_path, ROOT, data, db)
    with closing(sqlite3.connect(db)) as con:
        con.execute("UPDATE alembic_version SET version_num='0019'")
        con.commit()

    def fail(root: Path, data: Path, db: Path) -> None:
        with closing(sqlite3.connect(db)) as con:
            con.execute("DROP TABLE alembic_version")
        raise OSError("disk full")

    monkeypatch.setattr(storage, "_upgrade", fail)
    with pytest.raises(OSError, match="disk full"):
        storage.migrate(tmp_path, ROOT, data, db)
    assert storage._revision(db) == "0019"


def test_migrate_once_and_resume_journal(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    data = tmp_path / "project"
    db = data / "db"
    with pytest.raises(RuntimeError, match="Pending"):
        storage.migrate(tmp_path, ROOT, data, db, check=True)
    assert not data.exists()
    with storage.lease(tmp_path, ROOT, data, db):
        storage.migrate(tmp_path, ROOT, data, db)
        assert storage._revision(db) == "0021"
        monkeypatch.setattr(storage, "_upgrade", lambda *args: pytest.fail("Unneeded migration"))
        storage.migrate(tmp_path, ROOT, data, db)
        snapshot = storage.backup(tmp_path, data, db)
        journal = storage._state() / (storage._identity(db) + ".migration")
        journal.write_text(str(snapshot), encoding="utf-8")
        db.write_bytes(b"partial")
        with pytest.raises(RuntimeError, match="Interrupted"):
            storage.migrate(tmp_path, ROOT, data, db, check=True)
        assert db.read_bytes() == b"partial"
        storage.migrate(tmp_path, ROOT, data, db)
        assert storage._revision(db) == "0021"
        assert not journal.exists()


def test_real_dev_lease_excludes_standalone(tmp_path: Path) -> None:
    # A second launcher sharing just the same SQLite destination must fail.
    script = """
    import {acquireStore,buildCommands,buildConfiguration} from './scripts/dev.mjs';
    const config = buildConfiguration();
    const guard = await acquireStore(buildCommands(config).migration,config);
    console.log("ready");
    process.stdin.once("data",()=>{ guard.stdin.destroy(); process.stdin.pause(); });
    """
    env = {
        **os.environ,
        "NEISTRA_DATA_DIR": str(tmp_path / "projects"),
        "NEISTRA_DATABASE_URL": f"sqlite:///{tmp_path / 'external.db'}",
        "NEISTRA_HOME": str(tmp_path / "dev"),
    }
    with subprocess.Popen(
        ["node", "--input-type=module", "-e", script],
        cwd=ROOT,
        env=env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    ) as process:
        try:
            assert process.stdout is not None and process.stdout.readline().strip() == "ready"
            with (
                pytest.raises(BlockingIOError),
                storage.lease(
                    tmp_path / "other",
                    tmp_path / "src",
                    tmp_path / "data",
                    tmp_path / "external.db",
                ),
            ):
                pytest.fail("Live dev guard ignored")
        finally:
            process.communicate("stop", timeout=15)
        assert process.returncode == 0


def test_trajectory_backup_checks_space_and_discards_interrupted_copy(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from types import SimpleNamespace

    data, db = tmp_path / "store", tmp_path / "db"
    sources = data / "trajectories/copies"
    sources.mkdir(parents=True)
    source = sources / "simulation.xtc"
    source.write_bytes(b"immutable bytes")
    with monkeypatch.context() as patch:
        patch.setattr(storage.shutil, "disk_usage", lambda _: SimpleNamespace(free=1))
        with pytest.raises(RuntimeError, match="backup space"):
            storage.backup(tmp_path, data, db)
    assert not list((tmp_path / "backups").iterdir())

    def interrupt(path: Path, target: Path) -> None:
        target.write_bytes(b"partial")
        raise InterruptedError

    monkeypatch.setattr(storage.shutil, "copy2", interrupt)
    with pytest.raises(InterruptedError):
        storage.backup(tmp_path, data, db)
    assert source.read_bytes() == b"immutable bytes"
    assert not list((tmp_path / "backups").iterdir())


@pytest.mark.parametrize("published", [False, True])
def test_hard_exit_during_trajectory_backup(tmp_path: Path, published: bool) -> None:
    home, data = tmp_path / "home", tmp_path / "project"
    db = data / "db"
    source = data / "trajectories/copies/run.dcd"
    source.parent.mkdir(parents=True)
    source.write_bytes(b"recording")
    with storage.lease(home, ROOT, data, db):
        storage.migrate(home, ROOT, data, db)
    backups = home / "backups"
    unrelated = backups / ".partial-unrelated"
    unrelated.mkdir()
    (unrelated / "saved").write_bytes(b"keep")
    retained = set(backups.iterdir())
    script = """
import os, sys
from pathlib import Path
from launcher import storage
home, data, db = map(Path, sys.argv[1:4])
def interrupt_copy(src, dst):
    dst.write_bytes(b"partial")
    os._exit(42)
def interrupt_after_publish(path):
    os._exit(42)
with storage.lease(home, Path.cwd(), data, db):
    if sys.argv[4] == "True":
        Path.unlink = interrupt_after_publish
    else:
        storage.shutil.copy2 = interrupt_copy
    storage.backup(home, data, db)
"""
    child = subprocess.run(
        [sys.executable, "-c", script, str(home), str(data), str(db), str(published)],
        cwd=ROOT,
        timeout=20,
    )
    assert child.returncode == 42
    [interrupted] = set(backups.iterdir()) - retained
    copied = interrupted / "files" / source.relative_to(data)
    assert copied.read_bytes() == (b"recording" if published else b"partial")
    with storage.lease(home, ROOT, data, db):
        with pytest.raises(RuntimeError, match="Interrupted backup"):
            storage.migrate(home, ROOT, data, db, check=True)
        assert interrupted.exists()
        if not published:
            moved = interrupted.rename(backups / "moved")
            interrupted.mkdir()
            with pytest.raises(RuntimeError, match="path changed"):
                storage.migrate(home, ROOT, data, db)
            interrupted.rmdir()
            moved.rename(interrupted)
        storage.migrate(home, ROOT, data, db)
        storage.migrate(home, ROOT, data, db, check=True)
    assert interrupted.exists() == published
    assert source.read_bytes() == b"recording"
    assert retained <= set(backups.iterdir())
    assert (unrelated / "saved").read_bytes() == b"keep"
