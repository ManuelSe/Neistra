"""Explicit adoption retains producer bytes independently of project command history."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict

import pytest
from neistra_api.host_adapter import HostError, Payload
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_incorporation import incorporate, is_primary_sdf
from neistra_api.host_runs import Run, path_for, read, save
from neistra_api.main import create_app
from neistra_api.project_service import ProjectService, RevisionConflictError
from neistra_api.schemas import ImportRead
from neistra_core.artifacts import LocalArtifactStore

from tests.integration.test_archive_roundtrip import export_archive, import_archive
from tests.integration.test_import_export import FIXTURES, create_project
from tests.support.api_client import ApiClient

_SDF = (FIXTURES / "molecules.sdf").read_bytes().replace(b"Carbonyl", b"Ethanol")


def _run(client: ApiClient, data: bytes = _SDF) -> Run:
    settings = client.app.state.settings
    project = create_project(client)
    record = LocalArtifactStore(settings.data_dir / "host-results").put_bytes(data)
    outputs = [
        {
            "result_path_key": name,
            "semantics": {
                "format": "sdf",
                "purpose": purpose,
                "representation": "structure",
            },
        }
        for name, purpose in [
            ("models", "primary"),
            ("additional", "primary"),
            ("template", "intermediate"),
        ]
    ]
    snapshot: Payload = {"settings": {}, "descriptor": {"outputs": outputs}}
    run = Run(
        project_id=project["id"],
        environment="a" * 64,
        draft={"tool_id": "test/structures", "expected_revision": 0},
        review="e" * 32,
        fingerprint=_fingerprint(snapshot),
        snapshot=snapshot,
        sources=[],
        warnings=[],
        status="COMPLETED",
        complete=True,
        rows=[
            {
                "kind": "artifact",
                "available": True,
                "name": port["result_path_key"],
                "suffix": ".sdf",
                "record": asdict(record),
            }
            for port in outputs
        ],
    )
    save(path_for(settings, run.project_id, run.id), run)
    return run


def _add(client: ApiClient, run: Run, revision: int = 0, index: int = 0) -> ImportRead:
    with client.app.state.session_factory() as session:
        return incorporate(
            session, client.app.state.settings, run.project_id, run.id, index, revision
        )


def test_group_identity_single_undo_restart_and_reimport(client: ApiClient) -> None:
    run = _run(client)
    base = f"/api/v1/projects/{run.project_id}"
    added = _add(client, run)
    assert added.project.revision == added.project.history.retained_commands == 1
    (group,) = added.project.groups
    assert run.id[:8] in group.name
    entries = {entry.id: entry for entry in added.project.entries}
    assert len(entries) == 2 and len({entry.name for entry in entries.values()}) == 1
    for ordinal, key in enumerate(added.imported_entry_ids):
        entry = entries[key]
        assert entry.group_id == group.id
        assert entry.user_metadata["import"] == {
            "record_index": ordinal,
            "entry_id": key,
            "record_count": 2,
            "run_id": run.id,
            "group_id": group.id,
            "review_fingerprint": run.fingerprint,
            "project_id": run.project_id,
            "output": "models",
            "sha256": run.rows[0]["record"]["sha256"],
        }
        assert client.get(f"{base}/entries/{key}/original").content == _SDF

    restarted = create_app(client.app.state.settings)
    try:
        restored = ApiClient(restarted)
        duplicate = _add(restored, run)
        assert duplicate.project.revision == 1
        assert duplicate.imported_entry_ids == added.imported_entry_ids
        undone = restored.post(base + "/history/undo", json={"expected_revision": 1}).json()
        assert undone["entries"] == undone["groups"] == []
        with pytest.raises(RevisionConflictError):
            _add(restored, run)
        assert restored.get(base).json()["entries"] == []
        redone = restored.post(base + "/history/redo", json={"expected_revision": 2}).json()
        assert {e["id"] for e in redone["entries"]} == set(added.imported_entry_ids)
        assert redone["groups"][0]["id"] == group.id
        assert (
            restored.post(base + "/history/undo", json={"expected_revision": 3}).status_code == 200
        )
        fresh = _add(restored, run, 4)
        assert not fresh.project.history.can_redo
        assert fresh.project.revision == 5
        assert len(fresh.project.entries) == 2
        assert set(fresh.imported_entry_ids).isdisjoint(added.imported_entry_ids)
        assert restored.get(base + f"/host/runs/{run.id}/files/0").content == _SDF
    finally:
        restarted.state.engine.dispose()


def test_concurrent_duplicate_and_second_output(client: ApiClient) -> None:
    run = _run(client)
    with ThreadPoolExecutor(2) as pool:
        one, two = list(pool.map(lambda _: _add(client, run), range(2)))
    assert one.imported_entry_ids == two.imported_entry_ids
    assert one.project.revision == two.project.revision == 1
    with pytest.raises(RevisionConflictError):
        _add(client, run, 0, 1)
    additional = _add(client, run, 1, 1)
    assert len(additional.project.entries) == 4
    assert len(additional.project.groups) == 1
    assert {e.group_id for e in additional.project.entries} == {one.project.groups[0].id}
    with client.app.state.session_factory() as session:
        previous = ProjectService(session).undo(run.project_id, 2)
        assert len(previous.entries) == 2 and len(previous.groups) == 1


def test_no_partial_write_and_no_inference_from_extension(client: ApiClient) -> None:
    run = _run(client, _SDF + b"invalid\nrecord\n$$$$\n")
    assert not is_primary_sdf(run, 2)
    assert not is_primary_sdf(run, -1)
    with pytest.raises(HostError, match="ineligible_structure_result"):
        _add(client, run, index=2)
    with pytest.raises(HostError):
        _add(client, run)
    project = client.get(f"/api/v1/projects/{run.project_id}").json()
    assert project["revision"] == 0 and not project["entries"] and not project["groups"]
    assert read(path_for(client.app.state.settings, run.project_id, run.id)).complete


def test_reject_changed_bytes_and_cross_project_keys(client: ApiClient) -> None:
    run = _run(client)
    with pytest.raises(HostError, match="unknown_run"):
        _add(client, run.model_copy(update={"project_id": create_project(client)["id"]}))
    file = (
        client.app.state.settings.data_dir / "host-results" / run.rows[0]["record"]["relative_path"]
    )
    file.write_bytes(b"x" * len(_SDF))
    with pytest.raises(HostError, match="checksum_mismatch"):
        _add(client, run)


def test_partial_deletion_and_archive_roundtrip(client: ApiClient) -> None:
    run = _run(client)
    first = _add(client, run)
    archive = export_archive(client, run.project_id, "installed-result")
    restored = import_archive(client, client.get(archive["artifact"]["download_url"]).content)[
        "project"
    ]
    assert len(restored["groups"]) == 1 and len(restored["entries"]) == 2
    base = f"/api/v1/projects/{restored['id']}/host/runs"
    (restored_run,) = client.get(base).json()
    assert restored_run["archived"] and restored_run["id"] != run.id
    assert all(
        entry["user_metadata"]["import"]["run_id"] == restored_run["id"]
        for entry in restored["entries"]
    )
    assert client.get(base + "/" + restored_run["id"] + "/files/0").content == _SDF
    with client.app.state.session_factory() as session:
        ProjectService(session).delete_entry(run.project_id, first.imported_entry_ids[0], 1)
    with pytest.raises(HostError, match="partial_import_already_present"):
        _add(client, run, 2)


def test_run_endpoint_projects_eligibility_and_rechecks_revision(client: ApiClient) -> None:
    run = _run(client)
    route = f"/api/v1/projects/{run.project_id}/host/runs/{run.id}"
    details = client.get(route).json()
    assert [bool(row.get("incorporable")) for row in details["rows"]] == [True, True, False]
    request = {"expected_revision": 0}
    assert client.post(route + "/files/2/incorporate", json=request).status_code == 409
    added = client.post(route + "/files/0/incorporate", json=request)
    assert added.status_code == 200, added.text
    assert added.json()["project"]["revision"] == 1
    stale = client.post(route + "/files/1/incorporate", json=request)
    assert stale.status_code == 409
    assert stale.json()["detail"]["code"] == "project_changed_review_again"


@pytest.mark.parametrize("style,suffix", [("neistra", "neistra.zip"), ("legacy", "molweave.zip")])
def test_file_only_archive_checks_cached_members(
    client: ApiClient, style: str, suffix: str
) -> None:
    import io
    import zipfile

    run = _run(client)
    response = client.post(
        f"/api/v1/projects/{run.project_id}/archive",
        json={"operation_id": "retained-study", "filename_style": style},
    )
    assert response.status_code == 201, response.text
    archive = response.json()
    assert archive["manifest_schema_version"] == 8
    data = client.get(archive["artifact"]["download_url"]).content
    altered = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as source, zipfile.ZipFile(altered, "w") as out:
        members = [name for name in source.namelist() if name.startswith("results/")]
        assert len(members) == 1
        assert run.review.encode() not in source.read("trajectory/manifest.json")
        for name in source.namelist():
            raw = source.read(name)
            out.writestr(name, raw if name not in members else b"x" * len(raw))
    for payload, expected in [(altered.getvalue(), 422), (data, 201)]:
        result = client.post(
            "/api/v1/projects/import-archive",
            data={"operation_id": f"restore-{expected}"},
            files={"file": ("project." + suffix, payload, "application/zip")},
        )
        assert result.status_code == expected, result.text
    project = result.json()["project"]
    assert not project["entries"]
    base = f"/api/v1/projects/{project['id']}/host/runs"
    (restored,) = client.get(base).json()
    assert restored["archived"] and restored["complete"]
    assert client.get(base + "/" + restored["id"] + "/files/0").content == _SDF


def test_prior_result_matches_project_output_digest_and_type(client: ApiClient) -> None:
    from neistra_api.host_reuse import ResultBinding, result_bytes

    run = _run(client)
    settings = client.app.state.settings
    choices = client.get(f"/api/v1/projects/{run.project_id}/host/reusable").json()
    assert len(choices) == 3
    item = ResultBinding.model_validate(
        {k: v for k, v in choices[0].items() if k not in {"created", "tool_id"}}
    )
    assert result_bytes(settings, run.project_id, item) == _SDF
    with pytest.raises(HostError):
        result_bytes(settings, create_project(client)["id"], item)
    for changes in ({"name": "additional"}, {"index": 1}, {"format": "csv"}, {"sha256": "0" * 64}):
        with pytest.raises(HostError):
            result_bytes(settings, run.project_id, item.model_copy(update=changes))
    run.snapshot["descriptor"]["outputs"][0]["semantics"]["representation"] = "model"
    save(path_for(settings, run.project_id, run.id), run)
    with pytest.raises(HostError):
        result_bytes(settings, run.project_id, item)


@pytest.mark.parametrize(
    "frame,unit",
    [("input", "Å"), ("workflow output", "Å"), ("input", "nm"), ("transformed", "Å"), (None, None)],
)
def test_separate_pdb_requires_explicit_frame_and_units(
    client: ApiClient, frame: str | None, unit: str | None
) -> None:
    run = _run(client, (FIXTURES / "protein_editing.pdb").read_bytes())
    run.rows[0]["suffix"] = ".pdb"
    run.snapshot["descriptor"]["outputs"][0]["semantics"].update(
        format="pdb", coordinate_frame=frame, unit=unit
    )
    run.fingerprint = _fingerprint(run.snapshot)
    save(path_for(client.app.state.settings, run.project_id, run.id), run)
    assert not is_primary_sdf(run, 0)
    url = f"/api/v1/projects/{run.project_id}/host/runs/{run.id}/files/0/structure"
    response = client.get(url)
    if frame not in ("input", "workflow output") or unit != "Å":
        assert response.status_code == 409
        with pytest.raises(HostError, match="ineligible_structure_result"):
            _add(client, run)
        return
    assert response.status_code == 200
    assert response.json()["ligand_start"] == 0
    added = _add(client, run)
    (entry,) = added.project.entries
    assert len(response.json()["atoms"]) == entry.atom_count
    assert entry.source_format == "pdb"
    assert entry.user_metadata["import"]["sha256"] == run.rows[0]["record"]["sha256"]
    assert _add(client, run, 1).imported_entry_ids == [entry.id]


@pytest.mark.parametrize(
    "fmt,frame", [("pdb", "input"), ("pdb", "workflow output"), ("sdf", "workflow output")]
)
def test_structure_frame_after_two_archives(client: ApiClient, fmt: str, frame: str) -> None:
    run = _run(client, (FIXTURES / "protein_editing.pdb").read_bytes() if fmt == "pdb" else _SDF)
    run.rows = run.rows[:1]
    run.rows[0]["suffix"] = "." + fmt
    port = run.snapshot["descriptor"]["outputs"][0]
    port["name"] = "models"
    port["semantics"].update(format=fmt, coordinate_frame=frame, unit="Å")
    run.fingerprint = _fingerprint(run.snapshot)
    save(path_for(client.app.state.settings, run.project_id, run.id), run)
    project = _add(client, run).project.id
    for n in range(2):
        archive = export_archive(client, project, f"structure-{n}")
        restored = import_archive(client, client.get(archive["artifact"]["download_url"]).content)[
            "project"
        ]
        project = restored["id"]
        base = f"/api/v1/projects/{project}/host/runs"
        key = client.get(base).json()[0]["id"]
        details = client.get(base + "/" + key).json()
        row = details["rows"][0]
        assert row["incorporable"] and not details["warnings"]
        if fmt == "pdb":
            assert row["pdb_frame"] == frame
            assert client.get(base + "/" + key + "/files/0/structure").status_code == 200
        response = client.post(
            base + "/" + key + "/files/0/incorporate",
            json={"expected_revision": restored["revision"]},
        )
        assert response.status_code == 200, response.text
        assert response.json()["project"]["revision"] == restored["revision"]


@pytest.mark.parametrize("name", ["example/energy+", "example/" + "a" * 36])
def test_nonportable_tool_id_preserves_files_under_archive_label(
    client: ApiClient, name: str
) -> None:
    run = _run(client)
    run.draft["tool_id"] = name
    run.rows.append(dict(kind="metric", name="Average energy", value=4))
    save(path_for(client.app.state.settings, run.project_id, run.id), run)
    project = run.project_id
    for n in range(2):
        archive = export_archive(client, project, f"external-tool-{n}")
        project = import_archive(client, client.get(archive["artifact"]["download_url"]).content)[
            "project"
        ]["id"]
        base = f"/api/v1/projects/{project}/host/runs"
        (summary,) = client.get(base).json()
        assert summary["tool_id"] == "archive/unknown-" + run.id[:16]
        assert summary["archived"]
        url = base + "/" + summary["id"]
        details = client.get(url).json()
        assert details["warnings"] and details["rows"][-1]["value"] == 4
        assert client.get(url + "/files/0").content == _SDF
