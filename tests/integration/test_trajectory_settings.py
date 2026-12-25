"""Installation authorization, folder browsing and recording-source lifecycle."""

import os
import shutil
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from neistra_api.main import create_app
from neistra_api.settings import Settings
from neistra_api.trajectory_folders import Update, registry, save
from neistra_api.trajectory_store import TrajectoryStore

from tests.support.trajectory_benchmark import generate
from tests.support.trajectory_topology import write_topologies

URL = "/api/v1/settings/trajectories"
ORIGIN = "http://127.0.0.1:9187"
LOCAL = ("127.0.0.1", 4291)
REMOTE = ("192.0.2.7", 4291)
HEADERS = {"Origin": ORIGIN}


@pytest.fixture
def config(tmp_path: Path) -> Settings:
    return Settings(
        data_dir=tmp_path / "private",
        auto_create_schema=True,
        database_url=f"sqlite:///{tmp_path / 'api.db'}",
        standalone_origin=ORIGIN,
        local_settings=True,
    )


def _client(config: Settings, address: tuple[str, int] = LOCAL) -> TestClient:
    return TestClient(create_app(config), base_url=ORIGIN, client=address)


def _add(path: Path) -> dict[str, object]:
    return {"revision": "initial", "keep": [], "add": [str(path)]}


def test_local_authority_and_restart(config: Settings, tmp_path: Path) -> None:
    roots = [tmp_path / label for label in ["proteins", "production"]]
    for root in roots:
        root.mkdir()
    with _client(config) as client:
        initial = client.get(URL)
        assert initial.headers["cache-control"] == "no-store"
        assert initial.json() == {
            "revision": "initial",
            "editable": True,
            "managed": False,
            "proof_required": False,
            "reason": None,
            "folders": [],
            "topology": "copy",
            "segments": "link",
            "infer": True,
        }
        payload = {
            "revision": "initial",
            "keep": [],
            "add": list(map(str, roots)),
            "infer": False,
            "topology": "link",
            "segments": "copy",
        }
        result = client.put(URL, json=payload, headers=HEADERS)
        assert result.is_success, result.text
        assert client.put(URL, json=payload, headers=HEADERS).status_code == 409
        state = result.json()
        assert state["revision"] != "initial"
        assert [f["path"] for f in state["folders"]] == payload["add"]
        assert not state["infer"] and state["topology"] == "link" and state["segments"] == "copy"
        if os.name == "posix":
            assert not (config.data_dir / "trajectories/settings.json").stat().st_mode & 0o077
    with _client(config) as restarted:
        assert restarted.get(URL).json() == state
    with _client(config, REMOTE) as remote:
        response = remote.get(URL)
        assert str(tmp_path) not in response.text
        assert not response.json()["editable"]
        assert remote.put(URL, json=payload, headers=HEADERS).status_code == 403


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Origin": "null"},
        {"Origin": "http://localhost:9187"},
        {"Origin": ORIGIN, "Host": "elsewhere.example"},
        {"Origin": ORIGIN, "X-Forwarded-For": "127.0.0.1"},
        {"Origin": ORIGIN, "X-Forwarded-Proto": "http"},
        {"Origin": ORIGIN, "Forwarded": "for=127.0.0.1"},
        {"Origin": ORIGIN, "Via": "1.1 proxy"},
    ],
)
def test_reject_ambiguous_requests(config: Settings, headers: dict[str, str]) -> None:
    with _client(config) as client:
        assert client.put(URL, json=_add(Path("/")), headers=headers).status_code == 403
    assert not (config.data_dir / "trajectories/settings.json").exists()


def test_network_bind_and_dev_operator(config: Settings, tmp_path: Path) -> None:
    root = tmp_path / "external"
    root.mkdir()
    update = _add(root)
    with _client(replace(config, local_settings=False)) as network:
        assert not network.get(URL).json()["editable"]
        assert network.put(URL, json=update, headers=HEADERS).status_code == 403
    dev = replace(config, standalone_origin=None, local_settings=False)
    with _client(dev) as client:
        response = client.get(URL)
        assert response.json()["proof_required"]
        keyfile = config.data_dir / "trajectories/settings.key"
        key = keyfile.read_text()
        assert len(key) == 64 and key not in response.text
        if os.name == "posix":
            assert not keyfile.stat().st_mode & 0o077
        for proof in [None, "fake"]:
            assert (
                client.put(URL, json={**update, "proof": proof}, headers=HEADERS).status_code == 403
            )
        update["proof"] = key
        result = client.put(URL, json=update, headers=HEADERS)
        assert result.is_success and key not in result.text
        assert key not in (keyfile.parent / "settings.json").read_text()
    with _client(dev, REMOTE) as remote:
        assert remote.put(URL, json=update, headers=HEADERS).status_code == 403


def test_invalid_roots_and_corruption(config: Settings, tmp_path: Path) -> None:
    root = tmp_path / "external"
    root.mkdir()
    file = root / "data.dcd"
    file.write_bytes(b"data")
    alias = tmp_path / "alias"
    alias.symlink_to(root, target_is_directory=True)
    with _client(config) as client:
        for bad in [tmp_path, config.data_dir, tmp_path / "missing", Path("relative"), file, alias]:
            result = client.put(URL, json=_add(bad), headers=HEADERS)
            assert result.status_code == 422 and str(tmp_path) not in result.text
        if os.name == "posix":
            child = config.data_dir / "nested"
            child.mkdir(parents=True)
            for target in (config.data_dir, config.data_dir.parent, child):
                ambiguous = Path("/" + str(target))
                assert ambiguous.anchor == "//"
                assert client.put(URL, json=_add(ambiguous), headers=HEADERS).status_code == 422
        duplicate = {**_add(root), "add": [str(root), str(root)]}
        assert client.put(URL, json=duplicate, headers=HEADERS).status_code == 422
        state = client.put(URL, json=_add(root), headers=HEADERS).json()
        identity = state["folders"][0]["id"]
        store = TrajectoryStore(config)
        source = store.link(file.name, root_id=identity)
        store.publish(source)
        saved = config.data_dir / "trajectories/settings.json"
        saved.write_text('{"version": 99, "private": "/secret"}')
        failure = client.get(URL)
        assert failure.status_code == 422 and "secret" not in failure.text
        assert client.put(URL, json=_add(root), headers=HEADERS).status_code == 422
        with pytest.raises(ValueError, match="unreadable"):
            store.resolve(source)
        pid = client.post("/api/v1/projects", json={"name": "upload"}).json()["id"]
        path = f"/api/v1/projects/{pid}/trajectories/drafts"
        draft = client.post(path, json={"expected_revision": 0}).json()
        assert not draft["link_available"]
        assert client.put(
            f"{path}/{draft['id']}/copy/segment?name=x.dcd", content=b"data"
        ).is_success


def test_browse_authorized_folders_only(config: Settings, tmp_path: Path) -> None:
    root = tmp_path / "authorized"
    child = root / "simulation"
    child.mkdir(parents=True)
    (root / "secret.key").write_bytes(b"key")
    (root / "sample.PDB").write_bytes(b"pdb")
    (root / "run.dcd").write_bytes(b"dcd")
    (root / "empty.xtc").touch()
    (root / "redirect").symlink_to(tmp_path, target_is_directory=True)
    (root / "redirect.pdb").symlink_to(root / "secret.key")
    for i in range(205):
        (child / f"pair-{i}.xtc").write_bytes(b"xtc")
    state = save(config, Update.model_validate(_add(root)))
    key = state.folders[0].id
    with _client(config, REMOTE) as client:
        query = {"root": key, "kind": "topology"}
        url = URL + "/browse"
        result = client.get(url, params=query)
        assert result.headers["cache-control"] == "no-store"
        assert result.json() == {
            "entries": [
                {"name": "simulation", "directory": True, "size": 0},
                {"name": "sample.PDB", "directory": False, "size": 3},
            ],
            "next": None,
        }
        for relative in ["..", "redirect", ".", "simulation//", "/absolute", "C:", "run.dcd"]:
            failed = client.get(url, params={**query, "relative": relative})
            assert failed.status_code == 422 and str(root) not in failed.text
        assert client.get(url, params={**query, "root": "a" * 64}).status_code == 422
        query.update(kind="segment", relative="simulation")
        first = client.get(url, params=query).json()
        assert first["next"] == 200
        second = client.get(url, params={**query, "offset": first["next"]}).json()
        assert second["next"] is None
        assert len({item["name"] for item in first["entries"] + second["entries"]}) == 205

    root.rename(tmp_path / "old")
    shutil.copytree(tmp_path / "old", root, symlinks=True)
    with _client(config) as client:
        assert not client.get(URL).json()["folders"][0]["available"]
        assert client.get(url, params=query).status_code == 422
        with pytest.raises(ValueError, match="unavailable"):
            TrajectoryStore(config).link("run.dcd", root_id=key)


def test_managed_override_and_legacy_grant(config: Settings, tmp_path: Path) -> None:
    local = tmp_path / "local"
    managed = tmp_path / "managed"
    for path in [local, managed]:
        path.mkdir()
        (path / "file.pdb").write_text("sample")
    user = save(config, Update.model_validate(_add(local)))
    operator = replace(config, trajectory_root=managed)
    store = TrajectoryStore(operator)
    old = store.link("file.pdb")
    store.publish(old)
    with _client(operator) as client:
        response = client.get(URL).json()
        assert response["managed"] and not response["editable"]
        assert len(response["folders"]) == 1 and response["folders"][0]["name"] == managed.name
        assert client.put(URL, json=_add(local), headers=HEADERS).status_code == 403
        with pytest.raises(ValueError, match="unavailable"):
            store.link("file.pdb", root_id=user.folders[0].id)
        assert TrajectoryStore(operator).resolve(old) == managed / "file.pdb"
        with pytest.raises(ValueError, match="unavailable"):
            TrajectoryStore(config).resolve(old)
    assert registry(config) == user


def test_mixed_sources_and_revocation_while_active(config: Settings, tmp_path: Path) -> None:
    root = tmp_path / "simulation"
    root.mkdir()
    pdb, _ = write_topologies(root)
    generate(root / "run", 15, 7)
    with _client(config) as client:
        pid = client.post("/api/v1/projects", json={"name": "test"}).json()["id"]
        project = f"/api/v1/projects/{pid}"
        drafts = f"{project}/trajectories/drafts"
        draft = client.post(drafts, json={"expected_revision": 0}).json()
        assert not draft["link_available"]
        url = drafts + "/" + draft["id"]
        settings = client.put(URL, json=_add(root), headers=HEADERS).json()
        key = settings["folders"][0]["id"]
        assert client.get(url).json()["link_available"]
        for role, relative, mode in [
            ("topology", pdb.name, "copy"),
            ("segment", "run/frames.dcd", "link"),
        ]:
            pair = {"relative": relative, "mode": mode}
            assert client.post(f"{url}/link/{role}", json=pair).status_code == 422
            result = client.post(f"{url}/link/{role}", json={**pair, "root": key})
            assert result.is_success, result.text
            assert result.json()["sources"][role]["mode"] == mode
        assert client.post(url + "/validate").is_success
        published = client.post(url + "/commit")
        assert key not in published.text and str(tmp_path) not in published.text
        entry = published.json()["entries"][0]
        recording = entry["trajectory"]
        query = {"topology": recording["topology"]["id"], "segment": recording["segments"][0]["id"]}
        frame = f"{project}/trajectories/{entry['id']}/frames/0"
        pdb.unlink()
        assert client.get(frame, params=query).is_success
        revoke = {"revision": settings["revision"], "keep": [], "add": []}
        removed = client.put(URL, json=revoke, headers=HEADERS).json()
        assert client.get(frame, params=query).status_code == 422
        restore = {**_add(root), "revision": removed["revision"]}
        assert client.put(URL, json=restore, headers=HEADERS).is_success
        assert client.get(frame, params=query).is_success


def test_rollback_server_copy_on_revocation(config: Settings, tmp_path: Path) -> None:
    root = tmp_path / "external"
    root.mkdir()
    file = root / "frame.xtc"
    file.write_bytes(b"data")
    state = save(config, Update.model_validate(_add(root)))

    def revoke(done: int, size: int) -> None:
        if done == size:
            save(config, Update(revision=state.revision, keep=[], add=[]))

    with pytest.raises(ValueError, match="disabled"):
        TrajectoryStore(config).copy_local(file.name, revoke, root_id=state.folders[0].id)
    for name in ["copies", "grants", "pending"]:
        assert not any((config.data_dir / "trajectories" / name).iterdir())
    assert file.read_bytes() == b"data"


def test_ancestor_redirect_after_grant(config: Settings, tmp_path: Path) -> None:
    parent = tmp_path / "folder"
    root = parent / "simulation"
    root.mkdir(parents=True)
    (root / "data.pdb").write_bytes(b"data")
    state = save(config, Update.model_validate(_add(root)))
    store = TrajectoryStore(config)
    source = store.link("data.pdb", root_id=state.folders[0].id)
    store.publish(source)
    target = tmp_path / "renamed"
    parent.rename(target)
    parent.symlink_to(target, target_is_directory=True)
    with pytest.raises(ValueError, match="redirect"):
        store.resolve(source)
