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


@pytest.mark.parametrize(
    "key", ["neistra_chemistry", "neistra_retained", "opaque", "missing", "deleted"],
)
def test_undone_molecular_action(legacy_config: Config, tmp_path: Path, key: str) -> None:
    command.upgrade(legacy_config, "0020")
    fixture = Path(__file__).parents[1] / "fixtures/minimization/1stp-biotin.normalized.json"
    molecule = json.loads(fixture.read_bytes())
    if key == "deleted":
        molecule["inferences"] = [
            {"code": "model_hydrogen_deleted", "atom_ids": [1], "message": "H removed"}
        ]
    else:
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


@pytest.mark.parametrize("location", ["live", "checkpoint", "forward", "inverse", "coordination"])
def test_downgrade_respects_attached_roles(
    legacy_config: Config, tmp_path: Path, location: str,
) -> None:
    from neistra_core.adapters.macromolecular import MmcifAdapter

    command.upgrade(legacy_config, "0020")
    source = (Path(__file__).parents[1] / "fixtures/complex/6oim.cif").read_bytes()
    molecule = MmcifAdapter().parse(source, "6oim.cif").structures[0]
    store = LocalArtifactStore(tmp_path)
    with sqlite3.connect(tmp_path / "store.db") as db:
        for identity, data, media in [
            ("raw", source, "chemical/x-mmcif"),
            ("current", molecule.to_bytes(), NORMALIZED_MEDIA_TYPE),
        ]:
            record = store.put_bytes(data)
            db.execute(
                "INSERT INTO artifacts "
                "(id,sha256,size,relative_path,media_type,filename,created_at)"
                " VALUES (?,?,?,?,?,'snapshot',CURRENT_TIMESTAMP)",
                (identity, record.sha256, record.size, record.relative_path, media),
            )
        # GDP is a previously supported coordinated role in the same structure.
        members = range(1338, 1366) if location == "coordination" else range(1366, 1407)
        role = {**migration.RESOLVED, "source_artifact_id": "current", "atom_ids": list(members)}
        db.execute("UPDATE structure_entries SET original_artifact_id='raw'")
        if location == "live":
            db.execute("UPDATE structure_entries SET ligand_designation=?", (json.dumps(role),))
        elif location == "checkpoint":
            entry = {"id": "e", "original_artifact_id": "raw", "ligand_designation": role}
            db.execute("UPDATE project_documents_v6 SET checkpoint_state=?",
                       (json.dumps({"entries": [entry]}),))
        else:
            field = "inverse_actions" if location == "inverse" else "forward_actions"
            action = {"kind": "entry.ligand", "designation": role, "entry_id": "e"}
            db.execute(f"UPDATE command_records SET is_applied=0, {field}=?",
                       (json.dumps([action]),))
    before = snapshot(tmp_path)
    if location == "coordination":
        command.downgrade(legacy_config, "0019")
        command.upgrade(legacy_config, "0020")
    else:
        with pytest.raises(RuntimeError, match="retained attached ligand"):
            command.downgrade(legacy_config, "0019")
    assert snapshot(tmp_path) == before
