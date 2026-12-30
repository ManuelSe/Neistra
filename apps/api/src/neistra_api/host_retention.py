"""Offline maintenance of retained external files. The default command is a dry run."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sqlite3
import stat
from collections.abc import Iterator
from contextlib import closing, contextmanager
from dataclasses import asdict
from pathlib import Path

from neistra_core.artifacts import ArtifactRecord
from sqlalchemy.engine import make_url

from .host_adapter import HostError, Payload, _unique
from .host_artifacts import TransferError, _directory, _record, _verified
from .host_catalog import _fingerprint
from .host_runs import Run, folder, locked, path_for, save
from .settings import Settings


@contextmanager
def _lease(data_dir: Path, *, exclusive: bool) -> Iterator[None]:
    if os.name != "posix":
        if exclusive:
            raise ValueError("Offline retention requires a POSIX store.")
        yield
        return
    import fcntl

    # Lock the store inode itself. There is no lock file to replace or clean up.
    with _directory(data_dir, []) as fd:
        mode = fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH
        try:
            fcntl.flock(fd, mode | fcntl.LOCK_NB)
        except BlockingIOError:
            raise BlockingIOError("Store busy. Stop the API before maintenance.") from None
        yield


@contextmanager
def running_store(data_dir: Path) -> Iterator[None]:
    """Hold a shared lease throughout the lifetime of each application process."""
    with _lease(data_dir, exclusive=False):
        yield


def _check(path: Path, *, directory: bool = False) -> os.stat_result:
    info = path.lstat()
    expected = (
        stat.S_ISDIR(info.st_mode)
        if directory
        else (stat.S_ISREG(info.st_mode) and info.st_nlink == 1)
    )
    if (
        not expected
        or info.st_uid != os.geteuid()
        or info.st_mode & stat.S_IWOTH
        or path.resolve(strict=True) != path
    ):
        raise ValueError("Unsafe storage path.")
    return info


def _journal(path: Path) -> Run:
    info = _check(path)
    if info.st_size > 32 * 1024**2 or info.st_mode & 0o077:
        raise ValueError("Expected a private bounded run receipt.")
    raw = path.read_bytes()
    # A duplicate key can hide a second reference or change terminal state.
    json.loads(raw, object_pairs_hook=_unique)
    run = Run.model_validate_json(raw, strict=True)
    if (
        run.id != path.stem
        or hashlib.sha256(run.project_id.encode()).hexdigest() != path.parent.name
        or run.fingerprint != _fingerprint(run.snapshot)
    ):
        raise ValueError("Mismatched run snapshot.")
    return run


def _files(run: Run) -> Iterator[ArtifactRecord]:
    seen: set[tuple[str, str]] = set()
    for row in run.rows:
        kind, name = row["kind"], row["name"]
        if not isinstance(name, str) or not name or (kind, name) in seen:
            raise ValueError("Ambiguous output identity.")
        seen.add((kind, name))
        if kind == "metric" and "record" not in row:
            continue
        if kind != "artifact" or type(row.get("available")) is not bool:
            raise ValueError("Invalid output declaration.")
        if not row["available"]:
            if "record" in row:
                raise ValueError("Invalid unavailable output.")
            continue
        output = row.get("member", {}).get("port", name)
        if (
            not run.archived
            and sum(
                port["result_path_key"] == output for port in run.snapshot["descriptor"]["outputs"]
            )
            != 1
        ):
            raise ValueError("Missing or ambiguous reviewed output.")
        raw = row["record"]
        record = _record(raw["size"], raw["sha256"], 2**63 - 1)
        if asdict(record) != raw:
            raise ValueError("Invalid retained output identity.")
        yield record


def _references(settings: Settings, selected: Path) -> set[str]:
    """Includes restored receipts, partial adoptions, reviewed and active drafts."""
    root = settings.data_dir / "host-runs"
    _check(root, directory=True)
    referenced: set[str] = set()
    for project in root.iterdir():
        if not re.fullmatch("[a-f0-9]{64}", project.name):
            raise ValueError("Unexpected project folder.")
        _check(project, directory=True)
        for path in project.iterdir():
            if not re.fullmatch(r"[a-f0-9]{32}\.(json|lock|pending)", path.name):
                raise ValueError("Unexpected run file.")
            if path.suffix != ".json":
                _check(path)
                if path.suffix == ".pending" and path.with_suffix(".json") == selected:
                    raise ValueError("The selected run still has pending maintenance.")
                continue
            run = _journal(path)
            if path != selected:
                referenced.update(record.sha256 for record in _files(run))
            for source in run.sources:
                referenced.add(source["sha256"])
            for items in run.draft.get("inputs", {}).values():
                for item in items:
                    if isinstance(item, dict) and "run_id" in item:
                        referenced.add(item["sha256"])
    return referenced


def _workspace(settings: Settings, project_id: str, records: dict[str, ArtifactRecord]) -> set[str]:
    """The native inventory covers original uploads, imports, history and job artifacts."""
    url = make_url(settings.database_url)
    if url.get_backend_name() != "sqlite" or not url.database or url.query:
        raise ValueError("Expected a local SQLite workspace.")
    db = Path(url.database).absolute()
    _check(db)
    for suffix in ("-wal", "-shm", "-journal"):
        sidecar = Path(str(db) + suffix)
        if sidecar.exists() or sidecar.is_symlink():
            _check(sidecar)
    with closing(sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=0)) as conn:
        conn.execute("BEGIN")
        if (
            conn.execute("PRAGMA quick_check").fetchone() != ("ok",)
            or conn.execute("PRAGMA foreign_key_check").fetchone()
        ):
            raise ValueError("Workspace integrity check failed.")
        if not conn.execute(
            "SELECT 1 FROM project_documents_v7 WHERE id=?", (project_id,)
        ).fetchone():
            raise ValueError("Unknown workspace project.")
        return {
            digest
            for digest, record in records.items()
            if conn.execute(
                "SELECT 1 FROM artifacts WHERE sha256=? OR relative_path=? LIMIT 1",
                (digest, "host-results/" + record.relative_path),
            ).fetchone()
        }


def _verify(root: Path, record: ArtifactRecord, *, remove: bool = False) -> None:
    with _directory(root, record.relative_path.split("/")[:-1]) as fd:
        with _verified(fd, record) as stream:
            info = os.fstat(stream.fileno())
            if info.st_uid != os.geteuid() or info.st_mode & 0o077:
                raise ValueError("Expected a private result file.")
            if remove:
                if not os.path.samestat(
                    info, os.stat(record.sha256, dir_fd=fd, follow_symlinks=False)
                ):
                    raise ValueError("Result file changed during maintenance.")
                os.unlink(record.sha256, dir_fd=fd)
                os.fsync(fd)


def retention(
    settings: Settings, project_id: str, run_id: str, *, confirm: str | None = None
) -> Payload:
    """Plan or confirm removal of unreferenced retained bytes for exactly one run."""
    with _lease(settings.data_dir, exclusive=True):
        if _check(settings.data_dir, directory=True).st_mode & 0o022:
            raise PermissionError("Expected a store protected from writes by other users.")
        path = path_for(settings, project_id, run_id)
        run = _journal(path)
        if (
            run.project_id != project_id
            or run.id != run_id
            or not run.complete
            or run.status not in {"COMPLETED", "FAILED", "CANCELLED"}
            or run.import_state in {"pending", "importing"}
        ):
            raise ValueError("Expected a completed terminal run without active imports.")
        root = settings.data_dir / "host-results"
        _check(root, directory=True)
        records: dict[str, ArtifactRecord] = {}
        for record in _files(run):
            if records.setdefault(record.sha256, record) != record:
                raise ValueError("Conflicting output sizes.")
        protected = _references(settings, path) | _workspace(settings, project_id, records)
        removable = sorted(records.keys() - protected)
        for record in records.values():
            _verify(root, record)
        plan: Payload = {
            "project": project_id,
            "run": run_id,
            "remove": removable,
            "protected": sorted(records.keys() & protected),
            "bytes": sum(records[key].size for key in removable),
        }
        token = _fingerprint([str(settings.data_dir), run.model_dump(mode="json"), plan])
        if confirm is None:
            return {**plan, "dry_run": True, "confirmation": token}
        if confirm != token:
            raise ValueError("Retention plan changed. Repeat the dry run.")
        if removable:
            for row in run.rows:
                raw = row.get("record")
                if raw and raw["sha256"] not in protected:
                    row.update(
                        available=False, removed_sha256=raw["sha256"], removed_size=raw["size"]
                    )
                    del row["record"]
            # Publish the receipt before unlinking. An interruption can only leave
            # unreferenced bytes, never a live reference to an intentionally deleted file.
            save(path, run)
            for key in removable:
                _verify(root, records[key], remove=True)
        return {**plan, "dry_run": False}


def discard_reviews(settings: Settings, project_id: str, *, confirm: str | None = None) -> Payload:
    """Offline, explicitly confirmed cleanup of unsubmitted review receipts only."""
    with _lease(settings.data_dir, exclusive=True):
        root = folder(settings, project_id)
        if (
            _check(settings.data_dir, directory=True).st_mode & 0o022
            or _check(root, directory=True).st_mode & 0o077
        ):
            raise PermissionError("Expected a protected store and private journal.")
        receipts = {}
        for path in sorted(root.glob("*.json")):
            run = _journal(path)
            if run.project_id != project_id:
                raise ValueError("Mismatched review project.")
            if (
                run.status == "REVIEWED"
                and not run.complete
                and not run.archived
                and not run.job
                and not run.rows
                and not os.path.lexists(path.with_suffix(".pending"))
            ):
                receipts[run.id] = _fingerprint(run.model_dump(mode="json"))
        token = _fingerprint(["discard_reviews", str(settings.data_dir), project_id, receipts])
        plan: Payload = {"project": project_id, "discard_reviews": list(receipts)}
        if confirm is None:
            return {**plan, "dry_run": True, "confirmation": token}
        if token != confirm:
            raise ValueError("Review plan changed. Repeat the dry run.")
        for key, digest in receipts.items():
            path = path_for(settings, project_id, key)
            with locked(path) as run:
                if _fingerprint(run.model_dump(mode="json")) != digest or os.path.lexists(
                    path.with_suffix(".pending")
                ):
                    raise ValueError("Review changed.")
                path.unlink()
            path.with_suffix(".lock").unlink(missing_ok=True)
        return {**plan, "dry_run": False}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", required=True)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--run")
    action.add_argument("--discard-reviews", action="store_true")
    parser.add_argument("--confirm", help="Digest printed by the dry run")
    args = parser.parse_args()
    try:
        if args.discard_reviews:
            report = discard_reviews(Settings.from_env(), args.project, confirm=args.confirm)
        else:
            report = retention(Settings.from_env(), args.project, args.run, confirm=args.confirm)
    except BlockingIOError:
        parser.error("Store busy. Stop the API before maintenance.")
    except (
        OSError,
        HostError,
        TransferError,
        ValueError,
        TypeError,
        KeyError,
        sqlite3.Error,
        AttributeError,
        RuntimeError,
    ):
        parser.error("Unable to verify retention. Check store integrity and repeat the dry run.")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
