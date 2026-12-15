"""Direct molecular commands require workspace inclusion independently of the browser."""

from typing import Any, cast

import pytest
from fastapi import Request
from neistra_api.import_export import ArtifactService
from neistra_api.models import Artifact
from neistra_api.project_service import ProjectService, RevisionConflictError

from tests.integration.test_import_export import create_project, upload
from tests.integration.test_interactions import imported, query
from tests.integration.test_selection_edits import edit
from tests.integration.test_viewer_state import selection, viewer_settings
from tests.support.api_client import ApiClient


def set_inclusion(
    client: ApiClient, project: dict[str, Any], entry_id: str, included: bool
) -> dict[str, Any]:
    response = client.post(
        f"/api/v1/projects/{project['id']}/entries/{entry_id}/visibility",
        json={"expected_revision": project["revision"], "value": included},
    )
    assert response.status_code == 200, response.text
    return cast(dict[str, Any], response.json())


def test_exclusion_blocks_direct_molecular_work_before_artifact_access(
    client: ApiClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    project = imported(client)
    first, second = [entry["id"] for entry in project["entries"]]
    project = set_inclusion(client, project, second, False)
    path = f"/api/v1/projects/{project['id']}"
    row = f"{path}/entries/{second}"
    snapshot = client.get(path).json()
    revision = {"expected_revision": project["revision"]}
    excluded = selection(second, 1, 2)
    mixed = [selection(entry_id, 1)["atoms"][0] for entry_id in sorted([first, second])]

    def unexpected_read(self: ArtifactService, artifact_id: str) -> tuple[Artifact, bytes]:
        raise AssertionError(f"Read a molecular artifact for an excluded target: {artifact_id}")

    with monkeypatch.context() as patch:
        patch.setattr(ArtifactService, "read", unexpected_read)
        attempts = [
            client.get(f"{row}/structure"),
            client.get(
                f"/api/v1/artifacts/{project['entries'][1]['current_artifact_id']}",
                params={"project_id": project["id"], "entry_id": second},
            ),
            client.post(f"{path}/contacts", json={"entry_id": second, "cutoff": 3}),
            client.post(f"{path}/interactions", json=query(project)),
            client.request(
                "PUT", f"{row}/viewer-settings", json={**revision, "settings": viewer_settings()}
            ),
            client.post(
                f"{path}/selection-representations",
                json={**revision, "action": "apply", "style": "cartoon", "selection": excluded},
            ),
            client.post(
                f"{path}/selection-atom-visibility",
                json={**revision, "selection": {"atoms": mixed}, "action": "hide"},
            ),
            client.post(
                f"{path}/measurements",
                json={**revision, "name": "AB", "kind": "distance", "atom_references": mixed},
            ),
            client.post(
                f"{path}/selections",
                json={**revision, "name": "Excluded selection", "selection": excluded},
            ),
            client.post(
                f"{row}/transform",
                json={**revision, "entry_id": second, "scope": "structure"},
            ),
            client.post(
                f"{path}/superpositions",
                json={
                    **revision,
                    "moving_entry_id": first,
                    "reference_entry_id": second,
                    "mode": "backbone",
                },
            ),
            edit(client, project, second, [1], {"operation": "hydrogens.prepare"}),
        ]
    for response in attempts:
        assert response.status_code == 422, response.text
        assert "Include" in response.json()["detail"]["message"], response.text
    assert client.get(path).json() == snapshot
    assert client.get(f"{path}/entries/{first}/structure").status_code == 200
    project = set_inclusion(client, project, second, True)
    assert client.get(f"{row}/structure").status_code == 200
    artifact_id = project["entries"][1]["current_artifact_id"]
    identity = {"project_id": project["id"], "entry_id": second}
    assert client.get(f"/api/v1/artifacts/{artifact_id}", params=identity).status_code == 200
    assert client.get("/api/v1/artifacts/stale", params=identity).status_code == 409
    assert (
        client.get(f"/api/v1/artifacts/{artifact_id}", params={"entry_id": second}).status_code
        == 422
    )
    assert (
        project["entries"][1]["current_artifact_id"]
        == snapshot["entries"][1]["current_artifact_id"]
    )


def test_explicit_project_exports_and_management_remain_available(client: ApiClient) -> None:
    project = imported(client)
    first, second = [entry["id"] for entry in project["entries"]]
    path = f"/api/v1/projects/{project['id']}"
    row = f"{path}/entries/{second}"
    original = client.get(f"{row}/original").content
    project = set_inclusion(client, project, second, False)
    result = client.patch(row, json={"expected_revision": project["revision"], "name": "Other"})
    assert result.status_code == 200, result.text
    assert client.get(f"{row}/original").content == original
    for scope, expected in (("visible", [first]), ("selected", [second]), ("all", [first, second])):
        exported = client.post(
            f"{path}/exports",
            json={
                "scope": scope,
                "entry_ids": [second] if scope == "selected" else [],
                "format": "sdf",
                "operation_id": scope,
                "acknowledge_losses": True,
            },
        )
        assert exported.status_code == 201, exported.text
        assert {report["entry_id"] for report in exported.json()["reports"]} == set(expected)
    project = set_inclusion(client, result.json(), first, False)
    empty = client.post(
        f"{path}/exports", json={"scope": "visible", "format": "sdf", "operation_id": "none"}
    )
    assert empty.status_code == 422
    assert empty.json()["detail"]["code"] == "empty_export_scope"
    assert client.get(f"{row}/structure").status_code == 422
    assert client.get(f"{path}/entries/{first}/structure").status_code == 422


def test_exclude_reinclude_during_preparation_invalidates_pending_writer(client: ApiClient) -> None:
    project = imported(client)
    entry_id = project["entries"][0]["id"]
    with client.app.state.session_factory() as session:
        service = ProjectService(session)
        # Retain a stale identity map, as when preflight overlaps another writer.
        old = service._project(project["id"])
        entry = service._entry(old, entry_id)
        excluded = set_inclusion(client, project, entry_id, False)
        restored = set_inclusion(client, excluded, entry_id, True)
        assert entry.visible
        before = client.get(f"/api/v1/projects/{project['id']}").json()
        with pytest.raises(RevisionConflictError) as caught:
            service.update_selection_representations(
                old.id, old.revision, selection(entry_id, 1)["atoms"], action="apply", style="stick"
            )
        assert caught.value.current_revision == restored["revision"]
    current = client.get(f"/api/v1/projects/{project['id']}").json()
    assert current["revision"] == restored["revision"]
    assert current == before


@pytest.mark.parametrize("action", ["undo", "redo"])
def test_stale_history_request_cannot_reinclude_an_entry(client: ApiClient, action: str) -> None:
    project = imported(client)
    entry_id = project["entries"][0]["id"]
    path = f"/api/v1/projects/{project['id']}"
    if action == "redo":
        project = set_inclusion(client, project, entry_id, False)
        project = set_inclusion(client, project, entry_id, True)
    with client.app.state.session_factory() as session:
        service = ProjectService(session)
        # Hold both project and entries across the intervening writer's commit.
        old = service._project(project["id"])
        entry = service._entry(old, entry_id)
        if action == "undo":
            set_inclusion(client, project, entry_id, False)
        else:
            undone = client.post(
                f"{path}/history/undo", json={"expected_revision": project["revision"]}
            )
            assert undone.status_code == 200, undone.text
        before = client.get(path).json()
        assert entry.visible and not before["entries"][0]["visible"]
        assert before["history"][f"can_{action}"]
        replay = service.undo if action == "undo" else service.redo
        with pytest.raises(RevisionConflictError) as caught:
            replay(old.id, old.revision)
        assert caught.value.current_revision == before["revision"]
    assert client.get(path).json() == before
    # A fresh explicit command may still restore the entry.
    result = client.post(f"{path}/history/{action}", json={"expected_revision": before["revision"]})
    assert result.status_code == 200, result.text
    assert result.json()["entries"][0]["visible"]


def test_unpublished_interactions_retire_across_reinclusion(
    client: ApiClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    project = imported(client)
    entry_id = project["entries"][0]["id"]
    changed = False

    async def exclude_after_admission(request: Request) -> bool:
        nonlocal changed
        if not changed:
            with client.app.state.session_factory() as session:
                projects = ProjectService(session)
                updated = projects.set_entry_value(
                    project["id"], entry_id, project["revision"], "visible", False
                )
                projects.undo(project["id"], updated.revision)
            changed = True
        return False

    monkeypatch.setattr(Request, "is_disconnected", exclude_after_admission)
    result = client.post(f"/api/v1/projects/{project['id']}/interactions", json=query(project))
    assert changed
    assert result.status_code == 409, result.text
    assert result.json()["detail"]["code"] == "stale_interaction_input"


def test_hydrogen_display_mask_preserves_chemical_inputs(client: ApiClient) -> None:
    project = create_project(client)
    imported_water = upload(client, project["id"], 0, ["water.xyz"]).json()["project"]
    entry = imported_water["entries"][0]
    path = f"/api/v1/projects/{project['id']}"
    row = f"{path}/entries/{entry['id']}"
    before = client.get(f"{row}/structure").json()
    hidden = client.request(
        "PUT",
        f"{row}/viewer-settings",
        json={"expected_revision": imported_water["revision"], "settings": viewer_settings()},
    )
    assert hidden.status_code == 200, hidden.text
    state = hidden.json()["entries"][0]
    assert state["visible"] and not state["viewer_settings"]["components"]["hydrogens"]
    assert client.get(f"{row}/structure").json() == before
    atoms = before["structure"]["atoms"]
    assert [atom["element"] for atom in atoms].count("H") == 2
    contacts = client.post(f"{path}/contacts", json={"entry_id": entry["id"], "cutoff": 2})
    assert contacts.status_code == 200, contacts.text
    observed = {
        row[endpoint]["atom_id"] for row in contacts.json() for endpoint in ("atom_1", "atom_2")
    }
    # The O-H bonds are excluded from contact search, leaving the H-H pair.
    assert observed == {atom["id"] for atom in atoms if atom["element"] == "H"}
