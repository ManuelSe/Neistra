"""Reviewed molecular inputs use the current artifact and preserve workspace identity."""

import hashlib
from typing import Any

import pytest
from neistra_api.host_snapshots import (
    EntryBinding,
    MolecularSnapshot,
    capture_molecular_snapshot,
)
from neistra_api.import_export import ArtifactIntegrityError
from neistra_api.models import Artifact, StructureEntry
from neistra_api.project_service import (
    EntryNotFoundError,
    InvalidProjectOperationError,
    RevisionConflictError,
)
from rdkit import Chem
from rdkit.Chem import rdDistGeom

from tests.integration.test_import_export import FIXTURES, create_project, upload
from tests.support.api_client import ApiClient


def capture(
    client: ApiClient,
    project: dict[str, Any],
    entry: dict[str, Any],
    ordinal: int = 0,
) -> MolecularSnapshot:
    with client.app.state.session_factory() as session:
        return capture_molecular_snapshot(
            session,
            client.app.state.settings,
            project_id=project["id"],
            expected_revision=project["revision"],
            binding=EntryBinding(entry_id=entry["id"], artifact_id=entry["current_artifact_id"]),
            role="candidates",
            ordinal=ordinal,
        )


def test_edited_snapshot_and_stale_bindings(client: ApiClient) -> None:
    project = upload(client, create_project(client)["id"], 0, ["ethanol.mol"]).json()["project"]
    initial = project["entries"][0]
    entry_id = initial["id"]
    response = client.post(
        f"/api/v1/projects/{project['id']}/entries/{entry_id}/ligand-edits",
        json={
            "expected_revision": project["revision"],
            "operation": "atom.delete",
            "atom_ids": [2],
        },
    )
    assert response.status_code == 200, response.text
    changed = response.json()["project"]
    entry = changed["entries"][0]
    with pytest.raises(RevisionConflictError):
        capture(client, project, initial)
    with pytest.raises(InvalidProjectOperationError, match="structure changed"):
        capture(client, changed, initial)
    with pytest.raises(EntryNotFoundError):
        capture(client, create_project(client), entry)
    result = capture(client, changed, entry)
    assert result.atom_ids == (1, 3)
    assert result.artifact_id == entry["current_artifact_id"]
    assert result.artifact_id != initial["current_artifact_id"]
    assert result.sha256 == hashlib.sha256(result.data).hexdigest()
    assert (
        result.original_sha256
        == hashlib.sha256((FIXTURES / "ethanol.mol").read_bytes()).hexdigest()
    )
    parsed = Chem.MolFromMolBlock(result.data.decode(), removeHs=False)
    assert [a.GetSymbol() for a in parsed.GetAtoms()] == ["C", "O"]
    assert parsed.GetNumBonds() == 0
    assert result == capture(client, changed, entry)
    root = f"/api/v1/projects/{project['id']}"
    assert client.get(root).json()["revision"] == changed["revision"]
    original = client.get(f"{root}/entries/{entry_id}/original")
    assert original.content == (FIXTURES / "ethanol.mol").read_bytes()
    with client.app.state.session_factory() as session:
        current = session.get(Artifact, result.artifact_id)
        assert current.sha256 == result.artifact_sha256
        current.sha256 = "0" * 64
        session.commit()
    with pytest.raises(ArtifactIntegrityError):
        capture(client, changed, entry)


def test_duplicate_titles_preserve_record_and_role_order(client: ApiClient) -> None:
    original = (FIXTURES / "molecules.sdf").read_bytes().replace(b"Carbonyl", b"Ethanol")
    response = client.post(
        f"/api/v1/projects/{create_project(client)['id']}/imports",
        data={"expected_revision": 0},
        files=[("files", ("sample.sdf", original, "chemical/x-mdl-sdfile"))],
    )
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    entries = {entry["id"]: entry for entry in project["entries"]}
    snapshots = [
        capture(client, project, entries[key], i)
        for i, key in enumerate(reversed(response.json()["imported_entry_ids"]))
    ]
    assert [s.original_record_index for s in snapshots] == [1, 0]
    assert [(s.role, s.ordinal) for s in snapshots] == [("candidates", 0), ("candidates", 1)]
    assert [len(s.atom_ids) for s in snapshots] == [2, 3]
    assert snapshots[0].original_sha256 == snapshots[1].original_sha256
    assert snapshots[0].artifact_sha256 != snapshots[1].artifact_sha256


def test_charge_stereo_and_coordinates(client: ApiClient) -> None:
    mol = Chem.AddHs(Chem.MolFromSmiles("[NH3+][C@@H](C)C(=O)[O-]"))
    assert rdDistGeom.EmbedMolecule(mol, randomSeed=17) == 0
    data = Chem.MolToMolBlock(mol).encode()
    response = client.post(
        f"/api/v1/projects/{create_project(client)['id']}/imports",
        data={"expected_revision": 0},
        files=[("files", ("chiral.mol", data, "chemical/x-mdl-molfile"))],
    )
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    snapshot = capture(client, project, project["entries"][0])
    parsed = Chem.MolFromMolBlock(snapshot.data.decode(), removeHs=False)
    assert Chem.MolToSmiles(parsed) == Chem.MolToSmiles(mol)
    assert [atom.GetFormalCharge() for atom in parsed.GetAtoms()] == [
        atom.GetFormalCharge() for atom in mol.GetAtoms()
    ]
    assert parsed.GetConformer().GetPositions() == pytest.approx(
        mol.GetConformer().GetPositions(), abs=0.000050001, rel=0
    )


def test_export_loss_and_ambiguous_conformers(client: ApiClient) -> None:
    response = upload(
        client, create_project(client)["id"], 0, ["water.xyz", "protein_models_altloc.pdb"]
    )
    project = response.json()["project"]
    entries = {entry["source_format"]: entry for entry in project["entries"]}
    water = capture(client, project, entries["xyz"])
    assert any(w.code == "interpreted_chemistry" and w.blocking for w in water.warnings)
    with pytest.raises(InvalidProjectOperationError, match="single conformer"):
        capture(client, project, entries["pdb"])


def test_missing_coordinates_and_inconsistent_mapping(client: ApiClient) -> None:
    response = client.post(
        f"/api/v1/projects/{create_project(client)['id']}/imports",
        data={"expected_revision": 0, "generate_3d": "false"},
        files=[("files", ("missing.smi", b"CCO ethanol\n", "chemical/x-daylight-smiles"))],
    )
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    entry = project["entries"][0]
    with pytest.raises(InvalidProjectOperationError, match="Generate coordinates"):
        capture(client, project, entry)
    with client.app.state.session_factory() as session:
        session.get(StructureEntry, entry["id"]).atom_ids = [10, 11, 12]
        session.commit()
    with pytest.raises(InvalidProjectOperationError, match="atom mapping"):
        capture(client, project, entry)


def test_workspace_pdb_rejects_ambiguous_atom_serials(client: ApiClient) -> None:
    name = "protein_editing.pdb"
    data = (FIXTURES / name).read_bytes().replace(b"ATOM      2 ", b"ATOM      1 ")
    response = client.post(
        f"/api/v1/projects/{create_project(client)['id']}/imports",
        data={"expected_revision": 0},
        files=[("files", (name, data, "chemical/x-pdb"))],
    )
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    entry = project["entries"][0]
    with (
        client.app.state.session_factory() as session,
        pytest.raises(InvalidProjectOperationError, match="Upload a file"),
    ):
        capture_molecular_snapshot(
            session,
            client.app.state.settings,
            project_id=project["id"],
            expected_revision=project["revision"],
            binding=EntryBinding(entry_id=entry["id"], artifact_id=entry["current_artifact_id"]),
            role="structure",
            ordinal=0,
            file_format="pdb",
        )
