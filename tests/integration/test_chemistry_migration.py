"""The writer boundary covers history even after undo."""

import json
import sqlite3
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from neistra_api.import_export import NORMALIZED_MEDIA_TYPE
from neistra_core.artifacts import LocalArtifactStore
from sqlalchemy.exc import IntegrityError

from tests.integration import test_ligand_assignment_migration as migration
from tests.integration.test_local_channel_migration import snapshot

seeded = migration.seeded
legacy_config = migration.config


def test_writer_fence_and_lossless_rollback(legacy_config: Config, tmp_path: Path) -> None:
    legacy = snapshot(tmp_path)
    command.upgrade(legacy_config, "0020")
    with sqlite3.connect(tmp_path / "store.db") as db:
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        with pytest.raises(sqlite3.OperationalError, match="no such table"):
            db.execute("UPDATE project_documents_v5 SET name='old writer'")
    command.downgrade(legacy_config, "0019")
    assert snapshot(tmp_path) == legacy


@pytest.mark.parametrize("direction", ["upgrade", "downgrade"])
def test_failed_stamp_is_atomic(legacy_config: Config, tmp_path: Path, direction: str) -> None:
    if direction == "downgrade":
        command.upgrade(legacy_config, "0020")
    with sqlite3.connect(tmp_path / "store.db") as db:
        db.execute(
            "CREATE TRIGGER fail_stamp BEFORE UPDATE ON alembic_version "
            "BEGIN SELECT RAISE(ABORT, 'interrupted stamp'); END"
        )
    before = snapshot(tmp_path)
    with pytest.raises(IntegrityError, match="interrupted stamp"):
        if direction == "upgrade":
            command.upgrade(legacy_config, "0020")
        else:
            command.downgrade(legacy_config, "0019")
    assert snapshot(tmp_path) == before


@pytest.mark.parametrize("key", ["neistra_chemistry", "neistra_retained", "opaque", "missing"])
def test_undone_molecular_action(legacy_config: Config, tmp_path: Path, key: str) -> None:
    command.upgrade(legacy_config, "0020")
    fixture = Path(__file__).parents[1] / "fixtures/minimization/1stp-biotin.normalized.json"
    molecule = json.loads(fixture.read_bytes())
    molecule["metadata"][key] = {}
    record = LocalArtifactStore(tmp_path).put_bytes(json.dumps(molecule).encode())
    if key == "missing":
        (tmp_path / record.relative_path).unlink()
    with sqlite3.connect(tmp_path / "store.db") as db:
        db.execute(
            "INSERT INTO artifacts (id,sha256,size,relative_path,media_type,filename,created_at) "
            "VALUES ('a',?,?,?,?,'snapshot.json',CURRENT_TIMESTAMP)",
            (record.sha256, record.size, record.relative_path, NORMALIZED_MEDIA_TYPE),
        )
        db.execute(
            "UPDATE command_records SET is_applied=0, forward_actions=?",
            (json.dumps([{"kind": "entry.molecule", "entry_id": "e", "artifact_id": "a"}]),),
        )
    before = snapshot(tmp_path)
    if key == "opaque":
        command.downgrade(legacy_config, "0019")
        command.upgrade(legacy_config, "0020")
    else:
        message = "unverifiable molecule" if key == "missing" else "retains working chemistry"
        with pytest.raises(RuntimeError, match=message):
            command.downgrade(legacy_config, "0019")
    assert snapshot(tmp_path) == before
