from __future__ import annotations

import hashlib
import json
import os
import platform
import pwd
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from neistra_api.compute_api import compute_router, validate_target
from neistra_api.compute_policy import require_local, site_policy
from neistra_api.compute_profiles import SlurmProfile
from neistra_api.host_adapter import HostError
from neistra_api.settings import Settings

from tests.integration.test_environment_api import _HEADERS, _KEY
from tests.support.api_client import ApiClient

_ROOT = "/api/v1/compute/"


def _site(tmp_path: Path) -> tuple[Settings, ApiClient]:
    policy = tmp_path / "policy"
    policy.mkdir(mode=0o700)
    storage = tmp_path / "shared"
    storage.mkdir(mode=0o700)
    commands = tmp_path / "bin"
    commands.mkdir(mode=0o700)
    for name in ("squeue", "sacct", "scancel", "sbatch", "sinfo"):
        command = commands / name
        command.write_text("#!/bin/sh\necho short\\*\necho other\n")
        command.chmod(0o700)
    (policy / "compute.json").write_text(
        json.dumps(
            {
                "schema_version": 1,
                "user": pwd.getpwuid(os.getuid()).pw_name,
                "command_directory": str(commands),
                "shared_root": str(storage),
                "platform": "linux-aarch64" if platform.machine() == "aarch64" else "linux-64",
                "partitions": ["short", "unavailable"],
                "accounts": ["lab"],
                "qos": ["regular"],
                "max_nodes": 2,
                "max_tasks": 4,
                "max_cpus": 8,
                "max_gpus": 1,
                "max_memory_mb": 4096,
                "max_time_minutes": 120,
            }
        )
    )
    (policy / "policy.json").write_text(
        json.dumps(
            {
                "schema_version": 1,
                "mode": "local",
                "permissions": ["schedule"],
                "token_sha256": hashlib.sha256(_KEY.encode()).hexdigest(),
                "catalog_sha256": "0" * 64,
            }
        )
    )
    for file in policy.iterdir():
        file.chmod(0o600)
    settings = Settings(tmp_path / "data", "sqlite://", environment_policy=policy)
    app = FastAPI()
    app.include_router(compute_router(settings))
    return settings, ApiClient(app)


def test_state_permissions_and_outages(tmp_path: Path) -> None:
    settings, client = _site(tmp_path)

    def state() -> dict[str, Any]:
        result = client.post(_ROOT + "state", headers=_HEADERS)
        assert result.status_code == 200, result.text
        assert str(tmp_path) not in result.text
        return dict(result.json()["site"])

    assert client.post(_ROOT + "state").status_code == 403
    assert client.post(_ROOT + "state", headers={**_HEADERS, "Via": "proxy"}).status_code == 403
    assert state()["partitions"] == ["short"]
    with pytest.raises(HostError, match="login_node_computation_disabled"):
        require_local(settings)
    with pytest.raises(HostError, match="login_node_builds_disabled"):
        require_local(settings, build=True)
    (tmp_path / "bin/sinfo").write_text("#!/bin/sh\nexit 1\n")
    assert state()["issue"] == "scheduler_unavailable"
    (tmp_path / "bin/scancel").unlink()
    assert state()["issue"] == "scheduler_command_unavailable"
    (tmp_path / "shared").chmod(0o500)
    assert state()["issue"] == "shared_storage_unavailable"
    (tmp_path / "shared").chmod(0o700)
    (tmp_path / "policy/compute.json").write_text("{}")
    with pytest.raises(HostError, match="invalid_compute_policy"):
        require_local(settings)


def test_local_profile_without_scheduler(tmp_path: Path) -> None:
    settings, client = _site(tmp_path)
    (tmp_path / "policy/compute.json").unlink()
    require_local(settings)
    state = {
        "revision": 0,
        "profiles": [{"backend": "local", "name": "Here", "cpus": 1}],
        "default": "Here",
    }
    assert client.post(_ROOT + "profiles", headers=_HEADERS, json=state).status_code == 200
    assert client.post(_ROOT + "profiles", headers=_HEADERS, json=state).status_code == 409
    restored = client.post(_ROOT + "state", headers=_HEADERS).json()
    assert restored["site"] is None
    choices = client.get(_ROOT + "choices").json()
    assert choices["profiles"] == restored["profiles"]
    assert choices["allow_local"] and not choices["allow_slurm"]
    assert restored["profiles"] == {**state, "revision": 1}
    assert (
        client.post(
            _ROOT + "packs/create", headers=_HEADERS, json={"environment_digest": "0" * 64}
        ).status_code
        == 409
    )


@pytest.mark.parametrize(
    "change",
    [
        {"account": "other"},
        {"partition": "other"},
        {"tasks": 3, "cpus": 3},
        {"memory_mb": 4097},
        {"gpus": 2},
        {"time_minutes": 121},
        {"qos": "reserved"},
        {"constraint": "other"},
        {"nodes": 2, "tasks": 1},
    ],
)
def test_resource_policy(tmp_path: Path, change: dict[str, Any]) -> None:
    settings, _ = _site(tmp_path)
    config = site_policy(settings)
    profile = SlurmProfile(
        backend="slurm",
        name="Default",
        account="lab",
        partition="short",
        pack_digest="a" * 64,
        qos="regular",
    )
    validate_target(profile, config)
    with pytest.raises(HostError):
        validate_target(profile.model_copy(update=change), config)
