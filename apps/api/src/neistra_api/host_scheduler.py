"""Bind approved scheduling options to an installation's shared Host workspace."""

from __future__ import annotations

import hashlib
import json
import os
from dataclasses import replace
from pathlib import Path

from .compute_api import validate_target
from .compute_packs import PackRegistry
from .compute_policy import Site, site_policy
from .compute_profiles import SlurmProfile
from .environment_policy import _read, _unique
from .host_adapter import HostEnvironment, HostError, HostSession, Payload
from .host_catalog import _fingerprint
from .host_runtime import _private
from .managed_environments import EnvironmentVersion
from .settings import Settings
from .trajectory_files import _lock, _write_json


def require_capabilities(host: HostSession) -> None:
    required = {
        "slurm.v1",
        "packs.v1",
        "monitor.v1",
        "lookup",
        "readiness",
        "submit",
        "status",
        "cancel",
    }
    if not required.issubset(host.capabilities):
        raise HostError("slurm_dispatch_unavailable")


def _resources(profile: SlurmProfile) -> Payload:
    # The current Host supports one task on one node. Never discard an override.
    if (
        profile.nodes != 1
        or profile.tasks != 1
        or profile.distribution != "block"
        or profile.qos is not None
        or profile.constraint is not None
    ):
        raise HostError("unsupported_slurm_options")
    return {
        "partition": profile.partition,
        "account": profile.account,
        "minutes": profile.time_minutes,
        "cpus": profile.cpus,
        "memory_mb": profile.memory_mb,
        "gpus": profile.gpus,
        "cache": profile.cache,
        "sha256": profile.pack_digest,
    }


def selection(profile: SlurmProfile) -> dict[str, str]:
    """A renamed preset retains its identity. Changing any resource creates a new one."""
    return {"backend": "slurm", "profile": _fingerprint(_resources(profile))}


def verify(profile: SlurmProfile, compute: object) -> None:
    """Confirm the producer reviewed this exact target before accepting a receipt."""
    if (
        not isinstance(compute, dict)
        or any(compute.get(k) != v for k, v in selection(profile).items())
        or _fingerprint(compute.get("resources")) != _fingerprint(_resources(profile))
        or not isinstance(pack := compute.get("pack"), dict)
        or pack.get("sha256") != profile.pack_digest
        or pack.get("sidecar_verified") is not True
    ):
        raise HostError("invalid_review")


def _site(settings: Settings) -> Site:
    site = site_policy(settings)
    if site is None:
        raise HostError("scheduler_not_configured")
    return site


def _root(settings: Settings, site: Site, digest: str) -> Path:
    instance = hashlib.sha256(os.fsencode(settings.data_dir.resolve())).hexdigest()[:32]
    return site.shared_root / f"host-{instance}" / digest


def _workspace(
    settings: Settings, env: HostEnvironment, site: Site, *, create: bool
) -> HostEnvironment:
    if os.pathsep in str(site.command_directory) or os.pathsep in str(env.python.parent):
        raise HostError("invalid_scheduler_path")
    root = _root(settings, site, env.digest)
    _private(root.parent, create=create)
    _private(root, create=create)
    return replace(env, root=root, scheduler=site, threads=1)


def _bind(root: Path, profile: SlurmProfile, archive: Path) -> None:
    """Publish entire immutable entries atomically. Other reviews may still need old ones."""
    path = root / "profiles.json"
    lock = root / "profiles.lock"
    if lock.is_symlink():
        raise HostError("invalid_scheduler_profiles")
    with lock.open("a+b") as stream:
        _lock(stream)
        profiles = {}
        if path.exists() or path.is_symlink():
            profiles = json.loads(_read(path, 4 * 1024**2), object_pairs_hook=_unique)
            if not isinstance(profiles, dict):
                raise HostError("invalid_scheduler_profiles")
        key = selection(profile)["profile"]
        record = {**_resources(profile), "archive": str(archive)}
        if key in profiles:
            if _fingerprint(profiles[key]) != _fingerprint(record):
                raise HostError("invalid_scheduler_profiles")
            return
        profiles[key] = record
        if len(json.dumps(profiles)) > 4 * 1024**2:
            raise HostError("scheduler_profile_limit")
        _write_json(path, profiles)


def prepare(
    settings: Settings,
    env: HostEnvironment,
    profile: SlurmProfile,
    version: EnvironmentVersion,
    journal: Path | None,
    expected_root: str | None = None,
) -> HostEnvironment:
    """Only journaled runs hold pins. A review cannot dispatch work."""
    site = _site(settings)
    validate_target(profile, site)
    _resources(profile)
    if version.digest != env.digest or version.platform != site.platform:
        raise HostError("incompatible_pack")
    try:
        if profile.partition not in site.probe(settings):
            raise HostError("scheduler_partition_unavailable")
        shared = _workspace(settings, env, site, create=True)
        registry = PackRegistry(site.shared_root / "packs")
        if journal is None:
            _bind(shared.root, profile, registry.verify(profile.pack_digest, version))
            return shared
        if _fingerprint(str(shared.root)) != expected_root:
            raise HostError("scheduler_workspace_changed")
        journal.with_suffix(".pending").touch(mode=0o600)
        key = journal.stem
        archive = registry.pin(profile.pack_digest, key, version)
        try:
            _bind(shared.root, profile, archive)
        except BaseException:
            registry.unpin(key)
            raise
        return shared
    except (KeyError, OSError, ValueError, RecursionError):
        raise HostError("scheduler_preparation_failed") from None


def recover(settings: Settings, env: HostEnvironment, profile: SlurmProfile) -> HostEnvironment:
    """Observe and cancel on the original registry even during an admission outage."""
    site = _site(settings)
    try:
        site.validate_storage(settings)
        for name in ("sbatch", "squeue", "sacct", "scancel"):
            site.command(name)
        return _workspace(settings, env, site, create=False)
    except (KeyError, OSError, ValueError):
        raise HostError("scheduler_workspace_unavailable") from None


def release(settings: Settings, key: str, digest: str, expected_root: str) -> None:
    site = _site(settings)
    try:
        site.validate_storage(settings)
        if _fingerprint(str(_root(settings, site, digest))) != expected_root:
            raise HostError("scheduler_workspace_changed")
        PackRegistry(site.shared_root / "packs").unpin(key)
    except (KeyError, OSError, ValueError):
        raise HostError("scheduler_release_failed") from None
