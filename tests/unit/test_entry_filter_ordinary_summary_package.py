"""Synthetic D-220 summary/package controls; no retained campaign or database is opened."""

from __future__ import annotations

import copy
import gzip
import hashlib
import json
import runpy
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
ASSETS = Path("docs/assets/entry-filters")
LABEL = "synthetic-window-guards"
CANDIDATE = "a" * 40
NAMES = (
    "worker-owner.json",
    "stop-request.json",
    "stop-ack.json",
    "worker-exit.json",
    "worker-turns.jsonl",
    "worker-turns.sources.json",
)


def sha(body):
    return hashlib.sha256(body).hexdigest()


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    body = (json.dumps(value, sort_keys=True, indent=2) + "\n").encode()
    path.write_bytes(body)
    return sha(body)


def snapshot_digest(snapshot):
    return sha(json.dumps(snapshot, sort_keys=True, separators=(",", ":")).encode())


def provider(project, *, inventory=False):
    specs = []
    for title, status in (("completed ordinary case", "passed"), ("original exclusion", "skipped")):
        specs.append(
            {
                "file": "ordinary.spec.ts",
                "title": title,
                "tests": [
                    {
                        "projectName": project,
                        "expectedStatus": status,
                        "results": []
                        if inventory
                        else [
                            {
                                "status": status,
                                "duration": 1 if status == "passed" else 0,
                                "retry": 0,
                            }
                        ],
                    }
                ],
            }
        )
    return {
        "config": {"workers": 1, "fullyParallel": False},
        "errors": [],
        "suites": [{"title": "ordinary.spec.ts", "specs": specs}],
        "stats": {"expected": 1, "skipped": 1, "unexpected": 0, "flaky": 0},
    }


@pytest.fixture
def evidence(tmp_path, monkeypatch):
    summary = runpy.run_path(str(ROOT / ASSETS / "qualification-summary.py.txt"))
    package = runpy.run_path(str(ROOT / ASSETS / "release-evidence.py.txt"))
    original_run_path = runpy.run_path
    root = tmp_path / "owned-synthetic-root"
    assets = root / ASSETS
    assets.mkdir(parents=True)
    # Only our plain implementation is copied into this new synthetic root.
    (assets / "qualification-summary.py.txt").write_bytes(
        (ROOT / ASSETS / "qualification-summary.py.txt").read_bytes()
    )
    source = {"synthetic-current-source.py": "b" * 64}
    store = root / "new-ordinary-store"
    specs, phases, windows, records = [], [], [], []
    inventory = {"suites": [], "errors": []}
    baseline = []
    snapshots = []
    for number, runner in enumerate(("chromium", "mobile-chromium")):
        inventory["suites"].extend(provider(runner, inventory=True)["suites"])
        baseline.extend(
            record["identity"]
            for record in summary["browser_case_records"](provider(runner))
            if record["status"] == "skipped"
        )
        name = f"full-suite-{runner}"
        report = assets / f"{LABEL}-{name}-browser.json"
        report_sha = write(report, provider(runner))
        log = assets / f"{LABEL}-{name}-campaign.log.gz"
        log_body = f"Synthetic literal {runner} list output, no browser execution.\n".encode()
        log.write_bytes(gzip.compress(log_body, mtime=0))
        output = assets / f"{LABEL}-{name}-native"
        write(output / "synthetic-native-evidence.json", {"synthetic": runner})
        directory = store / "qualification" / f"ordinary-{runner}"
        pins = {}
        for filename in NAMES:
            path = directory / filename
            write(path, {"synthetic_control_only": filename, "window": runner})
            pins[filename] = {
                "path": str(path),
                "bytes": path.stat().st_size,
                "sha256": sha(path.read_bytes()),
            }
        binding = {
            "window": runner,
            "candidate": CANDIDATE,
            "campaign_nonce": str(number + 1) * 64,
            "data_dir": str(store),
            "database": str(store / "neistra.db"),
            "trace": str(directory / "worker-turns.jsonl"),
        }
        spec = {
            "name": name,
            "ordinary_window": runner,
            "command": ["synthetic", "--output", str(output)],
            "environment": {
                "NEISTRA_ORDINARY_WINDOW": runner,
                "NEISTRA_E2E_DATA_DIR": str(store),
                "NEISTRA_PROPERTY_WORKER_TRACE": binding["trace"],
                "PLAYWRIGHT_JSON_OUTPUT_FILE": str(report),
            },
            "log": str(log),
        }
        after = {
            "format": "closed-ordinary-store-snapshot-v1",
            "data_dir": str(store),
            "root_identity": {"device": 1, "inode": 2, "mode": 448},
            "nodes": {
                "owned-synthetic-original": {
                    "kind": "file",
                    "device": 1,
                    "inode": 3,
                    "mode": 384,
                    "bytes": number + 1,
                    "mtime_ns": number + 10,
                    "sha256": "c" * 64,
                }
            },
        }
        snapshots.append(after)
        phase = {
            "contract": copy.deepcopy(spec),
            "source_before": dict(source),
            "source_after": dict(source),
            "exit_code": 0,
            "browser_sha256": report_sha,
            "log_sha256": sha(log_body),
            "fresh_store_before": number == 0,
            "store_before": None if number == 0 else copy.deepcopy(snapshots[0]),
            "store_after": after,
            "ownership": {"nonce": binding["campaign_nonce"]},
            "worker_boundary": {
                "format": "ordinary-worker-boundary-proof-v1",
                "candidate": CANDIDATE,
                "window": runner,
                "binding": binding,
                "actual_wait_exit": 0,
                "files": pins,
            },
        }
        if number:
            stamp = snapshot_digest(snapshots[0])
            phase["store_continuity_before"] = {
                "previous_window": "full-suite-chromium",
                "previous_snapshot_sha256": stamp,
                "current_snapshot_sha256": stamp,
                "same_root_identity": True,
                "complete_file_inventory_equal": True,
            }
        specs.append(spec)
        phases.append(phase)
        observed = summary["browser_case_records"](provider(runner))
        for ordinal, record in enumerate(observed, 1):
            records.append(
                {
                    **record,
                    "duration_ms": 1 if record["status"] == "passed" else 0,
                    "observed_retry": 0,
                    "inventory_position": len(records) + 1,
                    "window": name,
                    "window_ordinal": ordinal,
                    "literal_report": report.relative_to(root).as_posix(),
                }
            )
        windows.append(
            {
                "window": name,
                "project": runner,
                "literal_report": report.relative_to(root).as_posix(),
                "literal_report_sha256": report_sha,
                "lossless_log": log.relative_to(root).as_posix(),
                "lossless_log_sha256": sha(log_body),
                "cases": 2,
                "passed": 1,
                "existing_exclusions": 1,
            }
        )
    inventory_sha = write(assets / f"{LABEL}-browser-inventory.json", inventory)
    index = {
        "format": "ordered-ordinary-browser-index-v1",
        "candidate": CANDIDATE,
        "inventory_sha256": inventory_sha,
        "windows": windows,
        "records": records,
        "passed": 2,
        "existing_exclusions": sorted(baseline),
        "complete_ordinary_inventory_executed": True,
        "scope": "Synthetic derived reconciliation; no provider execution is claimed.",
    }
    pointer = {
        "path": (ASSETS / f"{LABEL}-browser-index.json").as_posix(),
        "sha256": write(assets / f"{LABEL}-browser-index.json", index),
        "format": index["format"],
    }
    cold_specs = [{"name": f"profile-cold-{runner}"} for runner in ("chromium", "mobile-chromium")]
    recipe = {"label": LABEL, "browser_campaigns": cold_specs + specs}
    cold = [{"synthetic_cold_only": runner} for runner in ("chromium", "mobile-chromium")]
    campaign = {
        "format": "mandatory-browser-campaign-v2",
        "candidate": CANDIDATE,
        "complete": True,
        "ordinary_index": pointer,
        "phases": [{"contract": spec} for spec in cold_specs] + phases,
    }
    state = {
        "commit": CANDIDATE,
        "source_before": source,
        "isolated_cold_campaigns": cold,
        "ordinary_browser_index": copy.deepcopy(pointer),
        "preceding_browser_baseline": {"excluded_identities": sorted(baseline)},
    }
    write(assets / f"{LABEL}-browser-campaign.json", campaign)
    calls = []

    def validate_campaign(*arguments):
        # Domain lifecycle validation has its own controls; this seam verifies that
        # both consumers call it and propagate failure rather than trust outer flags.
        calls.append(arguments)
        assert arguments == (root, recipe, campaign, CANDIDATE, source)
        return copy.deepcopy(cold)

    def report_bytes(path):
        assert not path.is_symlink()
        return (
            path.read_bytes()
            if path.exists()
            else gzip.decompress(Path(str(path) + ".gz").read_bytes())
        )

    campaign_tools = {
        "validate_campaign": validate_campaign,
        "ordinary_index": lambda *args: copy.deepcopy(index),
        "report_bytes": report_bytes,
    }

    def modules(path, *args, **kwargs):
        if Path(path) == assets / "browser-campaign.py.txt":
            return campaign_tools
        return original_run_path(path, *args, **kwargs)

    monkeypatch.setattr(runpy, "run_path", modules)
    return {
        "root": root,
        "assets": assets,
        "summary": summary,
        "package": package,
        "recipe": recipe,
        "campaign": campaign,
        "state": state,
        "index": index,
        "tools": campaign_tools,
        "calls": calls,
    }


def summary(evidence):
    e = evidence
    return e["summary"]["validate_ordinary_browser_evidence"](
        e["root"], e["recipe"], e["state"], e["campaign"]
    )


def prepare_package(evidence):
    metadata, records = summary(evidence)
    evidence["summary"]["compress_ordinary_reports"](evidence["root"], metadata)
    write(
        evidence["assets"] / f"{LABEL}-browser-cases.json",
        {
            "format": "derived-ordinary-browser-cases-v1",
            "ordinary_browser_index": metadata["ordinary_browser_index"],
            "records": records,
            "scope": "Synthetic derived records only.",
        },
    )
    return metadata


def package(evidence, metadata):
    items = {}
    context = evidence["package"]["add_ordinary_campaign_evidence"](
        items,
        evidence["root"],
        evidence["recipe"],
        evidence["campaign"],
        evidence["state"],
        metadata,
    )
    return items, context


def rewrite_campaign(evidence):
    write(evidence["assets"] / f"{LABEL}-browser-campaign.json", evidence["campaign"])


def test_summary_and_package_retain_both_literals_index_worker_files_and_native_inputs(evidence):
    metadata = prepare_package(evidence)
    assert metadata["browser_evidence_format"] == "serial-runner-windows-v1"
    assert metadata["browser_passed"] == metadata["browser_exclusions"] == 2
    assert metadata["browser_inventory_count"] == 4
    assert metadata["ordinary_window_proofs"][0]["store_before_sha256"] is None
    assert (
        metadata["ordinary_window_proofs"][1]["store_before_sha256"]
        == metadata["ordinary_window_proofs"][0]["store_after_sha256"]
    )
    # The second completed suite may legitimately change its store's contents.
    assert (
        metadata["ordinary_window_proofs"][1]["store_after_sha256"]
        != metadata["ordinary_window_proofs"][0]["store_after_sha256"]
    )
    again, _ = summary(evidence)
    assert again == metadata
    evidence["summary"]["compress_ordinary_reports"](evidence["root"], metadata)
    items, context = package(evidence, metadata)
    for runner in ("chromium", "mobile-chromium"):
        prefix = f"full-suite-{runner}"
        assert context["ordinary_window_worker_files"][prefix] == 6
        assert context["ordinary_window_native_files"][prefix] == 1
        assert f"campaign/{LABEL}-{prefix}-browser.json.gz" in items
        assert f"native/{prefix}/synthetic-native-evidence.json" in items
        assert all(f"ordinary-worker/{prefix}/{name}" in items for name in NAMES)
    assert len(evidence["calls"]) >= 3
    assert context["browser_native_files"] == 2
    assert not any("native/browser/" in name for name in items)
    assert not (evidence["assets"] / f"{LABEL}-browser.json").exists()
    # Only a newly generated synthetic archive is opened by these controls.
    result = evidence["package"]["archive"](items, evidence["root"] / "new-synthetic-package.zip")
    assert result["outer_manifest_entries"] == len(items)


@pytest.mark.parametrize(
    "fault",
    [
        "missing-window",
        "duplicate-window",
        "reordered-window",
        "wrong-window",
        "source",
        "phase",
        "log",
        "report",
        "stale-index",
        "index-pointer",
        "candidate",
        "worker-missing",
        "worker-candidate",
        "parent-wait",
        "store-before",
        "store-root",
        "store-link",
        "inventory",
        "index-order",
    ],
)
def test_summary_refuses_missing_stale_or_fabricated_window_metadata(evidence, fault):
    e = evidence
    phases = e["campaign"]["phases"]
    if fault == "missing-window":
        phases.pop()
    elif fault == "duplicate-window":
        phases[3] = copy.deepcopy(phases[2])
    elif fault == "reordered-window":
        phases[2], phases[3] = phases[3], phases[2]
    elif fault == "wrong-window":
        phases[3]["contract"]["ordinary_window"] = "firefox"
    elif fault == "source":
        phases[2]["source_after"]["synthetic-current-source.py"] = "d" * 64
    elif fault == "phase":
        phases[2]["exit_code"] = 1
    elif fault == "log":
        Path(e["recipe"]["browser_campaigns"][2]["log"]).write_bytes(gzip.compress(b"changed"))
    elif fault == "report":
        Path(
            e["recipe"]["browser_campaigns"][2]["environment"]["PLAYWRIGHT_JSON_OUTPUT_FILE"]
        ).write_bytes(b"{}")
    elif fault == "stale-index":
        (e["assets"] / f"{LABEL}-browser-index.json").write_bytes(b"{}")
    elif fault == "index-pointer":
        e["state"]["ordinary_browser_index"]["sha256"] = "f" * 64
    elif fault == "candidate":
        e["state"]["commit"] = "f" * 40
    elif fault == "worker-missing":
        phases[2]["worker_boundary"]["files"].pop("stop-ack.json")
    elif fault == "worker-candidate":
        phases[2]["worker_boundary"]["candidate"] = "f" * 40
    elif fault == "parent-wait":
        phases[2]["worker_boundary"]["actual_wait_exit"] = False
    elif fault == "store-before":
        phases[3]["store_before"]["nodes"].clear()
    elif fault == "store-root":
        phases[2]["store_after"]["root_identity"] = {}
    elif fault == "store-link":
        phases[3]["store_continuity_before"]["complete_file_inventory_equal"] = False
    elif fault == "inventory":
        write(e["assets"] / f"{LABEL}-browser-inventory.json", {"suites": []})
    elif fault == "index-order":
        e["index"]["records"].reverse()
        pointer = e["campaign"]["ordinary_index"]
        pointer["sha256"] = write(e["assets"] / f"{LABEL}-browser-index.json", e["index"])
        e["state"]["ordinary_browser_index"] = copy.deepcopy(pointer)
    rewrite_campaign(e)
    with pytest.raises((AssertionError, KeyError, ValueError)):
        summary(e)


@pytest.mark.parametrize(
    "fault", ["unrun", "new-skip", "retry", "missing-case", "boolean-stats", "parallel"]
)
def test_summary_rejects_partial_or_weakened_literal_execution_even_with_rebound_hash(
    evidence, fault
):
    e = evidence
    spec = e["recipe"]["browser_campaigns"][2]
    path = Path(spec["environment"]["PLAYWRIGHT_JSON_OUTPUT_FILE"])
    body = json.loads(path.read_bytes())
    test = body["suites"][0]["specs"][0]["tests"][0]
    if fault == "unrun":
        test["results"] = []
    elif fault == "new-skip":
        test["expectedStatus"] = "skipped"
        test["results"][0]["status"] = "skipped"
        body["stats"]["expected"] = 0
        body["stats"]["skipped"] = 2
    elif fault == "retry":
        test["results"].append({"status": "passed", "duration": 1, "retry": 1})
    elif fault == "missing-case":
        body["suites"][0]["specs"].pop()
    elif fault == "parallel":
        body["config"]["fullyParallel"] = True
    else:
        body["stats"]["expected"] = True
    digest = write(path, body)
    e["campaign"]["phases"][2]["browser_sha256"] = digest
    e["index"]["windows"][0]["literal_report_sha256"] = digest
    pointer = e["campaign"]["ordinary_index"]
    pointer["sha256"] = write(e["assets"] / f"{LABEL}-browser-index.json", e["index"])
    e["state"]["ordinary_browser_index"] = copy.deepcopy(pointer)
    rewrite_campaign(e)
    with pytest.raises((AssertionError, KeyError, ValueError)):
        summary(e)


@pytest.mark.parametrize("consumer", ["summary", "package"])
@pytest.mark.parametrize("cause", ["custody", "source", "phase", "log", "window"])
def test_consumers_propagate_deep_campaign_refusal_despite_positive_outer_flags(
    evidence, consumer, cause
):
    metadata = prepare_package(evidence)

    def refusal(*args):
        raise AssertionError(f"Synthetic {cause} boundary refusal")

    evidence["tools"]["validate_campaign"] = refusal
    with pytest.raises(AssertionError, match="boundary refusal"):
        summary(evidence) if consumer == "summary" else package(evidence, metadata)


@pytest.mark.parametrize(
    "fault",
    [
        "missing-worker",
        "worker-hash",
        "worker-path",
        "symlink-worker",
        "incomplete",
        "missing-report",
        "report-hash",
        "missing-native",
        "missing-mobile-native",
        "missing-mobile-worker",
        "missing-mobile-report",
        "missing-mobile-log",
        "summary-flag",
        "summary-index",
        "derived-cases",
    ],
)
def test_package_refuses_omitted_or_mismatched_inputs(evidence, fault):
    e = evidence
    metadata = prepare_package(e)
    spec = e["recipe"]["browser_campaigns"][2]
    worker = e["campaign"]["phases"][2]["worker_boundary"]
    pin = worker["files"]["stop-ack.json"]
    path = Path(pin["path"])
    if fault == "missing-worker":
        path.unlink()
    elif fault == "worker-hash":
        path.write_bytes(b"changed synthetic receipt")
    elif fault == "worker-path":
        pin["path"] += "-other"
    elif fault == "symlink-worker":
        target = path.parent / "new-synthetic-other.json"
        path.rename(target)
        path.symlink_to(target)
    elif fault == "incomplete":
        (path.parent / "worker-turns.jsonl.incomplete.json").write_bytes(b"{}")
    elif fault == "missing-report":
        Path(spec["environment"]["PLAYWRIGHT_JSON_OUTPUT_FILE"] + ".gz").unlink()
    elif fault == "report-hash":
        Path(spec["environment"]["PLAYWRIGHT_JSON_OUTPUT_FILE"] + ".gz").write_bytes(
            gzip.compress(b"{}")
        )
    elif fault == "missing-native":
        (Path(spec["command"][-1]) / "synthetic-native-evidence.json").unlink()
    elif fault.startswith("missing-mobile-"):
        mobile = e["recipe"]["browser_campaigns"][3]
        if fault == "missing-mobile-native":
            (Path(mobile["command"][-1]) / "synthetic-native-evidence.json").unlink()
        elif fault == "missing-mobile-worker":
            mobile_pin = e["campaign"]["phases"][3]["worker_boundary"]["files"]["worker-exit.json"]
            Path(mobile_pin["path"]).unlink()
        elif fault == "missing-mobile-report":
            Path(mobile["environment"]["PLAYWRIGHT_JSON_OUTPUT_FILE"] + ".gz").unlink()
        else:
            Path(mobile["log"]).unlink()
    elif fault == "summary-flag":
        metadata["browser_inventory_count"] = 999
    elif fault == "summary-index":
        metadata["ordinary_browser_index"] = {
            **metadata["ordinary_browser_index"],
            "sha256": "f" * 64,
        }
    elif fault == "derived-cases":
        cases = e["assets"] / f"{LABEL}-browser-cases.json"
        value = json.loads(cases.read_bytes())
        value["records"].pop()
        write(cases, value)
    rewrite_campaign(e)
    with pytest.raises((AssertionError, KeyError, ValueError, OSError)):
        package(e, metadata)
