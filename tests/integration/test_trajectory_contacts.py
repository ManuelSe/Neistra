import base64
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from neistra_api.main import create_app
from neistra_api.settings import Settings

from tests.support.trajectory_benchmark import generate
from tests.support.trajectory_topology import write_topologies


def test_displayed_contacts(tmp_path: Path) -> None:
    root = tmp_path / "links"
    root.mkdir()
    pdb, _ = write_topologies(root)
    generate(root / "run", 15, 7)
    segment = root / "run/frames.xtc"
    settings = Settings(
        data_dir=tmp_path / "store",
        auto_create_schema=True,
        trajectory_root=root,
        database_url=f"sqlite:///{tmp_path / 'store.db'}",
    )
    with TestClient(create_app(settings)) as client:
        pid = client.post("/api/v1/projects", json={"name": "Contacts"}).json()["id"]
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
        assert client.post(url + "/commit").is_success
        project = client.get(base).json()
        entry = project["entries"][0]
        source = entry["trajectory"]
        url = base + "/contacts"
        query = {"entry_id": entry["id"], "expected_artifact_id": entry["current_artifact_id"]}
        assert client.post(url, json=query).status_code == 422
        # Nonbonded oxygen atoms in two different waters.
        xyz = np.zeros((15, 3), dtype="<f4")
        xyz[:, 0] = np.arange(15) * 10
        xyz[12, 0] = xyz[9, 0] + 1.625
        sample = {
            "topology": source["topology"]["id"],
            "segment": source["segments"][0]["id"],
            "xyz_f32le": base64.b64encode(xyz.tobytes()).decode(),
        }
        response = client.post(url, json={**query, "displayed": sample})
        assert response.is_success, response.text
        assert response.json() == [
            {
                "atom_1": {"structure_id": entry["id"], "atom_id": 10},
                "atom_2": {"structure_id": entry["id"], "atom_id": 13},
                "distance": 1.625,
            }
        ]
        for change, status in [({"segment": "stale"}, 409), ({"xyz_f32le": "!" * 240}, 422)]:
            assert (
                client.post(url, json={**query, "displayed": {**sample, **change}}).status_code
                == status
            )
        xyz[0, 0] = np.nan
        sample["xyz_f32le"] = base64.b64encode(xyz.tobytes()).decode()
        assert client.post(url, json={**query, "displayed": sample}).status_code == 422
        assert client.get(base).json() == project
        assert not list(settings.data_dir.glob("contact-read-*"))
