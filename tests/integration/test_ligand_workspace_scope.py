"""Workspace admission for ligand operations and the narrow project-filter exception."""

from typing import Any

from neistra_api.job_service import JobService
from neistra_api.ligand_property_service import LigandPropertyService
from neistra_api.models import Job, LigandPropertyBinding

from tests.integration.test_ligand_designation import candidates
from tests.integration.test_ligand_property_lifecycle import (
    allocate,
    body,
    captured_result,
    demand,
    imported,
    read,
    source,
    worker,
)
from tests.support.api_client import ApiClient


def inclusion(client: ApiClient, project: dict[str, Any], value: bool) -> dict[str, Any]:
    response = client.post(
        f"/api/v1/projects/{project['id']}/entries/{project['entries'][0]['id']}/visibility",
        json={"expected_revision": project["revision"], "value": value},
    )
    assert response.status_code == 200, response.text
    return dict(response.json())


def test_excluded_entry_cannot_be_inspected_assigned_or_edited(client: ApiClient) -> None:
    project = imported(client)
    entry = project["entries"][0]
    root = f"/api/v1/projects/{project['id']}"
    endpoint = f"{root}/entries/{entry['id']}"
    page = candidates(client, project)
    key = page["candidates"][0]["candidate_key"]
    drawing = f"{endpoint}/ligand-candidates/{key}/depiction"
    params = {"expected_artifact_id": entry["current_artifact_id"]}
    assert client.get(drawing, params=params).json()["status"] == "ready"
    excluded = inclusion(client, project, False)
    revision = {"expected_revision": excluded["revision"]}
    attempts = (
        client.get(drawing, params=params),
        client.get(f"{endpoint}/ligand-candidates", params=params),
        client.request("PUT", f"{endpoint}/ligand-designation", json={
            **params, **revision, "clear": True,
        }),
        client.post(f"{root}/ligand-designations/resolve", json={
            **revision, "entry_ids": [entry["id"]],
        }),
        client.post(f"{endpoint}/ligand-edits", json={
            **revision, "operation": "hydrogen.add", "atom_ids": None,
        }),
    )
    for refused in attempts:
        assert refused.status_code == 422 and "Include" in refused.text, refused.text
    restored = inclusion(client, excluded, True)
    assert restored["entries"][0]["ligand_designation"] == entry["ligand_designation"]
    assert candidates(client, restored)["input_hash"] == page["input_hash"]


def test_project_filter_scope_survives_exclusion_without_enabling_inspection(
    client: ApiClient,
) -> None:
    project = imported(client)
    owner = allocate(client, project)
    root = f"/api/v1/projects/{project['id']}/ligand-properties"
    request = {"entries": [source(project)], "scope": "project_filter", "descriptor_ids": []}
    url = f"{root}/consumers/{owner}"
    assert client.request(
        "PUT", url, json={**body(project), "scope": "project_filter"}
    ).status_code == 422
    update = {**request, "sequence": 1, "active_entry_id": None}
    assert client.request("PUT", url, json=update).status_code == 200
    excluded = inclusion(client, project, False)
    assert read(client, excluded).status_code == 422
    assert demand(client, excluded, allocate(client, excluded)).status_code == 422
    assert client.request("PUT", url, json=update).status_code == 200
    assert worker(client).run_once()
    response = client.post(f"{root}/read", json=request)
    assert response.status_code == 200, response.text
    row = response.json()["entries"][0]
    assert row["status"] == "ready" and row["source"] == source(project)
    assert read(client, excluded).status_code == 422
    restored = inclusion(client, excluded, True)
    assert read(client, restored).json()["entries"][0]["report"] == row["report"]


def test_workspace_demand_cannot_revive_after_exclusion_and_reinclusion(
    client: ApiClient,
) -> None:
    project = imported(client)
    owner = allocate(client, project)
    assert demand(client, project, owner).status_code == 200
    state = client.app.state
    with state.session_factory() as session:
        service = LigandPropertyService(session, state.settings)
        job = service.materialize("held-workspace")
        assert isinstance(job, Job)
        inputs = service.execution_inputs(job)
        job_id = job.id
        parameters = dict(job.parameters)
    restored = inclusion(client, inclusion(client, project, False), True)
    with state.session_factory() as session:
        service = LigandPropertyService(session, state.settings)
        assert not service.execution_live(session.get(Job, job_id))
        JobService(session, state.settings, state.job_registry).complete(
            job_id, (), captured_result(parameters, inputs), [], "Stale result"
        )
        service.reaped(job_id)
        assert session.get(LigandPropertyBinding, source(project)["entry_id"]) is None
    assert read(client, restored).json()["entries"][0]["status"] == "pending"
    assert not worker(client).run_once()
    assert demand(client, restored, owner, 2).status_code == 200
    assert worker(client).run_once()
    assert read(client, restored).json()["entries"][0]["status"] == "ready"


def test_retiring_an_excluded_representative_requeues_the_included_alias(client: ApiClient) -> None:
    project = imported(client)
    first = project["entries"][0]["id"]
    root = f"/api/v1/projects/{project['id']}"
    project = client.post(
        f"{root}/entries/{first}/duplicate", json={"expected_revision": project["revision"]}
    ).json()
    owner = allocate(client, project)
    refs = [source(project, entry_index=i) for i in (0, 1)]
    response = client.request(
        "PUT", f"{root}/ligand-properties/consumers/{owner}",
        json={**body(project), "entries": refs},
    )
    assert response.status_code == 200, response.text
    state = client.app.state
    with state.session_factory() as session:
        service = LigandPropertyService(session, state.settings)
        job = service.materialize("held-alias")
        assert isinstance(job, Job)
        job_id = job.id
    inclusion(client, project, False)
    with state.session_factory() as session:
        service = LigandPropertyService(session, state.settings)
        job = session.get(Job, job_id)
        assert job is not None and not service.execution_live(job)
        JobService(session, state.settings, state.job_registry).cancelled(job_id)
        service.reaped(job_id)
    assert worker(client).run_once()
    response = client.post(
        f"{root}/ligand-properties/read", json={"entries": refs[1:], "descriptor_ids": []}
    )
    assert response.status_code == 200, response.text
    assert response.json()["entries"][0]["status"] == "ready"


def test_pending_inspection_rejects_a_rapid_exclude_reinclude(
    client: ApiClient, monkeypatch: Any,
) -> None:
    from neistra_api.ligand_service import LigandService

    project = imported(client)
    entry = project["entries"][0]
    initial = LigandService._occurrences

    def transition(service: LigandService, inputs: Any, artifact_id: str | None) -> Any:
        inclusion(client, inclusion(client, project, False), True)
        return initial(service, inputs, artifact_id)

    monkeypatch.setattr(LigandService, "_occurrences", transition)
    reply = client.get(
        f"/api/v1/projects/{project['id']}/entries/{entry['id']}/ligand-candidates",
        params={"expected_artifact_id": entry["current_artifact_id"]},
    )
    assert reply.status_code == 409 and "workspace changed" in reply.text, reply.text
