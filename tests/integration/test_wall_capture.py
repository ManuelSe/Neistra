from __future__ import annotations

from typing import Any

from tests.integration.test_ligand_edits import edit
from tests.integration.test_pocket_surfaces import definition, fixture, history
from tests.integration.test_surface_objects import change, create, objects
from tests.support.api_client import ApiClient


def test_lining_validates_receptor_and_complete_capture_then_retires_on_atom_loss(
    client: ApiClient,
) -> None:
    project, receptor, ligand = fixture(client)
    owner = receptor["id"]
    seed = ligand["id"]

    def wall(entry: str, *ids: int) -> dict[str, Any]:
        source = definition(*[(entry, atom) for atom in ids])
        return {"kind": "pocket", **source, "profile": "pocket-v2"}

    full = wall(seed, *ligand["atom_ids"])
    for target, source in (
        (seed, full),
        (owner, wall(seed, 1)),
        (owner, wall(owner, 1)),
    ):
        result = create(client, project, {"entry_id": target, "source": source})
        assert result.status_code == 422, result.text
    created = create(client, project, {"entry_id": owner, "source": full})
    assert created.status_code == 200, created.text
    project = created.json()
    obj, = objects(project, owner)
    assert obj["source"] == full
    rejected = change(client, project, owner, obj["id"], source=wall(seed, 1))
    assert rejected.status_code == 422
    legacy = {k: v for k, v in full.items() if k != "profile"}
    assert change(client, project, owner, obj["id"], source=legacy).status_code == 422
    resized = change(client, project, owner, obj["id"], source={**full, "radius": 6.5})
    assert resized.status_code == 200, resized.text
    project = resized.json()
    before = objects(project, owner)
    assert before[0]["source"] == {**full, "radius": 6.5}
    project = edit(client, project, seed, {"operation": "atom.delete", "atom_ids": [3]})["project"]
    assert objects(project, owner) == []
    project = history(client, project, "undo")
    assert objects(project, owner) == before
    project = history(client, project, "redo")
    assert objects(project, owner) == []


def test_corrupt_seed_or_receptor_never_publishes_a_lining(client: ApiClient) -> None:
    from neistra_api.models import Artifact

    project, receptor, ligand = fixture(client)
    source = {
        **definition(*[(ligand["id"], atom) for atom in ligand["atom_ids"]]),
        "profile": "pocket-v2",
        "kind": "pocket",
    }
    path = f"/api/v1/projects/{project['id']}"
    before = client.get(path).json()
    for entry in (receptor, ligand):
        with client.app.state.session_factory() as session:
            artifact = session.get(Artifact, entry["current_artifact_id"])
            assert artifact is not None
            file = client.app.state.settings.data_dir / artifact.relative_path
        contents = file.read_bytes()
        try:
            file.write_bytes(contents + b" ")
            response = create(client, project, {"entry_id": receptor["id"], "source": source})
            assert response.status_code == 409, response.text
        finally:
            file.write_bytes(contents)
        assert client.get(path).json() == before


def test_pocket_seed_boundaries_use_current_molecules_included_only(client: ApiClient) -> None:
    from tests.integration.test_ligand_assignments import assign, molecules

    project = molecules(client, "CC.CO")
    project = assign(client, project, "assign", 0)
    entry = project["entries"][0]
    root = f"/api/v1/projects/{project['id']}/entries/{entry['id']}"
    url = f"{root}/pocket-seeds"
    params = {"expected_artifact_id": entry["current_artifact_id"]}
    page = client.get(url, params=params)
    assert page.status_code == 200, page.text
    data = page.json()
    assert data["entry_id"] == entry["id"]
    assert data["artifact_id"] == entry["current_artifact_id"]
    assert [item["atom_ids"] for item in data["candidates"]] == [[1, 2], [3, 4]]
    assert client.get(url, params={"expected_artifact_id": "obsolete"}).status_code == 409
    hidden = client.post(
        f"{root}/visibility", json={"expected_revision": project["revision"], "value": False},
    )
    assert hidden.status_code == 200
    assert client.get(url, params=params).status_code == 422
