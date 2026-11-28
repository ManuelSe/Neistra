"""Pure custody/identity refusal oracles; no scientific producer runs here."""

from __future__ import annotations

import json
import os
from copy import deepcopy
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

from tests.support import entry_filter_proof_envelope as proof


def terminal_fixture() -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    authority = {"candidate": "a" * 40, "root": "/owned/source",
                 "run_root": "/owned/source/.issue-11-evidence/run",
                 "campaign_dir": "/owned/source/.issue-11-evidence/run/proofs",
                 "store": "/owned/source/.issue-11-evidence/run/proofs/store"}
    argv = ["/owned/source/.venv/bin/python", "-B", "-m",
            "tests.support.entry_filter_campaign", "--root", authority["root"],
            "--recipe", "/owned/recipe.json", "--candidate", authority["candidate"]]
    attachment = {"schema": proof.ATTACHMENT_SCHEMA, **authority, "tool_session_id": 15,
                  "observed_utc": "2026-01-01T01:00:00+00:00",
                  "terminal_call": {"tool": "tools.write_stdin", "arguments": {
                      "session_id": 15, "chars": "", "max_output_tokens": 10000,
                      "yield_time_ms": 1000}},
                  "command": {"argv": argv, "cwd": authority["root"]},
                  "process": {"pid": 40, "uid": 1000, "session": 40, "start_ticks": 100,
                              "state": "S",
                              "command_sha256": proof.sha(
                                  b"\0".join(part.encode() for part in argv) + b"\0")}}
    terminal = {**deepcopy(attachment["terminal_call"]),
                "observed_utc": "2026-01-01T02:00:00+00:00",
                "result": {"exit_code": 0, "output": "ordinary terminal output"}}
    return authority, attachment, terminal


def test_accepts_exact_actual_tool_receipt_shape_without_inventing_runtime_evidence() -> None:
    proof.validate_terminal(*terminal_fixture())


@pytest.mark.parametrize("failure", [
    "boolean-exit", "nonzero-exit", "missing-exit", "continuing-session", "wrong-session",
    "boolean-session", "written-input", "wrong-tool", "late-attachment", "wrong-candidate",
    "wrong-root", "rebound-command", "wrong-command-hash", "unobserved-pid", "zombie",
])
def test_terminal_authority_rejects_ambiguous_or_rebound_receipts(failure: str) -> None:
    authority, attachment, terminal = terminal_fixture()
    if failure == "boolean-exit":
        terminal["result"]["exit_code"] = False
    elif failure == "nonzero-exit":
        terminal["result"]["exit_code"] = 2
    elif failure == "missing-exit":
        del terminal["result"]["exit_code"]
    elif failure == "continuing-session":
        terminal["result"]["session_id"] = 15
    elif failure == "wrong-session":
        terminal["arguments"]["session_id"] = 16
    elif failure == "boolean-session":
        attachment["tool_session_id"] = True
    elif failure == "written-input":
        attachment["terminal_call"]["arguments"]["chars"] = "input"
    elif failure == "wrong-tool":
        terminal["tool"] = "self-reported-result"
    elif failure == "late-attachment":
        attachment["observed_utc"] = terminal["observed_utc"]
    elif failure == "wrong-candidate":
        attachment["candidate"] = "b" * 40
    elif failure == "wrong-root":
        attachment["root"] = "/another/source"
    elif failure == "rebound-command":
        attachment["command"]["argv"][9] = "b" * 40
    elif failure == "wrong-command-hash":
        attachment["process"]["command_sha256"] = "0" * 64
    elif failure == "zombie":
        attachment["process"]["state"] = "Z"
    else:
        attachment["process"]["pid"] = 0
    with pytest.raises(proof.campaign.Refusal):
        proof.validate_terminal(authority, attachment, terminal)


def small_report() -> dict[str, Any]:
    return {"schema_version": 1, "input_hash": "f" * 64, "implementation_version": "test",
            "library_version": "test", "policy_version": "test", "model_status": "qualified",
            "model_reason": None, "provenance": ["fixture-only"],
            "contains_formally_charged_atoms": False, "coverage": ["count", "number"],
            "created_at": "2026-01-01T00:00:00+00:00",
            "values": [{"descriptor_id": "count", "status": "ready", "value": 10,
                        "reason": None},
                       {"descriptor_id": "number", "status": "ready", "value": 1.0,
                        "reason": None}]}


DEFINITIONS = [{"id": "count", "value_type": "integer"},
               {"id": "number", "value_type": "float"}]


def test_report_comparison_preserves_timestamps_and_absolute_tolerance() -> None:
    report = small_report()
    other = deepcopy(report)
    other["created_at"] = "2026-01-01T01:00:00+00:00"
    other["values"][1]["value"] += 0.5e-10
    proof.scientific_equal(other, report, DEFINITIONS)
    assert other["created_at"] != report["created_at"]


@pytest.mark.parametrize("failure", [
    "integer-difference", "boolean-count", "float-outside", "relative-tolerance",
    "nan", "missing-is-zero", "model", "provenance", "charge", "coverage",
    "schema-boolean", "charge-integer",
])
def test_scientific_comparison_rejects_changed_identity_and_values(failure: str) -> None:
    report = small_report()
    other = deepcopy(report)
    if failure == "integer-difference":
        other["values"][0]["value"] = 11
    elif failure == "boolean-count":
        other["values"][0]["value"] = True
    elif failure == "float-outside":
        other["values"][1]["value"] += 2e-10
    elif failure == "relative-tolerance":
        report["values"][1]["value"] = 1e10
        other["values"][1]["value"] = 1e10 + 1e-3
    elif failure == "nan":
        other["values"][1]["value"] = float("nan")
    elif failure == "missing-is-zero":
        report["values"][1] = {"descriptor_id": "number", "status": "unavailable",
                               "value": None, "reason": "missing"}
        other["values"][1] = {**report["values"][1], "value": 0}
    elif failure == "model":
        other["model_status"] = "unavailable"
    elif failure == "provenance":
        other["provenance"] = []
    elif failure == "charge":
        other["contains_formally_charged_atoms"] = None
    elif failure == "schema-boolean":
        other["schema_version"] = True
    elif failure == "charge-integer":
        other["contains_formally_charged_atoms"] = 0
    else:
        other["coverage"] = ["number", "count"]
    with pytest.raises(proof.campaign.Refusal):
        proof.scientific_equal(other, report, DEFINITIONS)


@pytest.mark.parametrize("members", [
    ["a" * 64, "b" * 64],
    ["a" * 64, "b" * 64, "b" * 64],
    ["a" * 64, "b" * 64, "d" * 64],
    ["a" * 64, "b" * 64, "c" * 64, "d" * 64],
])
def test_sealed_associations_must_be_the_exact_three_qualified_sources(members: list[str]) -> None:
    report = small_report()
    with pytest.raises(proof.campaign.Refusal):
        proof.expected_envelope({"schema_version": 1, "report": report,
                                 "semantic_fingerprints": members},
                                {"a" * 64, "b" * 64, "c" * 64}, report, DEFINITIONS)


def test_duplicate_json_keys_cannot_replace_authority_fields() -> None:
    with pytest.raises(proof.campaign.Refusal):
        proof.decode(b'{"candidate":"first","candidate":"second"}')


def directories(tmp_path: Path) -> tuple[Path, Path, Path, Path, Path]:
    root = tmp_path / "source"
    run = root / ".issue-11-evidence/run"
    selected = run / "proofs"
    store = selected / "store"
    store.mkdir(parents=True)
    return root, run, selected, store, tmp_path / "custody"


@pytest.mark.parametrize("overlap", ["source-child", "ancestor", "store-child", "existing"])
def test_rejects_output_overlap_before_mkdir_or_copy(tmp_path: Path, overlap: str) -> None:
    root, run, selected, store, output = directories(tmp_path)
    if overlap == "source-child":
        output = root / "new-custody"
    elif overlap == "ancestor":
        output = tmp_path
    elif overlap == "store-child":
        output = store / "new-custody"
    else:
        output.mkdir()
    with pytest.raises(proof.campaign.Refusal):
        proof.validate_paths(root, run, selected, store, output)
    if overlap in {"source-child", "store-child"}:
        assert not output.exists()


def test_unrelated_fresh_output_is_allowed(tmp_path: Path) -> None:
    proof.validate_paths(*directories(tmp_path))


@pytest.mark.parametrize("kind", ["symlink", "hardlink"])
def test_artifact_aliases_are_refused_without_opening_them(tmp_path: Path, kind: str) -> None:
    original = tmp_path / "source"
    original.write_bytes(b"original")
    alias = tmp_path / "alias"
    if kind == "symlink":
        alias.symlink_to(original)
    else:
        os.link(original, alias)
    with pytest.raises(proof.campaign.Refusal):
        proof.file_identity(alias)
    assert original.read_bytes() == b"original"


def test_changed_original_is_refused_during_fingerprint(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    original = tmp_path / "source"
    original.write_bytes(b"original")
    fingerprint = proof.campaign.fingerprint

    def changed(path: Path) -> dict[str, Any]:
        result = fingerprint(path)
        path.write_bytes(b"changed-and-longer")
        return result

    monkeypatch.setattr(proof.campaign, "fingerprint", changed)
    with pytest.raises(proof.campaign.Refusal):
        proof.file_identity(original)


def test_closure_refusal_prevents_output_copy_and_any_sql(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    root, run, selected, store, output = directories(tmp_path)
    authority = tmp_path / "authority.json"
    authority.write_text(json.dumps({"fixture": "not runtime evidence"}))
    monkeypatch.setattr(proof, "validate_authority", lambda *args: ({"candidate": "a" * 40}, {}))
    calls: list[str] = []

    def closed(*args: object) -> dict[str, Any]:
        raise proof.campaign.Refusal("Owned child remains live")

    def connect(*args: object, **kwargs: object) -> None:
        calls.append("SQL")
        raise AssertionError("SQL must never precede custody")

    monkeypatch.setattr(proof, "inspect_owned_closure", closed)
    monkeypatch.setattr(proof.sqlite3, "connect", connect)
    with pytest.raises(proof.campaign.Refusal):
        proof.run(root, run, selected, store, output, authority, "a" * 64)
    assert calls == []
    assert not output.exists()


def test_raw_copy_is_distinct_and_exact_and_never_an_alias(tmp_path: Path) -> None:
    original = tmp_path / "original.db"
    original.write_bytes(b"raw byte custody fixture, not a scientific database")
    expected = proof.file_identity(original)
    copied = tmp_path / "retained/db"
    actual = proof.copy_file(original, copied, expected)
    assert copied.read_bytes() == original.read_bytes()
    assert (actual["device"], actual["inode"]) != (expected["device"], expected["inode"])
    assert proof.file_identity(original) == expected


def current_entry_fixture() -> tuple[dict[str, Any], dict[str, Any], ModuleType]:
    # These existing model validators and source_key are pure. No service, engine
    # or SQL connection is constructed by this identity fixture.
    from neistra_api import ligand_property_service

    source = {"entry_id": "entry", "source_artifact_id": "current",
              "instance_id": "11111111-1111-4111-8111-111111111111", "atom_ids": [1, 2]}
    designation = {"schema_version": 1, "status": "resolved",
                   "source_artifact_id": "current", "instance_id": source["instance_id"],
                   "atom_ids": [1, 2], "origin": "automatic_single_candidate",
                   "selected_at": "2026-01-01T00:00:00+00:00"}
    entry = {"id": "entry", "project_id": "project", "current_artifact_id": "current",
             "original_artifact_id": "original", "ligand_designation": json.dumps(designation)}
    variant = {"source": source, "current": {"id": "current"},
               "original": {"id": "original"}}
    return entry, variant, ligand_property_service


def test_committed_entry_authority_uses_existing_pure_source_key() -> None:
    entry, variant, service = current_entry_fixture()
    current = proof.committed_source_identity(entry, "project", variant, service)
    assert current.source == variant["source"]
    assert current.original_artifact_id == entry["original_artifact_id"]
    assert current.designation["status"] == "resolved"
    model = service.LigandPropertySource.model_validate(variant["source"])
    assert current.source_key == service.source_key(model, entry["original_artifact_id"])
    assert current.source_key != service.source_key(model, "another-original")


@pytest.mark.parametrize("change", [
    "entry", "project", "current-artifact", "original-artifact", "status-stale",
    "status-unresolved", "status-cleared", "status-selection-required", "instance",
    "designation-source", "membership-changed", "membership-reordered",
    "membership-duplicated", "membership-boolean", "membership-empty",
])
def test_coherent_historical_proof_chain_cannot_replace_current_entry_authority(
    change: str,
) -> None:
    entry, variant, service = current_entry_fixture()
    historical = proof.committed_source_identity(entry, "project", variant, service)
    chain = {"capture": {"source": deepcopy(historical.source)},
             "binding": {"source": deepcopy(historical.source),
                         "source_key": historical.source_key, "input_hash": "f" * 64},
             "sealed": {"input_hash": "f" * 64}}
    retained_chain = deepcopy(chain)
    designation = json.loads(entry["ligand_designation"])
    if change == "entry":
        entry["id"] = "another-entry"
    elif change == "project":
        entry["project_id"] = "another-project"
    elif change == "current-artifact":
        # The new committed entry is internally coherent; all retained proof
        # data still describes the old immutable current artifact.
        entry["current_artifact_id"] = "new-current"
        designation["source_artifact_id"] = "new-current"
    elif change == "original-artifact":
        entry["original_artifact_id"] = "new-original"
    elif change.startswith("status-"):
        status = change.removeprefix("status-").replace("-", "_")
        if status == "stale":
            designation.update(status=status, reason_code="source_changed")
        else:
            designation = {"schema_version": 1, "status": status}
    elif change == "instance":
        designation["instance_id"] = "22222222-2222-4222-8222-222222222222"
    elif change == "designation-source":
        designation["source_artifact_id"] = "another-assessed-source"
    elif change == "membership-changed":
        designation["atom_ids"] = [1]
    elif change == "membership-reordered":
        designation["atom_ids"] = [2, 1]
    elif change == "membership-duplicated":
        designation["atom_ids"] = [1, 1, 2]
    elif change == "membership-boolean":
        designation["atom_ids"] = [True, 2]
    else:
        designation["atom_ids"] = []
    entry["ligand_designation"] = json.dumps(designation)
    with pytest.raises(proof.campaign.Refusal):
        proof.committed_source_identity(entry, "project", variant, service)
    assert chain == retained_chain


def test_binding_is_checked_against_recomputed_current_source_key() -> None:
    entry, variant, service = current_entry_fixture()
    current = proof.committed_source_identity(entry, "project", variant, service)
    binding = {"entry_id": "entry", "source": json.dumps(current.source),
               "source_key": current.source_key, "input_hash": "f" * 64}
    proof.committed_binding(binding, current, "f" * 64)


@pytest.mark.parametrize("change", ["source-key", "source", "input-hash", "entry"])
def test_historical_binding_cannot_override_recomputed_current_authority(change: str) -> None:
    entry, variant, service = current_entry_fixture()
    current = proof.committed_source_identity(entry, "project", variant, service)
    binding = {"entry_id": "entry", "source": json.dumps(current.source),
               "source_key": current.source_key, "input_hash": "f" * 64}
    if change == "source-key":
        binding["source_key"] = service.source_key(
            service.LigandPropertySource.model_validate(current.source), "historical-original")
    elif change == "source":
        historical = {**current.source, "source_artifact_id": "historical-current"}
        binding["source"] = json.dumps(historical)
        binding["source_key"] = service.source_key(
            service.LigandPropertySource.model_validate(historical), "original")
    elif change == "input-hash":
        binding["input_hash"] = "e" * 64
    else:
        binding["entry_id"] = "another-entry"
    with pytest.raises(proof.campaign.Refusal):
        proof.committed_binding(binding, current, "f" * 64)
