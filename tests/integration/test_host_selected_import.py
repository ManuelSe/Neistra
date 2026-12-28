"""Server-resolved selective adoption against retained tables and complete SDF bytes."""

from concurrent.futures import ThreadPoolExecutor

from neistra_api.host_catalog import _fingerprint
from neistra_api.host_runs import Run, path_for, save
from neistra_api.project_service import ProjectService

from tests.integration.test_host_tables import _TABLE, _case
from tests.integration.test_import_export import create_project, upload
from tests.support.api_client import ApiClient


def _publish(client: ApiClient, run: Run) -> None:
    run.fingerprint = _fingerprint(run.snapshot)
    save(path_for(client.app.state.settings, run.project_id, run.id), run)


def _setup(client: ApiClient, text: str = _TABLE) -> tuple[str, Run]:
    project = upload(
        client, create_project(client)["id"], 0, ["molecules.sdf", "molecules.sdf"]
    ).json()["project"]
    _, run = _case(client.app.state.settings.data_dir, text)
    run.project_id = project["id"]
    run.status = "COMPLETED"
    run.draft.update(tool_id="test/structures", expected_revision=project["revision"])
    run.snapshot["descriptor"]["outputs"][1]["semantics"]["purpose"] = "primary"
    for source, entry in zip(run.sources, project["entries"], strict=True):
        binding = {"entry_id": entry["id"], "artifact_id": entry["current_artifact_id"]}
        source.update(binding)
        run.draft["inputs"][source["input"]][source["ordinal"]] = binding
    _publish(client, run)
    return f"/api/v1/projects/{run.project_id}/host/runs/{run.id}/files/0/incorporate", run


def _selection(*rows: int, revision: int = 1) -> dict[str, object]:
    return {"expected_revision": revision, "table_index": 1, "ordinals": list(rows)}


def test_selected_records_full_original_replay_and_completion(client: ApiClient) -> None:
    route, run = _setup(client)
    first = client.post(route, json=_selection(1))
    assert first.status_code == 200, first.text
    data = first.json()
    original = data["project"]["entries"][-1]
    assert data["imported_entry_ids"] == [original["id"]]
    assert data["project"]["revision"] == 2
    assert original["user_metadata"]["import"]["record_index"] == 1
    assert original["user_metadata"]["import"]["record_count"] == 2
    assert original["user_metadata"]["import"]["sha256"] == run.rows[0]["record"]["sha256"]
    with client.app.state.session_factory() as session:
        from neistra_api.import_export import ImportExportService

        service = ImportExportService(session, client.app.state.settings)
        assert (
            service.artifacts.read_verified_bytes(original["original_artifact_id"])
            == client.get(route.removesuffix("/incorporate")).content
        )
        assert (
            service.artifacts.load_normalized(original["current_artifact_id"]).source.record_index
            == 1
        )
    replay = client.post(route, json=_selection(1)).json()
    assert replay["project"]["revision"] == 2
    assert replay["imported_entry_ids"] == [original["id"]]
    assert client.post(route, json=_selection(1, 3)).status_code == 409
    assert client.post(route, json={"expected_revision": 2}).status_code == 409
    completed = client.post(route, json=_selection(1, 3, revision=2)).json()
    entries = completed["project"]["entries"]
    assert len(entries) == 6 and completed["project"]["revision"] == 3
    assert entries[-1]["user_metadata"]["import"]["record_index"] == 0
    assert completed["imported_entry_ids"] == [entries[-1]["id"], original["id"]]
    assert entries[-1]["group_id"] == original["group_id"]
    assert (
        client.post(route, json={"expected_revision": 3}).json()["imported_entry_ids"]
        == completed["imported_entry_ids"]
    )
    with client.app.state.session_factory() as session:
        previous = ProjectService(session).undo(run.project_id, 3)
        assert len(previous.entries) == 5 and previous.entries[-1].id == original["id"]


def test_selected_records_concurrent_requests_single_undo(client: ApiClient) -> None:
    route, run = _setup(client)
    with ThreadPoolExecutor(2) as pool:
        one, two = list(
            pool.map(lambda _: client.post(route, json=_selection(1, 3)).json(), range(2))
        )
    assert one["imported_entry_ids"] == two["imported_entry_ids"]
    assert one["project"]["revision"] == two["project"]["revision"] == 2
    assert len(one["imported_entry_ids"]) == 2
    with client.app.state.session_factory() as session:
        previous = ProjectService(session).undo(run.project_id, 2)
        assert len(previous.entries) == 4 and not previous.groups


def test_selected_records_reject_invalid_failed_and_stale(client: ApiClient) -> None:
    route, run = _setup(client)
    patches: list[dict[str, object]] = [
        {"ordinals": []},
        {"ordinals": [True]},
        {"ordinals": [0]},
        {"ordinals": [1] * 51},
        {"table_index": None},
        {"ordinals": None},
        {"indices": [1]},
        {"table_index": -1},
    ]
    for patch in patches:
        assert client.post(route, json={**_selection(1), **patch}).status_code == 422
    for rows in [(1, 1), (1, 2), (1, 51), (4,)]:
        assert client.post(route, json=_selection(*rows)).status_code == 409
    assert client.post(route, json={**_selection(1), "table_index": 0}).status_code == 409
    run.status = "FAILED"
    _publish(client, run)
    assert client.post(route, json=_selection(1)).status_code == 409
    run.status = "COMPLETED"
    _publish(client, run)
    with client.app.state.session_factory() as session:
        ProjectService(session).delete_entry(run.project_id, run.sources[2]["entry_id"], 1)
    stale = client.post(route, json=_selection(1, revision=2))
    assert (
        stale.status_code == 409 and stale.json()["detail"]["code"] == "source_changed_review_again"
    )
    assert len(client.get(f"/api/v1/projects/{run.project_id}").json()["entries"]) == 3


def test_selection_rejects_ambiguous_table_and_wrong_target(client: ApiClient) -> None:
    route, run = _setup(client, _TABLE.replace(",first,", ",third,"))
    assert client.post(route, json=_selection(1)).status_code == 409
    route, run = _setup(client)
    ports = run.snapshot["descriptor"]["outputs"]
    ports.append({**ports[1], "name": "other", "result_path_key": "other"})
    run.rows.append({**run.rows[0], "name": "other"})
    _publish(client, run)
    mismatch = client.post(route.replace("files/0", "files/2"), json=_selection(1))
    assert (
        mismatch.status_code == 409
        and mismatch.json()["detail"]["code"] == "conflicting_import_target"
    )


def test_distinct_source_ids_must_not_alias_one_entry(client: ApiClient) -> None:
    route, run = _setup(client)
    shared = run.draft["inputs"]["test"][0]
    run.draft["inputs"]["test"][2] = shared
    run.sources[2].update(shared)
    _publish(client, run)
    assert client.post(route, json=_selection(1)).status_code == 409


def test_stale_reference_rejected(client: ApiClient) -> None:
    route, run = _setup(client)
    with client.app.state.session_factory() as session:
        ProjectService(session).delete_entry(run.project_id, run.sources[-1]["entry_id"], 1)
    stale = client.post(route, json=_selection(1, revision=2))
    assert (
        stale.status_code == 409 and stale.json()["detail"]["code"] == "source_changed_review_again"
    )


def test_selection_on_later_page_uses_absolute_ordinals(client: ApiClient) -> None:
    header, first, _, last = _TABLE.splitlines(keepends=True)
    route, _run = _setup(client, header + first + ",,,,,,failed,\n" * 49 + last)
    added = client.post(route, json=_selection(51))
    assert added.status_code == 200, added.text
    origin = added.json()["project"]["entries"][-1]["user_metadata"]["import"]
    assert origin["record_index"] == 0 and origin["record_count"] == 2


def test_ranked_selection_preserves_absolute_file_order_across_pages(client: ApiClient) -> None:
    header, first, _, last = _TABLE.splitlines(keepends=True)
    route, _run = _setup(client, header + first + ",,,,,,failed,\n" * 49 + last)
    result = client.post(route, json=_selection(1, 51))
    assert result.status_code == 200, result.text
    entries = result.json()["project"]["entries"][-2:]
    assert [e["user_metadata"]["import"]["record_index"] for e in entries] == [0, 1]
