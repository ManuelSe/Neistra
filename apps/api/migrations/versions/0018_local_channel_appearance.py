"""Fence exact local appearance state from older project writers.

Revision ID: 0018
Revises: 0017
"""

from collections.abc import Iterable, Iterator, Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op

revision: str = "0018"
down_revision: str | None = "0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD_PROJECTS = "project_documents_v3"
NEW_PROJECTS = "project_documents_v4"
NEW_VIEWER_KEYS = {
    "selection_hidden_polymer_residues",
    "selection_channel_colors",
    "selection_channel_opacities",
}


def _entries(entries: Iterable[dict[str, Any]]) -> Iterator[dict[str, Any]]:
    for entry in entries:
        if "viewer_settings" in entry:
            yield entry["viewer_settings"]


def _scenes(scenes: Iterable[dict[str, Any]]) -> Iterator[dict[str, Any]]:
    for scene in scenes:
        yield from _entries(scene.get("entry_states", []))


def _actions(actions: Iterable[dict[str, Any]]) -> Iterator[dict[str, Any]]:
    for action in actions:
        kind = action.get("kind")
        if kind == "entry.create":
            yield from _entries([action["entry"]])
        elif kind in {"entry.update", "entry.molecule"}:
            yield from _entries([action["values"]])
        elif kind == "entries.viewer_state":
            yield from _entries(action["values"])
        elif kind == "scene.create":
            yield from _scenes([action["scene"]])
        elif kind == "scene.update":
            yield from _scenes([action["values"]])


def _check(settings: Iterable[dict[str, Any]], location: str) -> None:
    for item in settings:
        if item.get("schema_version") == 3 or not NEW_VIEWER_KEYS.isdisjoint(item):
            raise RuntimeError(
                f"Cannot downgrade 0018: {location} retains local channel appearance"
            )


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
        raise RuntimeError("Cannot downgrade 0018: an incompatible older project table exists")
    projects = sa.table(NEW_PROJECTS, sa.column("checkpoint_state", sa.JSON()))
    entries = sa.table("structure_entries", sa.column("viewer_settings", sa.JSON()))
    scenes = sa.table("scenes", sa.column("entry_states", sa.JSON()))
    commands = sa.table(
        "command_records",
        sa.column("forward_actions", sa.JSON()),
        sa.column("inverse_actions", sa.JSON()),
    )
    # Validate documented state paths before issuing DDL. User metadata is opaque.
    _check(connection.scalars(sa.select(entries.c.viewer_settings)), "live entries")
    for states in connection.scalars(sa.select(scenes.c.entry_states)):
        _check(_entries(states), "named scenes")
    for checkpoint in connection.scalars(sa.select(projects.c.checkpoint_state)):
        _check(_entries(checkpoint.get("entries", [])), "checkpoint entries")
        _check(_scenes(checkpoint.get("scenes", [])), "checkpoint scenes")
    for forward, inverse in connection.execute(sa.select(commands)):
        _check(_actions(forward), "retained forward history")
        _check(_actions(inverse), "retained inverse history")
    op.rename_table(NEW_PROJECTS, OLD_PROJECTS)
