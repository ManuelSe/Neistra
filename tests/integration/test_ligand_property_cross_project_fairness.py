"""Covered active verification must not starve another project's property work."""

from __future__ import annotations

import copy
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest
from neistra_api.ligand_property_schemas import LigandPropertySource
from neistra_api.ligand_property_service import LigandPropertyService, source_key
from neistra_api.ligand_property_verification import PropertySourceVerification
from neistra_api.models import (
    Artifact,
    Job,
    LigandPropertyBinding,
    LigandPropertyConsumer,
    LigandPropertyProof,
)
from sqlalchemy import func, select

from tests.integration.test_ligand_property_lifecycle import allocate, source, worker
from tests.support.api_client import ApiClient

Json = dict[str, Any]


@dataclass(frozen=True)
class Demand:
    project: Json
    consumer_id: str
    reference: Json
    active: bool


def create_project(client: ApiClient, name: str, smiles: str) -> Json:
    created = client.post("/api/v1/projects", json={"name": name})
    assert created.status_code == 201, created.text
    project = created.json()
    imported = client.post(
        f"/api/v1/projects/{project['id']}/imports",
        data={"expected_revision": project["revision"], "generate_3d": "false"},
        files=[("files", ("exact-input.smi", f"{smiles} exact-input\n".encode(), "text/plain"))],
    )
    assert imported.status_code == 201, imported.text
    project = imported.json()["project"]
    assert len(project["entries"]) == 1
    assert project["entries"][0]["ligand_designation"]["status"] == "resolved"
    return project


def update_demand(client: ApiClient, demand: Demand, sequence: int = 1) -> Json:
    response = client.request(
        "PUT",
        f"/api/v1/projects/{demand.project['id']}/ligand-properties/consumers/"
        f"{demand.consumer_id}",
        json={
            "entries": [demand.reference],
            "descriptor_ids": [] if demand.active else ["carbon_count"],
            "sequence": sequence,
            "active_entry_id": demand.reference["entry_id"] if demand.active else None,
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["project_id"] == demand.project["id"]
    assert body["consumer_id"] == demand.consumer_id and body["sequence"] == sequence
    assert [row["source"] for row in body["entries"]] == [demand.reference]
    return body


def own(client: ApiClient, project: Json, *, active: bool) -> Demand:
    demand = Demand(project, allocate(client, project), source(project), active)
    body = update_demand(client, demand)
    assert body["entries"][0]["status"] == "pending"
    assert body["entries"][0]["report"] is None
    return demand


def read_current(client: ApiClient, demand: Demand) -> Json:
    response = client.post(
        f"/api/v1/projects/{demand.project['id']}/ligand-properties/read",
        json={"entries": [demand.reference], "descriptor_ids": ["carbon_count"]},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["project_id"] == demand.project["id"]
    assert len(body["entries"]) == 1
    row = body["entries"][0]
    assert row["source"] == demand.reference
    return row


def binding_and_owner(client: ApiClient, demand: Demand) -> tuple[Json | None, Json]:
    with client.app.state.session_factory() as session:
        binding = session.get(LigandPropertyBinding, demand.reference["entry_id"])
        owner = session.get(LigandPropertyConsumer, demand.consumer_id)
        assert owner is not None and not owner.released
        assert owner.project_id == demand.project["id"]
        assert owner.entries_json == [demand.reference]
        assert owner.active_entry_id == (demand.reference["entry_id"] if demand.active else None)
        expected_key = source_key(
            LigandPropertySource.model_validate(demand.reference),
            demand.project["entries"][0]["original_artifact_id"],
        )
        captured = None if binding is None else {
            "source": copy.deepcopy(binding.source), "source_key": binding.source_key,
            "input_hash": binding.input_hash, "incarnation": binding.incarnation,
        }
        if captured is not None:
            assert captured["source"] == demand.reference and captured["source_key"] == expected_key
        return captured, {"generation": owner.generation, "sequence": owner.sequence,
                          "failures": copy.deepcopy(owner.failures), "source_key": expected_key}


def property_jobs(client: ApiClient) -> int:
    with client.app.state.session_factory() as session:
        return session.scalar(
            select(func.count()).select_from(Job).where(Job.purpose == "ligand_properties")
        )


def covered_active(client: ApiClient) -> tuple[Demand, Json]:
    active = own(client, create_project(client, "Retained active A", "CCO"), active=True)
    assert worker(client).run_once()
    current = read_current(client, active)
    assert current["status"] == "ready" and current["report"]["model_status"] == "qualified"
    assert len(current["report"]["coverage"]) == 14
    return active, current


def assert_carbon(row: Json, expected: int) -> None:
    assert row["status"] == "ready", row
    report = row["report"]
    assert report["model_status"] == "qualified" and report["model_reason"] is None
    assert "carbon_count" in report["coverage"]
    value = next(value for value in report["values"] if value["descriptor_id"] == "carbon_count")
    assert value == {"descriptor_id": "carbon_count", "status": "ready",
                     "value": expected, "reason": None}


@pytest.mark.parametrize("initial_active_streak", [0, 3])
@pytest.mark.parametrize("warm", [False, True], ids=["cold-child", "warm-proof"])
def test_covered_active_project_yields_to_real_pending_other_project(
    client: ApiClient, initial_active_streak: int, warm: bool,
) -> None:
    active, active_read = covered_active(client)
    before_active = binding_and_owner(client, active)
    bulk = own(client, create_project(client, "Pending bulk B", "CCO" if warm else "CCCCN"),
               active=False)
    before_bulk = binding_and_owner(client, bulk)
    assert before_bulk[0] is None and before_bulk[1]["generation"] == 1
    assert read_current(client, bulk)["status"] == "pending"
    if warm:
        # Prove actual retained sealed reuse is possible without binding B or creating a job.
        with client.app.state.session_factory() as session:
            service = LigandPropertyService(session, client.app.state.settings)
            reference = LigandPropertySource.model_validate(bulk.reference)
            entry = service.verify(bulk.project["id"], reference)
            fingerprint = PropertySourceVerification(service).fingerprint(entry, reference)
            locator = session.get(LigandPropertyProof, fingerprint.fingerprint)
            assert locator is not None and locator.input_hash == active_read["report"]["input_hash"]
    before_jobs = property_jobs(client)
    runner = worker(client)
    assert runner._active_property_streak == 0
    runner._active_property_streak = initial_active_streak
    observations = []
    for _ in range(5 - initial_active_streak):
        worked = runner.run_once()
        current = read_current(client, bulk)
        observations.append({"worked": worked, "active_streak": runner._active_property_streak,
                             "status": current["status"], "metrics": runner.property_metrics})
        if current["status"] == "ready":
            break
    assert current["status"] == "ready", observations
    assert_carbon(current, 2 if warm else 4)
    assert binding_and_owner(client, active) == before_active
    final_bulk = binding_and_owner(client, bulk)
    assert final_bulk[0] is not None and final_bulk[1] == before_bulk[1]
    assert property_jobs(client) == before_jobs + (0 if warm else 1)
    assert read_current(client, active)["report"] == active_read["report"]


def test_noop_active_verification_still_claims_a_real_ordinary_job(client: ApiClient) -> None:
    active, _ = covered_active(client)
    before_active = binding_and_owner(client, active)
    bulk = own(client, create_project(client, "Bulk beside ordinary job", "CCCCN"), active=False)
    submitted = client.post(
        f"/api/v1/projects/{bulk.project['id']}/jobs",
        json={"job_type": "molweave.demo.structure_statistics", "parameters": {},
              "inputs": [{"role": "structure", "entry_id": bulk.reference["entry_id"]}]},
    )
    assert submitted.status_code == 201, submitted.text
    runner = worker(client)
    assert runner.run_once()
    ordinary = client.get(f"/api/v1/jobs/{submitted.json()['id']}").json()
    assert ordinary["status"] == "completed"
    with client.app.state.session_factory() as session:
        job = session.get(Job, ordinary["id"])
        assert job is not None and job.purpose == "user"
    assert read_current(client, bulk)["status"] == "pending"
    for _ in range(4):
        runner.run_once()
        current = read_current(client, bulk)
        if current["status"] == "ready":
            break
    assert_carbon(current, 4)
    assert binding_and_owner(client, active) == before_active


@pytest.mark.parametrize("artifact_role", ["current_artifact_id", "original_artifact_id"])
@pytest.mark.parametrize("fault", ["missing", "corrupt"])
def test_worker_verifies_covered_active_source_before_read_and_bulk_recovers_independently(
    client: ApiClient, artifact_role: str, fault: str,
) -> None:
    active, active_read = covered_active(client)
    before_active = binding_and_owner(client, active)
    bulk = own(client, create_project(client, "Independent healthy bulk", "CCCCN"), active=False)
    with client.app.state.session_factory() as session:
        artifact = session.get(Artifact, active.project["entries"][0][artifact_role])
        assert artifact is not None
        path = Path(client.app.state.settings.data_dir) / artifact.relative_path
        original = path.read_bytes()
    if fault == "missing":
        path.unlink()
    else:
        path.write_bytes(b"x" * len(original))
    runner = worker(client)
    assert runner.run_once()
    # Inspect retirement before any READ can discover or retire A's damaged bytes.
    retired_binding, failed_owner = binding_and_owner(client, active)
    assert retired_binding is None
    assert failed_owner["generation"] == before_active[1]["generation"]
    assert failed_owner["source_key"] in failed_owner["failures"]
    assert runner.run_once()
    assert_carbon(read_current(client, bulk), 4)
    assert read_current(client, active)["status"] == "failed"
    if fault == "missing":
        assert not path.exists()
    else:
        assert path.read_bytes() == b"x" * len(original)
    path.write_bytes(original)
    assert not runner.run_once()  # Restoring bytes alone cannot clear the failed generation.
    assert read_current(client, active)["status"] == "failed"
    update_demand(client, active, sequence=2)
    _, retry_owner = binding_and_owner(client, active)
    assert retry_owner["generation"] > failed_owner["generation"] and not retry_owner["failures"]
    assert runner.run_once()
    restored = read_current(client, active)
    assert_carbon(restored, 2)
    assert restored["report"] == active_read["report"]
    assert path.read_bytes() == original


@pytest.mark.parametrize("result", [False, None], ids=["nonproductive-attempt", "empty"])
def test_return_accounting_does_not_invent_productive_work(
    client: ApiClient, monkeypatch: pytest.MonkeyPatch, result: bool | None,
) -> None:
    choices = []

    def materialize(self: LigandPropertyService, worker_id: str, *,
                    prefer_bulk: bool = False, implementation_enabled: bool = True) -> bool | None:
        choices.append(prefer_bulk)
        return result

    monkeypatch.setattr(LigandPropertyService, "materialize", materialize)
    runner = worker(client)
    for _ in range(5):
        assert runner.run_once() is False
        assert runner._property_streak == 0
    assert choices == ([False, False, False, False, True] if result is False else [False] * 5)
