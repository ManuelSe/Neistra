"""Register one developer checkout or copy an official application payload."""

import os
import shlex
import shutil
import subprocess
import sys
from pathlib import Path

from neistra_api.store_paths import path_exists

from .config import env, home_dir, read, save, store, version


def check_tools() -> None:
    for tool in ("node", "git", "corepack"):
        if not shutil.which(tool):
            raise ValueError(f"Install {tool} and add it to PATH. Use Node.js 22 with Corepack.")
    if not subprocess.check_output(["node", "-v"], text=True).startswith("v22."):
        raise ValueError("Select Node.js 22 on PATH.")


def install(source: Path) -> None:
    check_tools()
    home = home_dir()
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    active = home / "active.json"
    identity = read(active) if path_exists(active) else {}
    if identity and identity.get("source") != str(source):
        raise ValueError(f"Another installation owns {home}. Use its neistra update command.")
    bin_dir = Path.home() / ".local/bin"
    bin_dir.mkdir(parents=True, exist_ok=True)
    target = bin_dir / ("neistra.cmd" if os.name == "nt" else "neistra")
    bootstrap = home / "bootstrap.py"
    if os.name == "nt":
        script = f'@echo off\r\n"{sys.executable}" -I "{bootstrap}" %*\r\n'
    else:
        script = (
            f'#!/bin/sh\nexec {shlex.quote(sys.executable)} -I {shlex.quote(str(bootstrap))} "$@"\n'
        )
    if path_exists(target) and target.read_bytes() != script.encode():
        raise ValueError(f"Existing command at {target}. Resolve the conflict first.")
    data, db = store(home, source, identity)
    if not identity:
        managed = not path_exists(source / ".git")
        root = source
        if managed:
            if not path_exists(source / "release.json"):
                raise ValueError("Use an official application ZIP or a Git checkout.")
            root = home / "versions" / version(source)
            if root.is_relative_to(source):
                raise ValueError("Extract the application outside NEISTRA_HOME.")
            shutil.copytree(
                source,
                root,
                ignore=shutil.ignore_patterns(
                    ".venv", ".molweave", ".neistra", "node_modules", "__pycache__"
                ),
            )
        identity = dict(
            source=str(source),
            root=str(root),
            data=str(data),
            mode="managed" if managed else "checkout",
        )
        if env("DATABASE_URL") is not None:
            identity["database"] = "sqlite:///" + str(db)
        save(active, identity)
    shutil.copyfile(source / "launcher/bootstrap.py", bootstrap)
    target.write_bytes(script.encode())
    target.chmod(0o755)
    if os.name != "nt":
        shell = Path(os.environ.get("SHELL", "sh")).name
        profiles = {
            "zsh": [".zshrc"],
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
