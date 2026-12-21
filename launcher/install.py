"""Register one developer checkout or copy an official application payload."""

import hashlib
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from neistra_api.store_paths import path_exists

from .config import env, home_dir, read, save, store, version
from .payload import _REQUIRED, _version, safe_member
from .storage import lease


def check_tools() -> None:
    if sys.version_info[:2] != (3, 12):
        raise ValueError("Install and select Python 3.12 with venv.")
    for tool in ("node", "git", "corepack"):
        if not shutil.which(tool):
            raise ValueError(f"Install {tool} and add it to PATH. Use Node.js 22 with Corepack.")
    if not subprocess.check_output(["node", "-v"], text=True).startswith("v22."):
        raise ValueError("Select Node.js 22 on PATH.")


def stage(source: Path, home: Path) -> Path:
    manifest = source / "release.json"
    if manifest.is_symlink() or not manifest.is_file():
        raise ValueError("Use an official application ZIP or a Git checkout.")
    raw = manifest.read_bytes()
    meta = json.loads(raw)
    files = meta.get("files") if isinstance(meta, dict) else None
    if not isinstance(files, dict) or not _REQUIRED.issubset(files):
        raise ValueError("Incomplete application file inventory. Download a fresh application ZIP.")
    label = _version("v" + str(meta.get("version")))
    if not re.fullmatch("[a-f0-9]{40}", str(meta.get("commit"))):
        raise ValueError("Missing application commit.")
    parent = home / "versions"
    if parent.resolve().is_relative_to(source) or parent.is_symlink() or parent.is_junction():
        raise ValueError("Use a separate application directory outside NEISTRA_HOME.")
    parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=parent) as tmp:
        staged = Path(tmp) / "app"
        for name, digest in files.items():
            if not safe_member(name):
                raise ValueError("Unsafe application file name.")
            src = source
            for part in name.split("/"):
                src /= part
                if src.is_symlink() or src.is_junction():
                    raise ValueError(f"Linked application file: {name}")
            if not src.is_file():
                raise ValueError(f"Missing application file: {name}")
            dest = staged / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            with src.open("rb") as inp, dest.open("xb") as out:
                shutil.copyfileobj(inp, out)
            with dest.open("rb") as inp:
                if hashlib.file_digest(inp, "sha256").hexdigest() != digest:
                    raise ValueError(f"Damaged application file: {name}. Extract a fresh ZIP.")
        if version(staged) != label:
            raise ValueError("Application version mismatch.")
        (staged / "release.json").write_bytes(raw)
        (staged / "install.sh").chmod(0o755)
        root = parent / f"{label}-{Path(tmp).name}"
        staged.rename(root)
    return root


def atomic_write(path: Path, value: bytes, mode: int = 0o600) -> None:
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        stream.write(value)
        stream.flush()
        os.fsync(stream.fileno())
    temp = Path(stream.name)
    temp.chmod(mode)
    temp.replace(path)


def install(source: Path) -> None:
    check_tools()
    home = home_dir()
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    bin_dir = Path.home() / ".local/bin"
    bin_dir.mkdir(parents=True, exist_ok=True)
    with lease(home, source, bin_dir, home / "active.json"):
        register(source, home, bin_dir)


def register(source: Path, home: Path, bin_dir: Path) -> None:
    active = home / "active.json"
    identity = read(active) if path_exists(active) else {}
    if identity and identity.get("source") != str(source):
        raise ValueError(f"Another installation owns {home}. Use its neistra update command.")
    target = bin_dir / ("neistra.cmd" if os.name == "nt" else "neistra")
    bootstrap = home / "bootstrap.py"
    commands = {}
    if os.name == "nt":
        # An ASCII batch shim avoids decoding Unicode paths in the console code page.
        entry = bin_dir / "neistra-entry.py"
        commands[entry] = (
            f"import runpy\nrunpy.run_path({str(bootstrap)!a}, run_name='__main__')\n"
        )
        commands[target] = '@echo off\r\npy -3.12 -I "%~dp0neistra-entry.py" %*\r\n'
    else:
        commands[target] = (
            f'#!/bin/sh\nexec {shlex.quote(sys.executable)} -I {shlex.quote(str(bootstrap))} "$@"\n'
        )
    existing = shutil.which("neistra")
    if existing and Path(existing).resolve() != target.resolve():
        raise ValueError(f"Another neistra command is on PATH at {existing}. Resolve the conflict.")
    for path, script in commands.items():
        if path.is_symlink() or (path_exists(path) and path.read_bytes() != script.encode()):
            raise ValueError(f"Existing command at {path}. Resolve the conflict first.")
    data, db = store(home, source, identity)
    if not identity:
        managed = not path_exists(source / ".git")
        root = stage(source, home) if managed else source
        identity = dict(
            source=str(source),
            root=str(root),
            data=str(data),
            mode="managed" if managed else "checkout",
        )
        if db.exists():
            identity["db_path"] = str(db)
        if env("DATABASE_URL") is not None:
            identity["database"] = "sqlite:///" + str(db)
        save(active, identity)
    atomic_write(bootstrap, (Path(identity["root"]) / "launcher/bootstrap.py").read_bytes())
    for path, script in commands.items():
        atomic_write(path, script.encode(), 0o755)
    if os.name != "nt":
        shell = Path(os.environ.get("SHELL", "sh")).name
        profiles = {
            "zsh": [".zshrc", ".zprofile"],
            "bash": [
                ".bashrc",
                next(
                    (
                        p
                        for p in (".bash_profile", ".bash_login", ".profile")
                        if (Path.home() / p).exists()
                    ),
                    ".profile",
                ),
            ],
            "sh": [".profile"],
        }
        line = 'export PATH="$HOME/.local/bin:$PATH"'
        for name in profiles.get(shell, []):
            path = Path.home() / name
            if not path.exists() or line not in path.read_text().splitlines():
                with path.open("a") as f:
                    f.write("\n" + line + "\n")
        if shell not in profiles:
            print(f"Add {bin_dir} to your shell PATH.")
    print(f"Installed {target}. Open a new terminal and run neistra. Data: {data}")


if __name__ == "__main__":
    try:
        install(Path(__file__).resolve().parents[1])
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        sys.exit(f"Install failed: {exc}. Check user directory permissions and prerequisites.")
