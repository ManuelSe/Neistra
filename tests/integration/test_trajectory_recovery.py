"""Recompute evidence on restore, retain the accepted graph across reader lifetimes."""

import json
import struct
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from neistra_api.archive_service import ProjectArchiveService
from neistra_api.main import create_app
from neistra_api.settings import Settings
from neistra_api.trajectory_connectivity import KEY, saved_frame
from neistra_api.trajectory_publication import validate_recording

from tests.support.trajectory_water import water_pair


@pytest.mark.parametrize("infer", [True, False])
def test_recovery_across_restore_and_relink(tmp_path: Path, infer: bool) -> None:
    pdb, xtc = water_pair(tmp_path)
    cfg = Settings(
        data_dir=tmp_path / "store",
        auto_create_schema=True,
        database_url=f"sqlite:///{tmp_path / 'store.db'}",
    )
    with TestClient(create_app(cfg)) as client:
        pid = client.post("/api/v1/projects", json={"name": "Water"}).json()["id"]
        drafts = f"/api/v1/projects/{pid}/trajectories/drafts"
        draft = drafts + "/" + client.post(drafts, json={"expected_revision": 0}).json()["id"]
        for role, path in (("topology", pdb), ("segment", xtc)):
            r = client.put(
                draft + "/copy/" + role, params={"name": path.name}, content=path.read_bytes()
            )
            assert r.is_success, r.text
        for choice in (not infer, infer):
            r = client.post(
                draft + "/validate",
                json={"segments": ["segment"], "connectivity": {"infer": choice}},
            )
            assert r.is_success, r.text
            evidence = r.json()["connectivity"]
            if choice:
                assert evidence["counts"]["template"] == 2
                assert evidence["unresolved"] == 0
            else:
                assert evidence is None
        r = client.post(draft + "/commit")
        assert r.is_success, r.text
        entry = r.json()["entries"][0]
        assert entry["bond_count"] == (2 if infer else 0)
        relink = (
            drafts
            + "/"
            + client.post(drafts, json={"expected_revision": 1, "entry_id": entry["id"]}).json()[
                "id"
            ]
        )
        r = client.post(
            relink + "/validate",
            json={"segments": ["segment"], "connectivity": {"infer": not infer}},
        )
        assert r.is_success, r.text
        assert bool(r.json()["connectivity"]) == infer
        assert client.post(relink + "/commit").is_success

    app = create_app(cfg)
    with TestClient(app) as client:
        if infer:
            stored = saved_frame(app.state.session_factory, cfg, pid, entry["id"])
            changed = stored.model_copy(deep=True)
            changed.metadata[KEY]["samples"] = []
            with pytest.raises(ValueError, match="recording"):
                validate_recording(stored, changed)
        with app.state.session_factory() as session:
            service = ProjectArchiveService(session, cfg)
            archive = tmp_path / "water.neistra.zip"
            service.export_trajectory_archive(pid, archive)
            with archive.open("rb") as stream:
                restored = service.import_trajectory_archive(stream).project
        item = restored.entries[0]
        source = item.trajectory
        assert source
        endpoint = f"/api/v1/projects/{restored.id}/trajectories/{item.id}"
        ids = {"topology": source.topology.id, "segment": source.binding}
        frames = endpoint + "/frames/2"
        assert client.get(frames, params=ids).is_success
        for display in ({"pbc": "whole"}, {"window": 5}):
            r = client.post(frames + "/display", params=ids, json=display)
            if not infer:
                assert r.status_code == 422 and "connectivity" in r.text
                continue
            assert r.is_success, r.text
            offset = 4 + struct.unpack_from("<I", r.content)[0]
            assert json.loads(r.content[4:offset])["effective"] == display.get("window", 1)
            xyz = np.frombuffer(r.content, dtype="<f4", offset=offset).reshape(-1, 3)
            np.testing.assert_allclose(xyz[1] - xyz[0], [0.96, 0, 0], atol=1e-5)
        r = client.post(
            endpoint + "/snapshots",
            json={
                "expected_revision": restored.revision,
                "index": 2,
                **ids,
            },
        )
        assert r.is_success, r.text
        snapshot = next(e for e in r.json()["entries"] if e["id"] != item.id)
        assert snapshot["bond_count"] == (2 if infer else 0)
        assert "CONECT" not in pdb.read_text()


def test_shared_sources_do_not_share_transform(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from fastapi import HTTPException
    from neistra_api.trajectory_publication import inspect_pair
    from neistra_api.trajectory_store import TrajectoryStore
    from neistra_api.trajectory_stream import DisplayRequest, FrameStream
    from neistra_core.trajectory.connectivity import ConnectivityOptions

    pdb, xtc = water_pair(tmp_path)
    cfg = Settings(data_dir=tmp_path / "store", database_url="sqlite://", trajectory_root=tmp_path)
    store = TrajectoryStore(cfg)
    topology, segment = store.link(pdb.name), store.link(xtc.name)
    store.publish(topology)
    store.publish(segment)
    source, raw = inspect_pair(store, topology, segment, lambda *_: None)
    _, recovered = inspect_pair(store, topology, segment, lambda *_: None, ConnectivityOptions())
    stream = FrameStream(cfg, create_app(cfg).state.session_factory)
    monkeypatch.setattr(stream, "_binding", lambda *args: source)
    monkeypatch.setattr(
        "neistra_api.trajectory_stream.saved_frame",
        lambda factory, settings, pid, eid: raw if eid == "raw" else recovered,
    )

    def display(entry: str) -> bytes:
        return stream.fetch(
            "p",
            entry,
            2,
            topology.id,
            segment.id,
            lambda: False,
            display=DisplayRequest(pbc="whole"),
        )

    try:
        assert display("reviewed")
        with pytest.raises(HTTPException) as failure:
            display("raw")
        assert failure.value.status_code == 422
        assert display("reviewed")
    finally:
        stream.expire(True)
