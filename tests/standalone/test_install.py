import os
import shutil
import sqlite3
import subprocess
from pathlib import Path

import pytest

from launcher.config import preferences, store

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.skipif(os.name == "nt", reason="POSIX installer")
def test_checkout(tmp_path: Path) -> None:
    home = tmp_path / "user école"
    home.mkdir()
    state = home / "app"
    env = {k: v for k, v in os.environ.items() if not k.startswith(("NEISTRA_", "MOLWEAVE_"))}
    env.update(HOME=str(home), NEISTRA_HOME=str(state), SHELL="/bin/bash")
    source = tmp_path / "source"
    source.mkdir()
    (source / ".git").mkdir()
    for folder in ("launcher", "apps/api/src/neistra_api"):
        shutil.copytree(ROOT / folder, source / folder)
    for file in ("pyproject.toml", "install.sh"):
        shutil.copy2(ROOT / file, source / file)
    legacy = source / ".molweave"
    legacy.mkdir()
    with sqlite3.connect(legacy / "molweave.db") as c:
        c.execute("create table projects (name)")
    source.chmod(0o555)
    try:
        for _ in range(2):
            subprocess.run([source / "install.sh"], env=env, cwd=tmp_path, check=True)
    finally:
        source.chmod(0o755)
    assert (home / ".profile").read_text().count("export PATH") == 1
    cmd = home / ".local/bin/neistra"

    def call(*args: str) -> str:
        return subprocess.check_output([cmd, *args], env=env, cwd=tmp_path, text=True)

    assert "Neistra" in call("--version")
    assert "config" in call("--help")
    assert "saved" in call("config", "set", "port", "9876")
    assert str(legacy) in call("config")
    assert "9876" not in call("config", "reset", "port")
    assert "Neistra" in subprocess.check_output(
        ["sh", "-c", '. "$HOME/.profile" && neistra --version'], cwd=tmp_path, env=env, text=True
    )
    assert subprocess.run([ROOT / "install.sh"], env=env, cwd=tmp_path).returncode


def test_config(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    preferences(tmp_path, {}, ["set", "host", "localhost"])
    monkeypatch.setenv("NEISTRA_HOST", "192.0.2.1")
    assert preferences(tmp_path, {})["host"] == "192.0.2.1"
    assert preferences(tmp_path, {"host": "::1"})["host"] == "::1"
    for key, value in [("host", "*"), ("port", "65536"), ("open-browser", "no")]:
        with pytest.raises(ValueError):
            preferences(tmp_path, {}, ["set", key, value])
    (tmp_path / "config.json").write_text("{")
    with pytest.raises(ValueError, match="JSON"):
        preferences(tmp_path, {})


def test_ambiguity(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("NEISTRA_DATA_DIR", "MOLWEAVE_DATA_DIR"):
        monkeypatch.delenv(name, raising=False)
    for name in (".neistra", ".molweave"):
        (tmp_path / name).mkdir()
    with pytest.raises(ValueError, match="select"):
        store(tmp_path, tmp_path, {})


def test_managed_staging_and_recovery(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import hashlib
    import json

    from launcher import install, payload
    from launcher.config import read

    user = tmp_path / "user"
    home = user / "app"
    for k in list(os.environ):
        if k.startswith(("NEISTRA_", "MOLWEAVE_")):
            monkeypatch.delenv(k)
    monkeypatch.setenv("HOME", str(user))
    monkeypatch.setenv("USERPROFILE", str(user))
    monkeypatch.setenv("NEISTRA_HOME", str(home))
    monkeypatch.setenv("SHELL", "/bin/zsh")
    monkeypatch.setattr(install, "check_tools", lambda: None)
    monkeypatch.setattr(shutil, "which", lambda _: None)
    src = tmp_path / "release"
    hashes = {}
    for name in payload._REQUIRED:
        member = src / name
        member.parent.mkdir(parents=True, exist_ok=True)
        member.write_bytes(b'[project]\nversion="0.51.0"' if name == "pyproject.toml" else b"test")
        hashes[name] = hashlib.sha256(member.read_bytes()).hexdigest()
    (src / "release.json").write_text(
        json.dumps(dict(files=hashes, version="0.51.0", commit="b" * 40))
    )
    (src / "launcher/extra.json").write_text("private")
    (src / "install.sh").write_bytes(b"damaged")
    with pytest.raises(ValueError, match="Damaged"):
        install.install(src)
    assert not (home / "active.json").exists()
    assert not list((home / "versions").iterdir())
    (src / "install.sh").write_bytes(b"test")
    if os.name != "nt":
        member = src / "README.md"
        member.unlink()
        member.symlink_to(src / "install.sh")
        with pytest.raises(ValueError, match="Linked"):
            install.install(src)
        member.unlink()
        member.write_bytes(b"test")
    install.install(src)
    registration = read(home / "active.json")
    root = Path(registration["root"])
    assert not (root / "launcher/extra.json").exists()
    assert (root / "install.sh").read_bytes() == b"test"
    (home / "bootstrap.py").unlink()
    install.install(src)
    assert read(home / "active.json") == registration
    assert (home / "bootstrap.py").read_bytes() == b"test"
    if os.name != "nt":
        for profile in (".zshrc", ".zprofile"):
            assert (user / profile).read_text().count("export PATH") == 1


def test_missing_prerequisites(monkeypatch: pytest.MonkeyPatch) -> None:
    from launcher.install import check_tools

    monkeypatch.setattr(shutil, "which", lambda _: None)
    with pytest.raises(ValueError, match="node"):
        check_tools()
