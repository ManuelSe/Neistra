"""Boot-wall correction must preserve exact exception identities; no live processes."""

from __future__ import annotations

import hashlib
import json
import os
from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast

import pytest

from tests.support import entry_filter_campaign as campaign


@pytest.fixture
def clock_host(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Any:
    command = b"original-service\0"
    uid = os.getuid()
    pin = {
        "pid": 700,
        "uid": uid,
        "ppid": 1,
        "session": 700,
        "start_ticks": 100,
        "cmdline_sha256": hashlib.sha256(command).hexdigest(),
        "cmdline_display": "original-service ",
        "cgroup": "original-cgroup\n",
    }
    proof = {
        "boot_id": "original-boot",
        "btime": 1000,
        "clock_ticks": 100,
        "program_start_upper_bound_utc": "1970-01-01T00:17:40+00:00",
        "processes": [pin],
        "limitation": "Only the original exact pin.",
    }
    state = SimpleNamespace(
        btime=1000, boot="original-boot", hz=100, cgroup="original-cgroup\n", unknown=False
    )
    path = tmp_path / "proof.json"
    record: dict[str, Any] = {"path": str(path)}

    def seal() -> None:
        path.write_text(json.dumps(proof))
        record["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()

    seal()
    original_text, original_bytes, original_iterdir = Path.read_text, Path.read_bytes, Path.iterdir

    def read_text(path: Path, *args: Any, **kwargs: Any) -> str:
        if path == Path("/proc/sys/kernel/random/boot_id"):
            return cast(str, state.boot)
        if path == Path("/proc/stat"):
            return f"btime {state.btime}\n"
        if str(path) in ("/proc/700/cgroup", "/proc/701/cgroup"):
            return cast(str, state.cgroup)
        return original_text(path, *args, **kwargs)

    def read_bytes(path: Path) -> bytes:
        if str(path) in ("/proc/700/cmdline", "/proc/701/cmdline"):
            return command
        if str(path) in ("/proc/700/environ", "/proc/701/environ"):
            raise PermissionError("Synthetic denied inspection")
        return original_bytes(path)

    def iterdir(path: Path) -> Any:
        if path == Path("/proc"):
            return iter([Path("/proc/700"), *([Path("/proc/701")] if state.unknown else [])])
        return original_iterdir(path)

    def identity(pid: int) -> campaign.ProcessIdentity:
        return campaign.ProcessIdentity(
            pid,
            uid,
            1,
            pid,
            100,
            hashlib.sha256(command).hexdigest(),
            "S",
        )

    def metadata(pid: int) -> campaign.ProcessMetadata:
        item = identity(pid)
        return campaign.ProcessMetadata(
            item.pid, item.uid, item.ppid, item.session, item.start_ticks, item.state
        )

    monkeypatch.setattr(Path, "read_text", read_text)
    monkeypatch.setattr(Path, "read_bytes", read_bytes)
    monkeypatch.setattr(Path, "iterdir", iterdir)
    monkeypatch.setattr(os, "sysconf", lambda _name: state.hz)
    monkeypatch.setattr(campaign, "process_identity", identity)
    monkeypatch.setattr(campaign, "process_metadata", metadata)
    return SimpleNamespace(
        state=state,
        proof=proof,
        record=record,
        seal=seal,
        identity=identity,
        command=command,
        started="1970-01-01T00:18:40+00:00",
    )


@pytest.mark.parametrize("shift", [0, -7, 7, -86400, 86400])
def test_wall_clock_shift_keeps_original_exact_pin_closure(clock_host: Any, shift: int) -> None:
    clock_host.state.btime += shift
    loaded = campaign.load_unrelated_proof(clock_host.record, clock_host.started)
    assert loaded is not None
    assert loaded == clock_host.proof
    assert loaded["btime"] == 1000
    closed = campaign.inspect_closure([], (), [], [], loaded)
    assert closed["positive_closed"] is True
    assert [item["pid"] for item in closed["pinned_denied_inspection_exceptions"]] == [700]


@pytest.mark.parametrize("fault", ["boot", "hz", "hash", "late-proof", "birth-at", "birth-after"])
def test_immutable_identity_and_historical_order_still_refuse(clock_host: Any, fault: str) -> None:
    if fault == "boot":
        clock_host.state.boot = "different-boot"
    elif fault == "hz":
        clock_host.state.hz = 200
    elif fault == "hash":
        clock_host.record["sha256"] = "0" * 64
    elif fault == "late-proof":
        clock_host.proof["program_start_upper_bound_utc"] = "1970-01-01T00:20:00+00:00"
        clock_host.seal()
    else:
        clock_host.proof["processes"][0]["start_ticks"] = 6000 if fault == "birth-at" else 6100
        # Today's wall epoch would make these births look earlier; it is not authority.
        clock_host.state.btime = 900
        clock_host.seal()
    with pytest.raises(campaign.Refusal):
        campaign.load_unrelated_proof(clock_host.record, clock_host.started)


@pytest.mark.parametrize("shift", [-7, 0, 7])
def test_clock_shift_cannot_exempt_an_unknown_denied_process(clock_host: Any, shift: int) -> None:
    clock_host.state.btime += shift
    loaded = campaign.load_unrelated_proof(clock_host.record, clock_host.started)
    clock_host.state.unknown = True
    with pytest.raises(campaign.Refusal, match=r"Unknown process denies.*701"):
        campaign.inspect_closure([], (), [], [], loaded)


@pytest.mark.parametrize(
    "field", ["pid", "uid", "ppid", "session", "start_ticks", "command_sha256", "display", "cgroup"]
)
def test_each_exact_process_field_remains_required(clock_host: Any, field: str) -> None:
    loaded = campaign.load_unrelated_proof(clock_host.record, clock_host.started)
    item, command = clock_host.identity(700), clock_host.command
    if field == "pid":
        assert campaign.matching_exception(replace(item, pid=701), command, loaded) is False
        return
    if field == "display":
        command = b"different-service\0"
    elif field == "cgroup":
        clock_host.state.cgroup = "different-cgroup\n"
    else:
        value = getattr(item, field)
        item = replace(item, **{field: "different-hash" if isinstance(value, str) else value + 1})
    with pytest.raises(campaign.Refusal, match="Pinned unrelated process drifted"):
        campaign.matching_exception(item, command, loaded)
