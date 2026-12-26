"""Automatic adoption requires a reviewed mapping and a fresh, single-use intent."""

from __future__ import annotations

from dataclasses import asdict
from pathlib import Path

import pytest
from neistra_api import host_run_api, host_runs
from neistra_api.host_runs import Run, path_for, read
from neistra_core.artifacts import LocalArtifactStore

from tests.integration.test_host_review import _draft
from tests.integration.test_host_runs import Registry
from tests.integration.test_host_runs import registry as registry
from tests.integration.test_import_export import FIXTURES, create_project, upload
from tests.support.api_client import ApiClient


def _queue(client: ApiClient, host: Registry, patch: pytest.MonkeyPatch, case: str) -> Path:
    project = upload(client, create_project(client)["id"], 0, ["molecules.sdf"]).json()["project"]
    entries = [
        {"entry_id": e["id"], "artifact_id": e["current_artifact_id"]} for e in project["entries"]
    ]
    draft = _draft({"records": entries}, project["revision"]).model_dump()
    if case == "off":
        del draft["auto_import"]
    else:
        draft["auto_import"] = True
    columns = [
        {"name": "id", "role": "source_id"},
        {"name": "record", "role": "products:one_based_record"},
    ]
    host.tool["outputs"] = [
        {
            "name": "table",
            "result_path_key": "mapping",
            "kind": "table",
            "required": True,
            "semantics": {"format": "csv", "representation": "table", "columns": columns},
        },
        {
            "name": "products",
            "result_path_key": "models",
            "kind": "file",
            "required": True,
            "semantics": {"format": "sdf", "representation": "structure", "purpose": "primary"},
        },
    ]
    base = f"/api/v1/projects/{project['id']}"
    review = client.post(base + "/host/reviews", json=draft)
    assert review.status_code == 201, review.text
    key = review.json()["id"]
    submitted = client.post(
        base + f"/host/reviews/{key}/submit", json={"fingerprint": review.json()["fingerprint"]}
    )
    assert submitted.status_code == 202, submitted.text
    assert submitted.json()["auto_import"] is (case != "off")
    if case == "stale":
        assert (
            client.post(
                base + f"/entries/{entries[0]['entry_id']}/visibility",
                json={"expected_revision": project["revision"], "value": False},
            ).status_code
            == 200
        )
    sdf = (FIXTURES / "molecules.sdf").read_bytes()
    manifest = b"id,record\nrecords:1,2\nrecords:0,1\n"
    if case == "ambiguous":
        manifest = manifest.replace(b"records:0", b"records:1")
    if case == "unknown":
        manifest = manifest.replace(b"records:0", b"missing")
    if case == "large":
        sdf += b"x" * 1024**2
    if case == "invalid":
        sdf = b"invalid\n$$$$\ninvalid\n$$$$\n"
    store = LocalArtifactStore(host.root / "host-results")
    rows = [
        {
            "kind": "artifact",
            "available": True,
            "name": name,
            "suffix": suffix,
            "record": asdict(store.put_bytes(data)),
        }
        for name, suffix, data in [("mapping", ".csv", manifest), ("models", ".sdf", sdf)]
    ]
    if case == "multiple":
        rows.append(rows[-1])
    patch.setattr(
        host_runs,
        "poll",
        lambda *a, **kw: {
            "status": "COMPLETED",
            "logs": [],
            "rows": rows,
            "complete": True,
            "error": None,
        },
    )
    return path_for(client.app.state.settings, project["id"], key)


def _tick(client: ApiClient, path: Path) -> Run:
    state = client.app.state
    host_run_api._tick(state.settings, path, state.session_factory)
    return read(path)


@pytest.mark.parametrize(
    "case", ["off", "stale", "unknown", "ambiguous", "large", "multiple", "invalid"]
)
def test_ineligible_import_leaves_run_and_workspace_intact(
    client: ApiClient, registry: Registry, monkeypatch: pytest.MonkeyPatch, case: str
) -> None:
    path = _queue(client, registry, monkeypatch, case)
    run = _tick(client, path)
    assert run.complete and run.status == "COMPLETED" and not run.error
    assert run.import_state == ("off" if case == "off" else "review")
    assert bool(run.import_error) is (case != "off")
    base = f"/api/v1/projects/{run.project_id}"
    assert len(client.get(base).json()["entries"]) == 2
    assert client.get(base + f"/host/runs/{run.id}/files/1").status_code == 200
    assert _tick(client, path).import_state == run.import_state


@pytest.mark.parametrize("crash", ["none", "before", "after", "undone"])
def test_one_import_and_no_replay_after_crash_or_undo(
    client: ApiClient, registry: Registry, monkeypatch: pytest.MonkeyPatch, crash: str
) -> None:
    path = _queue(client, registry, monkeypatch, "ok")
    save = host_runs.save

    def interrupt(file: Path, run: Run) -> None:
        if (crash == "before" and run.import_state == "importing") or (
            crash in ("after", "undone") and run.import_state == "imported"
        ):
            raise OSError("interrupted")
        save(file, run)

    with monkeypatch.context() as patch:
        patch.setattr(host_runs, "save", interrupt)
        run = _tick(client, path)
    base = f"/api/v1/projects/{run.project_id}"
    project = client.get(base).json()
    if crash == "before":
        assert len(project["entries"]) == 2
        assert _tick(client, path).import_state == "review"
        assert len(client.get(base).json()["entries"]) == 2
        return
    assert len(project["entries"]) == 4 and len(project["groups"]) == 1, run.import_error
    assert project["revision"] == run.draft["expected_revision"] + 1
    if crash != "undone":
        assert _tick(client, path).import_state == "imported"
    assert (
        client.post(
            base + "/history/undo", json={"expected_revision": project["revision"]}
        ).status_code
        == 200
    )
    _tick(client, path)
    assert len(client.get(base).json()["entries"]) == 2
    assert registry.calls.count("submit") == 1
