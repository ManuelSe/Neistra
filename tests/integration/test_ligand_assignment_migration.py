"""Revision 0019 preserves V1 bytes and fences richer assignments from older writers."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from shutil import copyfile
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from alembic.operations import Operations
from neistra_api.database import create_database_engine, create_session_factory
from neistra_api.models import CommandRecord, Project, StructureEntry
from neistra_core.ligands.assignments import LigandAssignmentsV2
from sqlalchemy.exc import IntegrityError

from tests.integration.test_ligand_property_migration import ROOT, migrate
from tests.integration.test_local_channel_migration import snapshot

RESOLVED = {
    "schema_version": 1,
    "status": "resolved",
    "source_artifact_id": "source",
    "instance_id": "11111111-1111-4111-8111-111111111111",
    "atom_ids": [1, 2],
    "origin": "manual",
    "selected_at": "2026-12-01T00:00:00Z",
}
STALE = {**RESOLVED, "status": "stale", "reason_code": "missing_atoms"}
CLEARED = {"schema_version": 1, "status": "cleared"}
OPAQUE = {"ligand_designation": {"schema_version": 99}}


@pytest.fixture(scope="module")
def seeded(tmp_path_factory: pytest.TempPathFactory) -> Path:
    directory = tmp_path_factory.mktemp("assignments")
    result = migrate(directory, "upgrade", "head")
    assert result.returncode == 0, result.stderr
    database = directory / "store.db"
    engine = create_database_engine(f"sqlite:///{database}")
    with create_session_factory(engine)() as session:
        entry = {"ligand_designation": STALE, "user_metadata": OPAQUE}
        session.add(Project(
            id="p", name="Assignments", checkpoint_state={"schema_version": 3, "entries": [entry]},
        ))
        session.flush()
        session.add(StructureEntry(
            id="e", project_id="p", name="Excluded", visible=False,
            ligand_designation=RESOLVED, user_metadata=OPAQUE,
        ))
        session.add(CommandRecord(
            id="c", project_id="p", position=1, command_type="test.ligand",
            description="Retained ligand history", affected_entry_ids=["e"],
            forward_actions=[{"kind": "entry.ligand", "designation": CLEARED}],
            inverse_actions=[{"kind": "entry.create", "entry": entry}],
        ))
        session.commit()
    engine.dispose()
    return database


@pytest.fixture
def config(seeded: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Config:
    database = tmp_path / "store.db"
    copyfile(seeded, database)
    monkeypatch.setenv("NEISTRA_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("NEISTRA_DATABASE_URL", f"sqlite:///{database}")
    config = Config()
    config.set_main_option("script_location", str(ROOT / "apps/api/migrations"))
    command.downgrade(config, "0019")
    return config


def test_v1_round_trip_and_older_writer_boundary(config: Config, tmp_path: Path) -> None:
    before = snapshot(tmp_path)
    old_write = "UPDATE project_documents_v4 SET name='Older writer' WHERE id='p'"
    with sqlite3.connect(tmp_path / "store.db") as db:
        with pytest.raises(sqlite3.OperationalError, match="no such table: project_documents_v4"):
            db.execute(old_write)
    assert snapshot(tmp_path) == before
    command.downgrade(config, "0018")
    legacy = snapshot(tmp_path)
    with sqlite3.connect(tmp_path / "store.db") as db:
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        assert db.execute(old_write).rowcount == 1
        db.rollback()
    command.upgrade(config, "0019")
    assert snapshot(tmp_path) == before
    command.downgrade(config, "0018")
    assert snapshot(tmp_path) == legacy
    command.upgrade(config, "0019")
    assert snapshot(tmp_path) == before
    with sqlite3.connect(tmp_path / "store.db") as db:
        assert not db.execute("PRAGMA foreign_key_check").fetchall()


@pytest.mark.parametrize("direction", ["upgrade", "downgrade"])
def test_failed_revision_stamp_rolls_back_rename(
    config: Config, tmp_path: Path, direction: str,
) -> None:
    if direction == "upgrade":
        command.downgrade(config, "0018")
    target = "0019" if direction == "upgrade" else "0018"
    with sqlite3.connect(tmp_path / "store.db") as db:
        db.execute(
            "CREATE TRIGGER fail_stamp BEFORE UPDATE ON alembic_version "
            "BEGIN SELECT RAISE(ABORT, 'interrupted stamp'); END"
        )
    before = snapshot(tmp_path)
    with pytest.raises(IntegrityError, match="interrupted stamp"):
        getattr(command, direction)(config, target)
    assert snapshot(tmp_path) == before
    with sqlite3.connect(tmp_path / "store.db") as db:
        db.execute("DROP TRIGGER fail_stamp")
    getattr(command, direction)(config, target)
    with sqlite3.connect(tmp_path / "store.db") as db:
        assert db.execute("SELECT version_num FROM alembic_version").fetchone() == (target,)


def _refuse(config: Config, path: Path, location: str, monkeypatch: pytest.MonkeyPatch) -> None:
    def unexpected_rename(*args: Any, **kwargs: Any) -> None:
        pytest.fail("Downgrade reached DDL before refusing retained assignment state")

    monkeypatch.setattr(Operations, "rename_table", unexpected_rename)
    before = snapshot(path)
    with pytest.raises(RuntimeError, match=f"{location} retains non-V1 ligand designation"):
        command.downgrade(config, "0018")
    assert snapshot(path) == before


MULTIPLE = LigandAssignmentsV2.model_validate({
    "schema_version": 2,
    "active_id": RESOLVED["instance_id"],
    "assignments": [
        RESOLVED,
        {**STALE, "instance_id": "22222222-2222-4222-8222-222222222222", "atom_ids": [3]},
    ],
}).model_dump(mode="json")
PENDING = LigandAssignmentsV2.model_validate({
    "schema_version": 2,
    "active_id": RESOLVED["instance_id"],
    "assignments": [RESOLVED],
    "pending": [{"instance_id": RESOLVED["instance_id"], "atom_ids": [4]}],
}).model_dump(mode="json")


@pytest.mark.parametrize("location", ["live entry", "checkpoint entry"])
@pytest.mark.parametrize("designation", [MULTIPLE, PENDING, {**CLEARED, "pending": []}])
def test_downgrade_refuses_excluded_or_checkpoint_assignment(
    config: Config, tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
    location: str, designation: dict[str, Any],
) -> None:
    with sqlite3.connect(tmp_path / "store.db") as db:
        if location == "live entry":
            db.execute(
                "UPDATE structure_entries SET ligand_designation=?", (json.dumps(designation),),
            )
        else:
            checkpoint = {"schema_version": 3, "entries": [{"ligand_designation": designation}]}
            db.execute(
                "UPDATE project_documents_v5 SET checkpoint_state=?", (json.dumps(checkpoint),),
            )
    _refuse(config, tmp_path, location, monkeypatch)


@pytest.mark.parametrize("direction", ["forward", "inverse"])
@pytest.mark.parametrize("action", [
    {"kind": "entry.create", "entry": {"ligand_designation": MULTIPLE}},
    {"kind": "entry.ligand", "designation": MULTIPLE},
    {"kind": "entry.molecule", "ligand_designation": PENDING},
    {"kind": "entry.coordinates", "ligand_designation": MULTIPLE},
    {"kind": "entry.update", "values": {"ligand_designation": PENDING}},
])
def test_downgrade_refuses_history_only_assignment(
    config: Config, tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
    direction: str, action: dict[str, Any],
) -> None:
    with sqlite3.connect(tmp_path / "store.db") as db:
        db.execute(
            f"UPDATE command_records SET {direction}_actions=?, is_applied=?",
            (json.dumps([action]), direction == "inverse"),
        )
    _refuse(config, tmp_path, f"{direction} history", monkeypatch)
