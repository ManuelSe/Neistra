"""An issued result is never transferable by upload, digest alone or across projects."""

from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from neistra_api.host_adapter import HostError, Payload
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_reuse import resolve_retained, result_bytes, reusable
from neistra_api.host_runs import path_for, save

from tests.integration.test_host_incorporation import _run
from tests.integration.test_import_export import create_project
from tests.support.api_client import ApiClient


@pytest.mark.parametrize(
    "change",
    [
        "none",
        "archived",
        "job",
        "tool",
        "attempt",
        "output",
        "digest",
        "handle",
        "environment",
        "project",
        "snapshot",
        "size",
        "rule",
        "unissued",
    ],
)
def test_restricted_result_needs_same_issuance(client: ApiClient, change: str) -> None:
    settings = client.app.state.settings
    run = _run(client, b"opaque")
    descriptor = run.snapshot["descriptor"]
    descriptor["id"] = run.draft["tool_id"]
    descriptor["outputs"][0]["semantics"].update(
        format="opaque", representation="artifact", reusable=True
    )
    run.fingerprint = _fingerprint(run.snapshot)
    run.job = "recorded"
    row = run.rows[0]
    row["suffix"] = ".opaque"
    rules = [{"tool": descriptor["id"], "result_path_key": row["name"]}]
    producer = {**rules[0], "attempt": None, "job": run.job, "sha256": row["record"]["sha256"]}
    asset: Payload = {
        "producer": producer,
        "sha256": producer["sha256"],
        "suffix": row["suffix"],
        "handle": "f" * 32,
        "size": 6,
    }
    row["issuance"] = _fingerprint(asset)
    item = reusable(run, 0)
    assert item
    host = Mock()
    host.environment = SimpleNamespace(digest=run.environment)
    project = run.project_id
    if change == "project":
        project = create_project(client)["id"]
    elif change == "rule":
        rules[0]["tool"] = "another/tool"
    elif change == "archived":
        run.archived = True
    elif change == "snapshot":
        run.snapshot["settings"] = {"changed": True}
    elif change == "environment":
        host.environment.digest = "b" * 64
    elif change in {"job", "tool", "attempt", "output"}:
        producer["result_path_key" if change == "output" else change] = "replaced"
    elif change == "digest":
        producer["sha256"] = asset["sha256"] = "c" * 64
    elif change == "handle":
        asset["handle"] = "d" * 32
    elif change == "size":
        asset["size"] = 5
    elif change == "unissued":
        del asset["producer"]
    save(path_for(settings, run.project_id, run.id), run)
    host.request.return_value = {
        "rows": [{"kind": "artifact", "available": True, "asset": asset, "name": "models"}],
        "total": 1,
        "status": "COMPLETED",
        "snapshot": run.snapshot,
    }
    with pytest.raises(HostError):
        result_bytes(settings, run.project_id, item)
    if change == "none":
        assert resolve_retained(host, settings, project, item, rules) == asset
        detail = client.get(f"/api/v1/projects/{project}/host/runs/{run.id}")
        assert detail.status_code == 200
        assert "issuance" not in detail.text and "handle" not in detail.text
    else:
        with pytest.raises(HostError):
            resolve_retained(host, settings, project, item, rules)
    assert all(call.args[0] == "results" for call in host.request.call_args_list)
