"""Public command line. Keep diagnostics independent of third-party imports."""

import argparse
import os
import sqlite3
import subprocess
import sys
from pathlib import Path

from .config import home_dir, preferences, read, store, version


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="neistra",
        description="Start Neistra locally. Use Ctrl+C to stop.",
        epilog="See neistra start --help for network and browser options.",
    )
    p.add_argument("--version", action="store_true")
    p.add_argument(
        "command",
        nargs="?",
        default="start",
        choices=["start", "config", "dev", "doctor", "repair", "update"],
    )
    p.add_argument("args", nargs=argparse.REMAINDER, help="config [set KEY VALUE | reset KEY]")
    return p


def options(args: list[str]) -> dict[str, str]:
    p = argparse.ArgumentParser(prog="neistra start")
    for name in ("host", "port", "cert-file", "key-file"):
        p.add_argument("--" + name)
    p.add_argument("--no-browser", dest="open_browser", action="store_const", const="false")
    p.add_argument("--open-browser", dest="open_browser", action="store_const", const="true")
    return {k.replace("_", "-"): v for k, v in vars(p.parse_args(args)).items() if v is not None}


def dispatch(argv: list[str]) -> int:
    if argv and argv[0].startswith("-") and argv[0] not in ("--version", "-h", "--help"):
        argv = ["start", *argv]
    a = parser().parse_args(argv)
    home = home_dir()
    identity = read(home / "active.json")
    root = Path(identity["root"])
    if a.version:
        print("Neistra", version(root))
        return 0
    if a.command == "config":
        preferences(home, {}, a.args)
        print(f"Configuration: {home / 'config.json'}\nSource: {root} ({identity['mode']})")
        print("Data:", store(home, root, identity)[0])
        return 0
    if a.command == "update":
        os.chdir(root)
        from .update import update

        return update(home, identity, a.args)
    if a.command != "start" and a.args:
        parser().error("Unexpected arguments")
    values = preferences(home, options(a.args))
    os.chdir(root)
    data, db = store(home, root, identity)
    os.environ.update(NEISTRA_DATA_DIR=str(data), NEISTRA_DATABASE_URL="sqlite:///" + str(db))
    if a.command == "dev":
        return subprocess.call(["node", "scripts/dev.mjs"])
    from .supervisor import run

    return run(home, root, data, db, values, a.command)


def main() -> int:
    try:
        return dispatch(sys.argv[1:])
    except KeyboardInterrupt:
        return 130
    except (
        sqlite3.Error,
        OSError,
        ValueError,
        RuntimeError,
        KeyError,
        subprocess.SubprocessError,
    ) as exc:
        print(f"Neistra: {exc}", file=sys.stderr)
        return 1
