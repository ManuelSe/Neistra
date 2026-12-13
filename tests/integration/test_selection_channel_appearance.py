from __future__ import annotations

import io
import json
import zipfile
from copy import deepcopy
from pathlib import Path
from typing import Any

import pytest

from tests.integration.test_archive_roundtrip import archive_manifest, create_project
from tests.integration.test_protein_edits import edit
from tests.integration.test_viewer_state import selection
from tests.support.api_client import ApiClient

_PDB = Path(__file__).parents[1] / "fixtures/complex/1stp.pdb"


def load_complex(client: ApiClient) -> tuple[dict[str, Any], str, list[int], int]:
    project = create_project(client, "Streptavidin and biotin")
    response = client.post(
        f"/api/v1/projects/{project['id']}/imports",
        data={"expected_revision": project["revision"]},
        files=[("files", (_PDB.name, _PDB.read_bytes(), "chemical/x-pdb"))],
    )
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    entry = project["entries"][0]
    normalized = client.get(
        f"/api/v1/projects/{project['id']}/entries/{entry['id']}/structure"
    ).json()["structure"]
    residue_id = next(atom["residue_id"] for atom in normalized["atoms"] if atom["name"] == "CA")
    atom_ids = [atom["id"] for atom in normalized["atoms"] if atom["residue_id"] == residue_id]
    return project, entry["id"], atom_ids, residue_id


def change(
    client: ApiClient,
    project: dict[str, Any],
    target: dict[str, Any],
    channel: str,
    **changes: Any,
):
    return client.post(
        f"/api/v1/projects/{project['id']}/selection-channel-appearance",
        json={
            "expected_revision": project["revision"],
            "selection": target,
            "channel": channel,
            **changes,
        },
    )


def settings(project: dict[str, Any]) -> dict[str, Any]:
    return project["entries"][0]["viewer_settings"]


def test_channel_appearance_rechecks_revision_after_polymer_validation(
    client: ApiClient, monkeypatch: pytest.MonkeyPatch,
) -> None:
    from neistra_api.ligand_schemas import LigandDesignationCreate
    from neistra_api.ligand_service import LigandService
    from neistra_api.models import StructureEntry
    from neistra_api.selection_style_service import SelectionStyleService

    project, entry_id, atoms, _ = load_complex(client)
    validation = SelectionStyleService._validate_polymer_target

    def validate_then_publish_designation(
        service: SelectionStyleService, entry: StructureEntry, atom_ids: set[int],
    ) -> set[int]:
        residues = validation(service, entry, atom_ids)
        with client.app.state.session_factory() as other_session:
            published = LigandService(other_session, client.app.state.settings).designate(
                project["id"], entry_id, LigandDesignationCreate(
                    expected_revision=project["revision"],
                    expected_artifact_id=entry.current_artifact_id,
                    clear=True,
                ),
            )
        assert published.revision == project["revision"] + 1
        return residues

    monkeypatch.setattr(
        SelectionStyleService, "_validate_polymer_target", validate_then_publish_designation,
    )
    reply = change(client, project, selection(entry_id, *atoms), "polymer", visibility="hide")
    assert reply.status_code == 409, reply.text
    current = client.get(f"/api/v1/projects/{project['id']}").json()
    assert current["revision"] == project["revision"] + 1
    assert current["history"]["retained_commands"] == project["history"]["retained_commands"] + 1
    assert current["entries"][0]["ligand_designation"]["status"] == "cleared"
    assert settings(current) == settings(project)


def test_exact_channels_grouping_inheritance_and_undo(client: ApiClient) -> None:
    project, entry_id, atoms, residue = load_complex(client)
    path = f"/api/v1/projects/{project['id']}"
    original = client.get(f"{path}/entries/{entry_id}/original").content
    artifact = project["entries"][0]["current_artifact_id"]
    whole = selection(entry_id, *atoms)
    atom = selection(entry_id, atoms[0])
    color = {"color_by": "custom", "custom_color": "#F0a010"}
    local = {"visibility": "hide", "appearance": {"color": color, "opacity": 0.35}}

    before = client.get(path).json()
    assert change(client, project, atom, "polymer", **local).status_code == 422
    assert client.get(path).json() == before
    response = change(client, project, whole, "polymer", **local)
    assert response.status_code == 200, response.text
    qualified = response.json()
    assert qualified["revision"] == project["revision"] + 1
    polymer = settings(qualified)
    assert polymer["schema_version"] == 3
    assert polymer["selection_hidden_polymer_residues"] == [residue]
    assert polymer["selection_hidden_atoms"] == []
    assert polymer["selection_channel_colors"] == [{
        "channel": "polymer", "target_ids": [residue],
        "color_by": "custom", "custom_color": "#f0a010",
    }]
    assert polymer["selection_channel_opacities"] == [{
        "channel": "polymer", "target_ids": [residue], "opacity": 0.35,
    }]
    assert change(client, project, whole, "polymer", **local).status_code == 409
    persisted = client.get(path).json()
    no_op = change(client, qualified, whole, "polymer", **local).json()
    assert no_op == persisted

    applied = change(client, qualified, atom, "atomic", visibility="hide",
                     appearance={"opacity": 0.8}).json()
    both = settings(applied)
    assert both["selection_hidden_atoms"] == [atoms[0]]
    assert both["selection_hidden_polymer_residues"] == [residue]
    undone = client.post(
        f"{path}/history/undo", json={"expected_revision": applied["revision"]},
    ).json()
    assert settings(undone) == polymer
    restored = client.post(
        f"{path}/history/redo", json={"expected_revision": undone["revision"]},
    ).json()
    assert settings(restored) == both

    shown = change(client, restored, whole, "polymer", visibility="show").json()
    assert settings(shown) == {**both, "selection_hidden_polymer_residues": []}
    inherited = change(client, shown, whole, "polymer", appearance={"opacity": None}).json()
    assert settings(inherited)["selection_channel_colors"] == both["selection_channel_colors"]
    assert settings(inherited)["selection_channel_opacities"] == [{
        "channel": "atomic", "target_ids": [atoms[0]], "opacity": 0.8,
    }]
    reset = change(client, inherited, atom, "atomic", reset=True).json()
    assert settings(reset)["selection_hidden_atoms"] == []
    assert settings(reset)["selection_channel_colors"] == both["selection_channel_colors"]
    final = change(client, reset, whole, "polymer", reset=True).json()
    assert settings(final) == settings(project)
    assert final["entries"][0]["current_artifact_id"] == artifact
    assert client.get(f"{path}/entries/{entry_id}/original").content == original
    assert original == _PDB.read_bytes()


def test_mixed_entries_validate_atomically_and_share_one_undo(client: ApiClient) -> None:
    project, entry_id, atoms, residue = load_complex(client)
    path = f"/api/v1/projects/{project['id']}"
    duplicate = client.post(
        f"{path}/entries/{entry_id}/duplicate", json={"expected_revision": project["revision"]},
    )
    assert duplicate.status_code == 200, duplicate.text
    before = client.get(path).json()
    other_id = next(entry["id"] for entry in before["entries"] if entry["id"] != entry_id)
    target = selection(entry_id, *atoms)
    partial = {**target, "atoms": [*target["atoms"], *selection(other_id, atoms[0])["atoms"]]}
    response = change(client, before, partial, "polymer", visibility="hide")
    assert response.status_code == 422, response.text
    assert client.get(path).json() == before

    full = {**target, "atoms": [*target["atoms"], *selection(other_id, *atoms)["atoms"]]}
    response = change(client, before, full, "polymer", visibility="hide")
    assert response.status_code == 200, response.text
    changed = response.json()
    assert changed["revision"] == before["revision"] + 1
    assert len(changed["entries"]) == 2
    assert all(entry["viewer_settings"]["selection_hidden_polymer_residues"] == [residue]
               for entry in changed["entries"])
    undo = client.post(f"{path}/history/undo", json={"expected_revision": changed["revision"]})
    assert undo.status_code == 200, undo.text
    assert {entry["id"]: entry["viewer_settings"] for entry in undo.json()["entries"]} == {
        entry["id"]: entry["viewer_settings"] for entry in before["entries"]
    }


def test_residue_deletion_reconciles_local_scene_and_checkpoint_undo(client: ApiClient) -> None:
    project, entry_id, atoms, residue = load_complex(client)
    path = f"/api/v1/projects/{project['id']}"
    target = selection(entry_id, *atoms)
    styled = change(client, project, target, "polymer", visibility="hide",
                    appearance={"opacity": 0.6}).json()
    styled = change(client, styled, selection(entry_id, atoms[0]), "atomic",
                    appearance={"color": {"color_by": "chain"}}).json()
    scene_response = client.post(f"{path}/scenes", json={
        "expected_revision": styled["revision"], "name": "Local setting",
        "selection": target,
        "camera": {"position": [0, 0, 10], "target": [0, 0, 0], "up": [0, 1, 0], "radius": 10},
    })
    assert scene_response.status_code == 201, scene_response.text
    checkpoint_response = client.post(
        f"{path}/save", json={"expected_revision": scene_response.json()["revision"]},
    )
    assert checkpoint_response.status_code == 200, checkpoint_response.text
    checkpoint = checkpoint_response.json()
    deleted = edit(client, checkpoint, entry_id, {
        "operation": "protein.residue.delete", "residue_ids": [residue],
    })["project"]
    assert settings(deleted) == settings(project)
    assert deleted["scenes"][0]["entry_states"][0]["viewer_settings"] == settings(project)
    assert deleted["scenes"][0]["selection"]["atoms"] == []
    assert set(atoms).isdisjoint(deleted["entries"][0]["atom_ids"])
    assert deleted["has_uncheckpointed_changes"]

    undone_response = client.post(
        f"{path}/history/undo", json={"expected_revision": deleted["revision"]},
    )
    assert undone_response.status_code == 200, undone_response.text
    undone = undone_response.json()
    assert settings(undone) == settings(checkpoint)
    restored_scene = undone["scenes"][0]
    for field in ("id", "name", "camera", "selection", "entry_states"):
        assert restored_scene[field] == checkpoint["scenes"][0][field]
    assert set(atoms) <= set(undone["entries"][0]["atom_ids"])
    assert not undone["has_uncheckpointed_changes"]
    assert client.get(f"{path}/entries/{entry_id}/original").content == _PDB.read_bytes()


def test_inherited_channel_reset_after_pruning_keeps_checkpoint_and_redo(client: ApiClient) -> None:
    project, entry_id, atoms, residue_id = load_complex(client)
    path = f"/api/v1/projects/{project['id']}"
    normalized = client.get(f"{path}/entries/{entry_id}/structure").json()["structure"]
    next_residue = next(atom["residue_id"] for atom in normalized["atoms"]
                        if atom["name"] == "CA" and atom["residue_id"] != residue_id)
    following = [atom["id"] for atom in normalized["atoms"] if atom["residue_id"] == next_residue]
    last_id = normalized["atoms"][-1]["id"]
    styled = change(client, project, selection(entry_id, atoms[0], last_id), "atomic",
                    appearance={"color": {"color_by": "chain"}}).json()
    styled = change(client, styled, selection(entry_id, following[0]), "atomic",
                    appearance={"color": {"color_by": "residue"}}).json()
    deleted = edit(client, styled, entry_id, {
        "operation": "protein.residue.delete", "residue_ids": [residue_id],
    })["project"]
    saved = client.post(f"{path}/save", json={"expected_revision": deleted["revision"]}).json()
    restored = change(client, saved, selection(entry_id, following[1]), "atomic",
                      appearance={"opacity": 0.58}).json()
    before = client.post(f"{path}/history/undo", json={"expected_revision": restored["revision"]})
    assert before.status_code == 200, before.text
    project = client.get(path).json()
    assert project["revision"] == before.json()["revision"]
    assert project["history"]["can_redo"] and not project["has_uncheckpointed_changes"]
    reset = change(client, project, selection(entry_id, *following), "polymer", reset=True)
    assert reset.status_code == 200, reset.text
    assert reset.json() == project
    assert client.get(path).json() == project


@pytest.mark.parametrize("suffix", ["legacy", "neistra"])
def test_archive_uses_v4_for_scene_only_and_round_trips_original(
    client: ApiClient, suffix: str,
) -> None:
    project, entry_id, atoms, residue = load_complex(client)
    path = f"/api/v1/projects/{project['id']}"
    baseline = client.post(f"{path}/archive", json={"operation_id": "baseline"}).json()
    assert baseline["manifest_schema_version"] == 3
    baseline_bytes = client.get(baseline["artifact"]["download_url"]).content
    assert archive_manifest(baseline_bytes)["entries"][0]["viewer_settings"]["schema_version"] == 2
    styled = change(client, project, selection(entry_id, *atoms), "polymer", visibility="hide",
                    appearance={"opacity": 0.6}).json()
    saved = client.post(f"{path}/scenes", json={
        "expected_revision": styled["revision"], "name": "Local setting",
        "selection": selection(entry_id, *atoms),
        "camera": {"position": [0, 0, 10], "target": [0, 0, 0], "up": [0, 1, 0], "radius": 10},
    }).json()
    reset = change(client, saved, selection(entry_id, *atoms), "polymer", reset=True).json()
    assert settings(reset) == settings(project)
    exported_response = client.post(f"{path}/archive", json={
        "operation_id": "capture-new-scene", "filename_style": suffix,
    })
    assert exported_response.status_code == 201, exported_response.text
    assert exported_response.json()["manifest_schema_version"] == 4
    artifact = exported_response.json()["artifact"]
    expected_suffix = "neistra" if suffix == "neistra" else "molweave"
    assert artifact["filename"].endswith(f".{expected_suffix}.zip")
    payload = client.get(artifact["download_url"]).content
    manifest = archive_manifest(payload)
    assert manifest["schema_version"] == 4
    assert manifest["entries"][0]["viewer_settings"]["schema_version"] == 2
    scene_settings = manifest["scenes"][0]["entry_states"][0]["viewer_settings"]
    assert scene_settings["selection_hidden_polymer_residues"] == [residue]
    assert scene_settings == settings(styled)
    restored_response = client.post(
        "/api/v1/projects/import-archive", data={"operation_id": "restore-new-scene"},
        files={"file": (artifact["filename"], payload, "application/vnd.molweave.project+zip")},
    )
    assert restored_response.status_code == 201, restored_response.text
    restored = restored_response.json()["project"]
    restored_id = restored["entries"][0]["id"]
    assert restored_id != entry_id
    assert restored["scenes"][0]["entry_states"][0]["viewer_settings"] == scene_settings
    assert restored["history"]["retained_commands"] == 0
    original_path = f"/api/v1/projects/{restored['id']}/entries/{restored_id}/original"
    assert client.get(original_path).content == _PDB.read_bytes()


def test_archive_refuses_forged_old_schema_and_unowned_residue(client: ApiClient) -> None:
    project, entry_id, atoms, _ = load_complex(client)
    selected = selection(entry_id, *atoms)
    styled = change(client, project, selected, "polymer", visibility="hide").json()
    exported = client.post(
        f"/api/v1/projects/{styled['id']}/archive", json={"operation_id": "valid-local"},
    ).json()
    payload = client.get(exported["artifact"]["download_url"]).content
    baseline = client.get("/api/v1/projects").json()

    for forged_schema, expected in [
        (True, "invalid_archive_manifest"), (False, "invalid_archive_selection_representation"),
    ]:
        manifest = archive_manifest(payload)
        if forged_schema:
            manifest["schema_version"] = 3
        else:
            manifest["entries"][0]["viewer_settings"]["selection_hidden_polymer_residues"] = [99999]
        rebuilt = io.BytesIO()
        with (
            zipfile.ZipFile(io.BytesIO(payload)) as original,
            zipfile.ZipFile(rebuilt, "w") as edit,
        ):
            for name in original.namelist():
                edit.writestr(name, json.dumps(manifest) if name == "manifest.json"
                              else original.read(name))
        response = client.post(
            "/api/v1/projects/import-archive", data={"operation_id": "invalid-local"},
            files={"file": ("invalid.neistra.zip", rebuilt.getvalue(), "application/zip")},
        )
        assert response.status_code == 422, response.text
        assert response.json()["detail"]["code"] == expected
    assert client.get("/api/v1/projects").json() == baseline


def test_empty_v4_appearance_import_remains_exportable_as_v3(client: ApiClient) -> None:
    project, _, _, _ = load_complex(client)
    exported = client.post(f"/api/v1/projects/{project['id']}/archive", json={
        "operation_id": "empty-channel-source",
    }).json()
    payload = client.get(exported["artifact"]["download_url"]).content
    manifest = archive_manifest(payload)
    manifest["schema_version"] = 4
    manifest["entries"][0]["viewer_settings"].update(
        schema_version=3, selection_hidden_polymer_residues=[],
        selection_channel_colors=[], selection_channel_opacities=[],
    )
    rebuilt = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(payload)) as original, zipfile.ZipFile(rebuilt, "w") as copy:
        for name in original.namelist():
            content = json.dumps(manifest) if name == "manifest.json" else original.read(name)
            copy.writestr(name, content)
    imported = client.post(
        "/api/v1/projects/import-archive", data={"operation_id": "empty-import"},
        files={"file": ("empty.neistra.zip", rebuilt.getvalue(), "application/zip")},
    )
    assert imported.status_code == 201, imported.text
    restored = imported.json()["project"]
    assert settings(restored) == settings(project)
    again = client.post(f"/api/v1/projects/{restored['id']}/archive", json={
        "operation_id": "empty-channel-restored",
    }).json()
    assert again["manifest_schema_version"] == 3


def test_ordinary_update_preserves_channels_and_cannot_bypass_action(client: ApiClient) -> None:
    project, entry_id, atoms, _ = load_complex(client)
    selected = selection(entry_id, *atoms)
    styled = change(client, project, selected, "polymer", visibility="hide").json()
    path = f"/api/v1/projects/{styled['id']}/entries/{entry_id}/viewer-settings"
    draft = deepcopy(settings(styled))
    draft["selection_hidden_polymer_residues"] = []
    response = client.request("PUT", path, json={
        "expected_revision": styled["revision"], "settings": draft,
    })
    assert response.status_code == 422, response.text
    legacy = deepcopy(settings(project))
    legacy["components"]["solvent"] = False
    updated = client.request("PUT", path, json={
        "expected_revision": styled["revision"], "settings": legacy,
    }).json()
    assert settings(updated)["selection_hidden_polymer_residues"] == settings(styled)[
        "selection_hidden_polymer_residues"
    ]
    assert settings(updated)["components"]["solvent"] is False
