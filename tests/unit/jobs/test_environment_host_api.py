"""Test public discovery and target probes independently of installed wheels."""

from pathlib import Path
from types import SimpleNamespace
from typing import Self

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from neistra_api import host_api
from neistra_api.host_adapter import HostEnvironment, HostError, Payload
from neistra_api.host_catalog import HostCatalog
from neistra_api.host_runtime import runtime_root
from neistra_api.settings import Settings

TOOLS = "/api/v1/host/tools"
PROBE = "/api/v1/host/readiness"
DIGEST = "a" * 64
REQUEST = {
    "tool_id": "test/tool",
    "catalog_digest": DIGEST,
    "descriptor_fingerprint": "f" * 64,
    "target": "local",
}


def _descriptor() -> Payload:
    return {
        "id": "test/tool",
        "descriptor_fingerprint": "f" * 64,
        "provider": {"version": "2.0", "distribution": "example", "entry_point": "private"},
        "spec": {"editable": ["toggle", "threshold", "options", "host"], "operation": "batch"},
        "ownership": {
            "toggle": "client",
            "threshold": "client",
            "options": "client",
            "host": "host",
        },
        "schema": {
            "properties": {
                "toggle": {"type": "boolean"},
                "threshold": {"type": "number"},
                "options": {"$ref": "#/$defs/Options"},
                "host": {"default": "/private/secret"},
            },
            "$defs": {"Options": {"type": "object"}, "Host": {"title": "private"}},
            "required": ["options", "host"],
        },
        "defaults": {"toggle": False, "threshold": 0, "options": None, "host": "private"},
        "inputs": [
            {
                "name": "records",
                "config_field": "private",
                "kind": "file",
                "required": True,
                "semantics": {"role": "candidate", "ordered": True},
            }
        ],
        "outputs": [
            {
                "name": "table",
                "result_path_key": "private",
                "kind": "table",
                "required": True,
                "semantics": {"role": "scores"},
            }
        ],
        "workbench": {
            "title": "Example",
            "defaults": {"host": "private"},
            "groups": [
                {
                    "title": "Advanced",
                    "fields": ["threshold", "host"],
                    "advanced": True,
                    "show_when": {"toggle": True},
                }
            ],
            "input_choices": [
                {
                    "id": "source",
                    "title": "Source",
                    "alternatives": [{"title": "Records", "fields": ["private"]}],
                }
            ],
        },
        "blockers": {"setup": [], "execution": [], "results": ["missing:provider"]},
    }


class Store:
    def __init__(self, path: Path):
        self.path = path
        self.digest: str | None = DIGEST
        self.calls: list[Payload] = []
        self.report: Payload = {"target": "local", "status": "ready", "checks": []}
        self.failure: str | None = None
        self.swap = False
        self.tool = _descriptor()

    def active(self) -> SimpleNamespace | None:
        return SimpleNamespace(digest=self.digest) if self.digest else None

    def prefix(self, digest: str) -> Path:
        return self.path / digest


def _client(tmp_path: Path) -> TestClient:
    app = FastAPI()
    app.include_router(host_api.host_router(Settings(tmp_path, "sqlite://")))
    return TestClient(app)


@pytest.fixture
def api(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[TestClient, Store]:
    store = Store(tmp_path)
    for digest in (DIGEST, "b" * 64):
        binary = store.prefix(digest) / "bin/python"
        binary.parent.mkdir(parents=True)
        binary.touch()
    monkeypatch.setattr(host_api, "managed", lambda settings: store)

    class Cache:
        def discover(self, env: HostEnvironment) -> HostCatalog:
            invalid = {
                **_descriptor(),
                "id": "test/broken",
                "defaults": {"options": "/private/path"},
            }
            return HostCatalog(
                env.digest,
                (1, 0),
                frozenset({"readiness"}),
                (store.tool, invalid),
                ({"code": "provider_failed", "provider": "private"},),
                env.digest,
            )

        def invalidate(self) -> None:
            pass

    class Session:
        def __init__(self, env: HostEnvironment):
            assert env.python == store.prefix(env.digest) / "bin/python"
            assert env.root == runtime_root(tmp_path) / "host-workspaces" / env.digest

        def __enter__(self) -> Self:
            return self

        def __exit__(self, *_: object) -> None:
            pass

        def request(self, method: str, params: Payload) -> Payload:
            assert method == "readiness"
            store.calls.append(params)
            if store.swap:
                store.digest = "b" * 64
            if store.failure:
                raise HostError(store.failure)
            return store.report

    monkeypatch.setattr(host_api, "HostCatalogCache", Cache)
    monkeypatch.setattr(host_api, "HostSession", Session)
    return _client(tmp_path), store


def test_not_configured(tmp_path: Path) -> None:
    assert _client(tmp_path).get(TOOLS).json()["diagnostics"] == ["not_configured"]


def test_public_projection(api: tuple[TestClient, Store]) -> None:
    client, store = api
    response = client.get(TOOLS)
    assert response.headers["Cache-Control"] == "no-store"
    assert "private" not in response.text
    assert response.json()["diagnostics"] == ["provider_failed", "invalid_public_descriptor"]
    (tool,) = response.json()["tools"]
    assert tool["title"] == "Example"
    assert tool["defaults"] == {"toggle": False, "threshold": 0, "options": None}
    assert set(tool["schema"]["properties"]) == set(tool["defaults"])
    assert tool["schema"]["required"] == ["options"]
    assert list(tool["schema"]["$defs"]) == ["Options"]
    assert tool["groups"][0]["fields"] == ["threshold"]
    assert tool["groups"][0]["show_when"] == {"toggle": True}
    assert tool["input_choices"][0]["alternatives"][0]["fields"] == ["records"]
    assert tool["inputs"][0]["semantics"]["ordered"]
    assert tool["outputs"][0]["semantics"]["role"] == "scores"
    assert tool["blockers"]["results"] == ["missing:provider"]
    store.digest = None
    assert client.get(TOOLS).json()["diagnostics"] == ["no_active_environment"]


@pytest.mark.parametrize(
    ("status", "overall"),
    [
        ("missing", "blocked"),
        ("incompatible", "blocked"),
        ("timeout", "unknown"),
        ("unknown", "unknown"),
    ],
)
def test_dependency_checks(api: tuple[TestClient, Store], status: str, overall: str) -> None:
    client, store = api
    req = {
        "name": "java",
        "kind": "executable",
        "versions": ">=17",
        "required": True,
        "administrator": True,
        "remedy": "Install Java 17",
        "arguments": ["/private/path"],
    }
    store.report = {
        "target": "local",
        "status": overall,
        "checks": [
            {
                "status": status,
                "requirement": req,
                "observed": "11" if status == "incompatible" else None,
            }
        ],
    }
    response = client.post(PROBE, json=REQUEST)
    assert "private" not in response.text
    assert response.json()["status"] == overall
    check = response.json()["checks"][0]
    assert check["status"] == status and check["remedy"] == "Install Java 17"
    req["remedy"] = "Use /private/path"
    assert "private" not in client.post(PROBE, json=REQUEST).text
    store.report = {"target": "planning", "status": "ready", "checks": []}
    assert client.post(PROBE, json={**REQUEST, "target": "planning"}).json()["status"] == "ready"
    assert store.calls[-1] == {"tool": "test/tool", "target": "planning"}


def test_reject_stale_or_untrusted(api: tuple[TestClient, Store]) -> None:
    client, store = api
    for change in ({"descriptor_fingerprint": "d" * 64}, {"tool_id": "test/missing"}):
        assert client.post(PROBE, json={**REQUEST, **change}).status_code == 409
    for invalid in ({"python": "/bin/python"}, {"target": "shell"}, {"on_allocated_worker": True}):
        assert client.post(PROBE, json={**REQUEST, **invalid}).status_code == 422
    store.digest = "b" * 64
    assert client.get(TOOLS).json()["environment_digest"] == store.digest
    assert client.post(PROBE, json=REQUEST).status_code == 409
    assert not store.calls
    store.digest = DIGEST
    store.swap = True
    assert client.post(PROBE, json=REQUEST).status_code == 409


def test_unknown_targets(api: tuple[TestClient, Store]) -> None:
    client, store = api
    report = client.post(PROBE, json={**REQUEST, "target": "allocated"}).json()
    assert report["status"] == "unknown" and "allocated worker" in report["reason"]
    assert not store.calls
    store.failure = "host_timeout"
    assert "timed out" in client.post(PROBE, json=REQUEST).json()["reason"]
    store.failure = None
    store.report["target"] = "planning"
    assert client.post(PROBE, json=REQUEST).json()["status"] == "unknown"
    store.report["target"] = "local"
    assert client.post(PROBE, json=REQUEST).json()["status"] == "ready"


@pytest.mark.parametrize(
    "status",
    [
        "ready",
        "workspace_required",
        "absent",
        "ambiguous",
        "invalid_metadata",
        "discovery_failed",
        "load_failed",
        "invalid_provider",
        "description_failed",
    ],
)
def test_workbench_provider_evidence(api: tuple[TestClient, Store], status: str) -> None:
    client, store = api
    if status != "ready":
        del store.tool["workbench"]
    identified = status in {"ready", "load_failed", "invalid_provider", "description_failed"}
    evidence = {
        "status": status,
        "distribution": "presentation" if identified else None,
        "version": "2!1.0+cpu" if identified else None,
    }
    store.tool["workbench_provider"] = {**evidence, "trace": "/private/secret"}
    response = client.get(TOOLS)
    assert "private" not in response.text
    (tool,) = response.json()["tools"]
    assert tool["workbench_provider"] == evidence
    assert tool["provider"] == {"distribution": "example", "version": "2.0"}
    assert tool["title"] == ("Example" if status == "ready" else "test/tool")
    assert tool["blockers"]["execution"] == []
    assert "toggle" in tool["schema"]["properties"]


def test_required_workbench_stays_blocked(api: tuple[TestClient, Store]) -> None:
    client, store = api
    del store.tool["workbench"]
    store.tool["workbench_provider"] = {"status": "absent", "distribution": None, "version": None}
    store.tool["blockers"]["setup"] = ["missing:workbench.v1"]
    store.tool["blockers"]["execution"] = ["setup_blocked"]
    assert client.get(TOOLS).json()["tools"][0]["blockers"] == store.tool["blockers"]


@pytest.mark.parametrize("rich", [True, False])
def test_legacy_provider_is_unreported(api: tuple[TestClient, Store], rich: bool) -> None:
    client, store = api
    if not rich:
        del store.tool["workbench"]
    (tool,) = client.get(TOOLS).json()["tools"]
    assert tool["workbench_provider"] is None
    assert bool(tool["groups"]) == rich


@pytest.mark.parametrize(
    "override",
    [
        {"distribution": "/private/secret"},
        {"version": None},
        {"status": "absent"},
        {"status": "unsafe"},
    ],
)
def test_invalid_workbench_evidence(api: tuple[TestClient, Store], override: Payload) -> None:
    client, store = api
    store.tool["workbench_provider"] = {
        "status": "ready",
        "distribution": "gui",
        "version": "1",
        **override,
    }
    response = client.get(TOOLS)
    assert "private" not in response.text
    assert not response.json()["tools"]
    assert "invalid_public_descriptor" in response.json()["diagnostics"]


def test_administrator_java_recheck_without_environment_change(
    api: tuple[TestClient, Store],
) -> None:
    client, store = api
    requirement = {
        "name": "java",
        "kind": "executable",
        "versions": ">=17",
        "required": True,
        "administrator": True,
        "remedy": "Ask your administrator for Java 17 or newer.",
    }
    for status, overall, observed in [("missing", "blocked", None), ("ready", "ready", "21.0.10")]:
        store.report = {
            "target": "local",
            "status": overall,
            "checks": [{"requirement": requirement, "status": status, "observed": observed}],
        }
        response = client.post(PROBE, json=REQUEST)
        assert response.headers["Cache-Control"] == "no-store"
        assert response.json()["status"] == overall
        assert response.json()["checks"] == [
            {**requirement, "status": status, "observed": observed}
        ]
    assert store.calls == [{"tool": "test/tool", "target": "local"}] * 2
    assert store.digest == DIGEST


def test_dependency_condition_is_preserved_and_sanitized(api: tuple[TestClient, Store]) -> None:
    client, store = api
    req = dict(
        name="preparer",
        kind="executable",
        versions="",
        required=False,
        required_without_input="prepared",
        administrator=False,
        remedy="Supply a prepared input",
    )
    store.report = dict(
        target="local",
        status="ready",
        checks=[dict(status="missing", requirement=req, observed=None)],
    )
    assert (
        client.post(PROBE, json=REQUEST).json()["checks"][0]["required_without_input"] == "prepared"
    )
    req["required_without_input"] = "/private/path"
    response = client.post(PROBE, json=REQUEST)
    assert response.json()["status"] == "unknown" and "private" not in response.text
