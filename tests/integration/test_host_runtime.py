"""Executable prefixes and live producer workspaces must never enter store backups."""

import os
import sqlite3
from contextlib import closing
from dataclasses import asdict, replace
from pathlib import Path

import pytest
from neistra_api import host_runs
from neistra_api.environment_api import managed
from neistra_api.host_runtime import runtime_environment, runtime_root
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore

from launcher import storage

pytestmark = pytest.mark.skipif(os.name != "posix", reason="Requires the POSIX host")
DIGEST = "d" * 64


def _journal(settings: Settings, **values: object) -> Path:
    run = host_runs.Run.model_validate(
        {
            "project_id": "project",
            "environment": DIGEST,
            "fingerprint": "a" * 64,
            "draft": {"tool_id": "test/tool", "expected_revision": 0},
            "review": "b" * 32,
            "snapshot": {"settings": {}},
            "warnings": [],
            "sources": [],
            **values,
        }
    )
    path = host_runs.path_for(settings, run.project_id, run.id)
    host_runs.save(path, run)
    if not run.complete:
        path.with_suffix(".pending").touch()
    return path


def test_standalone_backup_and_missing_runtime(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("HOME", str(tmp_path))
    data = tmp_path / "data"
    data.mkdir()
    db = data / "neistra.db"
    with closing(sqlite3.connect(db)) as connection:
        connection.execute("CREATE TABLE history (id integer)")
    settings = Settings(
        data, "sqlite://", environment_policy=tmp_path / "policy", micromamba=tmp_path / "mamba"
    )
    runtime = runtime_root(data)
    assert runtime.parent == data.parent and runtime != data
    assert runtime_root(tmp_path / "other") != runtime
    assert runtime.stat().st_mode & 0o777 == 0o700
    root = managed(settings).root
    assert root == runtime / "scientific-environments"
    assert managed(replace(settings, environment_policy=tmp_path / "alternative")).root == root
    prefix = root / DIGEST / "prefix"
    (prefix / "bin").mkdir(parents=True)
    (prefix / "bin/python3").touch()
    (prefix / "bin/python").symlink_to("python3")
    env = runtime_environment(data, prefix, DIGEST, create=True)
    assert env.root == runtime / "host-workspaces" / DIGEST
    (env.root / "producer-link").symlink_to("runs")

    store = LocalArtifactStore(data / "host-results")
    record = store.put_bytes(b"result")
    success = _journal(
        settings, status="COMPLETED", complete=True, rows=[{"record": asdict(record)}]
    )
    pending = _journal(settings, status="RUNNING", job="producer-job")
    upload = data / "host-uploads/input"
    upload.parent.mkdir()
    upload.write_bytes(b"input")

    home = tmp_path / "launcher"
    with storage.lease(home, tmp_path / "app", data, db):
        backup = storage.backup(home, data, db)
        assert not any(path.is_symlink() for path in backup.rglob("*"))
        runtime.rename(tmp_path / "detached")
        data.rename(tmp_path / "previous")
        storage.restore(backup, data, db)
    assert not runtime.exists()
    assert upload.read_bytes() == b"input"
    assert host_runs.read(success).rows == [{"record": asdict(record)}]
    assert store.read_bytes(record.relative_path) == b"result"
    for config in (replace(settings, environment_policy=None), settings):
        host_runs.advance(config, pending)
        run = host_runs.read(pending)
        assert run.status == "RUNNING" and not run.complete
        assert run.summary()["error"] == "pinned_environment_unavailable"
        assert run.job == "producer-job" and pending.with_suffix(".pending").exists()
    assert not (runtime / "host-workspaces").exists()
    (data / "unsafe-link").symlink_to("neistra.db")
    with pytest.raises(RuntimeError, match="linked path"):
        storage.backup(home, data, db)


def test_archived_receipts_are_inert(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    settings = Settings(tmp_path, "sqlite://")
    path = _journal(settings, status="QUEUED", archived=True)
    monkeypatch.setattr(host_runs, "managed", lambda settings: pytest.fail("Touched runtime"))
    host_runs.advance(settings, path)
    assert not path.with_suffix(".pending").exists()
    assert host_runs.read(path).summary()["archived"] is True


def test_reject_private_runtime_redirects_and_open_permissions(tmp_path: Path) -> None:
    data = tmp_path / "data"
    runtime = runtime_root(data)
    runtime.chmod(0o755)
    with pytest.raises(PermissionError):
        runtime_root(data)
    runtime.rmdir()
    runtime.symlink_to(tmp_path)
    with pytest.raises(PermissionError):
        runtime_root(data)
    runtime.unlink()
    prefix = tmp_path / "prefix"
    (prefix / "bin").mkdir(parents=True)
    (prefix / "bin/python").touch()
    with pytest.raises(FileNotFoundError):
        runtime_environment(data, prefix, DIGEST)
    env = runtime_environment(data, prefix, DIGEST, create=True)
    env.root.chmod(0o750)
    with pytest.raises(PermissionError):
        runtime_environment(data, prefix, DIGEST)
    env.root.rmdir()
    env.root.symlink_to(tmp_path)
    with pytest.raises(PermissionError):
        runtime_environment(data, prefix, DIGEST, create=True)
