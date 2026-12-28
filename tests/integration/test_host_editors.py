"""Project-bound editor sessions with a simulated v1 producer."""

from __future__ import annotations

import hashlib
import time
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy

import pytest
from neistra_api import host_editors, host_runs
from neistra_api.host_adapter import HostError, Payload
from neistra_api.host_api import _tool
from neistra_api.host_catalog import _fingerprint
from neistra_api.host_runtime import runtime_root
from neistra_api.main import create_app

from tests.integration.test_host_runs import Registry, RunCase
from tests.integration.test_host_runs import registry as registry
from tests.integration.test_import_export import create_project
from tests.integration.test_managed_environments import _manager
from tests.support.api_client import ApiClient

_DOCUMENT = "<html>Editor</html>"
_SESSION = "2" * 32


class EditorCase:
    def __init__(self, client: ApiClient, host: Registry, patch: pytest.MonkeyPatch):
        self.run = RunCase(client)
        self.host = host
        self.original = host.request
        self.url = self.run.base + "/host/editors"
        self.client = client
        self.view: Payload = {}
        self.request: Payload = {}
        self.problem = ""
        self.workbench: Payload = {}
        host.tool["spec"]["setup"] = {"required": ["editor.v1"]}
        host.tool["workbench"]["editor"] = {
            "title": "Fixture",
            "id": "editor",
            "fields": ["threshold"],
            "version": 1,
            "sha256": hashlib.sha256(_DOCUMENT.encode()).hexdigest(),
            "sandbox": "allow-scripts",
        }
        host.calls.clear()
        patch.setattr(host_editors, "HostSession", host.connect)
        patch.setattr(host_editors, "_catalog", lambda _: host.catalog)
        patch.setattr(host, "request", self.call)

    def call(self, method: str, params: Payload) -> Payload:
        if method == "submit" and self.problem == "expired":
            raise HostError("expired_editor")
        if method == "review":
            assert params == self.view["draft"]
            result = self.original(method, params)
            snapshot = result["snapshot"]
            snapshot.update(
                environment="1" * 64,
                config_fingerprint="3" * 64,
                workbench=self.workbench,
                editor=params["editor"],
            )
            if self.problem == "digest":
                snapshot["settings"]["threshold"] = 42
            return {**result, "fingerprint": _fingerprint(snapshot)}
        if method != "editor":
            return self.original(method, params)
        assert params["version"] == 1
        action = params["action"]
        if action == "start":
            self.request = deepcopy(params["draft"])
            self.view = {
                "session": _SESSION,
                "revision": 0,
                "expires": int(time.time()) + 3500,
                "dirty": False,
                "saved": False,
                "state": {"n": 2},
            }
        else:
            assert params["session"] == _SESSION
        if action in ("start", "resume"):
            doc = "tampered" if self.problem == "document" else _DOCUMENT
            return {**deepcopy(self.view), "document": doc}
        assert params["revision"] == self.view["revision"]
        if action == "cancel":
            return {"cancelled": True}
        self.view["revision"] += 1
        if action == "update":
            self.view.update(dirty=True, saved=False, state=params["state"])
            self.view.pop("draft", None)
            if self.problem == "lost":
                raise HostError("host_disconnected")
        elif action == "save":
            draft = deepcopy(self.request)
            draft["settings"]["threshold"] = self.view["state"]["n"]
            snapshot = self.original("review", draft)["snapshot"]
            snapshot.update(
                environment="1" * 64, config_fingerprint="3" * 64, workbench=self.workbench
            )
            scope = _fingerprint({k: v for k, v in snapshot.items() if k != "compute"})
            draft["editor"] = {
                "session": _SESSION,
                "revision": self.view["revision"],
                "digest": _fingerprint([scope, self.view["state"]]),
            }
            if self.problem == "inputs":
                draft["inputs"] = {}
            self.view.update(saved=True, dirty=False, draft=draft)
        return deepcopy(self.view)

    def start(self) -> None:
        response = self.client.post(self.url, json=self.run.draft)
        assert response.status_code == 201, response.text
        assert response.headers["Cache-Control"] == "no-store"
        assert _SESSION not in response.text and "a" * 32 not in response.text
        self.key = response.json()["id"]
        self.endpoint = self.url + "/" + self.key
        assert response.json()["document"] == _DOCUMENT

    def proof(self) -> Payload:
        return {**self.run.draft, "editor_id": self.key, "editor_revision": self.view["revision"]}

    def action(self, action: str, revision: int, status: int = 200, **fields: object) -> Payload:
        response = self.client.post(
            self.endpoint, json={"action": action, "revision": revision, **fields}
        )
        assert response.status_code == status, response.text
        assert _SESSION not in response.text and "a" * 32 not in response.text
        result = response.json()
        assert isinstance(result, dict)
        return result


@pytest.fixture
def editor(client: ApiClient, registry: Registry, monkeypatch: pytest.MonkeyPatch) -> EditorCase:
    return EditorCase(client, registry, monkeypatch)


def test_editor_scope_reload_and_lost_acknowledgement(editor: EditorCase) -> None:
    case = editor.run
    client = editor.client
    public = _tool(editor.host.tool)
    assert public["editor"]["version"] == 1
    assert (
        "threshold" not in public["schema"]["properties"] and "threshold" not in public["defaults"]
    )
    assert client.post(case.reviews, json=case.draft).status_code == 409
    assert (
        client.post(editor.url, json={**case.draft, "settings": {"threshold": 3}}).status_code
        == 409
    )
    editor.start()
    assert client.post(case.reviews, json=editor.proof()).status_code == 409
    other = create_project(client)["id"]
    assert (
        client.post(
            editor.endpoint.replace(case.project, other), json={"action": "resume", "revision": 0}
        ).status_code
        == 409
    )
    editor.action("update", 0, 409, state={"file": "/tmp/private"})
    editor.problem = "lost"
    editor.action("update", 0, 409, state={"n": 4})
    editor.problem = ""
    editor.action("save", 0, 409)
    app = create_app(case.settings)
    try:
        editor.client = ApiClient(app)
        assert editor.action("resume", 0)["revision"] == 1
    finally:
        app.state.engine.dispose()
        editor.client = client
    editor.action("save", 0, 409)
    assert editor.action("save", 1)["saved"]
    assert editor.action("resume", 0)["saved"]
    patches: list[Payload] = [
        {"settings": {}},
        {"editor_revision": 1},
        {"auto_import": True},
        {"inputs": {}},
    ]
    for changes in patches:
        assert client.post(case.reviews, json={**editor.proof(), **changes}).status_code == 409
    reviewed = client.post(case.reviews, json=editor.proof())
    assert reviewed.status_code == 201, reviewed.text
    assert _SESSION not in reviewed.text
    assert reviewed.json()["effective"]["threshold"] == 4
    assert editor.host.calls.count("upload") == 1
    assert "submit" not in editor.host.calls
    editor.action("update", 2, state={"n": 7})
    submit = case.reviews + "/" + reviewed.json()["id"] + "/submit"
    assert (
        client.post(submit, json={"fingerprint": reviewed.json()["fingerprint"]}).status_code == 409
    )
    assert _manager(editor.host.root).pinned(reviewed.json()["id"]) is None
    assert (
        not host_runs.path_for(case.settings, case.project, reviewed.json()["id"])
        .with_suffix(".pending")
        .exists()
    )
    assert editor.action("cancel", 3) == {"cancelled": True}
    editor.action("resume", 0, 409)
    assert not (
        runtime_root(case.settings.data_dir) / "editor-sessions" / f"{editor.key}.json"
    ).exists()


@pytest.mark.parametrize("problem", ["digest", "inputs", "document"])
def test_editor_rejects_changed_receipts(editor: EditorCase, problem: str) -> None:
    editor.problem = problem
    if problem == "document":
        assert editor.client.post(editor.url, json=editor.run.draft).status_code == 409
        return
    editor.start()
    if problem == "inputs":
        editor.action("save", 0, 409)
        return
    editor.action("save", 0)
    assert editor.client.post(editor.run.reviews, json=editor.proof()).status_code == 409


@pytest.mark.parametrize(
    ("problem", "status"), [("expired", "REJECTED"), ("lost", "UNCERTAIN"), ("", "RUNNING")]
)
def test_editor_admission_and_dispatch(editor: EditorCase, problem: str, status: str) -> None:
    editor.start()
    editor.action("save", 0)
    case = editor.run
    result = editor.client.post(case.reviews, json=editor.proof()).json()
    route = case.reviews + "/" + result["id"] + "/submit"
    for _ in range(2):
        assert (
            editor.client.post(route, json={"fingerprint": result["fingerprint"]}).status_code
            == 202
        )
    editor.action("cancel", 1, 409)
    editor.problem = problem
    if problem == "lost":
        editor.host.fail = "submit"
    path = host_runs.path_for(case.settings, case.project, result["id"])
    host_runs.advance(case.settings, path)
    run = host_runs.read(path)
    assert run.status == status and run.complete == (problem == "expired")
    assert (_manager(editor.host.root).pinned(run.id) is None) == run.complete


def test_editor_blocks_missing_or_incompatible_declarations(editor: EditorCase) -> None:
    tool = editor.host.tool
    tool["workbench"]["editor"]["version"] = 2
    for _ in range(2):
        visible = _tool(tool)
        assert "editor" not in visible
        assert "missing:editor.v1" in visible["blockers"]["setup"]
        assert editor.client.post(editor.url, json=editor.run.draft).status_code == 409
        tool["workbench"].pop("editor", None)


def test_editor_two_reviews_receive_one_admission(editor: EditorCase) -> None:
    editor.start()
    editor.action("save", 0)
    case = editor.run
    reviews = [editor.client.post(case.reviews, json=editor.proof()).json() for _ in range(2)]

    def submit(review: Payload) -> int:
        result = editor.client.post(
            case.reviews + "/" + review["id"] + "/submit",
            json={"fingerprint": review["fingerprint"]},
        )
        return result.status_code

    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(submit, reviews)) == [202, 409]
    store = _manager(editor.host.root)
    assert sum(store.pinned(review["id"]) is not None for review in reviews) == 1


def test_editor_rejects_secondary_provider_and_stale_project(editor: EditorCase) -> None:
    editor.start()
    editor.run.visibility(False)
    editor.action("resume", 0, 409)
    editor.action("cancel", 0)
    editor.host.tool["workbench"]["settings"] = [{"config_field": "toggle", "title": "Details"}]
    assert (
        "unsupported:editor_with_settings_provider" in _tool(editor.host.tool)["blockers"]["setup"]
    )


def test_editor_keeps_producer_owned_settings_private(editor: EditorCase) -> None:
    tool = editor.host.tool
    tool["ownership"]["private_options"] = "producer"
    tool["workbench"]["settings"] = [{"config_field": "private_options", "title": "Details"}]
    public = _tool(tool)
    assert not public["blockers"]["setup"]
    assert public["settings"] == []
    assert "private_options" not in public["schema"]["properties"]
    editor.start()
    editor.action("save", 0)
    result = editor.client.post(editor.run.reviews, json=editor.proof())
    assert result.status_code == 201, result.text
    assert not result.json().get("producer_settings")
    tool["spec"]["editable"].append("private_options")
    assert "unsupported:editor_with_settings_provider" in _tool(tool)["blockers"]["setup"]


def test_require_fresh_editor_for_reviewed_provider_edits(editor: EditorCase) -> None:
    tool = editor.host.tool
    tool["schema"]["properties"]["options"] = {"type": "object"}
    provider = {"config_field": "options", "title": "Protocol", "managed_fields": ["threshold"]}
    tool["workbench"]["settings"] = [provider]
    assert "unsupported:editor_with_settings_provider" in _tool(tool)["blockers"]["setup"]
    provider["managed_fields"] = []
    assert not _tool(tool)["blockers"]["setup"]
    editor.workbench = {
        "settings": {
            "options": {
                "engine_version": "1",
                "version": 1,
                "fields": [{"path": "repeat", "schema": {"type": "integer"}, "value": 2}],
            }
        },
        "review": {"rows": {"Stage": "Planning", "Count": 2}, "warnings": ["No sampling."]},
    }
    editor.start()
    editor.action("save", 0)
    first = editor.client.post(editor.run.reviews, json=editor.proof())
    assert first.status_code == 201, first.text
    receipt = first.json()
    assert receipt["producer_review"] == {"Stage": "Planning", "Count": 2}
    assert receipt["warnings"][-1]["message"] == "No sampling."
    editor.run.draft["settings"]["options"] = {"repeat": 3}
    assert editor.client.post(editor.url, json=editor.run.draft).status_code == 409
    editor.run.draft["settings_review_id"] = receipt["id"]
    assert editor.client.post(editor.run.reviews, json=editor.proof()).status_code == 409
    editor.action("cancel", 1)
    editor.start()
    editor.action("save", 0)
    assert editor.client.post(editor.run.reviews, json=editor.proof()).status_code == 201
    editor.run.draft["settings"]["options"]["repeat"] = 4
    assert editor.client.post(editor.run.reviews, json=editor.proof()).status_code == 409
