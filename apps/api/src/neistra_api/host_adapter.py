"""Synchronous, ordered sessions for the installed Host protocol. Run off the event loop."""

from __future__ import annotations

import json
import math
import os
import re
import signal
import struct
import subprocess
import time
from contextlib import suppress
from dataclasses import dataclass, field
from pathlib import Path
from selectors import EVENT_READ, EVENT_WRITE, DefaultSelector
from typing import TYPE_CHECKING, Any, Literal, Self, get_args
from uuid import uuid4

if TYPE_CHECKING:
    from .compute_policy import Site

PROTOCOL = (1, 0)
MAX_FRAME = 4 * 1024 * 1024
Method = Literal[
    "catalog",
    "readiness",
    "upload",
    "download",
    "validate",
    "prepare",
    "editor",
    "review",
    "submit",
    "lookup",
    "status",
    "cancel",
    "logs",
    "results",
    "pipeline.capabilities",
    "pipeline.results",
    "pipeline.plan_resume",
    "pipeline.resume",
]
type Payload = dict[str, Any]


class HostError(Exception):
    """Portable error code and optional producer validation locations."""

    def __init__(self, code: str, fields: tuple[Payload, ...] = ()) -> None:
        super().__init__(code)
        self.code = code
        self.fields = fields


class _OperationError(HostError):
    """A well-framed failure. The session can still serve subsequent requests."""


@dataclass(frozen=True)
class HostEnvironment:
    """Server-resolved installation pin. Never deserialize from a client request."""

    python: Path
    root: Path
    digest: str
    threads: int | None = None
    scheduler: Site | None = field(default=None, repr=False, hash=False)

    def __post_init__(self) -> None:
        if self.threads is not None and (
            type(self.threads) is not int or not 1 <= self.threads <= 2**31 - 1
        ):
            raise HostError("invalid_thread_count")
        if not self.python.is_absolute() or not self.root.is_absolute():
            raise HostError("invalid_environment")
        if not re.fullmatch("[0-9a-f]{64}", self.digest):
            raise HostError("invalid_environment_digest")


def _launch(environment: HostEnvironment) -> subprocess.Popen[bytes]:
    root = environment.root
    try:
        path = [str(environment.python.parent), os.defpath]
        identity: dict[str, str] = {}
        if site := environment.scheduler:
            # A missing shared workspace must never turn into a new empty registry.
            if root.resolve(strict=True) != root or not root.is_relative_to(site.shared_root):
                raise HostError("private_workspace_required")
            for name in ("sbatch", "squeue", "sacct", "scancel"):
                site.command(name)
            path.insert(0, str(site.command_directory))
            identity["USER"] = site.user
        else:
            root.mkdir(mode=0o700, parents=True, exist_ok=True)
        info = root.lstat()
        if root.is_symlink() or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise HostError("private_workspace_required")
        # Hints for supporting runtimes, scoped to this producer and its children.
        hints = {}
        if environment.threads is not None:
            for key in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS"):
                hints[key] = str(environment.threads)
        return subprocess.Popen(
            [environment.python, "-I", "-m", "caddforge.host"],
            cwd=root,
            env={
                **hints,
                "CADDFORGE_HOST_ROOT": str(root),
                "HOME": str(root),
                "PATH": os.pathsep.join(path),
                **identity,
                "LANG": "C.UTF-8",
            },
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
            bufsize=0,
        )
    except (ValueError, OSError):
        raise HostError("host_unavailable") from None


def _unique(pairs: list[tuple[str, Any]]) -> Payload:
    data = dict(pairs)
    if len(pairs) != len(data):
        raise HostError("invalid_response")
    return data


def _decode(data: bytes, key: str) -> Payload:
    try:
        reply = json.loads(data.decode("utf-8"), object_pairs_hook=_unique)
        # Also reject numeric overflow and unpaired surrogates before downstream encoding.
        json.dumps(reply, ensure_ascii=False, allow_nan=False).encode()
    except (ValueError, RecursionError):
        raise HostError("invalid_response") from None
    if not isinstance(reply, dict) or reply.get("id") != key:
        raise HostError("invalid_response")
    result = reply.get("result")
    if isinstance(result, dict) and set(reply) == {"id", "result"}:
        return result
    code = reply.get("error")
    fields = reply.get("fields", [])
    if (
        isinstance(code, str)
        and re.fullmatch("[a-z][a-z0-9_]{0,95}", code)
        and set(reply) <= {"id", "error", "fields"}
        and isinstance(fields, list)
        and len(fields) <= 50
        and all(
            isinstance(field, dict)
            and set(field) == {"loc", "type"}
            and isinstance(field["type"], str)
            and isinstance(field["loc"], list)
            and all(type(part) in (int, str) for part in field["loc"])
            for field in fields
        )
    ):
        raise _OperationError(code, tuple(fields))
    raise HostError("invalid_response")


def _wait(selector: DefaultSelector, deadline: float) -> None:
    remaining = deadline - time.monotonic()
    if remaining <= 0 or not selector.select(remaining):
        raise HostError("host_timeout")


def _read(selector: DefaultSelector, fd: int, size: int, deadline: float) -> bytes:
    data = bytearray()
    while len(data) < size:
        _wait(selector, deadline)
        chunk = os.read(fd, min(65536, size - len(data)))
        if not chunk:
            raise HostError("host_disconnected")
        data.extend(chunk)
    return bytes(data)


def _exchange(process: subprocess.Popen[bytes], frame: bytes, limit: int, timeout: float) -> bytes:
    assert process.stdin and process.stdout
    source = process.stdout.fileno()
    target = process.stdin.fileno()
    deadline = time.monotonic() + timeout
    with DefaultSelector() as selector:
        selector.register(target, EVENT_WRITE)
        pending = memoryview(frame)
        while pending:
            _wait(selector, deadline)
            pending = pending[os.write(target, pending) :]
        selector.unregister(target)
        selector.register(source, EVENT_READ)
        (size,) = struct.unpack(">I", _read(selector, source, 4, deadline))
        if not 0 < size <= limit:
            raise HostError("invalid_frame_size")
        return _read(selector, source, size, deadline)


def check_protocol(value: object) -> None:
    if (
        value != list(PROTOCOL)
        or not isinstance(value, list)
        or any(type(x) is not int for x in value)
    ):
        raise HostError("unsupported_protocol")


class HostSession:
    """One context per operation group, bound to one private workspace and installation."""

    def __init__(self, environment: HostEnvironment, timeout: float = 30) -> None:
        if not math.isfinite(timeout) or timeout <= 0:
            raise ValueError("Invalid host timeout")
        self.environment = environment
        self.timeout = timeout
        self.capabilities: frozenset[str] = frozenset()
        self._limit = MAX_FRAME
        self._process: subprocess.Popen[bytes] | None = None

    def __enter__(self) -> Self:
        if self._process:
            raise HostError("session_in_use")
        self._process = process = _launch(self.environment)
        try:
            assert process.stdin
            os.set_blocking(process.stdin.fileno(), False)
            self._limit = MAX_FRAME
            hello = self._call(
                "hello", {"protocol": PROTOCOL, "required": ["catalog"]}, self.timeout
            )
            check_protocol(hello.get("protocol"))
            capabilities = hello.get("capabilities")
            if (
                not isinstance(capabilities, list)
                or not all(isinstance(item, str) and 0 < len(item) <= 128 for item in capabilities)
                or "catalog" not in capabilities
            ):
                raise HostError("invalid_capabilities")
            self.capabilities = frozenset(capabilities)
            limit = hello.get("max_frame")
            if type(limit) is not int or limit < 1:
                raise HostError("invalid_frame_size")
            self._limit = min(MAX_FRAME, limit)
            return self
        except BaseException:
            self._close()
            raise

    def request(self, method: Method, params: Payload) -> Payload:
        if method not in get_args(Method) or method not in self.capabilities:
            raise HostError("unsupported_method")
        return self._call(method, params, self.timeout)

    def _call(self, method: str, params: Payload, timeout: float) -> Payload:
        if not self._process:
            raise HostError("session_closed")
        key = uuid4().hex
        try:
            data = json.dumps(
                {"id": key, "method": method, "params": params},
                allow_nan=False,
                separators=(",", ":"),
            ).encode()
        except (TypeError, ValueError, RecursionError):
            raise HostError("invalid_request") from None
        if len(data) > self._limit:
            raise HostError("request_too_large")
        try:
            frame = struct.pack(">I", len(data)) + data
            reply = _exchange(self._process, frame, self._limit, timeout)
            return _decode(reply, key)
        except _OperationError:
            raise
        except (OSError, HostError) as exc:
            # Never resynchronize, replay a request or infer non-execution from a lost reply.
            self._close()
            if isinstance(exc, OSError):
                raise HostError("host_disconnected") from None
            raise

    def __exit__(self, *_: object) -> None:
        # A failed shutdown cannot change the result of an acknowledged operation.
        if process := self._process:
            with suppress(HostError, OSError, subprocess.TimeoutExpired):
                self._call("shutdown", {}, min(1.0, self.timeout))
                process.wait(timeout=1)
            self._close()

    def _close(self) -> None:
        process, self._process = self._process, None
        if process:
            if process.poll() is None:
                with suppress(ProcessLookupError):
                    os.killpg(process.pid, signal.SIGKILL)
                with suppress(subprocess.TimeoutExpired):
                    process.wait(timeout=2)
            assert process.stdin and process.stdout
            process.stdin.close()
            process.stdout.close()
