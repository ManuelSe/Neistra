"""Login-scope policy, identity, receipt binding and recovery without a live scheduler."""

from __future__ import annotations

import hashlib
import json
import os
import platform
from dataclasses import replace
from pathlib import Path

import pytest
from neistra_api.compute_packs import Pack, PackRegistry, _stamp, _Stored
from neistra_api.compute_profiles import SlurmProfile
from neistra_api.environment_policy import PackageSelection
from neistra_api.host_adapter import HostEnvironment, HostError, HostSession, _launch
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_scheduler import (
    prepare,
    recover,
    release,
    require_capabilities,
    selection,
    verify,
)
from neistra_api.managed_environments import EnvironmentVersion
from neistra_api.settings import Settings

pytestmark = pytest.mark.skipif(platform.system() != "Linux", reason="Linux login node")

_PACK = hashlib.sha256(b"fixture").hexdigest()
_PROFILE = SlurmProfile(
    backend="slurm", name="My queue", account="lab", partition="short", pack_digest=_PACK
)
_VERSION = EnvironmentVersion(
    digest="a" * 64,
    selection=PackageSelection(catalog_sha256="b" * 64, package_ids=("caddforge-core",)),
    packages=(),
    platform="linux-aarch64" if platform.machine() == "aarch64" else "linux-64",
    python="3.12",
    host_api=1,
    external=False,
)


@pytest.fixture
def installation(tmp_path: Path) -> tuple[Settings, HostEnvironment, PackRegistry]:
    import pwd

    shared = tmp_path / "shared"
    commands = tmp_path / "commands"
    policy = tmp_path / "policy"
    for folder in (shared, commands, policy):
        folder.mkdir(mode=0o700)
    for command in ("sinfo", "sbatch", "sacct", "scancel", "squeue"):
        path = commands / command
        path.write_text("#!/bin/sh\necho short\n")
        path.chmod(0o700)
    site = dict(
        schema_version=1,
        user=pwd.getpwuid(os.getuid()).pw_name,
        command_directory=str(commands),
        shared_root=str(shared),
        platform=_VERSION.platform,
        partitions=["short", "hidden"],
        accounts=["lab"],
        max_nodes=2,
        max_tasks=4,
        max_cpus=8,
        max_gpus=1,
        max_memory_mb=2048,
        max_time_minutes=60,
    )
    (policy / "compute.json").write_text(json.dumps(site))
    (policy / "compute.json").chmod(0o600)
    settings = Settings(tmp_path / "data", "sqlite://", environment_policy=policy)
    python = tmp_path / "python"
    python.write_text(
        '#!/bin/sh\nprintf "%s\\n" "$USER" "$PATH" "$CADDFORGE_HOST_ROOT" "$PRIVATE"\n'
    )
    python.chmod(0o700)
    env = HostEnvironment(python, tmp_path / "local", _VERSION.digest)
    registry = PackRegistry(shared / "packs")
    path = registry.root / _PACK / "environment.tar.gz"
    path.parent.mkdir(mode=0o700)
    path.write_bytes(b"fixture")
    Path(f"{path}.sha256").write_text(_PACK)
    path.chmod(0o600)
    Path(f"{path}.sha256").chmod(0o600)
    pack = Pack(digest=_PACK, environment_digest=env.digest, source="administrator", size_bytes=7)
    (path.parent / "pack.json").write_text(_Stored(pack=pack, stamp=_stamp(path)).model_dump_json())
    (path.parent / "pack.json").chmod(0o600)
    return settings, env, registry


def test_slurm_workspace_and_pins(
    installation: tuple[Settings, HostEnvironment, PackRegistry], monkeypatch: pytest.MonkeyPatch
) -> None:
    settings, env, registry = installation
    shared = prepare(settings, env, _PROFILE, _VERSION, None)
    assert shared.root.parent.parent == registry.root.parent and shared.root != env.root
    assert shared.scheduler
    monkeypatch.setenv("USER", "someone-else")
    monkeypatch.setenv("PRIVATE", "secret")
    with _launch(shared) as process:
        output = process.communicate(timeout=5)[0].decode().splitlines()
    assert output == [
        shared.scheduler.user,
        os.pathsep.join(
            (str(shared.scheduler.command_directory), str(env.python.parent), os.defpath)
        ),
        str(shared.root),
        "",
    ]
    assert registry.list(_VERSION)[0].pins == 0
    expected = _fingerprint(str(shared.root))
    with pytest.raises(HostError, match="scheduler_workspace_changed"):
        prepare(settings, env, _PROFILE, _VERSION, registry.root / "new.json", "b" * 64)
    assert not registry.list(_VERSION)[0].pins
    resource = selection(_PROFILE)["profile"]
    documents = shared.root / "profiles.json"
    initial = json.loads(documents.read_bytes())
    assert initial[resource]["archive"] == str(registry.root / _PACK / "environment.tar.gz")
    assert (
        prepare(settings, env, _PROFILE, _VERSION, registry.root / "active.json", expected)
        == shared
    )
    other = _PROFILE.model_copy(update={"cache": False, "cpus": 2})
    assert prepare(settings, env, other, _VERSION, registry.root / "other.json", expected) == shared
    current = json.loads(documents.read_bytes())
    assert current[resource] == initial[resource]
    assert current[selection(other)["profile"]]["cache"] is False
    assert registry.list(_VERSION)[0].pins == 2
    with pytest.raises(HostError, match="scheduler_workspace_changed"):
        release(settings, "other", env.digest, "b" * 64)
    assert registry.list(_VERSION)[0].pins == 2
    release(settings, "other", env.digest, expected)
    with pytest.raises(ValueError, match="pinned"):
        registry.retire(_PACK)
    (shared.scheduler.command_directory / "sinfo").unlink()
    assert recover(settings, env, _PROFILE) == shared
    with pytest.raises(HostError, match="scheduler_workspace_unavailable"):
        recover(replace(settings, data_dir=settings.data_dir.with_name("new")), env, _PROFILE)
    (shared.scheduler.command_directory / "sbatch").chmod(0o777)
    with pytest.raises(HostError, match="scheduler_command_unavailable"):
        _launch(shared)
    release(settings, "active", env.digest, expected)
    registry.retire(_PACK)


def test_slurm_policy_and_failed_publication(
    installation: tuple[Settings, HostEnvironment, PackRegistry],
) -> None:
    settings, env, registry = installation
    cases: list[tuple[dict[str, object], str]] = [
        ({"account": "unknown"}, "unapproved_account_or_partition"),
        ({"partition": "hidden"}, "scheduler_partition_unavailable"),
        ({"cpus": 9}, "resource_limit_exceeded"),
        ({"tasks": 2}, "unsupported_slurm_options"),
    ]
    for changes, code in cases:
        with pytest.raises(HostError, match=code):
            prepare(settings, env, _PROFILE.model_copy(update=changes), _VERSION, None)
    shared = prepare(settings, env, _PROFILE, _VERSION, None)
    expected = _fingerprint(str(shared.root))
    path = shared.root / "profiles.json"
    path.write_text(json.dumps({selection(_PROFILE)["profile"]: {"archive": "other"}}))
    with pytest.raises(HostError, match="invalid_scheduler_profiles"):
        prepare(settings, env, _PROFILE, _VERSION, registry.root / "failed.json", expected)
    assert not registry.list(_VERSION)[0].pins


def test_slurm_receipt_and_protocol() -> None:
    host = HostSession(HostEnvironment(Path("/bin/python"), Path("/work"), _VERSION.digest))
    host.capabilities = frozenset(
        {"slurm.v1", "packs.v1", "monitor.v1", "lookup", "readiness", "submit", "status", "cancel"}
    )
    require_capabilities(host)
    host.capabilities -= {"monitor.v1"}
    with pytest.raises(HostError, match="slurm_dispatch_unavailable"):
        require_capabilities(host)
    resources = dict(
        partition="short",
        account="lab",
        minutes=60,
        cpus=1,
        memory_mb=1024,
        gpus=0,
        cache=True,
        sha256=_PACK,
    )
    receipt = {
        **selection(_PROFILE),
        "resources": resources,
        "pack": {"sha256": _PACK, "sidecar_verified": True},
    }
    verify(_PROFILE, receipt)
    assert selection(_PROFILE.model_copy(update={"name": "Other"})) == selection(_PROFILE)
    for changed in [
        "local",
        {**receipt, "backend": "local"},
        {**receipt, "resources": {**resources, "cache": 1}},
        {**receipt, "resources": {**resources, "minutes": 61}},
        {**receipt, "pack": {"sha256": "d" * 64, "sidecar_verified": True}},
        {**receipt, "pack": {"sha256": _PACK, "sidecar_verified": False}},
    ]:
        with pytest.raises(HostError, match="invalid_review"):
            verify(_PROFILE, changed)
