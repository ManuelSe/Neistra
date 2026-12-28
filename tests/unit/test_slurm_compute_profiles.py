"""Compute presets are instance settings, independent of project and browser lifetimes."""

import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

import pytest
from neistra_api.compute_profiles import (
    LocalProfile,
    ProfileConflict,
    ProfileRegistry,
    ProfileState,
    SlurmProfile,
)
from pydantic import ValidationError

_SLURM: dict[str, object] = {
    "backend": "slurm",
    "name": "GPU queue",
    "partition": "gpu-1",
    "account": "group_1",
    "pack_digest": "a" * 64,
    "nodes": 2,
    "tasks": 8,
    "cpus": 4,
    "gpus": 2,
    "memory_mb": 4096,
    "time_minutes": 90,
    "distribution": "cyclic",
    "qos": "normal",
    "constraint": "a100",
    "cache": False,
}
_LOCAL = LocalProfile(name="Desktop", backend="local", cpus=2)


def test_profile_lifecycle_and_immutable_run_snapshot(tmp_path: Path) -> None:
    first = ProfileRegistry(tmp_path)
    assert first.read() == ProfileState(revision=0, profiles=(), default=None)
    draft = ProfileState.model_validate(
        {"revision": 0, "profiles": [_LOCAL.model_dump(), _SLURM], "default": "GPU queue"}
    )
    saved = first.replace(draft)
    second = ProfileRegistry(tmp_path)
    assert second.read() == saved
    profile = second.read().resolve()
    assert isinstance(profile, SlurmProfile)
    assert profile.model_dump() == _SLURM
    assert second.read().resolve("Desktop").model_dump() == _LOCAL.model_dump()

    run = SlurmProfile.model_validate({**profile.model_dump(), "cpus": 3})
    assert second.read().resolve().cpus == 4
    duplicate = SlurmProfile.model_validate({**_SLURM, "name": "GPU copy"})
    second.replace(
        ProfileState(revision=1, profiles=(_LOCAL, profile, duplicate), default="Desktop")
    )
    with pytest.raises(ProfileConflict):
        first.replace(saved)
    assert first.read().resolve() == _LOCAL
    renamed = SlurmProfile.model_validate(
        {**duplicate.model_dump(), "name": "Other", "pack_digest": "b" * 64}
    )
    first.replace(ProfileState(revision=2, profiles=(renamed,), default=None))
    assert second.read().resolve("Other") == renamed
    with pytest.raises(ValueError, match="existing"):
        second.read().resolve("GPU copy")
    with pytest.raises(ValueError, match="existing"):
        second.read().resolve()
    second.replace(ProfileState(revision=3, profiles=(), default=None))
    assert first.read().profiles == ()
    assert run.model_dump() == {**_SLURM, "cpus": 3}
    with pytest.raises(ValidationError):
        run.cpus = 4  # type: ignore[misc]  # Verify runtime immutability too.


@pytest.mark.parametrize(
    "patch",
    [
        {"backend": "ssh"},
        {"backend": "local"},
        {"name": " bad"},
        {"name": "../escape"},
        {"name": "a\nb"},
        {"partition": "--help"},
        {"partition": "gpu --other"},
        {"account": "a;b"},
        {"qos": "$(cmd)"},
        {"constraint": "a/b"},
        {"pack_digest": "A" * 64},
        {"pack_digest": "a" * 63},
        {"memory_mb": 0},
        {"time_minutes": 1.5},
        {"nodes": True},
        {"tasks": "2"},
        {"cpus": 0},
        {"gpus": -1},
        {"distribution": "custom"},
        {"cache": 1},
        {"cache_path": "/tmp/cache"},
        {"password": "secret"},
        {"parameters": {}},
        {"command": "other"},
    ],
)
def test_reject_untyped_or_unsafe_profile_fields(patch: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        ProfileState.model_validate(
            {"revision": 0, "profiles": [{**_SLURM, **patch}], "default": None}
        )


def test_local_only_no_scheduler_and_consistent_default(tmp_path: Path) -> None:
    store = ProfileRegistry(tmp_path)
    store.replace(ProfileState(revision=0, profiles=(_LOCAL,), default="Desktop"))
    assert store.read().resolve() == _LOCAL
    with pytest.raises(ValidationError, match="existing"):
        ProfileState(revision=1, profiles=(), default="Desktop")
    with pytest.raises(ValidationError, match="unique"):
        ProfileState(
            revision=1,
            profiles=(_LOCAL, SlurmProfile.model_validate({**_SLURM, "name": "desktop"})),
            default=None,
        )


def test_simultaneous_saves_only_one_wins(tmp_path: Path) -> None:
    barrier = Barrier(2)

    def save(name: str) -> str | None:
        store = ProfileRegistry(tmp_path)
        original = store.read()
        item = LocalProfile(name=name, backend="local")
        barrier.wait(timeout=5)
        try:
            store.replace(ProfileState(revision=original.revision, profiles=(item,), default=name))
        except ProfileConflict:
            return None
        return name

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(save, ("First", "Second")))
    current = ProfileRegistry(tmp_path).read()
    assert results.count(None) == 1
    assert current.revision == 1
    assert current.resolve().name in results


def test_failed_write_keeps_prior_revision(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    store = ProfileRegistry(tmp_path)
    saved = store.replace(ProfileState(revision=0, profiles=(_LOCAL,), default="Desktop"))

    def interrupt(source: Path, target: Path) -> None:
        raise OSError("disk full")

    monkeypatch.setattr(os, "replace", interrupt)
    with pytest.raises(OSError, match="disk full"):
        store.replace(ProfileState(revision=1, profiles=(), default=None))
    assert store.read() == saved


def test_corrupt_registry_cannot_be_overwritten(tmp_path: Path) -> None:
    store = ProfileRegistry(tmp_path)
    original = store.read()
    path = tmp_path / "compute-profiles" / "registry.json"
    path.write_bytes(b'{"schema_version":2}')
    with pytest.raises(ValueError):
        store.replace(original)
    assert path.read_bytes() == b'{"schema_version":2}'


@pytest.mark.skipif(os.name != "posix", reason="POSIX ownership and permissions")
def test_private_root_and_no_redirected_writes(tmp_path: Path) -> None:
    store = ProfileRegistry(tmp_path)
    original = store.read()
    root = tmp_path / "compute-profiles"
    assert root.stat().st_mode & 0o077 == 0
    root.chmod(0o755)
    with pytest.raises(PermissionError):
        store.read()
    root.chmod(0o700)
    target = tmp_path / "outside"
    (root / "registry.lock").symlink_to(target)
    with pytest.raises(ValueError):
        store.replace(original)
    assert not target.exists()
