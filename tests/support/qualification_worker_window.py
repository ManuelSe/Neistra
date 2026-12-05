"""Finite ordinary qualification ownership; never a replacement worker scheduler."""

from __future__ import annotations

import hashlib
import json
import os
import re
import signal
import stat
import subprocess
import sys
import tempfile
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, BinaryIO, cast

from tests.support.entry_filter_campaign import NONCE_VARIABLE as NONCE_VARIABLE

WINDOW_VARIABLE = "NEISTRA_ORDINARY_WINDOW"
CANDIDATE_VARIABLE = "NEISTRA_QUALIFICATION_CANDIDATE"
OWNER_FD_VARIABLE = "NEISTRA_ORDINARY_OWNER_FD"
WINDOWS = ("chromium", "mobile-chromium")
GRACE_NS = 10_000_000_000
TRACKER_PYTHON = "3.12.3"
TRACKER_SOURCE_SHA256 = "b0099f5e2285fe2462b77c47bbf29220b57c778741a34f386c10c1e9940884c8"
ROOT = Path(__file__).resolve().parents[2]
OWNER = "worker-owner.json"
REQUEST = "stop-request.json"
ACK = "stop-ack.json"
EXIT = "worker-exit.json"
Json = dict[str, Any]


class WindowRefusal(RuntimeError):
    """Missing or contradictory ordinary-window evidence."""


class WindowStopped(BaseException):
    """Only raised after the accepted original idle turn and tracer cleanup."""


def require(condition: object, message: str) -> None:
    if not condition:
        raise WindowRefusal(message)


def selector() -> str | None:
    window = os.environ.get(WINDOW_VARIABLE)
    require(window is None or window in WINDOWS, "Unknown ordinary window selector")
    return window


def canonical(path: Path) -> Path:
    require(path.is_absolute() and ".." not in path.parts, "Noncanonical window path")
    require(path == path.resolve(), "Noncanonical or symlink window path")
    require(not any(p.is_symlink() for p in (path, *path.parents)), "Symlink window path")
    return path


def trace_path(data: Path, window: str) -> Path:
    require(window in WINDOWS, "Unknown ordinary window selector")
    return canonical(data) / "qualification" / f"ordinary-{window}" / "worker-turns.jsonl"


@contextmanager
def held_directory(path: Path) -> Iterator[int]:
    canonical(path)
    descriptor = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    before = os.fstat(descriptor)
    try:
        require(before.st_uid == os.getuid(), "Window directory is not owned")
        yield descriptor
        canonical(path)
        after = path.stat()
        require(
            (before.st_dev, before.st_ino) == (after.st_dev, after.st_ino),
            "Window directory changed",
        )
    finally:
        os.close(descriptor)


@contextmanager
def stable_file(path: Path, limit: int) -> Iterator[BinaryIO]:
    canonical(path)
    with held_directory(path.parent) as directory:
        descriptor = os.open(
            path.name, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW, dir_fd=directory
        )
        with os.fdopen(descriptor, "rb") as handle:
            before = os.fstat(handle.fileno())
            require(
                stat.S_ISREG(before.st_mode)
                and before.st_uid == os.getuid()
                and 0 < before.st_size <= limit,
                "Missing/oversize/nonregular window file",
            )
            yield handle
            after = os.fstat(handle.fileno())
            named = os.stat(path.name, dir_fd=directory, follow_symlinks=False)

            def fields(row: os.stat_result) -> tuple[int, int, int, int]:
                return row.st_dev, row.st_ino, row.st_size, row.st_mtime_ns

            require(fields(before) == fields(after) == fields(named), "Window file changed")


def digest(path: Path) -> str:
    result = hashlib.sha256()
    with stable_file(path, 128 * 1024 * 1024) as handle:
        while block := handle.read(1024 * 1024):
            result.update(block)
    return result.hexdigest()


def encode_control(value: Json) -> bytes:
    return (json.dumps(value, sort_keys=True, allow_nan=False) + "\n").encode()


def publish(path: Path, value: Json) -> None:
    """Publish whole durable JSON atomically, with no replacement of any inode."""
    canonical(path)
    body = encode_control(value)
    with held_directory(path.parent) as directory:
        temporary: Path | None = None
        try:
            with tempfile.NamedTemporaryFile(
                dir=f"/proc/self/fd/{directory}", prefix=".publish-", delete=False
            ) as out:
                temporary = Path(out.name)
                out.write(body)
                out.flush()
                os.fsync(out.fileno())
            os.link(temporary, path.name, dst_dir_fd=directory, follow_symlinks=False)
            os.fsync(directory)
        finally:
            if temporary is not None:
                temporary.unlink()
                os.fsync(directory)


def parse_control(body: bytes) -> Json:
    def unique(pairs: list[tuple[str, Any]]) -> Json:
        result: Json = {}
        for key, value in pairs:
            require(key not in result, "Duplicate JSON key")
            result[key] = value
        return result

    value = json.loads(
        body,
        object_pairs_hook=unique,
        parse_constant=lambda _: require(False, "Nonfinite control JSON"),
    )
    require(isinstance(value, dict), "Control file must be a JSON object")
    return cast(Json, value)


def load(path: Path) -> Json:
    with stable_file(path, 256 * 1024) as handle:
        return parse_control(handle.read())


@dataclass(frozen=True)
class ProspectiveStop:
    request: Json
    sha256: str
    device: int
    inode: int


def keys(value: Json, expected: set[str]) -> None:
    require(set(value) == expected, "Unexpected control fields")


def exact(actual: Any, expected: Any) -> bool:
    if type(actual) is not type(expected):
        return False
    if isinstance(expected, dict):
        return bool(actual.keys() == expected.keys()) and all(
            exact(actual[key], value) for key, value in expected.items()
        )
    if isinstance(expected, list):
        return len(actual) == len(expected) and all(
            exact(left, right) for left, right in zip(actual, expected, strict=True)
        )
    return bool(actual == expected)


def birth(pid: int) -> Json:
    fields = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
    require(fields[0] not in {"Z", "X", "x"}, "Process is not live")
    return {
        "pid": pid,
        "start_ticks": fields[19],
        "boot_id": Path("/proc/sys/kernel/random/boot_id").read_text().strip(),
    }


def live_children() -> list[int]:
    children: set[int] = set()
    for task in Path("/proc/self/task").iterdir():
        try:
            children.update(int(pid) for pid in (task / "children").read_text().split())
        except FileNotFoundError:
            continue
    # Unreaped children are also unsafe: cleanup has not completed.
    return sorted(children)


def validate_resource_tracker_cleanup(
    value: Any,
    binding: Json,
    python_executable: str,
    *,
    requested_ns: int,
    idle_end_ns: int,
    terminal_ns: int,
    deadline_ns: int,
) -> None:
    """Validate preserved cleanup proof without live process, source or clock reads."""
    require(type(value) is dict, "Tracker cleanup must be an object")
    keys(
        value,
        {
            "schema",
            "python_version",
            "stdlib_source_sha256",
            "worker_birth",
            "tracker_birth",
            "tracker_ppid",
            "tracker_argv",
            "pipe",
            "eof_monotonic_ns",
            "waited_monotonic_ns",
            "wait_status",
            "exit_code",
            "normal_eof",
            "actual_waitpid",
        },
    )
    require(
        value["schema"] == "ordinary-resource-tracker-cleanup-v1"
        and value["python_version"] == TRACKER_PYTHON
        and value["stdlib_source_sha256"] == TRACKER_SOURCE_SHA256,
        "Unsupported tracker cleanup implementation",
    )
    require(exact(value["worker_birth"], binding["worker"]), "Tracker worker birth differs")
    tracker = value["tracker_birth"]
    require(type(tracker) is dict, "Tracker birth must be an object")
    keys(tracker, {"pid", "start_ticks", "boot_id"})
    require(
        type(tracker["pid"]) is int
        and 1 < tracker["pid"] <= 2**53 - 1
        and tracker["pid"] not in {binding["worker"]["pid"], binding["supervisor"]["pid"]}
        and type(tracker["start_ticks"]) is str
        and re.fullmatch(r"[1-9][0-9]*", tracker["start_ticks"])
        and int(tracker["start_ticks"]) >= int(binding["worker"]["start_ticks"])
        and tracker["boot_id"] == binding["worker"]["boot_id"],
        "Tracker birth differs",
    )
    require(
        type(value["tracker_ppid"]) is int
        and 1 < value["tracker_ppid"] <= 2**53 - 1
        and value["tracker_ppid"] == binding["worker"]["pid"],
        "Tracker parent differs",
    )
    pipe = value["pipe"]
    require(type(pipe) is dict, "Tracker pipe must be an object")
    keys(pipe, {"device", "inode", "write_fd", "read_fd"})
    require(
        all(type(pipe[key]) is int and 0 <= pipe[key] <= 2**53 - 1 for key in pipe)
        and pipe["inode"] > 0
        and pipe["write_fd"] != pipe["read_fd"],
        "Invalid tracker pipe",
    )
    require(
        value["tracker_argv"]
        == [
            python_executable,
            "-c",
            f"from multiprocessing.resource_tracker import main;main({pipe['read_fd']})",
        ],
        "Tracker interpreter argv differs",
    )
    for name in ("eof_monotonic_ns", "waited_monotonic_ns"):
        require(
            type(value[name]) is str and re.fullmatch(r"[1-9][0-9]*", value[name]),
            "Invalid tracker cleanup clock",
        )
    require(
        requested_ns
        <= idle_end_ns
        <= int(value["eof_monotonic_ns"])
        <= int(value["waited_monotonic_ns"])
        <= terminal_ns
        <= deadline_ns,
        "Tracker cleanup clock order differs",
    )
    require(
        type(value["wait_status"]) is int
        and value["wait_status"] == 0
        and type(value["exit_code"]) is int
        and value["exit_code"] == 0
        and value["normal_eof"] is True
        and value["actual_waitpid"] is True,
        "Tracker cleanup lacks actual successful EOF wait",
    )


def tracker_ownership(tracker: Any, binding: Json) -> Json:
    """Prove the existing singleton's one live child and its actual pipe endpoints."""
    import fcntl
    from multiprocessing import resource_tracker, spawn, util

    require(
        sys.implementation.name == "cpython"
        and ".".join(str(part) for part in sys.version_info[:3]) == TRACKER_PYTHON,
        "Unsupported Python tracker implementation",
    )
    source = Path(sys.base_prefix) / "lib/python3.12/multiprocessing/resource_tracker.py"
    require(
        Path(resource_tracker.__file__) == canonical(source)
        and hashlib.sha256(source.read_bytes()).hexdigest() == TRACKER_SOURCE_SHA256,
        "Resource tracker stdlib source differs",
    )
    require(resource_tracker._resource_tracker is tracker, "Resource tracker singleton differs")
    pid, fd = tracker._pid, tracker._fd
    require(
        type(pid) is int and pid > 1 and type(fd) is int and fd >= 0,
        "Resource tracker private state is unsupported",
    )
    require(live_children() == [pid], "Only the existing resource tracker child may be reaped")
    worker = birth(os.getpid())
    require(worker == binding["worker"], "Tracker owner is not this worker")
    identity = birth(pid)
    require(
        identity["boot_id"] == worker["boot_id"]
        and int(identity["start_ticks"]) >= int(worker["start_ticks"])
        and pid not in {worker["pid"], binding["supervisor"]["pid"]},
        "Resource tracker birth is outside this worker lifetime",
    )
    proc = Path(f"/proc/{pid}")
    fields = (proc / "stat").read_text().rsplit(")", 1)[1].split()
    require(
        int(fields[1]) == os.getpid() and proc.stat().st_uid == os.getuid(),
        "Resource tracker child parent or UID differs",
    )
    require(
        os.fsdecode(spawn.get_executable()) == sys.executable
        and vars(util)["_args_from_interpreter_flags"]() == [],
        "Unsupported tracker interpreter flags",
    )
    argv = (proc / "cmdline").read_bytes().split(b"\0")
    require(argv[-1] == b"", "Tracker command is not terminated")
    decoded = [part.decode() for part in argv[:-1]]
    require(
        len(decoded) == 3 and decoded[:2] == [sys.executable, "-c"],
        "Resource tracker child interpreter argv differs",
    )
    match = re.fullmatch(
        r"from multiprocessing.resource_tracker import main;main\(([0-9]+)\)", decoded[-1]
    )
    require(match is not None, "Resource tracker child command differs")
    assert match is not None
    read_fd = int(match[1])
    write_info = os.fstat(fd)
    read_info = (proc / "fd" / str(read_fd)).stat()
    read_flags = int(
        next(
            line.split()[1]
            for line in (proc / "fdinfo" / str(read_fd)).read_text().splitlines()
            if line.startswith("flags:")
        ),
        8,
    )
    require(
        stat.S_ISFIFO(write_info.st_mode)
        and stat.S_ISFIFO(read_info.st_mode)
        and (write_info.st_dev, write_info.st_ino) == (read_info.st_dev, read_info.st_ino)
        and fcntl.fcntl(fd, fcntl.F_GETFL) & os.O_ACCMODE == os.O_WRONLY
        and read_flags & os.O_ACCMODE == os.O_RDONLY
        and fd != read_fd,
        "Resource tracker pipe ownership/access differs",
    )
    require(birth(pid) == identity, "Resource tracker birth changed during inspection")
    return {
        "schema": "ordinary-resource-tracker-cleanup-v1",
        "python_version": TRACKER_PYTHON,
        "stdlib_source_sha256": TRACKER_SOURCE_SHA256,
        "worker_birth": worker,
        "tracker_birth": identity,
        "tracker_ppid": os.getpid(),
        "tracker_argv": decoded,
        "pipe": {
            "device": write_info.st_dev,
            "inode": write_info.st_ino,
            "write_fd": fd,
            "read_fd": read_fd,
        },
    }


def cleanup_resource_tracker(binding: Json, request: Json) -> Json:
    """Normal EOF and bounded actual wait, only at the completed original idle boundary."""
    import multiprocessing
    import threading

    module = sys.modules.get("multiprocessing.resource_tracker")
    require(module is not None, "Unknown child cannot be treated as a resource tracker")
    tracker = vars(module).get("_resource_tracker")
    if tracker is None:
        raise WindowRefusal("Resource tracker singleton missing")
    # Inspect all children before active_children() can reap registry members.
    proof = tracker_ownership(tracker, binding)
    require(
        not multiprocessing.active_children(), "Active multiprocessing work prevents tracker EOF"
    )
    lock = tracker._lock
    require(type(lock) is type(threading.RLock()), "Unsupported resource tracker lock")
    deadline = int(request["deadline_monotonic_ns"])
    remaining = deadline - time.monotonic_ns()
    require(
        remaining > 0 and lock.acquire(timeout=remaining / 1_000_000_000),
        "Resource tracker lock exceeded ownership deadline",
    )
    try:
        require(lock._recursion_count() == 1, "Reentrant resource tracker cleanup refused")
        require(exact(tracker_ownership(tracker, binding), proof), "Tracker ownership changed")
        require(
            not multiprocessing.active_children(),
            "Active multiprocessing work prevents tracker EOF",
        )
        require(time.monotonic_ns() <= deadline, "Resource tracker EOF missed ownership deadline")
        pid, fd = tracker._pid, tracker._fd
        proof["eof_monotonic_ns"] = str(time.monotonic_ns())
        os.close(fd)  # The installed tracker exits on normal EOF, never a signal.
        tracker._fd = None
        while True:
            require(
                time.monotonic_ns() <= deadline, "Resource tracker wait exceeded ownership deadline"
            )
            waited, status = os.waitpid(pid, os.WNOHANG)
            if waited:
                tracker._pid = None  # Clear only after actual owning wait, as in the pinned stdlib.
                proof.update(
                    waited_monotonic_ns=str(time.monotonic_ns()),
                    wait_status=status,
                    exit_code=os.waitstatus_to_exitcode(status),
                    normal_eof=True,
                    actual_waitpid=True,
                )
                require(
                    waited == pid and proof["exit_code"] == 0,
                    "Resource tracker exited unsuccessfully",
                )
                require(
                    int(proof["waited_monotonic_ns"]) <= deadline,
                    "Resource tracker wait exceeded ownership deadline",
                )
                break
            time.sleep(min(0.005, max(0, deadline - time.monotonic_ns()) / 1_000_000_000))
        require(
            not live_children()
            and not multiprocessing.active_children()
            and tracker._pid is None
            and tracker._fd is None,
            "Child or tracker ownership remained after actual EOF wait",
        )
        return proof
    finally:
        lock.release()


def command(path: Path) -> list[str]:
    return [
        sys.executable,
        "-m",
        "tests.support.ligand_property_performance_qualification",
        "worker",
        "--trace",
        str(path),
    ]


def environment(settings: Any) -> Json:
    window = selector()
    if window is None:
        raise WindowRefusal("Explicit ordinary selector required")
    require(
        os.environ.get("NEISTRA_ENTRY_FILTER_WORKER_STAGING") is None,
        "Ordinary window cannot use controlled staging",
    )
    candidate = os.environ.get(CANDIDATE_VARIABLE, "")
    nonce = os.environ.get(NONCE_VARIABLE, "")
    require(re.fullmatch(r"[0-9a-f]{40}", candidate), "Exact candidate required")
    require(re.fullmatch(r"[0-9a-f]{64}", nonce), "Fresh campaign nonce required")
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT).decode().strip()
    require(head == candidate, "Candidate HEAD differs")
    data = canonical(settings.data_dir)
    require(settings.database_url.startswith("sqlite:///"), "SQLite store required")
    database = canonical(Path(settings.database_url.removeprefix("sqlite:///")))
    require(database == data / "neistra.db", "Ordinary database must share canonical store")
    require(
        os.environ.get("NEISTRA_E2E_DATA_DIR") == str(data)
        and os.environ.get("NEISTRA_DATA_DIR") == str(data),
        "E2E/settings store differs",
    )
    require(
        not any(
            key in os.environ
            for key in (
                "NEISTRA_DATABASE_URL",
                "MOLWEAVE_DATABASE_URL",
                "DATABASE_URL",
                "MOLWEAVE_DATA_DIR",
            )
        ),
        "Ordinary window cannot inherit store overrides",
    )
    path = trace_path(data, window)
    require(
        os.environ.get("NEISTRA_PROPERTY_WORKER_TRACE") == str(path),
        "Ordinary trace environment differs",
    )
    return {
        "window": window,
        "candidate": candidate,
        "campaign_nonce": nonce,
        "data_dir": str(data),
        "database": str(database),
        "trace": str(path),
    }


def validate_owner(owner: Json, expected: Json, inventory: dict[str, str]) -> Json:
    from tests.support.ligand_property_performance_qualification import sha_json

    keys(owner, {"schema", "binding", "command"})
    require(owner["schema"] == "ordinary-worker-owner-v1", "Wrong owner schema")
    binding = owner["binding"]
    require(isinstance(binding, dict), "Missing owner binding")
    keys(binding, set(expected) | {"source_digest", "source_count", "worker", "supervisor"})
    require(
        all(binding[key] == value for key, value in expected.items()), "Owner store/window differs"
    )
    require(
        binding["source_digest"] == sha_json(inventory)
        and type(binding["source_count"]) is int
        and binding["source_count"] == len(inventory),
        "Owner sources differ",
    )
    for role in ("worker", "supervisor"):
        item = binding[role]
        require(isinstance(item, dict), "Missing process birth")
        keys(item, {"pid", "start_ticks", "boot_id"})
        require(type(item["pid"]) is int and item["pid"] > 1, "Invalid process PID")
        require(
            isinstance(item["start_ticks"], str)
            and re.fullmatch(r"[1-9][0-9]*", item["start_ticks"]),
            "Invalid process birth",
        )
        require(item == birth(item["pid"]), "Process birth differs")
    require(owner["command"] == command(Path(expected["trace"])), "Worker command differs")
    return cast(Json, binding)


def validate_request(request: Json, binding: Json, owner_sha: str) -> None:
    keys(
        request,
        {
            "schema",
            "binding",
            "owner_sha256",
            "request_nonce",
            "requested_monotonic_ns",
            "deadline_monotonic_ns",
        },
    )
    require(request["schema"] == "ordinary-worker-stop-request-v1", "Wrong stop schema")
    require(
        exact(request["binding"], binding) and request["owner_sha256"] == owner_sha,
        "Stop request ownership differs",
    )
    require(
        isinstance(request["request_nonce"], str)
        and re.fullmatch(r"[0-9a-f]{64}", request["request_nonce"]),
        "Invalid request nonce",
    )
    for field in ("requested_monotonic_ns", "deadline_monotonic_ns"):
        require(
            isinstance(request[field], str) and re.fullmatch(r"[1-9][0-9]*", request[field]),
            "Invalid stop clock",
        )
    start, deadline = int(request["requested_monotonic_ns"]), int(request["deadline_monotonic_ns"])
    require(deadline - start == GRACE_NS, "Stop deadline must preserve ownership grace")
    require(start <= time.monotonic_ns() <= deadline, "Stop request stale or from future")


class WorkerWindow:
    def __init__(self, recorder: Any, settings: Any, inventory: dict[str, str]) -> None:
        expected = environment(settings)
        require(recorder.path == Path(expected["trace"]), "Wrong ordinary recorder path")
        self.recorder = recorder
        self.directory = recorder.path.parent
        self.owner = load(self.directory / OWNER)
        self.binding = validate_owner(self.owner, expected, inventory)
        require(self.binding["worker"] == birth(os.getpid()), "Owner is not this worker")
        require(self.binding["supervisor"] == birth(os.getppid()), "Owner is not worker parent")
        self.owner_sha = digest(self.directory / OWNER)
        self.request: Json | None = None
        self.request_sha: str | None = None
        self.boundary_turn: int | None = None
        self.completed: Json | None = None
        self.started_ns = time.monotonic_ns()
        self.resource_tracker_cleanup: Json | None = None

    def install(self) -> None:
        from neistra_api.job_worker import JobWorker

        original: Any = JobWorker.run_once
        window = self

        def boundary(worker: Any) -> Any:
            require(window.request is None, "No turn may follow accepted stop")
            prospective = window.before_turn()
            result = original(worker)
            window.after_turn(result, prospective)
            return result

        name = "run_once"
        setattr(JobWorker, name, boundary)

    def before_turn(self) -> ProspectiveStop | None:
        """Only an already published request can authorize the upcoming turn."""
        path = self.directory / REQUEST
        if not path.exists() and not path.is_symlink():
            return None
        with stable_file(path, 256 * 1024) as handle:
            body = handle.read()
            identity = os.fstat(handle.fileno())
        request = parse_control(body)
        validate_request(request, self.binding, self.owner_sha)
        require(
            int(request["requested_monotonic_ns"]) >= self.started_ns,
            "Stop request predates worker startup",
        )
        return ProspectiveStop(
            request, hashlib.sha256(body).hexdigest(), identity.st_dev, identity.st_ino
        )

    def after_turn(self, result: Any, prospective: ProspectiveStop | None = None) -> None:
        recorder = self.recorder
        require(not recorder.failed, "Ordinary trace failed")
        require(
            recorder.context is None and not recorder.materializing,
            "Tracer cleanup did not complete",
        )
        if prospective is None:
            return
        current = self.before_turn()
        require(current == prospective, "Prospective stop request disappeared or changed")
        request = prospective.request
        require(not recorder.failed and not recorder.incomplete_path.exists(), "Incomplete window")
        if result is not False:
            return
        turn = self.completed
        if turn is None or turn["turn"] != recorder.turn:
            raise WindowRefusal("Missing completed original turn")
        safe = (
            not turn["ordinary_claims"]
            and not turn["active_owners"]
            and turn["ordinary_checks"] >= 1
            and turn.get("owners_observed") is True
            and turn.get("materialize", {}).get("kind") in {"None", "False"}
            and not turn.get("materialize", {}).get("admitted")
        )
        if not safe:
            return
        if live_children():
            self.resource_tracker_cleanup = cleanup_resource_tracker(self.binding, request)
        require(
            not live_children() and recorder.context is None and not recorder.materializing,
            "Completed stopping boundary still owns work or children",
        )
        require(
            self.before_turn() == prospective, "Prospective stop changed during tracker cleanup"
        )
        self.request, self.request_sha = request, prospective.sha256
        self.boundary_turn = recorder.turn
        raise WindowStopped()

    def seal(self) -> None:
        recorder = self.recorder
        if self.request is None or self.request_sha is None:
            raise WindowRefusal("Missing accepted request")
        validate_request(self.request, self.binding, self.owner_sha)
        require(digest(self.directory / REQUEST) == self.request_sha, "Stop request changed")
        require(
            recorder.context is None and not recorder.materializing and not live_children(),
            "Window cleanup incomplete",
        )
        recorder.emit(
            "worker_stopped",
            boundary_turn=self.boundary_turn,
            request_nonce=self.request["request_nonce"],
            request_sha256=self.request_sha,
            **(
                {"resource_tracker_cleanup": self.resource_tracker_cleanup}
                if self.resource_tracker_cleanup is not None
                else {}
            ),
        )
        recorder.handle.flush()
        os.fsync(recorder.handle.fileno())
        recorder.handle.close()
        publish(
            self.directory / ACK,
            {
                "schema": "ordinary-worker-stop-ack-v1",
                "binding": self.binding,
                "owner_sha256": self.owner_sha,
                "request_sha256": self.request_sha,
                "request_nonce": self.request["request_nonce"],
                "boundary_turn": self.boundary_turn,
                "trace_records": recorder.records,
                "trace_bytes": recorder.bytes,
                "trace_sha256": digest(recorder.path),
            },
        )


def await_owner() -> None:
    """A private inherited startup pipe removes the Popen/owner-file race."""
    raw = os.environ.pop(OWNER_FD_VARIABLE, "")
    require(re.fullmatch(r"[0-9]+", raw), "Window worker must be launched by owning supervisor")
    fd = int(raw)
    try:
        require(os.read(fd, 2) == b"1", "Supervisor did not publish owner")
    finally:
        os.close(fd)


def validate_seal(directory: Path, binding: Json, owner_sha: str) -> str:
    from tests.support.ligand_property_performance_qualification import (
        QualificationWorkerTrace,
        sha_json,
    )

    require(digest(directory / OWNER) == owner_sha, "Owner changed")
    request = load(directory / REQUEST)
    validate_request(request, binding, owner_sha)
    ack = load(directory / ACK)
    keys(
        ack,
        {
            "schema",
            "binding",
            "owner_sha256",
            "request_sha256",
            "request_nonce",
            "boundary_turn",
            "trace_records",
            "trace_bytes",
            "trace_sha256",
        },
    )
    require(
        ack["schema"] == "ordinary-worker-stop-ack-v1"
        and exact(ack["binding"], binding)
        and ack["owner_sha256"] == owner_sha
        and ack["request_sha256"] == digest(directory / REQUEST)
        and ack["request_nonce"] == request["request_nonce"],
        "Stop acknowledgement differs",
    )
    path = Path(binding["trace"])
    canonical(path)
    incomplete = canonical(path.with_suffix(".jsonl.incomplete.json"))
    require(not incomplete.exists(), "Incomplete terminal trace")
    sources = load(path.with_suffix(".sources.json"))
    require(
        len(sources) == binding["source_count"] and sha_json(sources) == binding["source_digest"],
        "Terminal source sidecar differs",
    )
    require(
        type(ack["trace_bytes"]) is int and type(ack["trace_records"]) is int,
        "Invalid trace counters",
    )
    require(
        path.stat().st_size == ack["trace_bytes"] <= QualificationWorkerTrace.MAX_BYTES,
        "Trace bytes differ or exceed cap",
    )
    require(digest(path) == ack["trace_sha256"], "Sealed trace changed")
    previous: Json = {}
    count = 0
    turns = 0
    active_turn: int | None = None
    with stable_file(path, QualificationWorkerTrace.MAX_BYTES) as source:
        while line := source.readline(QualificationWorkerTrace.MAX_RECORD_BYTES + 1):
            require(
                line.endswith(b"\n") and len(line) <= QualificationWorkerTrace.MAX_RECORD_BYTES,
                "Incomplete or oversize terminal record",
            )
            row = json.loads(line)
            count += 1
            require(
                type(row["record"]) is int
                and row["record"] == count <= QualificationWorkerTrace.MAX_RECORDS,
                "Noncontiguous or over-cap terminal trace",
            )
            if count == 1:
                require(
                    row["event"] == "header"
                    and type(row["format_version"]) is int
                    and row["format_version"] == 1
                    and row["turn"] is None
                    and row["ordinary_window"] == binding
                    and row["owner_sha256"] == owner_sha
                    and row["database"] == binding["database"]
                    and row["data_dir"] == binding["data_dir"]
                    and row["worker_pid"] == binding["worker"]["pid"]
                    and type(row["worker_pid"]) is int
                    and row["source_digest"] == binding["source_digest"]
                    and row["source_count"] == binding["source_count"]
                    and type(row["source_count"]) is int
                    and row["sources"] == path.with_suffix(".sources.json").name
                    and row["caps"]
                    == {
                        "bytes": QualificationWorkerTrace.MAX_BYTES,
                        "records": QualificationWorkerTrace.MAX_RECORDS,
                        "turns": QualificationWorkerTrace.MAX_TURNS,
                        "record_bytes": QualificationWorkerTrace.MAX_RECORD_BYTES,
                    },
                    "Wrong terminal header",
                )
                require(
                    int(row["monotonic_ns"]) <= int(request["requested_monotonic_ns"]),
                    "Stop request predates trace startup",
                )
            elif row["event"] == "turn_begin":
                require(
                    active_turn is None
                    and type(row["turn"]) is int
                    and row["turn"] == turns + 1 <= QualificationWorkerTrace.MAX_TURNS,
                    "Noncontiguous worker turns",
                )
                turns += 1
                active_turn = turns
            elif row["event"] == "turn_end":
                require(
                    active_turn is not None
                    and type(row["turn"]) is int
                    and row["turn"] == active_turn,
                    "Turn end lacks matching begin",
                )
                active_turn = None
            elif row["event"] != "worker_stopped":
                require(
                    row["event"] != "turn_error"
                    and active_turn is not None
                    and type(row["turn"]) is int
                    and row["turn"] == active_turn,
                    "Record outside completed original turn",
                )
            if row["event"] == "worker_stopped":
                require(
                    row["request_sha256"] == ack["request_sha256"]
                    and row["request_nonce"] == ack["request_nonce"]
                    and row["boundary_turn"] == ack["boundary_turn"]
                    and previous.get("event") == "turn_end"
                    and previous.get("worked") is False
                    and previous.get("turn") == ack["boundary_turn"] == turns
                    and previous.get("ordinary_claims") == []
                    and previous.get("active_owners") == []
                    and previous.get("ordinary_checks", 0) >= 1
                    and previous.get("owners_observed") is True
                    and previous.get("materialize", {}).get("kind") in {"None", "False"}
                    and previous.get("materialize", {}).get("admitted") == []
                    and active_turn is None
                    and row["turn"] is None
                    and int(request["requested_monotonic_ns"])
                    <= int(previous["monotonic_ns"])
                    <= int(row["monotonic_ns"])
                    <= int(request["deadline_monotonic_ns"]),
                    "Invalid stopping boundary",
                )
                require(source.read(1) == b"", "Trace continues after stop")
                if "resource_tracker_cleanup" in row:
                    validate_resource_tracker_cleanup(
                        row["resource_tracker_cleanup"],
                        binding,
                        load(directory / OWNER)["command"][0],
                        requested_ns=int(request["requested_monotonic_ns"]),
                        idle_end_ns=int(previous["monotonic_ns"]),
                        terminal_ns=int(row["monotonic_ns"]),
                        deadline_ns=int(request["deadline_monotonic_ns"]),
                    )
            previous = row
    require(
        previous.get("event") == "worker_stopped" and count == ack["trace_records"],
        "Terminal trace not sealed",
    )
    require(
        type(ack["boundary_turn"]) is int
        and 1 <= ack["boundary_turn"] <= QualificationWorkerTrace.MAX_TURNS,
        "Invalid terminal turn",
    )
    return digest(directory / ACK)


def supervise() -> int:
    from neistra_api.settings import Settings

    from tests.support.ligand_property_performance_qualification import sha_json, source_inventory

    require(
        OWNER_FD_VARIABLE not in os.environ, "Supervisor cannot inherit worker startup authority"
    )
    expected = environment(Settings.from_env())
    path = Path(expected["trace"])
    canonical(path)
    path.parent.parent.mkdir(parents=True, exist_ok=True)
    path.parent.mkdir()  # Never reuse even an empty failed namespace.
    inventory = source_inventory()
    argv = command(path)
    process: subprocess.Popen[bytes] | None = None
    binding: Json | None = None
    owner_sha: str | None = None
    ack_sha: str | None = None
    code: int | None = None
    waited_ns: str | None = None
    error: str | None = None
    read_fd, write_fd = os.pipe()
    try:
        process = subprocess.Popen(
            argv, cwd=ROOT, env={**os.environ, OWNER_FD_VARIABLE: str(read_fd)}, pass_fds=(read_fd,)
        )
        os.close(read_fd)
        read_fd = -1
        binding = {
            **expected,
            "source_digest": sha_json(inventory),
            "source_count": len(inventory),
            "supervisor": birth(os.getpid()),
            "worker": birth(process.pid),
        }
        owner = {"schema": "ordinary-worker-owner-v1", "binding": binding, "command": argv}
        # Establish the exact identity before publication makes it externally visible.
        owner_sha = hashlib.sha256(encode_control(owner)).hexdigest()
        publish(path.parent / OWNER, owner)
        os.write(write_fd, b"1")
        os.close(write_fd)
        write_fd = -1
        code = process.wait()
        waited_ns = str(time.monotonic_ns())
        require(code == 0, "Worker exited unsuccessfully")
        ack_sha = validate_seal(path.parent, binding, owner_sha)
        require(source_inventory() == inventory, "Worker sources changed")
        validate_request(load(path.parent / REQUEST), binding, owner_sha)
    except BaseException as exception:
        error = f"{type(exception).__name__}: {exception}"
        if process is not None and code is None:
            if process.poll() is None:
                process.terminate()
            try:
                code = process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                process.kill()
                code = process.wait(timeout=3)
            waited_ns = str(time.monotonic_ns())
    finally:
        for fd in (read_fd, write_fd):
            if fd >= 0:
                os.close(fd)
        # A receipt can describe failure, but can never promote it to success.
        if binding is not None and owner_sha is not None:
            try:
                require(digest(path.parent / OWNER) == owner_sha, "Published owner differs")
            except (OSError, WindowRefusal) as receipt_error:
                # A precomputed hash alone cannot stand in for actual publication.
                error = (
                    f"{error or 'Owner publication incomplete'}; "
                    f"exit receipt refused: {receipt_error}"
                )
            else:
                publish(
                    path.parent / EXIT,
                    {
                        "schema": "ordinary-worker-exit-v1",
                        "binding": binding,
                        "owner_sha256": owner_sha,
                        "exit_code": code,
                        "wait_observed": code is not None,
                        "ack_sha256": ack_sha,
                        "error": error,
                        "waited_monotonic_ns": waited_ns,
                    },
                )
    if error is not None:
        print(f"Ordinary window failed: {error}", file=sys.stderr)
    return 0 if code == 0 and error is None and ack_sha is not None else 2


def main() -> None:
    require(len(sys.argv) == 1, "Ordinary supervisor accepts no alternate command or trace")

    def interrupted(_signal: int, _frame: object) -> None:
        raise KeyboardInterrupt("Ordinary supervisor interrupted")

    signal.signal(signal.SIGTERM, interrupted)
    raise SystemExit(supervise())


if __name__ == "__main__":
    main()
