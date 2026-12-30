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
    assert response.status_code == 403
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


@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="Linux login node")
def test_slurm_lookup_after_restart_and_operator_cancellation(
    tmp_path: Path, registry: Registry, monkeypatch: pytest.MonkeyPatch
) -> None:
    from dataclasses import replace

    from neistra_api.compute_packs import Pack, PackRegistry, _stamp, _Stored
    from neistra_api.database import Base
    from neistra_api.host_adapter import Payload
    from neistra_api.main import create_app

    from tests.integration.test_compute_api import _site
    from tests.integration.test_environment_api import _HEADERS
    from tests.unit.test_host_scheduler import _PACK, _PROFILE

    site, _ = _site(tmp_path)
    settings = replace(site, database_url=f"sqlite:///{tmp_path}/jobs.db")
    policy = tmp_path / "policy/compute.json"
    policy.write_text(json.dumps({**json.loads(policy.read_text()), "allow_local": True}))
    settings.data_dir.mkdir()
    app = create_app(settings)
    Base.metadata.create_all(app.state.engine)
    client = ApiClient(app)
    case = RunCase(client)
    monkeypatch.setattr(host_review, "managed", lambda _: _manager(tmp_path))
    packs = PackRegistry(tmp_path / "shared/packs")
    archive = packs.root / _PACK / "environment.tar.gz"
    archive.parent.mkdir(mode=0o700)
    archive.write_bytes(b"fixture")
    checksum = Path(f"{archive}.sha256")
    checksum.write_text(_PACK)
    archive.chmod(0o600)
    checksum.chmod(0o600)
    pack = Pack(
        digest=_PACK,
        environment_digest=registry.version.digest,
        source="administrator",
        size_bytes=7,
    )
    record = archive.parent / "pack.json"
    record.write_text(_Stored(pack=pack, stamp=_stamp(archive)).model_dump_json())
    record.chmod(0o600)
    draft = {**case.draft, "compute": _PROFILE.model_dump()}
    assert client.post(case.reviews, json=draft).status_code == 403
    unsupported = client.post(case.reviews, json=draft, headers=_HEADERS)
    assert unsupported.json()["detail"]["code"] == "slurm_dispatch_unavailable"
    assert packs.list(registry.version)[0].pins == 0

    registry.capabilities.update(
        {"slurm.v1", "monitor.v1", "packs.v1", "readiness", "submit", "lookup", "status", "cancel"}
    )
    request = registry.request
    target: Payload = {}

    def simulate(method: str, params: Payload) -> Payload:
        if method == "readiness":
            assert params == {"target": "login"}
            profiles = json.loads(
                next(packs.root.parent.glob("host-*/*/profiles.json")).read_text()
            )
            return {"status": "ready", "profiles": list(profiles)}
        if method == "review":
            assert packs.list(registry.version)[0].pins == 0
            target.update(params["compute"])
            assert target["backend"] == "slurm"
        reply = request(method, params)
        if method == "status":
            reply.update(
                uncertain=False,
                scheduler_id="700",
                child_count=0,
                children=[],
                telemetry="unavailable",
                pin="retirable" if registry.status == "CANCELLED" else "held",
            )
        return reply

    def snapshot(value: Payload) -> None:
        value["compute"] = {
            **target,
            "resources": dict(
                account="lab",
                partition="short",
                cpus=1,
                gpus=0,
                minutes=60,
                memory_mb=1024,
                cache=True,
                sha256=_PACK,
            ),
            "pack": {"sha256": _PACK, "sidecar_verified": True},
        }

    registry.hook = snapshot
    monkeypatch.setattr(registry, "request", simulate)
    review = client.post(case.reviews, json=draft, headers=_HEADERS)
    assert review.status_code == 201, review.text
    key = review.json()["id"]
    path = path_for(settings, case.project, key)
    url = f"{case.reviews}/{key}/submit"
    body = {"fingerprint": review.json()["fingerprint"]}
    assert client.post(url, json=body).status_code == 403
    assert client.post(url, json=body, headers=_HEADERS).status_code == 202
    registry.fail = "submit"
    host_runs.advance(settings, path)
    assert read(path).status == "UNCERTAIN"
    with pytest.raises(ValueError, match="pinned"):
        packs.retire(_PACK)
    app.state.engine.dispose()
    restarted = ApiClient(create_app(settings))
    registry.fail = None
    host_runs.advance(settings, path)
    detail = f"{case.runs}/{key}"
    assert restarted.get(detail).json()["monitor"]["scheduler_id"] == "700"
    assert restarted.post(detail + "/cancel").status_code == 403
    assert restarted.post(detail + "/cancel", headers=_HEADERS).status_code == 200
    host_runs.advance(settings, path)
    assert read(path).complete and read(path).status == "CANCELLED"
    assert registry.calls.count("submit") == registry.calls.count("lookup") == 1
    # Cancel before dispatch while the login configuration points elsewhere.
    second = restarted.post(case.reviews, json=draft, headers=_HEADERS).json()
    key = second["id"]
    second_path = path_for(settings, case.project, key)
    submit = restarted.post(
        f"{case.reviews}/{key}/submit",
        json={"fingerprint": second["fingerprint"]},
        headers=_HEADERS,
    )
    assert submit.status_code == 202
    assert restarted.post(f"{case.runs}/{key}/cancel", headers=_HEADERS).status_code == 200
    original = policy.read_text()
    alternate = tmp_path / "alternate"
    alternate.mkdir(mode=0o700)
    policy.write_text(json.dumps({**json.loads(original), "shared_root": str(alternate)}))
    host_runs.advance(settings, second_path)
    host_runs.advance(settings, second_path)
    assert second_path.with_suffix(".pending").exists()
    assert packs.list(registry.version)[0].pins == 1
    policy.write_text(original)
    host_runs.advance(settings, second_path)
    assert not second_path.with_suffix(".pending").exists()
    assert read(second_path).status == "CANCELLED"
    stale = [restarted.post(case.reviews, json=draft, headers=_HEADERS).json() for _ in range(2)]
    policy.write_text(json.dumps({**json.loads(original), "shared_root": str(alternate)}))
    for previous in stale:
        response = restarted.post(
            f"{case.reviews}/{previous['id']}/submit",
            json={"fingerprint": previous["fingerprint"]},
            headers=_HEADERS,
        )
        assert response.status_code == 409
        marker = path_for(settings, case.project, previous["id"]).with_suffix(".pending")
        assert not marker.exists()
        # Even interrupted pre-admission cleanup cannot reserve a dispatch slot.
        marker.touch(mode=0o600)
    assert restarted.post(case.submit, json=case.confirm).status_code == 202
    packs.retire(_PACK)
    restarted.app.state.engine.dispose()
