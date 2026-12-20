"""Chemistry requires schema 6 even if only a job retains the snapshot."""

import hashlib
import json
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from neistra_api.archive_service import (
    ArchiveBuildInput,
    ArchiveValidationError,
    ProjectManifestV6,
    build_project_archive,
    read_project_archive,
)
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.retained_chemistry import with_evidence

from tests.integration.test_archive_roundtrip import (
    archive_manifest,
    create_project,
    export_archive,
    import_archive,
)
from tests.integration.test_assignment_archives import LIMITS
from tests.integration.test_ligand_archives import rewritten
from tests.integration.test_ligand_designation import imported
from tests.support.api_client import ApiClient


def _archive(
    client: ApiClient,
    location: str,
    *,
    corrupt: bool = False,
    retained: bool = False,
    deleted: bool = False,
) -> bytes:
    if retained:
        raw = (Path(__file__).parents[1] / "fixtures/hydrogens/3tda-prepared.pdb").read_bytes()
        project = create_project(client)
        project = client.post(
            f"/api/v1/projects/{project['id']}/imports",
            data={"expected_revision": 0, "generate_3d": "false"},
            files=[("files", ("3tda.pdb", raw, "chemical/x-pdb"))],
        ).json()["project"]
    else:
        project = imported(client)
    response = export_archive(client, project["id"], "original")
    assert response["manifest_schema_version"] == 3
    data = client.get(response["artifact"]["download_url"]).content
    manifest = archive_manifest(data)
    contents = read_project_archive(data, LIMITS).contents
    entry = manifest["entries"][0]
    entry["current_artifact_id"] = project["entries"][0]["current_artifact_id"]
    manifest["schema_version"] = 6
    old = entry["current_file"]
    if retained:
        source = NormalizedStructureV1.from_bytes(contents[old])
        molecule = with_evidence(source, raw, [7494]).model_dump(mode="json")
        if corrupt:
            molecule["metadata"]["neistra_retained"]["source"] = "0" * 64
    elif deleted:
        molecule = json.loads(contents[old])
        molecule["inferences"].append({
            "code": "model_hydrogen_deleted", "atom_ids": [1], "message": "H removed",
        })
    else:
        molecule = json.loads(contents[old])
        atom = molecule["atoms"][0]
        charge = atom["formal_charge"]
        molecule["metadata"]["neistra_chemistry"] = {
            "schema_version": 1,
            "orders": {},
            "charges": {
                str(9999 if corrupt else atom["id"]): {
                    "value": charge,
                    "previous": charge,
                    "previous_flags": [],
                }
            },
        }
    payload = json.dumps(molecule).encode()
    digest = hashlib.sha256(payload).hexdigest()
    path = f"artifacts/{digest}"
    contents[path] = payload
    record = next(item for item in manifest["files"] if item["path"] == old)
    manifest["files"].append({**record, "path": path, "sha256": digest, "size": len(payload)})
    if location == "entry":
        del contents[old]
        manifest["files"].remove(record)
        entry["current_file"] = entry["designation_source_file"] = path
    else:
        stamp = entry["created_at"]
        item = {
            "id": str(uuid4()),
            "role": "molecule",
            "artifact_file": path,
            "filename": record["filename"],
            "media_type": record["media_type"],
        }
        manifest["jobs"] = [
            {
                "id": str(uuid4()),
                "plugin_name": "demo",
                "job_type": "example",
                "implementation_version": "1.0",
                "status": "completed",
                "parameters": {},
                "progress": 100,
                "status_message": "Done",
                "result_values": {},
                "warnings": [],
                "error": None,
                "provenance": {},
                "created_at": stamp,
                "started_at": stamp,
                "completed_at": stamp,
                "modified_at": stamp,
                "inputs": [
                    {
                        **item,
                        "ordinal": 0,
                        "entry_id": entry["id"],
                        "entry_name": entry["name"],
                        "structure_type": entry["structure_type"],
                        "artifact_sha256": digest,
                        "artifact_size": len(payload),
                    }
                ]
                if location == "input"
                else [],
                "results": [
                    {
                        **item,
                        "metadata": {},
                        "importable_structure": True,
                        "imported_entry_ids": [],
                        "created_at": stamp,
                    }
                ]
                if location == "result"
                else [],
            }
        ]
    return build_project_archive(
        ArchiveBuildInput(
            manifest=ProjectManifestV6.model_validate(manifest),
            contents=contents,
        )
    )


@pytest.mark.parametrize("location", ["entry", "input", "result"])
def test_chemistry_archive(client: ApiClient, location: str) -> None:
    data = _archive(client, location)
    restored = import_archive(client, data)["project"]
    reply = export_archive(client, restored["id"], "restored")
    assert reply["manifest_schema_version"] == 6
    again = client.get(reply["artifact"]["download_url"]).content
    assert (
        read_project_archive(again, LIMITS).contents == read_project_archive(data, LIMITS).contents
    )

    def conceal(manifest: dict[str, Any]) -> None:
        manifest["schema_version"] = 5

    with pytest.raises(ArchiveValidationError, match="requires archive schema 6"):
        read_project_archive(rewritten(data, conceal), LIMITS)
    with pytest.raises(ArchiveValidationError, match="inconsistent molecular chemistry"):
        read_project_archive(_archive(client, location, corrupt=True), LIMITS)


def test_retained_job_result_requires_original_upload(client: ApiClient) -> None:
    data = _archive(client, "result", retained=True)
    restored = import_archive(client, data)["project"]
    reply = export_archive(client, restored["id"], "verified")
    assert reply["manifest_schema_version"] == 6
    with pytest.raises(ArchiveValidationError, match="inconsistent molecular chemistry"):
        read_project_archive(_archive(client, "result", retained=True, corrupt=True), LIMITS)


def test_explicit_h_removal_alone_requires_schema_six(client: ApiClient) -> None:
    data = _archive(client, "entry", deleted=True)
    restored = import_archive(client, data)["project"]
    reply = export_archive(client, restored["id"], "restored")
    assert reply["manifest_schema_version"] == 6
    with pytest.raises(ArchiveValidationError, match="requires archive schema 6"):
        read_project_archive(rewritten(data, lambda m: m.update(schema_version=5)), LIMITS)
