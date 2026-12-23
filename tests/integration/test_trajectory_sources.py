from pathlib import Path

import pytest
from neistra_api.database import Base
from neistra_api.main import create_app
from neistra_api.settings import Settings
from neistra_api.trajectory_store import TrajectoryStore
from neistra_api.trajectory_types import TrajectoryDescriptor

from tests.support.api_client import ApiClient
from tests.support.trajectory_benchmark import generate
from tests.support.trajectory_topology import write_topologies


def test_pair_export_relink_and_failure_recovery(tmp_path: Path) -> None:
    root = tmp_path / "private"
    root.mkdir()
    pdb, _ = write_topologies(root)
    generate(root / "run", 15, 5)
    xtc = root / "run/frames.xtc"
    settings = Settings(
        data_dir=tmp_path / "store",
        trajectory_root=root,
        database_url=f"sqlite:///{tmp_path / 'store.db'}",
    )
    app = create_app(settings)
    Base.metadata.create_all(app.state.engine)
    client = ApiClient(app)
    pid = client.post("/api/v1/projects", json={"name": "Test"}).json()["id"]
    base = f"/api/v1/projects/{pid}"
    drafts = base + "/trajectories/drafts"
    draft = client.post(drafts, json={"expected_revision": 0}).json()
    assert draft["link_available"]
    url = drafts + "/" + draft["id"]
    assert client.post(url + "/commit").status_code == 422
    assert client.post(url + "/link/topology", json={"relative": "../pair.pdb"}).status_code == 422
    assert client.post(url + "/link/topology", json={"relative": pdb.name}).is_success
    result = client.request("PUT", url + "/copy/segment?name=run.xtc", content=xtc.read_bytes())
    assert result.is_success, result.text
    response = client.post(url + "/validate")
    assert response.is_success, response.text
    preview = response.json()["preview"]
    assert preview["frame_count"] == 5
    assert preview["duration_ps"] == pytest.approx(0.4)
    assert client.get(base).json()["entries"] == []
    response = client.post(url + "/commit")
    assert response.is_success, response.text
    entry = response.json()["entries"][0]
    assert entry["trajectory"] == preview and entry["locked"]
    assert client.get(url).status_code == 404
    assert str(root) not in response.text
    response = client.post(
        base + "/archive", json={"operation_id": "test", "filename_style": "neistra"}
    )
    assert response.is_success, response.text
    assert response.json()["manifest_schema_version"] == 7
    download = client.get(response.json()["artifact"]["download_url"])
    assert download.is_success
    restored = client.post(
        "/api/v1/projects/import-archive", files={"file": ("test.neistra.zip", download.content)}
    )
    assert restored.is_success, restored.text
    project = restored.json()["project"]
    descriptor = TrajectoryDescriptor.model_validate(project["entries"][0]["trajectory"])
    store = TrajectoryStore(settings)
    with pytest.raises(ValueError):
        store.resolve(descriptor.topology)
    assert store.resolve(descriptor.segments[0]).read_bytes() == xtc.read_bytes()

    moved = root / "new.pdb"
    pdb.rename(moved)
    draft = client.post(drafts, json={"expected_revision": 1, "entry_id": entry["id"]}).json()
    url = drafts + "/" + draft["id"]
    assert client.post(url + "/validate").status_code == 422
    assert client.post(url + "/link/topology", json={"relative": moved.name}).is_success
    assert client.post(url + "/validate").is_success
    updated = client.post(url + "/commit").json()["entries"][0]
    assert updated["trajectory"]["topology"]["name"] == moved.name
    assert updated["trajectory"]["segments"] == preview["segments"]
    assert updated["current_artifact_id"] == entry["current_artifact_id"]
    draft = client.post(drafts, json={"expected_revision": 2, "entry_id": entry["id"]}).json()
    url = drafts + "/" + draft["id"]
    changed = b"REMARK   1 Changed\n" + moved.read_bytes()
    assert client.request(
        "PUT", url + "/copy/topology?name=changed.pdb", content=changed
    ).is_success
    assert client.post(url + "/validate").status_code == 422
    assert client.delete(url).is_success
    assert client.get(base).json()["entries"][0]["trajectory"] == updated["trajectory"]
    assert len(list((settings.data_dir / "trajectories/copies").iterdir())) == 2
    app.state.engine.dispose()


def test_response_failure_after_commit_preserves_sources(
    client: ApiClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import neistra_api.project_service as service

    pid = client.post("/api/v1/projects", json={"name": "Test"}).json()["id"]
    base = f"/api/v1/projects/{pid}"
    drafts = base + "/trajectories/drafts"
    draft = client.post(drafts, json={"expected_revision": 0}).json()
    assert not draft["link_available"]
    url = drafts + "/" + draft["id"]
    pdb, _ = write_topologies(tmp_path)
    generate(tmp_path / "sample", 15, 3)
    for role, path in (("topology", pdb), ("segment", tmp_path / "sample/frames.dcd")):
        response = client.request(
            "PUT", f"{url}/copy/{role}?name={path.name}", content=path.read_bytes()
        )
        assert response.is_success
    preview = client.post(url + "/validate").json()["preview"]

    def broken(*args: object, **kwargs: object) -> None:
        raise RuntimeError("Simulated lost project response")

    with monkeypatch.context() as patch:
        patch.setattr(service, "project_read", broken)
        with pytest.raises(RuntimeError, match="Simulated lost project response"):
            client.post(url + "/commit")
    assert client.delete(url).status_code == 404
    assert client.get(base).json()["entries"][0]["trajectory"] == preview
    store = TrajectoryStore(client.app.state.settings)
    for source in TrajectoryDescriptor.model_validate(preview).sources:
        assert store.resolve(source).stat().st_size == source.size


def test_stale_draft_can_be_discarded_without_partial_entry(
    client: ApiClient, tmp_path: Path
) -> None:
    pid = client.post("/api/v1/projects", json={"name": "Test"}).json()["id"]
    base = f"/api/v1/projects/{pid}"
    drafts = base + "/trajectories/drafts"
    url = drafts + "/" + client.post(drafts, json={"expected_revision": 0}).json()["id"]
    assert client.post(url + "/link/topology", json={"relative": "system.pdb"}).status_code == 422
    pdb, _ = write_topologies(tmp_path)
    assert client.request(
        "PUT", url + "/copy/topology?name=p.pdb", content=pdb.read_bytes()
    ).is_success
    assert client.delete(url).is_success
    assert client.get(base).json()["entries"] == []
    assert not list((tmp_path / "trajectories/copies").iterdir())
