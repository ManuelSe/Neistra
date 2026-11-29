"""Synthetic refusal controls; none of these records claims native qualification."""

import base64
import copy
import gzip
import hashlib
import json
import re
import runpy
import stat
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "docs/assets/entry-filters"


def module():
    return runpy.run_path(str(ASSETS / "browser-campaign.py.txt"))


def sha(body):
    return hashlib.sha256(body).hexdigest()


def test_four_phases_preserve_real_cold_and_fixed_shared_ordinary_windows():
    phases = module()["campaigns"](ROOT, "synthetic-guard-only")
    assert [p["project"] for p in phases] == [
        "chromium",
        "mobile-chromium",
        "chromium",
        "mobile-chromium",
    ]
    assert [p["environment"]["NEISTRA_PROFILE_REQUIRE_COLD"] for p in phases] == [
        "1",
        "1",
        "0",
        "0",
    ]
    assert len({p["environment"]["NEISTRA_E2E_DATA_DIR"] for p in phases}) == 3
    for phase in phases[:2]:
        argv = phase["command"]
        assert "tests/e2e/ligand-profiles-performance.spec.ts" in argv
        assert f"--project={phase['project']}" in argv
        assert argv[argv.index("--grep") + 1] == re.escape(module()["PROFILE_TITLE"]) + "$"
    for phase in phases[2:]:
        full = phase["command"]
        assert full[:5] == ["corepack", "pnpm", "exec", "playwright", "test"]
        assert f"--project={phase['project']}" in full
        assert not any(s.startswith("--grep") or s.endswith(".spec.ts") for s in full)
        assert phase["ordinary_window"] == phase["project"]
        assert phase["environment"]["NEISTRA_ORDINARY_WINDOW"] == phase["project"]
        assert phase["environment"]["NEISTRA_PROPERTY_WORKER_TRACE"].endswith(
            f"/qualification/ordinary-{phase['project']}/worker-turns.jsonl"
        )
    assert (
        phases[2]["environment"]["NEISTRA_E2E_DATA_DIR"]
        == phases[3]["environment"]["NEISTRA_E2E_DATA_DIR"]
    )
    assert all("--retries=0" in p["command"] for p in phases)


@pytest.fixture
def campaign(tmp_path, monkeypatch):
    tools = module()
    phases = tools["campaigns"](tmp_path, "synthetic-guard-only")
    source = {"synthetic-source": "a" * 64, tools["PROCESS_SOURCE"]: "c" * 64}
    env = {
        "NEISTRA_PROFILE_REQUIRE_COLD": "1",
        "NEISTRA_E2E_API_PORT": "8340",
        "NEISTRA_E2E_WORKER_PORT": "8341",
        "NEISTRA_E2E_WEB_PORT": "5423",
    }
    recipe = {
        "label": "synthetic-guard-only",
        "environment": env,
        "browser_campaigns": phases,
        "browser_supervision": tools["supervision_policy"](tmp_path),
    }
    ports = [
        {"host": host, "port": port, "result": "ECONNREFUSED"}
        for host in ("127.0.0.1", "::1")
        for port in (8340, 8341, 5423)
    ]
    observed = []
    for position, phase in enumerate(phases):
        log = b"Synthetic guard data; no process executed."
        path = Path(phase["log"])
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(gzip.compress(log))
        body = b'{"synthetic_guard_fixture":true}'
        Path(phase["environment"]["PLAYWRIGHT_JSON_OUTPUT_FILE"]).write_bytes(body)
        closure = {
            "positive_closed": True,
            "live_owned_pids": [],
            "ports_closed": [8340, 8341, 5423],
        }
        birth = {
            "pid": 1000,
            "uid": 1000,
            "ppid": 999,
            "session": 1000,
            "start_ticks": 100,
            "command_sha256": "d" * 64,
            "state": "S",
        }
        ownership = {
            "error": None,
            "unexpected_survivors": [],
            "termination_actions": [],
            "exit_code": 0,
            "process_source_sha256": source[tools["PROCESS_SOURCE"]],
            "nonce": sha(phase["name"].encode()),
            "known_processes": [birth],
            "process": birth,
            "closure_before": copy.deepcopy(closure),
            "closure_after": copy.deepcopy(closure),
        }
        observed.append(
            {
                "contract": copy.deepcopy(phase),
                "exit_code": 0,
                "fresh_store_before": position < 3,
                "ports_before": copy.deepcopy(ports),
                "ports_after": copy.deepcopy(ports),
                "ownership": ownership,
                "source_before": dict(source),
                "source_after": dict(source),
                "log_sha256": sha(log),
                "browser_sha256": sha(body),
            }
        )
    # These tests exercise campaign custody/refusals independently of native proof.
    # The actual cold-report validator is tested separately below.
    globals_ = tools["validate_campaign"].__globals__
    monkeypatch.setitem(globals_, "cold_report", lambda *args: {"synthetic_guard_only": True})
    # Isolate metadata custody here. New tests call the actual window/index
    # validators on independent fresh files instead of endorsing these markers.
    monkeypatch.setitem(
        globals_,
        "window_proof",
        lambda root, spec, *args: {"synthetic_metadata_custody_only": spec["name"]},
    )
    index = {"synthetic_metadata_custody_only": "not native qualification"}
    monkeypatch.setitem(globals_, "ordinary_index", lambda *args: index)
    data = phases[2]["environment"]["NEISTRA_E2E_DATA_DIR"]
    snapshot = {
        "format": "closed-ordinary-store-snapshot-v1",
        "data_dir": data,
        "root_identity": {"device": 1, "inode": 2, "mode": stat.S_IFDIR | 0o700},
        "nodes": {
            "neistra.db": {
                "kind": "file",
                "device": 1,
                "inode": 3,
                "mode": stat.S_IFREG | 0o600,
                "bytes": 1,
                "mtime_ns": 1,
                "sha256": "a" * 64,
            }
        },
    }
    for position in (2, 3):
        observed[position]["worker_boundary"] = {
            "synthetic_metadata_custody_only": phases[position]["name"]
        }
        observed[position]["store_after"] = copy.deepcopy(snapshot)
        observed[position]["store_before"] = None if position == 2 else copy.deepcopy(snapshot)
    observed[3]["store_continuity_before"] = tools["store_link"](snapshot, snapshot)
    observed[3]["store_after"]["nodes"]["neistra.db"]["bytes"] = 2
    index_path = tmp_path / "docs/assets/entry-filters/synthetic-guard-only-browser-index.json"
    index_path.write_text(json.dumps(index))
    receipt = {
        "format": "mandatory-browser-campaign-v2",
        "candidate": "b" * 40,
        "complete": True,
        "phases": observed,
        "ordinary_index": {
            "path": index_path.relative_to(tmp_path).as_posix(),
            "sha256": sha(index_path.read_bytes()),
            "format": "ordered-ordinary-browser-index-v1",
        },
    }
    return tools, tmp_path, recipe, receipt, source


def validate(campaign):
    tools, root, recipe, receipt, source = campaign
    return tools["validate_campaign"](root, recipe, receipt, "b" * 40, source)


def test_campaign_custody_accepts_complete_synthetic_contract(campaign):
    assert len(validate(campaign)) == 2


def test_campaign_validation_retains_literal_report_binding_after_compression(campaign):
    for phase in campaign[3]["phases"]:
        path = Path(phase["contract"]["environment"]["PLAYWRIGHT_JSON_OUTPUT_FILE"])
        Path(str(path) + ".gz").write_bytes(gzip.compress(path.read_bytes()))
        path.unlink()  # Disposable synthetic guard data only.
    assert len(validate(campaign)) == 2


@pytest.mark.parametrize(
    "fault",
    [
        "absent-phase",
        "reordered",
        "duplicated",
        "wrong-selector",
        "cold-disabled",
        "global-disabled",
        "failed",
        "boolean-exit",
        "unexecuted",
        "existing-store",
        "occupied-port",
        "unclosed-session",
        "missing-birth",
        "cleanup-required",
        "detached-survivor",
        "source-change",
        "wrong-candidate",
        "changed-log",
        "changed-report",
        "wrong-format",
        "reused-nonce",
        "second-store-reset",
        "between-window-change",
        "replaced-second-db",
        "boundary-mismatch",
        "index-hash",
    ],
)
def test_campaign_refuses_incomplete_or_weakened_evidence(campaign, fault):
    _, _, recipe, receipt, _ = campaign
    phases = receipt["phases"]
    if fault == "absent-phase":
        phases.pop()
    elif fault == "reordered":
        phases.reverse()
    elif fault == "duplicated":
        phases[1] = copy.deepcopy(phases[0])
    elif fault == "wrong-selector":
        phases[0]["contract"]["command"][5] = "tests/e2e/other.spec.ts"
    elif fault == "cold-disabled":
        recipe["browser_campaigns"][0]["environment"]["NEISTRA_PROFILE_REQUIRE_COLD"] = "0"
    elif fault == "global-disabled":
        recipe["environment"]["NEISTRA_PROFILE_REQUIRE_COLD"] = "0"
    elif fault == "failed":
        phases[0]["exit_code"] = 1
    elif fault == "boolean-exit":
        phases[0]["exit_code"] = False
    elif fault == "unexecuted":
        receipt["complete"] = False
    elif fault == "existing-store":
        phases[0]["fresh_store_before"] = False
    elif fault == "occupied-port":
        phases[0]["ports_before"][0]["result"] = "connected"
    elif fault == "unclosed-session":
        phases[0]["ownership"]["closure_after"]["live_owned_pids"] = [123]
    elif fault == "missing-birth":
        phases[0]["ownership"]["known_processes"] = []
    elif fault == "cleanup-required":
        phases[0]["ownership"]["termination_actions"] = [{"signal": 15}]
    elif fault == "detached-survivor":
        phases[0]["ownership"]["unexpected_survivors"] = [{"session": 321}]
    elif fault == "source-change":
        phases[0]["source_after"]["synthetic-source"] = "c" * 64
    elif fault == "wrong-candidate":
        receipt["candidate"] = "c" * 40
    elif fault == "changed-log":
        Path(phases[0]["contract"]["log"]).write_bytes(gzip.compress(b"changed"))
    elif fault == "changed-report":
        Path(phases[0]["contract"]["environment"]["PLAYWRIGHT_JSON_OUTPUT_FILE"]).write_text("{}")
    elif fault == "wrong-format":
        receipt["format"] = "mandatory-browser-campaign-v1"
    elif fault == "reused-nonce":
        phases[3]["ownership"]["nonce"] = phases[2]["ownership"]["nonce"]
    elif fault == "second-store-reset":
        phases[3]["fresh_store_before"] = True
    elif fault == "between-window-change":
        phases[3]["store_before"]["nodes"]["neistra.db"]["sha256"] = "f" * 64
    elif fault == "replaced-second-db":
        phases[3]["store_after"]["nodes"]["neistra.db"]["inode"] += 1
    elif fault == "boundary-mismatch":
        phases[2]["worker_boundary"] = {"synthetic_metadata_custody_only": "wrong"}
    elif fault == "index-hash":
        receipt["ordinary_index"]["sha256"] = "f" * 64
    with pytest.raises(ValueError):
        validate(campaign)


@pytest.mark.parametrize(
    "fault", ["wrong-project", "retried", "skipped", "failed", "absent-attachment"]
)
def test_cold_report_refuses_wrong_or_unobserved_identity(tmp_path, fault):
    tools = module()
    test = {
        "projectName": "chromium",
        "expectedStatus": "passed",
        "results": [{"status": "passed", "retry": 0, "attachments": []}],
    }
    report = {
        "errors": [],
        "stats": {"expected": 1, "skipped": 0, "unexpected": 0, "flaky": 0},
        "suites": [
            {
                "specs": [
                    {
                        "file": tools["PROFILE_FILE"],
                        "title": tools["PROFILE_TITLE"],
                        "tests": [test],
                    }
                ]
            }
        ],
    }
    if fault == "wrong-project":
        test["projectName"] = "mobile-chromium"
    elif fault == "retried":
        test["results"].append(copy.deepcopy(test["results"][0]))
    elif fault == "skipped":
        test["expectedStatus"] = test["results"][0]["status"] = "skipped"
    elif fault == "failed":
        test["results"][0]["status"] = "failed"
    with pytest.raises(ValueError):
        tools["cold_report"](
            tmp_path, report, tools["campaigns"](tmp_path, "synthetic")[0], "a" * 40, {}
        )


@pytest.fixture
def cold_proof(tmp_path):
    """Structurally complete fake proof, never passed to a release or native gate."""
    tools = module()
    spec = tools["campaigns"](tmp_path, "synthetic-cold-proof")[0]
    candidate = "a" * 40
    directory = tmp_path / ".issue-11-evidence/issue160-profile-performance/chromium-synthetic"
    directory.mkdir(parents=True)
    source = {"synthetic-source": "b" * 64}
    identities = {
        "initial_candidate": candidate,
        "final_candidate": candidate,
        "initial": source,
        "final": source,
    }
    jobs, first = {}, []
    for size in (10, 26, 46, 66, 86):
        target = {
            "entry_id": str(size),
            "source_artifact_id": "artifact",
            "instance_id": "instance",
            "atom_ids": [1],
        }
        job = {
            "id": f"job{size}",
            "project_id": f"project{size}",
            "status": "completed",
            "reaped": True,
            "execution_id": f"execution{size}",
            "child_pid": size,
            "child_start_token": "100",
            "provenance": {"source_capture": {"child_reports": 1}},
            "captures": [{"targets": [{"source": target}]}],
        }
        jobs[job["id"]] = job
        first.append(
            {
                "phase": "first-selection",
                "specimen": {"heavy_atoms": size},
                "project_id": job["project_id"],
                "source": target,
                "cache_classification": "numerical-cold-missing",
                "classification_final": True,
                "new_jobs": [job["id"]],
                "request_delta": {"allocations": 1, "demands": 1},
                "classification_work": {"new_job_evidence": [copy.deepcopy(job)]},
            }
        )
    observer = {
        "complete": True,
        "sources_unchanged": True,
        "sources_before": source,
        "sources_after": source,
        "jobs": jobs,
    }
    companions = []
    for name, value in (
        ("source-map.json", identities),
        ("registry.json", {"synthetic": True}),
        ("worker-observation.json", observer),
        ("synthetic-browser.json", {"synthetic": True}),
    ):
        body = json.dumps(value).encode()
        (directory / name).write_bytes(body)
        companions.append({"path": name, "sha256": sha(body)})
    consumer_directory = directory / "consumer-state"
    consumer_directory.mkdir()
    consumer = {"project_ids": [r["project_id"] for r in first], "owned_live_count": 0}
    consumer_body = json.dumps(consumer).encode()
    (consumer_directory / "result.json").write_bytes(consumer_body)
    data = spec["environment"]["NEISTRA_E2E_DATA_DIR"]
    evidence = {
        "candidate": candidate,
        "require_cold": True,
        "sources_unchanged": True,
        "failures": [],
        "run_id": "synthetic",
        "store": {"data": data, "database": str(Path(data) / "neistra.db")},
        "environment": {"project": "chromium"},
        "records": first,
        "summary": {"cold": {"n": 5}, "warm": {"n": 20}},
        "companions": companions,
        "cleanup": {
            "observer_closed": True,
            "worker_reaped": True,
            "preferences_restored": True,
            "consumer_state": {
                **consumer,
                "directory": str(consumer_directory),
                "result_sha256": sha(consumer_body),
            },
        },
    }

    def publish(value):
        body = json.dumps(value).encode()
        (directory / "profile-performance-v1.json").write_bytes(body)
        test = {
            "projectName": "chromium",
            "expectedStatus": "passed",
            "results": [
                {
                    "status": "passed",
                    "retry": 0,
                    "attachments": [
                        {
                            "name": "profile-performance-v1",
                            "contentType": "application/json",
                            "body": base64.b64encode(body).decode(),
                        }
                    ],
                }
            ],
        }
        return {
            "errors": [],
            "stats": {"expected": 1, "skipped": 0, "unexpected": 0, "flaky": 0},
            "suites": [
                {
                    "specs": [
                        {
                            "file": tools["PROFILE_FILE"],
                            "title": tools["PROFILE_TITLE"],
                            "tests": [test],
                        }
                    ]
                }
            ],
        }

    return tools, tmp_path, spec, candidate, source, evidence, publish


def test_complete_synthetic_cold_proof_binding(cold_proof):
    tools, root, spec, candidate, source, evidence, publish = cold_proof
    assert (
        tools["cold_report"](root, publish(evidence), spec, candidate, source)["cold_samples"] == 5
    )


@pytest.mark.parametrize(
    "fault",
    [
        "other-store",
        "other-runner",
        "no-companions",
        "missing-observer",
        "duplicate-companion",
        "source-map",
        "unfinished-observer",
        "wrong-job-source",
        "consumer-hash",
        "null-execution",
        "null-pid",
        "null-birth",
        "false-reaped-string",
    ],
)
def test_cold_proof_refuses_replayed_or_incomplete_binding(cold_proof, fault):
    tools, root, spec, candidate, source, evidence, publish = cold_proof
    directory = root / ".issue-11-evidence/issue160-profile-performance/chromium-synthetic"
    if fault == "other-store":
        evidence["store"]["data"] = "/tmp/another-store"
    elif fault == "other-runner":
        evidence["environment"]["project"] = "mobile-chromium"
    elif fault == "no-companions":
        evidence["companions"] = []
    elif fault == "missing-observer":
        evidence["companions"] = [
            c for c in evidence["companions"] if c["path"] != "worker-observation.json"
        ]
    elif fault == "duplicate-companion":
        evidence["companions"].append(copy.deepcopy(evidence["companions"][0]))
    elif fault in (
        "source-map",
        "unfinished-observer",
        "wrong-job-source",
        "null-execution",
        "null-pid",
        "null-birth",
        "false-reaped-string",
    ):
        name = "source-map.json" if fault == "source-map" else "worker-observation.json"
        value = json.loads((directory / name).read_bytes())
        if fault == "source-map":
            value["final_candidate"] = "c" * 40
        elif fault == "unfinished-observer":
            value["complete"] = False
        elif fault == "wrong-job-source":
            value["jobs"]["job10"]["captures"][0]["targets"][0]["source"]["entry_id"] = "foreign"
        else:
            field = {
                "null-execution": "execution_id",
                "null-pid": "child_pid",
                "null-birth": "child_start_token",
                "false-reaped-string": "reaped",
            }[fault]
            changed = "1" if fault == "false-reaped-string" else None
            value["jobs"]["job10"][field] = changed
            evidence["records"][0]["classification_work"]["new_job_evidence"][0][field] = changed
        body = json.dumps(value).encode()
        (directory / name).write_bytes(body)
        next(c for c in evidence["companions"] if c["path"] == name)["sha256"] = sha(body)
    elif fault == "consumer-hash":
        evidence["cleanup"]["consumer_state"]["result_sha256"] = "0" * 64
    with pytest.raises(ValueError):
        tools["cold_report"](root, publish(evidence), spec, candidate, source)


def test_cold_proof_preserves_actual_sqlite_integer_reaped_flag(cold_proof):
    tools, root, spec, candidate, source, evidence, publish = cold_proof
    directory = root / ".issue-11-evidence/issue160-profile-performance/chromium-synthetic"
    path = directory / "worker-observation.json"
    observer = json.loads(path.read_bytes())
    for job in observer["jobs"].values():
        job["reaped"] = 1
    body = json.dumps(observer).encode()
    path.write_bytes(body)
    next(c for c in evidence["companions"] if c["path"] == path.name)["sha256"] = sha(body)
    assert (
        tools["cold_report"](root, publish(evidence), spec, candidate, source)["cold_samples"] == 5
    )


def test_canonical_recipe_requires_new_four_phase_contract():
    q = runpy.run_path(str(ASSETS / "qualification.py.txt"))
    old = json.loads((ASSETS / "c4-candidate5-recipe.json").read_bytes())
    builder = runpy.run_path(str(ASSETS / "release-recipe.py.txt"))
    new = builder["build_recipe"](ROOT, "synthetic-guard-only", "0.40.0", old["preceding_reader"])
    assert len(new["steps"]) == 43
    assert len(new["browser_campaigns"]) == 4
    assert new["environment"]["NEISTRA_PROFILE_REQUIRE_COLD"] == "1"
    q["validate_recipe_contract"](new, ROOT)
    with pytest.raises(AssertionError):
        q["validate_recipe_contract"](old, ROOT)
