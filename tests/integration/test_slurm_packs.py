from __future__ import annotations

import hashlib
import os
import shutil
import sys
from pathlib import Path

import pytest
from neistra_api.compute_packs import PackRegistry
from neistra_api.environment_policy import LockedPackage, PackageSelection
from neistra_api.managed_environments import EnvironmentVersion

pytestmark = pytest.mark.skipif(os.name != "posix", reason="Slurm shared storage requires POSIX")


@pytest.fixture
def version() -> EnvironmentVersion:
    package = LockedPackage(
        package_id="caddforge-core",
        kind="core",
        version="1",
        revision="0" * 40,
        filename="caddforge_core-1-py3-none-any.whl",
        artifact_type="wheel",
        sha256="a" * 64,
        size=1,
        python_min="3.11",
        python_max="3.14",
        qualification="unknown",
    )
    return EnvironmentVersion(
        digest="b" * 64,
        selection=PackageSelection(catalog_sha256="c" * 64, package_ids=("caddforge-core",)),
        packages=(package,),
        platform="linux-64",
        python="3.12",
        host_api=1,
        external=False,
    )


@pytest.fixture
def prefix(tmp_path: Path) -> Path:
    # Run an isolated interpreter against a fixture implementing the two producer functions.
    path = tmp_path / "prefix"
    (path / "bin").mkdir(parents=True, mode=0o700)
    path.chmod(0o700)
    (path / "conda-meta").mkdir()
    (path / "conda-meta/history").touch()
    (path / "bin/conda-pack").touch()
    shutil.copy(sys.executable, path / "bin/python")
    (path / "pyvenv.cfg").write_text(
        f"home = {sys.base_prefix}/bin\ninclude-system-site-packages = false\n"
    )
    core = (
        path
        / f"lib/python{sys.version_info.major}.{sys.version_info.minor}"
        / "site-packages/caddforge/core"
    )
    core.mkdir(parents=True)
    (core / "env_pack.py").write_text("""
import hashlib,os
from pathlib import Path
def create_env_pack(archive,*,env_prefix,conda_pack_executable):
    assert "SECRET" not in os.environ
    assert conda_pack_executable == str(env_prefix/"bin/conda-pack")
    archive.write_bytes(b"fixture")
    if not (env_prefix/"complete").exists():
        raise RuntimeError("Missing managed files")
    Path(str(archive)+".sha256").write_text(hashlib.sha256(archive.read_bytes()).hexdigest())
""")
    (core / "pack_info.py").write_text("""
import hashlib
def inspect_env_pack(archive,packages):
    assert list(packages)==["caddforge-core"]
    return dict(schema=1, sha256=hashlib.sha256(archive.read_bytes()).hexdigest(),
                sidecar_verified=True, platform="linux", architecture="x86_64",
                packages={"python":"3.12.4","caddforge-core":"1"})
""")
    (path / "complete").touch()
    return path


def test_slurm_build_recovery(
    tmp_path: Path, prefix: Path, version: EnvironmentVersion, monkeypatch: pytest.MonkeyPatch
) -> None:
    registry = PackRegistry(tmp_path / "packs")
    monkeypatch.setenv("SECRET", "unrelated")
    with registry._exclusive("build.lock"):
        assert registry.progress()
        with pytest.raises(BlockingIOError):
            registry.create(prefix, version)
    (registry.root / "building").mkdir()
    (registry.root / "building/interrupted").touch()
    pack = registry.create(prefix, version)
    assert registry.progress() is None
    assert pack.size_bytes == 7
    with pytest.raises(ValueError, match="already registered"):
        registry.create(prefix, version)
    (prefix / "complete").unlink()
    with pytest.raises(RuntimeError, match="Pack creation"):
        registry.create(prefix, version)
    assert registry.list(version) == (pack,)
    assert not (registry.root / "building").exists()
    assert registry.list(None)[0].issue
    with pytest.raises(ValueError, match="another environment"):
        registry.pin(pack.digest, "job", version.model_copy(update={"digest": "d" * 64}))
    path = registry.pin(pack.digest, "job", version)
    assert registry.pin(pack.digest, "job", version) == path
    reopened = PackRegistry(registry.root)
    assert reopened.list(version)[0].pins == 1
    with pytest.raises(ValueError, match="pinned"):
        reopened.retire(pack.digest)
    assert path.read_bytes() == b"fixture"
    reopened.unpin("job")
    path.write_bytes(b"changed")
    assert registry.list(version)[0].issue
    with pytest.raises(ValueError, match="changed"):
        registry.pin(pack.digest, "other", version)
    registry.retire(pack.digest)
    assert not registry.list(version)


def test_slurm_register(tmp_path: Path, prefix: Path, version: EnvironmentVersion) -> None:
    registry = PackRegistry(tmp_path / "packs")
    archive = tmp_path / "existing.tar.gz"
    checksum = tmp_path / "existing.tar.gz.sha256"
    archive.write_bytes(b"approved")
    archive.chmod(0o600)
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    with pytest.raises(FileNotFoundError):
        registry.register(prefix, version, archive, digest)
    checksum.write_text(f"{digest}  existing.tar.gz\n")
    checksum.chmod(0o600)
    with pytest.raises(ValueError, match="checksum"):
        registry.register(prefix, version, archive, "0" * 64)
    updates: list[dict[str, object]] = [
        {"platform": "linux-aarch64"},
        {"python": "3.13"},
        {"packages": (version.packages[0].model_copy(update={"version": "2"}),)},
    ]
    for update in updates:
        with pytest.raises(ValueError, match="incompatible"):
            registry.register(prefix, version.model_copy(update=update), archive, digest)
    pack = registry.register(prefix, version, archive, digest)
    assert pack.source == "administrator"
    archive.write_bytes(b"replaced")
    copy = registry.pin(digest, "job", version)
    assert copy.read_bytes() == b"approved"
    Path(f"{copy}.sha256").unlink()
    with pytest.raises(ValueError, match="checksum"):
        registry.pin(digest, "next", version)
    with pytest.raises(ValueError):
        registry.retire("../")
