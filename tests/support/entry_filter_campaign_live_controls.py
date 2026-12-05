"""Live component controls for campaign process cleanup and raw-byte custody.

Run only when the release coordinator permits extra processes. This does not run
the browser, science, capacity qualification or the production CLI signal handler.
The .db/-wal/-shm files below are labelled raw bytes, not SQLite databases. No SQL
is executed. Actual outer tool completion must be retained by the caller.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import secrets
import signal
import subprocess
import sys
import time
from dataclasses import asdict
from pathlib import Path
from typing import Any, BinaryIO

from tests.support import entry_filter_campaign as campaign

Json = dict[str, Any]
MODULE = "tests.support.entry_filter_campaign_live_controls"
LIFETIME_SECONDS = 180
WAIT_SECONDS = 45
CASES = ("normal-zero", "nonzero", "missing-executable", "driver-sigterm", "marker-only")
SOURCE_NAMES = (
    "tests/support/entry_filter_campaign.py",
    "tests/support/entry_filter_campaign_live_controls.py",
    "tests/unit/test_entry_filter_campaign_live_controls.py",
)
ENVIRONMENT_KEYS = {"PATH", "LANG", "LC_ALL", "LC_CTYPE", "TZ", "HOME", "USER", "LOGNAME"}


def clean_environment() -> dict[str, str]:
    """Do not write inherited credentials or unrelated resource paths to evidence."""
    return {
        key: value
        for key, value in os.environ.items()
        if key in ENVIRONMENT_KEYS
    }


def identity_key(item: campaign.ProcessIdentity) -> tuple[int, int, int, str]:
    return item.uid, item.session, item.start_ticks, item.command_sha256


def observe_identity(pid: int) -> campaign.ProcessIdentity:
    item = campaign.process_identity(pid)
    campaign.require(item is not None and item.state not in {"Z", "X", "x"}, "Child is not live")
    if item is None:
        raise campaign.Refusal("Missing child identity")
    campaign.require(item.uid == os.getuid(), "Child UID differs")
    return item


def observe_started_identity(
    process: subprocess.Popen[bytes], argv: list[str],
) -> campaign.ProcessIdentity:
    """Grant a direct child's pin only after its intended command is stable."""
    captured = tuple(argv)
    campaign.require(
        bool(captured) and all(type(value) is str and "\0" not in value for value in captured)
        and bool(captured[0]), "Invalid harness child argv",
    )
    expected = hashlib.sha256(
        b"\0".join(os.fsencode(value) for value in captured) + b"\0",
    ).hexdigest()
    empty = hashlib.sha256(b"").hexdigest()
    deadline = time.monotonic() + WAIT_SECONDS
    birth: tuple[int, int, int, int, int] | None = None
    expected_seen = False
    while True:
        campaign.require(time.monotonic() < deadline, "Harness child startup identity timed out")
        campaign.require(process.poll() is None, "Harness child exited during startup identity")
        current = observe_identity(process.pid)
        campaign.require(
            current.pid == process.pid and current.uid == os.getuid()
            and current.ppid == os.getpid() and current.session == process.pid
            and current.start_ticks > 0, "Harness child startup ownership differs",
        )
        observed = (current.pid, current.uid, current.ppid, current.session, current.start_ticks)
        if birth is None:
            birth = observed
        campaign.require(observed == birth, "Harness child startup birth identity changed")
        campaign.require(process.poll() is None, "Harness child exited during startup identity")
        campaign.require(time.monotonic() < deadline, "Harness child startup identity timed out")
        if expected_seen:
            campaign.require(
                current.command_sha256 == expected,
                "Harness child startup command changed after expected observation",
            )
            return current
        if current.command_sha256 == expected:
            expected_seen = True
            continue
        campaign.require(
            current.command_sha256 == empty, "Unexpected harness child startup command",
        )
        time.sleep(0.02)


def unchanged_live(pin: campaign.ProcessIdentity) -> bool:
    current = campaign.process_identity(pin.pid)
    return bool(
        current is not None
        and current.state not in {"Z", "X", "x"}
        and identity_key(current) == identity_key(pin)
    )


def signal_exact(pin: campaign.ProcessIdentity, sig: signal.Signals) -> Json:
    """Signal one harness-created process only after rechecking its observed pin."""
    campaign.require(pin.uid == os.getuid(), "Cannot signal a foreign UID")
    descriptor = os.pidfd_open(pin.pid)
    try:
        campaign.require(unchanged_live(pin), "Harness child identity changed before signal")
        signal.pidfd_send_signal(descriptor, sig)
    finally:
        os.close(descriptor)
    return {"identity": asdict(pin), "signal": int(sig), "recorded_utc": campaign.now()}


def wait_file(path: Path, process: subprocess.Popen[bytes] | None = None) -> Json:
    deadline = time.monotonic() + WAIT_SECONDS
    while time.monotonic() < deadline:
        if path.exists():
            try:
                value = json.loads(path.read_bytes())
            except json.JSONDecodeError:
                # Existing campaign.save creates the path before writing JSON.
                # A visible partial write grants neither completion nor a new
                # deadline; the child must remain live while we await its body.
                pass
            else:
                if not isinstance(value, dict):
                    raise campaign.Refusal("Handshake must be an object")
                return value
        campaign.require(
            process is None or process.poll() is None, f"Child exited before {path.name}",
        )
        time.sleep(0.02)
    raise campaign.Refusal(f"Handshake timed out: {path.name}")


def release(path: Path) -> None:
    with path.open("xb") as handle:
        handle.write(b"release\n")
        handle.flush()
        os.fsync(handle.fileno())


def source_hashes(root: Path) -> Json:
    return {name: campaign.fingerprint(campaign.safe_path(root / name)) for name in SOURCE_NAMES}


def command(mode: str, directory: Path, *extra: str) -> list[str]:
    return [
        sys.executable, "-B", "-m", MODULE, "--internal", mode,
        "--directory", str(directory), *extra,
    ]


class OwnedChild:
    """One directly spawned harness child with independent logs and bounded cleanup."""

    def __init__(
        self, argv: list[str], root: Path, directory: Path, environment: dict[str, str],
    ) -> None:
        self.directory = directory
        self.stdout: BinaryIO = (directory / "stdout.log").open("xb")
        self.stderr: BinaryIO = (directory / "stderr.log").open("xb")
        self.process: subprocess.Popen[bytes] | None = None
        self.pin: campaign.ProcessIdentity | None = None
        self.actions: list[Json] = []
        self.errors: list[str] = []
        self.argv = list(argv)
        try:
            self.process = subprocess.Popen(
                self.argv, cwd=root, env=environment, stdout=self.stdout, stderr=self.stderr,
                start_new_session=True,
            )
            self.pin = observe_started_identity(self.process, self.argv)
            campaign.require(self.pin.session == self.process.pid, "Harness child session differs")
            campaign.save(
                directory / "running.json", {"argv": self.argv, "process": asdict(self.pin)},
            )
        except BaseException as exception:
            failure: Json = {
                "error": f"{type(exception).__name__}: {exception}",
                "unobserved_child_signalling_permitted": False,
                "limitation": "Finite fixture lifetimes; missing identity denies signals",
            }
            try:
                failure["shutdown"] = self.close()
            except BaseException as cleanup_exception:
                failure["cleanup_error"] = (
                    f"{type(cleanup_exception).__name__}: {cleanup_exception}"
                )
            try:
                campaign.save(directory / "constructor-failure.json", failure)
            except BaseException as receipt_exception:
                exception.add_note(f"Could not retain constructor failure: {receipt_exception}")
            raise

    def close(self) -> Json:
        if self.process is not None:
            try:
                if self.process.poll() is None:
                    campaign.require(
                        self.pin is not None, "No observed identity for harness cleanup",
                    )
                    if self.pin is not None:
                        self.actions.append(signal_exact(self.pin, signal.SIGTERM))
                    try:
                        self.process.wait(timeout=3)
                    except subprocess.TimeoutExpired:
                        if self.pin is not None:
                            self.actions.append(signal_exact(self.pin, signal.SIGKILL))
                        self.process.wait(timeout=3)
            except (OSError, campaign.Refusal, subprocess.TimeoutExpired) as exception:
                self.errors.append(f"{type(exception).__name__}: {exception}")
        for handle in (self.stdout, self.stderr):
            if not handle.closed:
                handle.flush()
                os.fsync(handle.fileno())
                handle.close()
        return {
            "argv": self.argv,
            "identity": asdict(self.pin) if self.pin is not None else None,
            "actual_popen_exit_code": self.process.poll() if self.process is not None else None,
            "termination_actions": self.actions,
            "cleanup_errors": self.errors,
            "logs": {
                name: campaign.fingerprint(self.directory / name)
                for name in ("stdout.log", "stderr.log")
            },
        }


def holder(directory: Path, label: str) -> int:
    """An actual bounded process retaining an FD until released or signalled."""
    original = directory / "store" / "raw-fixture.db"
    with original.open("rb"):
        campaign.save(directory / f"{label}-ready.json", {
            "process": asdict(observe_identity(os.getpid())),
        })
        deadline = time.monotonic() + LIFETIME_SECONDS
        while time.monotonic() < deadline:
            if (directory / f"{label}-release").exists():
                return 0
            time.sleep(0.05)
    return 89


def payload(root: Path, directory: Path, kind: str) -> int:
    """Leave real same-session and detached descendants for campaign cleanup."""
    processes: list[subprocess.Popen[bytes]] = []
    pins: list[campaign.ProcessIdentity] = []
    try:
        for label, detached in (("same-session", False), ("detached", True)):
            process = subprocess.Popen(
                command("holder", directory, "--label", label), cwd=root,
                env=dict(os.environ), start_new_session=detached,
            )
            processes.append(process)
            wait_file(directory / f"{label}-ready.json", process)
            pin = observe_identity(process.pid)
            campaign.require(
                pin.session == (process.pid if detached else os.getsid(0)),
                "Fixture descendant session differs",
            )
            pins.append(pin)
        campaign.save(directory / "payload-ready.json", {
            "descendants": [asdict(pin) for pin in pins],
        })
        deadline = time.monotonic() + LIFETIME_SECONDS
        while time.monotonic() < deadline:
            if (directory / "payload-release").exists():
                # This intentional path does not clean children: the coordinator
                # must discover and retire both ownership kinds after wrapper exit.
                return 7 if kind == "nonzero" else 0
            time.sleep(0.05)
        raise campaign.Refusal("Payload exceeded its bounded lifetime")
    except BaseException:
        for pin in pins:
            if unchanged_live(pin):
                signal_exact(pin, signal.SIGTERM)
        raise


def driver(root: Path, directory: Path, kind: str) -> int:
    """Exercise launch under a component-owned handler, not production main()."""
    controlled = json.loads((directory / "launch-environment.json").read_bytes())
    campaign.require(
        isinstance(controlled, dict)
        and set(controlled) == {campaign.NONCE_VARIABLE, campaign.DATA_VARIABLE}
        and all(isinstance(value, str) for value in controlled.values()),
        "Only explicit campaign ownership fields may be forwarded",
    )
    environment = {**clean_environment(), **controlled}
    campaign.ownership_parameters(environment)
    children: list[campaign.ProcessIdentity] = []
    execution_dir = directory / "launch"
    campaign.fresh_directory(execution_dir)
    argv = (
        [str(directory / "deliberately-missing-executable")]
        if kind == "missing-executable"
        else command("payload", directory, "--case", kind)
    )
    previous = signal.getsignal(signal.SIGTERM)

    def interrupted(_signum: int, _frame: object) -> None:
        raise KeyboardInterrupt("Live component driver received SIGTERM")

    signal.signal(signal.SIGTERM, interrupted)
    try:
        campaign.save(directory / "driver-ready.json", {
            "process": asdict(observe_identity(os.getpid())),
        })
        deadline = time.monotonic() + WAIT_SECONDS
        while not (directory / "driver-start").exists():
            campaign.require(time.monotonic() < deadline, "Driver start handshake timed out")
            time.sleep(0.02)
        result = campaign.launch(argv, root, environment, execution_dir, WAIT_SECONDS, children)
        campaign.save(directory / "driver-result.json", {
            "launch_result": result, "children": [asdict(item) for item in children],
            "scope": "Component-owned SIGTERM handler; production CLI handler not exercised",
        })
    finally:
        signal.signal(signal.SIGTERM, previous)
    return 0


def fixture_store(directory: Path) -> Json:
    store = directory / "store"
    campaign.fresh_directory(store)
    for name, body in (
        ("raw-fixture.db", b"NOT SQLITE: live lifecycle primary raw bytes\n"),
        ("raw-fixture.db-wal", b"NOT SQLITE: deterministic raw WAL fixture\x00\x01\n"),
        ("raw-fixture.db-shm", b"NOT SQLITE: deterministic raw SHM fixture\x02\x03\n"),
    ):
        with (store / name).open("xb") as handle:
            handle.write(body)
            handle.flush()
            os.fsync(handle.fileno())
    return {str(path.name): campaign.fingerprint(path) for path in campaign.database_files(store)}


def assert_launch_result(kind: str, result: Json) -> None:
    code = result["exit_code"]
    if kind == "missing-executable":
        campaign.require(
            code is None and "FileNotFoundError" in (result["error"] or ""),
            "Start failure not observed",
        )
        campaign.require(
            "process" not in result and not result["known_campaign_processes"],
            "Unstarted process received an identity",
        )
        campaign.require("process_start_boundary" in result, "Unobserved start boundary missing")
        return
    if kind == "driver-sigterm":
        campaign.require(
            code is None and result["interrupted"] is True,
            "Driver interruption was not retained",
        )
        campaign.require(
            "KeyboardInterrupt" in (result["error"] or ""), "Interruption error missing",
        )
    else:
        campaign.require(
            type(code) is int and code == (7 if kind == "nonzero" else 0),
            "Actual launch exit differs",
        )
        campaign.require(
            result["error"] is None and not result["interrupted"], "Unexpected launch failure",
        )
    kinds = {
        row["ownership"]["kind"] for row in result["termination_actions"]
        if row["outcome"] == "signal-sent"
    }
    campaign.require(
        kinds == {"launch-session", "exact-campaign-environment"},
        "Both real cleanup ownership kinds required",
    )


def retain_after_closure(
    directory: Path, children: list[campaign.ProcessIdentity],
    lineage: list[campaign.ProcessIdentity], unrelated: Json | None,
) -> Json:
    before = campaign.inspect_closure([directory], (), children, lineage, unrelated)
    campaign.save(directory / "closure-before-copy.json", before)
    raw = campaign.retain_raw(directory / "store", directory / "closed-raw")
    campaign.save(directory / "raw-copy.json", raw)
    after = campaign.inspect_closure([directory], (), children, lineage, unrelated)
    campaign.save(directory / "closure-after-copy.json", after)
    campaign.require(
        len(raw["files"]) == 3 and not raw["no_database_files_present"],
        "Raw fixture custody incomplete",
    )
    return {"before": before, "raw": raw, "after": after}


def run_case(
    root: Path, directory: Path, kind: str, unrelated: Json | None,
    sentinel: campaign.ProcessIdentity,
) -> Json:
    campaign.fresh_directory(directory)
    original = fixture_store(directory)
    environment = {
        **clean_environment(), campaign.NONCE_VARIABLE: secrets.token_hex(32),
        campaign.DATA_VARIABLE: str(directory / "store"),
    }
    campaign.save(directory / "launch-environment.json", {
        name: environment[name] for name in (campaign.NONCE_VARIABLE, campaign.DATA_VARIABLE)
    })
    lineage = campaign.coordinator_lineage()
    campaign.save(directory / "preflight.json", campaign.inspect_closure(
        [directory], (), [], lineage, unrelated,
    ))
    children: list[campaign.ProcessIdentity] = []
    record: Json = {"kind": kind, "pass": False, "original_raw_fixture": original, "errors": []}
    child: OwnedChild | None = None
    boundary = campaign.LaunchBoundary(None, os.getuid(), None, int(
        time.clock_gettime(time.CLOCK_BOOTTIME) * os.sysconf("SC_CLK_TCK"),
    ))
    fallback_actions: list[Json] = []
    try:
        child_dir = directory / "driver"
        campaign.fresh_directory(child_dir)
        child = OwnedChild(
            command("driver", directory, "--case", kind), root, child_dir, clean_environment(),
        )
        if child.process is None or child.pin is None:
            raise campaign.Refusal("Driver process missing")
        wait_file(directory / "driver-ready.json", child.process)
        campaign.require(unchanged_live(child.pin), "Driver changed before start handshake")
        release(directory / "driver-start")
        if kind != "missing-executable":
            ready = wait_file(directory / "payload-ready.json", child.process)
            running = wait_file(directory / "launch" / "running.json", child.process)
            for row in [running["process"], *ready["descendants"]]:
                pin = campaign.ProcessIdentity(**row)
                campaign.require(unchanged_live(pin), "READY process identity differs")
                children.append(pin)
            campaign.save(directory / "live-payload-observation.json", {
                "children": [asdict(item) for item in children],
            })
            if kind == "driver-sigterm":
                campaign.save(
                    directory / "delivered-sigterm.json", signal_exact(child.pin, signal.SIGTERM),
                )
            else:
                release(directory / "payload-release")
        child.process.wait(timeout=WAIT_SECONDS)
        actual = wait_file(directory / "driver-result.json")
        campaign.require(child.process.returncode == 0, "Driver failed to retain launch outcome")
        assert_launch_result(kind, actual["launch_result"])
        children = [campaign.ProcessIdentity(**row) for row in actual["children"]]
        record["driver"] = child.close()
        record["launch_result"] = actual["launch_result"]
        campaign.require(not record["driver"]["cleanup_errors"], "Driver cleanup failed")
        campaign.require(unchanged_live(sentinel), "Unrelated sentinel changed or exited")
        record["custody"] = retain_after_closure(directory, children, lineage, unrelated)
        campaign.require(original == {
            path.name: campaign.fingerprint(path)
            for path in campaign.database_files(directory / "store")
        }, "Original raw bytes changed")
        record["sentinel_unchanged"] = asdict(observe_identity(sentinel.pid))
        record["pass"] = True
    except BaseException as exception:
        record["errors"].append(f"{type(exception).__name__}: {exception}")
    finally:
        if child is not None:
            record["driver_final"] = child.close()
            if record["driver_final"]["cleanup_errors"]:
                record["pass"] = False
        try:
            campaign.terminate_owned_processes(
                boundary, environment, children, fallback_actions,
                grace_seconds=2, kill_seconds=2,
            )
        except (OSError, campaign.Refusal) as exception:
            record["errors"].append(f"Fallback cleanup {type(exception).__name__}: {exception}")
            record["pass"] = False
        record["fallback_actions"] = fallback_actions
        record["finished_utc"] = campaign.now()
        campaign.save(directory / "case.json", record)
    return record


def marker_case(
    root: Path, directory: Path, unrelated: Json | None, sentinel: campaign.ProcessIdentity,
) -> Json:
    campaign.fresh_directory(directory)
    original = fixture_store(directory)
    lineage = campaign.coordinator_lineage()
    record: Json = {"kind": "marker-only", "pass": False, "errors": []}
    child: OwnedChild | None = None
    try:
        campaign.save(directory / "preflight.json", campaign.inspect_closure(
            [directory], (), [], lineage, unrelated,
        ))
        launch_dir = directory / "holder"
        campaign.fresh_directory(launch_dir)
        boundary = campaign.LaunchBoundary(None, os.getuid(), None, int(
            time.clock_gettime(time.CLOCK_BOOTTIME) * os.sysconf("SC_CLK_TCK"),
        ))
        environment = {
            **clean_environment(), campaign.NONCE_VARIABLE: secrets.token_hex(32),
            campaign.DATA_VARIABLE: str(directory / "store"),
        }
        campaign.save(directory / "launch-environment.json", {
            name: environment[name] for name in (campaign.NONCE_VARIABLE, campaign.DATA_VARIABLE)
        })
        child = OwnedChild(
            command("holder", directory, "--label", "marker-only"), root, launch_dir,
            clean_environment(),
        )
        if child.process is None or child.pin is None:
            raise campaign.Refusal("Marker holder missing")
        wait_file(directory / "marker-only-ready.json", child.process)
        campaign.require(not campaign.environment_owns_process(
            child.pin.pid, environment[campaign.NONCE_VARIABLE],
            environment[campaign.DATA_VARIABLE],
        ), "Marker unexpectedly has campaign environment authority")
        actions: list[Json] = []
        campaign.terminate_owned_processes(
            boundary, environment, [], actions, grace_seconds=1, kill_seconds=1,
        )
        campaign.require(
            not actions and unchanged_live(child.pin),
            "Marker-only process was signalled or changed",
        )
        record["campaign_termination_actions"] = actions
        record["marker_after_campaign_cleanup"] = asdict(observe_identity(child.pin.pid))
        try:
            retain_after_closure(directory, [], lineage, unrelated)
        except campaign.Refusal as exception:
            campaign.require(
                "Active campaign owners" in str(exception) and str(child.pin.pid) in str(exception),
                "Closure failed for an unrelated reason",
            )
            record["expected_closure_refusal"] = str(exception)
        else:
            raise campaign.Refusal("Marker-only holder did not block raw retention")
        campaign.require(
            not (directory / "closed-raw").exists(), "Raw destination created before closure",
        )
        campaign.require(unchanged_live(sentinel), "Sentinel changed during refusal")
        record["independent_marker_shutdown"] = child.close()
        campaign.require(
            not record["independent_marker_shutdown"]["cleanup_errors"], "Marker shutdown failed",
        )
        record["custody"] = retain_after_closure(directory, [], lineage, unrelated)
        campaign.require(original == {
            path.name: campaign.fingerprint(path)
            for path in campaign.database_files(directory / "store")
        }, "Original marker-case raw bytes changed")
        record["sentinel_unchanged"] = asdict(observe_identity(sentinel.pid))
        record["pass"] = True
    except BaseException as exception:
        record["errors"].append(f"{type(exception).__name__}: {exception}")
    finally:
        if child is not None:
            record["marker_final"] = child.close()
            if record["marker_final"]["cleanup_errors"]:
                record["pass"] = False
        record["finished_utc"] = campaign.now()
        campaign.save(directory / "case.json", record)
    return record


def run(root: Path, output: Path, proof_reference: Json | None) -> int:
    root = campaign.safe_path(root)
    campaign.require(
        hasattr(os, "pidfd_open") and hasattr(signal, "pidfd_send_signal"),
        "Linux pidfd signals required",
    )
    campaign.fresh_directory(output)
    started = campaign.now()
    before: Json | None = None
    record: Json = {
        "started_utc": started, "cases": [], "pass": False, "errors": [],
        "scope": "Live campaign component lifecycle and deterministic raw-byte custody only",
        "not_covered": [
            "Browser execution", "Scientific computation", "Capacity or latency",
            "Production CLI signal handler", "Actual outer tool completion",
        ],
    }
    # Its arguments, environment and FDs contain no campaign output/store marker.
    sentinel_dir = output.parent / f"entry-filter-unrelated-sentinel-{secrets.token_hex(16)}"
    sentinel: OwnedChild | None = None
    try:
        unrelated = campaign.load_unrelated_proof(proof_reference, started)
        before = source_hashes(root)
        campaign.save(output / "source-before.json", before)
        campaign.fresh_directory(sentinel_dir)
        fixture_store(sentinel_dir)
        sentinel = OwnedChild(
            command("holder", sentinel_dir, "--label", "sentinel"), root, sentinel_dir,
            clean_environment(),
        )
        if sentinel.process is None or sentinel.pin is None:
            raise campaign.Refusal("Sentinel missing")
        wait_file(sentinel_dir / "sentinel-ready.json", sentinel.process)
        record["sentinel_initial"] = asdict(sentinel.pin)
        record["sentinel_directory"] = str(sentinel_dir)
        for kind in CASES:
            case = (
                marker_case(root, output / kind, unrelated, sentinel.pin)
                if kind == "marker-only"
                else run_case(root, output / kind, kind, unrelated, sentinel.pin)
            )
            record["cases"].append(case)
            campaign.require(case["pass"], f"Component case failed: {kind}")
        campaign.require(
            unchanged_live(sentinel.pin), "Sentinel did not survive complete experiment",
        )
        record["pass"] = True
    except BaseException as exception:
        record["errors"].append(f"{type(exception).__name__}: {exception}")
    finally:
        if sentinel is not None:
            record["sentinel_shutdown"] = sentinel.close()
            campaign.save(sentinel_dir / "shutdown.json", record["sentinel_shutdown"])
            if record["sentinel_shutdown"]["cleanup_errors"]:
                record["pass"] = False
        try:
            after = source_hashes(root)
            campaign.save(output / "source-after.json", after)
            record["source_unchanged"] = before is not None and before == after
        except (OSError, campaign.Refusal) as exception:
            record["source_unchanged"] = False
            record["errors"].append(f"Source capture {type(exception).__name__}: {exception}")
        record["pass"] = bool(
            record["pass"] and record["source_unchanged"]
            and len(record["cases"]) == len(CASES)
        )
        record["finished_utc"] = campaign.now()
        campaign.save(output / "execution.json", record)
    return 0 if record["pass"] else 2


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument("--output", type=Path)
    parser.add_argument("--unrelated-proof", type=Path)
    parser.add_argument("--unrelated-proof-sha256")
    parser.add_argument("--internal", choices=("holder", "payload", "driver"))
    parser.add_argument("--directory", type=Path)
    parser.add_argument("--case", choices=CASES)
    parser.add_argument("--label", choices=("same-session", "detached", "sentinel", "marker-only"))
    args = parser.parse_args()
    if args.internal:
        campaign.require(args.directory is not None, "Internal fixture directory required")
        if args.internal == "holder":
            campaign.require(args.label is not None, "Holder label required")
            code = holder(args.directory, args.label)
        else:
            campaign.require(args.case in CASES[:-1], "Component case required")
            operation = payload if args.internal == "payload" else driver
            code = operation(args.root, args.directory, args.case)
    else:
        campaign.require(args.output is not None, "Never-used absolute output required")
        campaign.require(
            bool(args.unrelated_proof) == bool(args.unrelated_proof_sha256),
            "Proof path and hash must be supplied together",
        )
        proof = (
            {"path": str(args.unrelated_proof), "sha256": args.unrelated_proof_sha256}
            if args.unrelated_proof else None
        )
        code = run(args.root, args.output, proof)
    raise SystemExit(code)


if __name__ == "__main__":
    main()
