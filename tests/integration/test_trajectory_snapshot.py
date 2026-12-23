"""Independent editable snapshots retain recorded coordinates and provenance."""

import json
import struct
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from neistra_api.main import create_app
from neistra_api.settings import Settings

from tests.support.trajectory_benchmark import generate, positions
from tests.support.trajectory_topology import write_topologies


def test_snapshot_across_restart_is_raw_independent_and_editable(tmp_path: Path) -> None:
    root = tmp_path / "inputs"
    root.mkdir()
    write_topologies(root)
    generate(root / "a", 15, 4)
    generate(root / "b", 15, 7)
    settings = Settings(
        data_dir=tmp_path / "store",
        auto_create_schema=True,
        trajectory_root=root,
        database_url=f"sqlite:///{tmp_path / 'store.db'}",
    )
    with TestClient(create_app(settings)) as client:
        pid = client.post("/api/v1/projects", json={"name": "Snapshots"}).json()["id"]
        base = f"/api/v1/projects/{pid}"
        drafts = base + "/trajectories/drafts"
        draft = drafts + "/" + client.post(drafts, json={"expected_revision": 0}).json()["id"]
        for role, name in [
            ("topology", "pair.prmtop"),
            ("segment", "a/frames.dcd"),
            ("segment2", "b/frames.dcd"),
        ]:
            response = client.post(draft + "/link/" + role, json={"relative": name})
            assert response.is_success, response.text
        response = client.post(draft + "/validate", json={"segments": ["segment", "segment2"]})
        assert response.is_success, response.text
        response = client.post(draft + "/commit", json={"confirm_order": True})
        assert response.is_success, response.text
        original = client.get(base).json()["entries"][0]
        source = original["trajectory"]
        path = base + "/trajectories/" + original["id"]
        ids = {"topology": source["topology"]["id"], "segment": source["binding"]}
        frames = path + "/frames/7"
        recorded = client.get(frames, params=ids).content
        offset = 4 + struct.unpack_from("<I", recorded)[0]
        expected = np.frombuffer(recorded, dtype="<f4", offset=offset).reshape(-1, 3)
        np.testing.assert_allclose(expected, positions(15, 3) * 10, atol=1e-6)
        display = client.post(
            frames + "/display",
            params=ids,
            json={
                "fit": "selection",
                "fit_ids": [1, 2, 3, 4],
                "center": "system",
                "window": 5,
            },
        )
        assert display.is_success, display.text
        end = 4 + struct.unpack_from("<I", display.content)[0]
        assert json.loads(display.content[4:end])["effective"] == 5
        assert display.content[end:] != recorded[offset:]

        payload = {"expected_revision": 1, "index": 7, **ids}
        for change, status in [
            ({"index": 11}, 422),
            ({"segment": source["segments"][0]["id"]}, 409),
            ({"topology": "stale"}, 409),
            ({"index": False}, 422),
        ]:
            assert (
                client.post(path + "/snapshots", json={**payload, **change}).status_code == status
            )
        created = client.post(path + "/snapshots", json=payload)
        assert created.is_success, created.text
        assert client.post(path + "/snapshots", json=payload).status_code == 409
        entry = next(e for e in created.json()["entries"] if e["id"] != original["id"])
        assert not entry["locked"] and not entry.get("trajectory")
        assert entry["current_artifact_id"] != original["current_artifact_id"]
        copy = base + "/entries/" + entry["id"]
        immutable = client.get(copy + "/original").content
        structure = json.loads(immutable)
        assert "trajectory_groups" not in structure["metadata"]
        facts = structure["metadata"]["trajectory_snapshot"]
        assert (facts["frame"], facts["segment_number"], facts["segment_frame"]) == (8, 2, 4)
        assert facts["segment_sha256"] == source["segments"][1]["sha256"]
        assert facts["time_ps"] == pytest.approx(0.5, abs=1e-6)
        assert facts["basis"] == "recorded" and facts["transformations"] == []
        assert facts["averaging_window"] == 1 and facts["box_angstrom"][0][0] == pytest.approx(220)
        np.testing.assert_array_equal([a["coordinates"] for a in structure["atoms"]], expected)
        np.testing.assert_array_equal(structure["conformers"][0]["coordinates"], expected)
        export = client.post(copy + "/exports", json={"format": "xyz", "acknowledge_losses": True})
        assert export.is_success, export.text
        lines = client.get(export.json()["artifact"]["download_url"]).text.splitlines()
        np.testing.assert_allclose(
            [[float(x) for x in row.split()[1:4]] for row in lines[2:]], expected, atol=1e-5
        )
        edit = client.post(
            copy + "/model-edits",
            json={
                "expected_revision": 2,
                "expected_artifact_id": entry["current_artifact_id"],
                "selection": {
                    "schema_version": 1,
                    "atoms": [{"structure_id": entry["id"], "atom_id": 1}],
                    "granularity": "atom",
                    "source": "viewer",
                },
                "action": {"operation": "atom.element", "element": "P"},
            },
        )
        assert edit.is_success, edit.text
        assert client.get(copy + "/structure").json()["structure"]["atoms"][0]["element"] == "P"
        assert client.get(copy + "/original").content == immutable
        replay = client.get(frames, params=ids).content
        assert replay[4 + struct.unpack_from("<I", replay)[0] :] == recorded[offset:]
        assert client.post(base + "/history/undo", json={"expected_revision": 3}).is_success
        assert client.get(copy + "/structure").json()["structure"] == structure
        (root / "b/frames.dcd").unlink()
        unavailable = client.post(path + "/snapshots", json={**payload, "expected_revision": 4})
        assert unavailable.status_code == 422
        # The first part still exists, but validation requires the entire binding.
        first = client.post(
            path + "/snapshots", json={**payload, "expected_revision": 4, "index": 0}
        )
        assert first.status_code == 422
        assert client.delete(
            base + "/entries/" + original["id"], params={"expected_revision": 4}
        ).is_success
        assert client.get(copy + "/structure").json()["structure"] == structure
