"""Real project, run journal, environment registry and result store with a simulated producer."""

from __future__ import annotations

import base64
import hashlib
from pathlib import Path
from typing import Self

import pytest
from neistra_api import host_api, host_review, host_run_api, host_runs
from neistra_api.host_adapter import HostEnvironment, HostError, Payload
from neistra_api.host_catalog import _fingerprint
from neistra_api.main import create_app
from neistra_api.settings import Settings

from tests.integration.test_host_review import Producer, _draft
from tests.integration.test_import_export import create_project, upload
from tests.integration.test_job_lifecycle import _submit, _worker
from tests.integration.test_managed_environments import _manager, _release
from tests.support.api_client import ApiClient

_DATA = b"name,score\nexample,1\n"
_ASSET = {
    "handle": "1" * 32,
    "size": len(_DATA),
    "sha256": hashlib.sha256(_DATA).hexdigest(),
    "suffix": ".csv",
}


class Registry(Producer):
    """The producer retains intents and returns the original job for an identical key."""

    def __init__(self, root: Path):
        super().__init__(root)
        self.tool["outputs"][0]["result_path_key"] = "table"
        self.tool["blockers"]["results"] = []
        self.snapshot: Payload = {}
        self.calls: list[str] = []
        self.intents: dict[str, Payload] = {}
        self.capabilities: set[str] = set()
        self.observation: Payload = {"job": "registry-id", "phase": "submitted"}
        self.fail: str | None = None
        self.status = "RUNNING"
        self.root = root
        manager = _manager(root)
        self.version = manager.install(_release(root))
        prefix = manager.prefix(self.version.digest)
        (prefix / "bin").mkdir()
        (prefix / "bin/python").touch()

    def connect(self, env: HostEnvironment, timeout: float = 30) -> Self:
        assert env.digest == self.version.digest
        return self

    def request(self, method: str, params: Payload) -> Payload:
        self.calls.append(method)
        if method in {"review", "upload"}:
            reply = super().request(method, params)
            if method == "review":
                self.snapshot = reply["snapshot"]
            return reply
        if method == "lookup":
            assert params == self.intents[params["key"]]
            if self.fail:
                raise HostError(self.fail)
            return self.observation
        if method == "submit":
            assert params["fingerprint"] == _fingerprint(self.snapshot)
            assert params["review"] == "e" * 32
            assert self.intents.setdefault(params["key"], params) == params
            if self.fail == "submit":
                raise HostError("host_disconnected")
            return {"job": "registry-id", "phase": "submitted"}
        if method == "download":
            assert params["handle"] == _ASSET["handle"]
            data = _DATA if self.fail != "download" else b"x" * len(_DATA)
            return {**_ASSET, "offset": 0, "data": base64.b64encode(data).decode()}
        assert params["job"] == "registry-id"
        if method == self.fail:
            raise HostError("host_timeout")
        if method == "cancel":
            self.status = "CANCELLED"
        if method in {"status", "cancel"}:
            return {"job": params["job"], "status": self.status}
        if method == "logs":
            index = params["source"]
            return {
                "count": 2,
                "source": index,
                "text": ["started\n/private/path", "second"][index],
            }
        assert method == "results"
        if self.status != "COMPLETED":
            raise HostError("no_committed_result")
        return {
            "snapshot": self.snapshot,
            "status": self.status,
            "total": 2,
            "rows": [
                {"kind": "metric", "name": "score", "value": 1},
                {"kind": "artifact", "name": "table", "available": True, "asset": _ASSET},
            ],
        }


@pytest.fixture
def registry(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Registry:
    host = Registry(tmp_path)
    for module in (host_api, host_runs):
        monkeypatch.setattr(module, "managed", lambda _: _manager(tmp_path))
    monkeypatch.setattr(host_review, "_catalog", lambda _: host.catalog)
    for module in (host_review, host_runs):
        monkeypatch.setattr(module, "HostSession", host.connect)
    return host


class RunCase:
    def __init__(self, client: ApiClient, file: str = "ethanol.mol"):
        self.client = client
        self.settings: Settings = client.app.state.settings
        project = upload(client, create_project(client)["id"], 0, [file]).json()["project"]
        self.project = project["id"]
        self.base = f"/api/v1/projects/{self.project}"
        self.entry = project["entries"][0]
        self.row = self.base + "/entries/" + self.entry["id"]
        self.draft = _draft(
            {
                "records": [
                    {"entry_id": self.entry["id"], "artifact_id": self.entry["current_artifact_id"]}
                ]
            },
            project["revision"],
            {"toggle": True},
        ).model_dump()
        self.reviews = self.base + "/host/reviews"
        self.runs = self.base + "/host/runs"
        review = client.post(self.reviews, json=self.draft)
        assert review.status_code == 201, review.text
        self.key = review.json()["id"]
        self.confirm = {"fingerprint": review.json()["fingerprint"]}
        self.submit = self.reviews + "/" + self.key + "/submit"
        self.details = self.runs + "/" + self.key
        self.path = host_runs.path_for(self.settings, self.project, self.key)
        assert client.get(self.runs).json() == []
        assert client.get(self.details).status_code == 404

    def admit(self) -> None:
        response = self.client.post(self.submit, json=self.confirm)
        assert response.status_code == 202, response.text
        assert response.json()["status"] == "QUEUED"
        assert self.path.with_suffix(".pending").is_file()

    def tick(self) -> host_runs.Run:
        host_run_api._tick(self.settings, self.path)
        return host_runs.read(self.path)

    def visibility(self, value: bool) -> None:
        revision = self.client.get(self.base).json()["revision"]
        response = self.client.post(
            self.row + "/visibility", json={"expected_revision": revision, "value": value}
        )
        assert response.status_code == 200, response.text


def test_review_admission_guards(client: ApiClient, registry: Registry) -> None:
    case = RunCase(client)
    assert client.post(case.submit, json={"fingerprint": "0" * 64}).status_code == 409
    case.visibility(False)
    assert client.post(case.submit, json=case.confirm).status_code == 409
    stale = client.post(case.reviews, json=case.draft)
    assert stale.status_code == 409 and stale.json()["detail"]["code"] == "stale_or_invalid_input"
    assert not case.path.with_suffix(".pending").exists()
    assert _manager(registry.root).pinned(case.key) is None
    blocked = RunCase(client, "water.xyz")
    assert any(w["blocking"] for w in host_runs.read(blocked.path).warnings)
    assert client.post(blocked.submit, json=blocked.confirm).status_code == 409
    assert "submit" not in registry.calls


def test_pinned_queue_survives_activation_and_workspace_changes(
    client: ApiClient, registry: Registry
) -> None:
    case = RunCase(client)
    case.admit()
    case.admit()
    assert "submit" not in registry.calls
    manager = _manager(registry.root)
    assert manager.pinned(case.key) == registry.version
    manager.install(_release(registry.root, "2.0"))
    with pytest.raises(ValueError, match="pinned"):
        manager.remove(registry.version.digest)
    queued = host_runs.read(case.path)
    assert queued.protocol == (1, 0)
    assert queued.snapshot["settings"] == {"toggle": True}
    assert (
        queued.snapshot["descriptor"]["descriptor_fingerprint"]
        == case.draft["descriptor_fingerprint"]
    )
    case.visibility(False)
    assert case.tick().status == "RUNNING"
    case.visibility(True)
    native = _submit(client, case.project, case.entry["id"], {"step_count": 1, "delay_ms": 0})
    assert native.status_code == 201
    assert _worker(client).run_once()
    assert client.get("/api/v1/jobs/" + native.json()["id"]).json()["status"] == "completed"
    revision = client.get(case.base).json()["revision"]
    edit = client.post(
        case.row + "/ligand-edits",
        json={"expected_revision": revision, "operation": "atom.delete", "atom_ids": [2]},
    )
    assert edit.status_code == 200, edit.text
    assert (
        edit.json()["project"]["entries"][0]["current_artifact_id"]
        != queued.sources[0]["artifact_id"]
    )
    case.visibility(False)
    assert case.tick().sources == queued.sources
    assert "cancel" not in registry.calls
    registry.status = "COMPLETED"
    done = case.tick()
    assert done.complete and done.sources == queued.sources
    assert registry.calls.count("submit") == 1
    assert manager.pinned(case.key) is None
    manager.remove(registry.version.digest)
    case.tick()
    assert not case.path.with_suffix(".pending").exists()
    details = client.get(case.details).json()
    assert details["logs"] == ["started", "[private log line]", "second"]
    assert details["rows"][0]["value"] == 1
    assert "record" not in details["rows"][1] and "review" not in details
    assert details["sources"] == queued.sources
    assert client.get(case.runs).json()[0]["status"] == "COMPLETED"
    response = client.get(case.details + "/files/1")
    assert response.status_code == 200 and response.content == _DATA
    other = create_project(client)["id"]
    assert client.get(case.details.replace(case.project, other) + "/files/1").status_code == 404


@pytest.mark.parametrize("failure", ["submit", "status"])
def test_restart_reconciles_original_intent(
    client: ApiClient, registry: Registry, failure: str
) -> None:
    case = RunCase(client)
    case.admit()
    registry.fail = failure
    interrupted = case.tick()
    assert not interrupted.complete
    assert interrupted.status == ("UNCERTAIN" if failure == "submit" else "PENDING")
    assert interrupted.job == (None if failure == "submit" else "registry-id")
    assert _manager(registry.root).pinned(case.key) == registry.version
    assert registry.intents == {case.key: interrupted.request}
    registry.fail = None
    restarted = create_app(case.settings)
    try:
        restored = ApiClient(restarted)
        assert restored.get(case.runs).json()[0]["id"] == case.key
        host_run_api._tick(restarted.state.settings, case.path)
        details = restored.get(case.details).json()
        assert details["status"] == "RUNNING" and details["error"] is None
        assert restored.post(case.submit, json=case.confirm).json()["id"] == case.key
        assert registry.calls.count("submit") == (2 if failure == "submit" else 1)
        assert list(registry.intents) == [case.key]
    finally:
        restarted.state.engine.dispose()


def test_result_integrity_retry(client: ApiClient, registry: Registry) -> None:
    case = RunCase(client)
    case.admit()
    registry.status = "COMPLETED"
    registry.fail = "download"
    failed = case.tick()
    assert failed.status == "COMPLETED" and not failed.complete
    assert failed.error == "checksum_mismatch"
    assert _manager(registry.root).pinned(case.key) == registry.version
    assert client.get(case.details + "/files/1").status_code != 200
    calls = list(registry.calls)
    assert case.tick().retention_paused
    assert registry.calls == calls and not case.path.with_suffix(".pending").exists()
    registry.fail = None
    assert (
        client.post(
            case.details + "/retention", json={"action": "retry", "updated": failed.updated}
        ).status_code
        == 200
    )
    assert case.path.with_suffix(".pending").is_file()
    assert case.tick().complete
    assert registry.calls.count("submit") == 1
    assert client.get(case.details + "/files/1").content == _DATA


@pytest.mark.parametrize("queued", [True, False])
def test_explicit_cancellation(client: ApiClient, registry: Registry, queued: bool) -> None:
    case = RunCase(client)
    case.admit()
    if not queued:
        assert case.tick().status == "RUNNING"
    assert client.post(case.details + "/cancel").json()["cancel"]
    if not queued:
        registry.fail = "cancel"
        failed = case.tick()
        assert not failed.complete and failed.error == "host_timeout"
        registry.fail = None
    terminal = case.tick()
    assert terminal.complete and terminal.status == "CANCELLED"
    assert _manager(registry.root).pinned(case.key) is None
    assert registry.calls.count("submit") == (0 if queued else 1)
    assert registry.calls.count("cancel") == (0 if queued else 2)


def test_admission_write_failure_releases_pin_without_dispatch(
    client: ApiClient, registry: Registry, monkeypatch: pytest.MonkeyPatch
) -> None:
    case = RunCase(client)
    manager = _manager(registry.root)

    def interrupted(path: Path, run: host_runs.Run) -> None:
        assert path == case.path and run.status == "QUEUED"
        assert manager.pinned(case.key) == registry.version
        raise OSError("Journal write interrupted")

    with monkeypatch.context() as faults:
        faults.setattr(host_runs, "save", interrupted)
        assert client.post(case.submit, json=case.confirm).status_code == 409
    assert case.tick().status == "REVIEWED"
    assert manager.pinned(case.key) is None
    assert not case.path.with_suffix(".pending").exists()
    assert client.get(case.runs).json() == []
    case.admit()
    assert case.tick().status == "RUNNING"
    assert registry.calls.count("submit") == 1


@pytest.mark.parametrize("stage", ["DISPATCHING", "PENDING", "RUNNING"])
def test_crash_at_journal_boundary(
    client: ApiClient, registry: Registry, monkeypatch: pytest.MonkeyPatch, stage: str
) -> None:
    case = RunCase(client)
    case.admit()
    save = host_runs.save

    def interrupted(path: Path, run: host_runs.Run) -> None:
        if run.status == stage:
            raise OSError("Journal write interrupted")
        save(path, run)

    with monkeypatch.context() as faults:
        faults.setattr(host_runs, "save", interrupted)
        old = case.tick()
    assert (
        old.status
        == {"DISPATCHING": "QUEUED", "PENDING": "DISPATCHING", "RUNNING": "PENDING"}[stage]
    )
    assert case.path.with_suffix(".pending").exists()
    assert _manager(registry.root).pinned(case.key) == registry.version
    assert registry.calls.count("submit") == int(stage != "DISPATCHING")
    assert case.tick().status == "RUNNING"
    assert registry.intents == {case.key: old.request}
    assert registry.calls.count("submit") == (2 if stage == "PENDING" else 1)


def test_monitor_lock_does_not_lose_cancellation(client: ApiClient, registry: Registry) -> None:
    case = RunCase(client)
    case.admit()
    with host_runs.locked(case.path):
        response = client.post(case.details + "/cancel")
        assert response.status_code == 409
        assert response.json()["detail"]["code"] == "monitor_busy_retry_cancellation"
        assert case.tick().status == "QUEUED"
    assert client.post(case.details + "/cancel").json()["cancel"]
    assert case.tick().status == "CANCELLED"
    assert not registry.intents


@pytest.mark.parametrize("phase", ["prepared", "preparation_failed", "submitted"])
def test_cancellation_after_lost_acknowledgement(
    client: ApiClient, registry: Registry, phase: str
) -> None:
    case = RunCase(client)
    case.admit()
    registry.fail = "submit"
    uncertain = case.tick()
    assert uncertain.status == "UNCERTAIN" and not uncertain.job
    registry.fail = None
    assert client.post(case.details + "/cancel").json()["cancel"]
    unavailable = case.tick()
    assert unavailable.error == "cancellation_lookup_unavailable"
    assert unavailable.status == "UNCERTAIN" and not unavailable.complete
    assert registry.calls.count("lookup") == 0
    assert _manager(registry.root).pinned(case.key) == registry.version

    registry.capabilities.add("lookup")
    registry.observation = {"phase": "unobserved"}
    pending = case.tick()
    assert pending.status == "UNCERTAIN" and pending.error == "submission_unobserved"
    assert not pending.job and pending.cancel and not pending.complete
    assert case.path.with_suffix(".pending").is_file()
    assert _manager(registry.root).pinned(case.key) == registry.version

    registry.observation = {"phase": phase, "job": "registry-id"}
    registry.fail = "key_conflict"
    conflict = case.tick()
    assert conflict.error == "key_conflict" and not conflict.complete
    registry.fail = None
    terminal = case.tick()
    assert terminal.status == "CANCELLED" and terminal.complete
    assert terminal.job == "registry-id"
    assert registry.calls.count("submit") == 1
    assert registry.calls.count("lookup") == 3
    assert registry.calls.count("cancel") == 1
    assert _manager(registry.root).pinned(case.key) is None


def test_cancel_after_dispatch_journal_before_first_send(
    client: ApiClient, registry: Registry
) -> None:
    case = RunCase(client)
    case.admit()
    with host_runs.locked(case.path) as run:
        run.status = "DISPATCHING"
        host_runs.save(case.path, run)
    assert client.post(case.details + "/cancel").json()["cancel"]
    for _ in range(2):
        unresolved = case.tick()
        assert unresolved.status == "UNCERTAIN" and unresolved.cancel and not unresolved.complete
        assert unresolved.error == "cancellation_lookup_unavailable"
    assert not registry.intents and "submit" not in registry.calls
    assert _manager(registry.root).pinned(case.key) == registry.version


def test_keep_partial_results_only_after_verified_terminal_failure(
    client: ApiClient, registry: Registry
) -> None:
    case = RunCase(client)
    case.admit()
    url = case.details + "/retention"
    active = case.tick()
    assert client.post(url, json={"action": "stop", "updated": active.updated}).status_code == 409
    registry.status = "COMPLETED"
    registry.fail = "download"
    failed = case.tick()
    assert failed.retention_paused and failed.rows[0]["value"] == 1
    assert client.post(url, json={"action": "stop", "updated": active.updated}).status_code == 409
    stopped = client.post(url, json={"action": "stop", "updated": failed.updated})
    assert stopped.status_code == 200 and stopped.json()["complete"]
    assert stopped.json()["error"] == "retention_stopped"
    assert case.tick().rows == failed.rows
    assert _manager(registry.root).pinned(case.key) is None
    assert not case.path.with_suffix(".pending").exists()
    assert registry.calls.count("submit") == 1
    assert client.post(url, json={"action": "retry", "updated": failed.updated}).status_code == 409


def test_installation_capacity_counts_uncertain_jobs_after_restart(
    client: ApiClient, registry: Registry
) -> None:
    a = RunCase(client)
    a.admit()
    registry.fail = "submit"
    assert a.tick().status == "UNCERTAIN"
    registry.fail = None
    b = RunCase(client)
    b.admit()
    assert b.tick().status == "RUNNING"
    c = RunCase(client)
    blocked = client.post(c.submit, json=c.confirm)
    assert (
        blocked.status_code == 409
        and blocked.json()["detail"]["code"] == "installed_job_capacity_reached"
    )
    assert not c.path.with_suffix(".pending").exists()
    assert _manager(registry.root).pinned(c.key) is None
    assert client.post(b.details + "/cancel").status_code == 200
    assert b.tick().complete
    b.tick()
    c.admit()
    assert registry.calls.count("submit") == 2
