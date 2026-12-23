"""Exclusive installation and SQLite maintenance for standalone and development."""

from __future__ import annotations

import hashlib
import json
import os
import secrets
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from collections.abc import Iterator
from contextlib import ExitStack, closing, contextmanager, suppress
from contextvars import ContextVar
from pathlib import Path

_fds: ContextVar[tuple[int, ...]] = ContextVar("lease", default=())


def _identity(path: Path) -> str:
    return hashlib.sha256(os.fsencode(os.path.normcase(path.resolve()))).hexdigest()


def _state() -> Path:
    # Even different launcher installations must serialize against the same store.
    return Path.home() / ".local" / "state" / "neistra" / "leases"


def activation(home: Path) -> Path:
    return _state() / (_identity(home) + ".activation")


def pending_activation(home: Path) -> dict[str, str] | None:
    try:
        value: dict[str, str] = json.loads(activation(home).read_bytes())
        return value
    except FileNotFoundError:
        return None


def pending_database(data: Path) -> Path | None:
    # Resolve the original database even if a failed migration left no valid
    # SQLite header or temporarily moved the live database during restoration.
    for journal in _state().glob("*.migration"):
        try:
            snapshot = Path(journal.read_text(encoding="utf-8"))
            manifest = json.loads((snapshot / "manifest.json").read_bytes())
        except FileNotFoundError:
            if journal.exists():
                raise RuntimeError(f"Missing recovery snapshot for {journal}.") from None
            continue
        if Path(manifest["data"]) == data:
            return Path(manifest["db"])
    return None


def guard_recovery(home: Path, root: Path, data: Path, db: Path) -> None:
    interrupted = pending_database(data)
    if interrupted and interrupted != db:
        raise RuntimeError("Interrupted migration. Restore the original database first.")
    for journal in _state().glob("*.activation"):
        try:
            pending = json.loads(journal.read_bytes())
        except FileNotFoundError:
            continue
        if (
            journal == activation(home)
            or data == Path(pending["data"])
            or db == Path(pending["db"])
        ):
            if (
                journal != activation(home)
                or data != Path(pending["data"])
                or db != Path(pending["db"])
                or root not in (Path(pending["old"]), Path(pending["new"]))
            ):
                raise RuntimeError(
                    "Interrupted update. Run neistra repair from the original installation."
                )


@contextmanager
def lease(home: Path, root: Path, data: Path, db: Path) -> Iterator[tuple[int, ...]]:
    """Hold through child shutdown. Pass the descriptors to POSIX writer children."""
    _state().mkdir(mode=0o700, parents=True, exist_ok=True)
    with ExitStack() as stack:
        descriptors = []
        for key in dict.fromkeys(map(_identity, (home, root, data, db))):
            fd = stack.enter_context((_state() / key).open("a+b")).fileno()
            try:
                if sys.platform == "win32":
                    import msvcrt

                    msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl

                    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError as exc:
                raise BlockingIOError("Installation or store busy. Stop Neistra first.") from exc
            descriptors.append(fd)
        guard_recovery(home, root, data, db)
        token = _fds.set(tuple(descriptors))
        try:
            yield _fds.get()
        finally:
            _fds.reset(token)


def _digest(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def _files(root: Path) -> Iterator[Path]:
    for path in root.iterdir():
        if path.is_symlink() or path.is_junction():
            raise RuntimeError(f"Cannot safely back up linked path {path}")
        if path.is_dir():
            yield from _files(path)
        elif path.is_file():
            yield path
        else:
            raise RuntimeError(f"Unsupported store entry {path}")


def _sidecars(db: Path) -> list[Path]:
    return [db.with_name(db.name + suffix) for suffix in ("-shm", "-wal", "-journal")]


def _connect(db: Path, mode: str) -> sqlite3.Connection:
    return sqlite3.connect(f"{db.as_uri()}?mode={mode}", uri=True, timeout=0)


def _verify(db: Path) -> None:
    with closing(_connect(db, "ro")) as con:
        if con.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise RuntimeError(f"Failed SQLite integrity check for {db}")


def _snapshot_database(db: Path, destination: Path, stack: ExitStack) -> None:
    # Keep an independent writer reservation for the entire artifact copy. A
    # backup from the reserved connection itself would wait on its own lock.
    guard = stack.enter_context(closing(_connect(db, "rw")))
    guard.execute("BEGIN IMMEDIATE")
    if guard.execute("SELECT 1 FROM sqlite_master WHERE name='jobs'").fetchone():
        if guard.execute("SELECT 1 FROM jobs WHERE status='running' LIMIT 1").fetchone():
            raise RuntimeError("Running jobs detected. Finish or recover them before maintenance.")
    with closing(_connect(db, "ro")) as source, closing(sqlite3.connect(destination)) as target:
        source.backup(target)
        target.execute("PRAGMA journal_mode=DELETE")
    _verify(destination)


def _recover_backup(home: Path, data: Path, db: Path, *, check: bool = False) -> Path:
    """Retire only an unpublished copy made under this installation lease."""
    journal = _state() / (_identity(home) + ".backup")
    if not journal.exists():
        return journal
    if check:
        raise RuntimeError("Interrupted backup. Run neistra repair.")
    pending = json.loads(journal.read_bytes())
    parent = (home / "backups").resolve()
    staging = parent / pending["name"]
    if staging.parent != parent or not staging.name.startswith(".partial-"):
        raise RuntimeError(f"Invalid backup journal. Check {journal}.")
    if staging.exists() or staging.is_symlink() or staging.is_junction():
        info = staging.lstat()
        if (
            staging.is_symlink()
            or staging.is_junction()
            or pending["identity"] != f"{info.st_dev}:{info.st_ino}"
            or data.is_relative_to(staging)
            or staging.is_relative_to(data)
            or db.is_relative_to(staging)
        ):
            raise RuntimeError(f"Interrupted backup path changed. Check {staging}.")
        shutil.rmtree(staging)
    # The final rename may have completed just before termination.
    journal.unlink()
    return journal


def backup(home: Path, data: Path, db: Path) -> Path:
    """Create and verify an immutable recovery input. Caller holds the lease."""
    data, db = data.resolve(), db.resolve()
    parent = (home / "backups").resolve()
    if parent.is_relative_to(data) or db.is_relative_to(parent):
        raise RuntimeError("Choose a project store separate from launcher backups.")
    journal = _recover_backup(home, data, db)
    parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    required = sum(path.stat().st_size for path in _files(data)) if data.exists() else 0
    if db.exists() and not db.is_relative_to(data):
        required += db.stat().st_size
    if shutil.disk_usage(parent).free < required:
        raise RuntimeError(f"Backup requires at least {required:,} free bytes. Check backup space.")
    from .config import save

    journal.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    snapshot = parent / secrets.token_hex(16)
    staging = Path(tempfile.mkdtemp(prefix=".partial-", dir=parent))
    try:
        info = staging.stat()
        save(journal, {"name": staging.name, "identity": f"{info.st_dev}:{info.st_ino}"})
        _write_backup(staging, data, db)
        staging.rename(snapshot)
    except BaseException:
        if staging.exists():
            shutil.rmtree(staging)
        journal.unlink(missing_ok=True)
        raise
    journal.unlink()
    return snapshot


def _write_backup(snapshot: Path, data: Path, db: Path) -> None:
    hashes: dict[str, str] = {}
    with ExitStack() as stack:
        if db.exists():
            _snapshot_database(db, snapshot / "database", stack)
            hashes["database"] = _digest(snapshot / "database")
        elif any(path.exists() for path in _sidecars(db)):
            raise RuntimeError("Missing database has SQLite sidecars. Recover it first.")
        for path in _files(data) if data.exists() else ():
            if path == db or path in _sidecars(db):
                continue
            copy = snapshot / "files" / path.relative_to(data)
            copy.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, copy)
            digest = _digest(path)
            if digest != _digest(copy):
                raise RuntimeError(f"Backup verification failed for {path}")
            hashes[copy.relative_to(snapshot).as_posix()] = digest
    manifest = {"data": str(data), "db": str(db), "present": db.exists(), "hashes": hashes}
    (snapshot / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")


@contextmanager
def _prepared(source: Path, destination: Path) -> Iterator[Path]:
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as stream:
        temp = Path(stream.name)
    try:
        shutil.copy2(source, temp)
        if _digest(source) != _digest(temp):
            raise RuntimeError(f"Could not verify restored copy of {destination}")
        yield temp
    finally:
        temp.unlink(missing_ok=True)


def restore(snapshot: Path, data: Path, db: Path) -> None:
    """Restore verified originals without removing extra files or moving a user store."""
    data, db = data.resolve(), db.resolve()
    manifest = json.loads((snapshot / "manifest.json").read_text(encoding="utf-8"))
    if (manifest["data"], manifest["db"]) != (str(data), str(db)):
        raise RuntimeError("Backup belongs to a different store.")
    paths = {}
    if not isinstance(manifest["hashes"], dict) or manifest["present"] != (
        "database" in manifest["hashes"]
    ):
        raise RuntimeError("Invalid backup manifest.")
    for key, digest in manifest["hashes"].items():
        path = snapshot / key
        if not path.resolve().is_relative_to(snapshot.resolve()) or _digest(path) != digest:
            raise RuntimeError(f"Backup verification failed for {path}")
        if key == "database":
            _verify(path)
        else:
            target = data / path.relative_to(snapshot / "files")
            if not target.resolve().is_relative_to(data) or target.resolve() != target:
                raise RuntimeError(f"Unsafe restore target {target}")
            paths[path] = target
    for path, target in paths.items():
        if not target.exists() or _digest(target) != _digest(path):
            with _prepared(path, target) as temp:
                temp.replace(target)
    if "database" in manifest["hashes"]:
        # Allocate and verify the whole replacement before moving any live file.
        with _prepared(snapshot / "database", db) as temp:
            _quarantine(data, db)
            temp.replace(db)
        _verify(db)
    else:
        _quarantine(data, db)


def _quarantine(data: Path, db: Path) -> None:
    # Preserve interrupted files in the same filesystem for manual recovery.
    recovery = None
    for file in [*_sidecars(db), db]:
        if file.exists():
            if recovery is None:
                parent = data.parent if db.parent == data else db.parent
                recovery = Path(tempfile.mkdtemp(prefix=".neistra-recovery-", dir=parent))
            file.replace(recovery / file.name)


def _revision(db: Path) -> str | None:
    if not db.exists():
        return None
    with closing(_connect(db, "ro")) as con:
        rows = con.execute("SELECT version_num FROM alembic_version").fetchall()
        if len(rows) != 1:
            raise RuntimeError("Unknown database revision. Restore a supported backup.")
        return str(rows[0][0])


def _upgrade(root: Path, data: Path, db: Path) -> None:
    python = root / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    env = dict(os.environ, NEISTRA_DATA_DIR=str(data), NEISTRA_DATABASE_URL=f"sqlite:///{db}")
    if os.name == "nt":
        from .ownership import WINDOWS_ENTRY, child_job

        code = WINDOWS_ENTRY
        with (
            child_job() as assign,
            subprocess.Popen(
                [str(python), "-c", code, "alembic", "upgrade", "head"],
                cwd=root,
                env=env,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
            ) as process,
        ):
            try:
                assign(process)
            except BaseException:
                process.kill()
                raise
            assert process.stdout
            output = process.stdout.read()
            if process.wait():
                raise subprocess.CalledProcessError(process.returncode, process.args, output)
        return
    subprocess.run(
        [str(python), "-m", "alembic", "upgrade", "head"],
        env=env,
        cwd=root,
        check=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        pass_fds=_fds.get() if os.name != "nt" else (),
    )


def initialize_probe(root: Path, data: Path) -> Path:
    """Initialize only a new, disposable readiness store without a recovery journal."""
    data.mkdir(mode=0o700)
    db = data / "neistra.db"
    _upgrade(root, data, db)
    _verify(db)
    return db


def migrate(home: Path, root: Path, data: Path, db: Path, *, check: bool = False) -> None:
    """Run only forward migrations, recovering interrupted attempts before serving."""
    data, db = data.resolve(), db.resolve()
    _recover_backup(home, data, db, check=check)
    journal = _state() / (_identity(db) + ".migration")
    if journal.exists():
        if check:
            raise RuntimeError("Interrupted migration. Run neistra repair.")
        restore(Path(journal.read_text(encoding="utf-8")), data, db)
        journal.unlink()
    if db.exists() and db.stat().st_nlink != 1:
        raise RuntimeError("A hard-linked database cannot be safely restored.")
    versions = root / "apps/api/migrations/versions"
    revisions = sorted(path.name.split("_")[0] for path in versions.glob("[0-9]*_*.py"))
    if not revisions:
        raise RuntimeError("No migrations found. Check the installation.")
    current = _revision(db)
    if current is not None and current not in revisions:
        raise RuntimeError("Unsupported database revision. Use a compatible release.")
    if current == revisions[-1]:
        if not check:
            # Detect writers outside the coordinated launchers before serving.
            with closing(_connect(db, "rw")) as guard:
                guard.execute("BEGIN IMMEDIATE")
        return
    if check:
        raise RuntimeError("Pending database migration. Run neistra repair.")
    snapshot = backup(home, data, db)
    journal.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    pending = journal.with_suffix(".tmp")
    pending.write_text(str(snapshot), encoding="utf-8")
    pending.replace(journal)
    try:
        _upgrade(root, data, db)
        if _revision(db) != revisions[-1]:
            raise RuntimeError("Migration did not reach the expected revision.")
        _verify(db)
    except BaseException as error:
        if isinstance(error, subprocess.CalledProcessError) and error.output:
            with suppress(OSError):
                (snapshot / "migration.log").write_bytes(error.output)
        print(f"Migration failed. Recovery snapshot: {snapshot}", file=sys.stderr)
        restore(snapshot, data, db)
        journal.unlink()
        raise
    journal.unlink()


def _dev() -> None:
    from neistra_api.settings import resolve_store
    from sqlalchemy.engine import make_url

    home = Path(os.environ.get("NEISTRA_HOME", Path.home() / ".local/share/neistra"))
    data, url = resolve_store()
    parsed = make_url(url)
    if parsed.get_backend_name() != "sqlite" or not parsed.database or parsed.query:
        raise RuntimeError("Development requires a file-backed SQLite store.")
    db = Path(parsed.database).resolve()
    with lease(home, Path.cwd(), data, db):
        if pending_activation(home):
            raise RuntimeError("Interrupted update. Run neistra repair before development.")
        migrate(home, Path.cwd(), data, db)
        print("LEASED", flush=True)
        sys.stdin.buffer.read()


if __name__ == "__main__":
    _dev()
