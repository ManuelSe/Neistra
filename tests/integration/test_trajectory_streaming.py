import json
import struct
from pathlib import Path

import numpy as np
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from neistra_api.main import create_app
from neistra_api.settings import Settings
from neistra_api.trajectory_stream import FrameStream, nearest_time
from neistra_api.trajectory_types import TrajectoryDescriptor
from neistra_core.trajectory.reader import TrajectoryReader

from tests.support.trajectory_benchmark import generate, positions
from tests.support.trajectory_topology import write_topologies


@pytest.mark.parametrize("suffix", ["xtc", "dcd"])
def test_binary_seeks_reopen_recovery(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, suffix: str
) -> None:
    root = tmp_path / "links"
    root.mkdir()
    pdb, _ = write_topologies(root)
    generate(root / "run", 15, 7)
    segment = root / f"run/frames.{suffix}"
    settings = Settings(
        data_dir=tmp_path / "store",
        auto_create_schema=True,
        trajectory_root=root,
        database_url=f"sqlite:///{tmp_path / 'store.db'}",
    )
    with TestClient(create_app(settings)) as client:
        pid = client.post("/api/v1/projects", json={"name": "Seeks"}).json()["id"]
        base = f"/api/v1/projects/{pid}"
        drafts = base + "/trajectories/drafts"
        url = drafts + "/" + client.post(drafts, json={"expected_revision": 0}).json()["id"]
        for key, path in [("topology", pdb), ("segment", segment)]:
            assert client.post(
                url + "/link/" + key,
                json={
                    "relative": path.relative_to(root).as_posix(),
                },
            ).is_success
        assert client.post(url + "/validate").is_success
        project = client.post(url + "/commit").json()
        project = client.get(base).json()
        entry = project["entries"][0]
        source = entry["trajectory"]
        query = {"topology": source["topology"]["id"], "segment": source["segments"][0]["id"]}
        frames = base + f"/trajectories/{entry['id']}/frames/"
        assert client.get(frames + "7", params=query).status_code == 416
        assert client.get(frames + "0", params={**query, "segment": "stale"}).status_code == 409
        for i, index in enumerate([6, 0, 3, 1, 2, 3, 4, 5, 6]):
            response = client.get(frames + str(index), params=query)
            assert response.is_success, response.text
            assert response.headers["cache-control"] == "no-store"
            packet = response.content
            offset = 4 + struct.unpack_from("<I", packet)[0]
            assert offset % 4 == 0
            facts = json.loads(packet[4:offset])
            assert facts["index"] == index
            assert facts["access"] == ("active" if i else "warm")
            assert facts["time_ps"] == pytest.approx(0.2 + index * 0.1, abs=1e-6)
            assert facts["segment"] == query["segment"]
            assert facts["box"][0] == pytest.approx(220)
            xyz = np.frombuffer(packet, dtype="<f4", offset=offset).reshape(-1, 3)
            np.testing.assert_allclose(xyz, positions(15, index) * 10, atol=0.0051)
        display = frames + "3/display"
        transformed = client.post(
            display,
            params=query,
            json={
                "pbc": "whole",
                "center": "system",
                "show_box": True,
            },
        )
        assert transformed.is_success, transformed.text
        body = transformed.content
        start = 4 + struct.unpack_from("<I", body)[0]
        metadata = json.loads(body[4:start])
        centered = np.frombuffer(body, dtype="<f4", offset=start).reshape(-1, 3)
        np.testing.assert_allclose(centered.mean(axis=0), np.zeros(3), atol=1e-6)
        np.testing.assert_allclose(
            centered - metadata["origin"], positions(15, 3) * 10, atol=0.0051
        )
        recorded = client.get(frames + "3", params=query).content
        offset = 4 + struct.unpack_from("<I", recorded)[0]
        np.testing.assert_allclose(
            np.frombuffer(recorded, dtype="<f4", offset=offset).reshape(-1, 3),
            positions(15, 3) * 10,
            atol=0.0051,
        )
        assert (
            client.post(
                display, params=query, json={"fit": "selection", "fit_ids": [1, 2, 16]}
            ).status_code
            == 422
        )
        averaged = client.post(display, params=query, json={"window": 3})
        assert averaged.is_success, averaged.text
        offset = 4 + struct.unpack_from("<I", averaged.content)[0]
        assert json.loads(averaged.content[4:offset])["effective"] == 3
        np.testing.assert_allclose(
            np.frombuffer(averaged.content, dtype="<f4", offset=offset).reshape(-1, 3),
            np.mean([positions(15, i) * 10 for i in (2, 3, 4)], axis=0),
            atol=0.0051,
        )
        assert client.post(display, params=query, json={"window": 4}).status_code == 422
        time_url = base + f"/trajectories/{entry['id']}/time"
        assert client.get(time_url, params={**query, "time_ps": 0.387}).json() == {"index": 2}
        assert client.get(time_url, params={**query, "time_ps": 0}).status_code == 422
        assert client.get(base).json() == project
        with monkeypatch.context() as patch:
            original = FrameStream._binding
            calls = 0

            def relink(stream: FrameStream, project: str, entry: str) -> TrajectoryDescriptor:
                nonlocal calls
                value = original(stream, project, entry)
                calls += 1
                return value if calls == 1 else value.model_copy(update={"warnings": ("moved",)})

            patch.setattr(FrameStream, "_binding", relink)
            assert client.get(frames + "5", params=query).status_code == 409

        def fail(self: TrajectoryReader, index: int) -> None:
            raise ValueError("Decoder stopped.")

        with monkeypatch.context() as patch:
            patch.setattr(TrajectoryReader, "read", fail)
            assert client.get(frames + "0", params=query).status_code == 422
        assert client.get(frames + "0", params=query).is_success

    (cache,) = (settings.data_dir / "trajectories/indexes").glob("*.idx")
    cache.write_bytes(b"bad checksum")
    with TestClient(create_app(settings)) as client:
        response = client.get(frames + "3", params=query)
        assert response.is_success and b'"access":"cold"' in response.content
        segment.write_bytes(segment.read_bytes()[:-1])
        response = client.get(frames + "3", params=query)
        assert response.status_code == 422 and "changed" in response.text


def test_abort_queued_seek_before_io(tmp_path: Path) -> None:
    settings = Settings(data_dir=tmp_path, database_url="sqlite://")
    stream = FrameStream(settings, create_app(settings).state.session_factory)
    with pytest.raises(HTTPException) as cancelled:
        stream.fetch("p", "e", 1, "t", "s", lambda: True)
    assert cancelled.value.status_code == 499
    assert stream.reader is None


def test_irregular_timeline() -> None:
    times = np.array([100.0, 101.0, 110.0, 111.0])
    assert [nearest_time(times, t) for t in (100, 103, 105.5, 110, 111)] == [0, 1, 1, 2, 3]
    for invalid in (None, np.array([1.0, 1.0]), np.array([5.0, 4.0]), np.array([np.nan])):
        with pytest.raises(ValueError, match="increasing"):
            nearest_time(invalid, 1)
