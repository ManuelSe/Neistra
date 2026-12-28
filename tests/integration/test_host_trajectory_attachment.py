"""Exercise retained trajectory review and native publication together."""

import pytest
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_reuse import result_bytes, reusable
from neistra_api.host_runs import path_for, save
from neistra_api.host_uploads import _folder

from tests.integration.test_archive_roundtrip import export_archive, import_archive
from tests.integration.test_host_trajectory_map import _case
from tests.integration.test_import_export import create_project
from tests.support.api_client import ApiClient


@pytest.mark.parametrize("fmt", ["xtc", "dcd"])
def test_review_cancel_attach_restore(client: ApiClient, fmt: str) -> None:
    settings = client.app.state.settings
    project = create_project(client)["id"]
    _, run = _case(settings.data_dir, fmt)
    _folder(settings, run.project_id).rename(_folder(settings, project, create=True))
    run.project_id = project
    run.snapshot["settings"] = {}
    run.draft.update(tool_id="sample/transform", expected_revision=0)
    run.fingerprint = _fingerprint(run.snapshot)
    save(path_for(settings, project, run.id), run)
    base = f"/api/v1/projects/{project}"
    details = client.get(base + "/host/runs/" + run.id).json()
    assert details["rows"][1]["trajectory_pair"]
    for index in (0, 1):
        handle = reusable(run, index)
        assert handle
        assert (
            result_bytes(settings, project, handle)
            == client.get(base + f"/host/runs/{run.id}/files/{index}").content
        )
    drafts = base + "/trajectories/drafts"
    body = {"run_id": run.id, "index": 1, "expected_revision": 0}
    response = client.post(drafts + "/from-result", json=body)
    assert response.status_code == 200, response.text
    draft = response.json()
    assert draft["preview"]["frame_count"] == 3
    url = drafts + "/" + draft["id"]
    assert client.post(url + "/commit").status_code == 422
    assert (
        client.request("PUT", url + "/copy/topology?name=swap.pdb", content=b"swap").status_code
        == 409
    )
    assert client.delete(url).status_code == 200
    assert not client.get(base).json()["entries"]
    draft = client.post(drafts + "/from-result", json=body).json()
    response = client.post(drafts + "/" + draft["id"] + "/commit", json={"confirm_order": True})
    assert response.status_code == 200, response.text
    (entry,) = response.json()["entries"]
    assert entry["locked"] and entry["trajectory"]["frame_count"] == 3
    assert client.post(drafts + "/from-result", json=body).status_code == 409
    archive = export_archive(client, project, "paired")
    restored = import_archive(client, client.get(archive["artifact"]["download_url"]).content)[
        "project"
    ]
    assert (
        len(restored["entries"]) == 1 and restored["entries"][0]["trajectory"]["frame_count"] == 3
    )
    assert not client.post(base + "/history/undo", json={"expected_revision": 1}).json()["entries"]
