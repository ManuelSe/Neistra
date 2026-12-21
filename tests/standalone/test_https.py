from __future__ import annotations

import os
import shutil
import socket
import ssl
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from neistra_api.standalone import application
from starlette.websockets import WebSocketDisconnect

from launcher.server import endpoint


def _pair(root: Path, name: str) -> tuple[Path, Path]:
    openssl = shutil.which("openssl")
    assert openssl, "OpenSSL is required to create the trusted test certificate"
    cert, key = root / f"{name}.pem", root / f"{name}.key"
    subprocess.run(
        [
            openssl,
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-days",
            "1",
            "-subj",
            f"/CN={name}",
            "-addext",
            f"subjectAltName=DNS:{name}",
            "-keyout",
            str(key),
            "-out",
            str(cert),
        ],
        check=True,
        capture_output=True,
    )
    return cert, key


def test_tls_identity_and_validation(tmp_path: Path) -> None:
    cert, key = _pair(tmp_path, "workstation.example")
    _, other = _pair(tmp_path, "second.example")
    assert endpoint("0.0.0.0", 9000, cert, key) == "https://workstation.example:9000"
    assert endpoint("192.168.1.100", 443, cert, key) == "https://workstation.example"
    assert endpoint("::1", 9000, None, None) == "http://[::1]:9000"
    with pytest.raises(ValueError, match="hostname"):
        endpoint("other.example", 9000, cert, key)
    for c, k in ((None, key), (cert, None), (cert, other), (cert, tmp_path / "missing")):
        with pytest.raises(ValueError):
            endpoint("0.0.0.0", 9000, c, k)
    with pytest.raises(ValueError) as failure:
        endpoint("0.0.0.0", 9000, key, key)
    assert "PRIVATE KEY" not in str(failure.value)


@pytest.mark.parametrize("host", ["", "host:443", "http://x", "0", "0x7f000001", "1.2.3", "x/y"])
def test_reject_ambiguous_bind(host: str) -> None:
    with pytest.raises(ValueError):
        endpoint(host, 9000, None, None)


def test_origin_and_assets(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NEISTRA_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("NEISTRA_DATABASE_URL", f"sqlite:///{tmp_path / 'api.db'}")
    monkeypatch.setenv("NEISTRA_INSTANCE_ID", "probe")
    monkeypatch.setenv("NEISTRA_ENABLE_TEST_ROUTES", "1")
    monkeypatch.setenv("NEISTRA_AUTO_CREATE_SCHEMA", "1")
    dist = tmp_path / "dist"
    origin = "https://workstation.example:9000"
    with pytest.raises(RuntimeError, match="repair"):
        application(dist, origin)
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("workspace")
    (dist / "assets/main.js").write_text("console.log(1)")
    (dist / "assets/key.pem").write_text("secret")
    (dist / "config.json").write_text("secret")
    app = application(dist, origin)
    assert not app.state.settings.auto_create_schema
    assert not app.state.settings.enable_test_routes
    with TestClient(app, base_url=origin) as client:
        for url in ("/", "/projects/example", "/index.html"):
            assert client.get(url).text == "workspace"
        assert "javascript" in client.get("/assets/main.js").headers["content-type"]
        for url in (
            "/api/unknown",
            "/ws/missing",
            "/assets/x.js",
            "/assets/key.pem",
            "/config.json",
            "/.env",
            "/assets/%2e%2e/index.html",
        ):
            assert client.get(url).status_code == 404
        health = "/api/v1/health"
        response = client.get(health, headers={"Origin": origin})
        assert response.json() == {"status": "ok"}
        assert response.headers["x-neistra-instance"] == "probe"
        assert client.post(health).status_code == 405
        assert client.get("/", headers={"Host": "other.example:9000"}).status_code == 403
        for foreign in ("null", "http://127.0.0.1:5173", "https://workstation.example"):
            reply = client.post("/api/v1/projects", headers={"Origin": foreign})
            assert reply.status_code == 403
            assert "access-control-allow-origin" not in reply.headers
        for headers in ({"Origin": "null"}, {}, {"Origin": origin, "Host": "other"}):
            with (
                pytest.raises(WebSocketDisconnect) as refused,
                client.websocket_connect(
                    "wss://workstation.example:9000/ws/jobs?project_id=x", headers=headers
                ),
            ):
                pytest.fail("foreign socket was accepted")
            assert refused.value.code == 1008


def test_real_trusted_https_and_expiry(tmp_path: Path) -> None:
    ca, ca_key = _pair(tmp_path, "test-ca")
    cert = tmp_path / "server.pem"
    key = tmp_path / "server.key"
    request = tmp_path / "test.csr"
    extensions = tmp_path / "extensions"
    extensions.write_text(
        "subjectAltName=DNS:localhost\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n"
    )
    subprocess.run(
        [
            "openssl",
            "req",
            "-new",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-subj",
            "/CN=localhost",
            "-keyout",
            str(key),
            "-out",
            str(request),
        ],
        capture_output=True,
        check=True,
    )
    for days in ("-1", "1"):
        subprocess.run(
            [
                "openssl",
                "x509",
                "-req",
                "-in",
                str(request),
                "-CA",
                str(ca),
                "-CAkey",
                str(ca_key),
                "-CAcreateserial",
                "-days",
                days,
                "-extfile",
                str(extensions),
                "-out",
                str(cert),
            ],
            capture_output=True,
            check=True,
        )
        if days == "-1":
            with pytest.raises(ValueError, match="validity"):
                endpoint("127.0.0.1", 9000, cert, key)

    with socket.socket() as reservation:
        reservation.bind(("127.0.0.1", 0))
        port = reservation.getsockname()[1]
    origin = endpoint("127.0.0.1", port, cert, key)
    assert origin == f"https://localhost:{port}"
    dist = tmp_path / "apps/web/dist"
    dist.mkdir(parents=True)
    (dist / "index.html").write_text("workspace")
    root = Path(__file__).resolve().parents[2]
    env = dict(
        os.environ,
        PYTHONPATH=os.pathsep.join(
            str(root / p)
            for p in (
                ".",
                "apps/api/src",
                "packages/neistra_core/src",
                "packages/neistra_demo_plugin/src",
            )
        ),
        NEISTRA_DATA_DIR=str(tmp_path / "data"),
        NEISTRA_DATABASE_URL=f"sqlite:///{tmp_path / 'app.db'}",
        NEISTRA_HOST="127.0.0.1",
        NEISTRA_PORT=str(port),
        NEISTRA_CERT_FILE=str(cert),
        NEISTRA_KEY_FILE=str(key),
    )
    trusted = ssl.create_default_context(cafile=str(ca))
    server = subprocess.Popen([sys.executable, "-m", "launcher.server"], cwd=tmp_path, env=env)
    try:
        deadline = time.monotonic() + 30
        with httpx.Client(verify=trusted, trust_env=False) as client:
            while True:
                try:
                    response = client.get(origin)
                    break
                except httpx.ConnectError:
                    if server.poll() is not None or time.monotonic() > deadline:
                        raise
                    time.sleep(0.1)
            assert response.text == "workspace"
            assert client.get(origin + "/api/v1/health").json() == {"status": "ok"}
            with pytest.raises(httpx.ConnectError, match="CERTIFICATE_VERIFY_FAILED"):
                client.get(f"https://127.0.0.1:{port}")
        with pytest.raises(httpx.ConnectError, match="CERTIFICATE_VERIFY_FAILED"):
            httpx.get(origin, trust_env=False)
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()
            server.wait()
