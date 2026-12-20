"""Independent neutral derivative controls for the two ordinary edit routes."""

from typing import Any

import pytest

from tests.integration.test_archive_roundtrip import export_archive, import_archive
from tests.integration.test_ligand_assignments import history
from tests.integration.test_ligand_edits import structure
from tests.integration.test_ligand_property_lifecycle import (
    allocate,
    assigned_pn0,
    demand,
    read,
    source,
    worker,
)
from tests.integration.test_model_edits import edit
from tests.support.api_client import ApiClient

EXPECTED = {
    "molecular_weight": 437.543,
    "heavy_atom_count": 29,
    "heteroatom_count": 10,
    "carbon_count": 19,
    "formal_charge": 0,
    "hbd": 2,
    "hba": 7,
    "tpsa": 108.83,
    "calculated_logp": 2.6541,
    "molar_refractivity": 109.516,
    "rotatable_bond_count": 6,
    "ring_count": 3,
    "aromatic_ring_count": 2,
    "fraction_sp3": 7 / 19,
}


@pytest.mark.parametrize(
    "action",
    [
        {"operation": "atom.element", "element": "C"},
        {"operation": "fragment.attach", "fragment": "methyl"},
    ],
)
def test_pn0_stays_assigned_and_current(client: ApiClient, action: dict[str, Any]) -> None:
    project = assigned_pn0(client)
    initial = source(project)
    entry = initial["entry_id"]
    endpoint = f"/api/v1/projects/{project['id']}/entries/{entry}"
    original = client.get(f"{endpoint}/original").content
    response = edit(client, project, entry, [7494], action, hydrogen_policy="automatic")
    assert response.status_code == 200, response.text
    changed = response.json()["project"]
    current = source(changed)
    assert current["instance_id"] == initial["instance_id"]
    assert len(current["atom_ids"]) == 52
    graph = structure(client, changed["id"], entry)
    assert {
        b["id"] for b in graph["bonds"] if {b["atom_1_id"], b["atom_2_id"]} == {7470, 7417}
    } == {88}
    params = {"expected_artifact_id": current["source_artifact_id"]}
    cards = client.get(f"{endpoint}/ligand-candidates", params={**params, "view": "likely"}).json()
    card = next(c for c in cards["candidates"] if "PN0 503" in c["label"])
    assert card["formula"] == "C19H23N3O5S2", card
    drawing = client.get(
        f"{endpoint}/ligand-candidates/{card['candidate_key']}/depiction", params=params
    ).json()
    assert drawing["status"] == "ready" and drawing["input_hash"] == card["chemical_input_hash"]
    assert drawing["formula"] == card["formula"]
    assert drawing["provenance"] == "standalone_coordinated"
    assert demand(client, changed, allocate(client, changed)).status_code == 200
    assert worker(client).run_once()
    row = read(client, changed).json()["entries"][0]
    assert row["status"] == "ready", row
    report = row["report"]
    assert report["model_status"] == "qualified" and report["ccd_reference"] is None, report
    assert {v["descriptor_id"]: v["value"] for v in report["values"]} == pytest.approx(
        EXPECTED, rel=0, abs=1e-8
    )
    undone = history(client, changed, "undo")
    assert source(undone) == initial
    redone = history(client, undone, "redo")
    assert source(redone) == current
    assert client.get(f"{endpoint}/original").content == original
    archive = export_archive(client, redone["id"], "edited-ligand")
    reopened = import_archive(client, client.get(archive["artifact"]["download_url"]).content)[
        "project"
    ]
    assert source(reopened)["atom_ids"] == current["atom_ids"]
    assert structure(client, reopened["id"], source(reopened)["entry_id"]) == graph
