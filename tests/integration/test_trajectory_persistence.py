"""Trajectory state belongs to the project and its command history."""

import json
import sqlite3
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from neistra_api.database import Base, create_database_engine, create_session_factory
from neistra_api.project_service import (
    InvalidProjectOperationError,
    ProjectService,
    RevisionConflictError,
    _entry_state,
)
from neistra_api.trajectory_types import TrajectoryDescriptor, TrajectorySource
from sqlalchemy.exc import IntegrityError

from tests.integration import test_ligand_assignment_migration as migration
from tests.integration.test_local_channel_migration import snapshot

seeded = migration.seeded
legacy_config = migration.config


def _source(name: str) -> TrajectorySource:
    return TrajectorySource(id=str(uuid4()), name=name, size=150, sha256="a" * 64, mode="link")


def _recording() -> TrajectoryDescriptor:
    return TrajectoryDescriptor(
        topology=_source("structure.pdb"),
        segments=(_source("frames.xtc"),),
        atom_count=2,
        frame_count=10,
        timing="recorded",
    )


def test_relink_is_reversible_and_preserves_static_state(tmp_path: Path) -> None:
    engine = create_database_engine(f"sqlite:///{tmp_path}/project.db")
    Base.metadata.create_all(engine)
    factory = create_session_factory(engine)
    recording = _recording()
    with factory() as session:
        service = ProjectService(session)
        pid = service.create_project("Test", None).id
        template = service.seed_entry(pid, "Reference")
        session.expire_all()
        state = _entry_state(template)
        assert "trajectory" not in state
        current = service.save(pid, 0)
        assert not current.has_uncheckpointed_changes
        assert "trajectory" not in current.entries[0].model_dump(mode="json")
        eid = str(uuid4())
        state.update(
            id=eid,
            name="A",
            trajectory=recording.model_dump(mode="json"),
            locked=True,
            atom_count=2,
            atom_ids=[1, 2],
            visible=True,
        )
        project = service.import_entries(pid, current.revision, [state], 2)
        saved = service.save(pid, project.revision)
        before = saved.entries[0]
        assert before.trajectory == recording and not saved.has_uncheckpointed_changes
    with factory() as session:
        service = ProjectService(session)
        project = service.get_project(pid)
        rev = project.revision
        assert project.entries[0].locked
        assert not project.has_uncheckpointed_changes
        with pytest.raises(InvalidProjectOperationError, match="read-only"):
            service.set_entry_value(pid, eid, rev, "locked", False)
        with pytest.raises(InvalidProjectOperationError, match="read-only"):
            service.record_coordinate_change(pid, rev, "edit", "edit", [{"entry_id": eid}], [])
        with pytest.raises(InvalidProjectOperationError, match="read-only"):
            service.record_molecular_changes(pid, rev, "edit", "edit", [{"entry_id": eid}], {})
        different = recording.model_copy(update={"frame_count": 5})
        with pytest.raises(InvalidProjectOperationError, match="content changed"):
            service.relink_trajectory(pid, eid, rev, different)
        moved = recording.model_copy(update={"segments": (_source("moved.xtc"),)})
        with pytest.raises(RevisionConflictError):
            service.relink_trajectory(pid, eid, rev - 1, moved)
        project = service.relink_trajectory(pid, eid, rev, moved)
        assert project.entries[0].trajectory == moved
        assert project.entries[0].viewer_settings == before.viewer_settings
        assert project.entries[0].dirty and not project.entries[1].dirty
        project = service.undo(pid, project.revision)
        assert project.entries[0].trajectory == recording
        assert not project.has_uncheckpointed_changes
        project = service.redo(pid, project.revision)
        project = service.set_entry_value(pid, eid, project.revision, "visible", False)
        project = service.delete_entry(pid, eid, project.revision)
        assert [e.name for e in project.entries] == ["Reference"]
        project = service.undo(pid, project.revision)
        assert project.entries[0].trajectory == moved
        assert project.entries[0].locked and not project.entries[0].visible
        project = service.duplicate_entry(pid, eid, project.revision)
        assert sum(e.trajectory == moved and e.locked for e in project.entries) == 2
    engine.dispose()


def test_migration_fences_v6_and_preserves_ordinary_state(
    legacy_config: Config, tmp_path: Path
) -> None:
    command.upgrade(legacy_config, "0020")
    before = snapshot(tmp_path)
    command.upgrade(legacy_config, "0021")
    with sqlite3.connect(tmp_path / "store.db") as db:
        with pytest.raises(sqlite3.OperationalError, match="no such table"):
            db.execute("UPDATE project_documents_v6 SET name='old writer'")
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
    command.downgrade(legacy_config, "0020")
    assert snapshot(tmp_path) == before
    command.upgrade(legacy_config, "0021")


@pytest.mark.parametrize(
    "location", ["live", "checkpoint", "forward", "inverse", "relink", "presentation"]
)
def test_downgrade_refuses_every_reachable_binding(
    location: str, legacy_config: Config, tmp_path: Path
) -> None:
    command.upgrade(legacy_config, "0021")
    binding = _recording().model_dump(mode="json")
    with sqlite3.connect(tmp_path / "store.db") as db:
        if location == "presentation":
            db.execute(
                "INSERT INTO trajectory_presentations "
                "SELECT project_id, id, 1, '{}' FROM structure_entries"
            )
        elif location == "live":
            db.execute("UPDATE structure_entries SET trajectory=?", (json.dumps(binding),))
        elif location == "checkpoint":
            db.execute(
                "UPDATE project_documents_v7 SET checkpoint_state=?",
                (json.dumps({"entries": [{"trajectory": binding}]}),),
            )
        else:
            field = "forward_actions" if location == "forward" else "inverse_actions"
            action = (
                {"kind": "trajectory.relink", "trajectory": binding}
                if location == "relink"
                else {"kind": "entry.create", "entry": {"trajectory": binding}}
            )
            db.execute(
                f"UPDATE command_records SET is_applied=0, {field}=?", (json.dumps([action]),)
            )
    before = snapshot(tmp_path)
    with pytest.raises(RuntimeError, match="trajectory bindings"):
        command.downgrade(legacy_config, "0020")
    assert snapshot(tmp_path) == before


@pytest.mark.parametrize("direction", ["upgrade", "downgrade"])
def test_stamp_failure_keeps_original_schema(
    direction: str, legacy_config: Config, tmp_path: Path
) -> None:
    command.upgrade(legacy_config, "0021" if direction == "downgrade" else "0020")
    with sqlite3.connect(tmp_path / "store.db") as db:
        db.execute(
            "CREATE TRIGGER fail_stamp BEFORE UPDATE ON alembic_version "
            "BEGIN SELECT RAISE(ABORT, 'interrupted stamp'); END"
        )
    before = snapshot(tmp_path)
    with pytest.raises(IntegrityError, match="interrupted stamp"):
        if direction == "upgrade":
            command.upgrade(legacy_config, "0021")
        else:
            command.downgrade(legacy_config, "0020")
    assert snapshot(tmp_path) == before
