"""Lease-scoped startup, readiness and process ownership."""

import hashlib
import ipaddress
import json
import os
import secrets
import signal
import socket
import ssl
import subprocess
import sys
import time
import webbrowser
from contextlib import ExitStack
from http.client import HTTPConnection, HTTPException, HTTPSConnection
from pathlib import Path
from urllib.parse import urlsplit

from .config import read, save, version
from .ownership import WINDOWS_ENTRY, child_job
from .runtime import reconcile
from .server import endpoint
from .storage import lease, migrate


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def ready(state: dict[str, str], *, api_only: bool = False) -> bool:
    url = urlsplit(state["url"])
    host = {"0.0.0.0": "127.0.0.1", "::": "::1"}.get(state["host"], state["host"])
    conn: HTTPConnection
    for route in ("/health", "/api/v1/health", "/"):
        if api_only and route == "/health":
            continue
        if route == "/health":
            conn = HTTPConnection("127.0.0.1", int(state["worker"]), timeout=1)
        elif url.scheme == "https":
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
            context.check_hostname = False
            context.verify_flags |= ssl.VERIFY_X509_PARTIAL_CHAIN
            context.load_verify_locations(cafile=state["cert-file"])
            conn = HTTPSConnection(host, int(state["port"]), timeout=1, context=context)
        else:
            conn = HTTPConnection(host, int(state["port"]), timeout=1)
        try:
            conn.request("GET", route, headers={"Host": url.netloc})
            response = conn.getresponse()
            if response.status != 200:
                return False
            if route == "/":
                return b'<div id="root"' in response.read()
            if response.getheader("X-Neistra-Instance") != state["id"]:
                return False
        except (OSError, HTTPException):
            return False
        finally:
            conn.close()
    return False


def stop(child: subprocess.Popen[bytes]) -> None:
    if os.name == "nt":
        if child.poll() is None:
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(child.pid)], capture_output=True)
    else:
        try:
            os.killpg(child.pid, signal.SIGTERM)
            child.wait(8)
        except subprocess.TimeoutExpired:
            os.killpg(child.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    child.wait()


def launch(
    home: Path,
    root: Path,
    data: Path,
    db: Path,
    settings: dict[str, str],
    fds: tuple[int, ...],
    *,
    probe: bool = False,
) -> None:
    log = home / "service.log"
    instance = home / "instance.json"
    state = dict(settings, worker=str(free_port()), id=secrets.token_hex(24))
    env = dict(
        os.environ,
        NEISTRA_DATA_DIR=str(data),
        NEISTRA_DATABASE_URL=f"sqlite:///{db}",
        NEISTRA_INSTANCE_ID=state["id"],
        NEISTRA_JOB_WORKER_HEALTH_PORT=state["worker"],
        NEISTRA_HOST=state["host"],
        NEISTRA_PORT=state["port"],
        NEISTRA_CERT_FILE=state["cert-file"],
        NEISTRA_KEY_FILE=state["key-file"],
        NEISTRA_AUTO_CREATE_SCHEMA="0",
        NEISTRA_ENABLE_TEST_ROUTES="0",
    )
    env["PYTHONPATH"] = os.pathsep.join(
        [
            str(root / p)
            for p in (
                "apps/api/src",
                "packages/neistra_core/src",
                "packages/neistra_demo_plugin/src",
            )
        ]
        + ([env["PYTHONPATH"]] if env.get("PYTHONPATH") else [])
    )
    python = root / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    with ExitStack() as stack:
        stream = stack.enter_context(log.open("ab"))
        assign = stack.enter_context(child_job())
        services = []
        deadline = time.monotonic() + 90
        for module in ("launcher.server", "neistra_api.worker"):
            child = subprocess.Popen(
                [str(python), "-c", WINDOWS_ENTRY, module]
                if os.name == "nt"
                else [str(python), "-m", module],
                stdin=subprocess.PIPE if os.name == "nt" else subprocess.DEVNULL,
                cwd=root,
                env=env,
                stdout=stream,
                stderr=subprocess.STDOUT,
                start_new_session=os.name != "nt",
                pass_fds=fds if os.name != "nt" else (),
            )
            stack.callback(stop, child)
            assign(child)
            services.append((module, child))
            if module == "launcher.server":
                # A failed API bind must never trigger abandoned-job recovery
                # or consume queued work in the real store.
                while not ready(state, api_only=True):
                    if child.poll() is not None or time.monotonic() >= deadline:
                        raise RuntimeError(
                            f"API failed to start. Check {log} and the configured port."
                        )
                    time.sleep(0.25)
                if child.poll() is not None:
                    raise RuntimeError(f"API stopped during startup. Check {log}.")
        started = False
        while True:
            for name, service in services:
                if service.poll() is not None:
                    raise RuntimeError(f"{name} stopped. Check {log} and the configured port.")
            if not started:
                if ready(state):
                    if probe:
                        return
                    save(instance, state)
                    stack.callback(instance.unlink, missing_ok=True)
                    started = True
                    print(f"Ready at {state['url']} — Ctrl+C to stop.", flush=True)
                    if state["open-browser"] == "true":
                        open_browser(state["url"])
                elif time.monotonic() >= deadline:
                    raise RuntimeError(f"Readiness timed out. Check {log}.")
            time.sleep(0.25)


def open_browser(url: str) -> None:
    try:
        if sys.platform.startswith("linux") and not (
            os.getenv("DISPLAY") or os.getenv("WAYLAND_DISPLAY") or os.getenv("BROWSER")
        ):
            raise webbrowser.Error()
        if webbrowser.open(url):
            return
    except (OSError, webbrowser.Error):
        pass
    print(f"Open {url} in your browser.", flush=True)


def network(values: dict[str, str]) -> dict[str, str]:
    cert, key = (Path(values[k]) if values[k] else None for k in ("cert-file", "key-file"))
    url = endpoint(values["host"], int(values["port"]), cert, key)
    return dict(values, url=url)


def check_port(host: str, port: int) -> None:
    # Catch conflicts before any migration. The live API probe independently
    # validates service identity if another process wins the subsequent bind.
    for family, kind, protocol, _, address in socket.getaddrinfo(
        host, port, type=socket.SOCK_STREAM
    ):
        with socket.socket(family, kind, protocol) as test:
            if sys.platform == "win32":
                test.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            else:
                test.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                test.bind(address)
            except OSError as exc:
                raise RuntimeError(
                    f"Cannot bind {host} port {port}. Check the address or use --port."
                ) from exc


def run(home: Path, root: Path, data: Path, db: Path, values: dict[str, str], command: str) -> int:
    for key in ("cert-file", "key-file"):
        if values[key] and any(
            Path(values[key]).is_relative_to(folder.resolve())
            for folder in (root / "apps/web", data, home / "versions")
        ):
            raise ValueError("Keep TLS files outside web assets, managed versions and the store.")
    settings = network(values)
    print(f"Neistra {version(root)}", flush=True)
    settings["identity"] = hashlib.sha256(
        json.dumps(
            [
                str(root),
                str(data),
                str(db),
                version(root),
                {
                    k: v
                    for k, v in os.environ.items()
                    if k.startswith(("NEISTRA_", "MOLWEAVE_"))
                    and not k.endswith(
                        ("_OPEN_BROWSER", "_HOST", "_PORT", "_DATA_DIR", "_DATABASE_URL")
                    )
                },
                hashlib.sha256(Path(values["cert-file"]).read_bytes()).hexdigest()
                if values["cert-file"]
                else None,
                {k: v for k, v in settings.items() if k != "open-browser"},
            ],
            sort_keys=True,
        ).encode()
    ).hexdigest()
    with ExitStack() as stack:
        try:
            fds = stack.enter_context(lease(home, root, data, db))
        except BlockingIOError:
            instance = home / "instance.json"
            if command == "start" and instance.exists():
                state = read(instance)
                if state.get("identity") == settings["identity"] and ready(state):
                    print(f"Already running at {state['url']}. Stop it in the original terminal.")
                    return 0
            raise
        if read(home / "active.json")["root"] != str(root):
            raise RuntimeError("Active installation changed. Retry neistra.")
        from .update import recover

        if command == "start":
            check_port(values["host"], int(values["port"]))
        check = command == "doctor"
        recover(home, root, data, db, check=check)
        if not check:
            (home / "instance.json").unlink(missing_ok=True)
        reconcile(root, check=check)
        migrate(home, root, data, db, check=check)
        if command != "start":
            print(f"Installation healthy. Data: {data}. Logs: {home / 'service.log'}")
            return 0
        host = values["host"]
        if host != "localhost" and not all(
            ipaddress.ip_address(a[4][0]).is_loopback for a in socket.getaddrinfo(host, None)
        ):
            print(
                "Warning: no authentication. Anyone who can reach this address can read "
                "and change your projects. Use a trusted network only.",
                flush=True,
            )
            if not values["cert-file"]:
                print(
                    "Remote editing requires trusted HTTPS. Supply --cert-file and --key-file.",
                    flush=True,
                )

        def terminate(*_: object) -> None:
            raise KeyboardInterrupt

        previous = signal.signal(signal.SIGTERM, terminate)
        stack.callback(signal.signal, signal.SIGTERM, previous)
        try:
            launch(home, root, data, db, settings, fds)
        except KeyboardInterrupt:
            print("Stopped.")
    return 0
