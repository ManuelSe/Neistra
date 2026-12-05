"""The v2 reader must bind the complete catalogue before any application work."""

from __future__ import annotations

import argparse
import copy
import json
import runpy
import subprocess
import sys
from pathlib import Path
from typing import Any, cast

import pytest

from tests.support import ligand_profiles_reader_qualification as reader
from tests.unit.test_ligand_profiles_reader_contract import authorized_actor

ROOT = Path(__file__).resolve().parents[2]
CATALOGUE = "docs/assets/entry-filters/qualification.py.txt"
PROFILE = "docs/assets/ligand-profiles/qualification.py.txt"
INFORMATION = "docs/assets/ligand-information/qualification.py.txt"
INFORMATION_PATHS = (
    "docs/assets/ligand-information/preceding-v0.38.0/provenance.json",
    "docs/assets/ligand-information/preceding-v0.38.0/qualified-merged-browser.json.gz",
    "docs/assets/ligand-information/preceding-v0.38.0/qualified-merged-summary.json",
    "docs/assets/ligand-information/production-audit.py.txt",
    "docs/assets/ligand-information/qualification-summary.py.txt",
    INFORMATION,
    "docs/assets/ligand-information/release-evidence.py.txt",
    "docs/assets/ligand-information/release-recipe.py.txt",
    "docs/assets/ligand-information/versions.py.txt",
)
SOURCE_PATHS = ("apps/api/src/example.py", *INFORMATION_PATHS)
COMMIT, TAG_OBJECT = "a" * 40, "b" * 40


@pytest.fixture
def catalogue_host(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    # Exercise the real strict catalogue verifier. Only Git I/O and the independently
    # qualified publication-baseline transport are replaced in this offline fixture.
    canonical = runpy.run_path(str(ROOT / CATALOGUE))
    verify = canonical["verify_predecessor_catalogue"]
    baseline_function = canonical["preceding_browser_baseline"]
    current, previous = tmp_path / "current", tmp_path / "previous"
    current.mkdir()
    previous.mkdir()
    full: dict[str, str] = {}
    for relative in SOURCE_PATHS:
        data = f"independent tagged source: {relative}\n".encode()
        for directory in (current, previous):
            p = directory / relative
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)
        full[relative] = reader.digest(data)
    legacy = {SOURCE_PATHS[0]: full[SOURCE_PATHS[0]]}
    record: dict[str, Any] = {"tag": "v0.39.0", "commit": COMMIT, "files": copy.deepcopy(full)}
    receipt = tmp_path / "receipt.json"
    state: dict[str, Any] = {
        "version": "0.39.0",
        "tag_kind": "tag",
        "peeled": COMMIT,
        "tag_object": TAG_OBJECT,
        "ancestry": True,
        "literal": copy.deepcopy(full),
        "tagged": copy.deepcopy(full),
        "publication_pin_bad": False,
        "loaded": [],
        "baseline_calls": [],
        "literal_calls": 0,
    }

    def tagged(tag: str, root: Path | None = None) -> dict[str, str]:
        assert tag == "v0.39.0" and root == current
        return copy.deepcopy(state["tagged"])

    monkeypatch.setitem(verify.__globals__, "tagged_identities", tagged)

    def baseline(root: Path, preceding: dict[str, Any]) -> dict[str, Any]:
        assert root == current
        assert preceding == {
            "root": str(previous),
            "version": "0.39.0",
            "tag": "v0.39.0",
            "commit": COMMIT,
        }
        state["baseline_calls"].append(copy.deepcopy(preceding))
        if state["publication_pin_bad"]:
            # Real default-pin validation over the committed public baseline DATA;
            # no scientific store, API, application import or caller-selected pin.
            monkeypatch.setitem(
                baseline_function.__globals__, "BASELINE_PROVENANCE_SHA256", "0" * 64
            )
            return cast(dict[str, Any], baseline_function(ROOT, preceding))
        return {
            "publication_verification": {"annotated_tag_object": TAG_OBJECT},
            "predecessor": {"commit": COMMIT, "source_count": len(full)},
        }

    def select(path: str) -> dict[str, Any]:
        relative = Path(path).relative_to(current).as_posix()
        state["loaded"].append(relative)
        if relative == CATALOGUE:
            return {
                "preceding_browser_baseline": baseline,
                "verify_predecessor_catalogue": verify,
                "extracted_identities": canonical["extracted_identities"],
            }
        assert relative == PROFILE
        return {
            "tagged_identities": lambda tag: copy.deepcopy(legacy),
            "extracted_identities": canonical["extracted_identities"],
        }

    def check_output(command: list[str], **options: Any) -> str:
        assert options.get("cwd") == current and options.get("text") is True
        if command[:3] == ["git", "cat-file", "-t"]:
            return cast(str, state["tag_kind"]) + "\n"
        if command[:2] == ["git", "rev-parse"]:
            return (
                cast(str, state["peeled"])
                if command[2].endswith("^{}")
                else cast(str, state["tag_object"])
            ) + "\n"
        assert command[:3] == [sys.executable, "-B", "-c"]
        assert command[-2:] == [str(current / INFORMATION), "v0.39.0"]
        state["literal_calls"] += 1
        return json.dumps(state["literal"])

    def run(command: list[str], **options: Any) -> subprocess.CompletedProcess[bytes]:
        assert command == ["git", "merge-base", "--is-ancestor", COMMIT, "HEAD"]
        assert options == {"cwd": current, "check": True, "capture_output": True}
        if not state["ancestry"]:
            raise subprocess.CalledProcessError(1, command)
        return subprocess.CompletedProcess(command, 0, b"", b"")

    monkeypatch.setattr(runpy, "run_path", select)
    monkeypatch.setattr(subprocess, "check_output", check_output)
    monkeypatch.setattr(subprocess, "run", run)
    monkeypatch.chdir(current)

    def call() -> dict[str, Any]:
        receipt.write_text(json.dumps(record))
        return reader.verify_predecessor(
            current, previous, receipt, state["version"], f"v{state['version']}", COMMIT
        )

    return {
        "call": call,
        "current": current,
        "previous": previous,
        "receipt": receipt,
        "record": record,
        "full": full,
        "legacy": legacy,
        "state": state,
    }


def test_actual_039_catalogue_keeps_all_nine_information_entries(
    catalogue_host: dict[str, Any],
) -> None:
    host = catalogue_host
    result = host["call"]()
    assert result == {
        "tag": "v0.39.0",
        "commit": COMMIT,
        "files": len(SOURCE_PATHS),
        "receipt_sha256": reader.digest(host["receipt"].read_bytes()),
        "annotated_tag": True,
    }
    assert host["state"]["loaded"] == [CATALOGUE]
    assert len(host["state"]["baseline_calls"]) == host["state"]["literal_calls"] == 1


@pytest.mark.parametrize("path", SOURCE_PATHS)
@pytest.mark.parametrize("fault", ["omitted", "changed-hash", "changed-extracted"])
def test_every_catalogue_entry_remains_required(
    catalogue_host: dict[str, Any], path: str, fault: str
) -> None:
    host = catalogue_host
    if fault == "omitted":
        del host["record"]["files"][path]
    elif fault == "changed-hash":
        host["record"]["files"][path] = "0" * 64
    else:
        (host["previous"] / path).write_bytes(b"changed extracted source")
    with pytest.raises(AssertionError):
        host["call"]()


def test_reduced_older_profile_receipt_cannot_replace_actual_039_catalogue(
    catalogue_host: dict[str, Any],
) -> None:
    host = catalogue_host
    host["record"]["files"] = copy.deepcopy(host["legacy"])
    with pytest.raises(AssertionError):
        host["call"]()


@pytest.mark.parametrize(
    "fault",
    [
        "extra-receipt",
        "receipt-tag",
        "receipt-commit",
        "lightweight-tag",
        "runtime-commit",
        "annotated-object",
        "ancestry",
        "literal-helper",
        "literal-catalogue",
        "current-catalogue",
        "publication-pin",
        "extracted-symlink",
    ],
)
def test_wrong_catalogue_identity_refuses_without_fallback(
    catalogue_host: dict[str, Any], fault: str
) -> None:
    host = catalogue_host
    if fault == "extra-receipt":
        host["record"]["files"]["unexpected.py"] = "0" * 64
    elif fault == "receipt-tag":
        host["record"]["tag"] = "v0.38.0"
    elif fault == "receipt-commit":
        host["record"]["commit"] = "c" * 40
    elif fault == "lightweight-tag":
        host["state"]["tag_kind"] = "commit"
    elif fault == "runtime-commit":
        host["state"]["peeled"] = "c" * 40
    elif fault == "annotated-object":
        host["state"]["tag_object"] = "c" * 40
    elif fault == "ancestry":
        host["state"]["ancestry"] = False
    elif fault == "literal-helper":
        (host["current"] / INFORMATION).write_bytes(b"unqualified helper")
    elif fault in {"literal-catalogue", "current-catalogue"}:
        host["state"]["literal" if fault == "literal-catalogue" else "tagged"][
            INFORMATION_PATHS[0]
        ] = "0" * 64
    elif fault == "publication-pin":
        host["state"]["publication_pin_bad"] = True
    else:
        target = host["previous"] / SOURCE_PATHS[0]
        outside = target.with_name("outside.py")
        outside.write_bytes(target.read_bytes())
        target.unlink()
        target.symlink_to(outside)
    with pytest.raises((AssertionError, subprocess.CalledProcessError)):
        host["call"]()
    assert PROFILE not in host["state"]["loaded"]


@pytest.mark.parametrize("version", ["0.37.0", "0.38.0"])
def test_preexisting_profile_catalogue_contract_is_preserved(
    catalogue_host: dict[str, Any], version: str
) -> None:
    host = catalogue_host
    host["state"]["version"] = version
    host["record"].update(tag=f"v{version}", files=copy.deepcopy(host["legacy"]))
    result = host["call"]()
    assert result["files"] == 1
    assert host["state"]["loaded"] == [PROFILE]
    assert host["state"]["baseline_calls"] == []


@pytest.mark.parametrize("command", ["editing-run", "run"])
def test_coordinator_catalogue_refusal_precedes_workspace_and_actor_work(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, command: str
) -> None:
    current, previous = tmp_path / "current", tmp_path / "previous"
    current.mkdir()
    previous.mkdir()
    work = tmp_path / "fresh-workspace"
    events: list[str] = []

    def refuse(*unused: Any) -> None:
        events.append("catalogue")
        raise AssertionError("catalogue rejected")

    def forbidden(*unused: Any) -> None:
        pytest.fail("Application or actor authority entered before catalogue verification")

    monkeypatch.chdir(current)
    monkeypatch.setattr(reader, "verify_migration_sources", lambda *unused: {"head": "0017"})
    monkeypatch.setattr(reader, "verify_predecessor", refuse)
    monkeypatch.setattr(reader, "slot_authority", forbidden)
    monkeypatch.setattr(reader, "client_for", forbidden)
    args = argparse.Namespace(
        compatibility_protocol=reader.PROTOCOL,
        command=command,
        current_root=current,
        previous_root=previous,
        python=current / ".venv/bin/python",
        current_version="0.40.0",
        previous_version="0.39.0",
        previous_tag="v0.39.0",
        previous_commit=COMMIT,
        previous_receipt=tmp_path / "source-receipt.json",
        workspace=work,
    )
    with pytest.raises(AssertionError, match="catalogue rejected"):
        reader.run(args)
    assert events == ["catalogue"] and not work.exists()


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
def test_actor_and_worker_catalogue_refusal_precedes_application_work(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, suite: str, phase: str, slot: str
) -> None:
    args, authority = authorized_actor(tmp_path)
    selected = authority["worker_slots"][slot]
    args.phase, args.suite, args.worker_slot = phase, suite, slot
    args.root, args.expected_version = Path(selected["root"]), selected["version"]
    args.receipt = Path(selected["receipt"]) if selected["receipt"] else None
    args.authorization = tmp_path / "authority.json"
    reader.dump(args.authorization, authority)
    events: list[str] = []

    def refuse(*unused: Any) -> None:
        events.append("catalogue")
        raise AssertionError("catalogue rejected")

    def forbidden(*unused: Any) -> None:
        pytest.fail("Actor/worker application entered before catalogue verification")

    monkeypatch.chdir(args.root)
    monkeypatch.setattr(reader, "verify_predecessor", refuse)
    monkeypatch.setattr(reader, "editing_tools", forbidden)
    monkeypatch.setattr(reader, "client_for", forbidden)
    with pytest.raises(AssertionError, match="catalogue rejected"):
        reader.actor(args)
    assert events == ["catalogue"] and Path.cwd() == args.root
