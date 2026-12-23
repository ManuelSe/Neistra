"""Fence older project writers from trajectory entries and retained bindings."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0021"
down_revision: str | None = "0020"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD = "project_documents_v6"
NEW = "project_documents_v7"


def _lock() -> sa.Connection:
    connection = op.get_bind()
    if connection.dialect.name == "sqlite" and not op.get_context().as_sql:
        driver = connection.connection.driver_connection
        assert driver is not None
        if not driver.in_transaction:
            connection.exec_driver_sql("BEGIN IMMEDIATE")
    return connection


def upgrade() -> None:
    _lock()
    op.rename_table(OLD, NEW)
    op.create_table(
        "trajectory_presentations",
        sa.Column(
            "project_id",
            sa.String(36),
            sa.ForeignKey(NEW + ".id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("entry_id", sa.String(36), primary_key=True),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("settings", sa.JSON(), nullable=False),
    )
    op.add_column("structure_entries", sa.Column("trajectory", sa.JSON(), nullable=True))


def _has_recording(connection: sa.Connection) -> bool:
    presentations = sa.table("trajectory_presentations", sa.column("entry_id"))
    if connection.scalar(sa.select(presentations.c.entry_id).limit(1)) is not None:
        return True
    entries = sa.table("structure_entries", sa.column("trajectory"))
    if connection.scalar(
        sa.select(sa.literal(1)).where(entries.c.trajectory.is_not(None)).limit(1)
    ):
        return True
    projects = sa.table(NEW, sa.column("checkpoint_state", sa.JSON()))
    for state in connection.scalars(sa.select(projects.c.checkpoint_state)):
        if any(entry.get("trajectory") is not None for entry in state.get("entries", [])):
            return True
    commands = sa.table(
        "command_records",
        sa.column("forward_actions", sa.JSON()),
        sa.column("inverse_actions", sa.JSON()),
    )
    for forward, inverse in connection.execute(sa.select(commands)):
        for action in (*forward, *inverse):
            if action["kind"] == "trajectory.relink":
                return True
            if action["kind"] == "entry.create" and action["entry"].get("trajectory") is not None:
                return True
    return False


def downgrade() -> None:
    connection = _lock()
    if _has_recording(connection):
        raise RuntimeError("Cannot downgrade 0021: trajectory bindings remain")
    op.drop_table("trajectory_presentations")
    op.drop_column("structure_entries", "trajectory")
    op.rename_table(NEW, OLD)
