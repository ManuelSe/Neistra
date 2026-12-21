"""Offline bootstrap regressions. No network, shared installs or user settings."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from launcher import runtime


@pytest.fixture
def tree(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "test ñ"
    web = root / "apps/web"
    (web / "src").mkdir(parents=True)
    (web / "src/main.ts").write_text("initial")
    (web / "index.html").write_text("entry")
    (root / "patches").mkdir()
    (root / "patches/molstar@5.11.0.patch").write_text(
        "+++ b/camera.js\n@@ -1,1 +1,1 @@\n-old\n+camera.neistraSlab\n"
    )
    (root / "package.json").write_text('{"packageManager":"pnpm@10.15.1"}')
    (web / "package.json").write_text('{"dependencies":{"molstar":"5.11.0"}}')
    (root / "pnpm-workspace.yaml").touch()
    (root / "pnpm-lock.yaml").write_text("frozen")
    (root / "uv.lock").write_text('[[package]]\nname="uv"\nversion="0.12.0"')
    (root / "pyproject.toml").touch()
    (root / ".venv").mkdir()
    monkeypatch.setattr(runtime, "_python_ok", lambda *_: True)
    monkeypatch.setattr(runtime, "_run", fake_tools)
    runtime.reconcile(root)
    return root


def fake_tools(root: Path, *args: str, offline: bool = False) -> str:
    if args == ("node", "--version"):
        return "v22.0.0"
    if args[-1] == "--version":
        return "10.15.1"
    if args[1] == "-e":
        return ""
    assert not offline
    if args[2] == "install":
        assert "--frozen-lockfile" in args
        lock = root / "node_modules/.pnpm/lock.yaml"
        lock.parent.mkdir(parents=True, exist_ok=True)
        lock.write_text((root / "pnpm-lock.yaml").read_text())
        package = root / "apps/web/node_modules/molstar"
        package.mkdir(parents=True, exist_ok=True)
        (package / "package.json").write_text('{"version":"5.11.0"}')
        (package / "camera.js").write_text("camera.neistraSlab")
    else:
        assert args[-1] == "build"
        dist = root / "apps/web/dist"
        (dist / "assets").mkdir(parents=True, exist_ok=True)
        (dist / "index.html").write_text("built")
        (dist / "assets/app.js").write_text("camera.neistraSlab")
    return ""


def test_healthy_restart_and_doctor_skip_install_and_build(
    tree: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def offline(root: Path, *args: str, **kwargs: bool) -> str:
        return fake_tools(root, *args, offline=True)

    monkeypatch.setattr(runtime, "_run", offline)
    marker = tree / ".venv/neistra-runtime.json"
    stamp = marker.stat().st_mtime_ns
    runtime.reconcile(tree)
    runtime.reconcile(tree, check=True)
    assert marker.stat().st_mtime_ns == stamp


@pytest.mark.parametrize(
    ("changed", "expected"),
    [
        ("node_modules/molstar/camera.js", "web dependencies"),
        ("node_modules/molstar/package.json", "web dependencies"),
        ("dist/assets/app.js", "production frontend"),
        ("dist/index.html", "production frontend"),
        ("src/main.ts", "production frontend"),
    ],
)
def test_diagnose_without_writes_then_repair(tree: Path, changed: str, expected: str) -> None:
    path = tree / "apps/web" / changed
    path.write_text("stale")
    marker = tree / ".venv/neistra-runtime.json"
    before = marker.read_bytes()
    with pytest.raises(RuntimeError, match=expected):
        runtime.reconcile(tree, check=True)
    assert marker.read_bytes() == before
    assert path.read_text() == "stale"
    runtime.reconcile(tree)
    runtime.reconcile(tree, check=True)
    assert json.loads(marker.read_text())["bundle"]
    assert (tree / "pnpm-lock.yaml").read_text() == "frozen"


def test_changed_patch_rejected_if_installer_leaves_stale_camera(tree: Path) -> None:
    patch = tree / "patches/molstar@5.11.0.patch"
    patch.write_text(patch.read_text().replace("neistraSlab", "newSlab"))
    with pytest.raises(RuntimeError, match="camera patch"):
        runtime.reconcile(tree)
    assert not (tree / ".venv/neistra-runtime.json").exists()


def test_interrupted_build_cannot_mark_ready(tree: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def interrupted(root: Path, *args: str, **kwargs: bool) -> str:
        if args[-1] == "build":
            raise OSError("disk full")
        return fake_tools(root, *args, **kwargs)

    (tree / "apps/web/dist/assets/app.js").unlink()
    monkeypatch.setattr(runtime, "_run", interrupted)
    with pytest.raises(RuntimeError, match="disk full"):
        runtime.reconcile(tree)
    assert not (tree / ".venv/neistra-runtime.json").exists()


def test_missing_python_does_not_repair_during_doctor(
    tree: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(runtime, "_python_ok", lambda *_: False)
    with pytest.raises(RuntimeError, match="Python dependencies"):
        runtime.reconcile(tree, check=True)
