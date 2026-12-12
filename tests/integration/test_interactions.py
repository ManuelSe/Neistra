from __future__ import annotations

import asyncio
import multiprocessing
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import Request

from tests.integration.test_import_export import create_project, upload
from tests.support.api_client import ApiClient


def imported(client: ApiClient) -> dict[str, Any]:
    project = create_project(client)
    response = upload(client, project["id"], 0, ["ethanol.mol", "ethanol.mol"])
    assert response.status_code == 201
    return response.json()["project"]  # type: ignore[no-any-return]


def query(project: dict[str, Any]) -> dict[str, Any]:
    return {
        "profile": "interaction-v1",
        "frame": "workspace-cartesian",
        "inputs": [
            {"entry_id": entry["id"], "artifact_id": entry["current_artifact_id"]}
            for entry in project["entries"]
        ],
    }


def test_interactions_are_read_only_and_use_normalized_artifacts(client: ApiClient) -> None:
    project = imported(client)
    before = client.get(f"/api/v1/projects/{project['id']}").json()
    response = client.post(f"/api/v1/projects/{project['id']}/interactions", json=query(project))
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["profile"] == "interaction-v1"
    assert result["records"] and all(record["scope"] == "inter" for record in result["records"])
    current = client.get(f"/api/v1/projects/{project['id']}").json()
    assert current == before


def test_interaction_inputs_reject_stale_foreign_duplicate_and_wrong_frame(
    client: ApiClient,
) -> None:
    project = imported(client)
    path = f"/api/v1/projects/{project['id']}/interactions"
    payload = query(project)
    payload["inputs"][0]["artifact_id"] = "stale"
    assert client.post(path, json=payload).status_code == 409
    other = create_project(client, "other")
    assert (
        client.post(f"/api/v1/projects/{other['id']}/interactions", json=query(project)).status_code
        == 404
    )
    payload = query(project)
    payload["inputs"].append(payload["inputs"][0])
    assert client.post(path, json=payload).status_code == 422
    payload = query(project)
    payload["frame"] = "independent"
    assert client.post(path, json=payload).status_code == 422


def test_one_active_analysis_returns_busy_without_affecting_the_first(client: ApiClient) -> None:
    project = imported(client)

    async def concurrent() -> None:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=client.app), base_url="http://testserver"
        ) as api:
            path = f"/api/v1/projects/{project['id']}/interactions"
            first = asyncio.create_task(api.post(path, json=query(project)))
            await asyncio.sleep(0.05)
            busy = await api.post(path, json=query(project))
            assert busy.status_code == 429
            assert busy.json()["detail"]["code"] == "interactions_busy"
            assert (await first).status_code == 200

    asyncio.run(concurrent())


def test_disconnected_analysis_terminates_child_and_releases_admission(
    client: ApiClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    project = imported(client)
    baseline = {process.pid for process in multiprocessing.active_children()}
    path = f"/api/v1/projects/{project['id']}/interactions"
    with monkeypatch.context() as patch:
        patch.setattr(Request, "is_disconnected", AsyncMock(return_value=True))
        assert client.post(path, json=query(project)).status_code == 499
    assert {process.pid for process in multiprocessing.active_children()} == baseline
    assert client.post(path, json=query(project)).status_code == 200


def test_deadline_terminates_child_without_publishing_partial_results(
    client: ApiClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    import neistra_api.interaction_service as module

    project = imported(client)
    baseline = {process.pid for process in multiprocessing.active_children()}
    values = iter([0.0, 31.0])

    # Replace this module's time facade, not asyncio's global clock.
    class Clock:
        @staticmethod
        def monotonic() -> float:
            return next(values)

    monkeypatch.setattr(module, "time", Clock)
    response = client.post(f"/api/v1/projects/{project['id']}/interactions", json=query(project))
    assert response.status_code == 504
    assert "records" not in response.json()
    assert {process.pid for process in multiprocessing.active_children()} == baseline


def test_six_type_import_analysis_preserves_project_artifacts_and_original(
    client: ApiClient,
) -> None:
    raw = (Path(__file__).parents[1] / "fixtures/interactions/six_types.mol").read_bytes()
    project = create_project(client)
    imported_response = client.post(
        f"/api/v1/projects/{project['id']}/imports",
        data={"expected_revision": 0, "generate_3d": "false", "infer_bonds": "false"},
        files=[("files", ("six_types.mol", raw, "application/octet-stream"))],
    )
    assert imported_response.status_code == 201
    project = imported_response.json()["project"]
    entry = project["entries"][0]
    path = f"/api/v1/projects/{project['id']}/entries/{entry['id']}"
    normalized = client.get(f"{path}/structure").json()
    before = client.get(f"/api/v1/projects/{project['id']}").json()
    response = client.post(f"/api/v1/projects/{project['id']}/interactions", json=query(project))
    assert response.status_code == 200, response.text
    records = response.json()["records"]
    assert {r["kind"] for r in records} == {
        "hydrogen_bond",
        "hydrophobic",
        "pi_pi",
        "cation_pi",
        "salt_bridge",
        "clash",
    }
    assert {r["scope"] for r in records} == {"intra", "inter"}
    assert client.get(f"/api/v1/projects/{project['id']}").json() == before
    assert client.get(f"{path}/structure").json() == normalized
    assert client.get(f"{path}/original").content == raw


def _import_factor_xa(client: ApiClient) -> tuple[dict[str, Any], bytes]:
    original = (Path(__file__).parents[1] / "fixtures/complex/1fjs.cif").read_bytes()
    project = create_project(client)
    root = f"/api/v1/projects/{project['id']}"
    imported = client.post(
        f"{root}/imports",
        data={"expected_revision": 0, "generate_3d": "false"},
        files=[("files", ("1fjs.cif", original, "chemical/x-mmcif"))],
    )
    assert imported.status_code == 201, imported.text
    before: dict[str, Any] = client.get(root).json()
    return before, original


def test_deposited_source_keeps_same_entry_contacts_and_input_bytes(client: ApiClient) -> None:
    before, original = _import_factor_xa(client)
    root = f"/api/v1/projects/{before['id']}"
    entry = before["entries"][0]
    entry_url = f"{root}/entries/{entry['id']}"
    normalized = client.get(f"{entry_url}/structure").json()["structure"]
    pair = {atom["id"] for atom in normalized["atoms"] if atom["source_index"] + 1 in {1285, 2262}}
    assert len(pair) == 2
    reply = client.post(f"{root}/interactions", json=query(before))
    assert reply.status_code == 200, reply.text
    evidence = reply.json()
    marker = next(
        row for row in evidence["records"]
        if row["kind"] == "hydrophobic"
        and {ref["atom_id"] for group in row["participants"] for ref in group} == pair
    )
    assert marker["scope"] == "inter"
    participant_entries = {ref["structure_id"] for group in marker["participants"] for ref in group}
    assert participant_entries == {entry["id"]}
    assert marker["geometry"]["distance"] == pytest.approx(3.645971, abs=1e-5)
    assert any(warning["code"] == "source_ligand_topology" for warning in evidence["warnings"])
    assert client.get(f"{entry_url}/original").content == original
    assert client.get(f"{entry_url}/structure").json()["structure"] == normalized
    assert client.get(root).json() == before


@pytest.mark.parametrize("role,failure", [
    ("current", "corrupt"), ("original", "corrupt"), ("original", "missing"),
])
def test_interaction_worker_requires_current_bytes_and_can_disclose_lost_original_source(
    client: ApiClient, role: str, failure: str,
) -> None:
    from neistra_api.models import Artifact

    project, _ = _import_factor_xa(client)
    with client.app.state.session_factory() as session:
        artifact = session.get(Artifact, project["entries"][0][f"{role}_artifact_id"])
        assert artifact is not None
        path = client.app.state.settings.data_dir / artifact.relative_path
    original = path.read_bytes()
    endpoint = f"/api/v1/projects/{project['id']}/interactions"
    try:
        if failure == "missing":
            path.unlink()
        else:
            path.write_bytes(b"!" + original[1:])
        reply = client.post(endpoint, json=query(project))
        if role == "current":
            assert reply.status_code == 422 and "records" not in reply.json()
        else:
            assert reply.status_code == 200, reply.text
            codes = {warning["code"] for warning in reply.json()["warnings"]}
            assert "interaction_source_unavailable" in codes
            assert "source_ligand_topology" not in codes
    finally:
        path.write_bytes(original)
    repaired = client.post(endpoint, json=query(project))
    assert repaired.status_code == 200, repaired.text
    assert any(w["code"] == "source_ligand_topology" for w in repaired.json()["warnings"])


def test_original_input_limit_refuses_complete_batch_before_read_and_allows_subset(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    from unittest.mock import MagicMock

    import neistra_api.interaction_service as service
    from neistra_core.artifacts import ArtifactRecord
    from neistra_core.interactions import AnalysisInput, InteractionInputIdentity

    from tests.unit.test_interactions import molecule

    current = ArtifactRecord("canonical", 64, "canonical")
    source1 = service._InputArtifacts(
        InteractionInputIdentity(entry_id="a", artifact_id="canonical"),
        current, ArtifactRecord("original-a", 60, "original-a"), False,
    )
    source2 = service._InputArtifacts(
        InteractionInputIdentity(entry_id="b", artifact_id="canonical"),
        current, ArtifactRecord("original-b", 60, "original-b"), False,
    )
    load = MagicMock(return_value=AnalysisInput(source1.identity, molecule([(0, 0, 0)])))
    monkeypatch.setattr(service, "_load_input", load)
    send = MagicMock()
    for order in ([source1, source2], [source2, source1]):
        service._analyze_child(send, tmp_path, order, 100, 100)
        assert send.send.call_args.args[0][0] == "limit"
    load.assert_not_called()
    service._analyze_child(send, tmp_path, [source1], 100, 100)
    load.assert_called_once()
    assert send.send.call_args.args[0][0] == "result"
