"""Reconcile one writable application tree under the launcher's exclusive lease."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import tomllib
from collections.abc import Iterable
from pathlib import Path

_BIN = "Scripts" if os.name == "nt" else "bin"
_EXE = ".exe" if os.name == "nt" else ""
_COREPACK = "corepack.cmd" if os.name == "nt" else "corepack"


def _run(root: Path, *args: str, offline: bool = False) -> str:
    env = os.environ.copy()
    for key in ("PYTHONHOME", "PYTHONPATH", "VIRTUAL_ENV", "NODE_ENV", "UV_PROJECT_ENVIRONMENT"):
        env.pop(key, None)
    env.update(
        COREPACK_ENABLE_DOWNLOAD_PROMPT="0",
        UV_PYTHON_DOWNLOADS="never",
        UV_PROJECT_ENVIRONMENT=str(root / ".venv"),
        CI="1",
    )
    if offline:
        env["COREPACK_ENABLE_NETWORK"] = "0"
    try:
        return subprocess.run(
            args,
            cwd=root,
            env=env,
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            errors="replace",
        ).stdout.strip()
    except FileNotFoundError as exc:
        raise RuntimeError(f"Missing {Path(args[0]).name}. Check prerequisites and PATH.") from exc
    except subprocess.CalledProcessError as exc:
        # Command output may include credentials from package registries.
        raise RuntimeError(
            f"{Path(args[0]).name} {' '.join(args[1:]) if args[0] == _COREPACK else args[1]} "
            f"failed (exit {exc.returncode}). "
            "Check free space, prerequisites, network and locked versions, then run neistra repair."
        ) from exc


def _digest(base: Path, paths: Iterable[Path]) -> str:
    digest = hashlib.sha256()
    for path in sorted(paths):
        if path.is_dir():
            continue
        if path.is_symlink():
            raise RuntimeError(f"Unexpected symbolic link in build inputs or output: {path}")
        digest.update(path.relative_to(base).as_posix().encode() + b"\0")
        with path.open("rb") as stream:
            digest.update(hashlib.file_digest(stream, "sha256").digest())
    return digest.hexdigest()


def _load(path: Path) -> dict[str, str]:
    try:
        value = json.loads(path.read_bytes())
    except (FileNotFoundError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


def _python_ok(root: Path, version: str) -> bool:
    tools = root / ".venv" / _BIN
    uv = str(tools / f"uv{_EXE}")
    try:
        if _run(root, uv, "--version").split()[:2] != ["uv", version]:
            return False
        _run(root, uv, "sync", "--offline", "--locked", "--check")
        _run(
            root,
            str(tools / f"python{_EXE}"),
            "-IB",
            "-c",
            "import sys; assert sys.version_info[:2] == (3, 12); "
            "import alembic, fastapi, gemmi, numpy, openmm, pdbfixer, "
            "rdkit.Chem, scipy, sqlalchemy, uvicorn, uuid6",
        )
    except (RuntimeError, OSError):
        return False
    return True


def _sync_python(root: Path, version: str) -> None:
    # Run uv outside the environment being repaired, including on Windows.
    with tempfile.TemporaryDirectory() as tmp:
        bootstrap = Path(tmp)
        uv = bootstrap / _BIN / f"uv{_EXE}"
        local = root / ".venv" / _BIN / uv.name
        if local.is_file() and os.access(local, os.X_OK):
            uv.parent.mkdir()
            shutil.copy2(local, uv)
        try:
            usable = uv.exists() and _run(root, str(uv), "--version").split()[:2] == ["uv", version]
        except (RuntimeError, OSError):
            usable = False
        if not usable:
            _run(root, sys.executable, "-I", "-m", "venv", "--clear", str(bootstrap))
            lock = tomllib.loads((root / "uv.lock").read_text())
            package = next(p for p in lock["package"] if p["name"] == "uv")
            hashes = " ".join("--hash=" + wheel["hash"] for wheel in package["wheels"])
            requirements = bootstrap / "bootstrap.txt"
            requirements.write_text(f"uv=={version} {hashes}\n")
            _run(
                root,
                str(uv.parent / f"python{_EXE}"),
                "-I",
                "-m",
                "pip",
                "install",
                "--disable-pip-version-check",
                "--no-deps",
                "--require-hashes",
                "-r",
                str(requirements),
            )
        flags = ["--reinstall"] if (root / ".venv").exists() else []
        _run(root, str(uv), "sync", "--locked", "--python", sys.executable, *flags)


_CAMERA_TEST = """
const {Camera} = require("molstar/lib/commonjs/mol-canvas3d/camera");
for (const mode of ["perspective", "orthographic"]) {
    const camera = new Camera({mode, position:[0,0,40], radius:10, radiusMax:40, minNear:1});
    camera.update();
    for (const offset of [-6, 6]) {
        camera.neistraSlab = {half:2, offset};
        camera.update();
        if (camera.near !== 38 + offset || camera.far !== 42 + offset) process.exit(1);
    }
}
"""


def _patched(package: Path, patch: Path) -> bool:
    # Check complete postimages of each changed hunk in BOTH module formats.
    files = patch.read_text().split("+++ b/")[1:]
    for section in files:
        name, changes = section.split("\n", 1)
        source = (package / name).read_text()
        hunks = re.split(r"(?m)^@@ .*? @@.*\n", changes)[1:]
        if not hunks:
            return False
        for hunk in hunks:
            after = "\n".join(line[1:] for line in hunk.splitlines() if not line or line[0] in " +")
            if not after or after not in source:
                return False
    return bool(files)


def _web_ok(root: Path) -> bool:
    web = root / "apps/web"
    try:
        installed = root / "node_modules/.pnpm/lock.yaml"
        if installed.read_text() != (root / "pnpm-lock.yaml").read_text():
            return False
        for base in (root, web):
            manifest = json.loads((base / "package.json").read_bytes())
            for group in ("dependencies", "devDependencies"):
                for name, version in manifest.get(group, {}).items():
                    pkg = base / "node_modules" / name / "package.json"
                    if _load(pkg).get("version") != version:
                        return False
        if not _patched(web / "node_modules/molstar", root / "patches/molstar@5.11.0.patch"):
            return False
        _run(web, "node", "-e", _CAMERA_TEST)
    except (FileNotFoundError, RuntimeError, ValueError):
        return False
    return True


def _assets(web: Path) -> str:
    dist = web / "dist"
    if not (dist / "index.html").is_file():
        return ""
    if not any(b"neistraSlab" in path.read_bytes() for path in (dist / "assets").glob("*.js")):
        return ""
    return _digest(dist, dist.rglob("*"))


def _reconcile(root: Path, check: bool) -> None:
    marker = root / ".venv/neistra-runtime.json"
    previous = _load(marker)

    def stale(component: str) -> None:
        if check:
            raise RuntimeError(f"{component} missing or stale. Run neistra repair.")
        marker.unlink(missing_ok=True)
        print(f"Preparing {component}…", flush=True)

    if sys.version_info[:2] != (3, 12):
        raise RuntimeError("Install Python 3.12 and rerun the installer.")
    node = _run(root, "node", "--version")
    if not node.startswith("v22."):
        raise RuntimeError("Install Node.js 22 with Corepack and check PATH.")
    package_manager = _load(root / "package.json")["packageManager"]
    pnpm = _run(root, _COREPACK, "pnpm", "--version", offline=check)
    if package_manager != f"pnpm@{pnpm}":
        raise RuntimeError(f"Expected {package_manager}. Check Corepack and PATH.")

    lock = tomllib.loads((root / "uv.lock").read_text())
    uv = next(p["version"] for p in lock["package"] if p["name"] == "uv")
    python = _digest(root, [root / "uv.lock", root / "pyproject.toml"]) + sys.version
    if not _python_ok(root, uv):
        stale("Python dependencies")
        _sync_python(root, uv)
        if not _python_ok(root, uv):
            raise RuntimeError("Python verification failed. Check the locked runtime and repair.")

    web = root / "apps/web"
    deps = (
        _digest(
            root,
            [
                root / "package.json",
                root / "pnpm-workspace.yaml",
                root / "pnpm-lock.yaml",
                web / "package.json",
                *(root / "patches").glob("*.patch"),
            ],
        )
        + node
        + pnpm
    )
    valid = _web_ok(root)
    if not valid or previous.get("web") != deps:
        stale("web dependencies")
        flags = ["--force"] if not valid and (root / "node_modules").exists() else []
        _run(root, _COREPACK, "pnpm", "install", "--frozen-lockfile", *flags)
        if not _web_ok(root):
            raise RuntimeError("Locked packages or camera patch failed verification. Check locks.")

    inputs = _digest(
        web,
        [
            web / "index.html",
            *web.glob("*.json"),
            *web.glob("*.ts"),
            *web.glob(".env*"),
            *(web / "src").rglob("*"),
            *(web / "public").rglob("*"),
        ],
    )
    bundle = _assets(web)
    state = {"python": python, "web": deps, "inputs": inputs, "bundle": bundle}
    if (
        not valid
        or not bundle
        or any(previous.get(k) != state[k] for k in ("web", "inputs", "bundle"))
    ):
        stale("production frontend")
        _run(root, _COREPACK, "pnpm", "--dir", "apps/web", "exec", "vite", "build")
        state["bundle"] = _assets(web)
        if not state["bundle"]:
            raise RuntimeError("Build lacks the camera patch or index. Run neistra repair.")
    if previous != state or not marker.is_file():
        if check:
            raise RuntimeError("Runtime record missing or stale. Run neistra repair.")
        pending = marker.with_suffix(".tmp")
        pending.write_text(json.dumps(state))
        pending.replace(marker)


def reconcile(root: Path, *, check: bool = False) -> None:
    """Check without repair for doctor, otherwise reconcile before service startup."""
    try:
        _reconcile(root.resolve(), check)
    except (OSError, ValueError, KeyError, StopIteration, TypeError) as exc:
        raise RuntimeError(
            f"Cannot verify the installation ({exc}). Check permissions, disk space and source."
        ) from exc
