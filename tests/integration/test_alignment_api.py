from tests.integration.test_coordinate_commands import FIXTURES, _artifact_command_counts, _project
from tests.support.api_client import ApiClient


def test_alignment_preview_replay_and_mixed_failure(client: ApiClient) -> None:
    project = _project(client)
    url = f"/api/v1/projects/{project['id']}"
    data = (FIXTURES.parent / "complex/1stp.pdb").read_bytes()
    files = [
        ("files", (name, raw, "application/octet-stream"))
        for name, raw in (
            ("ref.pdb", data),
            ("mobile.pdb", data),
            ("short.pdb", (FIXTURES / "protein_editing.pdb").read_bytes()),
        )
    ]
    imported = client.post(url + "/imports", data={"expected_revision": 0}, files=files)
    assert imported.status_code == 201
    ref, mob, short = imported.json()["imported_entry_ids"]
    before = _artifact_command_counts(client)
    params = {
        "expected_revision": 1,
        "reference_id": ref,
        "mobile_ids": [mob, short],
        "copies": True,
    }
    endpoint = url + "/alignments"
    mixed = client.post(endpoint, json=params)
    assert mixed.status_code == 200, mixed.text
    assert short in mixed.json()["errors"] and not mixed.json()["patches"]
    params["mobile_ids"] = [mob]
    result = client.post(endpoint, json=params)
    assert result.status_code == 200, result.text
    preview = result.json()
    assert preview["patches"][0]["entry_id"] == mob
    assert preview["reports"][mob]["fit"]["rmsd"] < 1e-8
    assert _artifact_command_counts(client) == before
    assert client.get(endpoint + "/current").json() is None
    params["preview_digest"] = preview["digest"]
    assert client.post(endpoint, json={**params, "copies": False}).status_code == 422
    assert _artifact_command_counts(client) == before
    applied = client.post(endpoint, json=params)
    assert applied.status_code == 200, applied.text
    assert len(applied.json()["project"]["entries"]) == 4
    assert client.post(endpoint, json=params).status_code == 409

    current = endpoint + "/current"
    response = client.get(current)
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    confirmed = response.json()
    entries = {e["id"]: e for e in applied.json()["project"]["entries"]}
    (copy_id,) = entries.keys() - {ref, mob, short}
    report = preview["reports"][mob]
    assert confirmed["command_id"]
    assert confirmed == {
        "revision": 2,
        "command_id": confirmed["command_id"],
        "reference_id": ref,
        "reference_artifact_id": entries[ref]["current_artifact_id"],
        "mobiles": [
            {
                "output_entry_id": copy_id,
                "output_artifact_id": entries[copy_id]["current_artifact_id"],
                "fit": {
                    "method": report["method"],
                    "mapping": report["mapping"],
                    "atom_pairs": report["atom_pairs"],
                    "fit": {"retained": report["fit"]["retained"]},
                },
            }
        ],
    }
    assert client.post(url + "/history/undo", json={"expected_revision": 2}).is_success
    assert client.get(current).json() is None
    assert client.post(url + "/history/redo", json={"expected_revision": 3}).is_success
    assert client.get(current).json() == {**confirmed, "revision": 4}
    for revision, entry_id in enumerate([mob, copy_id], start=4):
        assert client.post(
            f"{url}/entries/{entry_id}/visibility",
            json={"expected_revision": revision, "value": False},
        ).is_success
        expected = {**confirmed, "revision": 5} if entry_id == mob else None
        assert client.get(current).json() == expected
    assert client.post(url + "/history/undo", json={"expected_revision": 6}).is_success
    assert client.get(current).json() == {**confirmed, "revision": 7}
    assert client.delete(f"{url}/entries/{copy_id}?expected_revision=7").is_success
    assert client.get(current).json() is None
    assert client.post(url + "/history/undo", json={"expected_revision": 8}).is_success
    assert client.get(current).json() == {**confirmed, "revision": 9}


def test_batch_admission_counts_repeated_artifacts(client: ApiClient) -> None:
    from dataclasses import replace

    import pytest
    from neistra_api.alignment_api import capture
    from neistra_api.alignment_compute import AlignmentRequest
    from neistra_api.edit_execution import EditExecutionController
    from neistra_api.project_service import InvalidProjectOperationError

    from tests.integration.test_coordinate_commands import _import

    app = client.app.state
    project = _project(client)
    batch = _import(client, project["id"], 0, *(["protein_editing.pdb"] * 12))
    ids = batch["imported_entry_ids"]
    request = AlignmentRequest(expected_revision=1, reference_id=ids[0], mobile_ids=ids[1:])
    snapshot = capture(app.edit_execution, project["id"], request)
    total = sum(a.size for a in snapshot.inputs.values())
    limited = EditExecutionController(
        app.session_factory, replace(app.settings, edit_worker_max_rss_bytes=(total - 1) * 16)
    )
    before = _artifact_command_counts(client)
    with pytest.raises(InvalidProjectOperationError, match="batch memory"):
        capture(limited, project["id"], request)
    assert _artifact_command_counts(client) == before


def test_mismatched_active_conformer_blocks_whole_batch(client: ApiClient) -> None:
    from neistra_api.coordinate_service import CoordinateService
    from neistra_api.models import StructureEntry

    project = _project(client)
    url = f"/api/v1/projects/{project['id']}"
    data = (FIXTURES.parent / "complex/1stp.pdb").read_bytes()
    imported = client.post(
        url + "/imports",
        data={"expected_revision": 0},
        files=[
            ("files", (name, data, "application/octet-stream"))
            for name in ("ref.pdb", "good.pdb", "mismatch.pdb")
        ],
    )
    ref, good, bad = imported.json()["imported_entry_ids"]
    with client.app.state.session_factory() as session:
        service = CoordinateService(session, client.app.state.settings)
        entry = session.get(StructureEntry, bad)
        assert entry is not None
        model = service._structure(entry)
        model.active_coordinates[0] = (13, 0, 0)
        entry.current_artifact_id = service._publish(entry, model)
        session.commit()
    before = _artifact_command_counts(client)
    preview = client.post(
        url + "/alignments",
        json={
            "expected_revision": 1,
            "reference_id": ref,
            "mobile_ids": [good, bad],
        },
    )
    assert preview.status_code == 200
    result = preview.json()
    assert good in result["reports"] and "active conformer" in result["errors"][bad]
    assert not result["patches"] and result["project"] is None
    assert _artifact_command_counts(client) == before
