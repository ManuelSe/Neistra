from __future__ import annotations

import hashlib
import json
from typing import Any
from uuid import uuid4

import pytest
from neistra_api.archive_service import (
    ArchiveBuildInput,
    ArchiveLimits,
    ArchiveValidationError,
    ProjectManifestV5,
    build_project_archive,
    read_project_archive,
)
from neistra_api.models import StructureEntry

from tests.integration.test_archive_roundtrip import (
    archive_manifest,
    export_archive,
    import_archive,
)
from tests.integration.test_ligand_archives import rewritten
from tests.integration.test_ligand_assignments import assign, molecules
from tests.integration.test_ligand_designation import candidates, imported
from tests.integration.test_ligand_edits import edit
from tests.integration.test_model_edits import edit as model_edit
from tests.scientific.test_ligand_instances import cif
from tests.scientific.test_manual_candidates import _CONNECTION
from tests.support.api_client import ApiClient

LIMITS = ArchiveLimits(10_000_000, 20_000_000, 200, 500)


def _export(client: ApiClient, project: dict[str, Any]) -> bytes:
    reply = export_archive(client, project["id"], "assignments")
    assert reply["manifest_schema_version"] == 5
    return client.get(reply["artifact"]["download_url"]).content


def _pending(client: ApiClient, editor: str) -> bytes:
    project = imported(client)
    entry_id = project["entries"][0]["id"]
    action = {"operation": "atom.add", "element": "F", "coordinates": [4.0, 0.0, 0.0]}
    if editor == "model":
        response = model_edit(client, project, entry_id, [], action, hydrogen_policy="preserve")
        assert response.status_code == 200, response.text
        result = response.json()
    else:
        result = edit(client, project, entry_id, action)
    return _export(client, result["project"])


@pytest.mark.parametrize("editor", ["ligand", "model"])
def test_pending_assignment_survives_both_editor_paths(client: ApiClient, editor: str) -> None:
    data = _pending(client, editor)
    entry = archive_manifest(data)["entries"][0]
    state = entry["ligand_designation"]
    assert state["pending"] == [{"instance_id": state["active_id"], "atom_ids": [4]}]
    # A local import can deduplicate the same artifact. Simulate a foreign
    # store whose UUID differs from the destination's content-based lookup.
    foreign_id = str(uuid4())

    def foreign_store(manifest: dict[str, Any]) -> None:
        source = manifest["entries"][0]
        source["current_artifact_id"] = foreign_id
        source["ligand_designation"]["assignments"][0]["source_artifact_id"] = foreign_id

    imported_project = import_archive(client, rewritten(data, foreign_store))["project"]
    restored = imported_project["entries"][0]
    owner = restored["ligand_designation"]["instance_id"]
    assert owner != state["active_id"]
    assert restored["current_artifact_id"] != foreign_id
    after = archive_manifest(_export(client, imported_project))["entries"][0]["ligand_designation"]
    assert after["active_id"] == owner
    assert after["pending"] == [{"instance_id": owner, "atom_ids": [4]}]
    assert after["assignments"][0]["source_artifact_id"] == restored["current_artifact_id"]


def _assigned_complex(client: ApiClient, *, linked: bool) -> dict[str, Any]:
    data = cif(repeated=True) + (_CONNECTION if linked else b"")
    project: dict[str, Any] = client.post("/api/v1/projects", json={"name": "Boundary"}).json()
    root = f"/api/v1/projects/{project['id']}"
    response = client.post(
        f"{root}/imports", data={"expected_revision": 0, "generate_3d": "false"},
        files=[("files", ("boundary.cif", data, "chemical/x-mmcif"))],
    )
    assert response.status_code == 201, response.text
    project = response.json()["project"]
    entry = project["entries"][0]
    page = candidates(client, project)
    keys = page["selectable_candidate_keys"]
    assert len(keys) == (1 if linked else 2)
    for key in keys:
        response = client.request(
            "PUT", f"{root}/entries/{entry['id']}/ligand-designation",
            json={"action": "assign", "expected_revision": project["revision"],
                  "expected_artifact_id": entry["current_artifact_id"], "candidate_key": key,
                  "expected_input_hash": page["input_hash"]},
        )
        assert response.status_code == 200, response.text
        project = response.json()
    return project


def test_order_and_active_choice_survive_with_two_resolved_assignments(client: ApiClient) -> None:
    project = _assigned_complex(client, linked=False)
    data = _export(client, project)
    before = project["entries"][0]["ligand_assignments"]
    restored = import_archive(client, data)["project"]["entries"][0]
    after = restored["ligand_assignments"]
    assert [item["atom_ids"] for item in after] == [item["atom_ids"] for item in before]
    assert restored["ligand_designation"] == after[1]
    assert {item["instance_id"] for item in before}.isdisjoint(
        item["instance_id"] for item in after
    )

    def partial_inactive(manifest: dict[str, Any]) -> None:
        first = manifest["entries"][0]["ligand_designation"]["assignments"][0]
        first["atom_ids"].pop()

    with pytest.raises(ArchiveValidationError, match="complete current instance"):
        read_project_archive(rewritten(data, partial_inactive), LIMITS)


def test_manual_boundary_and_inactive_stale_intent_remap_together(client: ApiClient) -> None:
    project = _assigned_complex(client, linked=True)
    entry = project["entries"][0]
    with client.app.state.session_factory() as session:
        row = session.get(StructureEntry, entry["id"])
        assert row is not None
        state = row.ligand_designation
        first, = state["assignments"]
        assert state["manual_boundary_ids"] == [first["instance_id"]]
        stale = {**first, "instance_id": str(uuid4()), "status": "stale",
                 "atom_ids": [999], "reason_code": "missing_atoms"}
        row.ligand_designation = {**state, "assignments": [first, stale]}
        session.commit()
    archive = _export(client, project)
    restored = import_archive(client, archive)["project"]
    restored_entry = restored["entries"][0]
    after = archive_manifest(_export(client, restored))["entries"][0]["ligand_designation"]
    first_copy, stale_copy = after["assignments"]
    assert after["manual_boundary_ids"] == [after["active_id"]] == [first_copy["instance_id"]]
    for original, copied in ((first, first_copy), (stale, stale_copy)):
        assert copied["instance_id"] not in {first["instance_id"], stale["instance_id"]}
        assert copied == {**original, "instance_id": copied["instance_id"],
                          "source_artifact_id": restored_entry["current_artifact_id"]}

    def omit_boundary(manifest: dict[str, Any]) -> None:
        manifest["entries"][0]["ligand_designation"]["manual_boundary_ids"] = []

    with pytest.raises(ArchiveValidationError, match="complete current instance"):
        read_project_archive(rewritten(archive, omit_boundary), LIMITS)


def test_refuse_corrupt_or_disguised_assignment_data(client: ApiClient) -> None:
    data = _pending(client, "ligand")

    for version in (3, 4):
        def disguised(manifest: dict[str, Any], version: int = version) -> None:
            manifest["schema_version"] = version
            del manifest["entries"][0]["current_artifact_id"]

        with pytest.raises(ArchiveValidationError, match="manifest validation"):
            read_project_archive(rewritten(data, disguised), LIMITS)

    def wrong_artifact(manifest: dict[str, Any]) -> None:
        manifest["entries"][0]["current_artifact_id"] = str(uuid4())

    with pytest.raises(ArchiveValidationError, match="manifest validation"):
        read_project_archive(rewritten(data, wrong_artifact), LIMITS)

    for ids in ([1], [999], [4, 4]):
        def corrupt(manifest: dict[str, Any], ids: list[int] = ids) -> None:
            manifest["entries"][0]["ligand_designation"]["pending"][0]["atom_ids"] = ids

        with pytest.raises(ArchiveValidationError, match="manifest validation"):
            read_project_archive(rewritten(data, corrupt), LIMITS)


@pytest.mark.parametrize("damage", ["connected", "imported", "mixed", "changed_source"])
def test_pending_requires_detached_generated_atoms(client: ApiClient, damage: str) -> None:
    data = _pending(client, "ligand")
    manifest = archive_manifest(data)
    entry = manifest["entries"][0]
    contents = read_project_archive(data, LIMITS).contents
    path = entry["current_file"]
    structure = json.loads(contents.pop(path))
    if damage == "connected":
        structure["bonds"].append({"id": 3, "atom_1_id": 2, "atom_2_id": 4, "order": 1})
        entry["bond_count"] += 1
        entry["next_bond_id"] += 1
    elif damage == "changed_source":
        structure["atoms"][0]["name"] = "renamed"
    else:
        for record in list(structure["annotations"]):
            if record.get("origin") == "generated":
                if damage == "mixed":
                    structure["annotations"].append({**record, "origin": "import"})
                else:
                    record["origin"] = "import"
    # Recompute hashes and all references so artifact verification succeeds.
    payload = json.dumps(structure).encode()
    digest = hashlib.sha256(payload).hexdigest()
    new_path = f"artifacts/{digest}"
    contents[new_path] = payload
    entry["current_file"] = entry["designation_source_file"] = new_path
    file = next(item for item in manifest["files"] if item["path"] == path)
    file.update(path=new_path, sha256=digest, size=len(payload))
    invalid = build_project_archive(ArchiveBuildInput(
        manifest=ProjectManifestV5.model_validate(manifest), contents=contents,
    ))
    reason = {
        "changed_source": "creation receipt", "connected": "detached",
        "imported": "generated atom records", "mixed": "generated atom records",
    }[damage]
    with pytest.raises(ArchiveValidationError, match=reason):
        read_project_archive(invalid, LIMITS)


def test_receipt_distinguishes_element_replacement_from_issued_pending_ids(
    client: ApiClient,
) -> None:
    project = molecules(client, "CC.CN.Cl")
    for index in (0, 1):
        project = assign(client, project, "assign", index)
    entry_id = project["entries"][0]["id"]
    changed = model_edit(
        client, project, entry_id, [5], {"operation": "atom.element", "element": "Br"},
        hydrogen_policy="preserve",
    )
    assert changed.status_code == 200, changed.text
    project = changed.json()["project"]

    def add_existing(manifest: dict[str, Any]) -> None:
        state = manifest["entries"][0]["ligand_designation"]
        state["pending"] = [{"instance_id": state["active_id"], "atom_ids": [5]}]

    # A replacement generates protection metadata but no editor creation receipt.
    before = _export(client, project)
    assert "pending_receipt_file" not in archive_manifest(before)["entries"][0]
    with pytest.raises(ArchiveValidationError, match="creation receipt"):
        read_project_archive(rewritten(before, add_existing), LIMITS)

    project = edit(client, project, entry_id, {
        "operation": "atom.add", "element": "F", "coordinates": [7.0, 0.0, 0.0],
    })["project"]
    data = _export(client, project)
    entry = archive_manifest(data)["entries"][0]
    contents = read_project_archive(data, LIMITS).contents
    owner = entry["ligand_designation"]["assignments"][1]
    structure = json.loads(contents[entry["current_file"]])
    assert {5, 6} <= {
        fact["atom_id"] for record in structure["annotations"]
        if record.get("origin") == "generated" for fact in record["atoms"]
    }
    receipt = contents[entry["pending_receipt_file"]]
    assert json.loads(receipt) == {
        "schema_version": 1, "entry_id": entry_id, "current_file": entry["current_file"],
        "groups": [{"instance_id": owner["instance_id"], "owner_atom_ids": [3, 4],
                    "atom_ids": [6]}],
    }

    def mix_generated(manifest: dict[str, Any]) -> None:
        manifest["entries"][0]["ligand_designation"]["pending"][0]["atom_ids"] = [5, 6]

    def redirect(manifest: dict[str, Any]) -> None:
        state = manifest["entries"][0]["ligand_designation"]
        state["pending"][0]["instance_id"] = state["assignments"][0]["instance_id"]

    def swap_memberships(manifest: dict[str, Any]) -> None:
        first, second = manifest["entries"][0]["ligand_designation"]["assignments"]
        first["atom_ids"], second["atom_ids"] = second["atom_ids"], first["atom_ids"]

    for change in (add_existing, mix_generated, redirect, swap_memberships):
        with pytest.raises(ArchiveValidationError, match="creation receipt"):
            read_project_archive(rewritten(data, change), LIMITS)
