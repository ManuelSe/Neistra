"""Filesystem primitives shared by trajectory source and folder grants."""

import json
import os
import stat
import sys
import tempfile
from pathlib import Path
from typing import BinaryIO


def _check_path(path: Path) -> os.stat_result:
    info = path.lstat()
    if (
        stat.S_ISLNK(info.st_mode)
        or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    ):
        raise ValueError("File links and directory redirects are unsupported.")
    return info


def _lock(stream: BinaryIO) -> None:
    if sys.platform == "win32":
        import msvcrt

        msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
    else:
        import fcntl

        fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)


def _write_json(path: Path, data: dict[str, object]) -> None:
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False, delete_on_close=False) as out:
        tmp = Path(out.name)
        try:
            out.write(json.dumps(data).encode())
            out.flush()
            os.fsync(out.fileno())
            out.close()
            os.replace(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)
