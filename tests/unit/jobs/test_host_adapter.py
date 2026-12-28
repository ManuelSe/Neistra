"""Exercise the real pipe boundary without importing an installed scientific stack."""

import hashlib
import json
import os
import sys
from dataclasses import replace
from pathlib import Path
from typing import cast

import pytest
from neistra_api.host_adapter import (
    HostEnvironment,
    HostError,
    HostSession,
    Method,
    Payload,
)
from neistra_api.host_catalog import HostCatalogCache

_PROCESS = """
import json, os, struct, sys, time
from pathlib import Path

assert sys.argv[1:] == ["-I", "-m", "caddforge.host"]
assert "CADD_FORGE_DEV_PLUGINS" not in os.environ
assert "PYTHONPATH" not in os.environ
assert Path.cwd() == Path(os.environ["CADDFORGE_HOST_ROOT"])
Path("pid").write_text(str(os.getpid()))
mode = Path("mode").read_text()
while True:
    size, = struct.unpack(">I", sys.stdin.buffer.read(4))
    request = json.loads(sys.stdin.buffer.read(size))
    method = request["method"]
    with open("requests", "a") as log:
        print(method, file=log)
    response = {"id": request["id"]}
    if method == "hello":
        assert request["params"] == {"protocol": [1, 0], "required": ["catalog"]}
        response["result"] = {
            "protocol": [True, 0] if mode == "protocol" else [1, 0],
            "max_frame": 256 if mode == "small" else 2097152,
            "capabilities": [] if mode == "missing" else ["catalog", "submit", "shell"],
        }
        if mode == "lookup":
            response["result"]["capabilities"].append("lookup")
    elif method == "lookup":
        assert set(request["params"]) == {"key", "review", "fingerprint"}
        response["result"] = {"phase": "unobserved"}
    elif method == "shutdown":
        if mode == "lost_shutdown":
            break
        response["result"] = {}
    elif method == "submit":
        if mode == "lost_submit":
            break
        response["result"] = {"accepted": True}
    elif mode == "oversize":
        sys.stdout.buffer.write(struct.pack(">I", 2097153))
        sys.stdout.buffer.flush()
        time.sleep(30)
    elif mode == "timeout":
        time.sleep(30)
    elif mode == "validation":
        response.update(error="validation_failed", fields=[{"loc":["name"],"type":"missing"}])
    elif mode == "wrong_id":
        response.update(id="wrong", result={})
    else:
        response["result"] = json.loads(Path("catalog.json").read_text())
    data = json.dumps(response).encode()
    if method == "catalog":
        if mode == "duplicate":
            data = data[:-1] + b', "result": {}}'
        if mode == "overflow":
            data = data.replace(b'[]', b'[1e500]')
    sys.stdout.buffer.write(struct.pack(">I", len(data)) + data)
    sys.stdout.buffer.flush()
    if method == "shutdown":
        break
    if mode == "blocked_write":
        time.sleep(30)
"""


@pytest.fixture
def environment(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> HostEnvironment:
    monkeypatch.setenv("CADD_FORGE_DEV_PLUGINS", "must_not_load")
    monkeypatch.setenv("PYTHONPATH", str(tmp_path))
    python = tmp_path / "python"
    python.write_text(f"#!{sys.executable} -I\n" + _PROCESS)
    python.chmod(0o700)
    root = tmp_path / "private"
    root.mkdir(mode=0o700)
    (root / "mode").write_text("normal")
    (root / "catalog.json").write_text('{"protocol":[1,0],"tools":[],"diagnostics":[]}')
    return HostEnvironment(python, root, "a" * 64)


def _fingerprint(data: Payload) -> str:
    return hashlib.sha256(
        json.dumps(data, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def _tool(key: str, rich: bool = False) -> Payload:
    tool: Payload = {
        "protocol": [1, 0],
        "spec": {"contract": 1, "visibility": "public", "operation": "batch"},
        "schema": {},
        "ownership": {"value": "client"},
        "inputs": [],
        "outputs": [],
    }
    if rich:
        tool["workbench"] = {"tool_id": key, "title": "Example"}
    tool.update(
        contract_fingerprint=_fingerprint(tool),
        id=key,
        provider={"distribution": "example", "entry_point": "sample", "version": "1.2"},
        defaults={"value": False},
        issues=[],
    )
    tool.update(
        descriptor_fingerprint=_fingerprint(tool),
        blockers={"setup": [], "execution": [], "results": ["undeclared_operation"]},
    )
    return tool


def _install(env: HostEnvironment, tools: list[Payload]) -> None:
    catalog = {
        "protocol": [1, 0],
        "tools": tools,
        "diagnostics": [{"code": "provider_failed", "error_type": "ImportError"}],
    }
    (env.root / "catalog.json").write_text(json.dumps(catalog))


def test_partial_catalog(environment: HostEnvironment) -> None:
    rich = _tool("group/rich", True)
    basic = _tool("group/basic")
    duplicate = _tool("group/repeated")
    hidden = _tool("group/internal")
    hidden["spec"]["visibility"] = "internal"
    coordinator = _tool("group/coordinator")
    coordinator["spec"]["operation"] = "coordinator"
    missing = _tool("group/missing")
    missing["provider"]["version"] = None
    mismatched = _tool("group/mismatch", True)
    mismatched["workbench"]["tool_id"] = basic["id"]
    tampered = _tool("group/tampered")
    tampered["defaults"]["value"] = True
    _install(
        environment,
        [
            rich,
            basic,
            duplicate,
            duplicate,
            hidden,
            coordinator,
            missing,
            mismatched,
            tampered,
            {"id": "group/failed", "issues": ["description_failed"]},
        ],
    )
    catalog = HostCatalogCache().discover(environment)
    assert catalog.tools == (rich, basic)
    assert [d["code"] for d in catalog.diagnostics] == [
        "provider_failed",
        "duplicate_id",
        "duplicate_id",
        "missing_provider_identity",
        "workbench_identity_mismatch",
        "invalid_fingerprint",
        "description_failed",
    ]
    assert (environment.root / "requests").read_text().splitlines() == [
        "hello",
        "catalog",
        "shutdown",
    ]


def test_swap_and_rollback(environment: HostEnvironment) -> None:
    cache = HostCatalogCache()
    tool = _tool("new/tool")
    _install(environment, [tool])
    original = cache.discover(environment)
    original.tools[0]["defaults"].clear()
    assert cache.discover(environment).tools == (tool,)
    assert (environment.root / "requests").read_text().count("hello") == 1
    key = tool["id"]
    descriptor = tool["descriptor_fingerprint"]
    with HostSession(environment) as active:
        updated = cache.discover(replace(environment, digest="b" * 64))
        assert active.request("catalog", {})["tools"] == [tool]
    assert updated.resolve(key, updated.digest, descriptor) == tool
    with pytest.raises(HostError, match="stale_catalog"):
        updated.resolve(key, original.digest, descriptor)
    with pytest.raises(HostError, match="stale_descriptor"):
        updated.resolve(key, updated.digest, "wrong")
    with pytest.raises(HostError, match="quarantined"):
        updated.resolve("missing/tool", updated.digest, descriptor)
    assert cache.discover(environment).digest == original.digest
    _install(environment, [])
    assert cache.discover(environment, refresh=True).tools == ()
    _install(environment, [tool])
    cache.invalidate()
    assert cache.discover(environment).tools == (tool,)
    (environment.root / "mode").write_text("protocol")
    with pytest.raises(HostError, match="unsupported_protocol"):
        cache.discover(environment, refresh=True)
    with pytest.raises(HostError, match="unsupported_protocol"):
        cache.discover(environment)


@pytest.mark.parametrize(
    ("mode", "error"),
    [
        ("protocol", "unsupported_protocol"),
        ("missing", "invalid_capabilities"),
        ("oversize", "invalid_frame_size"),
        ("timeout", "host_timeout"),
        ("blocked_write", "host_timeout"),
        ("duplicate", "invalid_response"),
        ("wrong_id", "invalid_response"),
        ("overflow", "invalid_response"),
    ],
)
def test_broken_session(environment: HostEnvironment, mode: str, error: str) -> None:
    (environment.root / "mode").write_text(mode)
    with pytest.raises(HostError, match=error), HostSession(environment, timeout=1) as session:
        session.request("catalog", {"padding": "x" * 1800000})
    with pytest.raises(ProcessLookupError):
        os.kill(int((environment.root / "pid").read_text()), 0)


def test_negotiated_limits(environment: HostEnvironment) -> None:
    (environment.root / "mode").write_text("small")
    with HostSession(environment) as session:
        with pytest.raises(HostError, match="request_too_large"):
            session.request("catalog", {"data": "x" * 300})
        with pytest.raises(HostError, match="invalid_request"):
            session.request("catalog", {"data": float("nan")})
        for method in ("shell", "logs"):
            with pytest.raises(HostError, match="unsupported_method"):
                session.request(cast(Method, method), {})
        assert session.request("catalog", {})["tools"] == []


def test_validation_fields(environment: HostEnvironment) -> None:
    (environment.root / "mode").write_text("validation")
    with HostSession(environment) as session:
        with pytest.raises(HostError, match="validation_failed") as error:
            session.request("catalog", {})
        assert error.value.fields == ({"loc": ["name"], "type": "missing"},)
        assert session.request("submit", {}) == {"accepted": True}


def test_lost_replies_do_not_replay(environment: HostEnvironment) -> None:
    (environment.root / "mode").write_text("lost_shutdown")
    with HostSession(environment) as session:
        assert session.request("submit", {}) == {"accepted": True}
    (environment.root / "mode").write_text("lost_submit")
    with pytest.raises(HostError, match="host_disconnected"), HostSession(environment) as session:
        session.request("submit", {})
    assert (environment.root / "requests").read_text().splitlines() == [
        "hello",
        "submit",
        "shutdown",
        "hello",
        "submit",
    ]


def test_private_root(environment: HostEnvironment) -> None:
    with pytest.raises(HostError, match="invalid_environment"):
        replace(environment, python=Path("python"))
    with pytest.raises(HostError, match="invalid_environment_digest"):
        replace(environment, digest="")
    link = environment.root.with_name("link")
    link.symlink_to(environment.root)
    with pytest.raises(HostError, match="private_workspace_required"):
        HostCatalogCache().discover(replace(environment, root=link))
    environment.root.chmod(0o755)
    with pytest.raises(HostError, match="private_workspace_required"):
        HostCatalogCache().discover(environment)


def test_lookup_only_after_negotiation(environment: HostEnvironment) -> None:
    params = {"key": "k", "review": "e" * 32, "fingerprint": "f" * 64}
    with HostSession(environment) as session, pytest.raises(HostError, match="unsupported_method"):
        session.request("lookup", params)
    (environment.root / "mode").write_text("lookup")
    with HostSession(environment) as session:
        assert session.request("lookup", params) == {"phase": "unobserved"}
    assert (environment.root / "requests").read_text().splitlines() == [
        "hello",
        "shutdown",
        "hello",
        "lookup",
        "shutdown",
    ]
