"""Disposable ownership/trace controls; no historical stores or scientific replay."""

from __future__ import annotations

import copy
import json
import os
import secrets
import signal
import sqlite3
import subprocess
import sys
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from neistra_core.jobs import InputArtifact, JobContext, JobDefinition, JobResult
from pydantic import BaseModel

from tests.support import ligand_property_performance_qualification as trace_module
from tests.support import qualification_worker_window as window

Json = dict[str, Any]
INVENTORY = {"disposable-fixture": "a" * 64}


class WindowJobParameters(BaseModel):
    marker: str


class WindowJobPlugin:
    """No-chemistry fixture exercising the unchanged production spawned job path."""

    name = "test.ordinary_window"

    def definitions(self) -> tuple[JobDefinition, ...]:
        return (
            JobDefinition(
                job_type=self.name,
                implementation_version="1",
                label="Ordinary lifecycle fixture",
                description="Disposable spawned lifecycle control",
                parameter_model=WindowJobParameters,
                input_roles=(),
                result_roles=(),
            ),
        )

    def execute(
        self,
        job_type: str,
        parameters: BaseModel,
        inputs: tuple[InputArtifact, ...],
        context: JobContext,
    ) -> JobResult:
        assert job_type == self.name and not inputs
        context.checkpoint()
        Path(WindowJobParameters.model_validate(parameters.model_dump()).marker).write_text(
            str(os.getpid())
        )
        return JobResult(artifacts=())


window_test_plugin = WindowJobPlugin()


@pytest.fixture
def clean_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in tuple(os.environ):
        if name.startswith(("NEISTRA_", "MOLWEAVE_")) or name == "DATABASE_URL":
            monkeypatch.delenv(name)


@pytest.fixture
def candidate() -> str:
    return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=window.ROOT).decode().strip()


def configure(monkeypatch: pytest.MonkeyPatch, data: Path, runner: str, candidate: str) -> Path:
    path = window.trace_path(data, runner)
    for key, value in {
        window.WINDOW_VARIABLE: runner,
        window.CANDIDATE_VARIABLE: candidate,
        window.NONCE_VARIABLE: "a" * 64,
        "NEISTRA_E2E_DATA_DIR": str(data),
        "NEISTRA_DATA_DIR": str(data),
        "NEISTRA_PROPERTY_WORKER_TRACE": str(path),
    }.items():
        monkeypatch.setenv(key, value)
    return path


def settings(data: Path) -> Any:
    return SimpleNamespace(data_dir=data, database_url=f"sqlite:///{data}/neistra.db")


def owner_for(data: Path, runner: str, candidate: str) -> Json:
    path = window.trace_path(data, runner)
    binding = {
        "window": runner,
        "candidate": candidate,
        "campaign_nonce": "a" * 64,
        "data_dir": str(data),
        "database": str(data / "neistra.db"),
        "trace": str(path),
        "source_digest": trace_module.sha_json(INVENTORY),
        "source_count": len(INVENTORY),
        "worker": window.birth(os.getpid()),
        "supervisor": window.birth(os.getppid()),
    }
    return {
        "schema": "ordinary-worker-owner-v1",
        "binding": binding,
        "command": window.command(path),
    }


@pytest.fixture
def recorder_factory(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    clean_environment: None,
    candidate: str,
) -> Iterator[Callable[..., trace_module.QualificationWorkerTrace]]:
    recorders: list[trace_module.QualificationWorkerTrace] = []

    def create(
        runner: str | None = "chromium", *, prepare: Callable[[Path, Json], None] | None = None
    ) -> trace_module.QualificationWorkerTrace:
        data = tmp_path / f"store-{len(recorders)}"
        data.mkdir()
        with sqlite3.connect(data / "neistra.db") as database:
            database.execute("PRAGMA user_version=0")
        if runner is None:
            monkeypatch.delenv(window.WINDOW_VARIABLE, raising=False)
            path = data / "qualification/worker-turns.jsonl"
        else:
            path = configure(monkeypatch, data, runner, candidate)
            path.parent.mkdir(parents=True)
            owner = owner_for(data, runner, candidate)
            if prepare is not None:
                prepare(path, owner)
            window.publish(path.parent / window.OWNER, owner)
        monkeypatch.setattr(trace_module, "source_inventory", lambda: dict(INVENTORY))
        result = trace_module.QualificationWorkerTrace(path, settings(data))
        recorders.append(result)
        return result

    yield create
    for recorder in recorders:
        recorder.handle.close()


def request_for(recorder: Any) -> Json:
    started = time.monotonic_ns()
    return {
        "schema": "ordinary-worker-stop-request-v1",
        "binding": recorder.window.binding,
        "owner_sha256": recorder.window.owner_sha,
        "request_nonce": secrets.token_hex(32),
        "requested_monotonic_ns": str(started),
        "deadline_monotonic_ns": str(started + window.GRACE_NS),
    }


def completed(recorder: Any, **changes: Any) -> None:
    recorder.turn += 1
    recorder.context = {
        "turn": recorder.turn,
        "ordinary_checks": 1,
        "ordinary_claims": [],
        "active_owners": [],
        "owners_observed": True,
        "materialize": {"kind": "None", "admitted": []},
    }
    recorder.context.update(changes)
    recorder.emit("turn_begin", streak=0, active_streak=0)
    recorder.emit(
        "turn_end", worked=False, **{k: v for k, v in recorder.context.items() if k != "turn"}
    )
    recorder.window.completed = dict(recorder.context)
    recorder.context = None


@pytest.mark.parametrize("runner", [None, *window.WINDOWS])
def test_default_and_both_finite_namespaces(
    recorder_factory: Callable[..., Any],
    runner: str | None,
) -> None:
    recorder = recorder_factory(runner)
    header = json.loads(recorder.path.read_bytes())
    assert header["event"] == "header" and header["record"] == 1
    assert header["caps"] == {
        "bytes": 128 * 1024**2,
        "records": 200_000,
        "turns": 100_000,
        "record_bytes": 256 * 1024,
    }
    if runner is None:
        assert recorder.path.name == "worker-turns.jsonl"
        assert recorder.path.parent.name == "qualification"
        assert "ordinary_window" not in header and "owner_sha256" not in header
    else:
        assert recorder.path.parent.name == f"ordinary-{runner}"
        assert header["ordinary_window"] == recorder.window.binding
        assert header["owner_sha256"] == window.digest(recorder.path.parent / window.OWNER)


@pytest.mark.parametrize("runner", window.WINDOWS)
@pytest.mark.parametrize(
    "artifact", ["trace", "source", "incomplete", window.REQUEST, window.ACK, window.EXIT]
)
@pytest.mark.parametrize("symlink", [False, True])
def test_old_or_symlink_artifacts_refuse_before_trace_creation(
    recorder_factory: Callable[..., Any],
    tmp_path: Path,
    runner: str,
    artifact: str,
    symlink: bool,
) -> None:
    def stale(path: Path, owner: Json) -> None:
        target = {
            "trace": path,
            "source": path.with_suffix(".sources.json"),
            "incomplete": path.with_suffix(".jsonl.incomplete.json"),
        }.get(artifact, path.parent / artifact)
        if symlink:
            original = tmp_path / "owned-original"
            original.write_text("old")
            target.symlink_to(original)
        else:
            target.write_text("old")

    with pytest.raises((AssertionError, window.WindowRefusal)):
        recorder_factory(runner, prepare=stale)


@pytest.mark.parametrize(
    "field",
    [
        "window",
        "candidate",
        "campaign_nonce",
        "data_dir",
        "database",
        "trace",
        "source_digest",
        "source_count",
        "worker",
        "supervisor",
        "command",
    ],
)
def test_wrong_owner_binding_is_refused(
    recorder_factory: Callable[..., Any],
    field: str,
) -> None:
    def alter(path: Path, owner: Json) -> None:
        if field == "command":
            owner["command"] = ["false"]
        elif field in {"worker", "supervisor"}:
            owner["binding"][field]["start_ticks"] = "1"
        elif field == "source_count":
            owner["binding"][field] += 1
        else:
            owner["binding"][field] = "wrong"

    with pytest.raises(window.WindowRefusal):
        recorder_factory(prepare=alter)


@pytest.mark.parametrize("raw", ["", "mobile", "../chromium", "chromium/mobile-chromium"])
def test_selector_is_closed(monkeypatch: pytest.MonkeyPatch, raw: str) -> None:
    monkeypatch.setenv(window.WINDOW_VARIABLE, raw)
    with pytest.raises(window.WindowRefusal):
        window.selector()


@pytest.mark.parametrize(
    "field", ["candidate", "nonce", "trace", "e2e", "data", "database", "staging", "override"]
)
def test_environment_refuses_mixed_authority(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    clean_environment: None,
    candidate: str,
    field: str,
) -> None:
    configure(monkeypatch, tmp_path, "chromium", candidate)
    keys = {
        "candidate": window.CANDIDATE_VARIABLE,
        "nonce": window.NONCE_VARIABLE,
        "trace": "NEISTRA_PROPERTY_WORKER_TRACE",
        "e2e": "NEISTRA_E2E_DATA_DIR",
        "data": "NEISTRA_DATA_DIR",
        "staging": "NEISTRA_ENTRY_FILTER_WORKER_STAGING",
        "override": "NEISTRA_DATABASE_URL",
    }
    supplied = settings(tmp_path)
    if field == "database":
        supplied.database_url = f"sqlite:///{tmp_path}/other.db"
    else:
        monkeypatch.setenv(keys[field], "b" * 40 if field == "candidate" else "wrong")
    with pytest.raises(window.WindowRefusal):
        window.environment(supplied)


@pytest.mark.parametrize("runner", [None, *window.WINDOWS])
@pytest.mark.parametrize("cap", ["records", "bytes", "record_bytes"])
def test_exact_cap_edges_fail_without_partial_record(
    recorder_factory: Callable[..., Any],
    runner: str | None,
    cap: str,
) -> None:
    recorder = recorder_factory(runner)
    recorder.emit("probe")
    before = recorder.path.read_bytes()
    # Clock fields have stable digit widths; calculate the exact next record size.
    if cap == "records":
        recorder.MAX_RECORDS = recorder.records + 1
        recorder.emit("probe")
    else:
        recorder.handle.flush()
        record = {
            "record": recorder.records + 1,
            "event": "probe",
            "turn": None,
            "epoch_us": time.time_ns() // 1000,
            "monotonic_ns": str(time.monotonic_ns()),
        }
        size = len((json.dumps(record, sort_keys=True, separators=(",", ":")) + "\n").encode())
        if cap == "bytes":
            recorder.MAX_BYTES = recorder.bytes + size
        else:
            recorder.MAX_RECORD_BYTES = size
        recorder.emit("probe")
    permitted = recorder.path.read_bytes()
    assert permitted.startswith(before) and len(permitted) > len(before)
    with pytest.raises(RuntimeError, match="cap"):
        recorder.emit("probe", oversized="x" * 100 if cap == "record_bytes" else "")
    assert recorder.path.read_bytes() == permitted
    assert json.loads(recorder.incomplete_path.read_bytes())["complete"] is False


@pytest.mark.parametrize("runner", window.WINDOWS)
def test_idle_snapshot_does_not_stop_without_fresh_request(
    recorder_factory: Callable[..., Any],
    runner: str,
) -> None:
    recorder = recorder_factory(runner)
    completed(recorder)
    recorder.window.after_turn(False)
    assert not (recorder.path.parent / window.ACK).exists()
    assert recorder.window.request is None


@pytest.mark.parametrize(
    "reason",
    ["claims", "active", "admitted", "unobserved", "child", "worked", "materialize", "missing"],
)
def test_unsafe_or_racy_completed_boundary_cannot_authorize_stop(
    recorder_factory: Callable[..., Any],
    monkeypatch: pytest.MonkeyPatch,
    reason: str,
) -> None:
    recorder = recorder_factory()
    changes: Json = {}
    if reason == "claims":
        changes["ordinary_claims"] = [{"id": "job"}]
    if reason == "active":
        changes["active_owners"] = [{"id": "owner"}]
    if reason == "admitted":
        changes["materialize"] = {"kind": "None", "admitted": ["target"]}
    if reason == "unobserved":
        changes["owners_observed"] = False
    if reason == "materialize":
        changes["materialize"] = {"kind": "True", "admitted": []}
    window.publish(recorder.path.parent / window.REQUEST, request_for(recorder))
    prospective = recorder.window.before_turn()
    completed(recorder, **changes)
    if reason == "child":
        monkeypatch.setattr(window, "live_children", lambda: [12345])
    if reason == "missing":
        recorder.turn += 1  # A previous idle row is not the current completed turn.
        with pytest.raises(window.WindowRefusal, match="completed original"):
            recorder.window.after_turn(False, prospective)
    elif reason == "child":
        with pytest.raises(window.WindowRefusal):
            recorder.window.after_turn(False, prospective)
    else:
        recorder.window.after_turn(True if reason == "worked" else False, prospective)
    assert recorder.window.request is None
    assert not (recorder.path.parent / window.ACK).exists()


@pytest.mark.parametrize(
    "reason",
    [
        "nonce",
        "birth",
        "source",
        "store",
        "window",
        "owner",
        "stale",
        "future",
        "grace",
        "extra",
        "incomplete",
    ],
)
def test_stop_request_refuses_mismatch_or_incomplete(
    recorder_factory: Callable[..., Any],
    reason: str,
) -> None:
    recorder = recorder_factory()
    completed(recorder)
    request = copy.deepcopy(request_for(recorder))
    if reason == "nonce":
        request["request_nonce"] = "old"
    elif reason == "birth":
        request["binding"]["worker"]["start_ticks"] = "1"
    elif reason == "source":
        request["binding"]["source_digest"] = "b" * 64
    elif reason == "store":
        request["binding"]["data_dir"] += "-other"
    elif reason == "window":
        request["binding"]["window"] = "mobile-chromium"
    elif reason == "owner":
        request["owner_sha256"] = "b" * 64
    elif reason == "stale":
        request["requested_monotonic_ns"] = str(time.monotonic_ns() - 2 * window.GRACE_NS)
        request["deadline_monotonic_ns"] = str(time.monotonic_ns() - window.GRACE_NS)
    elif reason == "future":
        request["requested_monotonic_ns"] = str(time.monotonic_ns() + window.GRACE_NS)
        request["deadline_monotonic_ns"] = str(
            int(request["requested_monotonic_ns"]) + window.GRACE_NS
        )
    elif reason == "grace":
        request["deadline_monotonic_ns"] += "0"
    elif reason == "extra":
        request["extra"] = True
    elif reason == "incomplete":
        recorder.incomplete_path.write_text("{}")
    window.publish(recorder.path.parent / window.REQUEST, request)
    with pytest.raises(window.WindowRefusal):
        prospective = recorder.window.before_turn()
        recorder.window.after_turn(False, prospective)
    assert recorder.window.request is None


@pytest.mark.parametrize("runner", window.WINDOWS)
def test_accepted_idle_boundary_seals_after_cleanup_and_forbids_next_turn(
    recorder_factory: Callable[..., Any],
    monkeypatch: pytest.MonkeyPatch,
    runner: str,
) -> None:
    from neistra_api.job_worker import JobWorker

    recorder = recorder_factory(runner)
    request = request_for(recorder)
    window.publish(recorder.path.parent / window.REQUEST, request)
    prospective = recorder.window.before_turn()
    completed(recorder)
    with pytest.raises(window.WindowStopped):
        recorder.window.after_turn(False, prospective)
    assert not (recorder.path.parent / window.ACK).exists()
    recorder.window.seal()
    assert recorder.handle.closed
    ack = window.load(recorder.path.parent / window.ACK)
    assert window.validate_seal(
        recorder.path.parent, recorder.window.binding, recorder.window.owner_sha
    ) == window.digest(recorder.path.parent / window.ACK)
    assert ack["trace_records"] == 4 and ack["boundary_turn"] == 1
    assert ack["trace_bytes"] == recorder.path.stat().st_size
    assert ack["request_nonce"] == request["request_nonce"]
    calls = []
    monkeypatch.setattr(JobWorker, "run_once", lambda worker: calls.append(worker))
    recorder.window.install()
    with pytest.raises(window.WindowRefusal, match="No turn"):
        JobWorker.run_once(SimpleNamespace())  # type: ignore[arg-type]
    assert calls == []


def preserve_methods(monkeypatch: pytest.MonkeyPatch) -> None:
    from neistra_api.job_service import JobService
    from neistra_api.job_worker import JobWorker
    from neistra_api.ligand_property_service import LigandPropertyService

    for owner, names in (
        (JobWorker, ("run_once",)),
        (JobService, ("claim_next",)),
        (LigandPropertyService, ("materialize", "_live_consumers", "_target_live", "_bind")),
    ):
        for name in names:
            monkeypatch.setattr(owner, name, getattr(owner, name))


@pytest.mark.parametrize("runner", window.WINDOWS)
@pytest.mark.parametrize("arrival", ["before", "during", "after_end"])
def test_prospective_wrapper_requires_request_before_original_turn(
    recorder_factory: Callable[..., Any],
    monkeypatch: pytest.MonkeyPatch,
    runner: str,
    arrival: str,
) -> None:
    from neistra_api.job_worker import JobWorker

    recorder = recorder_factory(runner)
    preserve_methods(monkeypatch)
    phases = []
    path = recorder.path.parent / window.REQUEST

    def publish_request() -> None:
        if not path.exists():
            window.publish(path, request_for(recorder))

    def original(worker: Any) -> bool:
        phases.append("original")
        assert recorder.context is not None
        recorder.context.update(
            ordinary_checks=1, owners_observed=True, materialize={"kind": "None", "admitted": []}
        )
        if arrival == "during":
            publish_request()
        phases.append("cleanup")
        return False

    original_emit = recorder.emit

    def emit(event: str, **fields: Any) -> None:
        original_emit(event, **fields)
        if event == "turn_end" and arrival == "after_end":
            publish_request()  # Precisely between recorded idle end and outer boundary.

    monkeypatch.setattr(JobWorker, "run_once", original)
    monkeypatch.setattr(recorder, "emit", emit)
    recorder.install()
    recorder.window.install()
    worker = SimpleNamespace(_property_streak=0, _active_property_streak=0)
    if arrival == "before":
        publish_request()
    else:
        assert JobWorker.run_once(worker) is False  # type: ignore[arg-type]
        assert recorder.window.request is None
        assert phases == ["original", "cleanup"]
        assert recorder.context is None and not recorder.materializing
    with pytest.raises(window.WindowStopped):
        JobWorker.run_once(worker)  # type: ignore[arg-type]
    expected_turns = 1 if arrival == "before" else 2
    assert phases == ["original", "cleanup"] * expected_turns
    assert vars(worker) == {"_property_streak": 0, "_active_property_streak": 0}
    assert recorder.window.boundary_turn == expected_turns
    recorder.window.seal()
    assert window.validate_seal(
        recorder.path.parent, recorder.window.binding, recorder.window.owner_sha
    ) == window.digest(recorder.path.parent / window.ACK)
    rows = [json.loads(line) for line in recorder.path.read_bytes().splitlines()]
    requested = int(window.load(path)["requested_monotonic_ns"])
    assert requested <= int(rows[-2]["monotonic_ns"]) <= int(rows[-1]["monotonic_ns"])


@pytest.mark.parametrize("change", ["missing", "new_inode_same_bytes", "changed_bytes"])
def test_prospective_request_identity_cannot_be_replaced_during_original_turn(
    recorder_factory: Callable[..., Any],
    change: str,
) -> None:
    recorder = recorder_factory()
    path = recorder.path.parent / window.REQUEST
    request = request_for(recorder)
    window.publish(path, request)
    prospective = recorder.window.before_turn()
    if change in {"missing", "new_inode_same_bytes"}:
        path.rename(path.with_name("removed-request.json"))
        if change == "new_inode_same_bytes":
            window.publish(path, request)
    else:
        request["request_nonce"] = "b" * 64
        path.write_text(json.dumps(request) + "\n")
    completed(recorder)
    with pytest.raises(window.WindowRefusal, match="disappeared or changed"):
        recorder.window.after_turn(False, prospective)
    assert recorder.window.request is None
    assert not (recorder.path.parent / window.ACK).exists()


@pytest.mark.parametrize("runner", [None, *window.WINDOWS])
@pytest.mark.parametrize("raises", [False, True])
def test_wrapper_preserves_actual_original_return_exception_cleanup_and_counters(
    recorder_factory: Callable[..., Any],
    monkeypatch: pytest.MonkeyPatch,
    runner: str | None,
    raises: bool,
) -> None:
    from neistra_api.job_worker import JobWorker

    recorder = recorder_factory(runner)
    preserve_methods(monkeypatch)
    result = True
    error = ValueError("original exception identity")
    phases = []

    def original(worker: Any) -> Any:
        try:
            phases.append("original")
            worker._property_streak += 1
            if raises:
                raise error
            return result
        finally:
            phases.append("original-cleanup")

    monkeypatch.setattr(JobWorker, "run_once", original)
    recorder.install()
    if recorder.window is not None:
        recorder.window.install()
    worker = SimpleNamespace(_property_streak=2, _active_property_streak=3)
    if raises:
        with pytest.raises(ValueError) as caught:
            JobWorker.run_once(worker)  # type: ignore[arg-type]
        assert caught.value is error
    else:
        assert JobWorker.run_once(worker) is result  # type: ignore[arg-type]
    assert phases == ["original", "original-cleanup"]
    assert vars(worker) == {"_property_streak": 3, "_active_property_streak": 3}
    assert recorder.context is None and recorder.materializing is False


@pytest.mark.parametrize("runner", [None, *window.WINDOWS])
def test_turn_cap_refuses_before_original_call(
    recorder_factory: Callable[..., Any],
    monkeypatch: pytest.MonkeyPatch,
    runner: str | None,
) -> None:
    from neistra_api.job_worker import JobWorker

    recorder = recorder_factory(runner)
    preserve_methods(monkeypatch)
    calls = []

    def original(worker: Any) -> bool:
        calls.append(worker)
        return False

    monkeypatch.setattr(JobWorker, "run_once", original)
    recorder.install()
    recorder.turn = recorder.MAX_TURNS - 1
    JobWorker.run_once(SimpleNamespace())  # type: ignore[arg-type]
    assert len(calls) == 1
    with pytest.raises(RuntimeError, match="turn cap"):
        JobWorker.run_once(SimpleNamespace())  # type: ignore[arg-type]
    assert len(calls) == 1
    assert recorder.incomplete_path.exists()


def test_publish_never_replaces_prior_output_or_accepts_symlink(tmp_path: Path) -> None:
    path = tmp_path / "control.json"
    window.publish(path, {"complete": True})
    previous = path.read_bytes()
    with pytest.raises(FileExistsError):
        window.publish(path, {"complete": False})
    assert path.read_bytes() == previous
    alias = tmp_path / "alias.json"
    alias.symlink_to(path)
    with pytest.raises(window.WindowRefusal):
        window.load(alias)
    duplicate = tmp_path / "duplicate.json"
    duplicate.write_text('{"schema":"old","schema":"new"}')
    with pytest.raises(window.WindowRefusal, match="Duplicate"):
        window.load(duplicate)


def test_private_startup_pipe_is_consumed_closed_and_not_inherited(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    read_fd, write_fd = os.pipe()
    os.write(write_fd, b"1")
    os.close(write_fd)
    monkeypatch.setenv(window.OWNER_FD_VARIABLE, str(read_fd))
    window.await_owner()
    assert window.OWNER_FD_VARIABLE not in os.environ
    with pytest.raises(OSError):
        os.fstat(read_fd)
    with pytest.raises(window.WindowRefusal):
        window.await_owner()


@pytest.mark.parametrize("runner", window.WINDOWS)
@pytest.mark.parametrize(
    "field",
    [
        "ordinary_window",
        "owner_sha256",
        "database",
        "worker_pid",
        "source_digest",
        "sources",
        "caps",
        "record",
        "sidecar",
    ],
)
def test_mirrored_window_tail_rejects_mixed_header_and_sidecar(
    recorder_factory: Callable[..., Any],
    tmp_path: Path,
    runner: str,
    field: str,
) -> None:
    recorder = recorder_factory(runner)
    recorder.handle.close()
    header = json.loads(recorder.path.read_bytes())
    if field == "sidecar":
        recorder.path.with_suffix(".sources.json").write_text('{"wrong":"source"}')
    elif field == "ordinary_window":
        header[field]["window"] = "wrong"
    elif field == "caps":
        header[field]["records"] += 1
    elif field in {"worker_pid", "record"}:
        header[field] += 1
    else:
        header[field] = "wrong"
    recorder.path.write_text(json.dumps(header) + "\n")
    output = tmp_path / "observation" / "result.json"
    output.parent.mkdir()
    with pytest.raises((AssertionError, window.WindowRefusal)):
        trace_module.WorkOrderTail(
            recorder.path, output, Path(recorder.window.binding["database"]), INVENTORY
        )


@pytest.mark.parametrize("runner", [None, *window.WINDOWS])
def test_mirrored_default_and_window_tails_keep_contiguous_observation(
    recorder_factory: Callable[..., Any],
    tmp_path: Path,
    runner: str | None,
) -> None:
    recorder = recorder_factory(runner)
    output = tmp_path / "observation" / "result.json"
    output.parent.mkdir()
    tail = trace_module.WorkOrderTail(
        recorder.path, output, recorder.path.parents[2 if runner else 1] / "neistra.db", INVENTORY
    )
    recorder.emit("probe")
    state = tail.finish()
    assert state["complete"] is True and state["records"] == 1
    assert state["start_record"] == 1 and state["last_record"] == 2
    assert [json.loads(line)["record"] for line in tail.destination.read_bytes().splitlines()] == [
        1,
        2,
    ]


@pytest.mark.parametrize(
    "change",
    [
        "request",
        "owner",
        "source",
        "header",
        "turn",
        "gap",
        "active",
        "admitted",
        "claim",
        "append",
        "partial",
        "marker",
        "stale_end",
        "reversed_end",
        "header_boolean",
        "record_boolean",
        "end_turn_boolean",
    ],
)
def test_parent_seal_validator_refuses_tampered_or_interrupted_terminal_evidence(
    recorder_factory: Callable[..., Any],
    change: str,
) -> None:
    recorder = recorder_factory()
    window.publish(recorder.path.parent / window.REQUEST, request_for(recorder))
    prospective = recorder.window.before_turn()
    completed(recorder)
    with pytest.raises(window.WindowStopped):
        recorder.window.after_turn(False, prospective)
    recorder.window.seal()
    directory = recorder.path.parent
    if change == "request":
        value = window.load(directory / window.REQUEST)
        value["request_nonce"] = "b" * 64
        (directory / window.REQUEST).write_text(json.dumps(value) + "\n")
    elif change == "owner":
        (directory / window.OWNER).write_text("{}")
    elif change == "source":
        recorder.path.with_suffix(".sources.json").write_text("{}")
    elif change == "marker":
        recorder.incomplete_path.write_text("{}")
    else:
        rows = [json.loads(line) for line in recorder.path.read_bytes().splitlines()]
        if change == "header":
            rows[0]["worker_pid"] += 1
        elif change == "header_boolean":
            rows[0]["format_version"] = True
        elif change == "record_boolean":
            rows[0]["record"] = True
        elif change == "end_turn_boolean":
            rows[2]["turn"] = True
        elif change == "stale_end":
            rows[2]["monotonic_ns"] = str(
                int(window.load(directory / window.REQUEST)["requested_monotonic_ns"]) - 1
            )
        elif change == "reversed_end":
            rows[2]["monotonic_ns"] = str(int(rows[3]["monotonic_ns"]) + 1)
        elif change == "turn":
            rows[1]["turn"] += 1
        elif change == "gap":
            rows[2]["record"] += 1
        elif change == "active":
            rows[2]["active_owners"] = [{"id": "unexpected"}]
        elif change == "admitted":
            rows[2]["materialize"]["admitted"] = ["unexpected"]
        elif change == "claim":
            rows[2]["ordinary_claims"] = [{"id": "unexpected"}]
        elif change == "append":
            rows.append({"record": 5, "event": "turn_begin", "turn": 2})
        body = b"".join((json.dumps(row, separators=(",", ":")) + "\n").encode() for row in rows)
        recorder.path.write_bytes(body[:-1] if change == "partial" else body)
        # Recompute merely the declared digest/counts to ensure semantic validation
        # independently rejects a self-consistent forged terminal envelope.
        ack = window.load(directory / window.ACK)
        ack.update(
            trace_sha256=window.digest(recorder.path),
            trace_bytes=recorder.path.stat().st_size,
            trace_records=len(rows),
        )
        (directory / window.ACK).write_text(json.dumps(ack) + "\n")
    with pytest.raises(window.WindowRefusal):
        window.validate_seal(directory, recorder.window.binding, recorder.window.owner_sha)


def process_environment(data: Path, runner: str, candidate: str) -> dict[str, str]:
    environment = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(("NEISTRA_", "MOLWEAVE_")) and key != "DATABASE_URL"
    }
    environment.update(
        {
            window.WINDOW_VARIABLE: runner,
            window.CANDIDATE_VARIABLE: candidate,
            window.NONCE_VARIABLE: secrets.token_hex(32),
            "NEISTRA_E2E_DATA_DIR": str(data),
            "NEISTRA_DATA_DIR": str(data),
            "NEISTRA_PROPERTY_WORKER_TRACE": str(window.trace_path(data, runner)),
            "PYTHONPATH": ":".join(
                str(window.ROOT / name)
                for name in (
                    "apps/api/src",
                    "packages/neistra_core/src",
                    "packages/neistra_demo_plugin/src",
                )
            ),
        }
    )
    return environment


def wait_for(path: Path, process: subprocess.Popen[bytes]) -> Json:
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        if path.exists():
            return window.load(path)
        assert process.poll() is None, process.communicate()[1].decode()
        time.sleep(0.01)
    raise AssertionError(f"New disposable worker did not publish {path.name}")


def _ordinary_spawn_child(marker: str) -> None:
    Path(marker).write_text(str(os.getpid()))


def cleanup_receipt_fixture() -> tuple[Json, Json]:
    boot = "11111111-1111-1111-1111-111111111111"
    binding = {
        "worker": {"pid": 100, "start_ticks": "1000", "boot_id": boot},
        "supervisor": {"pid": 99, "start_ticks": "900", "boot_id": boot},
    }
    proof = {
        "schema": "ordinary-resource-tracker-cleanup-v1",
        "python_version": "3.12.3",
        "stdlib_source_sha256": "b0099f5e2285fe2462b77c47bbf29220b57c778741a34f386c10c1e9940884c8",
        "worker_birth": copy.deepcopy(binding["worker"]),
        "tracker_birth": {"pid": 101, "start_ticks": "1001", "boot_id": boot},
        "tracker_ppid": 100,
        "tracker_argv": [
            "/owned/.venv/bin/python",
            "-c",
            "from multiprocessing.resource_tracker import main;main(3)",
        ],
        "pipe": {"device": 1, "inode": 2, "write_fd": 4, "read_fd": 3},
        "eof_monotonic_ns": "300",
        "waited_monotonic_ns": "400",
        "wait_status": 0,
        "exit_code": 0,
        "normal_eof": True,
        "actual_waitpid": True,
    }
    return proof, binding


def test_historical_cleanup_validator_has_no_live_process_source_or_clock_dependencies(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    proof, binding = cleanup_receipt_fixture()

    def forbidden(*args: Any, **kwargs: Any) -> Any:
        raise AssertionError("Historical cleanup validation cannot inspect live state")

    monkeypatch.setattr(window, "birth", forbidden)
    monkeypatch.setattr(time, "monotonic_ns", forbidden)
    monkeypatch.setattr(Path, "read_bytes", forbidden)
    window.validate_resource_tracker_cleanup(
        proof,
        binding,
        "/owned/.venv/bin/python",
        requested_ns=100,
        idle_end_ns=200,
        terminal_ns=500,
        deadline_ns=10_000,
    )


@pytest.mark.parametrize(
    "fault",
    [
        "schema",
        "source",
        "version",
        "worker",
        "pid_bool",
        "self_pid",
        "old_birth",
        "boot",
        "ppid",
        "argv",
        "pipe_bool",
        "pipe_equal",
        "inode",
        "early_eof",
        "reversed_wait",
        "late_wait",
        "clock_type",
        "status_bool",
        "nonzero",
        "exit_bool",
        "normal_eof",
        "wait",
        "extra",
    ],
)
def test_historical_cleanup_validator_independently_refuses_semantic_forgery(fault: str) -> None:
    proof, binding = cleanup_receipt_fixture()
    if fault == "schema":
        proof["schema"] = "other"
    elif fault == "source":
        proof["stdlib_source_sha256"] = "a" * 64
    elif fault == "version":
        proof["python_version"] = "3.12.4"
    elif fault == "worker":
        proof["worker_birth"]["start_ticks"] = "1"
    elif fault == "pid_bool":
        proof["tracker_birth"]["pid"] = True
    elif fault == "self_pid":
        proof["tracker_birth"]["pid"] = 100
    elif fault == "old_birth":
        proof["tracker_birth"]["start_ticks"] = "999"
    elif fault == "boot":
        proof["tracker_birth"]["boot_id"] = "other"
    elif fault == "ppid":
        proof["tracker_ppid"] = 99
    elif fault == "argv":
        proof["tracker_argv"].insert(1, "-B")
    elif fault == "pipe_bool":
        proof["pipe"]["device"] = True
    elif fault == "pipe_equal":
        proof["pipe"]["read_fd"] = 4
    elif fault == "inode":
        proof["pipe"]["inode"] = 0
    elif fault == "early_eof":
        proof["eof_monotonic_ns"] = "199"
    elif fault == "reversed_wait":
        proof["waited_monotonic_ns"] = "299"
    elif fault == "late_wait":
        proof["waited_monotonic_ns"] = "501"
    elif fault == "clock_type":
        proof["waited_monotonic_ns"] = 400
    elif fault == "status_bool":
        proof["wait_status"] = False
    elif fault == "nonzero":
        proof["wait_status"] = 256
    elif fault == "exit_bool":
        proof["exit_code"] = False
    elif fault == "normal_eof":
        proof["normal_eof"] = False
    elif fault == "wait":
        proof["actual_waitpid"] = False
    else:
        proof["extra"] = True
    with pytest.raises(window.WindowRefusal):
        window.validate_resource_tracker_cleanup(
            proof,
            binding,
            "/owned/.venv/bin/python",
            requested_ns=100,
            idle_end_ns=200,
            terminal_ns=500,
            deadline_ns=10_000,
        )


@pytest.mark.parametrize("valid", [True, False])
def test_parent_seal_checks_optional_cleanup_after_all_hashes_are_recomputed(
    recorder_factory: Callable[..., Any],
    valid: bool,
) -> None:
    recorder = recorder_factory()
    path = recorder.path.parent / window.REQUEST
    window.publish(path, request_for(recorder))
    prospective = recorder.window.before_turn()
    completed(recorder)
    with pytest.raises(window.WindowStopped):
        recorder.window.after_turn(False, prospective)
    recorder.window.seal()
    rows = [json.loads(line) for line in recorder.path.read_bytes().splitlines()]
    proof, _ = cleanup_receipt_fixture()
    binding = recorder.window.binding
    proof["worker_birth"] = copy.deepcopy(binding["worker"])
    proof["tracker_birth"] = {
        **binding["worker"],
        "pid": binding["worker"]["pid"] + 1000,
        "start_ticks": str(int(binding["worker"]["start_ticks"]) + 1),
    }
    proof["tracker_ppid"] = binding["worker"]["pid"]
    proof["tracker_argv"][0] = sys.executable
    proof["eof_monotonic_ns"] = proof["waited_monotonic_ns"] = rows[-2]["monotonic_ns"]
    if not valid:
        proof["actual_waitpid"] = False
    rows[-1]["resource_tracker_cleanup"] = proof
    recorder.path.write_bytes(b"".join((json.dumps(row) + "\n").encode() for row in rows))
    ack_path = recorder.path.parent / window.ACK
    ack = window.load(ack_path)
    ack.update(trace_bytes=recorder.path.stat().st_size, trace_sha256=window.digest(recorder.path))
    ack_path.write_text(json.dumps(ack) + "\n")
    if valid:
        window.validate_seal(recorder.path.parent, binding, recorder.window.owner_sha)
    else:
        with pytest.raises(window.WindowRefusal):
            window.validate_seal(recorder.path.parent, binding, recorder.window.owner_sha)


def tracker_probe(mode: str, output: str) -> None:
    """Isolate every private-state/refusal control in its own fresh Python process."""
    import multiprocessing
    import threading
    from multiprocessing import resource_tracker, util

    marker = str(Path(output).with_suffix(".child"))
    child = multiprocessing.get_context("spawn").Process(
        target=_ordinary_spawn_child, args=(marker,)
    )
    child.start()
    child.join(timeout=5)
    assert child.exitcode == 0 and Path(marker).read_text() == str(child.pid)
    child.close()
    tracker: Any = resource_tracker._resource_tracker
    original_pid, original_fd, original_lock = tracker._pid, tracker._fd, tracker._lock
    assert original_pid is not None and original_fd is not None
    binding = {"worker": window.birth(os.getpid()), "supervisor": window.birth(os.getppid())}
    started = time.monotonic_ns()
    request = {
        "requested_monotonic_ns": str(started),
        "deadline_monotonic_ns": str(started + window.GRACE_NS),
    }
    auxiliary: subprocess.Popen[bytes] | None = None
    held = -1
    unrelated: tuple[int, int] | None = None
    release = threading.Event()
    holder: threading.Thread | None = None
    result: Json = {}
    try:
        with pytest.MonkeyPatch.context() as patch:
            if mode == "pid":
                tracker._pid = os.getppid()
            elif mode == "source":
                patch.setattr(window, "TRACKER_SOURCE_SHA256", "0" * 64)
            elif mode == "flags":
                patch.setitem(vars(util), "_args_from_interpreter_flags", lambda: ["-B"])
            elif mode == "lock":
                tracker._lock = object()
            elif mode == "reentrant":
                original_lock.acquire()
            elif mode == "active":
                patch.setattr(multiprocessing, "active_children", lambda: [object()])
            elif mode == "pipe":
                unrelated = os.pipe()
                tracker._fd = unrelated[1]
            elif mode == "unknown":
                auxiliary = subprocess.Popen([sys.executable, "-c", "import time;time.sleep(.2)"])
            elif mode in {"held", "lock_deadline"}:
                request["deadline_monotonic_ns"] = str(time.monotonic_ns() + 80_000_000)
                request["requested_monotonic_ns"] = str(
                    int(request["deadline_monotonic_ns"]) - window.GRACE_NS
                )
                if mode == "held":
                    held = os.dup(original_fd)
                else:
                    entered = threading.Event()

                    def hold() -> None:
                        with original_lock:
                            entered.set()
                            release.wait(timeout=2)

                    holder = threading.Thread(target=hold)
                    holder.start()
                    assert entered.wait(timeout=1)
            elif mode == "expired":
                request["deadline_monotonic_ns"] = str(time.monotonic_ns() - 1)
            elif mode in {"birth", "ppid", "argv", "read_pipe"}:
                if mode == "birth":
                    original_birth = window.birth

                    def changed_birth(pid: int) -> Json:
                        row = original_birth(pid)
                        if pid == original_pid:
                            row["start_ticks"] = "1"
                        return row

                    patch.setattr(window, "birth", changed_birth)
                elif mode == "argv":
                    original_read = Path.read_bytes

                    def read_bytes(path: Path) -> bytes:
                        value = original_read(path)
                        return (
                            value.replace(b"resource_tracker", b"unknown_tracker")
                            if str(path) == f"/proc/{original_pid}/cmdline"
                            else value
                        )

                    patch.setattr(Path, "read_bytes", read_bytes)
                else:
                    original_text = Path.read_text

                    def read_text(path: Path, *args: Any, **kwargs: Any) -> str:
                        value = original_text(path, *args, **kwargs)
                        if mode == "ppid" and str(path) == f"/proc/{original_pid}/stat":
                            prefix, rest = value.rsplit(")", 1)
                            fields = rest.split()
                            fields[1] = "1"
                            return prefix + ") " + " ".join(fields)
                        if mode == "read_pipe" and str(path).startswith(
                            f"/proc/{original_pid}/fdinfo/"
                        ):
                            return "flags:\t01\n"
                        return value

                    patch.setattr(Path, "read_text", read_text)
            elif mode in {"stolen_wait", "nonzero", "signal", "interrupted"}:
                actual_wait = os.waitpid

                def waitpid(pid: int, flags: int) -> tuple[int, int]:
                    if pid == original_pid:
                        if mode == "stolen_wait":
                            raise ChildProcessError("Injected stolen owning wait")
                        if mode == "interrupted":
                            raise KeyboardInterrupt("Injected wait interruption")
                    waited, status = actual_wait(pid, flags)
                    if waited == original_pid:
                        if mode == "nonzero":
                            status = 256
                        elif mode == "signal":
                            status = signal.SIGTERM
                    return waited, status

                patch.setattr(os, "waitpid", waitpid)
            try:
                proof = window.cleanup_resource_tracker(binding, request)
                result = {"accepted": True, "proof": proof}
            except (window.WindowRefusal, ChildProcessError, KeyboardInterrupt) as error:
                result = {"accepted": False, "error": type(error).__name__, "message": str(error)}
            if unrelated is not None:
                os.fstat(unrelated[1])  # A refused foreign pipe must remain open.
            if mode not in {"success", "held", "stolen_wait", "nonzero", "signal", "interrupted"}:
                assert tracker._fd is not None
                os.fstat(original_fd)  # Every pre-EOF refusal preserves the actual tracker FD.
    finally:
        if mode == "reentrant":
            original_lock.release()
        release.set()
        if holder is not None:
            holder.join(timeout=2)
        if auxiliary is not None:
            auxiliary.wait(timeout=2)
        if held >= 0:
            os.close(held)
        if unrelated is not None:
            for descriptor in unrelated:
                os.close(descriptor)
        tracker._lock = original_lock
        # Fixture cleanup retains failure status; it never manufactures an adapter proof.
        tracker._pid = original_pid
        try:
            os.fstat(original_fd)
        except OSError:
            tracker._fd = None
        else:
            os.close(original_fd)
            tracker._fd = None
        deadline = time.monotonic() + 3
        while True:
            try:
                waited, _ = os.waitpid(original_pid, os.WNOHANG)
            except ChildProcessError:
                break
            if waited:
                break
            assert time.monotonic() < deadline
            time.sleep(0.005)
        tracker._pid = None
    if result["accepted"]:
        proof = result["proof"]
        window.validate_resource_tracker_cleanup(
            proof,
            binding,
            sys.executable,
            requested_ns=started,
            idle_end_ns=started,
            terminal_ns=time.monotonic_ns(),
            deadline_ns=int(request["deadline_monotonic_ns"]),
        )
    Path(output).write_text(json.dumps(result))


@pytest.mark.parametrize(
    "mode",
    [
        "success",
        "pid",
        "birth",
        "ppid",
        "argv",
        "pipe",
        "read_pipe",
        "source",
        "flags",
        "lock",
        "reentrant",
        "lock_deadline",
        "active",
        "unknown",
        "held",
        "expired",
        "stolen_wait",
        "nonzero",
        "signal",
        "interrupted",
    ],
)
def test_fresh_spawn_tracker_cleanup_and_fail_closed_guards(tmp_path: Path, mode: str) -> None:
    output = tmp_path / "tracker-control.json"
    script = (
        "from tests.unit.test_ordinary_worker_window import tracker_probe; "
        "import sys; tracker_probe(sys.argv[1],sys.argv[2])"
    )
    environment = process_environment(tmp_path, "chromium", "a" * 40)
    result = subprocess.run(
        [sys.executable, "-c", script, mode, str(output)],
        cwd=window.ROOT,
        env=environment,
        capture_output=True,
        timeout=10,
        check=False,
    )
    assert result.returncode == 0, (result.stdout, result.stderr)
    observed = json.loads(output.read_bytes())
    assert observed["accepted"] is (mode == "success")
    if mode == "success":
        assert observed["proof"]["actual_waitpid"] is True
        assert observed["proof"]["wait_status"] == observed["proof"]["exit_code"] == 0


def publication_probe(
    data: Path, candidate: str, mode: str, old_body: Path | None = None
) -> subprocess.CompletedProcess[bytes]:
    """Send an actual signal at the exact publication seam in a fresh supervisor."""
    script = """import importlib.util,json,os,signal,sys
from pathlib import Path
if sys.argv[2]:
    spec=importlib.util.spec_from_file_location("_publication_supervisor_control",sys.argv[2])
    window=importlib.util.module_from_spec(spec)
    sys.modules[spec.name]=window
    spec.loader.exec_module(window)
    window.ROOT=Path.cwd()
else:
    from tests.support import qualification_worker_window as window
mode=sys.argv[1]
pin_path=Path(sys.argv[3])
actual_popen=window.subprocess.Popen
def popen(*args,**kwargs):
    process=actual_popen(*args,**kwargs)
    if args[0][1:4]==["-m","tests.support.ligand_property_performance_qualification","worker"]:
        pin_path.write_text(json.dumps(window.birth(process.pid)))
    return process
window.subprocess.Popen=popen
actual_link=os.link
def link(source,destination,*args,**kwargs):
    if Path(destination).name==window.OWNER:
        if mode=="before_link": os.kill(os.getpid(),signal.SIGTERM)
        actual_link(source,destination,*args,**kwargs)
        if mode=="missing_after_link": os.unlink(destination,dir_fd=kwargs["dst_dir_fd"])
        if mode=="tamper_after_link":
            fd=os.open(destination,os.O_WRONLY|os.O_TRUNC,dir_fd=kwargs["dst_dir_fd"])
            with os.fdopen(fd,"wb") as handle: handle.write(b"{}\\n")
        os.kill(os.getpid(),signal.SIGTERM)
    else: actual_link(source,destination,*args,**kwargs)
if mode=="after_publish":
    actual_publish=window.publish
    def publish(path,value):
        actual_publish(path,value)
        if path.name==window.OWNER: os.kill(os.getpid(),signal.SIGTERM)
    window.publish=publish
else:
    os.link=link
sys.argv=["qualification_worker_window"]
window.main()
"""
    return subprocess.run(
        [
            sys.executable,
            "-c",
            script,
            mode,
            str(old_body) if old_body is not None else "",
            str(data.parent / "launched-child.json"),
        ],
        cwd=window.ROOT,
        env=process_environment(data, "chromium", candidate),
        capture_output=True,
        timeout=10,
        check=False,
    )


@pytest.mark.parametrize(
    "mode",
    ["after_link", "after_publish", "before_link", "missing_after_link", "tamper_after_link"],
)
def test_owner_publication_interruption_retains_only_actual_matching_failure_receipt(
    tmp_path: Path,
    candidate: str,
    mode: str,
) -> None:
    data = tmp_path / "ordinary"
    data.mkdir()
    with sqlite3.connect(data / "neistra.db") as database:
        database.execute("PRAGMA user_version=0")
    result = publication_probe(data, candidate, mode)
    assert result.returncode == 2, (result.stdout, result.stderr)
    assert b"KeyboardInterrupt" in result.stderr
    directory = window.trace_path(data, "chromium").parent
    assert not (directory / window.ACK).exists()
    if mode in {"after_link", "after_publish"}:
        owner = window.load(directory / window.OWNER)
        receipt = window.load(directory / window.EXIT)
        assert receipt["binding"] == owner["binding"]
        assert receipt["owner_sha256"] == window.digest(directory / window.OWNER)
        assert receipt["wait_observed"] is True and type(receipt["exit_code"]) is int
        assert receipt["exit_code"] != 0 and receipt["ack_sha256"] is None
        assert "KeyboardInterrupt" in receipt["error"]
        assert receipt["waited_monotonic_ns"].isdigit()
    else:
        # No matching actual owner means a precomputed hash cannot authorize any receipt.
        assert not (directory / window.EXIT).exists()
        assert b"exit receipt refused" in result.stderr
    launched = json.loads((tmp_path / "launched-child.json").read_bytes())
    if Path(f"/proc/{launched['pid']}").exists():
        assert window.birth(launched["pid"]) != launched


@pytest.mark.parametrize("outcome", ["orderly", "spawn-job", "worker-error", "interrupted"])
def test_real_supervisor_owns_popen_wait_and_two_same_store_windows(
    tmp_path: Path,
    candidate: str,
    outcome: str,
) -> None:
    from neistra_api import models
    from neistra_api.database import Base, create_database_engine

    data = tmp_path / "ordinary"
    data.mkdir()
    database = data / "neistra.db"
    engine = create_database_engine(f"sqlite:///{database}")
    if outcome != "worker-error":
        Base.metadata.create_all(engine)
    else:
        with engine.connect() as connection:
            connection.exec_driver_sql("PRAGMA user_version=0")
    engine.dispose()
    inode = database.stat().st_ino
    sentinel = data / "immutable-owned-upload"
    sentinel.write_bytes(b"owned original remains exact")
    workers = []
    for runner in window.WINDOWS if outcome in {"orderly", "spawn-job"} else ("chromium",):
        environment = process_environment(data, runner, candidate)
        job_marker = data / f"job-{runner}.txt"
        if outcome == "spawn-job":
            from neistra_api.database import create_session_factory
            from neistra_api.job_service import JobService
            from neistra_api.settings import Settings
            from neistra_core.jobs import PluginRegistry

            current_settings = Settings(data_dir=data, database_url=f"sqlite:///{database}")
            target = "tests.unit.test_ordinary_worker_window:window_test_plugin"
            environment["NEISTRA_JOB_PLUGIN_ALLOWLIST"] = ",".join(
                (*current_settings.job_plugin_allowlist, window_test_plugin.name)
            )
            environment["NEISTRA_JOB_PLUGIN_TARGETS"] = ",".join(
                (*current_settings.job_plugin_targets, target)
            )
            registry = PluginRegistry((window_test_plugin.name,))
            registry.register(window_test_plugin, target)
            with create_session_factory(engine)() as session:
                if session.get(models.Project, "ordinary-fixture") is None:
                    session.add(models.Project(id="ordinary-fixture", name="Disposable lifecycle"))
                    session.commit()
                JobService(session, current_settings, registry).submit(
                    "ordinary-fixture", window_test_plugin.name, {"marker": str(job_marker)}, []
                )
                session.commit()
        directory = window.trace_path(data, runner).parent
        process = subprocess.Popen(
            [sys.executable, "-m", "tests.support.qualification_worker_window"],
            cwd=window.ROOT,
            env=environment,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        try:
            owner = wait_for(directory / window.OWNER, process)
            workers.append(owner["binding"]["worker"])
            assert owner["binding"]["supervisor"] == window.birth(process.pid)
            assert owner["binding"]["worker"] == window.birth(owner["binding"]["worker"]["pid"])
            if outcome == "interrupted":
                process.send_signal(signal.SIGTERM)
            elif outcome in {"orderly", "spawn-job"}:
                deadline = time.monotonic() + 10
                trace = directory / "worker-turns.jsonl"
                while time.monotonic() < deadline:
                    if (
                        trace.exists()
                        and b'"worked":false' in trace.read_bytes()
                        and (outcome != "spawn-job" or job_marker.is_file())
                    ):
                        break
                    assert process.poll() is None
                    time.sleep(0.01)
                else:
                    raise AssertionError("New ordinary worker never completed its first turn")
                start = time.monotonic_ns()
                window.publish(
                    directory / window.REQUEST,
                    {
                        "schema": "ordinary-worker-stop-request-v1",
                        "binding": owner["binding"],
                        "owner_sha256": window.digest(directory / window.OWNER),
                        "request_nonce": secrets.token_hex(32),
                        "requested_monotonic_ns": str(start),
                        "deadline_monotonic_ns": str(start + window.GRACE_NS),
                    },
                )
            stdout, stderr = process.communicate(timeout=12)
            receipt = window.load(directory / window.EXIT)
            assert receipt["wait_observed"] is True
            assert receipt["binding"] == owner["binding"]
            assert receipt["waited_monotonic_ns"].isdigit()
            if outcome in {"orderly", "spawn-job"}:
                assert process.returncode == 0, (stdout, stderr)
                assert receipt["exit_code"] == 0 and receipt["error"] is None
                assert receipt["ack_sha256"] == window.digest(directory / window.ACK)
                assert start <= int(receipt["waited_monotonic_ns"]) <= start + window.GRACE_NS
                assert not Path(f"/proc/{owner['binding']['worker']['pid']}").exists()
                terminal = json.loads(
                    directory.joinpath("worker-turns.jsonl").read_bytes().splitlines()[-1]
                )
                if outcome == "spawn-job":
                    cleanup = terminal["resource_tracker_cleanup"]
                    assert cleanup["normal_eof"] is True and cleanup["actual_waitpid"] is True
                    assert cleanup["wait_status"] == cleanup["exit_code"] == 0
                    assert not Path(f"/proc/{cleanup['tracker_birth']['pid']}").exists()
                    assert cleanup["worker_birth"] == owner["binding"]["worker"]
                    assert int(job_marker.read_text()) != cleanup["tracker_birth"]["pid"]
                else:
                    assert "resource_tracker_cleanup" not in terminal
            else:
                assert process.returncode == 2, (stdout, stderr)
                assert receipt["exit_code"] != 0 and receipt["error"] is not None
                assert receipt["ack_sha256"] is None
                assert not (directory / window.ACK).exists()
                if outcome == "worker-error":
                    assert directory.joinpath("worker-turns.jsonl.incomplete.json").exists()
        finally:
            if process.poll() is None:
                process.terminate()
                process.communicate(timeout=5)
        assert database.stat().st_ino == inode
        assert sentinel.read_bytes() == b"owned original remains exact"
    if outcome in {"orderly", "spawn-job"}:
        assert workers[0] != workers[1]
