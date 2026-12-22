"""Store discovery shared with the dependency-free installer."""

import stat
from pathlib import Path


def path_exists(path: Path) -> bool:
    # Unlike Path.exists(), propagate permission/I/O errors rather than selecting
    # a fresh store after an inaccessible existing installation.
    try:
        path.stat()
    except FileNotFoundError:
        if path.is_symlink():
            raise ValueError(f"Store path is a broken symlink: {path}") from None
        return False
    return True


def resolve_store(configured: str | None, database_url: str | None) -> tuple[Path, str]:
    if configured is not None:
        if not configured.strip():
            raise ValueError("NEISTRA_DATA_DIR must not be empty")
        path_exists(Path(configured))
        root = Path(configured).resolve()
    else:
        old, new = Path(".molweave"), Path(".neistra")
        if path_exists(old) and path_exists(new):
            raise ValueError("Both default stores exist; set NEISTRA_DATA_DIR explicitly")
        root = (old if path_exists(old) else new).resolve()
    if path_exists(root) and not root.is_dir():
        raise ValueError("NEISTRA_DATA_DIR must be a directory")
    if database_url is not None:
        if not database_url.strip():
            raise ValueError("NEISTRA_DATABASE_URL must not be empty")
        # Explicit URLs may intentionally refer to a different database location.
        # The database layer validates connectivity; never replace its failures.
        return root, database_url
    legacy, canonical = root / "molweave.db", root / "neistra.db"
    existing = [p for p in (legacy, canonical) if path_exists(p)]
    if len(existing) > 1:
        raise ValueError("Both database names exist; set NEISTRA_DATABASE_URL explicitly")
    if existing:
        database = existing[0]
        if not stat.S_ISREG(database.stat().st_mode):
            raise ValueError("Existing database must be a regular SQLite file")
        with database.open("rb") as stream:
            if stream.read(16) != b"SQLite format 3\x00":
                raise ValueError(
                    "Existing store has an invalid SQLite header; no replacement created"
                )
    else:
        if path_exists(root) and any(root.iterdir()):
            raise ValueError("Nonempty store has no database; set NEISTRA_DATABASE_URL explicitly")
        database = legacy if root.name == ".molweave" else canonical
    return root, f"sqlite:///{database}"
