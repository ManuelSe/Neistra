"""Bind the released 0.40 predecessor's literal qualification evidence.

This standard-library adapter validates retained evidence, never a molecular store
or a new scientific calculation. The runtime tag owns the catalogue; subsequent
documentation commits do not replace that authority.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import math
import re
import runpy
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, TypedDict, cast

if sys.flags.optimize:
    raise RuntimeError("Released predecessor qualification requires assertions enabled")

VERSION = "0.40.0"
TAG = "v0.40.0"
COMMIT = "9c1dfb1f9ea268d084b74fe5216f93afea72f5b9"
TAG_OBJECT = "35a07c50c53acf65ff0a73f91015c71795fd4f84"
SOURCE_COUNT = 1339
SOURCE_DIGEST = "fff4e5aa0066e8bc3db5ebf8b3d31b9acae9649341ba5d83661726249d655a31"
DIRECTORY = "docs/assets/ligand-workflow/preceding-v040/"
CATALOGUE_HELPER = "docs/assets/entry-filters/qualification.py.txt"
# Refuse until the actual published member/provenance preparation is qualified.
PROVENANCE_SHA256: str | None = "5ca310dfd0a70223d9e40533eb07c446f5422f9d6e066eac021356250c95ff3c"
PROJECTS = ("chromium", "mobile-chromium")
SUMMARY = "qualified-merged-summary.json"
INVENTORY = "qualified-merged-inventory.json"
INDEX = "qualified-merged-browser-index.json"
REPORTS = tuple(f"qualified-merged-{project}-browser.json.gz" for project in PROJECTS)
MEMBERS = dict(
    zip(
        ("summary", "inventory", "index", *PROJECTS, "packaging"),
        (SUMMARY, INVENTORY, INDEX, *REPORTS, "qualified-merged-packaging.json"),
        strict=True,
    )
)
ORIGINS = {
    "summary": ("c5-master3-qualified-02.zip", "gate/c5-master3-summary.json"),
    "inventory": ("c5-master3-qualified-01.zip", "gate/c5-master3-browser-inventory.json"),
    "index": ("c5-master3-qualified-01.zip", "gate/c5-master3-browser-index.json"),
    "chromium": (
        "c5-master3-qualified-01.zip",
        "gate/c5-master3-full-suite-chromium-browser.json.gz",
    ),
    "mobile-chromium": (
        "c5-master3-qualified-02.zip",
        "gate/c5-master3-full-suite-mobile-chromium-browser.json.gz",
    ),
    "packaging": ("c5-master3-packaging.json", None),
}


class SourcePin(TypedDict):
    path: str
    bytes: int
    sha256: str


class PredecessorSpec(TypedDict):
    root: str
    version: str
    tag: str
    commit: str


class Baseline040Binding(TypedDict):
    predecessor: dict[str, Any]
    data_files: dict[str, dict[str, Any]]
    provenance: str
    summary: str
    publication_verification: dict[str, Any]
    browser_evidence_format: str
    ordinary_window_reports: list[dict[str, Any]]
    ordinary_browser_index: dict[str, Any]
    browser_inventory_count: int
    browser_passed: int
    browser_exclusions: int
    excluded_identities: list[str]
    excluded_identities_sha256: str
    inventory_identities_sha256: str


def digest(body: bytes) -> str:
    return hashlib.sha256(body).hexdigest()


def strict_json(body: bytes) -> Any:
    def pairs(rows: list[tuple[str, Any]]) -> dict[str, Any]:
        result: dict[str, Any] = {}
        for key, value in rows:
            assert key not in result, "Duplicate evidence JSON key"
            result[key] = value
        return result

    def reject(value: str) -> Any:
        raise ValueError("Nonfinite evidence JSON: " + value)

    def number(value: str) -> float:
        result = float(value)
        assert math.isfinite(result), "Nonfinite evidence JSON number"
        return result

    return json.loads(body, object_pairs_hook=pairs, parse_constant=reject, parse_float=number)


def safe_relative(name: str) -> str:
    assert isinstance(name, str) and name and "\\" not in name
    path = Path(name)
    assert not path.is_absolute() and path.as_posix() == name
    assert all(part not in {"", ".", ".."} for part in name.split("/"))
    return name


def owned_file(root: Path, name: str) -> Path:
    path = root / safe_relative(name)
    assert root.resolve() == root and path.resolve() == path
    assert path.is_file() and not path.is_symlink(), "Unsafe or missing retained input"
    return path


def file_identity(path: Path) -> dict[str, Any]:
    body = path.read_bytes()
    return {"bytes": len(body), "sha256": digest(body)}


def extracted_identities(root: Path, names: dict[str, str]) -> dict[str, str]:
    return {name: digest(owned_file(root, name).read_bytes()) for name in names}


def hash_value(value: Any) -> str:
    assert isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value)
    return value


def source_pin(value: Any) -> SourcePin:
    assert isinstance(value, dict) and set(value) == {"path", "bytes", "sha256"}
    safe_relative(value["path"])
    assert type(value["bytes"]) is int and value["bytes"] > 0
    hash_value(value["sha256"])
    return cast(SourcePin, value)


def predecessor_identity() -> dict[str, Any]:
    return {
        "version": VERSION,
        "tag": TAG,
        "commit": COMMIT,
        "annotated_tag_object": TAG_OBJECT,
        "source_count": SOURCE_COUNT,
        "source_digest": SOURCE_DIGEST,
    }


def validate_spec(root: Path, preceding: dict[str, Any]) -> None:
    assert sys.flags.optimize == 0, "Qualification assertions must remain enabled"
    assert root.resolve() == root and Path.cwd().resolve() == root
    assert all(
        preceding[key] == value
        for key, value in (("version", VERSION), ("tag", TAG), ("commit", COMMIT))
    ), "Only the exact released runtime is supported"
    previous = Path(preceding["root"])
    assert previous.resolve() == previous and previous.is_dir() and not previous.is_symlink()
    assert previous != root, "Predecessor extraction must be independent"


def git_text(root: Path, *args: str) -> str:
    return subprocess.check_output(["git", *args], cwd=root, text=True).strip()


def browser_records(browser: dict[str, Any], *, inventory: bool = False) -> list[dict[str, Any]]:
    """Retain entry-qualified provider identities and literal outcomes."""
    records: list[dict[str, Any]] = []

    def walk(suite: dict[str, Any], parents: tuple[str, ...] = ()) -> None:
        for spec in suite.get("specs", []):
            for test in spec["tests"]:
                results = [] if inventory else test["results"]
                assert inventory or len(results) == 1, "Missing or retried browser result"
                result = None if inventory else results[0]
                title = " \u203a ".join((*parents, spec["title"]))
                records.append(
                    {
                        "identity": (
                            f"[{test['projectName']}] \u203a "
                            f"tests/e2e/{spec['file']} \u203a {title}"
                        ),
                        "file": spec["file"],
                        "project": test["projectName"],
                        "title": title,
                        "status": None if result is None else result["status"],
                        "expected_status": test["expectedStatus"],
                        "retries": 0,
                        "duration_ms": None if result is None else result.get("duration"),
                        "observed_retry": None if result is None else result.get("retry"),
                    }
                )
        for child in suite.get("suites", []):
            walk(child, parents + ((suite["title"],) if suite.get("specs") else ()))

    assert not browser.get("errors"), "Provider report contains errors"
    for suite in browser["suites"]:
        walk(suite)
    return records


def validate_browser_evidence(
    summary: dict[str, Any],
    inventory: dict[str, Any],
    index: dict[str, Any],
    reports: list[tuple[str, str, dict[str, Any]]],
) -> dict[str, Any]:
    """Join two genuine reports to their published inventory and ordered index."""
    assert summary["commit"] == COMMIT and summary["application_version"] == VERSION
    for key in (
        "complete_browser_inventory_executed",
        "existing_exclusion_identities_unchanged",
        "clean_start",
        "sources_unchanged",
        "source_inventory_unchanged",
        "all_lossless_log_hashes_valid",
    ):
        assert summary[key] is True, key
    for key, expected_value in (
        ("complete_steps", 43),
        ("source_count", SOURCE_COUNT),
        ("python_skips", 0),
        ("new_exclusions", 0),
        ("failures_flakes_retries", 0),
        ("browser_inventory_count", 770),
        ("browser_passed", 695),
        ("browser_exclusions", 75),
    ):
        assert type(summary[key]) is int and summary[key] == expected_value, key
    assert summary["source_digest"] == SOURCE_DIGEST
    assert summary["browser_evidence_format"] == "serial-runner-windows-v1"
    assert index["format"] == "ordered-ordinary-browser-index-v1"
    assert index["candidate"] == COMMIT and index["complete_ordinary_inventory_executed"] is True
    assert len(index["windows"]) == len(summary["ordinary_window_reports"]) == 2
    assert [row[0] for row in reports] == list(PROJECTS), "Distinct ordered runner reports required"
    listed = browser_records(inventory, inventory=True)
    assert all(row["project"] in PROJECTS for row in listed), "Unknown inventory runner"
    ordered = [row for project in PROJECTS for row in listed if row["project"] == project]
    assert len({row["identity"] for row in ordered}) == len(ordered) == 770
    records: list[dict[str, Any]] = []
    for window_number, (project, body_sha, browser) in enumerate(reports):
        config = browser["config"]
        assert type(config["workers"]) is int and config["workers"] == 1
        assert config["fullyParallel"] is False
        observed = browser_records(browser)
        assert observed and all(row["project"] == project for row in observed)
        expected = [row for row in ordered if row["project"] == project]
        by_identity = {row["identity"]: row for row in observed}
        assert len(by_identity) == len(observed)
        assert set(by_identity) == {row["identity"] for row in expected}
        assert all(
            row["status"] in {"passed", "skipped"}
            and row["expected_status"] == row["status"]
            and type(row["observed_retry"]) is int
            and row["observed_retry"] == 0
            for row in observed
        ), "Unexpected, failed or retried browser result"
        window = index["windows"][window_number]
        assert window == summary["ordinary_window_reports"][window_number]
        assert window["project"] == project and window["window"] == "full-suite-" + project
        assert window["literal_report_sha256"] == body_sha
        safe_relative(window["literal_report"])
        safe_relative(window["lossless_log"])
        hash_value(window["lossless_log_sha256"])
        passed = sum(row["status"] == "passed" for row in observed)
        skipped = len(observed) - passed
        assert (len(expected), passed, skipped) == {
            "chromium": (386, 377, 9),
            "mobile-chromium": (384, 318, 66),
        }[project], "Released per-runner coverage or exclusions changed"
        for key, count in (
            ("cases", len(expected)),
            ("passed", passed),
            ("existing_exclusions", skipped),
        ):
            assert type(window[key]) is int and window[key] == count
        for key, count in (
            ("expected", passed),
            ("skipped", skipped),
            ("unexpected", 0),
            ("flaky", 0),
        ):
            assert type(browser["stats"][key]) is int and browser["stats"][key] == count
        for ordinal, row in enumerate(expected, 1):
            observed_row = by_identity[row["identity"]]
            # Listing owns identities/order. Runtime skip declarations are absent
            # from --list, so expected/outcome fields come from the literal run.
            records.append(
                {
                    **observed_row,
                    "inventory_position": len(records) + 1,
                    "window": window["window"],
                    "window_ordinal": ordinal,
                    "literal_report": window["literal_report"],
                }
            )
    assert records == index["records"], "Derived index is not the literal report reconciliation"
    excluded = sorted(row["identity"] for row in records if row["status"] == "skipped")
    assert len(excluded) == 75 and sum(row["status"] == "passed" for row in records) == 695
    assert excluded == index["existing_exclusions"]
    prior = summary["preceding_browser_baseline"]
    assert excluded == prior["excluded_identities"], "Published exclusion identities changed"
    excluded_sha = digest(json.dumps(excluded).encode())
    assert excluded_sha == prior["excluded_identities_sha256"]
    assert type(index["passed"]) is int and index["passed"] == 695
    cold = summary["isolated_cold_campaigns"]
    assert len(cold) == 2 and len({row["directory"] for row in cold}) == 2
    for row in cold:
        assert type(row["cold_samples"]) is int and row["cold_samples"] == 5
        assert type(row["warm_samples"]) is int and row["warm_samples"] == 20
        hash_value(row["attachment_sha256"])
    hash_value(summary["mandatory_browser_campaign_sha256"])
    proofs = summary["ordinary_window_proofs"]
    assert len(proofs) == 2
    for project, proof in zip(PROJECTS, proofs, strict=True):
        assert proof["project"] == project and proof["window"] == "full-suite-" + project
        worker = proof["worker_boundary"]
        assert worker["format"] == "ordinary-worker-boundary-proof-v1"
        assert worker["candidate"] == COMMIT and worker["window"] == project
        assert type(worker["actual_wait_exit"]) is int and worker["actual_wait_exit"] == 0
        hash_value(proof["store_after_sha256"])
        assert proof["store_root_identity"] and type(proof["store_nodes_after"]) is int
        assert proof["store_nodes_after"] > 0
    first, second = proofs
    assert first["store_before_sha256"] is None and first["store_continuity_before"] is None
    assert second["store_before_sha256"] == first["store_after_sha256"]
    assert second["store_root_identity"] == first["store_root_identity"]
    assert second["store_continuity_before"] == {
        "previous_window": "full-suite-chromium",
        "previous_snapshot_sha256": first["store_after_sha256"],
        "current_snapshot_sha256": first["store_after_sha256"],
        "same_root_identity": True,
        "complete_file_inventory_equal": True,
    }
    return {
        "browser_inventory_count": 770,
        "browser_passed": 695,
        "browser_exclusions": 75,
        "excluded_identities": excluded,
        "excluded_identities_sha256": excluded_sha,
        "inventory_identities_sha256": digest(
            json.dumps(sorted(row["identity"] for row in records)).encode()
        ),
    }


def retained_json(root: Path, value: Any, files: dict[str, dict[str, Any]]) -> dict[str, Any]:
    pin = source_pin(value)
    path = owned_file(root, pin["path"])
    actual = file_identity(path)
    assert actual == {"bytes": pin["bytes"], "sha256": pin["sha256"]}
    files[pin["path"]] = actual
    result = strict_json(path.read_bytes())
    assert isinstance(result, dict)
    return cast(dict[str, Any], result)


def publication_receipts(
    root: Path, proof: dict[str, Any], files: dict[str, dict[str, Any]]
) -> dict[str, dict[str, Any]]:
    assert set(proof) == {
        "release_id",
        "published",
        "published_at",
        "draft",
        "prerelease",
        "annotated_tag_object",
        "qualified_master",
        "reachable_on_remote_master",
        "anonymous_readback",
        "final_metadata",
        "all_assets_read_through_EOF",
        "all_baseline_origin_archive_crcs_and_manifests_valid",
        "diagnostic_all_nested_formats_valid",
    }
    assert type(proof["release_id"]) is int and proof["release_id"] == 470641882
    assert proof["published_at"] == "2026-12-05T21:18:08Z"
    assert datetime.fromisoformat(proof["published_at"].replace("Z", "+00:00")).tzinfo
    assert proof["annotated_tag_object"] == TAG_OBJECT and proof["qualified_master"] == COMMIT
    for key in (
        "published",
        "reachable_on_remote_master",
        "all_assets_read_through_EOF",
        "all_baseline_origin_archive_crcs_and_manifests_valid",
    ):
        assert proof[key] is True
    for key in ("draft", "prerelease", "diagnostic_all_nested_formats_valid"):
        assert proof[key] is False
    readback = retained_json(root, proof["anonymous_readback"], files)
    final = retained_json(root, proof["final_metadata"], files)
    assert readback["status"] == "ANONYMOUS_PUBLIC_BODY_READBACK_VERIFIED"
    assert readback["version"] == VERSION and readback["tag"] == TAG
    assert readback["qualified_master"] == final["qualified_master"] == COMMIT
    assert readback["release_id"] == final["release_id"] == 470641882
    assert readback["asset_count"] == final["asset_count"] == 138
    assert readback["all_asset_bytes"] == 8669408482
    assert final["status"] == "COMPLETE_METADATA_SNAPSHOT_MATCHES_EXPECTED_ASSETS_NO_BODY_DOWNLOAD"
    for key in (
        "all_assets_read_through_EOF",
        "all_checksum_sidecars_bound",
        "exact_expected_inventory_and_upload_ID_binding",
    ):
        assert readback[key] is True
    assert readback["diagnostic_all_nested_formats_valid"] is False
    records = readback["assets"]
    assert len(records) == 138 and sum(row["bytes"] for row in records) == 8669408482
    assert (
        len({row["name"] for row in records})
        == len({row["remote_asset_id"] for row in records})
        == 138
    )
    assert all(
        row["anonymous_without_credentials"] is True
        and row["http_status"] == 200
        and row["read_through_eof"] is True
        for row in records
    )
    assert {row["name"]: row["remote_asset_id"] for row in records} == final["asset_ids"]
    return {row["name"]: row for row in records}


def load_released040_baseline(current_root: Path, preceding: dict[str, Any]) -> Baseline040Binding:
    """Load only pinned, literal released members; never synthesize a provider run."""
    validate_spec(current_root, preceding)
    assert isinstance(PROVENANCE_SHA256, str), "Actual released 0.40 provenance is not pinned"
    hash_value(PROVENANCE_SHA256)
    provenance_name = DIRECTORY + "provenance.json"
    provenance_file = owned_file(current_root, provenance_name)
    files = {provenance_name: file_identity(provenance_file)}
    assert files[provenance_name]["sha256"] == PROVENANCE_SHA256, "Provenance pin mismatch"
    provenance = strict_json(provenance_file.read_bytes())
    assert set(provenance) == {
        "schema",
        "predecessor",
        "publication_verification",
        "members",
        "reports",
    }
    assert provenance["schema"] == "released040-predecessor-baseline-v1"
    assert provenance["predecessor"] == predecessor_identity()
    public = publication_receipts(current_root, provenance["publication_verification"], files)
    members = provenance["members"]
    assert set(members) == set(MEMBERS), "Complete distinct baseline members required"
    contents: dict[str, bytes] = {}
    physical = set()
    for role, alias in MEMBERS.items():
        member = members[role]
        assert set(member) == {"path", "bytes", "sha256", "origin"}
        pin = source_pin({key: member[key] for key in ("path", "bytes", "sha256")})
        assert pin["path"] == alias
        path = owned_file(current_root, DIRECTORY + alias)
        inode = path.stat()
        physical.add((inode.st_dev, inode.st_ino))
        body = path.read_bytes()
        files[DIRECTORY + alias] = {"bytes": len(body), "sha256": digest(body)}
        assert files[DIRECTORY + alias] == {"bytes": pin["bytes"], "sha256": pin["sha256"]}
        origin = member["origin"]
        assert set(origin) == {"public_asset", "archive_members"}
        asset = origin["public_asset"]
        assert set(asset) == {"name", "bytes", "sha256", "asset_id"}
        assert asset["name"] == ORIGINS[role][0]
        assert type(asset["bytes"]) is int and asset["bytes"] > 0
        assert type(asset["asset_id"]) is int and asset["asset_id"] > 0
        hash_value(asset["sha256"])
        observed = public[asset["name"]]
        assert {
            "bytes": observed["bytes"],
            "sha256": observed["sha256"],
            "asset_id": observed["remote_asset_id"],
        } == {key: asset[key] for key in ("bytes", "sha256", "asset_id")}
        assert observed["public_url"] == (
            "https://github.com/ManuelSe/Neistra/releases/download/" + TAG + "/" + asset["name"]
        )
        chain = origin["archive_members"]
        if role == "packaging":
            assert chain == [] and observed["format_verification"]["strict_top_level_JSON"] is True
            assert {key: member[key] for key in ("bytes", "sha256")} == {
                key: asset[key] for key in ("bytes", "sha256")
            }
        else:
            assert len(chain) == 1
            origin_pin = source_pin(chain[0])
            assert origin_pin["path"] == ORIGINS[role][1]
            assert {"bytes": origin_pin["bytes"], "sha256": origin_pin["sha256"]} == {
                key: member[key] for key in ("bytes", "sha256")
            }
            assert (
                observed["format_verification"][
                    "strict_qualified_recursive_zip_gzip_manifest_verification"
                ]
                is True
            )
        contents[role] = body
    assert len(physical) == len(MEMBERS), "Baseline members must be distinct physical files"
    summary = strict_json(contents["summary"])
    inventory = strict_json(contents["inventory"])
    index = strict_json(contents["index"])
    packaging = strict_json(contents["packaging"])
    assert packaging["kind"] == "gate packages" and packaging["application_version"] == VERSION
    assert packaging["qualified_commit"] == COMMIT and packaging["source_digest"] == SOURCE_DIGEST
    assert packaging["all_archive_hashes_and_crc_verified"] is True
    assert packaging["summary"] == summary, "Literal packaged summary differs"
    assert (
        summary["browser_inventory_sha256"]
        == index["inventory_sha256"]
        == digest(contents["inventory"])
    )
    pointer = summary["ordinary_browser_index"]
    assert pointer == {
        "path": "docs/assets/entry-filters/c5-master3-browser-index.json",
        "sha256": digest(contents["index"]),
        "format": "ordered-ordinary-browser-index-v1",
    }
    reports = provenance["reports"]
    assert isinstance(reports, list) and len(reports) == 2
    observed_reports = []
    for project, report in zip(PROJECTS, reports, strict=True):
        assert set(report) == {"project", "member", "original_sha256"}
        assert report["project"] == report["member"] == project
        body = gzip.decompress(contents[project])
        assert digest(body) == hash_value(report["original_sha256"])
        observed_reports.append((project, digest(body), strict_json(body)))
    counts = validate_browser_evidence(summary, inventory, index, observed_reports)
    return cast(
        Baseline040Binding,
        {
            "predecessor": provenance["predecessor"],
            "data_files": files,
            "provenance": provenance_name,
            "summary": DIRECTORY + SUMMARY,
            "publication_verification": provenance["publication_verification"],
            "browser_evidence_format": "serial-runner-windows-v1",
            "ordinary_window_reports": summary["ordinary_window_reports"],
            "ordinary_browser_index": pointer,
            **counts,
        },
    )


def verify_released040_catalogue(
    current_root: Path,
    preceding: dict[str, Any],
    receipt: Path,
    binding: Baseline040Binding,
) -> dict[str, str]:
    """Evaluate only the literal tagged helper, then require full map equality."""
    validate_spec(current_root, preceding)
    assert binding["predecessor"] == predecessor_identity()
    assert binding["publication_verification"]["annotated_tag_object"] == TAG_OBJECT
    tag = "refs/tags/" + TAG
    assert git_text(current_root, "cat-file", "-t", tag) == "tag"
    assert git_text(current_root, "rev-parse", tag) == TAG_OBJECT
    assert git_text(current_root, "rev-parse", tag + "^{}") == COMMIT
    subprocess.run(
        ["git", "merge-base", "--is-ancestor", COMMIT, "HEAD"],
        cwd=current_root,
        check=True,
        capture_output=True,
    )
    helper = owned_file(current_root, CATALOGUE_HELPER)
    literal = subprocess.check_output(
        ["git", "show", f"{TAG}:{CATALOGUE_HELPER}"], cwd=current_root
    )
    assert helper.read_bytes() == literal, "Released catalogue helper differs from its Git blob"
    tools = runpy.run_path(str(helper))
    expected = tools["tagged_identities"](TAG, current_root)
    assert isinstance(expected, dict) and len(expected) == SOURCE_COUNT
    for name, value in expected.items():
        safe_relative(name)
        hash_value(value)
    assert expected[CATALOGUE_HELPER] == digest(literal)
    # This is the released producer's encoding, deliberately including its spaces.
    assert digest(json.dumps(expected, sort_keys=True).encode()) == SOURCE_DIGEST
    assert receipt.resolve() == receipt and receipt.is_file() and not receipt.is_symlink()
    record = strict_json(receipt.read_bytes())
    assert record["tag"] == TAG and record["commit"] == COMMIT
    assert record["files"] == expected, "Receipt narrows, expands or changes the literal map"
    previous = Path(preceding["root"])
    extracted = extracted_identities(previous, expected)
    assert extracted == expected, "Extracted predecessor sources differ"
    return cast(dict[str, str], expected)
