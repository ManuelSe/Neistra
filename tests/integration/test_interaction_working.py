"""Request fresh bound contacts across publication and history replay."""

from pathlib import Path
from typing import Any

import pytest

from tests.integration.test_import_export import create_project
from tests.integration.test_interactions import query
from tests.integration.test_ligand_assignments import history
from tests.integration.test_model_edits import edit
from tests.support.api_client import ApiClient


def test_edited_pn0_contacts_follow_undo_and_redo(client: ApiClient) -> None:
    path = Path(__file__).parents[1] / "fixtures/hydrogens/3tda-prepared.pdb"
    root = f"/api/v1/projects/{create_project(client)['id']}"
    response = client.post(
        f"{root}/imports",
        data={"expected_revision": 0, "generate_3d": "false"},
        files=[("files", (path.name, path.read_bytes(), "chemical/x-pdb"))],
    )
    assert response.status_code == 201, response.text
    project = client.get(root).json()
    entry = project["entries"][0]["id"]
    changed = edit(
        client,
        project,
        entry,
        [7494],
        {"operation": "atom.element", "element": "C"},
        hydrogen_policy="automatic",
    )
    assert changed.status_code == 200, changed.text
    project = changed.json()["project"]

    def check(p: dict[str, Any], edited: bool) -> None:
        response = client.post(f"{root}/interactions", json=query(p))
        assert response.status_code == 200, response.text
        report = response.json()
        assert report["inputs"] == query(p)["inputs"]
        assert (
            any(
                w["code"] == "working_ligand_chemistry" and 7451 in w["atom_ids"]
                for w in report["warnings"]
            )
            == edited
        )
        rows = {
            tuple(a["atom_id"] for a in r["participants"][0]): r
            for r in report["records"]
            if r["kind"] == "hydrogen_bond"
        }
        ser = rows[(7497, 7451)]
        assert ser["participants"][1][0]["atom_id"] == 4315  # SER A304 OG
        assert ser["geometry"]["distance"] == pytest.approx(2.0015, abs=0.0002)
        assert ser["geometry"]["donor_angle"] == pytest.approx(154.6514, abs=0.002)
        assert rows[(7498, 7475)]["geometry"]["distance"] == pytest.approx(2.3734, abs=0.0002)

    check(project, True)
    reverted = history(client, project, "undo")
    check(reverted, False)
    check(history(client, reverted, "redo"), True)
    assert client.get(f"{root}/entries/{entry}/original").content == path.read_bytes()
