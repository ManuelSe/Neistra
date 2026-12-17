from __future__ import annotations

import threading
import time
from pathlib import Path
from typing import Any

from neistra_api.job_service import JobService
from neistra_api.job_worker import JobWorker
from neistra_api.models import Job, JobEvent
from sqlalchemy import select

from tests.support.api_client import ApiClient

FIXTURES = Path(__file__).parents[1] / "fixtures" / "formats"
DEMO_JOB_TYPE = "molweave.demo.structure_statistics"


def _project_with_structure(client: ApiClient) -> tuple[dict[str, Any], dict[str, Any]]:
    project = client.post("/api/v1/projects", json={"name": "Job lifecycle"}).json()
    imported = client.post(
        f"/api/v1/projects/{project['id']}/imports",
        data={
            "expected_revision": 0,
            "generate_3d": "true",
            "infer_bonds": "true",
        },
        files=[
            (
                "files",
                (
                    "ethanol.mol",
                    (FIXTURES / "ethanol.mol").read_bytes(),
                    "chemical/x-mdl-molfile",
                ),
            )
        ],
    ).json()
    return imported["project"], imported["project"]["entries"][0]


def _submit(
    client: ApiClient,
    project_id: str,
    entry_id: str,
    parameters: dict[str, Any],
) -> Any:
    return client.post(
        f"/api/v1/projects/{project_id}/jobs",
        json={
            "job_type": DEMO_JOB_TYPE,
            "parameters": parameters,
            "inputs": [{"role": "structure", "entry_id": entry_id}],
        },
    )


def _worker(client: ApiClient, worker_id: str = "integration-worker") -> JobWorker:
    return JobWorker(
        client.app.state.settings,
        client.app.state.session_factory,
        client.app.state.job_registry,
        worker_id,
    )


def test_job_completes_persists_provenance_and_imports_with_undo(
    client: ApiClient,
) -> None:
    project, entry = _project_with_structure(client)
    definitions = client.get("/api/v1/jobs/definitions")
    assert definitions.status_code == 200
    assert DEMO_JOB_TYPE in {item["job_type"] for item in definitions.json()}

    submitted = _submit(
        client,
        project["id"],
        entry["id"],
        {"step_count": 2, "delay_ms": 0, "translation": [1, 2, 3]},
    )
    assert submitted.status_code == 201
    queued = submitted.json()
    assert queued["status"] == "queued"
    assert queued["started_at"] is None
    assert queued["inputs"][0]["artifact_sha256"]
    assert queued["provenance"]["parameters"]["translation"] == [1.0, 2.0, 3.0]
    assert queued["provenance"]["implementation_version"] == "1.0.0"

    assert _worker(client).run_once() is True
    completed = client.get(f"/api/v1/jobs/{queued['id']}").json()
    assert completed["status"] == "completed"
    assert completed["progress"] == 100
    assert completed["started_at"] is not None
    assert completed["completed_at"] is not None
    assert completed["result_values"]["atom_count"] == 3
    assert {result["role"] for result in completed["results"]} == {
        "statistics",
        "structure",
    }
    events = client.get(f"/api/v1/jobs/{queued['id']}/events").json()
    assert [event["sequence"] for event in events] == list(
        range(1, len(events) + 1)
    )
    assert any(event["kind"] == "log" for event in events)
    assert any(event["kind"] == "progress" for event in events)

    statistics = next(
        result for result in completed["results"] if result["role"] == "statistics"
    )
    assert client.get(statistics["artifact"]["download_url"]).json()["atom_count"] == 3
    structure = next(
        result for result in completed["results"] if result["role"] == "structure"
    )
    imported = client.post(
        f"/api/v1/jobs/{queued['id']}/results/{structure['id']}/import",
        json={"expected_revision": project["revision"], "name": "Translated ethanol"},
    )
    assert imported.status_code == 200
    imported_payload = imported.json()
    result_entry = next(
        item
        for item in imported_payload["project"]["entries"]
        if item["id"] == imported_payload["imported_entry_id"]
    )
    assert result_entry["job_links"] == [queued["id"]]
    provenance = result_entry["user_metadata"]["provenance"]
    assert provenance["job_result_id"] == structure["id"]
    assert provenance["input_entry_ids"] == [entry["id"]]
    undone = client.post(
        f"/api/v1/projects/{project['id']}/history/undo",
        json={"expected_revision": imported_payload["project"]["revision"]},
    ).json()
    assert imported_payload["imported_entry_id"] not in {
        item["id"] for item in undone["entries"]
    }


def test_invalid_submission_failure_and_queued_cancellation(client: ApiClient) -> None:
    project, entry = _project_with_structure(client)
    invalid = _submit(
        client,
        project["id"],
        entry["id"],
        {"step_count": 0},
    )
    assert invalid.status_code == 422
    assert invalid.json()["detail"]["code"] == "invalid_job_operation"

    failed = _submit(
        client,
        project["id"],
        entry["id"],
        {"step_count": 3, "delay_ms": 0, "fail_at_step": 2},
    ).json()
    _worker(client).run_once()
    failure = client.get(f"/api/v1/jobs/{failed['id']}").json()
    assert failure["status"] == "failed"
    assert failure["error"]["code"] == "plugin_execution_failed"
    assert "Demonstration failure at step 2" in failure["error"]["message"]

    queued = _submit(
        client,
        project["id"],
        entry["id"],
        {"step_count": 2, "delay_ms": 0},
    ).json()
    cancelled = client.post(f"/api/v1/jobs/{queued['id']}/cancel")
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"
    assert _worker(client).run_once() is False


def test_running_job_cancels_cooperatively(client: ApiClient) -> None:
    project, entry = _project_with_structure(client)
    job = _submit(
        client,
        project["id"],
        entry["id"],
        {"step_count": 100, "delay_ms": 40},
    ).json()
    worker = _worker(client, "cancellation-worker")
    thread = threading.Thread(target=worker.run_once)
    thread.start()
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        if client.get(f"/api/v1/jobs/{job['id']}").json()["status"] == "running":
            break
        time.sleep(0.02)
    response = client.post(f"/api/v1/jobs/{job['id']}/cancel")
    assert response.status_code == 200
    assert response.json()["cancellation_requested"] is True
    thread.join(timeout=10)
    assert not thread.is_alive()
    cancelled = client.get(f"/api/v1/jobs/{job['id']}").json()
    assert cancelled["status"] == "cancelled"
    assert cancelled["progress"] < 100


def test_concurrent_job_events_receive_distinct_sequences(client: ApiClient) -> None:
    project, entry = _project_with_structure(client)
    job = _submit(
        client,
        project["id"],
        entry["id"],
        {"step_count": 2, "delay_ms": 0},
    ).json()
    factory = client.app.state.session_factory
    settings = client.app.state.settings
    registry = client.app.state.job_registry
    with factory() as session:
        claimed = JobService(session, settings, registry).claim_next("concurrent-events")
        assert claimed is not None

    barrier = threading.Barrier(2)
    failures: list[BaseException] = []

    def append(message: str) -> None:
        try:
            with factory() as session:
                service = JobService(session, settings, registry)
                record = service.get(job["id"])
                barrier.wait(timeout=5)
                service.append_event(record, "log", message, stream="stdout")
                session.commit()
        except BaseException as error:
            failures.append(error)

    threads = [
        threading.Thread(target=append, args=("first",)),
        threading.Thread(target=append, args=("second",)),
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=10)

    assert all(not thread.is_alive() for thread in threads)
    assert failures == []
    events = client.get(f"/api/v1/jobs/{job['id']}/events").json()
    assert [event["sequence"] for event in events] == [1, 2, 3, 4]


def test_completed_job_and_imported_result_survive_project_archive(
    client: ApiClient,
) -> None:
    project, entry = _project_with_structure(client)
    source_job = _submit(
        client,
        project["id"],
        entry["id"],
        {"step_count": 1, "delay_ms": 0},
    ).json()
    _worker(client).run_once()
    completed = client.get(f"/api/v1/jobs/{source_job['id']}").json()
    structure_result = next(
        item for item in completed["results"] if item["role"] == "structure"
    )
    imported_response = client.post(
        f"/api/v1/jobs/{source_job['id']}/results/{structure_result['id']}/import",
        json={"expected_revision": project["revision"]},
    )
    assert imported_response.status_code == 200
    archive = client.post(
        f"/api/v1/projects/{project['id']}/archive",
        json={"operation_id": "job-archive-export"},
    ).json()
    archive_bytes = client.get(archive["artifact"]["download_url"]).content
    restored_response = client.post(
        "/api/v1/projects/import-archive",
        data={"operation_id": "job-archive-import"},
        files={
            "file": (
                "job-project.molweave.zip",
                archive_bytes,
                "application/vnd.molweave.project+zip",
            )
        },
    )
    assert restored_response.status_code == 201, restored_response.text
    restored = restored_response.json()["project"]
    restored_jobs = client.get(f"/api/v1/projects/{restored['id']}/jobs").json()
    assert len(restored_jobs) == 1
    restored_job = restored_jobs[0]
    assert restored_job["id"] != source_job["id"]
    assert restored_job["status"] == "completed"
    assert restored_job["inputs"][0]["artifact_sha256"] == completed["inputs"][0][
        "artifact_sha256"
    ]
    assert restored_job["inputs"][0]["entry_id"] in {
        item["id"] for item in restored["entries"]
    }
    assert all(
        client.get(item["artifact"]["download_url"]).status_code == 200
        for item in restored_job["results"]
    )
    restored_generated = next(
        item
        for item in restored["entries"]
        if "provenance" in item["user_metadata"]
    )
    assert restored_generated["job_links"] == [restored_job["id"]]
    assert restored_generated["generated_results"] == [
        next(
            item["id"]
            for item in restored_job["results"]
            if item["role"] == "structure"
        )
    ]


def test_exclusion_retires_pending_jobs_and_blocks_stale_publication(client: ApiClient) -> None:
    project, entry = _project_with_structure(client)
    url = f"/api/v1/projects/{project['id']}/entries/{entry['id']}/visibility"
    first, second = [_submit(client, project["id"], entry["id"], {}).json() for _ in range(2)]
    state = client.app.state
    with state.session_factory() as session:
        service = JobService(session, state.settings, state.job_registry)
        job = service.claim_next("held")
        assert job is not None and job.id == first["id"]
        excluded = client.post(
            url, json={"expected_revision": project["revision"], "value": False}
        ).json()
        refused = _submit(client, project["id"], entry["id"], {})
        assert refused.status_code == 422 and "Include" in refused.text
        assert client.get(f"/api/v1/jobs/{second['id']}").json()["status"] == "cancelled"
        assert client.get(f"/api/v1/jobs/{job.id}").json()["cancellation_requested"]
        included = client.post(
            url, json={"expected_revision": excluded["revision"], "value": True}
        ).json()
        retired = service.complete(job.id, (), {"stale": True}, [], "Late completion")
        assert retired.status == "cancelled" and retired.result_values == {}
    assert included["entries"][0]["visible"]
    assert _submit(client, project["id"], entry["id"], {}).status_code == 201


def test_importing_a_job_result_requires_included_sources(client: ApiClient) -> None:
    project, entry = _project_with_structure(client)
    job = _submit(client, project["id"], entry["id"], {"step_count": 1, "delay_ms": 0}).json()
    assert _worker(client).run_once()
    completed = client.get(f"/api/v1/jobs/{job['id']}").json()
    result = next(item for item in completed["results"] if item["role"] == "structure")
    excluded = client.post(
        f"/api/v1/projects/{project['id']}/entries/{entry['id']}/visibility",
        json={"expected_revision": project["revision"], "value": False},
    ).json()
    response = client.post(
        f"/api/v1/jobs/{job['id']}/results/{result['id']}/import",
        json={"expected_revision": excluded["revision"]},
    )
    assert response.status_code == 409 and "Include" in response.text
    assert client.get(f"/api/v1/jobs/{job['id']}").json()["status"] == "completed"


def test_delayed_job_rejects_reincluded_input_before_and_after_edit(client: ApiClient) -> None:
    project, entry = _project_with_structure(client)
    base = f"/api/v1/projects/{project['id']}"
    row = f"{base}/entries/{entry['id']}"
    submission = {
        "expected_revision": project["revision"],
        "job_type": DEMO_JOB_TYPE,
        "inputs": [{"role": "structure", "entry_id": entry["id"]}],
    }
    for visible in (False, True):
        project = client.post(
            f"{row}/visibility",
            json={"expected_revision": project["revision"], "value": visible},
        ).json()
    assert project["entries"][0]["current_artifact_id"] == entry["current_artifact_id"]
    assert client.post(f"{base}/jobs", json=submission).status_code == 409

    edited = client.post(
        f"{row}/transform",
        json={
            "expected_revision": project["revision"],
            "entry_id": entry["id"],
            "scope": "structure",
            "selection": {"schema_version": 1, "atoms": []},
            "translation": [1.0, 0.0, 0.0],
            "rotation_degrees": [0.0, 0.0, 0.0],
            "pivot_mode": "structure_centroid",
        },
    ).json()
    artifact = edited["entries"][0]["current_artifact_id"]
    assert artifact != entry["current_artifact_id"]
    assert client.post(f"{base}/jobs", json=submission).status_code == 409
    with client.app.state.session_factory() as session:
        assert session.scalar(select(Job)) is None
        assert session.scalar(select(JobEvent)) is None

    fresh = client.post(
        f"{base}/jobs", json={**submission, "expected_revision": edited["revision"]}
    )
    assert fresh.status_code == 201
    assert fresh.json()["inputs"][0]["artifact_id"] == artifact
