"""Stage an authenticated release in a new directory. Commit by one pointer swap."""

import argparse
import secrets
import shutil
import sys
import tempfile
from pathlib import Path

from . import payload
from .config import DEFAULTS, read, save, store, version
from .runtime import reconcile
from .storage import activation, backup, initialize_probe, lease, migrate, restore
from .supervisor import free_port, launch, network


def recover(home: Path, root: Path, data: Path, db: Path, *, check: bool = False) -> None:
    """A committed pointer must never cause rollback of subsequent user writes."""
    journal = activation(home)
    if not journal.exists():
        return
    if check:
        raise RuntimeError("Interrupted update. Run neistra repair.")
    pending = read(journal)
    if root == Path(pending["old"]):
        snapshot = Path(pending["snapshot"])
        print(f"Restoring the previous installation from {snapshot}.", flush=True)
        restore(snapshot, data, db)
    elif root != Path(pending["new"]):
        raise RuntimeError(f"Unexpected active version. Check {journal} before recovery.")
    journal.unlink()


def smoke(home: Path, target: Path, fds: tuple[int, ...]) -> None:
    # A normal worker can claim queued jobs. Never give a probe the user's database.
    with tempfile.TemporaryDirectory(dir=home) as temp:
        sandbox = Path(temp)
        data = sandbox / "data"
        db = initialize_probe(target, data)
        settings = network(dict(DEFAULTS, port=str(free_port())))
        launch(home, target, data, db, settings, fds, probe=True)


def activate(home: Path, identity: dict[str, str], release: payload.Release) -> None:
    root = Path(identity["root"])
    data, db = store(home, root, identity)
    with lease(home, root, data, db) as fds:
        if read(home / "active.json") != identity:
            raise RuntimeError("Active installation changed. Run neistra update again.")
        recover(home, root, data, db)
        directory = home / "versions"
        directory.mkdir(exist_ok=True)
        target = directory / f"{release.version}-{secrets.token_hex(6)}"
        print(f"Preparing {release.version} in {target}…", flush=True)
        payload.extract(release, target)
        reconcile(target)
        snapshot = backup(home, data, db)
        print(f"Recovery backup: {snapshot}", flush=True)
        for name in ("active.json", "config.json"):
            if (home / name).exists():
                shutil.copy2(home / name, snapshot / name)
        save(
            activation(home),
            dict(
                old=str(root), new=str(target), snapshot=str(snapshot), data=str(data), db=str(db)
            ),
        )
        try:
            migrate(home, target, data, db)
            smoke(home, target, fds)
            if version(target) != release.version:
                raise RuntimeError("Staged version changed. Update cancelled.")
            save(home / "active.json", dict(identity, root=str(target)))
        finally:
            recover(home, Path(read(home / "active.json")["root"]), data, db)


def update(home: Path, identity: dict[str, str], argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="neistra update")
    parser.add_argument("--version", metavar="VERSION")
    parser.add_argument(
        "--check", action="store_true", help="report availability without installing"
    )
    parser.add_argument(
        "--yes", action="store_true", help="skip confirmation and keep all safety checks"
    )
    args = parser.parse_args(argv)
    if identity["mode"] != "managed":
        raise RuntimeError("Developer checkout. Update your source with Git, then run neistra.")
    current = version(Path(identity["root"]))
    release = payload.discover(args.version)
    print(f"Installed {current} · Published {release.version}\n{release.highlights}")
    if release.version == current:
        print("Already current.")
        return 0
    if tuple(map(int, release.version.split("."))) < tuple(map(int, current.split("."))):
        raise RuntimeError("Downgrades are unsupported. Keep the installed version.")
    if args.check:
        return 0
    if not args.yes:
        if not sys.stdin.isatty():
            parser.error("Confirmation requires a terminal or --yes.")
        if input("Install this release? [y/N] ").strip().lower() not in ("y", "yes"):
            print("Update cancelled.")
            return 0
    activate(home, identity, release)
    print(f"Verified Neistra {release.version}. Run neistra to start.")
    return 0
