"""Keep restart frames in source order across playback, archive and relinking."""

import json
import struct
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from neistra_api.archive_service import ProjectArchiveService
from neistra_api.main import create_app
from neistra_api.settings import Settings

from tests.support.trajectory_benchmark import generate, positions
from tests.support.trajectory_topology import write_topologies


@pytest.mark.parametrize(("suffix", "seam"), [("xtc", "restart"), ("dcd", "uncertain")])
def test_joined_recording(tmp_path: Path, suffix: str, seam: str) -> None:
    pdb, _ = write_topologies(tmp_path)
    generate(tmp_path / "run", 15, 4)
    generate(tmp_path / "restart", 15, 6)
    first = tmp_path / "run/frames.xtc"
    second = tmp_path / f"restart/frames.{suffix}"
    settings = Settings(
        data_dir=tmp_path / "store",
        auto_create_schema=True,
        database_url=f"sqlite:///{tmp_path / 'store.db'}",
    )
    app = create_app(settings)
    with TestClient(app) as client:
        pid = client.post("/api/v1/projects", json={"name": "Run"}).json()["id"]
        base = f"/api/v1/projects/{pid}/trajectories"
        draft = base + "/drafts/"
        url = draft + client.post(draft.rstrip("/"), json={"expected_revision": 0}).json()["id"]

        def stage(endpoint: str, slot: str, path: Path) -> None:
            response = client.put(
                endpoint + "/copy/" + slot, params={"name": path.name}, content=path.read_bytes()
            )
            assert response.is_success, response.text

        stage(url, "topology", pdb)
        stage(url, "segment", second)
        stage(url, "segment3", first)
        assert (
            client.post(url + "/validate", json={"segments": ["segment", "segment"]}).status_code
            == 422
        )
        order = {"segments": ["segment3", "segment"]}
        response = client.post(url + "/validate", json=order)
        assert response.is_success, response.text
        preview = response.json()["preview"]
        assert preview["seams"] == [seam]
        assert preview["segment_frames"] == [4, 6] and preview["duration_ps"] is None
        assert client.post(url + "/commit").status_code == 422
        confirm = {"confirm_order": True}
        project = client.post(url + "/commit", json=confirm).json()
        eid = project["entries"][0]["id"]
        endpoint = base + "/" + eid
        query = {"topology": preview["topology"]["id"], "segment": preview["binding"]}
        for frame, part, local in [(3, 0, 3), (4, 1, 0), (9, 1, 5), (0, 0, 0)]:
            response = client.post(
                f"{endpoint}/frames/{frame}/display", params=query, json={"window": 3}
            )
            assert response.is_success, response.text
            body = response.content
            start = 4 + struct.unpack_from("<I", body)[0]
            header = json.loads(body[4:start])
            assert header["effective"] == 1 and header["index"] == frame
            assert header["segment"] == preview["segments"][part]["id"]
            assert header["local"] == local
            assert header["timing"] == ("inferred" if part == 1 and suffix == "dcd" else "recorded")
            xyz = np.frombuffer(body, dtype="<f4", offset=start).reshape(-1, 3)
            np.testing.assert_allclose(xyz, positions(15, local) * 10, atol=0.0051)
        with app.state.session_factory() as session:
            service = ProjectArchiveService(session, settings)
            path = tmp_path / "portable.zip"
            service.export_trajectory_archive(pid, path)
            restored = service.import_trajectory_archive(path).project.entries[0].trajectory
            assert restored and restored.segment_frames == (4, 6)
            assert restored.binding != preview["binding"]
            assert restored.boundaries == (4,)

        relink = (
            draft
            + client.post(
                draft.rstrip("/"), json={"expected_revision": project["revision"], "entry_id": eid}
            ).json()["id"]
        )
        stage(relink, "segment2", first)
        assert client.post(relink + "/validate").status_code == 422
        stage(relink, "segment2", second)
        assert client.post(relink + "/validate").is_success
        changed = client.post(relink + "/commit", json=confirm).json()["entries"][0]["trajectory"]
        assert changed["segments"][0] == preview["segments"][0]
        assert changed["binding"] != preview["binding"]
        assert client.get(endpoint + "/frames/1", params=query).status_code == 409
        query["segment"] = changed["binding"]
        assert client.get(endpoint + "/frames/4", params=query).is_success
        result = client.post(
            endpoint + "/snapshots",
            json={**query, "expected_revision": project["revision"] + 1, "index": 5},
        )
        assert result.is_success, result.text
        assert len(result.json()["entries"]) == 2
