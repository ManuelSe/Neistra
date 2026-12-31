"""Pipeline drafts use the project revision, current tools, and typed ordered links."""

from pathlib import Path

import pytest
from neistra_api import host_pipelines
from neistra_api.host_adapter import Payload
from neistra_api.host_catalog import HostCatalogCache

from tests.integration.test_host_review import Producer
from tests.integration.test_import_export import create_project, upload
from tests.support.api_client import ApiClient


@pytest.fixture
def pipeline(
    client: ApiClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> tuple[str, Payload, Payload]:
    producer = Producer(tmp_path)
    monkeypatch.setattr(host_pipelines, "_active", lambda _: producer.env)
    monkeypatch.setattr(HostCatalogCache, "discover", lambda *_: producer.catalog)
    tool = producer.tool
    one = {"minimum": 1, "maximum": 1}
    tool["inputs"] = tool["inputs"][:1]
    port = tool["inputs"][0]
    port["required"] = True
    port["semantics"].update(
        items=one,
        records_per_item=one,
        alternative_group=None,
        paired_group=None,
        preparation="optional",
        group_rule="exactly_one",
        constraints=[],
        ordered=True,
    )
    tool["outputs"] = [
        {
            "name": "models",
            "kind": "file",
            "required": True,
            "semantics": {
                "format": "sdf",
                "role": "product",
                "representation": "structure",
                "purpose": "primary",
                "items": one,
                "records_per_item": one,
                "reusable": True,
            },
        }
    ]
    project = upload(client, create_project(client)["id"], 0, ["ethanol.mol"]).json()["project"]
    entry = project["entries"][0]
    source = {"entry_id": entry["id"], "artifact_id": entry["current_artifact_id"]}
    stage = {
        "tool_id": tool["id"],
        "descriptor_fingerprint": tool["descriptor_fingerprint"],
        "settings": {},
        "compute": None,
        "inputs": {},
        "auto_import": False,
    }
    children = [
        {
            **stage,
            "id": key,
            "links": {"records": {"stage": "first", "output": "models"}},
            "auto_import": True,
        }
        for key in ("left", "right")
    ]
    first = {
        **stage,
        "id": "first",
        "inputs": {"records": [source]},
        "links": {},
        "settings": {"toggle": True, "threshold": 0.4, "options": {"choice": "private-value"}},
    }
    graph = {
        "name": "Demo",
        "compute": {"backend": "local", "name": "Personal", "cpus": 1},
        "stages": [first, *children],
    }
    url = f"/api/v1/projects/{project['id']}/host/pipeline"
    return url, {"graph": graph, "expected_revision": project["revision"], "revision": 0}, tool


def test_pipeline_private_draft_and_portable_template(
    client: ApiClient, pipeline: tuple[str, Payload, Payload]
) -> None:
    url, body, _ = pipeline
    assert client.get(url).json() == {**body, "graph": None}
    saved = client.request("PUT", url, json=body)
    assert saved.status_code == 200, saved.text
    assert client.get(url).json() == {**body, "revision": 1}
    assert client.request("PUT", url, json=body).status_code == 409
    exported = client.post(url + "/export", json=saved.json())
    assert exported.status_code == 200, exported.text
    for marker in ["Personal", "artifact_id", "entry_id", "private-value"]:
        assert marker not in exported.text
    template = exported.json()
    assert template["compute_placeholder"]
    first = template["stages"][0]
    assert first["placeholders"] == ["records"] and first["setting_placeholders"] == ["options"]
    assert first["settings"] == {"toggle": True, "threshold": 0.4}
    restored = client.post(url + "/import", json=template)
    assert restored.status_code == 200, restored.text
    assert restored.json()["compute"] is None
    assert restored.json()["stages"][0]["inputs"] == {}
    assert restored.json()["stages"][1:] == body["graph"]["stages"][1:]
    assert client.get(url).json() == saved.json()
    assert client.post(url + "/submit", json={}).status_code == 404
    patches: list[Payload] = [{"schema_version": 2}, {"command": "sh"}, {"compute": "host"}]
    for patch in patches:
        assert client.post(url + "/import", json={**template, **patch}).status_code == 422
    template["stages"][0]["settings"]["toggle"] = 1
    assert client.post(url + "/import", json=template).status_code == 409
    template["stages"][0]["settings"]["options"] = "/etc/passwd"
    assert client.post(url + "/import", json=template).status_code == 422


def test_pipeline_rejects_invalid_graph(
    client: ApiClient, pipeline: tuple[str, Payload, Payload]
) -> None:
    url, body, tool = pipeline
    first, left, right = body["graph"]["stages"]

    def rejected(*stages: Payload) -> None:
        response = client.request(
            "PUT", url, json={**body, "graph": {**body["graph"], "stages": stages}}
        )
        assert response.status_code in (409, 422), response.text

    rejected(first, left, left)
    rejected(left, first, right)
    rejected(
        {**first, "inputs": {}, "links": {"records": {"stage": "left", "output": "models"}}}, left
    )
    rejected(first, {**left, "inputs": first["inputs"]})
    rejected(first, {**left, "descriptor_fingerprint": "0" * 64})
    rejected(first, {**left, "tool_id": "unknown/tool"})
    rejected(first, {**left, "settings": {"options": {"command": "echo"}}})
    rejected(first, {**left, "settings": {"options": {"data": "/tmp/file"}}})
    rejected(first, {**left, "compute": {"backend": "slurm"}})
    rejected(*[first] * 33)
    output = tool["outputs"][0]
    original = output["semantics"]
    patches: list[Payload] = [
        {"format": "csv"},
        {"purpose": "intermediate"},
        {"role": ""},
        {"records_per_item": {"minimum": 1, "maximum": None}},
        {"items": {"minimum": 0, "maximum": 1}},
        {"reusable": False},
    ]
    for patch in patches:
        output["semantics"] = {**original, **patch}
        rejected(first, left)
    assert client.get(url).json()["revision"] == 0


def test_pipeline_stale_project_and_missing_roles(
    client: ApiClient, pipeline: tuple[str, Payload, Payload]
) -> None:
    url, body, _ = pipeline
    assert client.request("PUT", url, json={**body, "expected_revision": 0}).status_code == 409
    first = body["graph"]["stages"][0]
    first["inputs"]["records"][0]["artifact_id"] = "changed"
    assert client.request("PUT", url, json=body).status_code == 409
    first["inputs"] = {}
    assert client.post(url + "/export", json=body).status_code == 409
    assert client.request("PUT", url, json=body).status_code == 200
    other = f"/api/v1/projects/{create_project(client)['id']}/host/pipeline"
    assert client.get(other).json()["graph"] is None


def test_pipeline_template_review_survives_draft_save(
    client: ApiClient, pipeline: tuple[str, Payload, Payload]
) -> None:
    url, body, tool = pipeline
    tool["inputs"][0]["required"] = False
    source = body["graph"]["stages"][0]
    source["compute"] = body["graph"]["compute"]
    template = client.post(url + "/export", json=body).json()
    graph = client.post(url + "/import", json=template).json()
    draft = {**body, "graph": graph}
    response = client.request("PUT", url, json=draft)
    assert response.status_code == 200, response.text
    saved = client.get(url).json()
    assert saved["graph"] == graph
    first = saved["graph"]["stages"][0]
    assert first["placeholders"] == ["records"]
    assert first["setting_placeholders"] == ["options"]
    assert first["compute_placeholder"] and saved["graph"]["compute_placeholder"]

    def blocked() -> None:
        response = client.post(url + "/export", json=saved)
        assert response.status_code == 409
        assert response.json()["detail"]["code"] == "unresolved_template_choices"

    blocked()
    saved["graph"]["compute_placeholder"] = False
    blocked()
    first["compute"] = source["compute"]
    blocked()
    first["inputs"] = source["inputs"]
    blocked()
    first["setting_placeholders"] = []
    exported = client.post(url + "/export", json=saved)
    assert exported.status_code == 200, exported.text
    stage = exported.json()["stages"][0]
    assert stage["setting_placeholders"] == []
    assert stage["placeholders"] == ["records"] and stage["compute_placeholder"]
    first["inputs"] = {}
    blocked()
    first["placeholders"] = []
    assert client.post(url + "/export", json=saved).status_code == 200


def test_pipeline_binding_requires_declared_scalar_selector(
    client: ApiClient, pipeline: tuple[str, Payload, Payload]
) -> None:
    url, body, tool = pipeline
    port = tool["inputs"][0]
    port["semantics"]["binding"] = "selector"
    port["runtime_selector"] = "records.path"
    tool["ownership"]["records"] = "input"
    assert client.post(url + "/export", json=body).status_code == 200
    port["runtime_selector"] = "records[].path"
    assert client.post(url + "/export", json=body).status_code == 409


def test_pipeline_regenerated_coordinates_require_manual_review(
    client: ApiClient, pipeline: tuple[str, Payload, Payload]
) -> None:
    url, body, tool = pipeline
    sem = tool["outputs"][0]["semantics"]
    sem.update(coordinate_frame="regenerated", unit="Å")
    assert client.post(url + "/export", json=body).status_code == 409
    for stage in body["graph"]["stages"]:
        stage["auto_import"] = False
    assert client.post(url + "/export", json=body).status_code == 200
    sem.update(coordinate_frame="original", unit="nm")
    assert client.post(url + "/export", json=body).status_code == 409
    body["graph"]["stages"] = body["graph"]["stages"][:1]
    body["graph"]["stages"][0]["auto_import"] = True
    assert client.post(url + "/export", json=body).status_code == 409
    for unit in ("angstrom", "Angstrom", "Å", None):
        sem["unit"] = unit
        assert client.post(url + "/export", json=body).status_code == 200


def test_pipeline_execution_requires_the_exact_saved_graph(
    client: ApiClient, pipeline: tuple[str, Payload, Payload], monkeypatch: pytest.MonkeyPatch
) -> None:
    from neistra_api import host_pipeline_execution

    url, body, _ = pipeline
    saved = client.request("PUT", url, json=body).json()
    changed = {**saved, "graph": {**saved["graph"], "name": "Other"}}
    result = client.post(url + "/review", json=changed)
    assert (
        result.status_code == 409
        and result.json()["detail"]["code"] == "save_pipeline_before_review"
    )
    monkeypatch.setattr(host_pipeline_execution, "review_graph", lambda *args: {"reviewed": True})
    assert client.post(url + "/review", json=saved).json() == {"reviewed": True}


def test_pipeline_retention_rechecks_completed_stage_identity(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from typing import cast

    from neistra_api.host_adapter import HostSession
    from neistra_api.host_catalog import _fingerprint
    from neistra_api.host_pipeline_execution import retain
    from neistra_api.host_runs import Run
    from neistra_core.artifacts import LocalArtifactStore

    from tests.integration.test_host_runs import _ASSET, Registry

    registry = Registry(tmp_path)
    snapshot = {
        "pipeline": {
            "graph": {
                "stages": [
                    dict(id="a", links={}, outputs=["out"]),
                    dict(id="b", links={"doc": "a.out"}, outputs=["result"]),
                ]
            }
        }
    }
    run = Run(
        project_id="example",
        environment=registry.version.digest,
        draft={},
        snapshot=snapshot,
        fingerprint=_fingerprint(snapshot),
        review="r",
        job="parent",
        sources=[],
        warnings=[],
    )
    rows = [
        dict(stage="a", links={}, job="child", phase="completed", outputs={"out": dict(_ASSET)}),
        dict(stage="b", links={"doc": "a.out"}, phase="preparing", outputs={}),
    ]
    request = registry.request

    def reply(method: str, params: Payload) -> Payload:
        if method == "pipeline.results":
            assert params["job"] == "parent"
            return dict(job="parent", total=2, rows=rows)
        return request(method, params)

    monkeypatch.setattr(registry, "request", reply)
    host = cast(HostSession, registry)
    store = LocalArtifactStore(tmp_path / "outputs")
    report: Payload = dict(
        status="RUNNING",
        complete=False,
        monitor=dict(
            children=[dict(job=_fingerprint("child")[:16], status="COMPLETED", pipeline_stage="a")]
        ),
    )
    retain(host, run, store, 10000, report)
    run.rows = report["rows"]
    assert run.rows[0]["name"] == "a.out"
    assert "error" not in report
    assert run.stages[1] == dict(stage="b", phase="preparing", child=None)
    rows[1]["phase"] = "failed"
    report.update(status="FAILED", complete=True)
    retain(host, run, store, 10000, report)
    assert report["complete"] and run.stages[1]["phase"] == "failed"
    rows[1]["phase"] = "completed"
    retain(host, run, store, 10000, report)
    assert not report["complete"] and report.pop("error") == "unconfirmed_stage_owner"
    rows[1]["phase"] = "preparing"
    report.update(status="RUNNING", complete=False)
    retain(host, run, store, 10000, report)
    assert registry.calls.count("download") == 1
    report["monitor"]["children"][0]["pipeline_stage"] = "b"
    retain(host, run, store, 10000, report)
    assert report["error"] == "unconfirmed_stage_owner"
    report["monitor"]["children"][0]["pipeline_stage"] = "a"
    rows[0]["outputs"] = {"out": {**_ASSET, "sha256": "a" * 64}}
    retain(host, run, store, 10000, report)
    assert report["error"] == "changed_stage_output" and report["rows"] == run.rows


@pytest.mark.parametrize(("sent", "rejected"), [(False, False), (True, False), (True, True)])
def test_pipeline_cancel_pending_recovery(
    client: ApiClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, sent: bool, rejected: bool
) -> None:
    from neistra_api import host_runs
    from neistra_api.host_runtime import runtime_environment

    from tests.integration.test_host_runs import Registry
    from tests.integration.test_managed_environments import _manager

    registry = Registry(tmp_path)
    settings = client.app.state.settings
    store = _manager(tmp_path)
    digest = registry.version.digest
    runtime_environment(settings.data_dir, store.prefix(digest), digest, create=True)
    monkeypatch.setattr(host_runs, "managed", lambda _: store)
    monkeypatch.setattr(host_runs, "HostSession", registry.connect)
    registry.status = "CANCELLED"
    if rejected:

        def stale(method: str, params: Payload) -> Payload:
            registry.calls.append(method)
            if method == "status":
                return dict(job="registry-id", attempt="first", uncertain=False, status="CANCELLED")
            assert method == "pipeline.plan_resume"
            return dict(job="registry-id", fingerprint="a" * 64)

        monkeypatch.setattr(registry, "request", stale)
    run = host_runs.Run(
        project_id="example",
        environment=digest,
        draft={},
        snapshot={"pipeline": {}},
        fingerprint="a" * 64,
        review="r",
        job="registry-id",
        sources=[],
        warnings=[],
        status="RESUMING",
        cancel=True,
        resume={
            "previous": "CANCELLED",
            "sent": sent,
            "rejected": rejected,
            "fingerprint": "b" * 64,
            "job": "registry-id",
            "attempt": "first",
        },
    )
    path = host_runs.path_for(settings, "example", run.id)
    host_runs.save(path, run)
    store.pin(run.id, digest)
    host_runs.advance(settings, path)
    current = host_runs.read(path)
    assert "pipeline.resume" not in registry.calls
    if rejected:
        assert registry.calls == ["status", "pipeline.plan_resume"]
        assert (
            current.complete and current.resume is None and current.error == "review_recovery_again"
        )
        assert not store.pinned(run.id)
    elif sent:
        assert registry.calls == ["status", "cancel"]
        assert not current.complete and current.error == "recovery_unconfirmed"
        assert store.pinned(run.id)
    else:
        assert current.complete and current.status == "CANCELLED" and not registry.calls
        assert not store.pinned(run.id)
