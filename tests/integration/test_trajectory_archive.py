"""Managed sources travel in a ZIP64 envelope, local access grants never do."""

import hashlib
import json
import zipfile
from collections.abc import Iterator
from pathlib import Path
from uuid import uuid4

import pytest
from neistra_api.archive_service import (
    ArchiveLimits,
    ArchiveValidationError,
    ProjectArchiveService,
    read_project_archive,
)
from neistra_api.models import Project, StructureEntry
from neistra_api.trajectory_archive import is_trajectory_archive
from neistra_api.trajectory_publication import inspect_pair, publish
from neistra_api.trajectory_store import TrajectoryStore
from neistra_api.trajectory_types import (
    TrajectoryDescriptor,
    TrajectorySource,
    managed_path,
    recording_receipt,
)

from tests.integration.test_archive_roundtrip import create_project, upload
from tests.support.api_client import ApiClient
from tests.support.trajectory_benchmark import generate
from tests.support.trajectory_topology import write_topologies


@pytest.fixture
def recording(
    client: ApiClient, tmp_path: Path
) -> Iterator[tuple[ProjectArchiveService, str, Path]]:
    pid = create_project(client)["id"]
    entry_id = upload(client, pid, 0, ["protein_editing.pdb"]).json()["project"]["entries"][0]["id"]
    with client.app.state.session_factory() as session:
        service = ProjectArchiveService(session, client.app.state.settings)
        entry = session.get(StructureEntry, entry_id)
        assert not service.has_trajectories(pid)
        payload = b"frame data" * 230_000
        segment = TrajectorySource(
            id=str(uuid4()),
            name="long.dcd",
            sha256=hashlib.sha256(payload).hexdigest(),
            size=len(payload),
            mode="copy",
        )
        location = managed_path(tmp_path, segment)
        location.parent.mkdir(parents=True, exist_ok=True)
        location.write_bytes(payload)
        descriptor = TrajectoryDescriptor(
            topology=TrajectorySource(
                id=str(uuid4()),
                name="structure.pdb",
                sha256="b" * 64,
                size=137,
                mode="link",
            ),
            segments=(segment,),
            atom_count=entry.atom_count,
            frame_count=12,
            timing="inferred",
        )
        receipt = json.dumps(recording_receipt(descriptor)).encode()
        entry.original_artifact_id = service.artifacts.publish(
            receipt, "recording.json", "application/vnd.neistra.trajectory+json"
        ).id
        entry.locked = True
        entry.source_format = None
        entry.trajectory = descriptor.model_dump(mode="json")
        session.commit()
        assert service.has_trajectories(pid)
        yield service, pid, location


def test_trajectory_archive_roundtrip(
    recording: tuple[ProjectArchiveService, str, Path],
    tmp_path: Path,
) -> None:
    service, pid, location = recording
    path = tmp_path / "study.neistra.zip"
    with pytest.raises(ArchiveValidationError, match="streamed"):
        service.export_source(pid)
    service.export_trajectory_archive(pid, path)
    assert is_trajectory_archive(path)
    with zipfile.ZipFile(path) as archive:
        manifest = json.loads(archive.read("trajectory/manifest.json"))
        assert manifest["schema_version"] == 7
        assert str(tmp_path) not in json.dumps(manifest)
        assert len(archive.namelist()) == 3
        inner = read_project_archive(
            archive.read("project.zip"), ArchiveLimits.from_settings(service.settings)
        )
        with pytest.raises(ArchiveValidationError, match="receipts"):
            service.import_archive(inner)
    restored = service.import_trajectory_archive(path).project
    assert not restored.has_uncheckpointed_changes
    assert restored.id != pid
    entry = restored.entries[0]
    old_id, old_descriptor = next(iter(manifest["entries"].items()))
    assert entry.id != old_id
    assert entry.locked and entry.trajectory
    assert entry.trajectory.topology.mode == "link"
    assert entry.trajectory.topology.id != old_descriptor["topology"]["id"]
    copied = managed_path(tmp_path, entry.trajectory.segments[0])
    assert copied != location and copied.read_bytes() == location.read_bytes()
    service.export_trajectory_archive(restored.id, tmp_path / "again.zip")


def test_cancel_and_bad_checksum_leave_no_files(
    recording: tuple[ProjectArchiveService, str, Path],
    tmp_path: Path,
) -> None:
    service, pid, location = recording
    path = tmp_path / "study.zip"
    calls = 0

    def cancel() -> bool:
        nonlocal calls
        calls += 1
        return calls == 3

    with pytest.raises(ArchiveValidationError, match="cancelled"):
        service.export_trajectory_archive(pid, path, cancel)
    assert not path.exists()
    service.export_trajectory_archive(pid, path)
    calls = 0
    with pytest.raises(ArchiveValidationError, match="cancelled"):
        service.import_trajectory_archive(path, cancel)
    with zipfile.ZipFile(path) as original, zipfile.ZipFile(tmp_path / "bad.zip", "w") as bad:
        for name in original.namelist():
            data = original.read(name)
            if name.startswith("sources/"):
                data = b"X" + data[1:]
            bad.writestr(name, data)
    with pytest.raises(ArchiveValidationError, match="verification"):
        service.import_trajectory_archive(tmp_path / "bad.zip")
    assert list(location.parent.iterdir()) == [location]
    assert service.session.query(Project).count() == 1
    location.write_bytes(b"changed")
    with pytest.raises(ArchiveValidationError, match="missing or changed"):
        service.export_trajectory_archive(pid, tmp_path / "changed.zip")
    assert not (tmp_path / "changed.zip").exists()


@pytest.mark.parametrize("changed", ["none", "positions", "identity", "count", "time"])
def test_managed_restore_verifies_recording_before_publication(
    client: ApiClient,
    tmp_path: Path,
    changed: str,
) -> None:
    pid = create_project(client)["id"]
    settings = client.app.state.settings
    store = TrajectoryStore(settings)
    pdb, _ = write_topologies(tmp_path)
    generate(tmp_path / "run", 15, 5)
    xtc = tmp_path / "run/frames.xtc"
    with pdb.open("rb") as stream:
        topology = store.copy(stream, pdb.name, pdb.stat().st_size)
    with xtc.open("rb") as stream:
        segment = store.copy(stream, xtc.name, xtc.stat().st_size)
    descriptor, structure = inspect_pair(store, topology, segment, lambda done, total: None)
    if changed == "positions":
        structure.atoms[0] = structure.atoms[0].model_copy(update={"coordinates": (9.0, 8.0, 7.0)})
        structure.conformers[0].coordinates[0] = (9.0, 8.0, 7.0)
    elif changed == "identity":
        structure.atoms[0] = structure.atoms[0].model_copy(update={"name": "FAKE"})
    elif changed == "count":
        descriptor = descriptor.model_copy(update={"frame_count": 6})
    elif changed == "time":
        descriptor = descriptor.model_copy(update={"duration_ps": 25.0})
    with client.app.state.session_factory() as session:
        service = ProjectArchiveService(session, settings)
        publish(session, settings, pid, 0, descriptor, structure)
        store.publish(topology)
        store.publish(segment)
        path = tmp_path / "managed.neistra.zip"
        service.export_trajectory_archive(pid, path)
        with path.open("rb") as file:
            file.seek(9)
            assert is_trajectory_archive(file)
            assert file.tell() == 9
            if changed == "none":
                restored = service.import_trajectory_archive(file)
                fresh = restored.project.entries[0].trajectory
                assert fresh and descriptor.same_recording(fresh)
                assert set(s.id for s in descriptor.sources).isdisjoint(s.id for s in fresh.sources)
            else:
                with pytest.raises(ArchiveValidationError):
                    service.import_trajectory_archive(file)
                assert session.query(Project).count() == 1
                assert len(list((tmp_path / "trajectories/copies").iterdir())) == 2
            assert file.tell() == 9


def test_manifest_cannot_change_external_recording_timing(
    recording: tuple[ProjectArchiveService, str, Path],
    tmp_path: Path,
) -> None:
    service, pid, _ = recording
    path = tmp_path / "recording.zip"
    service.export_trajectory_archive(pid, path)
    bad = tmp_path / "invalid.zip"
    with zipfile.ZipFile(path) as original, zipfile.ZipFile(bad, "w") as output:
        for name in original.namelist():
            data = original.read(name)
            if name == "trajectory/manifest.json":
                manifest = json.loads(data)
                next(iter(manifest["entries"].values()))["frame_count"] = 50
                data = json.dumps(manifest).encode()
            output.writestr(name, data)
    with pytest.raises(ArchiveValidationError, match="receipt does not match"):
        service.import_trajectory_archive(bad)
    assert service.session.query(Project).count() == 1


def test_playback_preferences_are_independent_and_portable(
    recording: tuple[ProjectArchiveService, str, Path], tmp_path: Path, client: ApiClient
) -> None:
    service, pid, _ = recording
    project_url = f"/api/v1/projects/{pid}"
    before = client.get(project_url).json()
    entry = before["entries"][0]
    eid = entry["id"]
    endpoint = f"{project_url}/trajectories/{eid}/presentation"
    selection = endpoint.replace("/presentation", "/selection")
    for ids in ([1, 1], [0], [entry["trajectory"]["atom_count"] + 1], [2, 1]):
        assert client.request("PUT", selection, json={"atoms": ids}).status_code == 422
    chosen = {"atoms": [1, 4], "revision": 1}
    assert client.request("PUT", selection, json={"atoms": [1, 4]}).json() == chosen
    assert client.request("PUT", selection, json={"atoms": []}).status_code == 409
    initial = client.get(endpoint).json()
    assert initial["revision"] == 0 and initial["settings"]["end"] == 11
    settings = {
        **initial["settings"],
        "frame": 11,
        "start": 2,
        "end": 9,
        "stride": 3,
        "direction": -1,
        "loop": "pingpong",
        "diagnostics": True,
    }
    change = {
        "settings": settings,
        "expected_revision": 0,
        "topology": entry["trajectory"]["topology"]["id"],
        "segment": entry["trajectory"]["segments"][0]["id"],
    }
    for bad in ({"stride": 0}, {"frame": 12}, {"end": 1}, {"direction": True}, {"playing": True}):
        response = client.request("PUT", endpoint, json={**change, "settings": {**settings, **bad}})
        assert response.status_code == 422
    assert client.request("PUT", endpoint, json=change).json() == {
        "revision": 1,
        "settings": settings,
    }
    assert client.request("PUT", endpoint, json=change).status_code == 409
    assert client.get(project_url).json() == before

    from neistra_api.project_service import ProjectService

    project_service = ProjectService(service.session)
    descriptor = TrajectoryDescriptor.model_validate(entry["trajectory"])
    moved = descriptor.model_copy(
        update={"topology": descriptor.topology.model_copy(update={"id": str(uuid4())})}
    )
    project = project_service.relink_trajectory(pid, eid, before["revision"], moved)
    assert (
        client.request("PUT", endpoint, json={**change, "expected_revision": 1}).status_code == 409
    )
    removed = project_service.delete_entry(pid, eid, project.revision)
    assert client.get(endpoint).status_code == 404
    project_service.undo(pid, removed.revision)
    assert client.get(endpoint).json()["settings"] == settings

    path = tmp_path / "saved.zip"
    service.export_trajectory_archive(pid, path)
    restored = service.import_trajectory_archive(path).project
    target = f"/api/v1/projects/{restored.id}/trajectories/{restored.entries[0].id}/presentation"
    assert client.get(target).json()["settings"] == settings
    assert client.get(target.replace("/presentation", "/selection")).json() == chosen
    with zipfile.ZipFile(path) as archive, zipfile.ZipFile(tmp_path / "bad.zip", "w") as bad_zip:
        for name in archive.namelist():
            data = archive.read(name)
            if name == "trajectory/manifest.json":
                manifest = json.loads(data)
                manifest["presentations"][eid]["frame"] = 12
                data = json.dumps(manifest).encode()
            bad_zip.writestr(name, data)
    with pytest.raises(ArchiveValidationError, match="Invalid trajectory"):
        service.import_trajectory_archive(tmp_path / "bad.zip")


@pytest.mark.parametrize("committed", [False, True])
def test_export_process_death_recovery(
    recording: tuple[ProjectArchiveService, str, Path], committed: bool
) -> None:
    import os
    import subprocess
    import sys

    from neistra_api.trajectory_transfer import recover_exports

    service, pid, _ = recording
    store = service.artifacts.store
    service.session.rollback()
    child = subprocess.run(
        [
            sys.executable,
            "-c",
            """
import os, sys
from pathlib import Path
from neistra_api.settings import Settings
from neistra_api.database import create_database_engine, create_session_factory
from neistra_api.archive_service import ProjectArchiveService
from neistra_api.trajectory_transfer import export_zip

settings = Settings(data_dir=Path(sys.argv[1]), database_url=sys.argv[2])
session = create_session_factory(create_database_engine(settings.database_url))()
commit = session.commit
def die():
    if sys.argv[4] == 'True':
        commit()
    os._exit(42)
session.commit = die
export_zip(ProjectArchiveService(session, settings), sys.argv[3], "neistra", lambda: False)
""",
            str(store.root),
            service.settings.database_url,
            pid,
            str(committed),
        ],
        env={**os.environ, "PYTHONPATH": os.pathsep.join(sys.path)},
        timeout=45,
        check=False,
    )
    assert child.returncode == 42
    (marker,) = store.work_root.glob("trajectory-*.pending")
    digest = marker.read_text()
    target = store.artifact_root / digest[:2] / digest
    assert target.samefile(marker.with_suffix(".zip"))
    recover_exports(service)
    assert not marker.exists() and not marker.with_suffix(".zip").exists()
    assert target.exists() == committed
    recover_exports(service)
    assert target.exists() == committed


def test_failed_export_keeps_active_staging_and_existing_content(
    recording: tuple[ProjectArchiveService, str, Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    import os
    import shutil

    from neistra_api.trajectory_transfer import export_zip, recover_exports

    service, pid, _ = recording
    store = service.artifacts.store
    targets: list[Path] = []

    def already_there(src: Path, dst: Path) -> None:
        recover_exports(service)
        assert src.exists()
        shutil.copyfile(src, dst)
        targets.append(dst)
        raise FileExistsError

    def fail() -> None:
        raise RuntimeError("No commit")

    monkeypatch.setattr(os, "link", already_there)
    monkeypatch.setattr(service.session, "commit", fail)
    with pytest.raises(RuntimeError, match="No commit"):
        export_zip(service, pid, "legacy", lambda: False)
    assert targets[0].is_file()
    assert not list(store.work_root.glob("trajectory-*"))


@pytest.mark.parametrize("field", ["max_manifest_bytes", "max_uncompressed_bytes", "max_members"])
def test_export_refuses_unreadable_inner_archive(
    recording: tuple[ProjectArchiveService, str, Path],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    field: str,
) -> None:
    from dataclasses import replace

    service, pid, _ = recording
    limits = replace(ArchiveLimits.from_settings(service.settings), **{field: 1})
    monkeypatch.setattr(ArchiveLimits, "from_settings", lambda settings: limits)
    output = tmp_path / "over-limit.zip"
    with pytest.raises(ArchiveValidationError):
        service.export_trajectory_archive(pid, output)
    assert not output.exists()


@pytest.mark.parametrize("failure", ["disconnected", "space", "commit"])
def test_failed_api_export_cleans_staging_and_publication(
    recording: tuple[ProjectArchiveService, str, Path],
    client: ApiClient,
    monkeypatch: pytest.MonkeyPatch,
    failure: str,
) -> None:
    import errno
    import os

    from fastapi import Request
    from sqlalchemy.orm import Session

    service, pid, _ = recording
    store = service.artifacts.store
    before = {p for p in store.artifact_root.rglob("*") if p.is_file()}

    async def disconnected(request: Request) -> bool:
        return True

    def no_space(*args: object) -> None:
        raise OSError(errno.ENOSPC, "private file location")

    if failure == "disconnected":
        monkeypatch.setattr(Request, "is_disconnected", disconnected)
    elif failure == "space":
        monkeypatch.setattr(os, "link", no_space)
    else:
        monkeypatch.setattr(Session, "commit", no_space)
    response = client.post(f"/api/v1/projects/{pid}/archive", json={"operation_id": "failure"})
    assert response.status_code == (499 if failure == "disconnected" else 507), response.text
    assert "private file location" not in response.text
    assert not list(store.work_root.glob("trajectory-*"))
    assert {p for p in store.artifact_root.rglob("*") if p.is_file()} == before


def test_disconnect_during_restore_reclaims_copies(
    recording: tuple[ProjectArchiveService, str, Path],
    client: ApiClient,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    from fastapi import Request

    service, pid, location = recording
    path = tmp_path / "study.neistra.zip"
    service.export_trajectory_archive(pid, path)
    checks = 0

    async def disconnected(request: Request) -> bool:
        nonlocal checks
        checks += 1
        return checks >= 3

    monkeypatch.setattr(Request, "is_disconnected", disconnected)
    response = client.post(
        "/api/v1/projects/import-archive", files={"file": (path.name, path.read_bytes())}
    )
    assert response.status_code == 499, response.text
    assert list(location.parent.iterdir()) == [location]
    assert [p["id"] for p in client.get("/api/v1/projects").json()] == [pid]


def test_mixed_retained_results_and_trajectory(
    client: ApiClient, recording: tuple[ProjectArchiveService, str, Path], tmp_path: Path
) -> None:
    from neistra_api.host_runs import path_for, save

    from tests.integration.test_host_incorporation import _SDF, _run

    service, project_id, _ = recording
    run = _run(client).model_copy(update={"project_id": project_id})
    save(path_for(service.settings, project_id, run.id), run)
    path = tmp_path / "mixed.neistra.zip"
    exported = service.export_trajectory_archive(project_id, path)
    assert exported.envelope_version == 8
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        assert len([name for name in names if name.startswith("results/")]) == 1
        assert len([name for name in names if name.startswith("sources/")]) == 1
    restored = service.import_trajectory_archive(path).project
    assert any(entry.trajectory for entry in restored.entries)
    base = f"/api/v1/projects/{restored.id}/host/runs"
    (receipt,) = client.get(base).json()
    assert receipt["archived"]
    assert client.get(base + "/" + receipt["id"] + "/files/0").content == _SDF
