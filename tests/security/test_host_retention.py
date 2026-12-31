"""Offline maintenance must only affect explicitly confirmed, unshared retained bytes."""

import json
import os
import sys
from dataclasses import asdict
from pathlib import Path
from uuid import uuid4

import pytest
from neistra_api import host_retention
from neistra_api.host_adapter import HostError
from neistra_api.host_artifacts import TransferError
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_retention import retention, running_store
from neistra_api.host_runs import Run, path_for, read, save
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore

from tests.integration.test_host_incorporation import _add, _run
from tests.integration.test_import_export import create_project
from tests.support.api_client import ApiClient

pytestmark = pytest.mark.skipif(os.name != "posix", reason="Offline retention requires POSIX")


@pytest.fixture
def result(client: ApiClient) -> tuple[Settings, Run, Path, Path]:
    settings: Settings = client.app.state.settings
    project = create_project(client)["id"]
    store = LocalArtifactStore(settings.data_dir / "host-results")
    record = store.put_bytes(b"important result")
    snapshot = {"settings": {}, "descriptor": {"outputs": [{"result_path_key": "scores"}]}}
    run = Run(
        project_id=project,
        environment="a" * 64,
        review="e" * 32,
        snapshot=snapshot,
        fingerprint=_fingerprint(snapshot),
        status="COMPLETED",
        complete=True,
        draft={"tool_id": "sample/tool", "expected_revision": 0, "inputs": {}},
        warnings=[],
        sources=[],
        rows=[
            {"kind": "metric", "name": "count", "value": 1},
            {
                "kind": "artifact",
                "name": "scores",
                "suffix": ".csv",
                "available": True,
                "record": asdict(record),
            },
        ],
    )
    path = path_for(settings, project, run.id)
    save(path, run)
    return settings, run, path, store.root / record.relative_path


def test_cli_confirm_and_download(
    result: tuple[Settings, Run, Path, Path],
    client: ApiClient,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    settings, run, path, file = result
    receipt = path.read_bytes()
    monkeypatch.setenv("NEISTRA_DATA_DIR", str(settings.data_dir))
    monkeypatch.setenv("NEISTRA_DATABASE_URL", settings.database_url)
    args = ["host_retention", "--project", run.project_id, "--run", run.id]
    monkeypatch.setattr(sys, "argv", args)
    host_retention.main()
    plan = json.loads(capsys.readouterr().out)
    assert plan["dry_run"] and plan["remove"] == [file.name]
    assert plan["bytes"] == file.stat().st_size and path.read_bytes() == receipt
    url = f"/api/v1/projects/{run.project_id}/host/runs/{run.id}"
    assert client.get(url + "/files/1").content == file.read_bytes()
    monkeypatch.setattr(sys, "argv", [*args, "--confirm", plan["confirmation"]])
    host_retention.main()
    assert not json.loads(capsys.readouterr().out)["dry_run"]
    assert not file.exists()
    changed = read(path)
    assert changed.complete and changed.status == "COMPLETED"
    assert changed.rows[0] == run.rows[0]
    assert changed.rows[1]["removed_sha256"] == file.name
    assert not changed.rows[1]["available"] and "record" not in changed.rows[1]
    assert client.get(url + "/files/1").status_code == 409
    assert not retention(settings, run.project_id, run.id)["remove"]


def test_running_store_excludes_maintenance(result: tuple[Settings, Run, Path, Path]) -> None:
    settings, run, _, _ = result
    with (
        running_store(settings.data_dir),
        running_store(settings.data_dir),
        pytest.raises(BlockingIOError),
    ):
        retention(settings, run.project_id, run.id)
    with (
        host_retention._lease(settings.data_dir, exclusive=True),
        pytest.raises(BlockingIOError),
        running_store(settings.data_dir),
    ):
        pytest.fail("Acquired shared lock during maintenance")


@pytest.mark.parametrize("reference", ["another", "archived", "source", "binding"])
def test_protected_reference(
    client: ApiClient, result: tuple[Settings, Run, Path, Path], reference: str
) -> None:
    settings, run, path, file = result
    before = retention(settings, run.project_id, run.id)
    other = run.model_copy(deep=True, update={"id": uuid4().hex})
    if reference == "archived":
        other.project_id = create_project(client)["id"]
        other.archived = True
    if reference in ("source", "binding"):
        other.rows = []
        other.status = "REVIEWED"
        other.complete = False
        if reference == "source":
            other.sources = [{"sha256": file.name}]
        else:
            other.draft["inputs"] = {"item": [{"run_id": run.id, "sha256": file.name}]}
    save(path_for(settings, other.project_id, other.id), other)
    with pytest.raises(ValueError, match="plan changed"):
        retention(settings, run.project_id, run.id, confirm=before["confirmation"])
    plan = retention(settings, run.project_id, run.id)
    assert plan["protected"] == [file.name] and not plan["remove"]
    retention(settings, run.project_id, run.id, confirm=plan["confirmation"])
    assert file.exists() and read(path).rows == run.rows


def test_workspace_import_preserved(client: ApiClient) -> None:
    settings = client.app.state.settings
    run = _run(client)
    _add(client, run, 0)
    plan = retention(settings, run.project_id, run.id)
    assert not plan["remove"] and plan["protected"] == [run.rows[0]["record"]["sha256"]]


@pytest.mark.parametrize(
    "fault", ["active", "pending", "checksum", "link", "foreign", "duplicate", "corrupt"]
)
def test_refuse_unsafe_maintenance(result: tuple[Settings, Run, Path, Path], fault: str) -> None:
    settings, run, path, file = result
    plan = retention(settings, run.project_id, run.id)
    if fault == "active":
        run.complete = False
        save(path, run)
    elif fault == "pending":
        path.with_suffix(".pending").touch()
    elif fault == "checksum":
        file.write_bytes(b"x" * file.stat().st_size)
    elif fault == "link":
        file.rename(file.with_suffix(".moved"))
        file.symlink_to(file.with_suffix(".moved"))
    elif fault == "foreign":
        run.rows[1]["record"]["relative_path"] = "../wrong"
        save(path, run)
    elif fault == "duplicate":
        run.rows.append(run.rows[1])
        save(path, run)
    else:
        bad = path.with_name(uuid4().hex + ".json")
        bad.write_text("{")
        bad.chmod(0o600)
    receipt = path.read_bytes()
    with pytest.raises((ValueError, OSError, TransferError)):
        retention(settings, run.project_id, run.id, confirm=plan["confirmation"])
    assert file.exists() and path.read_bytes() == receipt


def test_deny_ambiguous_receipts_and_shared_store(
    result: tuple[Settings, Run, Path, Path],
) -> None:
    settings, run, path, file = result
    data = path.read_bytes()
    path.write_bytes(b'{"complete":false,' + data[1:])
    with pytest.raises(HostError):
        retention(settings, run.project_id, run.id)
    path.write_bytes(data)
    settings.data_dir.chmod(0o770)
    with pytest.raises(PermissionError):
        retention(settings, run.project_id, run.id)
    assert file.exists()


def test_no_bytes_removed_on_publication_error(
    result: tuple[Settings, Run, Path, Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    settings, run, path, file = result
    before = path.read_bytes()
    token = retention(settings, run.project_id, run.id)["confirmation"]

    def fail(path: Path, run: Run) -> None:
        raise OSError("interrupted")

    monkeypatch.setattr(host_retention, "save", fail)
    with pytest.raises(OSError):
        retention(settings, run.project_id, run.id, confirm=token)
    assert path.read_bytes() == before and file.exists()


def test_confirm_review_cleanup_preserves_admitted_and_pending(
    result: tuple[Settings, Run, Path, Path],
) -> None:
    settings, run, path, file = result
    cleanup = host_retention.discard_reviews

    def review(status: str) -> Path:
        other = run.model_copy(
            deep=True, update={"id": uuid4().hex, "complete": False, "status": status, "rows": []}
        )
        other.sources = [{"sha256": file.name}]
        target = path_for(settings, run.project_id, other.id)
        save(target, other)
        return target

    stale = review("REVIEWED")
    pending = review("REVIEWED")
    pending.with_suffix(".pending").touch()
    active = review("UNCERTAIN")
    plan = cleanup(settings, run.project_id)
    assert plan["discard_reviews"] == [stale.stem] and stale.exists()
    second = review("REVIEWED")
    with pytest.raises(ValueError, match="plan changed"):
        cleanup(settings, run.project_id, confirm=plan["confirmation"])
    with running_store(settings.data_dir), pytest.raises(BlockingIOError):
        cleanup(settings, run.project_id)
    cleanup(settings, run.project_id, confirm=cleanup(settings, run.project_id)["confirmation"])
    assert not stale.exists() and not second.exists()
    assert all(p.exists() for p in [pending, active, path, file])


def test_pipeline_recovery_after_removal(
    result: tuple[Settings, Run, Path, Path], client: ApiClient
) -> None:
    settings, run, path, file = result
    run.snapshot["pipeline"] = {}
    run.fingerprint = _fingerprint(run.snapshot)
    run.status = "FAILED"
    run.job = "parent"
    run.rows = run.rows[1:]
    save(path, run)
    plan = retention(settings, run.project_id, run.id)
    retention(settings, run.project_id, run.id, confirm=plan["confirmation"])
    assert not file.exists()
    url = f"/api/v1/projects/{run.project_id}/host/pipeline/{run.id}/recovery"
    for body in ({}, {"fingerprint": "b" * 64}):
        response = client.post(url, json=body)
        assert response.status_code == 409
        assert response.json()["detail"]["code"] == "recovery_unavailable"
    assert read(path).complete and not path.with_suffix(".pending").exists()
