"""Server-owned alignment proposals and reversible publication of ligand batches."""

from typing import Any
from uuid import uuid4

import pytest
from neistra_api.main import create_app
from neistra_api.models import CommandRecord
from rdkit import Chem
from sqlalchemy import select

from tests.integration.test_alignment_attempts import lookup
from tests.integration.test_alignment_batches import _identities
from tests.integration.test_archive_roundtrip import export_archive, import_archive
from tests.integration.test_coordinate_commands import (
    FIXTURES,
    _artifact_command_counts,
    _project,
    _structure,
)
from tests.support.api_client import ApiClient

LIGANDS = FIXTURES.parent / "ligand-alignment"


def workspace(client: ApiClient, *names: str) -> tuple[str, dict[str, Any], list[str]]:
    project_id = _project(client)["id"]
    url = f"/api/v1/projects/{project_id}"
    files = [
        ("files", (name, (LIGANDS / name).read_bytes(), "application/octet-stream"))
        for name in names
    ]
    created = client.post(url + "/imports", data={"expected_revision": 0}, files=files)
    assert created.status_code == 201, created.text
    return url, created.json()["project"], created.json()["imported_entry_ids"]


def test_ligand_mixed_preview_requires_narrowing_and_fresh_digest(client: ApiClient) -> None:
    url, project, ids = workspace(
        client, "Anchor.mol", "Pose.mol", "Analogue.mol", "PivalicAcid.mol", "../complex/1stp.pdb"
    )
    ref, pose, analogue, diverse, invalid = ids
    endpoint = url + "/alignments"
    original = _artifact_command_counts(client)
    body: dict[str, Any] = dict(
        expected_revision=1, reference_id=ref, mobile_ids=ids[1:], options={"kind": "ligand"}
    )
    result = client.post(endpoint, json=body)
    assert result.status_code == 200, result.text
    mixed = result.json()
    assert list(mixed["errors"]) == [invalid]
    assert [p["entry_id"] for p in mixed["patches"]] == [pose, analogue, diverse]
    assert mixed["reports"][pose]["method"] == "identical"
    assert mixed["reports"][analogue]["method"] == "scaffold"
    assert mixed["reports"][diverse]["method"] in {"shape", "combined", "pharmacophore"}
    assert mixed["reports"][diverse]["rmsd"] is None
    body["preview_digest"] = mixed["digest"]
    assert client.post(endpoint, json=body).status_code == 422
    body["mobile_ids"] = [pose]
    assert client.post(endpoint, json=body).status_code == 422
    assert _artifact_command_counts(client) == original
    assert _identities(client.get(url).json()) == _identities(project)


def test_embedded_reference_is_bound_to_server_membership(client: ApiClient) -> None:
    url, project, (ref, mob) = workspace(client, "../complex/1stp.pdb", "Pose.mol")
    artifact = _identities(project)[ref][0]
    inventory = client.get(
        f"{url}/entries/{ref}/ligand-candidates?view=likely&expected_artifact_id={artifact}"
    ).json()
    candidate = next(c for c in inventory["candidates"] if "BTN" in c["label"])
    options = dict(
        kind="ligand",
        method="manual",
        candidate_key=candidate["candidate_key"],
        input_hash=inventory["input_hash"],
        pairs={mob: list(zip(candidate["atom_ids"][:3], [1, 2, 3], strict=True))},
    )
    payload = dict(expected_revision=1, reference_id=ref, mobile_ids=[mob], options=options)
    endpoint = url + "/alignments"
    for bad in (
        {"input_hash": "stale"},
        {"candidate_key": "missing"},
        {"pairs": {mob: [[1, 1], [2, 2], [3, 3]]}},
    ):
        response = client.post(endpoint, json={**payload, "options": {**options, **bad}})
        if "pairs" in bad:
            assert response.status_code == 200 and mob in response.json()["errors"]
        else:
            assert response.status_code == 422
    result = client.post(endpoint, json=payload)
    assert result.status_code == 200, result.text
    assert not result.json()["errors"], result.text
    applied = client.post(endpoint, json={**payload, "preview_digest": result.json()["digest"]})
    assert applied.status_code == 200, applied.text
    after = _identities(applied.json()["project"])
    assert after[ref] == _identities(project)[ref]
    assert after[mob] != _identities(project)[mob]
    with client.app.state.session_factory() as session:
        command = session.scalar(select(CommandRecord).order_by(CommandRecord.position.desc()))
        assert command
        receipt = command.forward_actions[0]["alignment"]["mobiles"][0]["fit"]
        assert receipt["reference_atom_ids"] == candidate["atom_ids"]
        assert receipt["input_hash"] == inventory["input_hash"]


@pytest.mark.parametrize("copies", [False, True])
def test_flexible_proposals_replay_and_export(client: ApiClient, copies: bool) -> None:
    url, project, (ref, mob, other) = workspace(client, "Anchor.mol", "Pose.mol", "Analogue.mol")
    project_id = project["id"]
    endpoint = url + "/alignments"
    payload = dict(
        expected_revision=1,
        reference_id=ref,
        mobile_ids=[mob, other],
        copies=copies,
        options={"kind": "ligand", "flexible": True, "samples": 4},
    )
    result = client.post(endpoint, json={**payload, "progress_id": str(uuid4())})
    assert result.status_code == 200, result.text
    preview = result.json()
    assert not preview["errors"], preview
    for key in (mob, other):
        assert preview["reports"][key]["sampling"]["accepted"] > 0
    token = str(uuid4())
    applied = client.post(
        endpoint,
        json={
            **payload,
            "preview_digest": preview["digest"],
            "attempt_id": token,
            "progress_id": str(uuid4()),
        },
    )
    assert applied.status_code == 200, applied.text
    assert lookup(client, project_id, token)["outcome"] == "saved"
    assert not client.app.state.edit_execution.alignment_progress
    after = applied.json()["project"]
    assert after["revision"] == 2 and _identities(after)[ref] == _identities(project)[ref]
    assert len(after["entries"]) == 3 + 2 * copies
    with client.app.state.session_factory() as session:
        cmd = session.scalar(select(CommandRecord).order_by(CommandRecord.position.desc()))
        assert cmd
        outputs = cmd.forward_actions[0]["alignment"]["mobiles"]
    client.app.state.engine.dispose()
    restart = ApiClient(create_app(client.app.state.settings))
    try:
        assert _identities(restart.get(url).json()) == _identities(after)
        for row, patch, filename in zip(
            outputs, preview["patches"], ["Pose.mol", "Analogue.mol"], strict=True
        ):
            key = row["output_entry_id"]
            assert (key != row["entry_id"]) == copies
            assert (
                restart.get(f"{url}/entries/{key}/original").content
                == (LIGANDS / filename).read_bytes()
            )
            model = _structure(restart, project_id, key)
            assert [a["coordinates"] for a in model["atoms"]] == patch["coordinates"]
            export = restart.post(
                f"{url}/entries/{key}/exports", json={"format": "sdf", "acknowledge_losses": True}
            )
            assert export.status_code == 201, export.text
            data = restart.get(export.json()["artifact"]["download_url"]).text
            mol = Chem.MolFromMolBlock(data, removeHs=False)
            for observed, point in zip(
                mol.GetConformer().GetPositions(), patch["coordinates"], strict=True
            ):
                assert observed == pytest.approx(point, abs=1e-4)
        undo = restart.post(url + "/history/undo", json={"expected_revision": 2}).json()
        assert _identities(undo) == _identities(project)
        redo = restart.post(url + "/history/redo", json={"expected_revision": 3}).json()
        assert _identities(redo) == _identities(after)
        assert restart.post(url + "/save", json={"expected_revision": 4}).status_code == 200
        archive = export_archive(restart, project_id, "ligand-fit")
        restored = import_archive(
            restart, restart.get(archive["artifact"]["download_url"]).content
        )["project"]
        assert sorted(e["current_artifact_id"] for e in restored["entries"]) == sorted(
            e["current_artifact_id"] for e in after["entries"]
        )
    finally:
        restart.app.state.engine.dispose()


def test_progress_belongs_to_one_cancellable_preview(client: ApiClient) -> None:
    import asyncio
    from typing import cast

    import httpx
    from fastapi import Request
    from neistra_api.alignment_api import execute_alignment
    from neistra_api.alignment_compute import AlignmentRequest
    from neistra_api.edit_execution import EditExecutionError

    from tests.integration.test_edit_execution import OwnedRequest

    url, project, (ref, mob) = workspace(client, "Anchor.mol", "Pose.mol")
    controller = client.app.state.edit_execution
    before = _artifact_command_counts(client)

    async def cancel() -> None:
        owner = OwnedRequest()
        token = uuid4()
        payload = AlignmentRequest.model_validate(
            dict(
                expected_revision=1,
                reference_id=ref,
                mobile_ids=[mob],
                progress_id=token,
                options=dict(kind="ligand", method="identical", flexible=True, samples=16),
            )
        )
        path = f"{url}/alignments/progress/{token}"
        task = asyncio.create_task(
            execute_alignment(controller, cast(Request, owner), project["id"], payload)
        )
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=client.app), base_url="http://testserver"
        ) as api:
            while not task.done():
                response = await api.get(path)
                assert response.headers["cache-control"] == "no-store"
                if response.json():
                    assert response.json()["samples"] == 16
                    assert response.json()["mobile"] == 1
                    owner.disconnected = True
                    break
                await asyncio.sleep(0.01)
            with pytest.raises(EditExecutionError) as error:
                await task
            assert error.value.status == 499
            assert (await api.get(path)).json() is None
        assert not controller.active and not list(controller.work_root.glob("align-*"))

    for _ in range(3):
        asyncio.run(cancel())
    assert _artifact_command_counts(client) == before
    fresh = client.post(
        url + "/alignments",
        json=dict(
            expected_revision=1,
            reference_id=ref,
            mobile_ids=[mob],
            options=dict(kind="ligand", method="identical"),
        ),
    )
    assert fresh.status_code == 200 and fresh.json()["patches"]
