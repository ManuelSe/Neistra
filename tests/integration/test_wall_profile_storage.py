"""Pocket walls require archive schema 5 and the 0019 project writer."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from neistra_api.archive_service import ArchiveValidationError, read_project_archive
from neistra_api.database import create_database_engine, create_session_factory
from neistra_api.models import CommandRecord, Project, Scene, StructureEntry
from neistra_api.schemas import PocketSurfaceSource, SelectionPocketSurface
from neistra_api.viewer_state import default_viewer_settings
from pydantic import ValidationError

from tests.integration.test_archive_roundtrip import export_archive, import_archive, upload
from tests.integration.test_assignment_archives import LIMITS
from tests.integration.test_ligand_archives import rewritten
from tests.integration.test_ligand_property_migration import ROOT
from tests.integration.test_local_channel_migration import snapshot
from tests.integration.test_pocket_surfaces import save_scene
from tests.support.api_client import ApiClient


def _source(entry: str, profile: str = "pocket-v2") -> dict[str, Any]:
    return {
        "kind": "pocket", "profile": profile, "radius": 5.5,
        "seed_atom_references": [{"structure_id": entry, "atom_id": i} for i in (1, 2, 3)],
    }


def test_only_current_pocket_objects_support_single_entry_wall_seeds() -> None:
    source = _source("a")
    del source["kind"]
    with pytest.raises(ValidationError):
        SelectionPocketSurface.model_validate(source)
    assert PocketSurfaceSource.model_validate(source).profile == "pocket-v2"
    source["seed_atom_references"][-1]["structure_id"] = "b"
    with pytest.raises(ValidationError, match="one entry"):
        PocketSurfaceSource.model_validate(source)
    del source["profile"]
    assert PocketSurfaceSource.model_validate(source).profile == "pocket-v1"
    assert SelectionPocketSurface.model_validate(source).profile == "pocket-v1"


@pytest.mark.parametrize("scene_only", [False, True])
def test_hidden_wall_requires_schema_five_and_remaps_seed_entry(
    client: ApiClient, scene_only: bool,
) -> None:
    created = client.post("/api/v1/projects", json={"name": "Walls"}).json()
    project = upload(client, created["id"], 0, ["protein_editing.pdb", "ethanol.mol"]).json()[
        "project"
    ]
    ids = {e["source_format"]: e["id"] for e in project["entries"]}
    root = f"/api/v1/projects/{project['id']}"
    response = client.post(f"{root}/surfaces", json={
        "expected_revision": project["revision"],
        "surfaces": [{"entry_id": ids["pdb"], "source": _source(ids["mol"])}],
    })
    assert response.status_code == 200, response.text
    project = response.json()
    receptor = next(e for e in project["entries"] if e["id"] == ids["pdb"])
    obj, = receptor["viewer_settings"]["surface_objects"]
    path = f"{root}/entries/{ids['pdb']}/surfaces/{obj['id']}"
    hidden = client.request("PATCH", path, json={
        "expected_revision": project["revision"], "visible": False,
    })
    assert hidden.status_code == 200, hidden.text
    if scene_only:
        scene = save_scene(client, hidden.json(), [])
        removed = client.request("DELETE", path, json={"expected_revision": scene["revision"]})
        assert removed.status_code == 200, removed.text
    exported = export_archive(client, project["id"], "walls")
    assert exported["manifest_schema_version"] == 5
    data = client.get(exported["artifact"]["download_url"]).content
    restored = import_archive(client, data)["project"]
    new_ids = {e["source_format"]: e["id"] for e in restored["entries"]}
    assert ids["mol"] != new_ids["mol"]
    views = restored["scenes"][0]["entry_states"] if scene_only else restored["entries"]
    owner = next(e for e in views if e["entry_id" if scene_only else "id"] == new_ids["pdb"])
    copied, = owner["viewer_settings"]["surface_objects"]
    assert copied["source"] == _source(new_ids["mol"])
    assert not copied["visible"]

    for version in (1, 2, 3, 4):
        def downgrade(manifest: dict[str, Any], target: int = version) -> None:
            manifest["schema_version"] = target
            for entry in manifest["entries"]:
                del entry["current_artifact_id"]
                if target < 3:
                    del entry["ligand_designation"], entry["designation_source_file"]
            if target == 1:
                states = manifest["entries"] + [
                    state for scene in manifest["scenes"] for state in scene["entry_states"]
                ]
                for state in states:
                    settings = state["viewer_settings"]
                    del settings["schema_version"]
                    for obj in settings.pop("surface_objects"):
                        source = obj["source"]
                        del source["kind"]
                        settings["selection_pocket_surface"] = source

        message = "pocket-v1" if version == 1 else "require archive schema 5"
        with pytest.raises(ArchiveValidationError, match=message):
            read_project_archive(rewritten(data, downgrade), LIMITS)


def _view(profile: str) -> dict[str, Any]:
    settings = default_viewer_settings("protein")
    settings["surface_objects"] = [{
        "id": "22222222-2222-4222-8222-222222222222", "name": "Pocket",
        "source": _source("e", profile), "visible": False,
    }]
    return {"entry_id": "e", "visible": True, "viewer_settings": settings}


ACTIONS = (
    "entry.create", "entry.update", "entry.molecule",
    "entries.viewer_state", "scene.create", "scene.update",
)


def _action(kind: str, view: dict[str, Any]) -> dict[str, Any]:
    if kind == "entry.create":
        return {"kind": kind, "entry": view}
    if kind == "entries.viewer_state":
        return {"kind": kind, "values": [view]}
    if kind in {"scene.create", "scene.update"}:
        key = "scene" if kind == "scene.create" else "values"
        return {"kind": kind, key: {"entry_states": [view]}}
    return {"kind": kind, "values": view}


@pytest.mark.parametrize("location", [
    "compatible", "live", "scene", "checkpoint entry", "checkpoint scene",
    *(f"{direction} {kind}" for direction in ("forward", "inverse") for kind in ACTIONS),
])
def test_downgrade_scans_hidden_walls_without_changing_v1_state(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, location: str,
) -> None:
    url = f"sqlite:///{tmp_path}/store.db"
    monkeypatch.setenv("NEISTRA_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("NEISTRA_DATABASE_URL", url)
    config = Config()
    config.set_main_option("script_location", str(ROOT / "apps/api/migrations"))
    command.upgrade(config, "head")
    engine = create_database_engine(url)

    def view(path: str) -> dict[str, Any]:
        return _view("pocket-v2" if path == location else "pocket-v1")

    def history(direction: str) -> list[dict[str, Any]]:
        return [_action(kind, view(f"{direction} {kind}")) for kind in ACTIONS]

    with create_session_factory(engine)() as session:
        session.add(Project(id="p", name="Storage", checkpoint_state={
            "schema_version": 3, "entries": [view("checkpoint entry")],
            "scenes": [{"entry_states": [view("checkpoint scene")]}],
        }))
        session.flush()
        session.add(StructureEntry(
            id="e", project_id="p", name="Receptor",
            viewer_settings=view("live")["viewer_settings"],
            user_metadata=_view("pocket-v2"),
        ))
        session.add(Scene(
            id="s", project_id="p", name="Saved", camera={}, selection={},
            entry_states=[view("scene")],
        ))
        session.add(CommandRecord(
            id="c", project_id="p", position=1, command_type="test.walls",
            description="Retained views", forward_actions=history("forward"),
            inverse_actions=history("inverse"),
        ))
        session.commit()
    engine.dispose()
    command.downgrade(config, "0019")
    before = snapshot(tmp_path)
    if location == "compatible":
        command.downgrade(config, "0018")
        command.upgrade(config, "0019")
    else:
        with pytest.raises(RuntimeError, match="retains pocket-v2"):
            command.downgrade(config, "0018")
    assert snapshot(tmp_path) == before
