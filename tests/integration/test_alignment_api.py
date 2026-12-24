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
    params["preview_digest"] = preview["digest"]
    assert client.post(endpoint, json={**params, "copies": False}).status_code == 422
    assert _artifact_command_counts(client) == before
    applied = client.post(endpoint, json=params)
    assert applied.status_code == 200, applied.text
    assert len(applied.json()["project"]["entries"]) == 4
    assert client.post(endpoint, json=params).status_code == 409
