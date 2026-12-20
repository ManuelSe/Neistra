"""A charge choice is a historical decision even when the number stays the same."""

from tests.integration.test_archive_roundtrip import export_archive, import_archive
from tests.integration.test_ligand_assignments import history
from tests.integration.test_ligand_edits import structure
from tests.integration.test_model_edits import edit
from tests.integration.test_selection_edits import project_with_ligand, selection
from tests.support.api_client import ApiClient


def test_pin_preview_duplicate_archive_and_reset(client: ApiClient) -> None:
    project, entry_id = project_with_ligand(client)
    root = f"/api/v1/projects/{project['id']}"
    path = f"{root}/entries/{entry_id}"
    original = client.get(f"{path}/original").content
    key = "neistra_chemistry"
    initial = structure(client, project["id"], entry_id)
    assert initial["atoms"][0]["formal_charge"] == 0
    action = {"operation": "atom.charge.set", "charge": 0}
    preview = client.post(
        f"{path}/model-edits/preview",
        json={
            "expected_revision": project["revision"],
            "expected_artifact_id": project["entries"][0]["current_artifact_id"],
            "selection": selection(entry_id, [1]),
            "action": action,
        },
    )
    assert preview.status_code == 200, preview.text
    assert structure(client, project["id"], entry_id) == initial
    pinned = edit(client, project, entry_id, [1], action).json()["project"]
    assert edit(client, project, entry_id, [1], action).status_code == 409
    override = structure(client, project["id"], entry_id)["metadata"][key]
    assert override["charges"]["1"]["value"] == 0
    reverted = history(client, pinned, "undo")
    assert structure(client, project["id"], entry_id) == initial
    restored = history(client, reverted, "redo")
    duplicate = client.post(f"{path}/duplicate", json={"expected_revision": restored["revision"]})
    assert duplicate.status_code == 200
    archive = export_archive(client, project["id"], "chemistry-choices")
    assert archive["manifest_schema_version"] == 6
    reopened = import_archive(client, client.get(archive["artifact"]["download_url"]).content)[
        "project"
    ]
    first, second = (entry["id"] for entry in reopened["entries"])
    for entry in (first, second):
        assert structure(client, reopened["id"], entry)["metadata"][key] == override
        assert (
            client.get(f"/api/v1/projects/{reopened['id']}/entries/{entry}/original").content
            == original
        )
    reset = edit(
        client,
        reopened,
        first,
        [1],
        {
            "operation": "atom.charge.set",
            "charge": None,
            "automatic": True,
        },
    )
    assert reset.status_code == 200, reset.text
    assert key not in structure(client, reopened["id"], first)["metadata"]
    assert structure(client, reopened["id"], second)["metadata"][key] == override
