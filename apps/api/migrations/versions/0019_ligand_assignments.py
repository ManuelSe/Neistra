"""Fence exact ligand assignment state from older project writers.

Revision ID: 0019
Revises: 0018
"""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from neistra_core.ligands.models import LigandDesignationV1

revision: str = "0019"
down_revision: str | None = "0018"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD_PROJECTS = "project_documents_v4"
NEW_PROJECTS = "project_documents_v5"


def _check(value: Any, location: str) -> None:
    # Keep the closed V1 contract used by 0016. Never flatten an assignment
    # collection, even if only one assignment is currently active.
    try:
        LigandDesignationV1.model_validate(value)
    except ValueError:
        raise RuntimeError(
            f"Cannot downgrade 0019: {location} retains non-V1 ligand designation"
        ) from None


def _check_entry(entry: dict[str, Any], location: str) -> None:
    if "ligand_designation" in entry:
        _check(entry["ligand_designation"], location)


def _check_actions(actions: list[dict[str, Any]], location: str) -> None:
    # Mirror the retained action paths in 0016. User metadata is opaque.
    for action in actions:
        kind = action.get("kind")
        if kind == "entry.create":
            _check_entry(action["entry"], location)
        elif kind == "entry.ligand":
            _check(action["designation"], location)
        elif kind in {"entry.coordinates", "entry.molecule"}:
            _check_entry(action, location)
        values = action.get("values")
        if isinstance(values, dict):
            _check_entry(values, location)


def _begin_sqlite_write(connection: sa.Connection) -> None:
    # Legacy sqlite3 leaves DDL outside the database transaction unless it has
    # already begun. Alembic owns the commit of the rename and revision stamp.
    if op.get_context().as_sql or connection.dialect.name != "sqlite":
        return
    driver = connection.connection.driver_connection
    assert driver is not None
    if not driver.in_transaction:
        connection.exec_driver_sql("BEGIN IMMEDIATE")


def upgrade() -> None:
    # An older direct API may start without running migrations before serving requests.
    # Its missing root table prevents it from reconstructing or writing project data.
    _begin_sqlite_write(op.get_bind())
    op.rename_table(OLD_PROJECTS, NEW_PROJECTS)


def downgrade() -> None:
    connection = op.get_bind()
    _begin_sqlite_write(connection)
    if OLD_PROJECTS in sa.inspect(connection).get_table_names():
        raise RuntimeError("Cannot downgrade 0019: an incompatible older project table exists")
    projects = sa.table(NEW_PROJECTS, sa.column("checkpoint_state", sa.JSON()))
    entries = sa.table("structure_entries", sa.column("ligand_designation", sa.JSON()))
    commands = sa.table(
        "command_records",
        sa.column("forward_actions", sa.JSON()),
        sa.column("inverse_actions", sa.JSON()),
    )
    for designation in connection.scalars(sa.select(entries.c.ligand_designation)):
        _check(designation, "live entry")
    for checkpoint in connection.scalars(sa.select(projects.c.checkpoint_state)):
        for entry in checkpoint.get("entries", []):
            _check_entry(entry, "checkpoint entry")
    for forward, inverse in connection.execute(sa.select(commands)):
        _check_actions(forward, "forward history")
        _check_actions(inverse, "inverse history")
    op.rename_table(NEW_PROJECTS, OLD_PROJECTS)
