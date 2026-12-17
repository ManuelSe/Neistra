from __future__ import annotations

from neistra_api.models import Project
from neistra_api.project_service import ProjectService
from sqlalchemy import event, insert
from sqlalchemy.orm import Session

from tests.integration.test_viewer_state import camera, import_ligand, selection
from tests.support.api_client import ApiClient

PROJECTS = "/api/v1/projects"


def test_list_matches_detail_across_checkpoint_changes(client: ApiClient) -> None:
    empty = client.post(PROJECTS, json={"name": "Empty"}).json()
    project = import_ligand(client)
    entry = project["entries"][0]["id"]
    path = f"{PROJECTS}/{project['id']}"

    def check(count: int, dirty: bool) -> int:
        detail = client.get(path).json()
        current, older = client.get(PROJECTS).json()
        assert older["id"] == empty["id"]
        assert older["entry_count"] == 0 and not older["has_uncheckpointed_changes"]
        assert current["entry_count"] == len(detail["entries"]) == count
        assert current["has_uncheckpointed_changes"] is dirty
        for key, value in current.items():
            if key != "entry_count":
                assert value == detail[key]
        return int(detail["revision"])

    def change(action: str, revision: int, **fields: object) -> None:
        response = client.post(f"{path}/{action}", json={"expected_revision": revision, **fields})
        assert response.is_success, response.text

    change("save", check(1, True))
    saved = check(1, False)
    change(f"entries/{entry}/visibility", saved, value=False)
    change("history/undo", check(1, True))
    undone = check(1, False)
    assert undone > saved
    change("history/redo", undone)
    change("save", check(1, True))
    change(f"entries/{entry}/visibility", check(1, False), value=True)
    change("save", check(1, True))
    change("groups", check(1, False), name="Group", entry_ids=[entry])
    change("save", check(1, True))
    change("scenes", check(1, False), name="View", camera=camera(), selection=selection(entry, 1))
    change("save", check(1, True))
    response = client.delete(
        f"{path}/entries/{entry}", params={"expected_revision": check(1, False)}
    )
    assert response.is_success, response.text
    check(0, True)


def test_list_batches_exact_comparisons(client: ApiClient) -> None:
    template = client.post(PROJECTS, json={"name": "Template"}).json()
    engine = client.app.state.engine
    with Session(engine) as session:
        project = session.get(Project, template["id"])
        assert project is not None
        session.execute(
            insert(Project),
            [
                {
                    "id": str(i),
                    "name": str(i),
                    "checkpoint_state": {**project.checkpoint_state, "name": str(i)},
                }
                for i in range(500)
            ],
        )
        session.commit()

    with engine.connect() as connection, Session(connection) as session:
        statements: list[str] = []

        @event.listens_for(connection, "before_cursor_execute")
        def record(_conn: object, _cursor: object, sql: str, *_args: object) -> None:
            statements.append(sql)

        items = ProjectService(session).list_projects()
        assert len(items) == 501
        assert all(not item.has_uncheckpointed_changes for item in items)
        # One count query and at most one key + five collection reads per batch.
        assert len(statements) <= 13


def test_count_mismatch_skips_collection_reads(client: ApiClient) -> None:
    project = import_ligand(client)
    with Session(client.app.state.engine) as session:
        statements: list[str] = []

        @event.listens_for(session.connection(), "before_cursor_execute")
        def record(_conn: object, _cursor: object, sql: str, *_args: object) -> None:
            statements.append(sql)

        (item,) = ProjectService(session).list_projects()
        assert item.id == project["id"]
        assert item.has_uncheckpointed_changes and item.entry_count == 1
        assert len(statements) == 1
