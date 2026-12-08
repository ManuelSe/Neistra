"""Synthetic refusal and launch-boundary controls; no application or store opens."""

from __future__ import annotations

import hashlib
import json
import os
import signal
from pathlib import Path
from typing import Any

import pytest

from tests.support import ligand_workflow_baseline_campaign as campaign


def test_catalogue_refuses_narrowing_before_reading_sources(tmp_path: Path) -> None:
    with pytest.raises(campaign.custody.Refusal, match="Complete released catalogue"):
        campaign.source_equality(tmp_path, {"files": {"one.ts": "a" * 64}})


def test_catalogue_refuses_changed_complete_map(tmp_path: Path) -> None:
    files = {f"test-{i}.ts": "a" * 64 for i in range(1339)}
    with pytest.raises(campaign.custody.Refusal, match="catalogue digest differs"):
        campaign.source_equality(tmp_path, {"files": files})


def test_catalogue_refuses_changed_body(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    files = {f"test-{i}.ts": "a" * 64 for i in range(1339)}
    monkeypatch.setattr(
        campaign,
        "CATALOGUE_SHA256",
        hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest(),
    )
    monkeypatch.setattr(campaign.custody, "safe_path", lambda path: path)
    monkeypatch.setattr(campaign.custody, "fingerprint", lambda path: {"sha256": "b" * 64})
    with pytest.raises(campaign.custody.Refusal, match="Frozen released source changed"):
        campaign.source_equality(tmp_path, {"files": files})


def test_readiness_refuses_dead_supervisor_without_network(monkeypatch: pytest.MonkeyPatch) -> None:
    class DeadProcess:
        def poll(self) -> int:
            return 1

    def forbid_network(*args: Any, **kwargs: Any) -> None:
        raise AssertionError("A dead supervisor must refuse before network work")

    monkeypatch.setattr(campaign.urllib.request, "urlopen", forbid_network)
    with pytest.raises(campaign.custody.Refusal, match="exited before readiness"):
        campaign.wait_for_services(["http://127.0.0.1:1"], DeadProcess())  # type: ignore[arg-type]


@pytest.mark.parametrize(
    "workload,runner",
    [
        ("real1STP", "chromium"),
        ("navigation30000", "mobile-chromium"),
        ("sdf1000", "chromium"),
    ],
)
def test_diagnostic_refuses_other_workload_or_runner_before_any_path_access(
    monkeypatch: pytest.MonkeyPatch,
    workload: str,
    runner: str,
) -> None:
    monkeypatch.setattr(
        "sys.argv",
        [
            "synthetic",
            "--root",
            "/nonexistent",
            "--source-root",
            "/nonexistent",
            "--source-receipt",
            "/nonexistent",
            "--unrelated-proof",
            "/nonexistent",
            "--output",
            "/nonexistent",
            "--workload",
            workload,
            "--project",
            runner,
            "--diagnostic-profile",
        ],
    )
    with pytest.raises(campaign.custody.Refusal, match="exactly navigation30000 on chromium"):
        campaign.main()


@pytest.mark.parametrize("scenario", ["missing-identity", "sigterm-after-launch"])
def test_postlaunch_refusal_still_cleans_nonce_owned_children(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    scenario: str,
) -> None:
    root, frozen = tmp_path / "root", tmp_path / "frozen"
    harness = root / "tests/qualification/ligand-workflow"
    harness.mkdir(parents=True)
    for name in ("types", "cache-probe", "baseline.spec", "playwright.config", "workload"):
        (harness / f"{name}.ts").write_text("// synthetic control only\n")
    workspace = frozen / "apps/web/src/workspace.tsx"
    workspace.parent.mkdir(parents=True)
    workspace.write_text("// synthetic workspace only\n")
    receipt, proof = tmp_path / "receipt.json", tmp_path / "proof.json"
    receipt.write_text('{"files":{}}')
    proof.write_text("{}")
    monkeypatch.setattr(
        campaign, "WORKSPACE_SHA256", hashlib.sha256(workspace.read_bytes()).hexdigest()
    )
    monkeypatch.setattr(campaign, "source_equality", lambda *args: None)
    monkeypatch.setattr(campaign.custody, "load_unrelated_proof", lambda *args: {})
    monkeypatch.setattr(campaign.custody, "coordinator_lineage", lambda: [])
    identity = campaign.custody.ProcessIdentity(999999, os.getuid(), 1, 999999, 1, "a" * 64, "S")
    monkeypatch.setattr(
        campaign.custody,
        "process_identity",
        lambda pid: None if scenario == "missing-identity" else identity,
    )
    owned = campaign.custody.ProcessOwnership(identity, "launch-session", "a" * 64, str(tmp_path))
    monkeypatch.setattr(campaign.custody, "owned_processes", lambda *args: [owned])
    monkeypatch.setattr(campaign, "graceful_supervisor_stop", lambda *args: {"synthetic": True})
    monkeypatch.setattr(campaign, "ports", lambda: (1, 2, 3))
    cleaned: list[campaign.custody.LaunchBoundary | campaign.custody.ProcessIdentity] = []
    monkeypatch.setattr(
        campaign.custody,
        "terminate_owned_processes",
        lambda owner, *args: cleaned.append(owner),
    )
    monkeypatch.setattr(
        campaign.custody, "inspect_closure", lambda *args: {"positive_closed": True}
    )

    class SyntheticProcess:
        pid = 999999
        returncode = 0

        def __init__(self, *args: Any, **kwargs: Any) -> None:
            environment = kwargs["env"]
            assert environment["VITE_API_TARGET"] == "http://127.0.0.1:1"
            assert environment["OMP_NUM_THREADS"] == "1"
            assert "NEISTRA_UNRELATED_SYNTHETIC_SETTING" not in environment

        def wait(self, timeout: int) -> int:
            return 0

        def poll(self) -> None:
            return None

    monkeypatch.setattr(campaign.subprocess, "Popen", SyntheticProcess)
    if scenario == "sigterm-after-launch":

        def signal_after_launch(*args: Any) -> None:
            handler = signal.getsignal(signal.SIGTERM)
            assert callable(handler)
            handler(signal.SIGTERM, None)

        monkeypatch.setattr(campaign, "wait_for_services", signal_after_launch)
    for name in ("DATABASE_URL", "NEISTRA_DATABASE_URL", "MOLWEAVE_DATABASE_URL"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("VITE_API_TARGET", "http://unrelated.invalid:9")
    monkeypatch.setenv("NEISTRA_UNRELATED_SYNTHETIC_SETTING", "refuse-inheritance")
    output = tmp_path / "output"
    monkeypatch.setattr(
        "sys.argv",
        [
            "synthetic-campaign",
            "--root",
            str(root),
            "--source-root",
            str(frozen),
            "--source-receipt",
            str(receipt),
            "--unrelated-proof",
            str(proof),
            "--output",
            str(output),
            "--workload",
            "real1STP",
            "--project",
            "chromium",
        ],
    )
    original_handler = signal.getsignal(signal.SIGTERM)
    assert campaign.run_cli() == 1
    assert signal.getsignal(signal.SIGTERM) == original_handler
    expected_owner = (
        campaign.custody.LaunchBoundary
        if scenario == "missing-identity"
        else campaign.custody.ProcessIdentity
    )
    assert len(cleaned) == 1 and isinstance(cleaned[0], expected_owner)
    terminal = json.loads((output / "terminal.json").read_bytes())
    expected_error = (
        "Owned supervisor identity unavailable"
        if scenario == "missing-identity"
        else "KeyboardInterrupt: Baseline coordinator received SIGTERM"
    )
    assert expected_error in terminal["error"]
    assert terminal["closure"]["positive_closed"] is True
    assert terminal["SQL_or_historical_analysis_replay"] is False


class Supervisor:
    pid = 40
    returncode: int | None = None

    def __init__(self, exited: bool = False, timeout_on_wait: bool = False) -> None:
        self.returncode = 143 if exited else None
        self.waits: list[int] = []
        self.timeout_on_wait = timeout_on_wait

    def poll(self) -> int | None:
        return self.returncode

    def wait(self, timeout: int) -> int:
        self.waits.append(timeout)
        if self.timeout_on_wait:
            raise campaign.subprocess.TimeoutExpired("synthetic supervisor", timeout)
        self.returncode = 143
        return 143


def supervisor_identity(**changes: Any) -> campaign.custody.ProcessIdentity:
    values = {
        "pid": 40,
        "uid": 1000,
        "ppid": 1,
        "session": 40,
        "start_ticks": 10,
        "command_sha256": "a" * 64,
        "state": "S",
    }
    return campaign.custody.ProcessIdentity(**(values | changes))


@pytest.mark.parametrize(
    "change", ["none", "wait-timeout", "uid", "session", "start", "command", "nonce", "late-nonce"]
)
def test_graceful_stop_signals_only_fresh_pidfd_owner(
    monkeypatch: pytest.MonkeyPatch,
    change: str,
) -> None:
    owner = supervisor_identity(command_sha256="0" * 64)  # Original pre-exec snapshot.
    actual = supervisor_identity(
        **{"uid": 1001}
        if change == "uid"
        else {"session": 41}
        if change == "session"
        else {"start_ticks": 11}
        if change == "start"
        else {}
    )
    late = supervisor_identity(command_sha256="b" * 64) if change == "command" else actual
    identities = iter([actual, late])
    monkeypatch.setattr(campaign.custody, "process_identity", lambda pid: next(identities))
    monkeypatch.setattr(
        campaign.custody, "ownership_parameters", lambda env: ("nonce", "/synthetic")
    )
    nonce_checks = iter(
        [False] if change == "nonce" else [True, False] if change == "late-nonce" else [True, True]
    )
    monkeypatch.setattr(
        campaign.custody, "environment_owns_process", lambda *args: next(nonce_checks)
    )
    opened: list[int] = []
    closed: list[int] = []
    signalled: list[tuple[int, int]] = []
    monkeypatch.setattr(campaign.os, "pidfd_open", lambda pid: opened.append(pid) or 77)
    monkeypatch.setattr(campaign.os, "close", lambda fd: closed.append(fd))
    monkeypatch.setattr(
        campaign.signal, "pidfd_send_signal", lambda fd, sig: signalled.append((fd, sig))
    )
    process = Supervisor(timeout_on_wait=change == "wait-timeout")
    if change in {"none", "wait-timeout"}:
        result = campaign.graceful_supervisor_stop(process, owner, {})  # type: ignore[arg-type]
        assert result["wait_budget_seconds"] == 5
        if change == "wait-timeout":
            assert result["outcome"] == "supervisor-wait-budget-exhausted"
            assert result["remaining_owned_fallback_and_positive_closure_required"]
            assert result["exit_code_at_boundary"] is None
            assert "timed out after 5 seconds" in result["timeout"]
        else:
            assert result["exit_code"] == 143
        assert opened == [40] and closed == [77] and signalled == [(77, signal.SIGTERM)]
        assert process.waits == [5]
    else:
        with pytest.raises(campaign.custody.Refusal):
            campaign.graceful_supervisor_stop(process, owner, {})  # type: ignore[arg-type]
        assert not signalled and not process.waits
        assert closed == ([77] if change in {"command", "late-nonce"} else [])


def test_already_exited_supervisor_is_not_signalled(monkeypatch: pytest.MonkeyPatch) -> None:
    def forbidden(*args: Any) -> None:
        raise AssertionError("An exited child must not require a new process proof or signal")

    monkeypatch.setattr(campaign.custody, "process_identity", forbidden)
    monkeypatch.setattr(campaign.os, "pidfd_open", forbidden)
    process = Supervisor(exited=True)
    result = campaign.graceful_supervisor_stop(process, supervisor_identity(), {})  # type: ignore[arg-type]
    assert result["outcome"] == "already-exited" and not process.waits


@pytest.mark.parametrize(
    "mode",
    [
        "normal",
        "budget-exhausted",
        "budget-exhausted-closure-refusal",
        "budget-exhausted-unobserved-supervisor",
        "graceful-timeout",
        "fallback-refusal",
        "uid-changed-descendant",
    ],
)
def test_teardown_records_descendants_and_always_attempts_closure(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    mode: str,
) -> None:
    owner = supervisor_identity()
    child = supervisor_identity(pid=41, session=41, start_ticks=11)
    owned = campaign.custody.ProcessOwnership(
        child, "exact-campaign-environment", "a" * 64, str(tmp_path)
    )
    stopped = False
    process = Supervisor()
    fallback: list[int] = []
    closure_calls: list[int] = []

    def discover(*args: Any) -> list[campaign.custody.ProcessOwnership]:
        return [] if stopped else [owned]

    def graceful(*args: Any) -> dict[str, bool]:
        nonlocal stopped
        if mode.startswith("budget-exhausted"):
            return {"recorded_budget_exhaustion": True}
        if mode in {"graceful-timeout", "fallback-refusal"}:
            raise campaign.subprocess.TimeoutExpired("synthetic supervisor", 5)
        stopped = True
        process.returncode = 143
        return {"synthetic_stop": True}

    def terminate(*args: Any) -> None:
        nonlocal stopped
        fallback.append(1)
        if mode == "fallback-refusal":
            raise campaign.custody.Refusal("synthetic changed identity")
        stopped = True
        if mode != "budget-exhausted-unobserved-supervisor":
            process.returncode = 143

    def closure(markers: Any, ports: Any, children: Any, *args: Any) -> dict[str, bool]:
        assert any(x.pid == 41 and x.session == 41 for x in children)
        closure_calls.append(1)
        if mode == "uid-changed-descendant":
            raise campaign.custody.Refusal(
                "pre-recorded detached session remains live after UID change"
            )
        if mode == "budget-exhausted-closure-refusal":
            raise campaign.custody.Refusal("Unproved closure after budget exhaustion")
        return {"positive_closed": True}

    monkeypatch.setattr(campaign.custody, "owned_processes", discover)
    monkeypatch.setattr(campaign, "graceful_supervisor_stop", graceful)
    monkeypatch.setattr(campaign.custody, "terminate_owned_processes", terminate)
    monkeypatch.setattr(campaign.custody, "inspect_closure", closure)
    result = campaign.teardown(process, owner, {}, [owner], [], None, tmp_path, (1, 2, 3), [])  # type: ignore[arg-type]
    assert len(closure_calls) == 1
    assert result["discovered_owned_processes_before_stop"][0]["session"] == 41
    if mode == "budget-exhausted":
        assert result["errors"] == [] and len(fallback) == 1
        assert result["supervisor_stop"]["recorded_budget_exhaustion"]
        assert result["closure"]["positive_closed"]
    elif mode == "normal":
        assert result["errors"] == [] and not fallback and result["closure"]["positive_closed"]
    else:
        assert result["errors"]
        if mode == "fallback-refusal":
            assert any("TimeoutExpired" in x for x in result["errors"])
            assert any("synthetic changed identity" in x for x in result["errors"])
            assert result["closure"]["positive_closed"]
        elif mode == "budget-exhausted-closure-refusal":
            assert len(fallback) == 1 and result["closure"] is None
            assert any("Unproved closure" in x for x in result["errors"])
        elif mode == "budget-exhausted-unobserved-supervisor":
            assert len(fallback) == 1 and result["closure"]["positive_closed"]
            assert any("Supervisor termination unobserved" in x for x in result["errors"])
        elif mode == "uid-changed-descendant":
            assert result["closure"] is None and not fallback
        else:
            assert len(fallback) == 1 and result["closure"]["positive_closed"]


def candidate_control() -> tuple[dict[str, Any], dict[str, Any]]:
    """Entirely synthetic closed metadata, never a repository or scientific body."""
    old = hashlib.sha256(b"synthetic old\n").hexdigest()
    new = hashlib.sha256(b"synthetic new\n").hexdigest()
    files = {f"source-{i}.ts": old for i in range(1338)}
    files["apps/web/src/workspace.tsx"] = old
    receipt = {"files": files, "commit": campaign.RELEASED_RUNTIME, "tag": "v0.40.0"}
    delta = {
        "additions": {"new.ts": new},
        "deletions": {"source-1.ts": old},
        "replacements": {"source-0.ts": {"before_sha256": old, "after_sha256": new}},
    }
    expected = dict(files)
    expected.update({"new.ts": new, "source-0.ts": new})
    del expected["source-1.ts"]
    manifest = {
        "schema": campaign.CANDIDATE_SCHEMA,
        "predecessor": {
            "commit": campaign.RELEASED_RUNTIME,
            "catalogue_sha256": campaign.map_digest(files),
        },
        "candidate": {"base_commit": "b" * 40, "working_delta": delta},
        "files": expected,
        "source_map_sha256": campaign.map_digest(expected),
    }
    return receipt, manifest


def write_candidate_control(tmp_path: Path, manifest: dict[str, Any]) -> tuple[Path, str]:
    path = tmp_path / "synthetic-candidate-manifest.json"
    body = json.dumps(manifest).encode()
    path.write_bytes(body)
    return path, hashlib.sha256(body).hexdigest()


def test_candidate_derives_full_map_from_exact_released_delta(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    receipt, manifest = candidate_control()
    monkeypatch.setattr(campaign, "CATALOGUE_SHA256", campaign.map_digest(receipt["files"]))
    path, pin = write_candidate_control(tmp_path, manifest)
    assert campaign.load_candidate_manifest(path, pin, receipt) == manifest
    # The retained released-mode predicate still refuses this candidate map.
    with pytest.raises(campaign.custody.Refusal, match="catalogue digest differs"):
        campaign.source_equality(tmp_path, {"files": manifest["files"]})


@pytest.mark.parametrize(
    "mode",
    [
        "pin",
        "schema",
        "unknown-top",
        "unknown-predecessor",
        "predecessor-commit",
        "predecessor-catalogue",
        "base-commit",
        "unknown-candidate",
        "unknown-delta",
        "empty-delta",
        "overlap",
        "add-existing",
        "delete-unknown",
        "replacement-before",
        "replacement-noop",
        "unknown-replacement",
        "bad-digest",
        "drop-unaffected",
        "change-unaffected",
        "extra-unmentioned",
        "map-digest",
        "receipt-count",
        "receipt-tag",
        "duplicate-key",
        "nonfinite",
        "json",
        "symlink-manifest",
    ],
)
def test_candidate_metadata_refuses_before_source_access(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    mode: str,
) -> None:
    receipt, manifest = candidate_control()
    monkeypatch.setattr(campaign, "CATALOGUE_SHA256", campaign.map_digest(receipt["files"]))
    delta = manifest["candidate"]["working_delta"]
    if mode == "schema":
        manifest["schema"] = "unknown"
    elif mode == "unknown-top":
        manifest["extra"] = True
    elif mode == "unknown-predecessor":
        manifest["predecessor"]["extra"] = True
    elif mode == "predecessor-commit":
        manifest["predecessor"]["commit"] = "c" * 40
    elif mode == "predecessor-catalogue":
        manifest["predecessor"]["catalogue_sha256"] = "c" * 64
    elif mode == "base-commit":
        manifest["candidate"]["base_commit"] = "HEAD"
    elif mode == "unknown-candidate":
        manifest["candidate"]["extra"] = True
    elif mode == "unknown-delta":
        delta["extra"] = {}
    elif mode == "empty-delta":
        manifest["candidate"]["working_delta"] = dict(additions={}, replacements={}, deletions={})
    elif mode == "overlap":
        delta["deletions"]["new.ts"] = delta["additions"]["new.ts"]
    elif mode == "add-existing":
        delta["additions"]["source-2.ts"] = "a" * 64
    elif mode == "delete-unknown":
        delta["deletions"]["unknown.ts"] = "a" * 64
    elif mode == "replacement-before":
        delta["replacements"]["source-0.ts"]["before_sha256"] = "a" * 64
    elif mode == "replacement-noop":
        delta["replacements"]["source-0.ts"]["after_sha256"] = receipt["files"]["source-0.ts"]
    elif mode == "unknown-replacement":
        delta["replacements"]["source-0.ts"]["extra"] = True
    elif mode == "bad-digest":
        delta["additions"]["new.ts"] = "INVALID"
    elif mode == "drop-unaffected":
        del manifest["files"]["source-2.ts"]
    elif mode == "change-unaffected":
        manifest["files"]["source-2.ts"] = "a" * 64
    elif mode == "extra-unmentioned":
        manifest["files"]["extra.ts"] = "a" * 64
    elif mode == "map-digest":
        manifest["source_map_sha256"] = "a" * 64
    elif mode == "receipt-count":
        del receipt["files"]["source-2.ts"]
    elif mode == "receipt-tag":
        receipt["tag"] = "v0.39.0"
    path, pin = write_candidate_control(tmp_path, manifest)
    if mode in {"duplicate-key", "nonfinite", "json"}:
        raw = path.read_bytes()
        raw = (
            raw[:-1] + b',"schema":"ligand-workflow-candidate-source-v1"}'
            if mode == "duplicate-key"
            else raw[:-1] + b',"extra":NaN}'
            if mode == "nonfinite"
            else b"{broken"
        )
        path.write_bytes(raw)
        pin = hashlib.sha256(raw).hexdigest()
    if mode == "symlink-manifest":
        link = tmp_path / "symlink.json"
        link.symlink_to(path)
        path = link
    with pytest.raises(campaign.custody.Refusal):
        campaign.load_candidate_manifest(path, "f" * 64 if mode == "pin" else pin, receipt)


@pytest.mark.parametrize(
    "name",
    [
        "../escape.ts",
        "/absolute.ts",
        "a//b.ts",
        "./a.ts",
        "a/../b.ts",
        "a\\b.ts",
        "a\nb.ts",
        ".git/config",
        ".venv/a.ts",
        "node_modules/a.ts",
        "",
    ],
)
def test_candidate_rejects_unsafe_source_paths(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    name: str,
) -> None:
    receipt, manifest = candidate_control()
    monkeypatch.setattr(campaign, "CATALOGUE_SHA256", campaign.map_digest(receipt["files"]))
    manifest["candidate"]["working_delta"]["additions"] = {name: "a" * 64}
    path, pin = write_candidate_control(tmp_path, manifest)
    with pytest.raises(campaign.custody.Refusal, match=r"source path|Source path"):
        campaign.load_candidate_manifest(path, pin, receipt)


@pytest.mark.parametrize(
    "mode",
    [
        "unchanged",
        "changed",
        "missing",
        "extra",
        "symlink-file",
        "symlink-directory",
        "retained-deletion",
    ],
)
def test_candidate_snapshot_requires_exact_physical_set_and_bodies(
    tmp_path: Path, mode: str
) -> None:
    _, manifest = candidate_control()
    root = tmp_path / "snapshot"
    root.mkdir()
    for name, digest in manifest["files"].items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(
            b"synthetic new\n" if digest == manifest["files"]["new.ts"] else b"synthetic old\n"
        )
    for name in [".venv", "node_modules", "apps/web/node_modules"]:
        path = root / name / "installed-dependency.txt"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("synthetic own installed dependency\n")
    campaign.candidate_source_equality(root, manifest)
    target = root / "source-2.ts"
    if mode == "changed":
        target.write_text("changed\n")
    elif mode == "missing":
        target.unlink()
    elif mode == "extra":
        (root / "unmentioned.ts").write_text("extra\n")
    elif mode == "retained-deletion":
        (root / "source-1.ts").write_text("synthetic old\n")
    elif mode == "symlink-file":
        target.unlink()
        target.symlink_to(root / "source-3.ts")
    elif mode == "symlink-directory":
        (root / "linked").symlink_to(root / "apps", target_is_directory=True)
    if mode == "unchanged":
        campaign.candidate_source_equality(root, manifest)
    else:
        with pytest.raises(campaign.custody.Refusal):
            campaign.candidate_source_equality(root, manifest)


@pytest.mark.parametrize(
    "flag,value",
    [("--candidate-manifest", "/nonexistent"), ("--candidate-manifest-sha256", "a" * 64)],
)
def test_candidate_cli_requires_manifest_and_pin_together_before_path_access(
    monkeypatch: pytest.MonkeyPatch,
    flag: str,
    value: str,
) -> None:
    monkeypatch.setattr(
        "sys.argv",
        [
            "synthetic",
            "--root",
            "/nonexistent",
            "--source-root",
            "/nonexistent",
            "--source-receipt",
            "/nonexistent",
            "--unrelated-proof",
            "/nonexistent",
            "--output",
            "/nonexistent",
            "--workload",
            "real1STP",
            "--project",
            "chromium",
            flag,
            value,
        ],
    )
    with pytest.raises(campaign.custody.Refusal, match="supplied together"):
        campaign.main()


@pytest.mark.parametrize(
    "admission_bound,runner",
    [
        (None, "chromium"),
        (1, "chromium"),
        (4, "chromium"),
        (1, "mobile-chromium"),
        (4, "mobile-chromium"),
    ],
)
def test_candidate_launch_records_distinct_source_identity_and_keeps_failure(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    admission_bound: int | None,
    runner: str,
) -> None:
    receipt, manifest = candidate_control()
    monkeypatch.setattr(campaign, "CATALOGUE_SHA256", campaign.map_digest(receipt["files"]))
    root, snapshot = tmp_path / "root", tmp_path / "snapshot"
    harness = root / "tests/qualification/ligand-workflow"
    harness.mkdir(parents=True)
    for name in ("types", "cache-probe", "baseline.spec", "playwright.config", "workload"):
        (harness / f"{name}.ts").write_text("// synthetic tool source\n")
    if admission_bound is not None:
        admission = root / "tests/qualification/ligand-workflow-admission"
        admission.mkdir()
        for name in ("admission.spec", "admission-probe", "playwright.config"):
            (admission / f"{name}.ts").write_text("// synthetic admission tool source\n")
    for name, digest in manifest["files"].items():
        path = snapshot / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(
            b"synthetic new\n" if digest == manifest["files"]["new.ts"] else b"synthetic old\n"
        )
    manifest_path, pin = write_candidate_control(tmp_path, manifest)
    receipt_path, proof = tmp_path / "released-receipt.json", tmp_path / "proof.json"
    receipt_path.write_text(json.dumps(receipt))
    proof.write_text("{}")
    monkeypatch.setattr(campaign.custody, "load_unrelated_proof", lambda *args: {})
    monkeypatch.setattr(campaign.custody, "coordinator_lineage", lambda: [])
    monkeypatch.setattr(campaign.custody, "process_identity", lambda pid: None)
    monkeypatch.setattr(campaign, "ports", lambda: (1, 2, 3))
    monkeypatch.setattr(
        campaign, "teardown", lambda *args: {"closure": {"positive_closed": True}, "errors": []}
    )
    environments: list[dict[str, str]] = []

    class SyntheticProcess:
        pid = 999999
        returncode = 0

        def __init__(self, *args: Any, **kwargs: Any) -> None:
            environments.append(kwargs["env"])

    monkeypatch.setattr(campaign.subprocess, "Popen", SyntheticProcess)
    for name in ("DATABASE_URL", "NEISTRA_DATABASE_URL", "MOLWEAVE_DATABASE_URL"):
        monkeypatch.delenv(name, raising=False)
    output = tmp_path / "output"
    monkeypatch.setattr(
        "sys.argv",
        [
            "synthetic",
            "--root",
            str(root),
            "--source-root",
            str(snapshot),
            "--source-receipt",
            str(receipt_path),
            "--unrelated-proof",
            str(proof),
            "--output",
            str(output),
            "--workload",
            "sdf1000" if admission_bound is not None else "real1STP",
            "--project",
            runner,
            "--candidate-manifest",
            str(manifest_path),
            "--candidate-manifest-sha256",
            pin,
        ]
        + (["--admission-bound", str(admission_bound)] if admission_bound is not None else []),
    )
    assert campaign.main() == 1
    preparation = json.loads((output / "preparation.json").read_bytes())
    terminal = json.loads((output / "terminal.json").read_bytes())
    identity = preparation["measurement_identity"]
    assert (
        identity
        == terminal["measurement_identity"]
        == json.loads(environments[0]["NEISTRA_BASELINE_MEASUREMENT_IDENTITY"])
    )
    assert identity["kind"] == "candidate-source"
    assert identity["base_commit"] == "b" * 40
    assert identity["source_manifest"]["sha256"] == pin
    assert identity["source_map_sha256"] == manifest["source_map_sha256"]
    assert identity["working_delta_sha256"] is not None
    assert identity["predecessor"]["commit"] == campaign.RELEASED_RUNTIME
    assert preparation["title"] == (
        "sdf1000: qualification-only admission cold and three warm repeats"
        if admission_bound is not None
        else "real1STP: candidate-source cold chain and three warm chains"
    )
    assert preparation["admission_diagnostic_only_not_native_workflow"] == (
        admission_bound is not None
    )
    assert preparation["admission_bound"] == terminal["admission_bound"] == admission_bound
    assert preparation["coordinator_sources"] == terminal["coordinator_sources"]
    assert len(preparation["harness"]) == (8 if admission_bound is not None else 5)
    if admission_bound is not None:
        assert environments[0]["NEISTRA_ADMISSION_BOUND"] == str(admission_bound)
        assert preparation["observation_protocol"] == "qualification-admission-v1"
        assert preparation["diagnostic_prefix_only_not_complete_baseline"] is True
        assert preparation["existing_whole_case_deadline_seconds"] == 900
    else:
        assert "NEISTRA_ADMISSION_BOUND" not in environments[0]
    assert terminal["all1339_frozen_sources_unchanged"] is None
    assert terminal["measured_sources_unchanged"] is True
    assert "Owned supervisor identity unavailable" in terminal["error"]


@pytest.mark.parametrize("bound", [1, 4])
@pytest.mark.parametrize(
    "workload,cpu", [("real1STP", False), ("navigation30000", False), ("sdf1000", True)]
)
def test_admission_refuses_wrong_family_before_paths(
    monkeypatch: pytest.MonkeyPatch,
    bound: int,
    workload: str,
    cpu: bool,
) -> None:
    argv = [
        "synthetic",
        "--root",
        "/nonexistent",
        "--source-root",
        "/nonexistent",
        "--source-receipt",
        "/nonexistent",
        "--unrelated-proof",
        "/nonexistent",
        "--output",
        "/nonexistent",
        "--workload",
        workload,
        "--project",
        "chromium",
        "--admission-bound",
        str(bound),
    ]
    monkeypatch.setattr("sys.argv", argv + (["--diagnostic-profile"] if cpu else []))
    with pytest.raises(campaign.custody.Refusal, match="Admission diagnostic is only sdf1000"):
        campaign.main()


@pytest.mark.parametrize("bound", [0, 5])
def test_admission_refuses_unregistered_bound_before_paths(
    monkeypatch: pytest.MonkeyPatch,
    bound: int,
) -> None:
    monkeypatch.setattr(
        "sys.argv",
        [
            "synthetic",
            "--root",
            "/nonexistent",
            "--source-root",
            "/nonexistent",
            "--source-receipt",
            "/nonexistent",
            "--unrelated-proof",
            "/nonexistent",
            "--output",
            "/nonexistent",
            "--workload",
            "sdf1000",
            "--project",
            "chromium",
            "--admission-bound",
            str(bound),
        ],
    )
    with pytest.raises(SystemExit) as error:
        campaign.main()
    assert error.value.code == 2


def integrated_argv(root: Path) -> list[str]:
    return [
        "synthetic-integrated",
        "--root",
        str(root),
        "--source-root",
        str(root),
        "--source-receipt",
        str(root / "receipt.json"),
        "--unrelated-proof",
        str(root / "proof.json"),
        "--output",
        str(root / "output"),
        "--workload",
        "navigation30000",
        "--project",
        "chromium",
        "--integrated-selection",
    ]


@pytest.mark.parametrize(
    "other", [["--diagnostic-profile"], ["--admission-bound", "1"], ["--admission-bound", "4"]]
)
def test_integrated_refuses_other_selector_before_paths(
    monkeypatch: pytest.MonkeyPatch, other: list[str]
) -> None:
    monkeypatch.setattr("sys.argv", integrated_argv(Path("/nonexistent")) + other)
    with pytest.raises(campaign.custody.Refusal, match="cannot combine"):
        campaign.main()


@pytest.mark.parametrize(
    "flags",
    [
        [],
        ["--candidate-manifest", "/nonexistent/manifest.json"],
        ["--candidate-manifest-sha256", "a" * 64],
    ],
)
def test_integrated_requires_complete_candidate_identity_before_paths(
    monkeypatch: pytest.MonkeyPatch, flags: list[str]
) -> None:
    monkeypatch.setattr("sys.argv", integrated_argv(Path("/nonexistent")) + flags)
    with pytest.raises(campaign.custody.Refusal, match=r"candidate manifest|supplied together"):
        campaign.main()


def write_integrated_harness(root: Path) -> None:
    for directory, names in campaign.INTEGRATED_HARNESS_NAMES.items():
        folder = root / "tests/qualification" / directory
        folder.mkdir(parents=True)
        for name in names:
            (folder / name).write_text(f"// synthetic qualification source {directory}/{name}\n")


@pytest.mark.parametrize(
    "mode",
    ["exact", "missing", "extra", "renamed", "body-change", "symlink-file", "symlink-folder"],
)
def test_integrated_requires_exact_eight_source_paths_and_audits_bodies(
    tmp_path: Path, mode: str
) -> None:
    write_integrated_harness(tmp_path)
    initial = campaign.integrated_harness_sources(tmp_path)
    assert len(initial) == 8
    expected = {
        f"tests/qualification/{directory}/{name}"
        for directory, names in campaign.INTEGRATED_HARNESS_NAMES.items()
        for name in names
    }
    assert set(initial) == expected
    folder = tmp_path / "tests/qualification/ligand-workflow-integrated"
    path = folder / "adapter.ts"
    if mode == "missing":
        path.unlink()
    elif mode == "extra":
        (folder / "unregistered.ts").write_text("// synthetic extra\n")
    elif mode == "renamed":
        path.rename(folder / "unregistered.ts")
    elif mode == "body-change":
        path.write_text("// synthetic changed body\n")
    elif mode == "symlink-file":
        path.unlink()
        path.symlink_to(folder / "integrated.spec.ts")
    elif mode == "symlink-folder":
        moved = tmp_path / "moved"
        folder.rename(moved)
        folder.symlink_to(moved, target_is_directory=True)
    if mode in {"exact", "body-change"}:
        current = campaign.integrated_harness_sources(tmp_path)
        assert (current == initial) is (mode == "exact")
    else:
        with pytest.raises(campaign.custody.Refusal):
            campaign.integrated_harness_sources(tmp_path)


@pytest.mark.parametrize(
    "workload,runner,drift",
    [
        (workload, runner, False)
        for workload in ("real1STP", "navigation30000", "sdf1000")
        for runner in ("chromium", "mobile-chromium")
    ]
    + [("real1STP", "chromium", True)],
)
def test_integrated_launch_binds_current_manifest_exact_title_config_and_family(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, workload: str, runner: str, drift: bool
) -> None:
    receipt, manifest = candidate_control()
    monkeypatch.setattr(campaign, "CATALOGUE_SHA256", campaign.map_digest(receipt["files"]))
    root, snapshot = tmp_path / "root", tmp_path / "snapshot"
    write_integrated_harness(root)
    for name, digest in manifest["files"].items():
        path = snapshot / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(
            b"synthetic new\n" if digest == manifest["files"]["new.ts"] else b"synthetic old\n"
        )
    manifest_path, pin = write_candidate_control(tmp_path, manifest)
    receipt_path, proof = root / "receipt.json", root / "proof.json"
    receipt_path.write_text(json.dumps(receipt))
    proof.write_text("{}")
    identity = campaign.custody.ProcessIdentity(999999, os.getuid(), 1, 999999, 1, "a" * 64, "S")
    monkeypatch.setattr(campaign.custody, "load_unrelated_proof", lambda *args: {})
    monkeypatch.setattr(campaign.custody, "coordinator_lineage", lambda: [])
    monkeypatch.setattr(campaign.custody, "process_identity", lambda pid: identity)
    monkeypatch.setattr(campaign, "ports", lambda: (1, 2, 3))
    monkeypatch.setattr(campaign, "wait_for_services", lambda *args: None)
    monkeypatch.setattr(
        campaign, "teardown", lambda *args: {"closure": {"positive_closed": True}, "errors": []}
    )
    environments: list[dict[str, str]] = []

    class SyntheticProcess:
        pid = 999999
        returncode = 0

        def __init__(self, *args: Any, **kwargs: Any) -> None:
            environments.append(kwargs["env"])

    class SyntheticResponse:
        def __enter__(self) -> SyntheticResponse:
            return self

        def __exit__(self, *args: Any) -> None:
            pass

        def read(self) -> bytes:
            return b"// synthetic served workspace only\n"

    monkeypatch.setattr(campaign.subprocess, "Popen", SyntheticProcess)
    monkeypatch.setattr(
        campaign.urllib.request, "urlopen", lambda *args, **kwargs: SyntheticResponse()
    )
    invocations: list[tuple[Any, ...]] = []

    def synthetic_launch(*args: Any) -> dict[str, Any]:
        invocations.append(args)
        if drift:
            (root / "tests/qualification/ligand-workflow-integrated/adapter.ts").write_text(
                "// synthetic mid-campaign drift\n"
            )
        return {"exit_code": 0, "error": None}

    monkeypatch.setattr(campaign.custody, "launch", synthetic_launch)
    for name in ("DATABASE_URL", "NEISTRA_DATABASE_URL", "MOLWEAVE_DATABASE_URL"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("NEISTRA_ADMISSION_BOUND", "4")
    monkeypatch.setenv("NEISTRA_INTEGRATED_HARNESS_ROOT", "/unrelated/inherited")
    argv = integrated_argv(root)
    argv[argv.index("--workload") + 1] = workload
    argv[argv.index("--project") + 1] = runner
    argv[argv.index("--source-root") + 1] = str(snapshot)
    monkeypatch.setattr(
        "sys.argv",
        [*argv, "--candidate-manifest", str(manifest_path), "--candidate-manifest-sha256", pin],
    )
    assert campaign.main() == int(drift)
    preparation = json.loads((root / "output/preparation.json").read_bytes())
    terminal = json.loads((root / "output/terminal.json").read_bytes())
    environment = environments[0]
    observed = preparation["measurement_identity"]
    assert (
        observed
        == terminal["measurement_identity"]
        == json.loads(environment["NEISTRA_BASELINE_MEASUREMENT_IDENTITY"])
    )
    assert observed["kind"] == "candidate-source"
    assert observed["source_manifest"]["sha256"] == pin
    assert observed["source_map_sha256"] == manifest["source_map_sha256"]
    assert observed["protocol"] == campaign.MEASUREMENT_PROTOCOL
    selected = root / "tests/qualification/ligand-workflow-integrated"
    assert environment["NEISTRA_INTEGRATED_HARNESS_ROOT"] == str(selected.resolve())
    assert "NEISTRA_ADMISSION_BOUND" not in environment
    title = f"{workload}: integrated Selection tools cold chain and three warm chains"
    assert preparation["title"] == title
    assert len(preparation["harness"]) == 8
    assert preparation["integrated_selection"] is terminal["integrated_selection"] is True
    assert (
        preparation["observation_protocol"]
        == terminal["observation_protocol"]
        == (campaign.INTEGRATED_OBSERVATION_PROTOCOL)
    )
    assert (
        preparation["source_binding_protocol"]
        == terminal["source_binding_protocol"]
        == (campaign.MEASUREMENT_PROTOCOL)
    )
    assert preparation["diagnostic_prefix_only_not_complete_baseline"] is False
    assert preparation["existing_whole_case_deadline_seconds"] == campaign.DEADLINES[workload]
    command, cwd, _, _, deadline, _ = invocations[0]
    assert cwd == root and deadline == campaign.DEADLINES[workload] + 30
    assert command[command.index("--config") + 1] == str(selected / "playwright.config.ts")
    assert command[command.index("--project") + 1] == runner
    assert command[command.index("--grep") + 1] == r"(?:^| )" + campaign.re.escape(title) + "$"
    assert "--forbid-only" in command
    assert terminal["closure"]["positive_closed"] is True
    assert terminal["measured_sources_unchanged"] is True
    assert (terminal["error"] is None) is (not drift)
    if drift:
        assert "harness changed during campaign" in terminal["error"]
