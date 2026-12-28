"""Paired results must survive pagination, review, undo and archive transfer."""

import hashlib
from dataclasses import asdict
from io import BytesIO
from zipfile import ZipFile

import pytest
from neistra_api.host_adapter import Payload
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_runs import path_for, save
from neistra_core.artifacts import LocalArtifactStore

from tests.integration.test_archive_roundtrip import export_archive, import_archive
from tests.integration.test_host_incorporation import _run
from tests.integration.test_import_export import FIXTURES
from tests.support.api_client import ApiClient


def _example(client: ApiClient, case: str = "normal") -> tuple[str, str]:
    flag = b"2D" if case == "depiction" else b"3D"
    poses = (
        (FIXTURES / "molecules.sdf")
        .read_bytes()
        .replace(b"  MolWeave", b"  MolWeave".ljust(20) + flag)
    )
    if flag == b"3D":
        poses = poses.replace(b"    0.0000 C ", b"    0.2000 C ")
    run = _run(client, poses)
    settings = client.app.state.settings
    data = (FIXTURES / "ligand_conect.pdb").read_bytes()
    if case == "models":
        data = (FIXTURES / "protein_models_altloc.pdb").read_bytes()
    other = data.replace(b"1.250", b"1.210")
    if case == "models":
        other = (FIXTURES / "ligand_conect.pdb").read_bytes()
    suffix = ".pdb"
    if case == "receptor_depiction":
        suffix = ".sdf"
        data = (FIXTURES / "ethanol.mol").read_bytes().replace(
            b"  MolWeave", b"  MolWeave".ljust(20) + b"2D"
        ) + b"$$$$\n"
    first, second = (hashlib.sha256(b).hexdigest() for b in (data, other))
    archive = BytesIO()
    with ZipFile(archive, "w") as z:
        z.writestr(first + suffix, data if case != "checksum" else other)
        z.writestr(second + ".pdb", other)
        if case == "unsafe":
            z.writestr("../outside", data)
    roles = [
        "source_id",
        "derived_id",
        "engine order within ligand",
        "SDF result key",
        "one-based pose record",
        "coordinate frame",
        "static or flexible",
        "states:zip member",
        "receptor state SHA-256",
        "unavailable association",
        "docking energy",
        "CNN affinity",
    ]
    fields = [
        "seed",
        "identity",
        "order",
        "port",
        "record",
        "frame",
        "policy",
        "member",
        "digest",
        "error",
        "score",
        "affinity",
    ]
    columns: list[Payload] = [dict(name=n, role=r) for n, r in zip(fields, roles, strict=True)]
    columns[2]["ranking"] = "ascending"
    columns[-2].update(unit="kcal/mol", ranking="ascending")
    columns[-1].update(ranking="descending")
    text = ",".join(fields) + "\n"
    policy = "static" if case == "static" else "flexible"
    if case == "static":
        second = first
    a = f"mol,p1,1,models,2,common,{policy},{first}{suffix},{first},,-1,8\n"
    b = f"mol,p2,2,models,1,common,{policy},{second}.pdb,{second},,-7,2\n"
    if case == "gap":
        b = b.replace(",p2,2,", ",p2,3,")
    if case == "role":
        a = a.replace("mol,", "receptor,")
    if case == "duplicate":
        b = b.replace(",p2,", ",p1,")
    if case == "record":
        b = b.replace("models,1", "models,2")
    if case == "mismatch":
        a = a.replace(first + ".pdb", second + ".pdb")
    if case == "frame":
        a = a.replace("common", "other")
    text += "mol,,,,,,,,,Score only,-7,\n" if case == "scores" else a + b

    def port(name: str, fmt: str, kind: str, **extra: object) -> Payload:
        return dict(
            name=name,
            result_path_key=name,
            semantics=dict(format=fmt, representation=kind, **extra),
        )

    run.snapshot["descriptor"] = {
        "outputs": [
            port("models", "sdf", "pose", unit="Å", receptor=policy, coordinate_frame="common"),
            port("manifest", "csv", "table", columns=columns),
            port("states", "zip", "artifact"),
        ],
        "inputs": [{"name": "input", "semantics": {"role": "ligand"}}],
    }
    binding = dict(upload_id="b" * 32, sha256="a" * 64, name="test.sdf")
    run.sources = [dict(input="input", ordinal=0, role="ligand", records=["mol"], **binding)]
    run.snapshot["inputs"] = {
        "input": [dict(item=dict(records=["mol"]), asset=dict(sha256="a" * 64))]
    }
    run.draft["inputs"] = {"input": [binding]}
    store = LocalArtifactStore(settings.data_dir / "host-results")
    for row, name, suffix, body in [
        (1, "manifest", ".csv", text.encode()),
        (2, "states", ".zip", archive.getvalue()),
    ]:
        run.rows[row].update(name=name, suffix=suffix, record=asdict(store.put_bytes(body)))
    run.fingerprint = _fingerprint(run.snapshot)
    save(path_for(settings, run.project_id, run.id), run)
    return run.project_id, f"/api/v1/projects/{run.project_id}/host/runs/{run.id}/files/1/poses"


@pytest.mark.parametrize("case", ["normal", "static"])
def test_exact_pose_preview_and_one_group(client: ApiClient, case: str) -> None:
    project, url = _example(client, case)
    best = client.get(url + "?best=true").json()
    assert best["rows"][0]["evidence"] == dict(
        id="mol", input="input", ordinal=0, entry_id=None, artifact_id=None
    )
    assert best["total"] == 1 and best["rows"][0]["record"] == 2
    assert client.get(url + "?rank_by=score&limit=1").json()["rows"][0]["ordinal"] == 2
    assert client.get(url + "?rank_by=affinity&limit=1").json()["rows"][0]["ordinal"] == 1
    preview = client.get(url + "/1")
    assert preview.status_code == 200, preview.text
    assert preview.json()["ligand_start"] == 2 and len(preview.json()["atoms"]) == 4
    base = f"/api/v1/projects/{project}"
    assert not client.get(base).json()["entries"]
    request = {"expected_revision": 0, "ordinals": [1, 2]}
    result = client.post(url, json=request)
    assert result.status_code == 200, result.text
    added = result.json()["project"]
    assert len(added["entries"]) == (3 if case == "static" else 4)
    assert len(added["groups"]) == 1 and added["revision"] == 1
    assert client.post(url, json=request).json()["project"]["revision"] == 1
    archive = export_archive(client, project, "paired")
    restored = import_archive(client, client.get(archive["artifact"]["download_url"]).content)[
        "project"
    ]
    runs = f"/api/v1/projects/{restored['id']}/host/runs"
    key = client.get(runs).json()[0]["id"]
    assert all(e["user_metadata"]["import"]["run_id"] == key for e in restored["entries"])
    restored_url = runs + "/" + key + "/files/1/poses"
    assert client.get(restored_url).json()["rows"][0]["evidence"] == best["rows"][0]["evidence"]
    assert client.get(restored_url + "/1").json() == preview.json()
    assert (
        client.post(restored_url, json=request).json()["project"]["revision"]
        == restored["revision"]
    )
    assert not client.post(base + "/history/undo", json={"expected_revision": 1}).json()["entries"]


@pytest.mark.parametrize(
    "case",
    [
        "models",
        "depiction",
        "receptor_depiction",
        "gap",
        "role",
        "record",
        "duplicate",
        "frame",
        "mismatch",
        "checksum",
        "unsafe",
        "scores",
    ],
)
def test_ambiguous_scene_remains_unavailable(client: ApiClient, case: str) -> None:
    project, url = _example(client, case)
    row = client.get(url + "?limit=1").json()["rows"][0]
    if case == "role":
        assert row["evidence"] is None
    assert row["warnings"] and not row["available"]
    assert client.get(url + "/1").status_code == 409
    assert client.post(url, json={"expected_revision": 0, "ordinals": [1]}).status_code == 409
    assert not client.get(f"/api/v1/projects/{project}").json()["entries"]
