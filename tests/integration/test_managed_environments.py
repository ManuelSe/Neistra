from __future__ import annotations

import hashlib
import json
import multiprocessing
import os
import shutil
from dataclasses import replace
from pathlib import Path

import pytest
from neistra_api.environment_builder import OfflineBuilder
from neistra_api.environment_policy import LockedPackage, PackageSelection
from neistra_api.managed_environments import ManagedEnvironments

from tests.integration.test_environment_builder import _package


def _write(path: Path, data: bytes) -> None:
    path.write_bytes(data)
    path.chmod(0o600)


def _release(parent: Path, version: str = "1.0") -> PackageSelection:
    directory = parent / "trust"
    artifacts = directory / "artifacts"
    directory.mkdir(mode=0o700, exist_ok=True)
    artifacts.mkdir(mode=0o700, exist_ok=True)
    payload = version.encode()
    filename = f"core-{version}-py3-none-any.whl"
    _write(artifacts / filename, payload)
    package: dict[str, object] = {
        "package_id": "core",
        "version": version,
        "kind": "core",
        "artifact_type": "wheel",
        "filename": filename,
        "revision": "f" * 40,
        "sha256": hashlib.sha256(payload).hexdigest(),
        "size": len(payload),
        "python_min": "3.10",
        "python_max": "3.12",
        "qualification": "unknown",
    }
    return _publish(directory, package)


def _publish(directory: Path, package: dict[str, object]) -> PackageSelection:
    catalog = {
        "schema_version": 1,
        "platform": "linux-64",
        "host_api_min": 1,
        "host_api_max": 1,
        "packages": [package],
    }
    raw = json.dumps(catalog).encode()
    digest = hashlib.sha256(raw).hexdigest()
    policy = {
        "schema_version": 1,
        "mode": "local",
        "permissions": ["manage"],
        "token_sha256": "a" * 64,
        "catalog_sha256": digest,
    }
    _write(directory / "catalog.json", raw)
    _write(directory / "policy.json", json.dumps(policy).encode())
    return PackageSelection(catalog_sha256=digest, package_ids=(str(package["package_id"]),))


def _build(prefix: Path, staged: tuple[tuple[LockedPackage, Path], ...]) -> None:
    assert not prefix.exists()
    (prefix / "conda-meta").mkdir(parents=True)
    (prefix / "conda-meta" / "history").write_bytes(staged[0][1].read_bytes())
    (prefix / "installed-at").write_text(str(prefix))


def _probe(prefix: Path) -> None:
    assert (prefix / "installed-at").read_text() == str(prefix)
    assert not (prefix.parent / "staged").exists()


def _manager(parent: Path) -> ManagedEnvironments:
    return ManagedEnvironments(
        parent / "profiles",
        parent / "trust",
        platform="linux-64",
        python="3.12",
        host_api=1,
        build=_build,
        probe=_probe,
    )


def test_environment_update_pins_and_retained_results(tmp_path: Path) -> None:
    manager = _manager(tmp_path)
    assert manager.active() is None
    first = manager.install(_release(tmp_path))
    path = manager.prefix(first.digest)
    result = tmp_path / "retained-result"
    result.write_bytes(b"first")
    manager.pin("running", first.digest)

    def during_build(prefix: Path, staged: tuple[tuple[LockedPackage, Path], ...]) -> None:
        other = _manager(tmp_path)
        assert other.active() == first
        assert other.versions() == (first,)
        other.pin("queued", first.digest)
        with pytest.raises(BlockingIOError):
            other.remove(first.digest)
        _build(prefix, staged)

    second = replace(manager, build=during_build).install(_release(tmp_path, "2.0"))
    assert second.packages[0].version == "2.0"
    restarted = _manager(tmp_path)
    assert restarted.active() == second
    assert restarted.pinned("queued") == first
    assert restarted.pin("queued", first.digest) == first
    with pytest.raises(ValueError, match="changed"):
        restarted.pin("queued", second.digest)
    with pytest.raises(ValueError, match="changed"):
        restarted.pin("late", first.digest)
    for job in ("running", "queued"):
        with pytest.raises(ValueError, match="pinned"):
            restarted.remove(first.digest)
        restarted.unpin(job)
        assert restarted.pinned(job) is None
    assert restarted.rollback(first.digest) == first
    assert restarted.active() == first
    restarted.remove(first.digest)
    assert not path.exists()
    assert restarted.active() is None
    assert restarted.rollback(second.digest) == second
    assert result.read_bytes() == b"first"


def test_environment_repair_never_overwrites_live_version(tmp_path: Path) -> None:
    manager = _manager(tmp_path)
    first = manager.install(_release(tmp_path))
    manager.pin("queued", first.digest)
    old = manager.prefix(first.digest)
    (old / "installed-at").unlink()
    repaired = manager.repair()
    assert first.digest != repaired.digest
    assert repaired.packages == first.packages
    assert not (old / "installed-at").exists()
    assert manager.active() == repaired
    with pytest.raises(FileNotFoundError):
        manager.rollback(first.digest)
    assert manager.active() == repaired
    _release(tmp_path, "2.0")
    with pytest.raises(ValueError, match="Catalog changed"):
        manager.repair()


def _interrupt(parent: Path, selection: PackageSelection) -> None:
    def exit_before_publish(prefix: Path) -> None:
        _probe(prefix)
        os._exit(17)

    replace(_manager(parent), probe=exit_before_publish).install(selection)


def test_environment_interrupted_update(tmp_path: Path) -> None:
    manager = _manager(tmp_path)
    first = manager.install(_release(tmp_path))
    manager.pin("queued", first.digest)
    selection = _release(tmp_path, "2.0")
    process = multiprocessing.get_context("spawn").Process(
        target=_interrupt, args=(tmp_path, selection)
    )
    process.start()
    process.join(timeout=20)
    if process.is_alive():
        process.kill()
        process.join()
    assert process.exitcode == 17
    restarted = _manager(tmp_path)
    assert restarted.active() == first
    assert len(list(manager.root.glob("*/prefix"))) == 2
    restarted.recover()
    restarted.recover()
    assert list(manager.root.glob("*/prefix")) == [restarted.prefix(first.digest)]
    with pytest.raises(ValueError, match="pinned"):
        restarted.remove(first.digest)
    assert restarted.install(selection) != first


def test_environment_failure_before_publication(tmp_path: Path) -> None:
    manager = _manager(tmp_path)
    first = manager.install(_release(tmp_path))
    selection = _release(tmp_path, "2.0")

    def reject(prefix: Path) -> None:
        raise RuntimeError("Probe failed")

    def supersede(prefix: Path) -> None:
        _release(tmp_path, "3.0")

    with pytest.raises(RuntimeError, match="Probe failed"):
        replace(manager, probe=reject).install(selection)
    with pytest.raises(ValueError, match="policy changed"):
        replace(manager, probe=supersede).install(selection)
    selection = _release(tmp_path, "2.0")
    _write(manager.directory / "artifacts" / "core-2.0-py3-none-any.whl", b"bad")
    with pytest.raises(ValueError, match="integrity"):
        manager.install(selection)
    assert manager.active() == first
    assert list(manager.root.glob("*/prefix")) == [manager.prefix(first.digest)]


def test_environment_external_adoption_is_read_only(tmp_path: Path) -> None:
    prefix = tmp_path / "external"
    selection = _release(tmp_path)
    (prefix / "conda-meta").mkdir(parents=True)
    history = prefix / "conda-meta" / "history"
    history.write_text("1.0")
    (prefix / "installed-at").write_text(str(prefix))
    manager = replace(_manager(tmp_path), external_prefix=prefix)
    with pytest.raises(ValueError, match="separate"):
        replace(manager, root=prefix / "nested")
    assert not (prefix / "nested").exists()
    with pytest.raises(ValueError, match="verification required"):
        manager.adopt(selection)

    def verify(path: Path, packages: tuple[LockedPackage, ...]) -> None:
        assert path == prefix
        assert history.read_text() == packages[0].version

    manager = replace(manager, verify_external=verify)
    adopted = manager.adopt(selection)
    assert adopted.external and manager.prefix(adopted.digest) == prefix
    with pytest.raises(ValueError, match="managed environment"):
        manager.repair()
    with pytest.raises(ValueError, match="changed"):
        replace(manager, external_prefix=tmp_path / "trust").prefix(adopted.digest)
    installed = manager.install(selection)
    manager.rollback(adopted.digest)
    manager.remove(adopted.digest)
    assert history.read_text() == "1.0"
    assert manager.versions() == (installed,)


def test_environment_registry_incompatible_or_corrupt(tmp_path: Path) -> None:
    manager = _manager(tmp_path)
    first = manager.install(_release(tmp_path))
    with pytest.raises(ValueError, match="Incompatible"):
        replace(manager, host_api=2).rollback(first.digest)
    with pytest.raises(ValueError, match="Unknown"):
        manager.remove("../trust")
    path = manager.root / "registry.json"
    data = json.loads(path.read_bytes())
    data["schema_version"] = 2
    path.write_text(json.dumps(data))
    with pytest.raises(ValueError):
        manager.recover()
    data.update(schema_version=1, pending=first.digest)
    path.write_text(json.dumps(data))
    with pytest.raises(ValueError, match="Inconsistent"):
        manager.recover()
    assert (manager.root / first.digest / "prefix").is_dir()


def test_environment_removal_interrupted_after_retirement(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    manager = _manager(tmp_path)
    first = manager.install(_release(tmp_path))
    second = manager.install(_release(tmp_path, "2.0"))
    old = manager.prefix(first.digest)

    def fail(directory: Path) -> None:
        raise OSError("Cleanup interrupted")

    with monkeypatch.context() as patch:
        patch.setattr(shutil, "rmtree", fail)
        with pytest.raises(OSError, match="Cleanup interrupted"):
            manager.remove(first.digest)
    assert old.exists()
    assert manager.versions() == (second,)
    restarted = _manager(tmp_path)
    restarted.recover()
    assert not old.exists()
    assert restarted.active() == second


def test_environment_publication_write_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    manager = _manager(tmp_path)
    first = manager.install(_release(tmp_path))
    original = os.replace

    def publish(source: Path, dest: Path) -> None:
        data = json.loads(source.read_bytes())
        if data["active"] != first.digest:
            raise OSError("Write interrupted")
        original(source, dest)

    monkeypatch.setattr(os, "replace", publish)
    with pytest.raises(OSError, match="Write interrupted"):
        manager.install(_release(tmp_path, "2.0"))
    assert manager.active() == first
    assert manager.versions() == (first,)
    assert list(manager.root.glob("*/prefix")) == [manager.prefix(first.digest)]


def test_environment_micromamba_activation(tmp_path: Path) -> None:
    executable = shutil.which("micromamba")
    if not executable:
        pytest.skip("micromamba not installed")
    manager = _manager(tmp_path)
    manager.directory.mkdir(mode=0o700)
    artifacts = manager.directory / "artifacts"
    artifacts.mkdir(mode=0o700)
    lock, artifact = _package(artifacts)
    artifact.chmod(0o600)
    package = lock.model_dump()
    package.update(kind="core", revision="a" * 40)
    selection = _publish(manager.directory, package)
    builder = OfflineBuilder(Path(executable), manager.root)

    def probe(prefix: Path) -> None:
        assert (prefix / "demo.txt").read_bytes() == b"installed"
        assert not (prefix.parent / "staged").exists()

    manager = replace(manager, build=builder.build, probe=probe)
    first = manager.install(selection)
    second = manager.repair()
    assert manager.active() == second
    manager.rollback(first.digest)
    manager.remove(second.digest)
    probe(manager.prefix(first.digest))
