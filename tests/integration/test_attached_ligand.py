"""The bound graph and exact attached role must survive project operations."""

from pathlib import Path

import pytest
from neistra_api.archive_service import ArchiveValidationError, read_project_archive

from tests.integration.test_archive_roundtrip import export_archive, import_archive
from tests.integration.test_assignment_archives import LIMITS
from tests.integration.test_ligand_archives import rewritten
from tests.integration.test_ligand_assignments import assign, history
from tests.integration.test_ligand_designation import candidates
from tests.support.api_client import ApiClient


def test_cysteine_adduct_assignment_history_and_restore(client: ApiClient) -> None:
    data = (Path(__file__).parents[1] / "fixtures/complex/6oim.cif").read_bytes()
    project = client.post("/api/v1/projects", json={"name": "Bound"}).json()
    root = f"/api/v1/projects/{project['id']}"
    response = client.post(
        f"{root}/imports", data={"expected_revision": 0, "generate_3d": "false"},
        files=[("files", ("6oim.cif", data, "chemical/x-mmcif"))],
    )
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    roles = candidates(client, project)["candidates"]
    index = next(i for i, role in enumerate(roles) if role["atom_ids"] == list(range(1366, 1407)))
    assigned = assign(client, project, "assign", index)
    role = assigned["entries"][0]["ligand_designation"]
    assert role["status"] == "resolved" and role["atom_ids"] == list(range(1366, 1407))
    undone = history(client, assigned, "undo")
    assert not undone["entries"][0]["ligand_assignments"]
    redone = history(client, undone, "redo")
    assert redone["entries"][0]["ligand_designation"] == role
    reply = export_archive(client, project["id"], "attached")
    assert reply["manifest_schema_version"] == 6
    archive = client.get(reply["artifact"]["download_url"]).content
    restored = import_archive(client, archive)["project"]
    entry = restored["entries"][0]
    copied = entry["ligand_designation"]
    assert copied["instance_id"] != role["instance_id"]
    assert copied["status"] == "resolved" and copied["atom_ids"] == role["atom_ids"]
    original = f"/api/v1/projects/{restored['id']}/entries/{entry['id']}/original"
    assert client.get(original).content == data
    downgraded = rewritten(archive, lambda manifest: manifest.update(schema_version=5))
    with pytest.raises(ArchiveValidationError, match="Attached ligand"):
        read_project_archive(downgraded, LIMITS)
