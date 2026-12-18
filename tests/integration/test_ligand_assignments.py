from __future__ import annotations

from typing import Any

import pytest
from rdkit import Chem

from tests.integration.test_ligand_designation import candidates, imported
from tests.integration.test_ligand_edits import edit
from tests.integration.test_ligand_property_lifecycle import read, source
from tests.support.api_client import ApiClient

Project = dict[str, Any]


def molecules(client: ApiClient, smiles: str) -> Project:
    molecule = Chem.MolFromSmiles(smiles)
    project = client.post("/api/v1/projects", json={"name": "Roles"}).json()
    result = client.post(
        f"/api/v1/projects/{project['id']}/imports",
        files=[
            (
                "files",
                ("roles.mol", Chem.MolToMolBlock(molecule).encode(), "chemical/x-mdl-molfile"),
            )
        ],
        data={"expected_revision": 0},
    )
    assert result.status_code == 201, result.text
    return dict(result.json()["project"])


def assign(
    client: ApiClient,
    project: Project,
    action: str,
    index: int | None = None,
    position: int | None = None,
    *,
    expected: int = 200,
) -> Project:
    entry = project["entries"][0]
    body = {
        "expected_revision": project["revision"],
        "expected_artifact_id": entry["current_artifact_id"],
        "action": action,
    }
    if position is not None:
        body["instance_id"] = entry["ligand_assignments"][position]["instance_id"]
    if index is not None:
        inventory = candidates(client, project)
        body.update(
            candidate_key=inventory["candidates"][index]["candidate_key"],
            expected_input_hash=inventory["input_hash"],
        )
    result = client.request(
        "PUT",
        f"/api/v1/projects/{project['id']}/entries/{entry['id']}/ligand-designation",
        json=body,
    )
    assert result.status_code == expected, result.text
    return dict(result.json())


def history(client: ApiClient, project: Project, action: str) -> Project:
    result = client.post(
        f"/api/v1/projects/{project['id']}/history/{action}",
        json={"expected_revision": project["revision"]},
    )
    assert result.status_code == 200, result.text
    return dict(result.json())


def test_order_active_fallback_off_page_roles_and_history(client: ApiClient) -> None:
    project = molecules(client, "CC.CN.CO.CCCl")
    for index in range(3):
        project = assign(client, project, "assign", index)
    entry = project["entries"][0]
    roles = entry["ligand_assignments"]
    assert [role["atom_ids"] for role in roles] == [[1, 2], [3, 4], [5, 6]]
    assert entry["ligand_designation"] == roles[2]
    path = f"/api/v1/projects/{project['id']}"
    result = client.get(
        f"{path}/entries/{entry['id']}/ligand-candidates",
        params={"limit": 1, "expected_artifact_id": entry["current_artifact_id"]},
    ).json()
    assert len(result["candidates"]) == 1
    assert [c["atom_ids"] for c in result["assigned_candidates"]] == [r["atom_ids"] for r in roles]
    assert result["designated_candidate"]["atom_ids"] == roles[2]["atom_ids"]
    assign(client, project, "assign", 0, expected=422)
    assign(client, project, "change", 1, 2, expected=422)
    old = source(project)
    project = assign(client, project, "activate", position=1)
    assert read(client, project).status_code == 200
    assert (
        client.post(
            f"{path}/ligand-properties/read", json={"entries": [old], "descriptor_ids": []}
        ).status_code
        == 409
    )
    saved = client.post(f"{path}/save", json={"expected_revision": project["revision"]}).json()
    changed = assign(client, saved, "change", 3, 0)
    assert changed["entries"][0]["ligand_designation"] == roles[1]
    assert changed["has_uncheckpointed_changes"]
    reverted = history(client, changed, "undo")
    assert not reverted["has_uncheckpointed_changes"]
    assert reverted["entries"][0]["ligand_assignments"] == roles
    changed = history(client, reverted, "redo")
    new_first = changed["entries"][0]["ligand_assignments"][0]
    assert new_first["atom_ids"] == [7, 8, 9]
    project = assign(client, changed, "remove", position=1)
    assert project["entries"][0]["ligand_designation"] == roles[2]
    project = assign(client, project, "remove", position=1)
    assert project["entries"][0]["ligand_designation"] == new_first
    project = assign(client, project, "remove", position=0)
    assert project["entries"][0]["ligand_designation"]["status"] == "cleared"
    assert client.get(path).json()["entries"][0]["ligand_assignments"] == []


def test_explicit_hydrogen_growth_preserves_instance_and_property_source(client: ApiClient) -> None:
    project = imported(client)
    entry = project["entries"][0]
    identity = entry["ligand_designation"]["instance_id"]
    path = f"/api/v1/projects/{project['id']}/entries/{entry['id']}"
    original = client.get(path + "/original").content

    def check(expected: list[int]) -> None:
        current = source(project)
        assert current["instance_id"] == identity
        assert current["atom_ids"] == expected
        assert (
            project["entries"][0]["ligand_designation"]["source_artifact_id"]
            == current["source_artifact_id"]
        )
        assert candidates(client, project)["designated_candidate"]["atom_ids"] == expected
        assert read(client, project).status_code == 200

    project = edit(client, project, entry["id"], {"operation": "hydrogen.add", "atom_ids": None})[
        "project"
    ]
    check(list(range(1, 10)))
    survivors = [1, 2, 3, 5, 6, 7, 8, 9]
    project = edit(client, project, entry["id"], {"operation": "atom.delete", "atom_ids": [4]})[
        "project"
    ]
    check(survivors)
    project = edit(
        client,
        project,
        entry["id"],
        {"operation": "atom.add", "element": "F", "coordinates": [-2.4, 0, 0]},
    )["project"]
    check(survivors)
    detached = project
    project = edit(
        client,
        project,
        entry["id"],
        {"operation": "bond.add", "atom_1_id": 1, "atom_2_id": 10, "order": 1},
    )["project"]
    check([*survivors, 10])
    project = history(client, project, "undo")
    check(survivors)
    assert (
        project["entries"][0]["ligand_assignments"] == detached["entries"][0]["ligand_assignments"]
    )
    project = history(client, project, "redo")
    check([*survivors, 10])
    project = client.get(f"/api/v1/projects/{project['id']}").json()
    check([*survivors, 10])
    assert client.get(path + "/original").content == original


@pytest.mark.parametrize("operation", ["merge", "split", "delete"])
def test_ambiguous_edits_never_claim_other_molecules(client: ApiClient, operation: str) -> None:
    project = molecules(client, "CC.CN.CO")
    for index in range(3):
        project = assign(client, project, "assign", index)
    project = assign(client, project, "activate", position=0)
    entry = project["entries"][0]
    roles = entry["ligand_assignments"]
    commands: dict[str, dict[str, Any]] = {
        "merge": {"operation": "bond.add", "atom_1_id": 2, "atom_2_id": 3, "order": 1},
        "split": {"operation": "bond.delete", "bond_id": 1},
        "delete": {"operation": "atom.delete", "atom_ids": [1, 2]},
    }
    project = edit(client, project, entry["id"], commands[operation])["project"]
    updated = project["entries"][0]["ligand_assignments"]
    assert updated[0]["status"] == "stale"
    assert updated[1]["status"] == ("stale" if operation == "merge" else "resolved")
    assert updated[2]["status"] == "resolved"
    assert updated[2]["atom_ids"] == roles[2]["atom_ids"]
    assert source(project)["instance_id"] == roles[2 if operation == "merge" else 1]["instance_id"]
    assert history(client, project, "undo")["entries"][0]["ligand_assignments"] == roles
