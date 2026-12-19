"""Fence working chemistry from writers that cannot interpret molecular intent."""

import hashlib
import json
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from neistra_api.settings import Settings
from neistra_core.artifacts import LocalArtifactStore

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


def downgrade() -> None:
    connection = op.get_bind()
    _begin_sqlite_write(connection)
    if OLD_PROJECTS in sa.inspect(connection).get_table_names():
        raise RuntimeError("Cannot downgrade 0020: an incompatible older project table exists")

    # Immutable normalized bytes survive undo, deletion, checkpointing and
    # history truncation. Check the artifact catalog, one payload at a time,
    # including snapshots that can be imported again from job results.
    store = LocalArtifactStore(Settings.from_env().data_dir)
    artifacts = connection.execute(sa.text("""
        SELECT relative_path, size, sha256 FROM artifacts
        WHERE media_type = 'application/vnd.molweave.normalized-structure+json'
           OR id IN (SELECT artifact_id FROM job_inputs)
           OR id IN (SELECT artifact_id FROM job_result_artifacts WHERE importable_structure)
    """))
    for path, size, digest in artifacts:
        try:
            payload = store.read_bytes_bounded(path, size)
            if len(payload) != size or hashlib.sha256(payload).hexdigest() != digest:
                raise ValueError("Artifact integrity failure")
            metadata = json.loads(payload).get("metadata", {})
            if not isinstance(metadata, dict):
                raise ValueError("Invalid molecular metadata")
        except (OSError, ValueError, AttributeError, RecursionError) as error:
            raise RuntimeError(f"Cannot downgrade 0020: unverifiable molecule {digest}") from error
        if "neistra_chemistry" in metadata or "neistra_retained" in metadata:
            raise RuntimeError(f"Cannot downgrade 0020: {digest} retains working chemistry")
    op.rename_table(NEW_PROJECTS, OLD_PROJECTS)
