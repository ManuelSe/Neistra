"""Exercise installed plan-only network editors through the Neistra review API."""

import hashlib
import io
import json
import time
from unittest.mock import patch
from zipfile import ZipFile

from neistra_api import host_editors, host_run_api
from neistra_api.database import Base
from neistra_api.host_adapter import HostEnvironment, HostSession, Payload
from neistra_api.host_api import _tool
from neistra_api.host_catalog import HostCatalogCache
from neistra_api.host_monitor import poll
from neistra_api.host_reuse import reusable
from neistra_api.host_runs import path_for, read, save
from neistra_api.main import create_app
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore
from rdkit import Chem
from rdkit.Chem import rdDistGeom, rdMolAlign

from tests.integration.test_import_export import create_project
from tests.support.api_client import ApiClient
from tests.support.host_classifier_qualification import _submit
from tests.support.host_qualification_run import main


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
    assert not any(public["blockers"].values())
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
    if public["settings"]:
        (provider,) = receipt["producer_settings"]
        print(
            "Provider",
            provider["engine_version"],
            len(provider["fields"]),
            len(provider["schedules"]),
        )
        assert provider["engine_version"] == "1.13.0"
    record = read(path_for(settings, project, receipt["id"]))
    selection = receipt["effective"]["portable_network"]
    assert selection["edges"] == state["selected"]
    print(state["protocol"], selection)
    assert receipt["effective"]["operation_mode"] == "plan"
    assert not any(w.get("blocking") for w in receipt["warnings"]), receipt["warnings"]
    store = LocalArtifactStore(root / "host-results")
    with HostSession(env) as host:
        job = _submit(host, dict(review=record.review, fingerprint=record.fingerprint))
    with HostSession(env) as host:
        deadline = time.monotonic() + 180
        while time.monotonic() < deadline:
            result = poll(host, job, record.snapshot, store, remaining_bytes=16 * 1024**2)
            if result["status"] not in ("PENDING", "RUNNING"):
                break
            time.sleep(1)
        else:
            host.request("cancel", {"job": job})
            raise TimeoutError(job)
    assert result["status"] == "COMPLETED" and result["complete"] and not result["error"], result
    record = record.model_copy(update=dict(job=job, **result))
    save(path_for(settings, project, record.id), record)
    index = next(i for i, r in enumerate(record.rows) if r["name"] == "network_bundle")
    data = store.read_bytes(record.rows[index]["record"]["relative_path"])
    assert hashlib.sha256(data).hexdigest() == selection["bundle_sha256"]
    with ZipFile(io.BytesIO(data)) as bundle:
        network = json.loads(bundle.read("network/ligand_network.json"))
        assert [edge["edge_id"] for edge in network["edges"]] == state["selected"]
        assert [node["ligand_id"] for node in network["nodes"]] == [
            node["id"] for node in state["nodes"]
        ]
    print("Verified plan, editor scope and published network")
    if tool["spec"].get("retained_inputs"):
        item = reusable(record, index)
        assert item and item.sha256 == selection["bundle_sha256"]
        sampling = dict(
            draft, inputs={"network": [item.model_dump()]}, settings={"operation_mode": "run"}
        )
        with (
            patch.object(host_run_api, "_active", return_value=env),
            patch.object(host_editors, "_active", return_value=env),
        ):
            post("/editors", dict(sampling, inputs={"network": inputs["ligands"]}), 409)
            checked = post("/editors", sampling, 201)
            assert checked["state"]["frozen"] and checked["state"]["network"] == item.sha256
            assert checked["state"]["selected"] == selection["edges"]
            path = "/editors/" + checked["id"]
            post(path, dict(action="save", revision=0))
            defaults = post(
                "/reviews", dict(sampling, editor_id=checked["id"], editor_revision=1), 201
            )
            assert defaults["producer_review"]
            post(path, dict(action="cancel", revision=1))
            amended = dict(
                sampling,
                settings_review_id=defaults["id"],
                settings={"operation_mode": "run", "settings_overrides": {"protocol_repeats": 2}},
            )
            updated = post("/editors", amended, 201)
            path = "/editors/" + updated["id"]
            post(path, dict(action="save", revision=0))
            check = post("/reviews", dict(amended, editor_id=updated["id"], editor_revision=1), 201)
            assert check["effective"]["portable_network"]["bundle_sha256"] == item.sha256
            (spec,) = check["producer_settings"]
            assert next(f["value"] for f in spec["fields"] if f["path"] == "protocol_repeats") == 2
            assert not any(w.get("blocking") for w in check["warnings"]), check["warnings"]
            print("Verified frozen network and re-reviewed overrides, no sampling")
    app.state.engine.dispose()


if __name__ == "__main__":
    main(qualify, "fep/openfe-rbfe-septop", "fep/rbfe")
