"""Alignment receipts cover uncertain Apply responses without replaying a batch."""

from typing import Any
from uuid import uuid4

import pytest
from neistra_api import project_service
from neistra_api.edit_attempts import EditAttempt

from tests.integration.test_coordinate_commands import FIXTURES, _artifact_command_counts, _project
from tests.support.api_client import ApiClient


def lookup(client: ApiClient, project_id: str, token: str) -> dict[str, Any]:
    response = client.get(f"/api/v1/projects/{project_id}/edit-attempts/{token}")
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    result: dict[str, Any] = response.json()
    return result


def _preview(client: ApiClient, *, copies: bool) -> tuple[str, str, dict[str, Any]]:
    project_id = str(_project(client)["id"])
    url = f"/api/v1/projects/{project_id}"
    data = (FIXTURES.parent / "complex/1stp.pdb").read_bytes()
    response = client.post(
        url + "/imports",
        data={"expected_revision": 0},
        files=[("files", (name, data, "application/octet-stream")) for name in ("A.pdb", "B.pdb")],
    )
    assert response.status_code == 201
    ref, mobile = response.json()["imported_entry_ids"]
    artifact = next(
        e["current_artifact_id"] for e in response.json()["project"]["entries"] if e["id"] == ref
    )
    payload = dict(expected_revision=1, reference_id=ref, mobile_ids=[mobile], copies=copies)
    token = str(uuid4())
    assert (
        client.post(url + "/alignments", json={**payload, "attempt_id": token}).status_code == 422
    )
    assert lookup(client, project_id, token)["phase"] == "unknown"
    preview = client.post(url + "/alignments", json=payload)
    assert preview.status_code == 200, preview.text
    return (
        project_id,
        artifact,
        {
            **payload,
            "attempt_id": token,
            "preview_digest": preview.json()["digest"],
            "selection": {"atoms": [{"structure_id": mobile, "atom_id": 1}]},
        },
    )


def test_lost_copy_response_still_proves_commit_and_refuses_replay(
    client: ApiClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    project_id, artifact, payload = _preview(client, copies=True)
    url = f"/api/v1/projects/{project_id}"
    token = payload["attempt_id"]

    def lost(*args: Any, **kwargs: Any) -> None:
        raise project_service.InvalidProjectOperationError("Response unavailable after commit")

    with monkeypatch.context() as m:
        m.setattr(project_service, "project_read", lost)
        result = client.post(url + "/alignments", json=payload)
        assert result.status_code == 500, result.text
    receipt = lookup(client, project_id, token)
    assert receipt["entry_id"] == payload["reference_id"]
    assert receipt["expected_artifact_id"] == receipt["committed_artifact_id"] == artifact
    assert receipt["kind"] == "alignment"
    assert receipt["phase"] == "finished" and receipt["outcome"] == "saved"
    assert receipt["expected_revision"] == 1 and receipt["committed_revision"] == 2
    project = client.get(url).json()
    assert len(project["entries"]) == 3 and project["revision"] == 2
    for body, code in (
        (payload, "already_submitted"),
        ({**payload, "copies": False}, "token_conflict"),
    ):
        retry = client.post(url + "/alignments", json=body)
        assert retry.status_code == 409
        assert retry.json()["detail"]["code"] == "edit_attempt_" + code
    assert client.get(url).json() == project
    assert lookup(client, project_id, token) == receipt


def test_no_change_and_failed_admission_settle_without_a_command(client: ApiClient) -> None:
    project_id, artifact, payload = _preview(client, copies=False)
    url = f"/api/v1/projects/{project_id}/alignments"
    baseline = _artifact_command_counts(client)
    controller = client.app.state.edit_execution
    controller.active = True
    other = str(uuid4())
    try:
        assert client.post(url, json={**payload, "attempt_id": other}).status_code == 429
        assert controller.active
    finally:
        controller.active = False
    rejected = lookup(client, project_id, other)
    assert rejected["phase"] == "finished" and rejected["outcome"] == "not_applied"
    response = client.post(url, json=payload)
    assert response.status_code == 200, response.text
    receipt = lookup(client, project_id, payload["attempt_id"])
    assert receipt["expected_artifact_id"] == artifact
    assert receipt["phase"] == "finished" and receipt["outcome"] == "not_applied"
    assert receipt["reason"] == "no_change" and receipt["committed_revision"] is None
    assert _artifact_command_counts(client) == baseline


def test_commit_observer_failure_stays_unknown(
    client: ApiClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    project_id, _, payload = _preview(client, copies=True)

    def unavailable(*args: Any) -> None:
        raise RuntimeError("Observer unavailable")

    monkeypatch.setattr(EditAttempt, "saved", unavailable)
    response = client.post(f"/api/v1/projects/{project_id}/alignments", json=payload)
    assert response.status_code == 200 and response.json()["project"]["revision"] == 2
    receipt = lookup(client, project_id, payload["attempt_id"])
    assert receipt["phase"] == "finished" and receipt["outcome"] == "unknown"
    assert receipt["committed_revision"] is None
