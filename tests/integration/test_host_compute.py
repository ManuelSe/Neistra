"""Bind installed runs to the reviewed resource request, even through uncertain dispatch."""

import json
import os
import sys
from pathlib import Path

import pytest
from neistra_api import host_review, host_runs
from neistra_api.compute_profiles import LocalProfile, ProfileRegistry, ProfileState
from neistra_api.host_adapter import HostEnvironment, _launch
from neistra_api.host_runs import path_for, read

from tests.integration.test_host_runs import Registry, RunCase
from tests.integration.test_host_runs import registry as registry
from tests.integration.test_managed_environments import _manager
from tests.support.api_client import ApiClient


def test_slurm_never_runs_locally(client: ApiClient, registry: Registry) -> None:
    case = RunCase(client)
    registry.calls.clear()
    resource = {
        "backend": "slurm",
        "name": "Cluster",
        "account": "group",
        "partition": "gpu",
        "pack_digest": "b" * 64,
    }
    response = client.post(case.reviews, json={**case.draft, "compute": resource})
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "slurm_dispatch_unavailable"
    resource["backend"] = "local"
    assert client.post(case.reviews, json={**case.draft, "compute": resource}).status_code == 422
    assert registry.calls == []


def test_compute_binding_policy_and_retry(
    client: ApiClient, registry: Registry, monkeypatch: pytest.MonkeyPatch
) -> None:
    case = RunCase(client)
    connections: list[HostEnvironment] = []

    def connect(env: HostEnvironment, timeout: float = 30) -> Registry:
        connections.append(env)
        return registry.connect(env, timeout)

    monkeypatch.setattr(host_runs, "HostSession", connect)
    monkeypatch.setattr(host_review, "HostSession", connect)
    preset = LocalProfile(name="Desktop", backend="local", cpus=1)
    profiles = ProfileRegistry(case.settings.data_dir)
    profiles.replace(ProfileState(revision=0, default=preset.name, profiles=(preset,)))
    compute = {**preset.model_dump(), "cpus": 2}
    draft = {**case.draft, "compute": compute}
    monkeypatch.setattr(os, "cpu_count", lambda: 1)
    blocked = client.post(case.reviews, json=draft)
    assert blocked.status_code == 409 and blocked.json()["detail"]["code"] == "local_cpu_limit"
    assert not connections

    monkeypatch.setattr(os, "cpu_count", lambda: 4)
    review = client.post(case.reviews, json=draft)
    assert review.status_code == 201 and review.json()["compute"] == compute
    assert connections[0].threads == 2
    key = review.json()["id"]
    submit = f"{case.reviews}/{key}/submit"
    path = path_for(case.settings, case.project, key)
    confirmation = {"fingerprint": review.json()["fingerprint"]}
    raw = read(path).fingerprint
    assert client.post(submit, json={"fingerprint": raw}).status_code == 409
    monkeypatch.setattr(os, "cpu_count", lambda: 1)
    assert client.post(submit, json=confirmation).status_code == 409
    assert _manager(registry.root).pinned(key) is None
    monkeypatch.setattr(os, "cpu_count", lambda: 4)
    admission = client.post(submit, json=confirmation)
    assert admission.status_code == 202 and admission.json()["compute"] == compute
    assert profiles.read().resolve() == preset
    profiles.replace(ProfileState(revision=1, default=None, profiles=()))

    monkeypatch.setattr(os, "cpu_count", lambda: 1)
    host_runs.advance(case.settings, path)
    assert read(path).error == "local_cpu_limit" and read(path).status == "QUEUED"
    assert len(connections) == 1 and "submit" not in registry.calls
    assert _manager(registry.root).pinned(key) == registry.version

    monkeypatch.setattr(os, "cpu_count", lambda: 4)
    registry.fail = "submit"
    host_runs.advance(case.settings, path)
    assert read(path).status == "UNCERTAIN"
    registry.fail = None
    host_runs.advance(case.settings, path)
    assert read(path).status == "RUNNING"
    assert len(connections) == 3 and all(env == connections[0] for env in connections)
    assert read(path).draft["compute"] == compute
    assert registry.intents[key]["fingerprint"] == raw
    assert registry.calls.count("submit") == 2


@pytest.mark.parametrize("threads", [None, 2])
def test_thread_hints_only_in_selected_child(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, threads: int | None
) -> None:
    keys = ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS")
    for key in keys:
        monkeypatch.setenv(key, "8")
    python = tmp_path / "python"
    python.write_text(
        f"#!{sys.executable} -I\nimport json, os\n"
        f"print(json.dumps([os.environ.get(k) for k in {keys!r}]))\n"
    )
    python.chmod(0o700)
    env = HostEnvironment(python, tmp_path / "workspace", "a" * 64, threads)
    with _launch(env) as process:
        data, _ = process.communicate(timeout=5)
    assert process.returncode == 0
    assert json.loads(data) == [None if threads is None else str(threads)] * len(keys)
    assert all(os.environ[key] == "8" for key in keys)
