from __future__ import annotations

import hashlib
import io
import json
import os
import shutil
import sys
import tarfile
import zipfile
from pathlib import Path

import pytest
from neistra_api.environment_builder import OfflineBuilder
from neistra_api.environment_policy import LockedPackage


def _lock(path: Path) -> tuple[LockedPackage, Path]:
    return LockedPackage(
        package_id=path.name.split("-")[0],
        kind="dependency",
        version="1",
        artifact_type="wheel" if path.suffix == ".whl" else "conda",
        filename=path.name,
        size=path.stat().st_size,
        sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
        python_min="3.10",
        python_max="3.14",
        qualification="unknown",
    ), path


def _package(root: Path) -> tuple[LockedPackage, Path]:
    path = root / "demo-1-0.tar.bz2"
    index = dict(name="demo", version="1", build="0", build_number=0, subdir="noarch", depends=[])
    with tarfile.open(path, "w:bz2") as archive:
        for name, content in [
            ("info/index.json", json.dumps(index).encode()),
            ("info/files", b"demo.txt\n"),
            ("demo.txt", b"installed"),
        ]:
            info = tarfile.TarInfo(name)
            info.size = len(content)
            archive.addfile(info, io.BytesIO(content))
    return _lock(path)


def test_environment_offline_micromamba(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    executable = shutil.which("micromamba")
    if executable is None:
        pytest.skip("micromamba not installed")
    root = tmp_path / "private root"
    root.mkdir(mode=0o700)
    monkeypatch.setenv("MAMBA_ROOT_PREFIX", str(tmp_path / "outside"))
    package = _package(root)
    builder = OfflineBuilder(Path(executable), root)
    prefix = root / "prefix"
    builder.build(prefix, (package,))
    assert (prefix / "demo.txt").read_bytes() == b"installed"
    assert set(root.iterdir()) == {prefix, package[1]}
    assert not (tmp_path / "outside").exists()
    with pytest.raises(ValueError, match="new managed prefix"):
        builder.build(prefix, (package,))
    assert (prefix / "demo.txt").read_bytes() == b"installed"

    lock, artifact = package
    wrong_hash = lock.model_copy(update={"sha256": "0" * 64})
    with pytest.raises(RuntimeError):
        builder.build(root / "tampered", ((wrong_hash, artifact),))
    assert (prefix / "demo.txt").read_bytes() == b"installed"


def test_environment_refuses_invalid_targets(tmp_path: Path) -> None:
    package = _package(tmp_path)
    prefix = tmp_path / "new"
    with pytest.raises(ValueError, match="absolute"):
        OfflineBuilder(Path("micromamba"), tmp_path).build(prefix, (package,))
    builder = OfflineBuilder(Path(sys.executable), tmp_path)
    with pytest.raises(ValueError, match="without redirects"):
        builder.build(tmp_path / ".." / "escape", (package,))
    with pytest.raises(ValueError, match="staged"):
        builder.build(prefix, ((package[0], tmp_path / "other"),))
    with pytest.raises(ValueError, match="requires locked Conda"):
        builder.build(prefix, ())
    assert not prefix.exists()


@pytest.mark.skipif(os.name != "posix", reason="POSIX fixture executable")
@pytest.mark.parametrize(
    ("script", "message"),
    [
        ("exit 17", "exit 17"),
        ("sleep 30", "timed out"),
        ('mkdir -p "$prefix/conda-meta"; touch "$prefix/conda-meta/history"', "Missing locked"),
    ],
)
def test_environment_failed_install(
    tmp_path: Path, script: str, message: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    tool = tmp_path / "tool"
    monkeypatch.setenv("SECRET", "private")
    tool.write_text(
        '#!/bin/sh\n[ -z "$SECRET" ] || exit 2\n'
        'while [ "$1" != "--prefix" ]; do shift; done\nprefix="$2"\n' + script
    )
    tool.chmod(0o700)
    with pytest.raises(RuntimeError, match=message):
        OfflineBuilder(tool, tmp_path, timeout=0.5).build(tmp_path / "new", (_package(tmp_path),))


@pytest.mark.skipif(os.name != "posix", reason="POSIX fixture executable")
def test_environment_offline_wheel(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    package = _package(tmp_path)
    tool = tmp_path / "tool"
    record = {"fn": package[0].filename, "sha256": package[0].sha256}
    tool.write_text(f"""#!{sys.executable}
import json, os, sys, venv
from pathlib import Path
assert "PIP_TARGET" not in os.environ
assert set(["--offline", "--no-rc", "--no-env", "--skip-run-link-scripts"]) <= set(sys.argv)
prefix = Path(sys.argv[sys.argv.index("--prefix") + 1])
venv.EnvBuilder(with_pip=True, symlinks=False).create(prefix)
metadata = prefix / "conda-meta"
metadata.mkdir()
(metadata / "history").touch()
(metadata / "demo-1-0.json").write_text(json.dumps({record!r}))
""")
    tool.chmod(0o700)
    wheel = tmp_path / "example-1-py3-none-any.whl"
    with zipfile.ZipFile(wheel, "w") as archive:
        archive.writestr("example.py", "installed = True")
        archive.writestr("example-1.dist-info/WHEEL", "Wheel-Version: 1.0\nTag: py3-none-any\n")
        archive.writestr(
            "example-1.dist-info/METADATA",
            "Metadata-Version: 2.1\nName: example\nVersion: 1\n",
        )
        archive.writestr("example-1.dist-info/RECORD", "")
    monkeypatch.setenv("PIP_TARGET", str(tmp_path / "outside"))
    prefix = tmp_path / "new"
    OfflineBuilder(tool, tmp_path).build(prefix, (package, _lock(wheel)))
    assert list(prefix.glob("lib/python*/site-packages/example.py"))
    assert not (tmp_path / "outside").exists()
