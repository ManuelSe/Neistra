"""Exercise installed plan-only network editors through the Neistra review API."""

import hashlib
import io
import json
from unittest.mock import patch
from zipfile import ZipFile

from neistra_api import host_editors, host_run_api
from neistra_api.database import Base
from neistra_api.host_adapter import HostEnvironment, Payload
from neistra_api.host_api import _tool
from neistra_api.host_catalog import HostCatalogCache
from neistra_api.host_runs import path_for, read
from neistra_api.main import create_app
from neistra_api.settings import Settings
from rdkit import Chem
from rdkit.Chem import rdDistGeom, rdMolAlign

from tests.integration.test_import_export import create_project
from tests.support.api_client import ApiClient
from tests.support.host_qualification_run import main, run


def _poses() -> bytes:
    blocks = []
    first = None
    for i, smiles in enumerate(("Cc1ccccc1", "Cc1ccc(C)cc1"), 1):
        mol = Chem.AddHs(Chem.MolFromSmiles(smiles))
        assert rdDistGeom.EmbedMolecule(mol, randomSeed=41) == 0
        if first is None:
            first = mol
        else:
            ring = [(j if j < 5 else j + 1, j) for j in range(1, 7)]
            assert rdMolAlign.AlignMol(mol, first, atomMap=ring) < 0.2
        mol.SetProp("_Name", f"ligand-{i}")
        blocks.append(Chem.MolToMolBlock(mol) + "$$$$\n")
    return "".join(blocks).encode()


def qualify(env: HostEnvironment, tool: Payload) -> None:
    public = _tool(tool)
    assert not any(public["blockers"].values()) and not public["settings"]
    root = env.root / "client"
    root.mkdir(mode=0o700, exist_ok=True)
    settings = Settings(data_dir=root, database_url=f"sqlite:///{root}/net.db")
    app = create_app(settings)
    Base.metadata.create_all(app.state.engine)
    client = ApiClient(app)
    project = create_project(client)["id"]
    base = f"/api/v1/projects/{project}/host"
    inputs = {}
    for role, name, data in (
        (
            "receptor",
            "structure.pdb",
            b"ATOM      1  CA  ALA A   1      17.000  17.000"
            b"  17.000  1.00  0.00           C  \nEND\n",
        ),
        ("ligands", "poses.sdf", _poses()),
    ):
        upload = client.post(
            f"{base}/uploads?name={name}",
            headers={"Content-Type": "application/octet-stream"},
            content=data,
        )
        assert upload.status_code == 201, upload.text
        inputs[role] = [upload.json()]
    draft = dict(
        expected_revision=0,
        tool_id=tool["id"],
        catalog_digest=HostCatalogCache().discover(env).digest,
        descriptor_fingerprint=tool["descriptor_fingerprint"],
        settings={"operation_mode": "plan"},
        inputs=inputs,
    )

    def post(path: str, body: Payload, status: int = 200) -> Payload:
        result = client.post(base + path, json=body)
        assert result.status_code == status, (path, result.status_code, result.text[:300])
        value = result.json()
        assert isinstance(value, dict)
        return value

    with (
        patch.object(host_run_api, "_active", return_value=env),
        patch.object(host_editors, "_active", return_value=env),
    ):
        opened = post("/editors", draft, 201)
        route = "/editors/" + opened["id"]
        state = opened["state"]
        assert [node["record"] for node in state["nodes"]] == [1, 2]
        assert len(state["edges"]) == 1
        assert state["selected"] == [state["edges"][0]["id"]]
        for role in inputs:
            assert state[role] == inputs[role][0]["sha256"]
        post(route, dict(action="update", revision=0, state={**state, "selected": []}))
        post(route, dict(action="save", revision=1), 409)
        assert post(route, dict(action="resume", revision=1))["dirty"]
        post(route, dict(action="update", revision=1, state=state))
        saved = post(route, dict(action="save", revision=2))
        assert saved["saved"] and saved["revision"] == 3
        proof = dict(draft, editor_id=opened["id"], editor_revision=3)
        post("/reviews", {**proof, "editor_revision": 2}, 409)
        receipt = post("/reviews", proof, 201)
    record = read(path_for(settings, project, receipt["id"]))
    app.state.engine.dispose()
    selection = receipt["effective"]["portable_network"]
    assert selection["edges"] == state["selected"]
    print(state["protocol"], selection)
    assets = run(
        env, dict(review=record.review, fingerprint=record.fingerprint, snapshot=record.snapshot)
    )
    data = assets["network_bundle"]
    assert hashlib.sha256(data).hexdigest() == selection["bundle_sha256"]
    with ZipFile(io.BytesIO(data)) as bundle:
        network = json.loads(bundle.read("network/ligand_network.json"))
        assert [edge["edge_id"] for edge in network["edges"]] == state["selected"]
        assert [node["ligand_id"] for node in network["nodes"]] == [
            node["id"] for node in state["nodes"]
        ]
    print("Verified plan, editor scope and published network")


if __name__ == "__main__":
    main(qualify, "fep/openfe-rbfe-septop", "fep/rbfe")
