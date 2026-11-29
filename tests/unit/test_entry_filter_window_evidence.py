"""Fresh synthetic historical window, continuity and chronology refusal controls."""

from __future__ import annotations

import copy
import gzip
import hashlib
import json
import os
import runpy
import signal
import stat
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "docs/assets/entry-filters"
CANDIDATE = "b" * 40
CRITICAL = (
    "tests/support/qualification_worker_window.py",
    "tests/support/ordinary-window-teardown.ts",
    "tests/support/ligand_property_performance_qualification.py",
    "playwright.config.ts",
)


def module():
    return runpy.run_path(str(ASSETS / "browser-campaign.py.txt"))


def encoded(value):
    return (json.dumps(value, sort_keys=True, allow_nan=False) + "\n").encode()


def digest(body):
    return hashlib.sha256(body).hexdigest()


def compact_digest(value):
    return digest(json.dumps(value, sort_keys=True, separators=(",", ":")).encode())


@pytest.fixture
def window(tmp_path):
    tools = module()
    root = tmp_path / "synthetic-repository"
    root.mkdir()
    data = tmp_path / "new-disposable-ordinary-store"
    directory = data / "qualification/ordinary-chromium"
    directory.mkdir(parents=True)
    trace = directory / "worker-turns.jsonl"
    spec = tools["campaigns"](root, "synthetic-historical-guards")[2]
    spec["environment"]["NEISTRA_E2E_DATA_DIR"] = str(data)
    spec["environment"]["NEISTRA_PROPERTY_WORKER_TRACE"] = str(trace)
    source = {name: "a" * 64 for name in CRITICAL}
    source["synthetic-other-qualified-source.py"] = "c" * 64
    inventory = dict(source)
    binding = {
        "window": "chromium",
        "candidate": CANDIDATE,
        "campaign_nonce": "d" * 64,
        "data_dir": str(data),
        "database": str(data / "neistra.db"),
        "trace": str(trace),
        "source_digest": compact_digest(inventory),
        "source_count": len(inventory),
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
    owner = {
        "schema": "ordinary-worker-owner-v1",
        "binding": copy.deepcopy(binding),
        "command": [
            str(root / ".venv/bin/python"),
            "-m",
            "tests.support.ligand_property_performance_qualification",
            "worker",
            "--trace",
            str(trace),
        ],
    }
    request = {
        "schema": "ordinary-worker-stop-request-v1",
        "binding": copy.deepcopy(binding),
        "owner_sha256": "",
        "request_nonce": "e" * 64,
        "requested_monotonic_ns": "100000000000",
        "deadline_monotonic_ns": "110000000000",
    }
    header = {
        "event": "header",
        "turn": None,
        "format_version": 1,
        "ordinary_window": copy.deepcopy(binding),
        "owner_sha256": "",
        "worker_pid": 101,
        "database": binding["database"],
        "data_dir": str(data),
        "source_digest": binding["source_digest"],
        "source_count": len(inventory),
        "sources": "worker-turns.sources.json",
        "caps": {
            "bytes": 128 * 1024 * 1024,
            "records": 200_000,
            "turns": 100_000,
            "record_bytes": 256 * 1024,
        },
        "monotonic_ns": "90000000000",
    }
    begin = {"event": "turn_begin", "turn": 1, "monotonic_ns": "100000000001"}
    end = {
        "event": "turn_end",
        "turn": 1,
        "monotonic_ns": "100000000002",
        "worked": False,
        "ordinary_claims": [],
        "active_owners": [],
        "owners_observed": True,
        "ordinary_checks": 1,
        "materialize": {"kind": "None", "admitted": []},
    }
    stopped = {
        "event": "worker_stopped",
        "turn": None,
        "monotonic_ns": "100000000003",
        "boundary_turn": 1,
        "request_sha256": "",
        "request_nonce": request["request_nonce"],
    }
    ack = {
        "schema": "ordinary-worker-stop-ack-v1",
        "binding": copy.deepcopy(binding),
        "owner_sha256": "",
        "request_sha256": "",
        "request_nonce": request["request_nonce"],
        "boundary_turn": 1,
        "trace_records": 4,
        "trace_bytes": 0,
        "trace_sha256": "",
    }
    terminal = {
        "schema": "ordinary-worker-exit-v1",
        "binding": copy.deepcopy(binding),
        "owner_sha256": "",
        "exit_code": 0,
        "wait_observed": True,
        "ack_sha256": "",
        "error": None,
        "waited_monotonic_ns": "100000000004",
    }
    packet = {
        "tools": tools,
        "root": root,
        "data": data,
        "directory": directory,
        "spec": spec,
        "source": source,
        "inventory": inventory,
        "owner": owner,
        "request": request,
        "rows": [header, begin, end, stopped],
        "ack": ack,
        "terminal": terminal,
        "phase": {"ownership": {"nonce": binding["campaign_nonce"]}},
    }
    publish_window(packet)
    return packet


def publish_window(packet):
    """Recompute every dependent hash so semantic refusals cannot rely on stale pins."""
    directory = packet["directory"]
    directory.mkdir(parents=True, exist_ok=True)
    owner = encoded(packet["owner"])
    owner_sha = digest(owner)
    packet["request"]["owner_sha256"] = owner_sha
    request = encoded(packet["request"])
    request_sha = digest(request)
    packet["rows"][0]["owner_sha256"] = owner_sha
    for row in packet["rows"]:
        if row["event"] == "worker_stopped":
            row["request_sha256"] = request_sha
            row["request_nonce"] = packet["request"]["request_nonce"]
    for number, row in enumerate(packet["rows"], 1):
        row["record"] = number
    trace = b"".join(encoded(row) for row in packet["rows"])
    packet["ack"].update(
        owner_sha256=owner_sha,
        request_sha256=request_sha,
        request_nonce=packet["request"]["request_nonce"],
        trace_records=len(packet["rows"]),
        trace_bytes=len(trace),
        trace_sha256=digest(trace),
    )
    ack = encoded(packet["ack"])
    packet["terminal"].update(owner_sha256=owner_sha, ack_sha256=digest(ack))
    for name, body in {
        "worker-owner.json": owner,
        "stop-request.json": request,
        "stop-ack.json": ack,
        "worker-exit.json": encoded(packet["terminal"]),
        "worker-turns.sources.json": encoded(packet["inventory"]),
        "worker-turns.jsonl": trace,
    }.items():
        (directory / name).write_bytes(body)


def proof(packet):
    return packet["tools"]["window_proof"](
        packet["root"], packet["spec"], packet["phase"], CANDIDATE, packet["source"]
    )


def test_historical_window_proof_accepts_recorded_hours_old_clocks_without_live_pids(window):
    result = proof(window)
    assert result["actual_wait_exit"] == 0 and result["trace_records"] == 4
    assert len(result["files"]) == 6
    assert result["binding"]["worker"]["pid"] == 101
    assert result["waited_monotonic_ns"] == "100000000004"


def add_tracker_cleanup(packet):
    """Independent literal oracle; no live tracker or implementation imports."""
    worker = packet["owner"]["binding"]["worker"]
    packet["rows"][-1]["monotonic_ns"] = "100000000008"
    packet["terminal"]["waited_monotonic_ns"] = "100000000009"
    cleanup = {
        "schema": "ordinary-resource-tracker-cleanup-v1",
        "python_version": "3.12.3",
        "stdlib_source_sha256": "b0099f5e2285fe2462b77c47bbf29220b57c778741a34f386c10c1e9940884c8",
        "worker_birth": copy.deepcopy(worker),
        "tracker_birth": {"pid": 102, "start_ticks": "1002", "boot_id": worker["boot_id"]},
        "tracker_ppid": worker["pid"],
        "tracker_argv": [
            str(packet["root"] / ".venv/bin/python"),
            "-c",
            "from multiprocessing.resource_tracker import main;main(10)",
        ],
        "pipe": {"device": 15, "inode": 12345, "write_fd": 11, "read_fd": 10},
        "eof_monotonic_ns": "100000000005",
        "waited_monotonic_ns": "100000000006",
        "wait_status": 0,
        "exit_code": 0,
        "normal_eof": True,
        "actual_waitpid": True,
    }
    packet["rows"][-1]["resource_tracker_cleanup"] = cleanup
    return cleanup


def test_historical_window_accepts_sealed_normal_tracker_wait_after_idle(window):
    add_tracker_cleanup(window)
    publish_window(window)
    result = proof(window)
    assert result["actual_wait_exit"] == 0
    assert result["waited_monotonic_ns"] == "100000000009"


@pytest.mark.parametrize(
    ("path", "replacement"),
    [
        (("schema",), "unqualified"),
        (("python_version",), "3.12.4"),
        (("stdlib_source_sha256",), "a" * 64),
        (("extra",), "not part of the contract"),
        (("worker_birth", "pid"), 105),
        (("tracker_birth", "pid"), True),
        (("tracker_birth", "pid"), "102"),
        (("tracker_birth", "pid"), 9_007_199_254_740_992),
        (("tracker_birth", "pid"), 101),
        (("tracker_birth", "pid"), 100),
        (("tracker_birth", "start_ticks"), "1000"),
        (("tracker_birth", "start_ticks"), "01002"),
        (("tracker_birth", "boot_id"), "22222222-2222-2222-2222-222222222222"),
        (("tracker_birth", "extra"), 1),
        (("tracker_ppid",), 102),
        (("tracker_ppid",), True),
        (("tracker_argv",), ["arbitrary", "-c", "pass"]),
        (("pipe", "device"), False),
        (("pipe", "inode"), 0),
        (("pipe", "inode"), 9_007_199_254_740_992),
        (("pipe", "write_fd"), -1),
        (("pipe", "read_fd"), True),
        (("pipe", "read_fd"), 11),
        (("pipe", "extra"), 1),
        (("eof_monotonic_ns",), "100000000001"),
        (("eof_monotonic_ns",), "100000000007"),
        (("eof_monotonic_ns",), 100000000005),
        (("waited_monotonic_ns",), "100000000009"),
        (("waited_monotonic_ns",), "100000000004"),
        (("waited_monotonic_ns",), "0100000000006"),
        (("wait_status",), False),
        (("wait_status",), 256),
        (("exit_code",), False),
        (("exit_code",), 1),
        (("normal_eof",), False),
        (("actual_waitpid",), False),
    ],
)
def test_historical_window_rejects_reforged_tracker_cleanup(window, path, replacement):
    value = add_tracker_cleanup(window)
    target = value
    for component in path[:-1]:
        target = target[component]
    target[path[-1]] = replacement
    # Rebind trace, acknowledgement and parent-wait hashes. The inner authority
    # must refuse even though all outer byte-integrity joins are consistent.
    publish_window(window)
    with pytest.raises(ValueError, match=r"[Rr]esource tracker"):
        proof(window)


def test_historical_window_rejects_present_null_tracker_cleanup(window):
    window["rows"][-1]["resource_tracker_cleanup"] = None
    publish_window(window)
    with pytest.raises(ValueError, match="resource tracker cleanup schema"):
        proof(window)


def test_historical_proof_rejects_stale_idle_turn_after_all_seals_are_recomputed(window):
    window["rows"][1]["monotonic_ns"] = "99000000000"
    window["rows"][2]["monotonic_ns"] = "99000000001"
    publish_window(window)
    with pytest.raises(ValueError):
        proof(window)


def test_historical_proof_rejects_boolean_header_version_after_resealing(window):
    window["rows"][0]["format_version"] = True
    publish_window(window)
    with pytest.raises(ValueError):
        proof(window)


def test_historical_proof_rejects_unknown_window_after_complete_binding_rewrite(window):
    previous = window["directory"]
    directory = previous.with_name("ordinary-firefox")
    window["directory"] = directory
    window["spec"]["ordinary_window"] = "firefox"
    window["spec"]["environment"]["NEISTRA_ORDINARY_WINDOW"] = "firefox"
    window["spec"]["environment"]["NEISTRA_PROPERTY_WORKER_TRACE"] = str(
        directory / "worker-turns.jsonl"
    )
    for value in (window["owner"], window["request"], window["ack"], window["terminal"]):
        value["binding"]["window"] = "firefox"
        value["binding"]["trace"] = str(directory / "worker-turns.jsonl")
    window["rows"][0]["ordinary_window"] = copy.deepcopy(window["owner"]["binding"])
    window["owner"]["command"][-1] = str(directory / "worker-turns.jsonl")
    publish_window(window)
    with pytest.raises(ValueError):
        proof(window)


def test_snapshot_validator_rejects_noncanonical_member_alias(tmp_path):
    tools = module()
    data = tmp_path / "new-synthetic-store"
    data.mkdir()
    (data / "neistra.db").write_bytes(b"generated arbitrary bytes, never a database connection")
    snapshot = tools["store_snapshot"](data)
    snapshot["nodes"]["./alias"] = copy.deepcopy(snapshot["nodes"]["neistra.db"])
    with pytest.raises(ValueError):
        tools["validate_store_snapshot"](snapshot, data)


def test_file_pin_refuses_new_fifo_without_blocking(tmp_path):
    tools = module()
    fifo = tmp_path / "new-disposable-fifo"
    os.mkfifo(fifo)

    class ProbeDeadline(RuntimeError):
        pass

    def deadline(_signal, _frame):
        raise ProbeDeadline("Synthetic FIFO probe exceeded one second")

    previous = signal.signal(signal.SIGALRM, deadline)
    signal.setitimer(signal.ITIMER_REAL, 1)
    try:
        with pytest.raises(ValueError):
            tools["file_pin"](fifo)
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous)
        fifo.unlink()


@pytest.mark.parametrize(
    "fault",
    [
        "source-catalogue",
        "critical-source",
        "mixed-birth",
        "parent-nonzero",
        "parent-unwaited",
        "boolean-exit",
        "late-wait",
        "early-wait",
        "interrupted",
        "grace-extension",
        "unobserved-owner",
        "active-owner",
        "ordinary-claim",
        "admitted-target",
        "worked",
        "materialize-work",
        "boolean-checks",
        "missing-turn-end",
        "turn-gap",
        "post-terminal",
        "clock-regression",
        "changed-caps",
        "oversize-record",
        "extra-file",
        "missing-ack",
        "symlink-control",
        "incomplete-marker",
    ],
)
def test_historical_proof_refuses_semantic_tampering_after_hash_recomputation(window, fault):
    if fault in {"source-catalogue", "critical-source"}:
        if fault == "source-catalogue":
            window["inventory"][CRITICAL[0]] = "f" * 64
        else:
            window["inventory"].pop(CRITICAL[0])
        for value in (window["owner"], window["request"], window["ack"], window["terminal"]):
            value["binding"]["source_digest"] = compact_digest(window["inventory"])
            value["binding"]["source_count"] = len(window["inventory"])
        window["rows"][0].update(
            ordinary_window=copy.deepcopy(window["owner"]["binding"]),
            source_digest=compact_digest(window["inventory"]),
            source_count=len(window["inventory"]),
        )
    elif fault == "mixed-birth":
        window["request"]["binding"]["worker"]["start_ticks"] = "9999"
    elif fault == "parent-nonzero":
        window["terminal"]["exit_code"] = 1
    elif fault == "parent-unwaited":
        window["terminal"]["wait_observed"] = False
    elif fault == "boolean-exit":
        window["terminal"]["exit_code"] = False
    elif fault == "late-wait":
        window["terminal"]["waited_monotonic_ns"] = "110000000001"
    elif fault == "early-wait":
        window["terminal"]["waited_monotonic_ns"] = "99999999999"
    elif fault == "interrupted":
        window["terminal"]["error"] = "KeyboardInterrupt"
    elif fault == "grace-extension":
        window["request"]["deadline_monotonic_ns"] = "111000000000"
    elif fault == "unobserved-owner":
        window["rows"][2]["owners_observed"] = False
    elif fault == "active-owner":
        window["rows"][2]["active_owners"] = [{"id": "active"}]
    elif fault == "ordinary-claim":
        window["rows"][2]["ordinary_claims"] = [{"id": "claimed"}]
    elif fault == "admitted-target":
        window["rows"][2]["materialize"]["admitted"] = [{"id": "target"}]
    elif fault == "worked":
        window["rows"][2]["worked"] = True
    elif fault == "materialize-work":
        window["rows"][2]["materialize"]["kind"] = "Job"
    elif fault == "boolean-checks":
        window["rows"][2]["ordinary_checks"] = True
    elif fault == "missing-turn-end":
        window["rows"].pop(2)
    elif fault == "turn-gap":
        window["rows"][1]["turn"] = window["rows"][2]["turn"] = 2
        window["rows"][3]["boundary_turn"] = window["ack"]["boundary_turn"] = 2
    elif fault == "post-terminal":
        window["rows"].append({"event": "turn_begin", "turn": 2, "monotonic_ns": "100000000004"})
    elif fault == "clock-regression":
        window["rows"][2]["monotonic_ns"] = "100000000000"
    elif fault == "changed-caps":
        window["rows"][0]["caps"]["records"] = 200_001
    elif fault == "oversize-record":
        window["rows"][2]["padding"] = "x" * (256 * 1024)
    publish_window(window)
    if fault == "extra-file":
        (window["directory"] / "unexplained-extra.json").write_bytes(b"{}")
    elif fault == "missing-ack":
        (window["directory"] / "stop-ack.json").unlink()
    elif fault == "symlink-control":
        path = window["directory"] / "stop-ack.json"
        target = window["data"] / "synthetic-other-ack.json"
        path.rename(target)
        path.symlink_to(target)
    elif fault == "incomplete-marker":
        (window["directory"] / "worker-turns.jsonl.incomplete.json").write_bytes(b"{}")
    with pytest.raises((ValueError, OSError)):
        proof(window)


@pytest.mark.parametrize("raw", [b'{"a":1,"a":2}', b'{"n":NaN}', b'{"n":Infinity}', b'{"n":'])
def test_strict_json_rejects_ambiguous_nonfinite_or_partial_evidence(raw):
    with pytest.raises(ValueError):
        module()["strict_json"](raw)


@pytest.fixture
def store(tmp_path):
    tools = module()
    data = tmp_path / "new-disposable-store"
    (data / "artifacts").mkdir(parents=True)
    (data / "neistra.db").write_bytes(b"New arbitrary bytes: never opened with SQL")
    (data / "artifacts/original.sdf").write_bytes(b"New synthetic original remains exact")
    return tools, data


def test_store_capture_and_link_keep_full_node_identity_and_original_bytes(store):
    tools, data = store
    before = tools["store_snapshot"](data)
    tools["validate_store_snapshot"](before, data)
    again = tools["store_snapshot"](data)
    assert before == again
    link = tools["store_link"](again, before)
    assert link["same_root_identity"] is link["complete_file_inventory_equal"] is True
    assert link["previous_snapshot_sha256"] == compact_digest(before)
    assert set(before["nodes"]) == {"neistra.db", "artifacts", "artifacts/original.sdf"}
    assert before["nodes"]["artifacts/original.sdf"]["sha256"] == digest(
        b"New synthetic original remains exact"
    )
    assert set(before["nodes"]["neistra.db"]) == {
        "kind",
        "device",
        "inode",
        "mode",
        "bytes",
        "mtime_ns",
        "sha256",
    }


@pytest.mark.parametrize(
    "fault",
    [
        "root-inode",
        "file-inode",
        "file-hash",
        "missing-node",
        "missing-parent",
        "file-mode",
        "boolean-size",
        "wrong-data",
        "extra-schema",
    ],
)
def test_store_snapshot_and_link_refuse_replacement_or_incomplete_inventory(store, fault):
    tools, data = store
    previous = tools["store_snapshot"](data)
    changed = copy.deepcopy(previous)
    if fault == "root-inode":
        changed["root_identity"]["inode"] += 1
    elif fault == "file-inode":
        changed["nodes"]["neistra.db"]["inode"] += 1
    elif fault == "file-hash":
        changed["nodes"]["artifacts/original.sdf"]["sha256"] = "f" * 64
    elif fault == "missing-node":
        changed["nodes"].pop("neistra.db")
    elif fault == "missing-parent":
        changed["nodes"].pop("artifacts")
    elif fault == "file-mode":
        changed["nodes"]["neistra.db"]["mode"] = stat.S_IFDIR | 0o700
    elif fault == "boolean-size":
        changed["nodes"]["neistra.db"]["bytes"] = True
    elif fault == "wrong-data":
        changed["data_dir"] += "-other"
    else:
        changed["unobserved"] = True
    with pytest.raises(ValueError):
        tools["store_link"](changed, previous)
    if fault not in {"root-inode", "file-inode", "file-hash"}:
        with pytest.raises(ValueError):
            tools["validate_store_snapshot"](changed, data)


def test_store_capture_refuses_symlink_and_special_file(store):
    tools, data = store
    target = data / "artifacts/original.sdf"
    alias = data / "artifacts/alias.sdf"
    alias.symlink_to(target)
    with pytest.raises(ValueError):
        tools["store_snapshot"](data)
    alias.unlink()
    os.mkfifo(alias)
    try:
        with pytest.raises(ValueError):
            tools["store_snapshot"](data)
    finally:
        alias.unlink()


@pytest.fixture
def ordered(tmp_path, monkeypatch):
    tools = module()
    q = runpy.run_path(str(ASSETS / "qualification.py.txt"))
    summary = runpy.run_path(str(ASSETS / "qualification-summary.py.txt"))
    original = runpy.run_path
    root = tmp_path / "new-index-root"
    assets = root / "docs/assets/entry-filters"
    assets.mkdir(parents=True)
    label = "synthetic-chronology-guards"
    specs = tools["campaigns"](root, label)
    reports, listed_suites, phases, baseline = {}, [], [], set()
    for position, spec in enumerate(specs):
        if position < 2:
            phases.append({"contract": spec})
            continue
        runner = spec["ordinary_window"]
        suites = []
        for filename, title, status in [
            ("ligand-profiles-performance.spec.ts", "profile benchmark", "passed"),
            ("ligand-properties-performance.spec.ts", "property benchmark", "passed"),
            ("ligand-sidebar-performance.spec.ts", "sidebar benchmark (2ms)", "passed"),
            ("ordinary.spec.ts", "original exclusion", "skipped"),
        ]:
            suites.append(
                {
                    "title": filename,
                    "specs": [
                        {
                            "file": filename,
                            "title": title,
                            "tests": [
                                {
                                    "projectName": runner,
                                    "expectedStatus": status,
                                    "results": [{"status": status, "duration": 1, "retry": 0}],
                                }
                            ],
                        }
                    ],
                }
            )
        report = {
            "config": {"workers": 1, "fullyParallel": False},
            "errors": [],
            "suites": suites,
            "stats": {"expected": 3, "skipped": 1, "unexpected": 0, "flaky": 0},
        }
        reports[runner] = report
        listed = copy.deepcopy(suites)
        for suite in listed:
            suite["specs"][0]["tests"][0]["results"] = []
        listed_suites.extend(listed)
        records = summary["browser_case_records"](report)
        baseline.update(row["identity"] for row in records if row["status"] == "skipped")
        phases.append({"contract": copy.deepcopy(spec), "exit_code": 0})
    inventory = {
        "errors": [],
        "suites": listed_suites,
        "config": {
            "workers": 1,
            "fullyParallel": False,
            "projects": [
                {"name": "chromium", "fullyParallel": False},
                {"name": "mobile-chromium", "fullyParallel": False},
            ],
        },
    }
    (assets / f"{label}-browser-inventory.json").write_bytes(encoded(inventory))
    q["preceding_browser_baseline"] = lambda *args: {"excluded_identities": sorted(baseline)}

    def load(path, *args, **kwargs):
        if Path(path) == assets / "qualification.py.txt":
            return q
        if Path(path) == assets / "qualification-summary.py.txt":
            return summary
        return original(path, *args, **kwargs)

    monkeypatch.setattr(runpy, "run_path", load)
    value = {
        "tools": tools,
        "summary": summary,
        "root": root,
        "assets": assets,
        "label": label,
        "recipe": {"label": label, "preceding_reader": {"synthetic_baseline_only": True}},
        "receipt": {"candidate": CANDIDATE, "complete": True, "phases": phases},
        "reports": reports,
        "inventory": inventory,
        "logs": {},
    }
    for project in ("chromium", "mobile-chromium"):
        value["logs"][project] = list_lines(value, project, durations=True)
    write_ordered(value)
    return value


def list_lines(evidence, project, *, durations):
    lines = []
    for position, row in enumerate(
        evidence["summary"]["browser_case_records"](evidence["reports"][project]), 1
    ):
        marker = "✓" if row["status"] == "passed" else "-"
        suffix = " (1ms)" if durations and marker == "✓" else ""
        # Installed list.js:147-169 appends duration only to non-skipped results.
        lines.append(
            f"  {marker} {position} [{project}] \u203a tests/e2e/{row['file']}:1:1 "
            f"\u203a {row['title']}{suffix}"
        )
    return lines


def write_ordered(evidence):
    for position, runner in enumerate(("chromium", "mobile-chromium"), 2):
        phase = evidence["receipt"]["phases"][position]
        spec = phase["contract"]
        report = encoded(evidence["reports"][runner])
        Path(spec["environment"]["PLAYWRIGHT_JSON_OUTPUT_FILE"]).write_bytes(report)
        log = ("\n".join(evidence["logs"][runner]) + "\n").encode()
        Path(spec["log"]).write_bytes(gzip.compress(log, mtime=0))
        phase["browser_sha256"], phase["log_sha256"] = digest(report), digest(log)


def index(evidence):
    return evidence["tools"]["ordinary_index"](
        evidence["root"], evidence["recipe"], evidence["receipt"], CANDIDATE
    )


def test_ordered_index_uses_actual_stdout_chronology_instead_of_report_traversal(ordered):
    for runner in ordered["reports"]:
        ordered["reports"][runner]["suites"].reverse()
    write_ordered(ordered)
    result = index(ordered)
    assert result["passed"] == 6 and len(result["existing_exclusions"]) == 2
    assert [record["inventory_position"] for record in result["records"]] == list(range(1, 9))
    assert result["records"][0]["title"] == "profile benchmark"
    assert result["scope"].startswith("Derived ordered reconciliation")


def test_ordered_index_accepts_installed_list_reporter_duration_suffix(ordered):
    for runner in ordered["logs"]:
        ordered["logs"][runner] = list_lines(ordered, runner, durations=True)
    write_ordered(ordered)
    result = index(ordered)
    assert result["records"][2]["title"] == "sidebar benchmark (2ms)"


@pytest.mark.parametrize(
    "name", ["./alias", "nested//alias", ".", "../alias", "/alias", "bad\x00name"]
)
def test_snapshot_validator_rejects_all_noncanonical_member_spellings(store, name):
    tools, data = store
    snapshot = tools["store_snapshot"](data)
    snapshot["nodes"][name] = copy.deepcopy(snapshot["nodes"]["neistra.db"])
    if name.startswith("nested"):
        snapshot["nodes"]["nested"] = copy.deepcopy(snapshot["nodes"]["artifacts"])
    with pytest.raises(ValueError):
        tools["validate_store_snapshot"](snapshot, data)


@pytest.mark.parametrize(
    "fault",
    [
        "candidate",
        "missing-window",
        "duplicate-window",
        "reordered-window",
        "failed-phase",
        "boolean-exit",
        "unrun",
        "retry",
        "reported-retry",
        "boolean-retry",
        "flake",
        "new-skip",
        "lost-exclusion",
        "duplicate-case",
        "omitted-case",
        "cross-runner",
        "browser-error",
        "report-hash",
        "log-hash",
        "out-of-order",
        "wrong-ordinal",
        "wrong-project",
        "wrong-file",
        "wrong-title",
        "wrong-status",
        "omitted-line",
        "duplicate-line",
        "retry-annotation",
        "wrong-duration",
        "missing-duration",
        "skip-duration",
        "boolean-workers",
        "parallel",
        "duplicate-inventory",
        "other-inventory-project",
        "benchmark-order",
    ],
)
def test_derived_index_refuses_incomplete_or_rebound_semantic_evidence(ordered, fault):
    e = ordered
    report = e["reports"]["chromium"]
    test = report["suites"][0]["specs"][0]["tests"][0]
    lines = e["logs"]["chromium"]
    structural = {
        "candidate",
        "missing-window",
        "duplicate-window",
        "reordered-window",
        "failed-phase",
        "boolean-exit",
    }
    if fault == "candidate":
        e["receipt"]["candidate"] = "f" * 40
    elif fault == "missing-window":
        e["receipt"]["phases"].pop()
    elif fault == "duplicate-window":
        e["receipt"]["phases"][3] = copy.deepcopy(e["receipt"]["phases"][2])
    elif fault == "reordered-window":
        e["receipt"]["phases"][2], e["receipt"]["phases"][3] = (
            e["receipt"]["phases"][3],
            e["receipt"]["phases"][2],
        )
    elif fault == "failed-phase":
        e["receipt"]["phases"][2]["exit_code"] = 1
    elif fault == "boolean-exit":
        e["receipt"]["phases"][2]["exit_code"] = False
    elif fault == "unrun":
        test["results"] = []
    elif fault == "retry":
        test["results"].append({"status": "passed", "duration": 1})
    elif fault == "reported-retry":
        test["results"][0]["retry"] = 1
    elif fault == "boolean-retry":
        test["results"][0]["retry"] = False
    elif fault == "flake":
        report["stats"]["flaky"] = 1
    elif fault == "new-skip":
        test["expectedStatus"] = test["results"][0]["status"] = "skipped"
        report["stats"].update(expected=2, skipped=2)
    elif fault == "lost-exclusion":
        skipped = report["suites"][-1]["specs"][0]["tests"][0]
        skipped["expectedStatus"] = skipped["results"][0]["status"] = "passed"
        report["stats"].update(expected=4, skipped=0)
    elif fault == "duplicate-case":
        report["suites"].append(copy.deepcopy(report["suites"][0]))
        report["stats"]["expected"] = 4
    elif fault == "omitted-case":
        report["suites"].pop(0)
        report["stats"]["expected"] = 2
    elif fault == "cross-runner":
        test["projectName"] = "mobile-chromium"
    elif fault == "browser-error":
        report["errors"] = [{"message": "Synthetic execution error"}]
    elif fault == "out-of-order":
        lines[0], lines[1] = lines[1], lines[0]
    elif fault == "wrong-ordinal":
        lines[0] = lines[0].replace("✓ 1 ", "✓ 2 ")
    elif fault == "wrong-project":
        lines[0] = lines[0].replace("[chromium]", "[mobile-chromium]")
    elif fault == "wrong-file":
        lines[0] = lines[0].replace("ligand-profiles-performance.spec.ts", "unknown.spec.ts")
    elif fault == "wrong-title":
        lines[0] = lines[0].replace("profile benchmark", "wrong title")
    elif fault == "wrong-status":
        lines[0] = lines[0].replace("✓", "-")
    elif fault == "omitted-line":
        lines.pop(0)
    elif fault == "duplicate-line":
        lines.append(lines[0])
    elif fault == "retry-annotation":
        lines[0] = lines[0].replace(" (1ms)", " (retry #1) (1ms)")
    elif fault == "wrong-duration":
        lines[0] = lines[0].replace(" (1ms)", " (9ms)")
    elif fault == "missing-duration":
        lines[0] = lines[0].replace(" (1ms)", "")
    elif fault == "skip-duration":
        lines[-1] += " (1ms)"
    elif fault == "boolean-workers":
        report["config"]["workers"] = True
    elif fault == "parallel":
        report["config"]["fullyParallel"] = True
    elif fault == "duplicate-inventory":
        e["inventory"]["suites"].append(copy.deepcopy(e["inventory"]["suites"][0]))
    elif fault == "other-inventory-project":
        alien = copy.deepcopy(e["inventory"]["suites"][0])
        alien["specs"][0]["tests"][0]["projectName"] = "firefox"
        e["inventory"]["suites"].append(alien)
    elif fault == "benchmark-order":
        e["inventory"]["suites"].insert(0, e["inventory"]["suites"].pop(2))
    if fault not in structural:
        write_ordered(e)
    if fault == "report-hash":
        path = Path(
            e["receipt"]["phases"][2]["contract"]["environment"]["PLAYWRIGHT_JSON_OUTPUT_FILE"]
        )
        path.write_bytes(b"{}")
    elif fault == "log-hash":
        Path(e["receipt"]["phases"][2]["contract"]["log"]).write_bytes(gzip.compress(b"changed"))
    if fault.endswith("inventory") or fault in {"other-inventory-project", "benchmark-order"}:
        (e["assets"] / f"{e['label']}-browser-inventory.json").write_bytes(encoded(e["inventory"]))
    with pytest.raises((ValueError, AssertionError, KeyError)):
        index(e)


def test_ordered_index_accepts_literal_report_gzip_and_ansi_terminal_lines(ordered):
    for runner in ordered["logs"]:
        ordered["logs"][runner] = [f"\x1b[32m{line}\x1b[0m" for line in ordered["logs"][runner]]
    write_ordered(ordered)
    for phase in ordered["receipt"]["phases"][2:]:
        path = Path(phase["contract"]["environment"]["PLAYWRIGHT_JSON_OUTPUT_FILE"])
        compressed = Path(str(path) + ".gz")
        compressed.write_bytes(gzip.compress(path.read_bytes(), mtime=0))
        path.unlink()
    before = index(ordered)
    assert len(before["records"]) == 8
    assert all(row["window_ordinal"] in {1, 2, 3, 4} for row in before["records"])


@pytest.mark.parametrize(
    "duration,formatted",
    [
        (0, "0ms"),
        (1, "1ms"),
        (999, "999ms"),
        (1000, "1.0s"),
        (59000, "59.0s"),
        (60000, "1.0m"),
        (3600000, "1.0h"),
        (86400000, "1.0d"),
    ],
)
def test_index_joins_installed_duration_units_to_exact_result(ordered, duration, formatted):
    test = ordered["reports"]["chromium"]["suites"][0]["specs"][0]["tests"][0]
    test["results"][0]["duration"] = duration
    ordered["logs"]["chromium"][0] = ordered["logs"]["chromium"][0].replace(
        " (1ms)", f" ({formatted})"
    )
    write_ordered(ordered)
    assert index(ordered)["records"][0]["status"] == "passed"


@pytest.mark.parametrize("duration", [True, "1", None, -1])
def test_index_rejects_invalid_report_duration_even_with_matching_visible_text(ordered, duration):
    test = ordered["reports"]["chromium"]["suites"][0]["specs"][0]["tests"][0]
    test["results"][0]["duration"] = duration
    write_ordered(ordered)
    with pytest.raises((ValueError, AssertionError, TypeError)):
        index(ordered)


@pytest.mark.parametrize("retry", [1, False])
def test_literal_report_rejects_nonzero_or_boolean_observed_result_retry(ordered, retry):
    report = ordered["reports"]["chromium"]
    report["suites"][0]["specs"][0]["tests"][0]["results"][0]["retry"] = retry
    baseline = {
        row["identity"]
        for project in ("chromium", "mobile-chromium")
        for row in ordered["summary"]["browser_case_records"](ordered["reports"][project])
        if row["status"] == "skipped"
    }
    with pytest.raises(AssertionError):
        ordered["summary"]["validate_browser_reports"](
            report, ordered["inventory"], baseline, project="chromium"
        )
