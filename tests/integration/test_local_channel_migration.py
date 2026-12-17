from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from alembic.operations import Operations
from neistra_api.database import create_database_engine, create_session_factory
from neistra_api.models import CommandRecord, Project, Scene, StructureEntry
from neistra_api.viewer_state import default_viewer_settings

from tests.integration.test_ligand_property_migration import migrate


def snapshot(path: Path) -> list[str]:
    with closing(sqlite3.connect(path / "store.db")) as connection:
        return list(connection.iterdump())


def populated(path: Path, location: str | None = None) -> None:
    upgraded = migrate(path, "upgrade", "head")
    assert upgraded.returncode == 0, upgraded.stderr
    engine = create_database_engine(f"sqlite:///{path}/store.db")
    base = default_viewer_settings("protein")
    local = {**base, "schema_version": 3, "selection_hidden_polymer_residues": [1]}
    legacy_view = {"entry_id": "e", "visible": True, "viewer_settings": base}
    current_view = {**legacy_view, "viewer_settings": local}
    with create_session_factory(engine)() as session:
        project = Project(id="p", name="Appearance", checkpoint_state={
            "schema_version": 3,
            "entries": [current_view if location == "checkpoint entry" else legacy_view],
            "scenes": [{"entry_states": [
                current_view if location == "checkpoint scene" else legacy_view,
            ]}],
        })
        session.add(project)
        session.flush()
        session.add(StructureEntry(
            id="e", project_id=project.id, name="Unchanged molecular input",
            viewer_settings=local if location == "live" else base,
            user_metadata={"schema_version": 3, "selection_channel_colors": ["opaque data"]},
        ))
        session.add(Scene(
            id="s", project_id=project.id, name="Appearance scene",
            camera={}, selection={}, entry_states=[
                current_view if location == "scene" else legacy_view,
            ],
        ))
        forward: list[dict[str, Any]] = []
        inverse: list[dict[str, Any]] = []
        if location == "forward entry":
            forward = [{"kind": "entry.update", "values": {"viewer_settings": local}}]
        if location == "inverse deleted entry":
            inverse = [{"kind": "entry.create", "entry": {"viewer_settings": local}}]
        if location == "forward scene":
            forward = [{"kind": "scene.create", "scene": {"entry_states": [current_view]}}]
        if location == "inverse scene update":
            inverse = [{"kind": "scene.update", "values": {"entry_states": [current_view]}}]
        if location == "forward applied scene":
            forward = [{"kind": "entries.viewer_state", "values": [current_view]}]
        if location == "inverse molecular state":
            inverse = [{"kind": "entry.molecule", "values": {"viewer_settings": local}}]
        session.add(CommandRecord(
            id="history", project_id=project.id, position=1, command_type="test.appearance",
            description="Appearance history", affected_entry_ids=["e"],
            forward_actions=forward, inverse_actions=inverse,
        ))
        session.commit()
    engine.dispose()
    # Populate with current ORM table names before exercising the historical boundary.
    prepared = migrate(path, "downgrade", "0018")
    assert prepared.returncode == 0, prepared.stderr


@pytest.mark.parametrize("location", [
    "live", "scene", "checkpoint entry", "checkpoint scene", "forward entry",
    "inverse deleted entry", "forward scene", "inverse scene update",
    "forward applied scene", "inverse molecular state",
])
def test_downgrade_refuses_retained_channel_settings_before_any_mutation(
    tmp_path: Path, location: str,
) -> None:
    populated(tmp_path, location)
    before = snapshot(tmp_path)
    result = migrate(tmp_path, "downgrade", "0017")
    assert result.returncode != 0
    assert "retains local channel appearance" in result.stderr
    assert snapshot(tmp_path) == before


def test_unaffected_state_downgrades_losslessly_and_older_table_is_fenced(tmp_path: Path) -> None:
    populated(tmp_path)
    before = snapshot(tmp_path)
    with closing(sqlite3.connect(tmp_path / "store.db")) as connection:
        with pytest.raises(sqlite3.OperationalError, match="no such table: project_documents_v3"):
            connection.execute("UPDATE project_documents_v3 SET name='Older direct writer'")
        assert not connection.execute("PRAGMA foreign_key_check").fetchall()
    assert snapshot(tmp_path) == before
    downgrade = migrate(tmp_path, "downgrade", "0017")
    assert downgrade.returncode == 0, downgrade.stderr
    with closing(sqlite3.connect(tmp_path / "store.db")) as connection:
        assert not connection.execute("PRAGMA foreign_key_check").fetchall()
        assert connection.execute("SELECT name FROM project_documents_v3").fetchone() == (
            "Appearance",
        )
    upgrade = migrate(tmp_path, "upgrade", "0018")
    assert upgrade.returncode == 0, upgrade.stderr
    assert snapshot(tmp_path) == before


@pytest.mark.parametrize("direction", ["upgrade", "downgrade"])
def test_interrupted_project_rename_rolls_back_to_a_retriable_state(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, direction: str,
) -> None:
    populated(tmp_path)
    if direction == "upgrade":
        prepared = migrate(tmp_path, "downgrade", "0017")
        assert prepared.returncode == 0, prepared.stderr
    before = snapshot(tmp_path)
    target = "0018" if direction == "upgrade" else "0017"
    config = Config()
    config.set_main_option(
        "script_location", str(Path(__file__).resolve().parents[2] / "apps/api/migrations"),
    )
    rename = Operations.rename_table

    def interrupted_rename(
        operations: Operations, old: str, new: str, *, schema: str | None = None,
    ) -> None:
        rename(operations, old, new, schema=schema)
        assert {old, new} == {"project_documents_v3", "project_documents_v4"}
        raise InterruptedError("Stop before recording the migration version")

    with monkeypatch.context() as interrupted:
        interrupted.setenv("NEISTRA_DATA_DIR", str(tmp_path))
        interrupted.setenv("NEISTRA_DATABASE_URL", f"sqlite:///{tmp_path}/store.db")
        interrupted.setattr(Operations, "rename_table", interrupted_rename)
        with pytest.raises(InterruptedError, match="Stop before recording"):
            getattr(command, direction)(config, target)

    assert snapshot(tmp_path) == before
    retried = migrate(tmp_path, direction, target)
    assert retried.returncode == 0, retried.stderr
    with closing(sqlite3.connect(tmp_path / "store.db")) as connection:
        assert connection.execute("SELECT version_num FROM alembic_version").fetchone() == (target,)
        assert not connection.execute("PRAGMA foreign_key_check").fetchall()
