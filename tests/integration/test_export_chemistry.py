"""Working assignments in chemical exports, independent of the viewer."""

from pathlib import Path

import gemmi
from neistra_core.adapters.macromolecular import MmcifAdapter
from neistra_core.ligands.source_evidence import assess_connection_evidence
from rdkit import Chem

from tests.integration.test_direct_modeling_qualification import imported
from tests.integration.test_import_export import create_project
from tests.integration.test_ligand_edits import structure
from tests.integration.test_model_edits import edit
from tests.support.api_client import ApiClient


def test_water_xyz_recovers_charge_and_order_in_both_paths(client: ApiClient) -> None:
    project, entry = imported(client, "water.xyz")
    root = f"/api/v1/projects/{project['id']}"
    before = structure(client, project["id"], entry)
    path = f"{root}/entries/{entry}/exports"
    prompt = client.post(path, json={"format": "smiles"})
    assert prompt.status_code == 409 and "interpreted_chemistry" in prompt.text
    payload = {"format": "smiles", "acknowledge_losses": True}
    direct = client.post(path, json=payload)
    assert direct.status_code == 201, direct.text
    batch = client.post(
        f"{root}/exports",
        json={**payload, "scope": "visible", "mode": "separate", "operation_id": "export-water"},
    )
    assert batch.status_code == 201, batch.text
    assert batch.json()["reports"][0]["warnings"] == direct.json()["warnings"]
    data = client.get(direct.json()["artifact"]["download_url"]).content
    assert data == client.get(batch.json()["artifact"]["download_url"]).content
    assert Chem.MolToSmiles(Chem.MolFromSmiles(data.decode().split()[0])) == "O"
    assert structure(client, project["id"], entry) == before


def test_edited_mmcif_retains_real_graph_orders_and_coordination(client: ApiClient) -> None:
    fixture = Path(__file__).parents[1] / "fixtures/hydrogens/3tda-prepared.pdb"
    project = create_project(client)
    root = f"/api/v1/projects/{project['id']}"
    response = client.post(
        f"{root}/imports",
        data={"expected_revision": 0},
        files={"files": (fixture.name, fixture.read_bytes(), "chemical/x-pdb")},
    )
    project = response.json()["project"]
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
    path = f"{root}/entries/{entry}"
    current = structure(client, project["id"], entry)
    payload = {"format": "mmcif", "acknowledge_losses": True}
    direct = client.post(f"{path}/exports", json=payload)
    assert direct.status_code == 201, direct.text
    assert any(w["code"] == "interpreted_chemistry" for w in direct.json()["warnings"])
    data = client.get(direct.json()["artifact"]["download_url"]).content
    block = gemmi.cif.read_string(data.decode()).sole_block()
    conn = block.get_mmcif_category("_struct_conn.")
    edges = dict(zip(conn["id"], conn["pdbx_value_order"], strict=True))
    assert edges["bond135"] == "doub" and edges["bond111"] is None and edges["bond137"] == "sing"
    parsed = MmcifAdapter().parse(data, "edited.cif").structures[0]
    assert len(parsed.atoms) == len(current["atoms"]) and len(parsed.bonds) == len(current["bonds"])
    typed = assess_connection_evidence(parsed, data)
    serial = {a.id: a.source_index + 1 for a in parsed.atoms}
    assert len(typed.coordination) == 7
    assert {7417, 7470} in [
        {serial[b.atom_1_id], serial[b.atom_2_id]}
        for b in parsed.bonds
        if b.id in typed.coordination
    ]
    batch = client.post(
        f"{root}/exports",
        json={
            **payload,
            "scope": "selected",
            "entry_ids": [entry],
            "mode": "separate",
            "include_hydrogens": False,
            "operation_id": "export-selected-pn0",
        },
    )
    assert batch.status_code == 201, batch.text
    filtered = client.get(batch.json()["artifact"]["download_url"]).content
    heavy = MmcifAdapter().parse(filtered, "heavy.cif").structures[0]
    assert all(a.element != "H" for a in heavy.atoms)
    assert len(assess_connection_evidence(heavy, filtered).coordination) == 7
    assert structure(client, project["id"], entry) == current
    assert client.get(f"{path}/original").content == fixture.read_bytes()
