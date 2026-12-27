"""Exercise the publication boundary independently of correspondence and the viewer."""

from __future__ import annotations

import hashlib
from copy import deepcopy
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from neistra_api.alignment_publication import PreparedMobile, publish_alignment
from neistra_api.edit_artifacts import StagedArtifact
from neistra_api.main import create_app
from neistra_api.models import CommandRecord, StructureEntry
from neistra_api.project_service import InvalidProjectOperationError, RevisionConflictError
from neistra_api.schemas import ProjectRead
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.transforms import apply_rigid_transform
from sqlalchemy import select

from tests.integration.test_archive_roundtrip import export_archive, import_archive
from tests.integration.test_coordinate_commands import (
    FIXTURES,
    _artifact_command_counts,
    _import,
    _project,
    _structure,
)
from tests.support.api_client import ApiClient


def _workspace(
    client: ApiClient,
    *filenames: str,
) -> tuple[dict[str, Any], list[PreparedMobile]]:
    imported = _import(
        client,
        _project(client)["id"],
        0,
        "protein_editing.pdb",
        *(filenames or ("protein_models_altloc.pdb", "protein_editing.pdb")),
    )
    project = imported["project"]
    entries = {e["id"]: e for e in project["entries"]}
    project["entries"] = [entries[key] for key in imported["imported_entry_ids"]]
    prepared = []
    for i, source in enumerate(project["entries"][1:], start=1):
        before = NormalizedStructureV1.model_validate(
            _structure(client, project["id"], source["id"])
        )
        rotation = [[0, -1, 0], [1, 0, 0], [0, 0, 1]]
        translation = [2 * i, -1, 0.25]
        after = apply_rigid_transform(before, source["atom_ids"], rotation, translation)
        raw = after.to_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        directory = client.app.state.settings.data_dir
        output = directory / f"mobile-{i}.json"
        output.write_bytes(raw)
        relative = Path("artifacts", "sha256", digest[:2], digest)
        staged = StagedArtifact(output, directory / relative, str(relative), len(raw), digest)
        prepared.append(
            PreparedMobile(
                source["id"],
                source["current_artifact_id"],
                before,
                after,
                staged,
                {
                    "method": "manual",
                    "rotation": rotation,
                    "translation": translation,
                    "pairs": [[1, 1], [2, 2], [4, 4]],
                    "retained": 3,
                },
            )
        )
    return project, prepared


def _publish(
    client: ApiClient,
    project: dict[str, Any],
    mobiles: list[PreparedMobile],
    copies: bool = False,
) -> ProjectRead:
    reference = project["entries"][0]
    return publish_alignment(
        client.app.state.session_factory,
        client.app.state.settings,
        project_id=project["id"],
        expected_revision=project["revision"],
        reference_id=reference["id"],
        reference_artifact_id=reference["current_artifact_id"],
        mobiles=mobiles,
        copies=copies,
    )


def _identities(project: dict[str, Any]) -> dict[str, Any]:
    return {
        e["id"]: (e["current_artifact_id"], e["original_artifact_id"], e["ligand_designation"])
        for e in project["entries"]
    }


@pytest.mark.parametrize("copies", [False, True])
def test_batch_reopens_and_replays_exact_artifacts(client: ApiClient, copies: bool) -> None:
    project, prepared = _workspace(client)
    project_id = project["id"]
    url = f"/api/v1/projects/{project_id}"
    reference = project["entries"][0]
    lock = client.post(
        f"{url}/entries/{reference['id']}/lock", json={"expected_revision": 1, "value": True}
    )
    assert lock.status_code == 200
    project["revision"] = lock.json()["revision"]
    result = _publish(client, project, prepared, copies)
    assert result.revision == project["revision"] + 1
    assert len(result.structure_patches) == (0 if copies else 2)
    assert len(result.entries) == (5 if copies else 3)
    with client.app.state.session_factory() as session:
        command = session.scalar(select(CommandRecord).order_by(CommandRecord.position.desc()))
        assert command and len(command.forward_actions) == len(command.inverse_actions) == 2
        receipt = command.forward_actions[0]["alignment"]
        assert receipt["reference_id"] == reference["id"]
        assert receipt["reference_artifact_id"] == reference["current_artifact_id"]
        assert receipt["copies"] == copies
        assert [row["fit"] for row in receipt["mobiles"]] == [item.receipt for item in prepared]

    client.app.state.engine.dispose()
    restarted = ApiClient(create_app(client.app.state.settings))
    try:
        reopened = restarted.get(url).json()
        assert _identities(reopened) == _identities(result.model_dump(mode="json"))
        assert _identities(reopened)[reference["id"]] == _identities(project)[reference["id"]]
        for i, (item, row) in enumerate(zip(prepared, receipt["mobiles"], strict=True), start=1):
            entry_id = row["output_entry_id"]
            assert (entry_id != item.entry_id) == copies
            if copies:
                assert _identities(reopened)[item.entry_id] == _identities(project)[item.entry_id]
            assert _identities(reopened)[entry_id][0] == row["output_artifact_id"]
            original = restarted.get(f"{url}/entries/{entry_id}/original")
            assert original.content == (FIXTURES / item.before.source.filename).read_bytes()
            current = _structure(restarted, project_id, entry_id)
            for before, after in zip(item.before.conformers, current["conformers"], strict=True):
                for (x, y, z), point in zip(before.coordinates, after["coordinates"], strict=True):
                    assert point == pytest.approx([-y + 2 * i, x - 1, z + 0.25], abs=1e-10)
        # Check actual PDB output through an independent import, including water and metal.
        output_id = receipt["mobiles"][1]["output_entry_id"]
        exported = restarted.post(
            f"{url}/entries/{output_id}/exports",
            json={"format": "pdb", "acknowledge_losses": True},
        )
        assert exported.status_code == 201, exported.text
        data = restarted.get(exported.json()["artifact"]["download_url"]).content
        fresh = _project(restarted)
        imported = restarted.post(
            f"/api/v1/projects/{fresh['id']}/imports",
            data={"expected_revision": 0},
            files={"files": ("aligned.pdb", data, "application/octet-stream")},
        )
        reloaded = _structure(restarted, fresh["id"], imported.json()["imported_entry_ids"][0])
        for atom, expected in zip(reloaded["atoms"], prepared[1].after.atoms, strict=True):
            assert atom["coordinates"] == pytest.approx(expected.coordinates, abs=1e-3)
        undone = restarted.post(
            f"{url}/history/undo",
            json={"expected_revision": result.revision},
        ).json()
        assert _identities(undone) == _identities(project)
        redone = restarted.post(
            f"{url}/history/redo",
            json={"expected_revision": undone["revision"]},
        ).json()
        assert _identities(redone) == _identities(reopened)
        saved = restarted.post(f"{url}/save", json={"expected_revision": redone["revision"]})
        assert saved.status_code == 200 and not saved.json()["has_uncheckpointed_changes"]
        archive = export_archive(restarted, project_id, "alignment-archive")
        restored = import_archive(
            restarted, restarted.get(archive["artifact"]["download_url"]).content
        )["project"]
        assert restored["history"]["retained_commands"] == 0
        path = f"/api/v1/projects/{restored['id']}/alignments/current"
        assert restarted.get(path).json() is None
        assert sorted(e["current_artifact_id"] for e in restored["entries"]) == sorted(
            e["current_artifact_id"] for e in reopened["entries"]
        )
    finally:
        restarted.app.state.engine.dispose()


@pytest.mark.parametrize("copies", [False, True])
def test_second_artifact_interruption_rolls_back_whole_batch(
    client: ApiClient, copies: bool
) -> None:
    project, prepared = _workspace(client)
    counts = _artifact_command_counts(client)
    prepared[1].staged.path.unlink()
    with pytest.raises(FileNotFoundError):
        _publish(client, project, prepared, copies)
    assert _artifact_command_counts(client) == counts
    assert client.get(f"/api/v1/projects/{project['id']}").json()["revision"] == project["revision"]
    assert _identities(client.get(f"/api/v1/projects/{project['id']}").json()) == _identities(
        project
    )
    for item in prepared:
        item.staged.path.write_bytes(item.after.to_bytes())
    assert _publish(client, project, prepared, copies).revision == project["revision"] + 1
    with pytest.raises(RevisionConflictError):
        _publish(client, project, prepared, copies)


def test_stale_ambiguous_locked_or_excluded_inputs_never_partially_apply(client: ApiClient) -> None:
    project, prepared = _workspace(client)
    first, last = prepared
    with pytest.raises(InvalidProjectOperationError, match="changed"):
        _publish(client, project, [first, replace(last, artifact_id="stale")])
    with pytest.raises(InvalidProjectOperationError, match="distinct"):
        _publish(client, project, [first, first])
    with pytest.raises(InvalidProjectOperationError, match="distinct"):
        _publish(client, project, [replace(first, entry_id=project["entries"][0]["id"])])
    url = f"/api/v1/projects/{project['id']}/entries/{last.entry_id}"
    client.post(f"{url}/lock", json={"expected_revision": 1, "value": True})
    with pytest.raises(RevisionConflictError):
        _publish(client, project, prepared)
    project["revision"] = 2
    with pytest.raises(InvalidProjectOperationError, match="Unlock"):
        _publish(client, project, prepared)
    client.post(f"{url}/visibility", json={"expected_revision": 2, "value": False})
    project["revision"] = 3
    with pytest.raises(InvalidProjectOperationError, match="Include"):
        _publish(client, project, prepared, copies=True)
    assert all(item.staged.path.exists() for item in prepared)


def test_identical_inputs_keep_noop_history_and_copy_ligand_identity_separate(
    client: ApiClient,
) -> None:
    project, prepared = _workspace(client, "ethanol.mol", "ethanol.mol")
    counts = _artifact_command_counts(client)
    unchanged = [replace(item, after=item.before) for item in prepared]
    assert _publish(client, project, unchanged).revision == project["revision"]
    assert _artifact_command_counts(client) == counts
    with client.app.state.session_factory() as session:
        for item in prepared:
            source = session.get(StructureEntry, item.entry_id)
            assert source
            source.name = "L" * 160
        session.commit()
    result = _publish(client, project, prepared, copies=True)
    assert all(len(e.name) <= 160 for e in result.entries)
    roles = [e.ligand_designation for e in result.entries if e.structure_type == "ligand"]
    assert len({role.instance_id for role in roles}) == len(roles) == 4
    assert all(role.status == "resolved" for role in roles)
    assert len({e.name for e in result.entries if " copy" in e.name}) == 2


def test_latest_protein_receipt_rejects_stale_or_invalid_batches(client: ApiClient) -> None:
    project, prepared = _workspace(client, "protein_editing.pdb", "protein_editing.pdb")
    url = f"/api/v1/projects/{project['id']}/alignments/current"
    assert client.get("/api/v1/projects/unknown/alignments/current").status_code == 404
    # Exercise the publication/read boundary with hand-specified correspondence.
    for item in prepared:
        item.receipt.update(
            mapping=[[1, 1]],
            atom_pairs=[[1, 1], [2, 2], [3, 3], [4, 4]],
            fit={"retained": [0, 2, 3]},
        )
    result = _publish(client, project, prepared)
    confirmed = client.get(url).json()
    assert confirmed["revision"] == result.revision
    reopened = ApiClient(create_app(client.app.state.settings))
    try:
        assert reopened.get(url).json() == confirmed
    finally:
        reopened.app.state.engine.dispose()
    assert [m["output_entry_id"] for m in confirmed["mobiles"]] == [
        item.entry_id for item in prepared
    ]

    with client.app.state.session_factory() as session:
        command = session.get(CommandRecord, confirmed["command_id"])
        assert command
        mobile = session.get(StructureEntry, prepared[0].entry_id)
        assert mobile
        artifact_id = mobile.current_artifact_id
        mobile.current_artifact_id = prepared[0].artifact_id
        session.commit()
        assert client.get(url).json() is None
        mobile.current_artifact_id = artifact_id

        # A later ligand fit with the same command type does not replace it.
        ligand = {"fit": {"method": "manual", "requested_method": "manual"}}
        later = CommandRecord(
            id="second-fit",
            project_id=project["id"],
            position=command.position + 1,
            command_type=command.command_type,
            description="Second fit",
            forward_actions=[{"alignment": {"mobiles": [ligand]}}],
            inverse_actions=[],
        )
        session.add(later)
        session.commit()
        assert client.get(url).json() == confirmed

        # An invalid newer protein receipt cannot silently revive an older fit.
        latest = deepcopy(command.forward_actions)
        latest[0]["alignment"]["mobiles"][1]["fit"]["fit"]["retained"] = [0, 1, 4]
        later.forward_actions = latest
        session.commit()
        assert client.get(url).json() is None
