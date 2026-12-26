"""Personal-instance environment administration. No commands or paths in HTTP inputs."""

from __future__ import annotations

import platform
import sys
from collections.abc import Callable
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock, Thread

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict

from .compute_policy import require_local
from .environment_builder import OfflineBuilder
from .environment_policy import (
    Digest,
    EnvironmentPolicy,
    LockedPackage,
    PackageSelection,
    Permission,
    ReleaseCatalog,
    load_catalog,
    load_policy,
)
from .host_adapter import PROTOCOL, HostEnvironment, HostError
from .host_catalog import HostCatalogCache
from .host_runtime import runtime_root
from .managed_environments import EngineArtifactError, ManagedEnvironments
from .settings import Settings


class VersionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    digest: Digest


class Operation(BaseModel):
    model_config = ConfigDict(frozen=True)
    stage: str
    error: str | None = None


class Management:
    """One background transition per personal API. Prefix locks cover other processes."""

    def __init__(self) -> None:
        self._lock = Lock()
        self._operation = Operation(stage="idle")

    def status(self) -> Operation:
        with self._lock:
            return self._operation

    def start(self, stage: str, change: Callable[[], object]) -> Operation:
        def run() -> None:
            result = Operation(
                stage="failed",
                error="Environment change failed. Check the release lock and available disk space.",
            )
            try:
                change()
                result = Operation(stage="completed")
            except BlockingIOError:
                result = Operation(
                    stage="failed", error="An environment transaction is already active."
                )
            except HostError as exc:
                result = Operation(
                    stage="failed",
                    error=f"Host verification failed ({exc.code}). Check the installed packages.",
                )
            except EngineArtifactError as exc:
                result = Operation(stage="failed", error=str(exc))
            except (ValueError, OSError, RuntimeError) as exc:
                if (
                    isinstance(exc, ValueError)
                    and str(exc) == "Environment pinned by queued or running jobs."
                ):
                    result = Operation(stage="failed", error=str(exc))
            finally:
                with self._lock:
                    self._operation = result

        with self._lock:
            if self._operation.stage not in {"idle", "completed", "failed"}:
                raise _error(409, "An environment transaction is already active.")
            thread = Thread(target=run, name="environment-management", daemon=False)
            thread.start()
            self._operation = Operation(stage=stage)
            return self._operation


def _error(status: int, message: str) -> HTTPException:
    return HTTPException(status, detail={"code": "environment", "message": message})


def _probe(prefix: Path) -> None:
    python = prefix / "bin/python"
    if not python.resolve(strict=True).is_relative_to(prefix):
        raise ValueError("Expected a managed interpreter.")
    expected = f"{sys.version_info.major}.{sys.version_info.minor}"
    if not any((prefix / "conda-meta").glob(f"python-{expected}.*-*.json")):
        raise ValueError("Incompatible managed Python interpreter.")
    with TemporaryDirectory() as workspace:
        HostCatalogCache().discover(HostEnvironment(python, Path(workspace), "0" * 64))


def managed(settings: Settings) -> ManagedEnvironments:
    if settings.environment_policy is None or settings.micromamba is None:
        raise _error(503, "Ask the operator to configure a release catalog and micromamba.")
    machines = {
        ("Linux", "x86_64"): "linux-64",
        ("Linux", "aarch64"): "linux-aarch64",
        ("Darwin", "arm64"): "osx-arm64",
        ("Darwin", "x86_64"): "osx-64",
    }
    target = machines.get((platform.system(), platform.machine()))
    if not target:
        raise _error(503, "This platform does not support managed environments.")
    root = runtime_root(settings.data_dir) / "scientific-environments"
    return ManagedEnvironments(
        root,
        settings.environment_policy,
        platform=target,
        python=f"{sys.version_info.major}.{sys.version_info.minor}",
        host_api=PROTOCOL[0],
        build=OfflineBuilder(settings.micromamba, root).build,
        probe=_probe,
    )


class Access:
    def __init__(self, store: ManagedEnvironments, catalog: ReleaseCatalog):
        self.store = store
        self.catalog = catalog

    def select(self, selection: PackageSelection) -> tuple[LockedPackage, ...]:
        try:
            return self.catalog.select(
                selection,
                platform=self.store.platform,
                python=self.store.python,
                host_api=self.store.host_api,
            )
        except ValueError as exc:
            raise _error(409, str(exc)) from None


def authorize_operator(
    settings: Settings, request: Request, response: Response, action: Permission
) -> EnvironmentPolicy:
    response.headers["Cache-Control"] = "no-store"
    headers = request.headers
    origin = f"{request.url.scheme}://{headers.get('host', '')}"
    denied = _error(403, "Use the instance management key on an authorized connection.")
    if (
        not request.client
        or len(headers.getlist("host")) != 1
        or headers.getlist("origin") != [origin]
        or (settings.standalone_origin and origin != settings.standalone_origin)
        or any(
            key.startswith("x-forwarded") or key in {"via", "forwarded", "x-real-ip"}
            for key in headers
        )
        or len(headers.getlist("x-neistra-management")) != 1
    ):
        raise denied
    if not settings.environment_policy:
        raise _error(503, "Plugin management is not configured on this instance.")
    try:
        policy = load_policy(settings.environment_policy)
        policy.authorize(
            token=headers.get("x-neistra-management"),
            peer=request.client.host,
            secure=request.url.scheme == "https",
            action=action,
        )
        return policy
    except PermissionError:
        raise denied from None
    except (ValueError, OSError):
        raise _error(503, "Check the operator policy and storage permissions.") from None


def environment_router(settings: Settings) -> APIRouter:
    router = APIRouter(prefix="/api/v1/environments")
    management = Management()

    def authorize(request: Request, response: Response) -> Access:
        policy = authorize_operator(settings, request, response, "manage")
        assert settings.environment_policy is not None
        try:
            return Access(managed(settings), load_catalog(settings.environment_policy, policy))
        except (ValueError, OSError):
            raise _error(503, "Check the catalog digest and storage permissions.") from None

    def check_build() -> None:
        try:
            require_local(settings, build=True)
        except HostError as exc:
            raise _error(403, exc.code.replace("_", " ").capitalize()) from None

    @router.post("/state")
    def state(access: Access = Depends(authorize)) -> dict[str, object]:
        store = access.store
        try:
            operation = management.status()
            active, history = store.snapshot()
            versions = [
                {
                    "digest": v.digest,
                    "package_ids": v.selection.package_ids,
                    "external": v.external,
                    "platform": v.platform,
                    "python": v.python,
                    "engines": [
                        p.model_dump(include={"package_id", "version", "qualification"})
                        for p in v.packages
                        if p.kind == "engine"
                    ],
                }
                for v in history
            ]
        except (ValueError, OSError):
            raise _error(
                503, "Environment history is unavailable. Check the private store."
            ) from None
        return {
            "catalog": access.catalog,
            "active": active,
            "versions": versions,
            "platform": store.platform,
            "python": store.python,
            "operation": operation,
        }

    @router.post("/preview")
    def preview(
        selection: PackageSelection, access: Access = Depends(authorize)
    ) -> dict[str, object]:
        return {"packages": access.select(selection)}

    @router.post("/install", status_code=202)
    def install(selection: PackageSelection, access: Access = Depends(authorize)) -> Operation:
        access.select(selection)
        check_build()
        return management.start("installing", lambda: access.store.install(selection))

    @router.post("/repair", status_code=202)
    def repair(version: VersionRequest, access: Access = Depends(authorize)) -> Operation:
        check_build()
        return management.start("repairing", lambda: access.store.repair(version.digest))

    @router.post("/rollback", status_code=202)
    def rollback(version: VersionRequest, access: Access = Depends(authorize)) -> Operation:
        return management.start("restoring", lambda: access.store.rollback(version.digest))

    @router.post("/remove", status_code=202)
    def remove(version: VersionRequest, access: Access = Depends(authorize)) -> Operation:
        return management.start("removing", lambda: access.store.remove(version.digest))

    return router
