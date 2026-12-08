"""Synthetic metadata controls; no real archives, stores or scientific inputs."""

from __future__ import annotations

import argparse
import copy
import gzip
import json
import os
import runpy
import subprocess
import sys
from pathlib import Path
from typing import Any, cast

import pytest

from tests.support import ligand_profiles_reader_qualification as reader
from tests.support import ligand_workflow_predecessor as adapter


def encoded(value: Any) -> bytes:
    return (json.dumps(value, sort_keys=True, allow_nan=False) + "\n").encode()


@pytest.fixture
def baseline(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    current, previous = tmp_path / "current", tmp_path / "previous"
    current.mkdir()
    previous.mkdir()
    monkeypatch.chdir(current)
    directory = current / adapter.DIRECTORY
    directory.mkdir(parents=True)
    reports: dict[str, Any] = {}
    inventory_specs: list[dict[str, Any]] = []
    records: list[dict[str, Any]] = []
    windows: list[dict[str, Any]] = []
    exclusions = []
    for project, count, skips in (("chromium", 386, 9), ("mobile-chromium", 384, 66)):
        specs = []
        for index in range(count):
            title = f"synthetic case {index}"
            status = "skipped" if index < skips else "passed"
            identity = f"[{project}] \u203a tests/e2e/synthetic.spec.ts \u203a {title}"
            if status == "skipped":
                exclusions.append(identity)
            spec: dict[str, Any] = {
                "title": title,
                "file": "synthetic.spec.ts",
                "tests": [
                    {
                        "projectName": project,
                        "expectedStatus": status,
                        "results": [{"status": status, "retry": 0, "duration": 1}],
                    }
                ],
            }
            specs.append(spec)
            inventory_spec = copy.deepcopy(spec)
            inventory_spec["tests"][0].pop("results")
            inventory_spec["tests"][0]["expectedStatus"] = "passed"
            inventory_specs.append(inventory_spec)
            records.append(
                {
                    "identity": identity,
                    "file": "synthetic.spec.ts",
                    "project": project,
                    "title": title,
                    "status": status,
                    "expected_status": status,
                    "retries": 0,
                    "duration_ms": 1,
                    "observed_retry": 0,
                    "inventory_position": len(records) + 1,
                    "window": "full-suite-" + project,
                    "window_ordinal": index + 1,
                    "literal_report": (
                        f"docs/assets/entry-filters/c5-master3-full-suite-{project}-browser.json"
                    ),
                }
            )
        reports[project] = {
            "config": {"workers": 1, "fullyParallel": False},
            "errors": [],
            "suites": [{"title": "synthetic.spec.ts", "specs": specs, "suites": []}],
            "stats": {"expected": count - skips, "skipped": skips, "unexpected": 0, "flaky": 0},
        }
        windows.append(
            {
                "window": "full-suite-" + project,
                "project": project,
                "literal_report": (
                    f"docs/assets/entry-filters/c5-master3-full-suite-{project}-browser.json"
                ),
                "literal_report_sha256": "",
                "cases": count,
                "passed": count - skips,
                "existing_exclusions": skips,
                "lossless_log": (
                    f"docs/assets/entry-filters/c5-master3-full-suite-{project}-campaign.log.gz"
                ),
                "lossless_log_sha256": "a" * 64,
            }
        )
    exclusions.sort()
    inventory = {"errors": [], "suites": [{"title": "synthetic", "specs": inventory_specs}]}
    index_record = {
        "format": "ordered-ordinary-browser-index-v1",
        "candidate": adapter.COMMIT,
        "inventory_sha256": "",
        "windows": windows,
        "records": records,
        "passed": 695,
        "existing_exclusions": exclusions,
        "complete_ordinary_inventory_executed": True,
        "scope": "Synthetic metadata, never a combined provider execution",
    }
    proofs = []
    for project in adapter.PROJECTS:
        proofs.append(
            {
                "project": project,
                "window": "full-suite-" + project,
                "worker_boundary": {
                    "format": "ordinary-worker-boundary-proof-v1",
                    "candidate": adapter.COMMIT,
                    "window": project,
                    "actual_wait_exit": 0,
                },
                "store_before_sha256": None if project == "chromium" else "b" * 64,
                "store_after_sha256": "b" * 64,
                "store_root_identity": {"device": 1, "inode": 2},
                "store_nodes_after": 1,
                "store_continuity_before": None
                if project == "chromium"
                else {
                    "previous_window": "full-suite-chromium",
                    "previous_snapshot_sha256": "b" * 64,
                    "current_snapshot_sha256": "b" * 64,
                    "same_root_identity": True,
                    "complete_file_inventory_equal": True,
                },
            }
        )
    summary = {
        "commit": adapter.COMMIT,
        "application_version": adapter.VERSION,
        "source_digest": adapter.SOURCE_DIGEST,
        "source_count": 1339,
        "complete_steps": 43,
        "python_skips": 0,
        "new_exclusions": 0,
        "failures_flakes_retries": 0,
        "browser_inventory_count": 770,
        "browser_passed": 695,
        "browser_exclusions": 75,
        "complete_browser_inventory_executed": True,
        "existing_exclusion_identities_unchanged": True,
        "clean_start": True,
        "sources_unchanged": True,
        "source_inventory_unchanged": True,
        "all_lossless_log_hashes_valid": True,
        "browser_evidence_format": "serial-runner-windows-v1",
        "ordinary_window_reports": windows,
        "ordinary_window_proofs": proofs,
        "browser_inventory_sha256": "",
        "ordinary_browser_index": {},
        "mandatory_browser_campaign_sha256": "c" * 64,
        "isolated_cold_campaigns": [
            {
                "directory": project,
                "cold_samples": 5,
                "warm_samples": 20,
                "attachment_sha256": "d" * 64,
            }
            for project in adapter.PROJECTS
        ],
        "preceding_browser_baseline": {
            "excluded_identities": exclusions,
            "excluded_identities_sha256": adapter.digest(json.dumps(exclusions).encode()),
        },
    }
    packaging = {
        "kind": "gate packages",
        "application_version": adapter.VERSION,
        "qualified_commit": adapter.COMMIT,
        "source_digest": adapter.SOURCE_DIGEST,
        "all_archive_hashes_and_crc_verified": True,
        "summary": summary,
    }
    provenance: dict[str, Any] = {
        "schema": "released040-predecessor-baseline-v1",
        "predecessor": adapter.predecessor_identity(),
        "members": {},
        "reports": [],
        "publication_verification": {},
    }
    host: dict[str, Any] = {
        "current": current,
        "previous": previous,
        "summary": summary,
        "inventory": inventory,
        "index": index_record,
        "reports": reports,
        "packaging": packaging,
        "provenance": provenance,
    }

    def pin(path: str, body: bytes) -> dict[str, Any]:
        file = current / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(body)
        return {"path": path, "bytes": len(body), "sha256": adapter.digest(body)}

    def seal() -> None:
        body = encoded(provenance)
        pin(adapter.DIRECTORY + "provenance.json", body)
        monkeypatch.setattr(adapter, "PROVENANCE_SHA256", adapter.digest(body))

    def persist() -> None:
        report_bodies = {project: encoded(value) for project, value in reports.items()}
        for window, project in zip(windows, adapter.PROJECTS, strict=True):
            window["literal_report_sha256"] = adapter.digest(report_bodies[project])
        inventory_body = encoded(inventory)
        index_record["inventory_sha256"] = summary["browser_inventory_sha256"] = adapter.digest(
            inventory_body
        )
        index_body = encoded(index_record)
        summary["ordinary_browser_index"] = {
            "path": "docs/assets/entry-filters/c5-master3-browser-index.json",
            "format": "ordered-ordinary-browser-index-v1",
            "sha256": adapter.digest(index_body),
        }
        packaging["summary"] = summary
        contents = {
            "summary": encoded(summary),
            "inventory": inventory_body,
            "index": index_body,
            "packaging": encoded(packaging),
            **{project: gzip.compress(body, mtime=0) for project, body in report_bodies.items()},
        }
        public: dict[str, Any] = {
            "c5-master3-qualified-01.zip": {
                "name": "c5-master3-qualified-01.zip",
                "bytes": 1000,
                "sha256": "1" * 64,
                "asset_id": 1,
            },
            "c5-master3-qualified-02.zip": {
                "name": "c5-master3-qualified-02.zip",
                "bytes": 2000,
                "sha256": "2" * 64,
                "asset_id": 2,
            },
            "c5-master3-packaging.json": {
                "name": "c5-master3-packaging.json",
                "bytes": len(contents["packaging"]),
                "sha256": adapter.digest(contents["packaging"]),
                "asset_id": 3,
            },
        }
        for role, alias in adapter.MEMBERS.items():
            member_pin = pin(adapter.DIRECTORY + alias, contents[role])
            origin_asset, origin_member = adapter.ORIGINS[role]
            provenance["members"][role] = {
                **member_pin,
                "path": alias,
                "origin": {
                    "public_asset": public[origin_asset],
                    "archive_members": []
                    if origin_member is None
                    else [{**member_pin, "path": origin_member}],
                },
            }
        provenance["reports"] = [
            {
                "project": project,
                "member": project,
                "original_sha256": adapter.digest(report_bodies[project]),
            }
            for project in adapter.PROJECTS
        ]
        assets: list[dict[str, Any]] = []
        for asset in public.values():
            assets.append(
                {
                    "name": asset["name"],
                    "bytes": asset["bytes"],
                    "sha256": asset["sha256"],
                    "remote_asset_id": asset["asset_id"],
                    "anonymous_without_credentials": True,
                    "http_status": 200,
                    "read_through_eof": True,
                    "public_url": "https://github.com/ManuelSe/Neistra/releases/download/v0.40.0/"
                    + asset["name"],
                    "format_verification": {"strict_top_level_JSON": True}
                    if asset["name"].endswith(".json")
                    else {"strict_qualified_recursive_zip_gzip_manifest_verification": True},
                }
            )
        assets.extend(
            {
                "name": f"synthetic-{n}.json",
                "bytes": 1,
                "sha256": "0" * 64,
                "remote_asset_id": n + 4,
                "anonymous_without_credentials": True,
                "http_status": 200,
                "read_through_eof": True,
            }
            for n in range(135)
        )
        assets[-1]["bytes"] += 8669408482 - sum(row["bytes"] for row in assets)
        readback = {
            "status": "ANONYMOUS_PUBLIC_BODY_READBACK_VERIFIED",
            "version": adapter.VERSION,
            "tag": adapter.TAG,
            "qualified_master": adapter.COMMIT,
            "release_id": 470641882,
            "asset_count": 138,
            "all_asset_bytes": 8669408482,
            "all_assets_read_through_EOF": True,
            "all_checksum_sidecars_bound": True,
            "exact_expected_inventory_and_upload_ID_binding": True,
            "diagnostic_all_nested_formats_valid": False,
            "assets": assets,
        }
        final = {
            "status": "COMPLETE_METADATA_SNAPSHOT_MATCHES_EXPECTED_ASSETS_NO_BODY_DOWNLOAD",
            "qualified_master": adapter.COMMIT,
            "release_id": 470641882,
            "asset_count": 138,
            "asset_ids": {row["name"]: row["remote_asset_id"] for row in assets},
        }
        proof = {
            "release_id": 470641882,
            "published": True,
            "published_at": "2026-12-05T21:18:08Z",
            "draft": False,
            "prerelease": False,
            "annotated_tag_object": adapter.TAG_OBJECT,
            "qualified_master": adapter.COMMIT,
            "reachable_on_remote_master": True,
            "anonymous_readback": pin("proof/anonymous.json", encoded(readback)),
            "final_metadata": pin("proof/final.json", encoded(final)),
            "all_assets_read_through_EOF": True,
            "all_baseline_origin_archive_crcs_and_manifests_valid": True,
            "diagnostic_all_nested_formats_valid": False,
        }
        provenance["publication_verification"] = proof
        host.update(readback=readback, final=final)
        seal()

    persist()
    host.update(persist=persist, seal=seal, pin=pin)
    host["preceding"] = {
        "root": str(previous),
        "version": adapter.VERSION,
        "tag": adapter.TAG,
        "commit": adapter.COMMIT,
    }
    host["load"] = lambda: adapter.load_released040_baseline(current, host["preceding"])
    return host


def test_two_literal_reports_and_all_declared_members_are_retained(
    baseline: dict[str, Any],
) -> None:
    binding = baseline["load"]()
    assert (
        binding["browser_inventory_count"],
        binding["browser_passed"],
        binding["browser_exclusions"],
    ) == (770, 695, 75)
    assert "browser" not in binding
    assert len(binding["data_files"]) == 9
    assert [row["cases"] for row in binding["ordinary_window_reports"]] == [386, 384]


def test_listing_passed_status_does_not_replace_75_runtime_skip_declarations(
    baseline: dict[str, Any],
) -> None:
    specs = baseline["inventory"]["suites"][0]["specs"]
    assert all(spec["tests"][0]["expectedStatus"] == "passed" for spec in specs)
    skipped = [row for row in baseline["index"]["records"] if row["status"] == "skipped"]
    assert len(skipped) == 75 and all(row["expected_status"] == "skipped" for row in skipped)
    assert baseline["load"]()["browser_exclusions"] == 75


@pytest.mark.parametrize(
    "fault", ["new-skip", "replacement-skip", "stale-index", "runtime-expected"]
)
def test_runtime_exclusions_and_expected_status_remain_exact(
    baseline: dict[str, Any], fault: str
) -> None:
    cases = baseline["reports"]["chromium"]["suites"][0]["specs"]
    index_records = baseline["index"]["records"]
    if fault == "runtime-expected":
        cases[0]["tests"][0]["expectedStatus"] = "passed"
    elif fault == "stale-index":
        index_records[0]["expected_status"] = "passed"
    else:
        case = cases[9]["tests"][0]
        case["expectedStatus"] = case["results"][0]["status"] = "skipped"
        index_records[9]["expected_status"] = index_records[9]["status"] = "skipped"
        if fault == "replacement-skip":
            # Preserve every aggregate and the literal/index join. Only the
            # identity of an original exclusion changes, which must still refuse.
            original = cases[0]["tests"][0]
            original["expectedStatus"] = original["results"][0]["status"] = "passed"
            index_records[0]["expected_status"] = index_records[0]["status"] = "passed"
            baseline["index"]["existing_exclusions"] = sorted(
                row["identity"] for row in index_records if row["status"] == "skipped"
            )
        else:
            baseline["reports"]["chromium"]["stats"].update(expected=376, skipped=10)
            baseline["index"]["windows"][0].update(passed=376, existing_exclusions=10)
    baseline["persist"]()
    with pytest.raises(AssertionError):
        baseline["load"]()


@pytest.mark.parametrize("fault", ["unset", "wrong-pin", "changed-member", "symlink"])
def test_unqualified_inputs_refuse(
    baseline: dict[str, Any], monkeypatch: pytest.MonkeyPatch, fault: str
) -> None:
    if fault in {"unset", "wrong-pin"}:
        monkeypatch.setattr(adapter, "PROVENANCE_SHA256", None if fault == "unset" else "0" * 64)
    else:
        path = baseline["current"] / adapter.DIRECTORY / adapter.SUMMARY
        if fault == "changed-member":
            path.write_bytes(b"{}")
        else:
            target = path.with_name("outside.json")
            target.write_bytes(path.read_bytes())
            path.unlink()
            path.symlink_to(target)
    with pytest.raises(AssertionError):
        baseline["load"]()


@pytest.mark.parametrize(
    "fault",
    [
        "missing-member",
        "extra-member",
        "unsafe-member",
        "wrong-origin",
        "wrong-origin-hash",
        "wrong-object",
        "terminal-runtime",
        "invented-publication-field",
        "missing-report",
        "swapped-reports",
        "wrong-original-hash",
        "combined-report",
    ],
)
def test_closed_provenance_refuses_rebound_semantic_faults(
    baseline: dict[str, Any], fault: str
) -> None:
    p = baseline["provenance"]
    if fault == "missing-member":
        del p["members"]["index"]
    elif fault == "extra-member":
        p["members"]["extra"] = copy.deepcopy(p["members"]["summary"])
    elif fault == "unsafe-member":
        p["members"]["summary"]["path"] = "../summary.json"
    elif fault == "wrong-origin":
        p["members"]["summary"]["origin"]["archive_members"][0]["path"] = "guessed/summary.json"
    elif fault == "wrong-origin-hash":
        p["members"]["summary"]["origin"]["public_asset"]["sha256"] = "0" * 64
    elif fault == "wrong-object":
        p["publication_verification"]["annotated_tag_object"] = "0" * 40
    elif fault == "terminal-runtime":
        p["predecessor"]["commit"] = "f" * 40
    elif fault == "invented-publication-field":
        p["publication_verification"]["helper_override"] = "other.py"
    elif fault == "missing-report":
        p["reports"].pop()
    elif fault == "swapped-reports":
        p["reports"].reverse()
    elif fault == "wrong-original-hash":
        p["reports"][0]["original_sha256"] = "0" * 64
    else:
        p["reports"] = [{"project": "combined", "member": "chromium", "original_sha256": "0" * 64}]
    baseline["seal"]()
    with pytest.raises(AssertionError):
        baseline["load"]()


@pytest.mark.parametrize(
    "fault",
    ["final-ID", "EOF", "sidecar", "origin-ID", "origin-format", "receipt-pin", "broad-validity"],
)
def test_publication_receipts_refuse_independently_rebound_faults(
    baseline: dict[str, Any], fault: str
) -> None:
    proof = baseline["provenance"]["publication_verification"]
    if fault == "final-ID":
        baseline["final"]["asset_ids"]["c5-master3-qualified-01.zip"] += 1
    elif fault == "EOF":
        baseline["readback"]["assets"][0]["read_through_eof"] = False
    elif fault == "sidecar":
        baseline["readback"]["all_checksum_sidecars_bound"] = False
    elif fault == "origin-ID":
        baseline["provenance"]["members"]["summary"]["origin"]["public_asset"]["asset_id"] = 999
    elif fault == "origin-format":
        baseline["readback"]["assets"][0]["format_verification"] = {
            "strict_qualified_recursive_zip_gzip_manifest_verification": False
        }
    elif fault == "broad-validity":
        proof["diagnostic_all_nested_formats_valid"] = True
    proof["anonymous_readback"] = baseline["pin"](
        "proof/anonymous.json", encoded(baseline["readback"])
    )
    proof["final_metadata"] = baseline["pin"]("proof/final.json", encoded(baseline["final"]))
    if fault == "receipt-pin":
        proof["final_metadata"]["sha256"] = "0" * 64
    baseline["seal"]()
    with pytest.raises(AssertionError):
        baseline["load"]()


@pytest.mark.parametrize(
    "fault",
    [
        "retry",
        "retry-field",
        "error",
        "wrong-runner",
        "parallel",
        "failed",
        "missing-case",
        "duplicate-case",
        "index-order",
        "index-status",
        "window-order",
        "exclusion",
        "inventory-order",
        "candidate",
        "summary-source",
        "new-exclusion",
        "cold",
        "wait",
        "continuity",
        "log-binding",
    ],
)
def test_literal_report_and_index_faults_refuse(baseline: dict[str, Any], fault: str) -> None:
    report = baseline["reports"]["chromium"]
    case = report["suites"][0]["specs"][0]["tests"][0]
    index = baseline["index"]
    summary = baseline["summary"]
    if fault == "retry":
        case["results"].append(copy.deepcopy(case["results"][0]))
    elif fault == "retry-field":
        case["results"][0]["retry"] = 1
    elif fault == "error":
        report["errors"] = [{"message": "synthetic error"}]
    elif fault == "wrong-runner":
        case["projectName"] = "mobile-chromium"
    elif fault == "parallel":
        report["config"]["fullyParallel"] = True
    elif fault == "failed":
        case["results"][0]["status"] = "failed"
    elif fault == "missing-case":
        report["suites"][0]["specs"].pop()
    elif fault == "duplicate-case":
        report["suites"][0]["specs"].append(copy.deepcopy(report["suites"][0]["specs"][0]))
    elif fault == "index-order":
        index["records"][0], index["records"][1] = index["records"][1], index["records"][0]
    elif fault == "index-status":
        index["records"][0]["status"] = "passed"
    elif fault == "window-order":
        index["windows"].reverse()
    elif fault == "exclusion":
        summary["preceding_browser_baseline"]["excluded_identities"] = ["invented"]
    elif fault == "inventory-order":
        specs = baseline["inventory"]["suites"][0]["specs"]
        specs[0], specs[1] = specs[1], specs[0]
    elif fault == "candidate":
        index["candidate"] = "0" * 40
    elif fault == "summary-source":
        summary["source_digest"] = "0" * 64
    elif fault == "new-exclusion":
        summary["new_exclusions"] = 1
    elif fault == "cold":
        summary["isolated_cold_campaigns"][0]["cold_samples"] = 4
    elif fault == "wait":
        summary["ordinary_window_proofs"][0]["worker_boundary"]["actual_wait_exit"] = 1
    elif fault == "continuity":
        summary["ordinary_window_proofs"][1]["store_before_sha256"] = "0" * 64
    else:
        index["windows"][0]["lossless_log_sha256"] = "not-a-hash"
    baseline["persist"]()
    with pytest.raises(AssertionError):
        baseline["load"]()


@pytest.mark.parametrize("body", [b'{"a":1,"a":2}', b'{"a":NaN}', b'{"a":1e999}'])
def test_strict_metadata_refuses_duplicate_and_nonfinite(body: bytes) -> None:
    with pytest.raises((AssertionError, ValueError)):
        adapter.strict_json(body)


@pytest.mark.parametrize("inherited", [False, True])
def test_optimization_refuses_before_retained_input_or_helper_evaluation(inherited: bool) -> None:
    environment = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(("NEISTRA_", "MOLWEAVE_"))
        and key not in {"PYTHONPATH", "PYTHONOPTIMIZE", "DATABASE_URL"}
    }
    if inherited:
        environment["PYTHONOPTIMIZE"] = "1"
    code = (
        "import runpy; from pathlib import Path; "
        "Path.read_bytes=lambda *args: (_ for _ in ()).throw(RuntimeError('RETAINED_IO_REACHED')); "
        f"runpy.run_path({str(Path(adapter.__file__).resolve())!r})"
    )
    result = subprocess.run(
        [sys.executable, *([] if inherited else ["-O"]), "-B", "-c", code],
        env=environment,
        capture_output=True,
        check=False,
    )
    assert result.returncode != 0
    assert b"requires assertions enabled" in result.stderr
    assert b"RETAINED_IO_REACHED" not in result.stderr


@pytest.fixture
def catalogue(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    current, previous = tmp_path / "current", tmp_path / "previous"
    current.mkdir()
    previous.mkdir()
    monkeypatch.chdir(current)
    helper_body = b"# Synthetic helper; evaluated only through a controlled test double.\n"
    helper = current / adapter.CATALOGUE_HELPER
    helper.parent.mkdir(parents=True)
    helper.write_bytes(helper_body)
    names = [adapter.CATALOGUE_HELPER, *(f"tests/synthetic-{n}.py" for n in range(1338))]
    mapping = {}
    for name in names:
        body = helper_body if name == adapter.CATALOGUE_HELPER else b"synthetic source\n"
        path = previous / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)
        mapping[name] = adapter.digest(body)
    monkeypatch.setattr(
        adapter, "SOURCE_DIGEST", adapter.digest(json.dumps(mapping, sort_keys=True).encode())
    )
    state: dict[str, Any] = {
        "kind": "tag",
        "object": adapter.TAG_OBJECT,
        "commit": adapter.COMMIT,
        "literal": helper_body,
        "mapping": mapping,
        "loaded": [],
        "ancestry": True,
    }

    def git(command: list[str], **kwargs: Any) -> str | bytes:
        assert kwargs["cwd"] == current
        if command[1:3] == ["cat-file", "-t"]:
            return cast(str, state["kind"])
        if command[1] == "rev-parse":
            return cast(str, state["commit"] if command[2].endswith("^{}") else state["object"])
        assert command == ["git", "show", f"{adapter.TAG}:{adapter.CATALOGUE_HELPER}"]
        return cast(bytes, state["literal"])

    def ancestry(command: list[str], **kwargs: Any) -> subprocess.CompletedProcess[bytes]:
        assert kwargs["cwd"] == current
        if not state["ancestry"]:
            raise subprocess.CalledProcessError(1, command)
        return subprocess.CompletedProcess(command, 0)

    def run_path(path: str) -> dict[str, Any]:
        state["loaded"].append(path)
        assert path == str(helper)
        return {"tagged_identities": lambda tag, root: copy.deepcopy(state["mapping"])}

    monkeypatch.setattr(subprocess, "check_output", git)
    monkeypatch.setattr(subprocess, "run", ancestry)
    monkeypatch.setattr(runpy, "run_path", run_path)
    receipt = tmp_path / "receipt.json"
    record = {"tag": adapter.TAG, "commit": adapter.COMMIT, "files": copy.deepcopy(mapping)}
    binding = {
        "predecessor": adapter.predecessor_identity(),
        "publication_verification": {"annotated_tag_object": adapter.TAG_OBJECT},
    }
    preceding = {
        "root": str(previous),
        "version": adapter.VERSION,
        "tag": adapter.TAG,
        "commit": adapter.COMMIT,
    }

    def call() -> dict[str, str]:
        receipt.write_bytes(encoded(record))
        return adapter.verify_released040_catalogue(
            current, preceding, receipt, cast(adapter.Baseline040Binding, binding)
        )

    return {
        "call": call,
        "state": state,
        "record": record,
        "helper": helper,
        "previous": previous,
        "current": current,
        "mapping": mapping,
        "preceding": preceding,
        "receipt": receipt,
        "binding": binding,
    }


def test_complete_1339_catalogue_and_exact_digest_encoding(catalogue: dict[str, Any]) -> None:
    assert catalogue["call"]() == catalogue["mapping"]
    assert len(catalogue["mapping"]) == 1339
    assert catalogue["state"]["loaded"] == [str(catalogue["helper"])]


@pytest.mark.parametrize(
    "fault",
    [
        "missing",
        "extra",
        "wrong-hash",
        "extraction",
        "symlink",
        "helper",
        "tag-kind",
        "tag-object",
        "runtime",
        "ancestry",
        "receipt-tag",
        "receipt-runtime",
        "source-digest",
    ],
)
def test_catalogue_faults_refuse_without_fallback(
    catalogue: dict[str, Any], monkeypatch: pytest.MonkeyPatch, fault: str
) -> None:
    if fault == "missing":
        catalogue["record"]["files"].pop("tests/synthetic-0.py")
    elif fault == "extra":
        catalogue["record"]["files"]["unexpected.py"] = "0" * 64
    elif fault == "wrong-hash":
        catalogue["record"]["files"]["tests/synthetic-0.py"] = "0" * 64
    elif fault in {"extraction", "symlink"}:
        path = catalogue["previous"] / "tests/synthetic-0.py"
        if fault == "extraction":
            path.write_bytes(b"wrong")
        else:
            path.unlink()
            path.symlink_to(catalogue["previous"] / "tests/synthetic-1.py")
    elif fault == "helper":
        catalogue["helper"].write_bytes(b"unqualified")
    elif fault in {"tag-kind", "tag-object", "runtime"}:
        catalogue["state"][
            {"tag-kind": "kind", "tag-object": "object", "runtime": "commit"}[fault]
        ] = "0" * 40
    elif fault == "ancestry":
        catalogue["state"]["ancestry"] = False
    elif fault == "receipt-tag":
        catalogue["record"]["tag"] = "v0.39.0"
    elif fault == "receipt-runtime":
        catalogue["record"]["commit"] = "f" * 40
    else:
        monkeypatch.setattr(adapter, "SOURCE_DIGEST", "0" * 64)
    with pytest.raises((AssertionError, subprocess.CalledProcessError)):
        catalogue["call"]()
    if fault in {"helper", "tag-kind", "tag-object", "runtime", "ancestry"}:
        assert catalogue["state"]["loaded"] == []


def test_explicit_reader_dispatch_preserves_final_whole_map_check(
    catalogue: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    host = catalogue
    events = []

    def select(path: str) -> dict[str, Any]:
        assert path == str(host["current"] / "tests/support/ligand_workflow_predecessor.py")
        events.append("040")
        return {
            "load_released040_baseline": lambda *args: host["binding"],
            "verify_released040_catalogue": lambda *args: host["call"](),
            "extracted_identities": adapter.extracted_identities,
        }

    monkeypatch.setattr(runpy, "run_path", select)
    # Catalogue helper evaluation is separately covered above; dispatch uses an
    # already qualified map and retains the wrapper's original final checks.
    host["call"] = lambda: host["mapping"]
    host["receipt"].write_bytes(encoded(host["record"]))
    result = reader.verify_predecessor(
        host["current"],
        host["previous"],
        host["receipt"],
        adapter.VERSION,
        adapter.TAG,
        adapter.COMMIT,
    )
    assert result["files"] == 1339 and events == ["040"]


@pytest.mark.parametrize("version", ["0.37.0", "0.38.0", "0.39.0"])
def test_existing_reader_dispatch_keeps_its_original_helpers(
    catalogue: dict[str, Any], monkeypatch: pytest.MonkeyPatch, version: str
) -> None:
    host = catalogue
    loaded = []
    expected_path = (
        "docs/assets/entry-filters/qualification.py.txt"
        if version == "0.39.0"
        else "docs/assets/ligand-profiles/qualification.py.txt"
    )

    def select(path: str) -> dict[str, Any]:
        loaded.append(path)
        assert path == str(host["current"] / expected_path)
        return {
            "preceding_browser_baseline": lambda *args: {"historical": True},
            "verify_predecessor_catalogue": lambda *args: host["mapping"],
            "tagged_identities": lambda *args: host["mapping"],
            "extracted_identities": adapter.extracted_identities,
        }

    monkeypatch.setattr(runpy, "run_path", select)
    host["record"]["tag"] = "v" + version
    host["receipt"].write_bytes(encoded(host["record"]))
    result = reader.verify_predecessor(
        host["current"], host["previous"], host["receipt"], version, "v" + version, adapter.COMMIT
    )
    assert result["files"] == 1339 and loaded == [str(host["current"] / expected_path)]


@pytest.mark.parametrize("command", ["editing-run", "run"])
def test_040_coordinator_refusal_precedes_workspace_and_actor_work(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, command: str
) -> None:
    current, previous = tmp_path / "current", tmp_path / "previous"
    current.mkdir()
    previous.mkdir()
    workspace = tmp_path / "uncreated"
    events = []

    def refuse(*args: Any) -> Any:
        assert args[3:] == (adapter.VERSION, adapter.TAG, adapter.COMMIT)
        events.append("040")
        raise AssertionError("synthetic catalogue refusal")

    monkeypatch.chdir(current)
    monkeypatch.setattr(reader, "verify_migration_sources", lambda *args: {})
    monkeypatch.setattr(reader, "verify_predecessor", refuse)
    args = argparse.Namespace(
        compatibility_protocol=reader.PROTOCOL,
        command=command,
        current_root=current,
        previous_root=previous,
        python=current / ".venv/bin/python",
        current_version="0.41.0",
        previous_version=adapter.VERSION,
        previous_tag=adapter.TAG,
        previous_commit=adapter.COMMIT,
        previous_receipt=tmp_path / "receipt.json",
        workspace=workspace,
    )
    with pytest.raises(AssertionError, match="synthetic catalogue refusal"):
        reader.run(args)
    assert events == ["040"] and not workspace.exists()


@pytest.mark.parametrize("suite", ["editing", "properties"])
@pytest.mark.parametrize(
    ("phase", "slot"),
    [
        ("produce-current", "current"),
        ("old-write", "previous"),
        ("reopen-current", "current"),
        ("worker-once", "current"),
        ("worker-once", "previous"),
    ],
)
def test_040_authorized_actor_refusal_precedes_application_work(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, suite: str, phase: str, slot: str
) -> None:
    current, previous, workspace = (tmp_path / name for name in ("current", "previous", "work"))
    for path in (current, previous, workspace):
        path.mkdir()
    receipt = tmp_path / "receipt.json"
    receipt.write_bytes(b"synthetic source receipt")
    selected = current if slot == "current" else previous
    version = "0.41.0" if slot == "current" else adapter.VERSION
    authority = {
        "protocol": reader.PROTOCOL,
        "workspace": str(workspace),
        "current_root": str(current),
        "previous_root": str(previous),
        "previous_receipt": str(receipt),
        "previous_version": adapter.VERSION,
        "tag": adapter.TAG,
        "commit": adapter.COMMIT,
        "verified": {},
        "wrapper_sha256": reader.digest(reader.HERE.read_bytes()),
        "worker_slots": {
            label: {
                "root": str(root),
                "version": "0.41.0" if label == "current" else adapter.VERSION,
                "receipt": None if label == "current" else str(receipt),
                "receipt_sha256": None
                if label == "current"
                else reader.digest(receipt.read_bytes()),
            }
            for label, root in (("current", current), ("previous", previous))
        },
    }
    authorization = tmp_path / "authority.json"
    authorization.write_bytes(encoded(authority))
    args = argparse.Namespace(
        compatibility_protocol=reader.PROTOCOL,
        phase=phase,
        suite=suite,
        worker_slot=slot,
        root=selected,
        workspace=workspace,
        expected_version=version,
        previous_version=adapter.VERSION,
        previous_tag=adapter.TAG,
        previous_commit=adapter.COMMIT,
        receipt=receipt if slot == "previous" else None,
        authorization=authorization,
    )
    events = []

    def refuse(*values: Any) -> Any:
        assert Path.cwd() == current
        assert values == (current, previous, receipt, adapter.VERSION, adapter.TAG, adapter.COMMIT)
        events.append("040")
        raise AssertionError("synthetic catalogue refusal")

    def forbidden() -> Any:
        pytest.fail("Application work entered before catalogue verification")

    monkeypatch.chdir(selected)
    monkeypatch.setattr(reader, "verify_predecessor", refuse)
    monkeypatch.setattr(reader, "editing_tools", forbidden)
    with pytest.raises(AssertionError, match="synthetic catalogue refusal"):
        reader.actor(args)
    assert events == ["040"] and Path.cwd() == selected
