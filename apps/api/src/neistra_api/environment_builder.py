"""Build unpublished Conda prefixes from operator-reviewed, staged release locks."""

from __future__ import annotations

import json
import math
import os
import signal
import subprocess
import tempfile
import time
from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path

from neistra_api.environment_policy import LockedPackage, _trusted_directory


def _run(args: list[str], work: Path, deadline: float, step: str) -> None:
    env = {
        "HOME": str(work),
        "USERPROFILE": str(work),
        "TMPDIR": str(work),
        "TMP": str(work),
        "TEMP": str(work),
        "PATH": os.defpath,
        "PIP_CONFIG_FILE": os.devnull,
    }
    if os.name == "nt":
        env["SYSTEMROOT"] = os.environ["SYSTEMROOT"]
    if time.monotonic() >= deadline:
        raise RuntimeError(f"{step} timed out.")
    # Do not capture potentially unbounded tool output or expose operator paths.
    with subprocess.Popen(
        args,
        env=env,
        cwd=work,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=os.name == "posix",
        umask=0o077 if os.name == "posix" else -1,
    ) as process:
        try:
            status = process.wait(timeout=max(0, deadline - time.monotonic()))
        except BaseException as error:
            with suppress(ProcessLookupError):
                if os.name == "posix":
                    os.killpg(process.pid, signal.SIGKILL)
                else:
                    process.kill()
            if isinstance(error, subprocess.TimeoutExpired):
                raise RuntimeError(f"{step} timed out.") from None
            raise
    if status:
        raise RuntimeError(f"{step} failed (exit {status}).")


def _verify_conda(prefix: Path, expected: dict[str, str]) -> None:
    _trusted_directory(prefix)
    metadata = prefix / "conda-meta"
    _trusted_directory(metadata)
    if not (metadata / "history").is_file():
        raise RuntimeError("Missing Conda history.")
    for record in metadata.glob("*.json"):
        with record.open("rb") as stream:
            data = json.load(stream)
        filename = data.get("fn") if isinstance(data, dict) else None
        if (
            not isinstance(filename, str)
            or filename not in expected
            or data.get("sha256") != expected.pop(filename)
        ):
            raise RuntimeError("Installed Conda package differs from the lock.")
    if expected:
        raise RuntimeError("Missing locked Conda packages.")


@dataclass(frozen=True)
class OfflineBuilder:
    """The caller owns transaction cleanup, compatibility probing and activation."""

    micromamba: Path
    root: Path
    timeout: float = 900

    def build(self, prefix: Path, staged: tuple[tuple[LockedPackage, Path], ...]) -> None:
        _trusted_directory(self.root)
        _trusted_directory(prefix.parent)
        if not prefix.is_relative_to(self.root) or prefix.exists() or prefix.is_symlink():
            raise ValueError("Expected a new managed prefix.")
        if not self.micromamba.is_absolute() or not self.micromamba.is_file():
            raise ValueError("Configure an absolute micromamba executable.")
        if not math.isfinite(self.timeout) or self.timeout <= 0:
            raise ValueError("Invalid installation timeout.")
        deadline = time.monotonic() + self.timeout
        conda = ["@EXPLICIT"]
        expected: dict[str, str] = {}
        wheels: list[str] = []
        for package, path in staged:
            _trusted_directory(path.parent)
            if (
                not path.is_relative_to(self.root)
                or path.name != package.filename
                or path.is_symlink()
                or not path.is_file()
                or path.stat().st_size != package.size
            ):
                raise ValueError("Expected a staged release artifact.")
            if package.artifact_type == "conda":
                expected[package.filename] = package.sha256
                conda.append(f"{path.as_uri()}#{package.sha256}")
            else:
                wheels.append(f"{path.as_uri()} --hash=sha256:{package.sha256}")
        if not expected:
            raise ValueError("A managed prefix requires locked Conda packages.")
        with tempfile.TemporaryDirectory(dir=prefix.parent) as directory:
            work = Path(directory)
            spec = work / "explicit.txt"
            spec.write_text("\n".join(conda) + "\n", encoding="ascii")
            _run(
                [
                    str(self.micromamba),
                    "create",
                    "--yes",
                    "--offline",
                    "--no-rc",
                    "--no-env",
                    "--always-copy",
                    "--skip-run-link-scripts",
                    "--no-pyc",
                    "--root-prefix",
                    str(work / "cache"),
                    "--prefix",
                    str(prefix),
                    "--file",
                    str(spec),
                ],
                work,
                deadline,
                "Conda installation",
            )
            _verify_conda(prefix, expected)
            if wheels:
                python = prefix / ("python.exe" if os.name == "nt" else "bin/python")
                if not python.resolve(strict=True).is_relative_to(prefix):
                    raise ValueError("Expected Python inside the managed prefix.")
                requirements = work / "wheels.txt"
                requirements.write_text("\n".join(wheels) + "\n", encoding="ascii")
                pip = [
                    str(python),
                    "-I",
                    "-m",
                    "pip",
                    "--isolated",
                    "--no-input",
                    "--disable-pip-version-check",
                    "--no-cache-dir",
                ]
                _run(
                    [
                        *pip,
                        "install",
                        "--no-index",
                        "--no-deps",
                        "--only-binary=:all:",
                        "--require-hashes",
                        "--requirement",
                        str(requirements),
                    ],
                    work,
                    deadline,
                    "Wheel installation",
                )
                _run([*pip, "check"], work, deadline, "Python dependency check")
