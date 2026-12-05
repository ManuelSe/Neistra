"""Independent synthetic receipt refusals and disposable empty-worker lifecycle controls."""

from __future__ import annotations

import base64
import copy
import hashlib
import json
import os
import signal
import subprocess
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parents[2]
MODULE = ROOT / "tests/support/ordinary-window-teardown.ts"
NONCE = "NEISTRA_ENTRY_FILTER_CAMPAIGN_NONCE"
CANDIDATE = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
NODE = r"""
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const p = JSON.parse(readFileSync(0, 'utf8'));
const m = await import(pathToFileURL(p.module).href);
try {
  let result;
  if (p.action === 'context') result = m.ordinaryWindowContext(p.environment, p.root) ?? null;
  else if (p.action === 'path') result = m.ordinaryTracePath(p.data, p.environment);
  else if (p.action === 'proof') {
    const records = Object.fromEntries(Object.entries(p.records).map(
      ([k,v]) => [k,Buffer.from(v,'base64')]));
    m.validateOrdinaryWindowProof(p.context, p.source, records); result = true;
  } else if (p.action === 'tracker') {
    m.validateOrdinaryResourceTrackerCleanup(p.terminal, p.binding, p.root, p.clocks);
    result = true;
  } else if (p.action === 'stop') {
    const c = new AbortController();
    if (p.abort === 'before') c.abort();
    const context = m.ordinaryWindowContext();
    // Interrupt the actual wait, after this invocation publishes its request.
    // A fixed timer can fire while current-source validation is still running.
    const poll = p.abort === 'during' ? setInterval(() => {
      if (existsSync(join(context.directory, 'stop-request.json'))) c.abort();
    }, 5) : undefined;
    try {
      await m.stopOrdinaryWindow(context, c.signal); result = true;
    } finally {
      if (poll !== undefined) clearInterval(poll);
    }
  } else if (p.action === 'teardown') {
    await m.default({ projects: p.projects }); result = true;
  } else if (p.action === 'config') {
    const require = createRequire(join(p.root,'package.json'));
    const test = dirname(require.resolve('@playwright/test/package.json'));
    const playwright = dirname(require.resolve('playwright/package.json', {paths:[test]}));
    const {requireOrImport} = require(join(playwright,'lib/transform/transform.js'));
    const config = (await requireOrImport(join(p.root,'playwright.config.ts'))).default;
    result = {projects:config.projects.map(p=>p.name), globalTeardown:config.globalTeardown??null,
      worker:config.webServer[1].command, retries:config.retries??0, timeout:config.timeout};
  } else throw new Error('Unknown synthetic action');
  console.log(JSON.stringify({ok:true,result}));
} catch (error) {
  console.log(JSON.stringify({ok:false,error:String(error)}));
}
"""


def environment(store: Path, runner: str = "chromium") -> dict[str, str]:
    result = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(("NEISTRA_", "MOLWEAVE_")) and key != "DATABASE_URL"
    }
    result.update(
        {
            "NEISTRA_ORDINARY_WINDOW": runner,
            "NEISTRA_QUALIFICATION_CANDIDATE": CANDIDATE,
            NONCE: "b" * 64,
            "NEISTRA_E2E_DATA_DIR": str(store),
            "NEISTRA_DATA_DIR": str(store),
            "NEISTRA_PROPERTY_WORKER_TRACE": str(
                store / "qualification" / f"ordinary-{runner}" / "worker-turns.jsonl"
            ),
            "PYTHONPATH": os.pathsep.join(
                str(ROOT / item)
                for item in (
                    "apps/api/src",
                    "packages/neistra_core/src",
                    "packages/neistra_demo_plugin/src",
                )
            ),
        }
    )
    return result


def node(action: str, *, env: dict[str, str] | None = None, **payload: Any) -> dict[str, Any]:
    result = subprocess.run(
        ["node", "--experimental-strip-types", "--input-type=module", "-e", NODE],
        cwd=ROOT,
        env=env,
        input=json.dumps({"module": str(MODULE), "root": str(ROOT), "action": action, **payload}),
        capture_output=True,
        text=True,
        timeout=15,
        check=True,
    )
    return json.loads(result.stdout.strip().splitlines()[-1])


def encoded(row: Any) -> bytes:
    return (json.dumps(row, sort_keys=True, allow_nan=False) + "\n").encode()


def sha(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def proof(tmp_path: Path) -> dict[str, Any]:
    # The oracle constructs every literal schema/hash independently of TypeScript.
    store = tmp_path / "synthetic-store"
    context = node("context", environment=environment(store))["result"]
    source = {"digest": "c" * 64, "count": 1300}
    binding = {
        "window": "chromium",
        "candidate": CANDIDATE,
        "campaign_nonce": "b" * 64,
        "data_dir": str(store),
        "database": str(store / "neistra.db"),
        "trace": context["trace"],
        "source_digest": source["digest"],
        "source_count": source["count"],
        "supervisor": {
            "pid": 100,
            "start_ticks": "100",
            "boot_id": "a" * 8 + "-" + "-".join(["a" * 4] * 3) + "-" + "a" * 12,
        },
        "worker": {
            "pid": 101,
            "start_ticks": "101",
            "boot_id": "a" * 8 + "-" + "-".join(["a" * 4] * 3) + "-" + "a" * 12,
        },
    }
    owner = {
        "schema": "ordinary-worker-owner-v1",
        "binding": copy.deepcopy(binding),
        "command": [
            str(ROOT / ".venv/bin/python"),
            "-m",
            "tests.support.ligand_property_performance_qualification",
            "worker",
            "--trace",
            context["trace"],
        ],
    }
    request = {
        "schema": "ordinary-worker-stop-request-v1",
        "binding": copy.deepcopy(binding),
        "owner_sha256": sha(encoded(owner)),
        "request_nonce": "d" * 64,
        "requested_monotonic_ns": "100000000000",
        "deadline_monotonic_ns": "110000000000",
    }
    ack = {
        "schema": "ordinary-worker-stop-ack-v1",
        "binding": copy.deepcopy(binding),
        "owner_sha256": sha(encoded(owner)),
        "request_sha256": sha(encoded(request)),
        "request_nonce": "d" * 64,
        "boundary_turn": 20,
        "trace_records": 45,
        "trace_bytes": 32000,
        "trace_sha256": "e" * 64,
    }
    exit_ = {
        "schema": "ordinary-worker-exit-v1",
        "binding": copy.deepcopy(binding),
        "owner_sha256": sha(encoded(owner)),
        "exit_code": 0,
        "wait_observed": True,
        "waited_monotonic_ns": "105000000000",
        "ack_sha256": sha(encoded(ack)),
        "error": None,
    }
    return {
        "context": context,
        "source": source,
        "records": {"owner": owner, "request": request, "ack": ack, "exit": exit_},
    }


def validate(packet: dict[str, Any]) -> dict[str, Any]:
    records = {
        key: base64.b64encode(value if isinstance(value, bytes) else encoded(value)).decode()
        for key, value in packet["records"].items()
    }
    return node("proof", context=packet["context"], source=packet["source"], records=records)


def test_default_has_no_context_and_teardown_does_not_touch_services(tmp_path):
    env = environment(tmp_path / "absent")
    env.pop("NEISTRA_ORDINARY_WINDOW")
    assert node("context", environment={}) == {"ok": True, "result": None}
    assert node("teardown", env=env, projects=[]) == {"ok": True, "result": True}
    assert not (tmp_path / "absent").exists()
    assert node("path", data=str(tmp_path), environment={})["result"] == str(
        tmp_path / "qualification/worker-turns.jsonl"
    )


@pytest.mark.parametrize("runner", ["chromium", "mobile-chromium"])
def test_window_paths_are_finite_canonical_and_runner_is_selected(tmp_path, runner):
    store = tmp_path / "store"
    env = environment(store, runner)
    context = node("context", environment=env)
    assert context["ok"] and context["result"]["trace"] == env["NEISTRA_PROPERTY_WORKER_TRACE"]
    config = node("config", env=env)["result"]
    assert config["projects"] == [runner]
    assert config["globalTeardown"] == "./tests/support/ordinary-window-teardown.ts"
    assert config["worker"].endswith(
        ".venv/bin/python -m tests.support.qualification_worker_window"
    )
    assert config["timeout"] == 60_000 and config["retries"] == 0
    assert not store.exists(), "Configuration/discovery must not create a store"
    mismatch = node(
        "teardown",
        env=env,
        projects=[{"name": "mobile-chromium" if runner == "chromium" else "chromium"}],
    )
    assert not mismatch["ok"] and "pairing" in mismatch["error"]


def test_default_keeps_both_original_worker_configuration_paths(tmp_path):
    env = environment(tmp_path / "store")
    env.pop("NEISTRA_ORDINARY_WINDOW")
    env.pop("NEISTRA_PROPERTY_WORKER_TRACE")
    config = node("config", env=env)["result"]
    assert config["projects"] == ["chromium", "mobile-chromium"]
    assert config["globalTeardown"] is None
    assert config["worker"].endswith(".venv/bin/python -m neistra_api.worker")
    env["NEISTRA_PROPERTY_WORKER_TRACE"] = str(tmp_path / "store/qualification/worker-turns.jsonl")
    config = node("config", env=env)["result"]
    assert (
        "tests.support.ligand_property_performance_qualification worker --trace "
        in config["worker"]
    )
    assert config["globalTeardown"] is None


@pytest.mark.parametrize(
    "fault",
    [
        "empty",
        "unknown",
        "traversal",
        "candidate-missing",
        "candidate-wrong",
        "nonce-missing",
        "nonce-wrong",
        "path-wrong",
        "path-default",
        "path-other-runner",
        "relative-store",
        "database-override",
        "store-conflict",
        "staging",
    ],
)
def test_invalid_window_configuration_is_refused_before_services(tmp_path, fault):
    env = environment(tmp_path / "store")
    if fault in {"empty", "unknown", "traversal"}:
        env["NEISTRA_ORDINARY_WINDOW"] = {
            "empty": "",
            "unknown": "firefox",
            "traversal": "../chromium",
        }[fault]
    elif fault == "candidate-missing":
        env.pop("NEISTRA_QUALIFICATION_CANDIDATE")
    elif fault == "candidate-wrong":
        env["NEISTRA_QUALIFICATION_CANDIDATE"] = "f" * 40
    elif fault == "nonce-missing":
        env.pop(NONCE)
    elif fault == "nonce-wrong":
        env[NONCE] = "b" * 63
    elif fault.startswith("path-"):
        env["NEISTRA_PROPERTY_WORKER_TRACE"] = str(
            tmp_path
            / {
                "path-wrong": "arbitrary.jsonl",
                "path-default": "store/qualification/worker-turns.jsonl",
                "path-other-runner": (
                    "store/qualification/ordinary-mobile-chromium/worker-turns.jsonl"
                ),
            }[fault]
        )
    elif fault == "relative-store":
        env["NEISTRA_E2E_DATA_DIR"] = "relative-store"
    elif fault == "database-override":
        env["DATABASE_URL"] = "sqlite:///arbitrary.db"
    elif fault == "store-conflict":
        env["MOLWEAVE_E2E_DATA_DIR"] = str(tmp_path / "other")
    else:
        env["NEISTRA_ENTRY_FILTER_WORKER_STAGING"] = "first-bulk-turn-v1"
    assert not node("context", environment=env)["ok"]
    assert not (tmp_path / "store").exists()


def test_independently_constructed_complete_record_join_is_accepted(tmp_path):
    assert validate(proof(tmp_path)) == {"ok": True, "result": True}


@pytest.mark.parametrize(
    "fault",
    [
        "source",
        "store",
        "nonce",
        "birth",
        "window",
        "candidate",
        "stale-request",
        "wrong-owner",
        "wrong-ack",
        "nonzero-wait",
        "missing-wait",
        "null-wait",
        "late-wait",
        "early-wait",
        "interrupted",
        "extra-key",
        "bool-exit",
        "cap-records",
        "cap-bytes",
        "cap-turns",
        "relaxed-grace",
        "malformed",
        "duplicate-key",
    ],
)
def test_refuses_stale_mismatched_or_incomplete_control_records(tmp_path, fault):
    packet = proof(tmp_path)
    records = packet["records"]
    ack, exit_ = records["ack"], records["exit"]
    if fault in {"source", "store", "nonce", "window", "candidate"}:
        field = {
            "source": "source_digest",
            "store": "data_dir",
            "nonce": "campaign_nonce",
            "window": "window",
            "candidate": "candidate",
        }[fault]
        ack["binding"][field] = "wrong"
    elif fault == "birth":
        ack["binding"]["worker"]["start_ticks"] = "999"
    elif fault == "stale-request":
        ack["request_nonce"] = "f" * 64
    elif fault == "wrong-owner":
        ack["owner_sha256"] = "f" * 64
    elif fault == "wrong-ack":
        exit_["ack_sha256"] = "f" * 64
    elif fault == "nonzero-wait":
        exit_["exit_code"] = 1
    elif fault == "missing-wait":
        exit_.pop("wait_observed")
    elif fault == "null-wait":
        exit_["waited_monotonic_ns"] = None
    elif fault == "late-wait":
        exit_["waited_monotonic_ns"] = "110000000001"
    elif fault == "early-wait":
        exit_["waited_monotonic_ns"] = "99999999999"
    elif fault == "interrupted":
        exit_["error"] = "KeyboardInterrupt"
    elif fault == "extra-key":
        ack["ignored"] = True
    elif fault == "bool-exit":
        exit_["exit_code"] = False
    elif fault.startswith("cap-"):
        field = {
            "cap-records": "trace_records",
            "cap-bytes": "trace_bytes",
            "cap-turns": "boundary_turn",
        }[fault]
        ack[field] = {
            "trace_records": 200_001,
            "trace_bytes": 128 * 1024 * 1024 + 1,
            "boundary_turn": 100_001,
        }[field]
    elif fault == "relaxed-grace":
        records["request"]["deadline_monotonic_ns"] = "111000000000"
    elif fault == "malformed":
        records["ack"] = b'{"incomplete":'
    elif fault == "duplicate-key":
        records["ack"] = encoded(ack).replace(b"{", b'{"schema": "wrong", ', 1)
    assert not validate(packet)["ok"]


@pytest.mark.parametrize(
    "fault",
    [
        "request",
        "ack",
        "exit",
        "incomplete",
        "malformed-owner",
        "symlink-owner",
        "symlink-directory",
        "missing-owner",
        "interrupted",
    ],
)
def test_live_hook_refuses_reused_unsafe_or_interrupted_namespace(tmp_path, fault):
    env = environment(tmp_path / "store")
    directory = Path(env["NEISTRA_PROPERTY_WORKER_TRACE"]).parent
    directory.mkdir(parents=True)
    if fault in {"request", "ack", "exit", "incomplete"}:
        filename = {
            "request": "stop-request.json",
            "ack": "stop-ack.json",
            "exit": "worker-exit.json",
            "incomplete": "worker-turns.jsonl.incomplete.json",
        }[fault]
        (directory / filename).write_bytes(b"preserved existing evidence")
    elif fault == "malformed-owner":
        (directory / "worker-owner.json").write_bytes(b'{"schema":')
    elif fault == "symlink-owner":
        target = tmp_path / "unrelated.json"
        target.write_bytes(b"preserved unrelated bytes")
        (directory / "worker-owner.json").symlink_to(target)
    elif fault == "symlink-directory":
        directory.rmdir()
        target = tmp_path / "other-namespace"
        target.mkdir()
        directory.symlink_to(target, target_is_directory=True)
    result = node("stop", env=env, abort="before" if fault == "interrupted" else None)
    assert not result["ok"]
    if fault in {"request", "ack", "exit", "incomplete"}:
        assert (directory / filename).read_bytes() == b"preserved existing evidence"
    if fault != "request":
        assert not (directory / "stop-request.json").exists()


@contextmanager
def empty_worker(store: Path, runner: str, *, relative_interpreter: bool = False):
    """Only new disposable empty stores; no molecular input or historical store access."""
    from neistra_api import models  # noqa: F401
    from neistra_api.database import Base, create_database_engine

    store.mkdir(exist_ok=True)
    database = store / "neistra.db"
    engine = create_database_engine(f"sqlite:///{database}")
    Base.metadata.create_all(engine)
    engine.dispose()
    env = environment(store, runner)
    directory = Path(env["NEISTRA_PROPERTY_WORKER_TRACE"]).parent
    interpreter = ".venv/bin/python" if relative_interpreter else str(ROOT / ".venv/bin/python")
    process = subprocess.Popen(
        [interpreter, "-m", "tests.support.qualification_worker_window"],
        cwd=ROOT,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    owner = None
    try:
        deadline = time.monotonic() + 8
        trace = directory / "worker-turns.jsonl"
        while time.monotonic() < deadline:
            if (directory / "worker-owner.json").exists():
                owner = json.loads((directory / "worker-owner.json").read_bytes())
            if owner and trace.exists() and b'"event":"turn_end"' in trace.read_bytes():
                break
            assert process.poll() is None, process.communicate()[1].decode()
            time.sleep(0.01)
        else:
            raise AssertionError("New empty ordinary worker did not complete a turn")
        yield process, env, directory, owner
    finally:
        if owner and Path(f"/proc/{owner['binding']['worker']['pid']}").exists():
            # Only a test-owned paused empty child is ever resumed.
            os.kill(owner["binding"]["worker"]["pid"], signal.SIGCONT)
        if process.poll() is None:
            process.terminate()
        process.communicate(timeout=5)


def test_actual_hook_seals_both_windows_and_observes_parent_wait_before_teardown(tmp_path):
    store = tmp_path / "ordinary"
    store.mkdir()
    original = store / "owned-original"
    original.write_bytes(b"new disposable original remains exact")
    births = []
    inode = None
    for runner in ("chromium", "mobile-chromium"):
        with empty_worker(store, runner, relative_interpreter=runner == "mobile-chromium") as (
            process,
            env,
            directory,
            owner,
        ):
            births.append(owner["binding"]["worker"])
            current_inode = (store / "neistra.db").stat().st_ino
            assert inode is None or inode == current_inode
            inode = current_inode
            result = node("teardown", env=env, projects=[{"name": runner}])
            assert result["ok"], result
            process.wait(timeout=2)
            assert process.returncode == 0, process.communicate()
            request = json.loads((directory / "stop-request.json").read_bytes())
            ack = json.loads((directory / "stop-ack.json").read_bytes())
            exit_ = json.loads((directory / "worker-exit.json").read_bytes())
            assert request["request_nonce"] == ack["request_nonce"]
            assert exit_["ack_sha256"] == sha((directory / "stop-ack.json").read_bytes())
            assert exit_["exit_code"] == 0 and exit_["wait_observed"] is True
            assert int(request["requested_monotonic_ns"]) <= int(exit_["waited_monotonic_ns"])
            assert int(exit_["waited_monotonic_ns"]) <= int(request["deadline_monotonic_ns"])
            assert not Path(f"/proc/{owner['binding']['worker']['pid']}").exists()
            assert original.read_bytes() == b"new disposable original remains exact"
    assert births[0] != births[1]


@pytest.mark.parametrize("failure", ["interruption", "deadline", "ack-race"])
def test_actual_wait_cannot_accept_interruption_deadline_or_racing_malformed_ack(tmp_path, failure):
    with empty_worker(tmp_path / "ordinary", "chromium") as (process, env, directory, owner):
        # Suspend only this test's new empty worker so no idle acknowledgement can
        # race the negative control. The hook never signals or cancels that worker.
        os.kill(owner["binding"]["worker"]["pid"], signal.SIGSTOP)
        started = time.monotonic()
        if failure == "ack-race":
            import threading

            def race_ack():
                deadline = time.monotonic() + 5
                while time.monotonic() < deadline:
                    if (directory / "stop-request.json").exists():
                        with (directory / "stop-ack.json").open("xb") as output:
                            output.write(b'{"malformed":')
                        return
                    time.sleep(0.005)
                raise AssertionError("Hook did not publish fresh request")

            racing = threading.Thread(target=race_ack)
            racing.start()
        result = node("stop", env=env, abort="during" if failure == "interruption" else None)
        elapsed = time.monotonic() - started
        assert not result["ok"], result
        assert (directory / "stop-request.json").exists()
        assert not (directory / "worker-exit.json").exists()
        assert process.poll() is None
        if failure == "interruption":
            assert "interrupted" in result["error"] and elapsed < 3
        elif failure == "deadline":
            assert "10-second ownership deadline" in result["error"]
            assert 10 <= elapsed < 12
        else:
            racing.join(timeout=1)
            assert not racing.is_alive() and "SyntaxError" in result["error"]


@pytest.fixture
def tracker_case(tmp_path):
    """Independent terminal metadata only; no process, pipe or molecular store exists."""
    binding = {
        "window": "chromium",
        "candidate": "a" * 40,
        "campaign_nonce": "b" * 64,
        "data_dir": str(tmp_path / "nonexistent-synthetic-store"),
        "database": str(tmp_path / "nonexistent-synthetic-store/neistra.db"),
        "trace": str(
            tmp_path
            / "nonexistent-synthetic-store/qualification/ordinary-chromium/worker-turns.jsonl"
        ),
        "source_digest": "c" * 64,
        "source_count": 1300,
        "supervisor": {
            "pid": 100,
            "start_ticks": "1000",
            "boot_id": "11111111-1111-1111-1111-111111111111",
        },
        "worker": {
            "pid": 101,
            "start_ticks": "1001",
            "boot_id": "11111111-1111-1111-1111-111111111111",
        },
    }
    cleanup = {
        "schema": "ordinary-resource-tracker-cleanup-v1",
        "python_version": "3.12.3",
        "stdlib_source_sha256": "b0099f5e2285fe2462b77c47bbf29220b57c778741a34f386c10c1e9940884c8",
        "worker_birth": copy.deepcopy(binding["worker"]),
        "tracker_birth": {
            "pid": 102,
            "start_ticks": "1002",
            "boot_id": "11111111-1111-1111-1111-111111111111",
        },
        "tracker_ppid": 101,
        "tracker_argv": [
            str(ROOT / ".venv/bin/python"),
            "-c",
            "from multiprocessing.resource_tracker import main;main(7)",
        ],
        "pipe": {"device": 0, "inode": 500, "write_fd": 8, "read_fd": 7},
        "eof_monotonic_ns": "100000000002",
        "waited_monotonic_ns": "100000000003",
        "wait_status": 0,
        "exit_code": 0,
        "normal_eof": True,
        "actual_waitpid": True,
    }
    return {
        "binding": binding,
        "terminal": {"event": "worker_stopped", "resource_tracker_cleanup": cleanup},
        "clocks": {
            "request_ns": "100000000000",
            "completed_idle_ns": "100000000001",
            "terminal_ns": "100000000004",
            "parent_wait_ns": "100000000005",
            "deadline_ns": "110000000000",
        },
    }


def test_resource_tracker_absent_terminal_extension_preserves_empty_worker_contract(tracker_case):
    tracker_case["terminal"].pop("resource_tracker_cleanup")
    assert node("tracker", **tracker_case) == {"ok": True, "result": True}


def test_resource_tracker_accepts_source_pinned_normal_eof_parent_reap(tracker_case):
    assert node("tracker", **tracker_case) == {"ok": True, "result": True}
    # Boundary equality is permitted by the original non-strict clock ordering.
    tracker_case["terminal"]["resource_tracker_cleanup"]["eof_monotonic_ns"] = "100000000001"
    tracker_case["terminal"]["resource_tracker_cleanup"]["waited_monotonic_ns"] = "100000000001"
    assert node("tracker", **tracker_case) == {"ok": True, "result": True}


@pytest.mark.parametrize(
    "fault",
    [
        "null",
        "missing-schema",
        "extra-field",
        "schema",
        "python",
        "stdlib",
        "worker-birth",
        "tracker-pid-one",
        "tracker-pid-boolean",
        "tracker-is-worker",
        "tracker-is-supervisor",
        "old-birth",
        "malformed-birth",
        "wrong-boot",
        "extra-birth-field",
        "wrong-parent",
        "boolean-parent",
        "extra-pipe-field",
        "zero-inode",
        "negative-device",
        "boolean-device",
        "boolean-inode",
        "negative-fd",
        "boolean-fd",
        "same-fds",
        "wrong-interpreter",
        "relative-interpreter",
        "wrong-command",
        "extra-argv",
        "boolean-wait-status",
        "nonzero-wait-status",
        "boolean-exit",
        "nonzero-exit",
        "interrupted-eof",
        "unwaited",
        "zero-clock",
        "leading-zero-clock",
        "numeric-clock",
        "missing-clock",
        "null-clock",
        "eof-before-idle",
        "wait-before-eof",
        "terminal-before-wait",
        "parent-before-terminal",
        "parent-after-deadline",
        "idle-before-request",
        "extended-deadline",
        "nonterminal",
    ],
)
def test_resource_tracker_refuses_forged_identity_pipe_wait_or_outer_timing(tracker_case, fault):
    terminal = tracker_case["terminal"]
    cleanup = terminal["resource_tracker_cleanup"]
    if fault == "null":
        terminal["resource_tracker_cleanup"] = None
    elif fault == "missing-schema":
        cleanup.pop("schema")
    elif fault == "extra-field":
        cleanup["ignored"] = True
    elif fault in {"schema", "python", "stdlib"}:
        cleanup[
            {"schema": "schema", "python": "python_version", "stdlib": "stdlib_source_sha256"}[
                fault
            ]
        ] = "wrong"
    elif fault == "worker-birth":
        cleanup["worker_birth"]["start_ticks"] = "999"
    elif fault in {
        "tracker-pid-one",
        "tracker-pid-boolean",
        "tracker-is-worker",
        "tracker-is-supervisor",
    }:
        cleanup["tracker_birth"]["pid"] = {
            "tracker-pid-one": 1,
            "tracker-pid-boolean": True,
            "tracker-is-worker": 101,
            "tracker-is-supervisor": 100,
        }[fault]
    elif fault == "old-birth":
        cleanup["tracker_birth"]["start_ticks"] = "1000"
    elif fault == "malformed-birth":
        cleanup["tracker_birth"]["start_ticks"] = "01002"
    elif fault == "wrong-boot":
        cleanup["tracker_birth"]["boot_id"] = "22222222-2222-2222-2222-222222222222"
    elif fault == "extra-birth-field":
        cleanup["tracker_birth"]["state"] = "S"
    elif fault == "wrong-parent":
        cleanup["tracker_ppid"] = 100
    elif fault == "boolean-parent":
        cleanup["tracker_ppid"] = True
    elif fault == "extra-pipe-field":
        cleanup["pipe"]["other"] = 9
    elif fault in {
        "zero-inode",
        "negative-device",
        "boolean-device",
        "boolean-inode",
        "negative-fd",
        "boolean-fd",
        "same-fds",
    }:
        field, value = {
            "zero-inode": ("inode", 0),
            "negative-device": ("device", -1),
            "boolean-device": ("device", False),
            "boolean-inode": ("inode", True),
            "negative-fd": ("read_fd", -1),
            "boolean-fd": ("write_fd", True),
            "same-fds": ("write_fd", 7),
        }[fault]
        cleanup["pipe"][field] = value
    elif fault == "wrong-interpreter":
        cleanup["tracker_argv"][0] = "/usr/bin/python3"
    elif fault == "relative-interpreter":
        cleanup["tracker_argv"][0] = ".venv/bin/python"
    elif fault == "wrong-command":
        cleanup["tracker_argv"][2] = "from multiprocessing.resource_tracker import main;main(8)"
    elif fault == "extra-argv":
        cleanup["tracker_argv"].append("ignored")
    elif fault in {"boolean-wait-status", "nonzero-wait-status", "boolean-exit", "nonzero-exit"}:
        field, value = {
            "boolean-wait-status": ("wait_status", False),
            "nonzero-wait-status": ("wait_status", 9),
            "boolean-exit": ("exit_code", False),
            "nonzero-exit": ("exit_code", 1),
        }[fault]
        cleanup[field] = value
    elif fault == "interrupted-eof":
        cleanup["normal_eof"] = False
    elif fault == "unwaited":
        cleanup["actual_waitpid"] = False
    elif fault in {"zero-clock", "leading-zero-clock", "numeric-clock", "null-clock"}:
        cleanup["eof_monotonic_ns"] = {
            "zero-clock": "0",
            "leading-zero-clock": "0100000000002",
            "numeric-clock": 100000000002,
            "null-clock": None,
        }[fault]
    elif fault == "missing-clock":
        cleanup.pop("waited_monotonic_ns")
    elif fault == "eof-before-idle":
        cleanup["eof_monotonic_ns"] = "100000000000"
    elif fault == "wait-before-eof":
        cleanup["waited_monotonic_ns"] = "100000000001"
    elif fault == "terminal-before-wait":
        tracker_case["clocks"]["terminal_ns"] = "100000000002"
    elif fault == "parent-before-terminal":
        tracker_case["clocks"]["parent_wait_ns"] = "100000000003"
    elif fault == "parent-after-deadline":
        tracker_case["clocks"]["parent_wait_ns"] = "110000000001"
    elif fault == "idle-before-request":
        tracker_case["clocks"]["completed_idle_ns"] = "99999999999"
    elif fault == "extended-deadline":
        tracker_case["clocks"]["deadline_ns"] = "110000000001"
    elif fault == "nonterminal":
        terminal["event"] = "turn_end"
    assert not node("tracker", **tracker_case)["ok"]


def test_resource_tracker_semantics_refuse_even_after_outer_seal_hashes_are_rebound(
    tmp_path, tracker_case
):
    packet = proof(tmp_path)
    tracker_case["binding"] = copy.deepcopy(packet["records"]["owner"]["binding"])
    cleanup = tracker_case["terminal"]["resource_tracker_cleanup"]
    cleanup["worker_birth"] = copy.deepcopy(tracker_case["binding"]["worker"])
    cleanup["tracker_birth"]["boot_id"] = tracker_case["binding"]["worker"]["boot_id"]
    cleanup["actual_waitpid"] = False
    trace = encoded(tracker_case["terminal"])
    packet["records"]["ack"].update(trace_bytes=len(trace), trace_sha256=sha(trace))
    packet["records"]["exit"]["ack_sha256"] = sha(encoded(packet["records"]["ack"]))
    assert validate(packet)["ok"], "Outer hash joins alone do not establish cleanup semantics"
    assert not node("tracker", **tracker_case)["ok"]
