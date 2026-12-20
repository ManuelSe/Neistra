"""Fence working chemistry from writers that cannot interpret molecular intent."""

import hashlib
import json
from collections import defaultdict
from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore
from neistra_core.ligands.source_evidence import assess_connection_evidence
from neistra_core.molecular import NormalizedStructureV1

revision: str = "0020"
down_revision: str | None = "0019"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD_PROJECTS = "project_documents_v5"
NEW_PROJECTS = "project_documents_v6"


def _begin_sqlite_write(connection: sa.Connection) -> None:
    # Keep the compatibility check, rename and Alembic stamp atomic on SQLite.
    if op.get_context().as_sql or connection.dialect.name != "sqlite":
        return
    driver = connection.connection.driver_connection
    assert driver is not None
    if not driver.in_transaction:
        connection.exec_driver_sql("BEGIN IMMEDIATE")


def upgrade() -> None:
    _begin_sqlite_write(op.get_bind())
    op.rename_table(OLD_PROJECTS, NEW_PROJECTS)


def _resolved_roles(
    connection: sa.Connection,
) -> dict[str, set[tuple[str | None, tuple[int, ...]]]]:
    """Recover source pairs even for undone commands and deleted entries."""
    originals: dict[str, str | None] = {}
    roles: set[tuple[str, str, tuple[int, ...]]] = set()

    def record(entry_id: str, state: dict[str, Any]) -> None:
        for item in state.get("assignments", [state]):
            if item.get("status") == "resolved":
                roles.add((item["source_artifact_id"], entry_id, tuple(item["atom_ids"])))

    def entry(snapshot: dict[str, Any]) -> None:
        identity = snapshot.get("id", "")
        originals[identity] = snapshot.get("original_artifact_id")
        record(identity, snapshot.get("ligand_designation", {}))

    entries = sa.table("structure_entries", sa.column("id"), sa.column("original_artifact_id"),
                       sa.column("ligand_designation", sa.JSON()))
    for row in connection.execute(sa.select(entries)).mappings():
        entry(dict(row))
    projects = sa.table(NEW_PROJECTS, sa.column("checkpoint_state", sa.JSON()))
    for checkpoint in connection.scalars(sa.select(projects.c.checkpoint_state)):
        for snapshot in checkpoint.get("entries", []):
            entry(snapshot)
    commands = sa.table("command_records", sa.column("forward_actions", sa.JSON()),
                        sa.column("inverse_actions", sa.JSON()))
    for forward, inverse in connection.execute(sa.select(commands)):
        for action in (*forward, *inverse):
            kind = action.get("kind")
            identity = action.get("entry_id", "")
            if kind == "entry.create":
                entry(action["entry"])
            elif kind == "entry.ligand":
                record(identity, action["designation"])
            elif kind in {"entry.coordinates", "entry.molecule", "entry.update"}:
                record(identity, action.get("ligand_designation", {}))
                record(identity, action.get("values", {}).get("ligand_designation", {}))
    result: dict[str, set[tuple[str | None, tuple[int, ...]]]] = defaultdict(set)
    for source, identity, members in roles:
        result[source].add((originals.get(identity), members))
    return result


def downgrade() -> None:
    connection = op.get_bind()
    _begin_sqlite_write(connection)
    if OLD_PROJECTS in sa.inspect(connection).get_table_names():
        raise RuntimeError("Cannot downgrade 0020: an incompatible older project table exists")

    # Immutable normalized bytes survive undo, deletion, checkpointing and
    # history truncation. Check the artifact catalog, one payload at a time,
    # including snapshots that can be imported again from job results.
    store = LocalArtifactStore(Settings.from_env().data_dir)
    roles = _resolved_roles(connection)
    artifacts = connection.execute(sa.text("""
        SELECT id, relative_path, size, sha256 FROM artifacts
        WHERE media_type = 'application/vnd.molweave.normalized-structure+json'
           OR id IN (SELECT artifact_id FROM job_inputs)
           OR id IN (SELECT artifact_id FROM job_result_artifacts WHERE importable_structure)
    """))
    for identity, path, size, digest in artifacts:
        try:
            payload = store.read_bytes_bounded(path, size)
            if len(payload) != size or hashlib.sha256(payload).hexdigest() != digest:
                raise ValueError("Artifact integrity failure")
            molecule = json.loads(payload)
            metadata = molecule.get("metadata", {})
            deleted = any(i["code"] == "model_hydrogen_deleted"
                          for i in molecule.get("inferences", []))
            if not isinstance(metadata, dict):
                raise ValueError("Invalid molecular metadata")
        except (OSError, ValueError, AttributeError, RecursionError) as error:
            raise RuntimeError(f"Cannot downgrade 0020: unverifiable molecule {digest}") from error
        if deleted or "neistra_chemistry" in metadata or "neistra_retained" in metadata:
            raise RuntimeError(f"Cannot downgrade 0020: {digest} retains working chemistry")
        if identity not in roles or not molecule.get("bonds"):
            continue
        # The previous resolver permits only verified coordination across
        # a resolved role. Replay the original only when an edge crosses.
        structure = NormalizedStructureV1.from_bytes(payload)
        coordination: dict[str | None, frozenset[int]] = {}
        for original, members in roles[identity]:
            atoms = set(members)
            crossing = {
                b.id for b in structure.bonds if (b.atom_1_id in atoms) != (b.atom_2_id in atoms)
            }
            if not crossing:
                continue
            if original not in coordination:
                row = connection.execute(sa.text(
                    "SELECT relative_path, size, sha256 FROM artifacts WHERE id = :id"
                ), {"id": original}).one_or_none()
                if row is None:
                    raise RuntimeError("Cannot downgrade 0020: missing ligand source")
                raw = store.read_bytes_bounded(row.relative_path, row.size)
                if len(raw) != row.size or hashlib.sha256(raw).hexdigest() != row.sha256:
                    raise RuntimeError("Cannot downgrade 0020: unverifiable ligand source")
                coordination[original] = assess_connection_evidence(structure, raw).coordination
            if not crossing <= coordination[original]:
                raise RuntimeError("Cannot downgrade 0020: retained attached ligand")
    op.rename_table(NEW_PROJECTS, OLD_PROJECTS)
