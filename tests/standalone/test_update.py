import os
import sqlite3
import sys
from pathlib import Path
from unittest.mock import Mock

import pytest

from launcher import payload, update
from launcher.config import read, save
from launcher.payload import Release


@pytest.fixture
def installed(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    for k in os.environ.copy():
        if k.startswith(("NEISTRA_", "MOLWEAVE_")):
            monkeypatch.delenv(k)
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    old = tmp_path / "old"
    old.mkdir()
    (old / "pyproject.toml").write_text('[project]\nversion="0.51.0"')
    data = tmp_path / "data"
    data.mkdir()
    (data / "original").write_bytes(b"protein")
    with sqlite3.connect(data / "neistra.db") as conn:
        conn.execute("CREATE TABLE edits (id)")
        conn.execute("INSERT INTO edits VALUES (42)")
    identity = dict(root=str(old), data=str(data), mode="managed")
    save(tmp_path / "active.json", identity)

    def extract(release: Release, target: Path) -> None:
        target.mkdir()
        (target / "pyproject.toml").write_text(f'[project]\nversion="{release.version}"')

    monkeypatch.setattr(payload, "extract", extract)
    monkeypatch.setattr(
        payload,
        "discover",
        lambda v: Release(v or "0.52.0", "notes", "a" * 40, "b" * 64, 100),
    )
    monkeypatch.setattr(update, "reconcile", Mock())
    monkeypatch.setattr(update, "migrate", Mock())
    monkeypatch.setattr(update, "smoke", Mock())
    return identity


def test_success(tmp_path: Path, installed: dict[str, str]) -> None:
    assert update.update(tmp_path, installed, ["--yes"]) == 0
    assert read(tmp_path / "active.json")["root"] != installed["root"]
    assert Path(installed["root"]).is_dir()
    assert not (tmp_path / "pending.json").exists()
    assert (tmp_path / "data/original").read_bytes() == b"protein"


def test_failure(
    tmp_path: Path, installed: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    def failed(*args: object) -> None:
        (tmp_path / "data/original").write_bytes(b"changed")
        with sqlite3.connect(tmp_path / "data/neistra.db") as conn:
            conn.execute("DELETE FROM edits")
        raise RuntimeError("first start")

    monkeypatch.setattr(update, "smoke", failed)
    with pytest.raises(RuntimeError, match="first start"):
        update.update(tmp_path, installed, ["--yes"])
    assert read(tmp_path / "active.json") == installed
    assert (tmp_path / "data/original").read_bytes() == b"protein"
    with sqlite3.connect(tmp_path / "data/neistra.db") as conn:
        assert conn.execute("SELECT * FROM edits").fetchall() == [(42,)]


def test_choices(
    tmp_path: Path, installed: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(sys.stdin, "isatty", lambda: True)
    monkeypatch.setattr("builtins.input", lambda _: "n")
    for argv in ([], ["--check"], ["--version", "0.51.0"]):
        assert update.update(tmp_path, installed, argv) == 0
    assert not (tmp_path / "versions").exists()
    with pytest.raises(RuntimeError, match="Downgrade"):
        update.update(tmp_path, installed, ["--version", "0.50.0", "--yes"])
    with pytest.raises(RuntimeError, match="Git"):
        update.update(tmp_path, dict(installed, mode="checkout"), ["--yes"])
    monkeypatch.setattr(sys.stdin, "isatty", lambda: False)
    with pytest.raises(SystemExit):
        update.update(tmp_path, installed, [])
