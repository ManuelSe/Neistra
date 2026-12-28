from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from neistra_api import environment_api
from neistra_api.settings import Settings

from tests.integration.test_managed_environments import _manager, _release, _write
from tests.support.api_client import ApiClient

_KEY = "e" * 64
_HEADERS = {"Origin": "http://testserver", "X-Neistra-Management": _KEY}
_BASE = "/api/v1/environments/"


def _client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> ApiClient:
    _release(tmp_path)
    file = tmp_path / "trust/policy.json"
    policy = json.loads(file.read_bytes())
    policy["token_sha256"] = hashlib.sha256(_KEY.encode()).hexdigest()
    _write(file, json.dumps(policy).encode())
    settings = Settings(tmp_path, "sqlite://", environment_policy=file.parent)
    monkeypatch.setattr(environment_api, "managed", lambda _: _manager(tmp_path))
    app = FastAPI()
    app.include_router(environment_api.environment_router(settings))
    return ApiClient(app)


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Origin": "https://example.org"},
        {"X-Neistra-Management": "a" * 64},
        {"X-Forwarded-For": "127.0.0.1"},
        {"Via": "proxy"},
    ],
)
def test_environment_denies_untrusted_access(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, headers: dict[str, str]
) -> None:
    client = _client(tmp_path, monkeypatch)
    response = client.post(_BASE + "state", headers={**_HEADERS, **headers} if headers else {})
    assert response.status_code == 403
    assert _KEY not in response.text
    assert not (tmp_path / "profiles").exists()


def test_environment_management_http(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    client = _client(tmp_path, monkeypatch)

    def post(action: str, **body: object) -> dict[str, Any]:
        response = client.post(_BASE + action, headers=_HEADERS, json=body)
        assert response.status_code in {200, 202}, response.text
        assert _KEY not in response.text and str(tmp_path) not in response.text
        result = response.json()
        assert isinstance(result, dict)
        return result

    def settled() -> dict[str, Any]:
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            state = post("state")
            if state["operation"]["stage"] in {"completed", "failed"}:
                return state
            time.sleep(0.01)
        raise AssertionError("No terminal operation state")

    initial = post("state")
    assert initial["active"] is None
    selection = {"catalog_sha256": initial["catalog"]["catalog_sha256"], "package_ids": ["core"]}
    assert post("preview", **selection)["packages"][0]["package_id"] == "core"
    invalid: list[tuple[dict[str, object], int]] = [
        ({"url": "https://example.org"}, 422),
        ({"package_ids": ["unknown"]}, 409),
        ({"catalog_sha256": "0" * 64}, 409),
    ]
    for change, status in invalid:
        response = client.post(_BASE + "install", headers=_HEADERS, json={**selection, **change})
        assert response.status_code == status
    assert post("install", **selection)["stage"] == "installing"
    first = settled()["active"]
    assert first
    _manager(tmp_path).pin("active-job", first)
    post("repair", digest="0" * 64)
    assert settled()["operation"]["stage"] == "failed"
    assert post("state")["active"] == first
    post("repair", digest=first)
    second = settled()["active"]
    assert second and second != first
    post("remove", digest=first)
    assert "pinned" in settled()["operation"]["error"]
    post("rollback", digest=first)
    assert settled()["active"] == first
    post("remove", digest=second)
    assert [v["digest"] for v in settled()["versions"]] == [first]


def test_environment_engine_profiles_refresh_recovery_and_history(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = _client(tmp_path, monkeypatch)
    directory = tmp_path / "trust"
    catalog = json.loads((directory / "catalog.json").read_bytes())
    policy = json.loads((directory / "policy.json").read_bytes())

    def post(action: str, **body: object) -> dict[str, Any]:
        response = client.post(_BASE + action, headers=_HEADERS, json=body)
        assert response.status_code in (200, 202), response.text
        assert str(tmp_path) not in response.text
        value = response.json()
        assert isinstance(value, dict)
        return value

    def install(package: str) -> dict[str, Any]:
        post("install", catalog_sha256=policy["catalog_sha256"], package_ids=[package])
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            result = post("state")
            if result["operation"]["stage"] in ("failed", "completed"):
                return result
            time.sleep(0.01)
        raise AssertionError("No terminal operation state")

    assert post("state")["catalog"]["profiles"] == []
    catalog["profiles"] = []
    for engine in ("openmm", "openfe", "future-engine"):
        filename = engine.replace("-", "_") + "-1.0-py3-none-any.whl"
        catalog["packages"].append(
            {**catalog["packages"][0], "package_id": engine, "kind": "engine", "filename": filename}
        )
        catalog["profiles"].append({"id": engine, "title": engine, "package_ids": [engine]})
        raw = json.dumps(catalog).encode()
        _write(directory / "catalog.json", raw)
        policy["catalog_sha256"] = hashlib.sha256(raw).hexdigest()
        _write(directory / "policy.json", json.dumps(policy).encode())
        state = post("state")
        assert state["catalog"]["profiles"][-1]["id"] == engine
        if engine == "openfe":
            failed = install(engine)
            assert failed["operation"]["stage"] == "failed"
            assert "openfe" in failed["operation"]["error"]
            assert failed["active"] == state["active"] and failed["versions"] == state["versions"]
        _write(directory / "artifacts" / filename, b"1.0")
        installed = install(engine)
        assert installed["operation"]["stage"] == "completed"
        version = installed["versions"][-1]
        assert version["platform"] == "linux-64" and version["python"] == "3.12"
        assert version["engines"] == [
            {"package_id": engine, "version": "1.0", "qualification": "unknown"}
        ]
        assert installed["versions"][:-1] == state["versions"]
