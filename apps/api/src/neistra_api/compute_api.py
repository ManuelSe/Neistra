"""Personal compute policy, presets and operator-controlled pack lifecycle."""

from __future__ import annotations

import os
from uuid import uuid4

from fastapi import APIRouter, Depends, Request, Response

from .compute_packs import PackRegistry
from .compute_policy import Label, Site, site_policy
from .compute_profiles import ComputeProfile, ProfileConflict, ProfileRegistry, ProfileState
from .environment_api import (
    Management,
    Operation,
    VersionRequest,
    _error,
    authorize_operator,
    managed,
)
from .environment_policy import Digest, _Record
from .host_adapter import HostError, Payload
from .settings import Settings


class Build(_Record):
    environment_digest: Digest


class Registration(Build):
    source: Label


def validate_target(profile: ComputeProfile, site: Site | None) -> None:
    if profile.backend == "local":
        if site and not site.allow_local:
            raise HostError("login_node_computation_disabled")
        if profile.cpus > (os.cpu_count() or 1) or (site and profile.cpus > site.max_cpus):
            raise HostError("local_cpu_limit")
        return
    if not site:
        raise HostError("scheduler_not_configured")
    if profile.account not in site.accounts or profile.partition not in site.partitions:
        raise HostError("unapproved_account_or_partition")
    if (profile.qos and profile.qos not in site.qos) or (
        profile.constraint and profile.constraint not in site.constraints
    ):
        raise HostError("unapproved_scheduler_option")
    if (
        profile.nodes > site.max_nodes
        or profile.tasks > site.max_tasks
        or profile.tasks < profile.nodes
        or profile.tasks * profile.cpus > site.max_cpus
        or profile.gpus > site.max_gpus
        or profile.memory_mb > site.max_memory_mb
        or profile.time_minutes > site.max_time_minutes
    ):
        raise HostError("resource_limit_exceeded")


def compute_router(settings: Settings) -> APIRouter:
    def authorize(request: Request, response: Response) -> None:
        authorize_operator(settings, request, response, "schedule")

    router = APIRouter(prefix="/api/v1/compute")
    admin = APIRouter(dependencies=[Depends(authorize)])
    registry = ProfileRegistry(settings.data_dir)
    operations = Management()

    def site_config() -> Site | None:
        try:
            return site_policy(settings)
        except HostError:
            raise _error(503, "Check the compute policy.") from None

    def storage() -> tuple[Site, PackRegistry]:
        site = site_config()
        if not site:
            raise _error(409, "No scheduler is configured.")
        try:
            site.validate_storage(settings)
            return site, PackRegistry(site.shared_root / "packs")
        except (ValueError, OSError, HostError):
            raise _error(409, "Check shared storage permissions, platform and user.") from None

    def current() -> ProfileState:
        try:
            return registry.read()
        except (OSError, ValueError):
            raise _error(409, "Compute profiles are unavailable. Check storage.") from None

    @admin.post("/state")
    def state() -> Payload:
        site = site_config()
        operation = operations.status()
        data: Payload = {
            "profiles": current(),
            "packs": [],
            "environment_digest": None,
            "site": None,
            "progress": None if operation.stage in {"completed", "idle"} else operation.stage,
            "error": operation.error,
        }
        if site:
            public: Payload = site.model_dump(
                include={
                    "partitions",
                    "accounts",
                    "qos",
                    "constraints",
                    "allow_builds",
                    "allow_local",
                }
            )
            public.update(sources=sorted(site.sources), issue=None)
            data["site"] = public
            try:
                site.validate_storage(settings)
                if settings.micromamba:
                    env = managed(settings).active()
                    data["environment_digest"] = env.digest if env else None
                    packs = PackRegistry(site.shared_root / "packs")
                    data["packs"] = packs.list(env)
                    if operation.stage not in {"idle", "completed", "failed"}:
                        data["progress"] = packs.progress() or operation.stage
                public["partitions"] = site.probe(settings)
            except HostError as exc:
                public["issue"] = exc.code
            except (ValueError, OSError):
                public["issue"] = "environment_or_pack_unavailable"
        return data

    @admin.post("/profiles")
    def save_profiles(body: ProfileState) -> ProfileState:
        site = site_config()
        old = current()
        try:
            for profile in body.profiles:
                if profile in old.profiles and body.default != profile.name:
                    continue
                validate_target(profile, site)
                if profile.backend == "slurm":
                    _, packs = storage()
                    env = managed(settings).active()
                    if not env or not any(
                        p.digest == profile.pack_digest and not p.issue for p in packs.list(env)
                    ):
                        raise HostError("incompatible_environment_pack")
            return registry.replace(body)
        except ProfileConflict:
            raise _error(409, "Profiles changed. Refresh before saving.") from None
        except HostError as exc:
            raise _error(409, exc.code.replace("_", " ").capitalize() + ".") from None
        except (ValueError, OSError):
            raise _error(409, "Could not verify the profiles and packs.") from None

    def publish(body: Build) -> Operation:
        site, packs = storage()
        store = managed(settings)
        source = site.sources.get(body.source) if isinstance(body, Registration) else None
        if isinstance(body, Registration):
            if not source or source.environment_digest != body.environment_digest:
                raise _error(409, "Select an approved archive for the active environment.")
        elif not site.allow_builds:
            raise _error(403, "Pack creation is disabled on this host.")

        def run() -> None:
            pin = uuid4().hex
            version = store.pin(pin, body.environment_digest)
            try:
                prefix = store.prefix(version.digest)
                if source:
                    packs.register(prefix, version, source.archive, source.sha256)
                else:
                    packs.create(prefix, version)
            finally:
                store.unpin(pin)

        return operations.start("registering" if source else "building", run)

    @admin.post("/packs/create", status_code=202)
    def create(body: Build) -> Operation:
        return publish(body)

    @admin.post("/packs/register", status_code=202)
    def register(body: Registration) -> Operation:
        return publish(body)

    @admin.post("/packs/retire", status_code=202)
    def retire(body: VersionRequest) -> Operation:
        _, packs = storage()
        if any(p.backend == "slurm" and p.pack_digest == body.digest for p in current().profiles):
            raise _error(409, "Change the saved profiles using this pack first.")
        return operations.start("retiring", lambda: packs.retire(body.digest))

    @router.get("/choices")
    def choices(response: Response) -> Payload:
        response.headers["Cache-Control"] = "no-store"
        site = site_config()
        state = current()
        profiles = [p for p in state.profiles if p.backend == "local"]
        return {
            "profiles": {
                "revision": state.revision,
                "profiles": profiles,
                "default": state.default
                if any(p.name == state.default for p in profiles)
                else None,
            },
            "allow_local": site is None or site.allow_local,
            "allow_slurm": site is not None,
            "unavailable_default": state.default is not None
            and not any(p.name == state.default for p in profiles),
        }

    router.include_router(admin)
    return router
