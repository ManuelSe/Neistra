"""Pure safety controls for the live component harness; no live processes or SQL."""

from __future__ import annotations

import hashlib
import json
from copy import deepcopy
from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast

import pytest

from tests.support import entry_filter_campaign as campaign
from tests.support import entry_filter_campaign_live_controls as controls


def pin() -> campaign.ProcessIdentity:
    return campaign.ProcessIdentity(400, controls.os.getuid(), 1, 400, 900, "command", "S")


def test_waits_for_expected_command_before_granting_cleanup_identity(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    argv = ["bounded-fixture"]
    expected = hashlib.sha256(b"bounded-fixture\0").hexdigest()
    empty = hashlib.sha256(b"").hexdigest()
    observed = iter([
        campaign.ProcessIdentity(400, controls.os.getuid(), controls.os.getpid(), 400,
                                 900, value, "S")
        for value in (empty, expected, expected)
    ])
    process = SimpleNamespace(pid=400, poll=lambda: None)
    signals: list[object] = []
    monkeypatch.setattr(controls.subprocess, "Popen", lambda *args, **kwargs: process)
    monkeypatch.setattr(controls, "observe_identity", lambda _pid: next(observed))
    monkeypatch.setattr(controls.time, "sleep", lambda _seconds: None)
    monkeypatch.setattr(controls.signal, "pidfd_send_signal", lambda *args: signals.append(args))
    child = controls.OwnedChild(argv, tmp_path, tmp_path, {})
    try:
        assert child.pin is not None
        assert child.pin.command_sha256 == expected
        assert child.pin.start_ticks == 900
    finally:
        process.poll = lambda: 0
        child.close()
    assert signals == []


def startup_pin(command: str) -> campaign.ProcessIdentity:
    return campaign.ProcessIdentity(
        400, controls.os.getuid(), controls.os.getpid(), 400, 900,
        hashlib.sha256(command.encode()).hexdigest(), "S",
    )


def startup_environment(
    monkeypatch: pytest.MonkeyPatch, observations: list[campaign.ProcessIdentity],
) -> tuple[Any, Any]:
    process = SimpleNamespace(pid=400, poll=lambda: None)
    state = SimpleNamespace(now=0.0, sleeps=[], observations=0, signals=[])
    remaining = iter(observations)

    def observe(_pid: int) -> campaign.ProcessIdentity:
        state.observations += 1
        try:
            return next(remaining)
        except StopIteration as exception:
            raise campaign.Refusal("No second startup observation") from exception

    def sleep(seconds: float) -> None:
        state.sleeps.append(seconds)
        state.now += seconds

    monkeypatch.setattr(controls, "observe_identity", observe)
    monkeypatch.setattr(controls.time, "monotonic", lambda: state.now)
    monkeypatch.setattr(controls.time, "sleep", sleep)
    monkeypatch.setattr(
        controls.signal, "pidfd_send_signal", lambda *args: state.signals.append(args),
    )
    return process, state


def test_one_expected_observation_cannot_grant_startup_identity(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    process, state = startup_environment(monkeypatch, [startup_pin("bounded-fixture\0")])
    with pytest.raises(campaign.Refusal, match="No second startup observation"):
        controls.observe_started_identity(process, ["bounded-fixture"])
    assert state.observations == 2
    assert state.signals == []


def test_nonempty_unexpected_startup_command_refuses_without_retry(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    process, state = startup_environment(monkeypatch, [startup_pin("unexpected\0")])
    with pytest.raises(campaign.Refusal, match="Unexpected harness child startup command"):
        controls.observe_started_identity(process, ["bounded-fixture"])
    assert state.observations == 1
    assert state.sleeps == []
    assert state.signals == []


@pytest.mark.parametrize("changed", ["", "unexpected\0"])
def test_expected_then_changed_startup_command_cannot_restart_acquisition(
    monkeypatch: pytest.MonkeyPatch, changed: str,
) -> None:
    process, state = startup_environment(monkeypatch, [
        startup_pin("bounded-fixture\0"), startup_pin(changed), startup_pin("bounded-fixture\0"),
    ])
    with pytest.raises(campaign.Refusal, match="command changed after expected observation"):
        controls.observe_started_identity(process, ["bounded-fixture"])
    assert state.observations == 2
    assert state.sleeps == []
    assert state.signals == []


@pytest.mark.parametrize("first", ["", "bounded-fixture\0"])
@pytest.mark.parametrize("field", ["pid", "uid", "ppid", "session", "start_ticks"])
def test_startup_identity_drift_cannot_grant_cleanup_pin(
    monkeypatch: pytest.MonkeyPatch, first: str, field: str,
) -> None:
    expected = startup_pin("bounded-fixture\0")
    changed = replace(expected, **{field: getattr(expected, field) + 1})
    process, state = startup_environment(monkeypatch, [startup_pin(first), changed])
    with pytest.raises(campaign.Refusal, match="Harness child startup"):
        controls.observe_started_identity(process, ["bounded-fixture"])
    assert state.observations == 2
    assert state.signals == []


def test_empty_startup_observations_cannot_extend_original_deadline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    process, state = startup_environment(monkeypatch, [startup_pin("")] * 10)
    monkeypatch.setattr(controls, "WAIT_SECONDS", 0.05)
    with pytest.raises(campaign.Refusal, match="startup identity timed out"):
        controls.observe_started_identity(process, ["bounded-fixture"])
    assert state.sleeps == [0.02, 0.02, 0.02]
    assert state.observations == 3
    assert state.signals == []


def test_deadline_expiry_after_first_expected_observation_refuses(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    process, state = startup_environment(monkeypatch, [startup_pin("bounded-fixture\0")] * 2)
    original = controls.observe_identity

    def delayed(pid: int) -> campaign.ProcessIdentity:
        state.now += 0.006
        return original(pid)

    monkeypatch.setattr(controls, "observe_identity", delayed)
    monkeypatch.setattr(controls, "WAIT_SECONDS", 0.01)
    with pytest.raises(campaign.Refusal, match="startup identity timed out"):
        controls.observe_started_identity(process, ["bounded-fixture"])
    assert state.observations == 2
    assert state.signals == []


@pytest.mark.parametrize(("exit_poll", "observations"), [(0, 0), (2, 1), (3, 2)])
def test_popen_terminal_state_during_startup_never_grants_pin(
    monkeypatch: pytest.MonkeyPatch, exit_poll: int, observations: int,
) -> None:
    process, state = startup_environment(monkeypatch, [startup_pin("bounded-fixture\0")] * 2)
    polls: list[int | None] = [None, None, None, None]
    polls[exit_poll] = 7
    pending = iter(polls)
    process.poll = lambda: next(pending)
    with pytest.raises(campaign.Refusal, match="exited during startup identity"):
        controls.observe_started_identity(process, ["bounded-fixture"])
    assert state.observations == observations
    assert state.signals == []


@pytest.mark.parametrize("argv", [[], [""], ["embedded\0nul"], [None]])
def test_invalid_startup_argv_is_rejected_before_observation(
    monkeypatch: pytest.MonkeyPatch, argv: list[Any],
) -> None:
    process, state = startup_environment(monkeypatch, [])
    with pytest.raises(campaign.Refusal, match="Invalid harness child argv"):
        controls.observe_started_identity(process, argv)
    assert state.observations == 0
    assert state.signals == []


def test_startup_observation_failure_is_not_replaced_with_another_identity(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    process, state = startup_environment(monkeypatch, [])

    def unavailable(_pid: int) -> campaign.ProcessIdentity:
        raise OSError("Actual identity unavailable")

    monkeypatch.setattr(controls, "observe_identity", unavailable)
    with pytest.raises(OSError, match="Actual identity unavailable"):
        controls.observe_started_identity(process, ["bounded-fixture"])
    assert state.signals == []


def test_constructor_startup_drift_preserves_null_identity_and_zero_signals(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    process, state = startup_environment(monkeypatch, [
        startup_pin("bounded-fixture\0"), startup_pin(""),
    ])
    monkeypatch.setattr(controls.subprocess, "Popen", lambda *args, **kwargs: process)
    with pytest.raises(campaign.Refusal, match="command changed after expected observation"):
        controls.OwnedChild(["bounded-fixture"], tmp_path, tmp_path, {})
    retained = json.loads((tmp_path / "constructor-failure.json").read_bytes())
    assert retained["shutdown"]["identity"] is None
    assert retained["unobserved_child_signalling_permitted"] is False
    assert retained["shutdown"]["cleanup_errors"] == [
        "Refusal: No observed identity for harness cleanup",
    ]
    assert state.signals == []


def result(kind: str = "normal-zero") -> dict[str, Any]:
    return {
        "exit_code": 7 if kind == "nonzero" else 0,
        "error": None,
        "interrupted": False,
        "termination_actions": [
            {"ownership": {"kind": name}, "outcome": "signal-sent"}
            for name in ("launch-session", "exact-campaign-environment")
        ],
    }


@pytest.mark.parametrize("partial", [b"", b'{"process":', b'{"value":"cut'])
def test_visible_partial_handshake_waits_for_complete_json_without_real_sleep(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, partial: bytes,
) -> None:
    path = tmp_path / "ready.json"
    path.write_bytes(partial)
    clock = [0.0]
    sleeps: list[float] = []
    monkeypatch.setattr(controls.time, "monotonic", lambda: clock[0])

    def advance(seconds: float) -> None:
        sleeps.append(seconds)
        clock[0] += seconds
        path.write_bytes(b'{"process":{"pid":400}}')

    monkeypatch.setattr(controls.time, "sleep", advance)
    assert controls.wait_file(path) == {"process": {"pid": 400}}
    assert sleeps == [0.02]


def test_permanently_partial_handshake_keeps_original_deadline(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    path = tmp_path / "ready.json"
    path.write_bytes(b'{"process":')
    clock = [0.0]
    sleeps: list[float] = []
    monkeypatch.setattr(controls, "WAIT_SECONDS", 0.05)
    monkeypatch.setattr(controls.time, "monotonic", lambda: clock[0])

    def advance(seconds: float) -> None:
        sleeps.append(seconds)
        clock[0] += seconds

    monkeypatch.setattr(controls.time, "sleep", advance)
    with pytest.raises(campaign.Refusal, match=r"Handshake timed out: ready\.json"):
        controls.wait_file(path)
    assert sleeps == [0.02, 0.02, 0.02]
    assert clock[0] == pytest.approx(0.06)
    assert path.read_bytes() == b'{"process":'


def test_partial_handshake_refuses_actual_child_terminal_state_without_retrying(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    path = tmp_path / "ready.json"
    path.write_bytes(b'{"process":')
    sleeps: list[float] = []
    process = cast("controls.subprocess.Popen[bytes]", SimpleNamespace(poll=lambda: 7))
    monkeypatch.setattr(controls.time, "sleep", sleeps.append)
    with pytest.raises(campaign.Refusal, match=r"Child exited before ready\.json"):
        controls.wait_file(path, process)
    assert sleeps == []


def test_complete_nonobject_handshake_is_refused_without_retrying(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    path = tmp_path / "ready.json"
    path.write_bytes(b"[]")
    sleeps: list[float] = []
    monkeypatch.setattr(controls.time, "sleep", sleeps.append)
    with pytest.raises(campaign.Refusal, match="Handshake must be an object"):
        controls.wait_file(path)
    assert sleeps == []


def test_exact_signal_refuses_changed_identity_without_sending(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    observed = pin()
    closed: list[int] = []
    sent: list[object] = []
    monkeypatch.setattr(controls.os, "pidfd_open", lambda _: 23)
    monkeypatch.setattr(controls.os, "close", closed.append)
    monkeypatch.setattr(controls, "unchanged_live", lambda _: False)
    monkeypatch.setattr(controls.signal, "pidfd_send_signal", lambda *args: sent.append(args))
    with pytest.raises(campaign.Refusal, match="identity changed"):
        controls.signal_exact(observed, controls.signal.SIGTERM)
    assert sent == []
    assert closed == [23]


def test_foreign_uid_cannot_open_a_signal_handle(monkeypatch: pytest.MonkeyPatch) -> None:
    observed = pin()
    foreign = campaign.ProcessIdentity(
        observed.pid, observed.uid + 1, observed.ppid, observed.session,
        observed.start_ticks, observed.command_sha256, observed.state,
    )
    opened: list[int] = []
    monkeypatch.setattr(controls.os, "pidfd_open", lambda pid: opened.append(pid))
    with pytest.raises(campaign.Refusal, match="foreign UID"):
        controls.signal_exact(foreign, controls.signal.SIGTERM)
    assert opened == []


def test_constructor_identity_failure_retains_original_and_cleanup_refusal(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    process = SimpleNamespace(pid=400, poll=lambda: None)
    signals: list[object] = []
    monkeypatch.setattr(controls.subprocess, "Popen", lambda *args, **kwargs: process)

    def unavailable(_pid: int) -> campaign.ProcessIdentity:
        raise campaign.Refusal("Observed identity unavailable")

    monkeypatch.setattr(controls, "observe_identity", unavailable)
    monkeypatch.setattr(controls.signal, "pidfd_send_signal", lambda *args: signals.append(args))
    with pytest.raises(campaign.Refusal, match="Observed identity unavailable"):
        controls.OwnedChild(["bounded-fixture"], tmp_path, tmp_path, {})
    retained = json.loads((tmp_path / "constructor-failure.json").read_bytes())
    assert retained["error"] == "Refusal: Observed identity unavailable"
    assert retained["unobserved_child_signalling_permitted"] is False
    assert retained["shutdown"]["actual_popen_exit_code"] is None
    assert retained["shutdown"]["cleanup_errors"] == [
        "Refusal: No observed identity for harness cleanup",
    ]
    assert signals == []


@pytest.mark.parametrize("kind", ["normal-zero", "nonzero"])
@pytest.mark.parametrize("change", ["boolean-exit", "wrong-exit", "missing-detached", "refused"])
def test_terminal_case_requires_actual_typed_exit_and_both_cleanup_kinds(
    kind: str, change: str,
) -> None:
    value = deepcopy(result(kind))
    if change == "boolean-exit":
        value["exit_code"] = False
    elif change == "wrong-exit":
        value["exit_code"] = 6
    elif change == "missing-detached":
        value["termination_actions"].pop()
    else:
        value["termination_actions"][1]["outcome"] = "refused"
    with pytest.raises(campaign.Refusal):
        controls.assert_launch_result(kind, value)


def test_missing_executable_cannot_claim_an_observed_process() -> None:
    value = {
        "exit_code": None, "error": "FileNotFoundError: missing executable",
        "process_start_boundary": {}, "known_campaign_processes": [],
        "process": {"pid": 400},
    }
    with pytest.raises(campaign.Refusal, match="Unstarted process"):
        controls.assert_launch_result("missing-executable", value)


def test_raw_copy_is_never_called_after_closure_refusal(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    copies: list[object] = []

    def refused(*_: object) -> None:
        raise campaign.Refusal("Active campaign owners: [400]")

    monkeypatch.setattr(campaign, "inspect_closure", refused)
    monkeypatch.setattr(campaign, "retain_raw", lambda *args: copies.append(args))
    with pytest.raises(campaign.Refusal, match="Active campaign owners"):
        controls.retain_after_closure(tmp_path, [], [], None)
    assert copies == []
    assert not (tmp_path / "closed-raw").exists()


def test_reused_output_is_refused_before_any_process(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    spawned: list[object] = []
    monkeypatch.setattr(controls.subprocess, "Popen", lambda *args, **kwargs: spawned.append(args))
    with pytest.raises(campaign.Refusal, match="Never-used directory"):
        controls.run(tmp_path, tmp_path, None)
    assert spawned == []


def test_fixture_files_are_explicit_raw_bytes_and_do_not_require_sql(tmp_path: Path) -> None:
    manifest = controls.fixture_store(tmp_path)
    assert set(manifest) == {"raw-fixture.db", "raw-fixture.db-wal", "raw-fixture.db-shm"}
    for name, identity in manifest.items():
        path = tmp_path / "store" / name
        assert path.read_bytes().startswith(b"NOT SQLITE:")
        assert identity == campaign.fingerprint(path)


def test_inherited_campaign_and_database_variables_do_not_reach_harness_children(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for name in (
        campaign.NONCE_VARIABLE, campaign.DATA_VARIABLE, "NEISTRA_API_URL",
        "MOLWEAVE_DATABASE_URL", "DATABASE_URL", "PYTHONPATH", "CREDENTIAL_TOKEN",
    ):
        monkeypatch.setenv(name, "foreign-owned-resource")
    environment = controls.clean_environment()
    assert not any(name.startswith(("NEISTRA_", "MOLWEAVE_")) for name in environment)
    assert "DATABASE_URL" not in environment and "PYTHONPATH" not in environment
    assert "CREDENTIAL_TOKEN" not in environment
