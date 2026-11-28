"""Pure failure controls for fresh-store coordination; no services or SQL."""

from __future__ import annotations

import json
import re
import zipfile
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from tests.support import entry_filter_campaign as campaign


def specification() -> dict[str, Any]:
    return {
        "id": "repeated-100-chromium",
        "file": "acquisition.spec.ts",
        "title_path": ["acquires repeated 100 entries cold and reuses warm coverage"],
        "project": "chromium",
        "experimental_policy": {
            "maxEntries": 10,
            "maxAtoms": 1000,
            "pollMs": 100,
            "releaseRetryMs": 100,
            "disposeTimeoutMs": 5000,
        },
        "cache_profile": False,
        "timeout_seconds": 60,
    }


def recipe() -> dict[str, Any]:
    return {
        "schema": "entry-filter-fresh-campaigns-v1",
        "ports": dict(zip(campaign.PORT_NAMES, (8340, 8341, 5423), strict=True)),
        "campaigns": [specification()],
    }


def launch_environment(directory: Path) -> dict[str, str]:
    return {campaign.NONCE_VARIABLE: "a" * 64, campaign.DATA_VARIABLE: str(directory / "store")}


def report(output: Path, *, executed: bool) -> dict[str, Any]:
    item = specification()
    result = {"status": "passed", "retry": 0, "errors": []}
    test = {
        "projectName": item["project"],
        "expectedStatus": "passed",
        "results": [result] if executed else [],
        "status": "expected" if executed else "skipped",
    }
    return {
        "config": {
            "workers": 1,
            "shard": None,
            "forbidOnly": True,
            "projects": [
                {"name": item["project"], "outputDir": str(output), "retries": 0, "repeatEach": 1}
            ],
        },
        "suites": [
            {
                "title": item["file"],
                "file": item["file"],
                "specs": [
                    {
                        "title": item["title_path"][0],
                        "file": item["file"],
                        "id": "stable-case-identity",
                        "tags": [],
                        "tests": [test],
                    }
                ],
            }
        ],
        "errors": [],
        "stats": {
            "expected": int(executed),
            "skipped": 0 if executed else 1,
            "unexpected": 0,
            "flaky": 0,
        },
    }


def test_grep_escapes_literal_metacharacters_without_matching_suffixes() -> None:
    title = "qualifies [A+B] (cold)? $1.0"
    expression = campaign.exact_grep(["cold group", title])
    assert re.search(expression, f" chromium acquisition.spec.ts cold group {title}")
    assert not re.search(expression, f" chromium acquisition.spec.ts cold group {title} retry")
    assert not re.search(
        expression, " chromium acquisition.spec.ts cold group qualifies AAB cold 1x0"
    )


def test_list_and_execution_must_have_the_same_stable_identity(tmp_path: Path) -> None:
    item = specification()
    listed = campaign.report_identity(
        report(tmp_path, executed=False), item, tmp_path, executed=False
    )
    actual = campaign.report_identity(
        report(tmp_path, executed=True), item, tmp_path, executed=True
    )
    assert listed == actual


@pytest.mark.parametrize(
    "failure",
    [
        "missing",
        "extra",
        "different-title",
        "different-project",
        "different-file",
        "tagged",
        "errors",
        "retry",
        "repeat",
        "workers",
        "shard",
        "shared-output",
        "only",
        "skipped",
        "flaky",
        "partial",
        "expected-failure",
        "result-error",
    ],
)
def test_rejects_incomplete_or_warmed_execution_evidence(tmp_path: Path, failure: str) -> None:
    value = report(tmp_path, executed=True)
    spec = value["suites"][0]["specs"][0]
    test = spec["tests"][0]
    project = value["config"]["projects"][0]
    if failure == "missing":
        value["suites"] = []
    elif failure == "extra":
        value["suites"][0]["specs"].append(deepcopy(spec))
    elif failure == "different-title":
        spec["title"] += " another"
    elif failure == "different-project":
        test["projectName"] = "mobile-chromium"
    elif failure == "different-file":
        spec["file"] = "another.spec.ts"
    elif failure == "tagged":
        spec["tags"] = ["@different"]
    elif failure == "errors":
        value["errors"] = [{"message": "server startup failed"}]
    elif failure == "retry":
        project["retries"] = 1
    elif failure == "repeat":
        project["repeatEach"] = 2
    elif failure == "workers":
        value["config"]["workers"] = 2
    elif failure == "shard":
        value["config"]["shard"] = {"current": 1, "total": 2}
    elif failure == "shared-output":
        project["outputDir"] = str(tmp_path.parent)
    elif failure == "only":
        value["config"]["forbidOnly"] = False
    elif failure == "skipped":
        test["results"][0]["status"] = "skipped"
    elif failure == "flaky":
        test["status"] = "flaky"
        test["results"].append(deepcopy(test["results"][0]))
    elif failure == "partial":
        test["results"] = []
    elif failure == "expected-failure":
        test["expectedStatus"] = "failed"
    elif failure == "result-error":
        test["results"][0]["errors"] = [{"message": "assertion failed"}]
    with pytest.raises(campaign.Refusal):
        campaign.report_identity(value, specification(), tmp_path, executed=True)


def test_discovery_cannot_contain_executed_results(tmp_path: Path) -> None:
    with pytest.raises(campaign.Refusal, match="unexpectedly executed"):
        campaign.report_identity(
            report(tmp_path, executed=True), specification(), tmp_path, executed=False
        )


@pytest.mark.parametrize("failure", ["reuse-id", "shared-port", "boolean-policy", "missing-policy"])
def test_recipe_requires_distinct_cold_invocations_and_explicit_policy(failure: str) -> None:
    value = recipe()
    if failure == "reuse-id":
        value["campaigns"].append(deepcopy(value["campaigns"][0]))
    elif failure == "shared-port":
        value["ports"][campaign.PORT_NAMES[1]] = value["ports"][campaign.PORT_NAMES[0]]
    elif failure == "boolean-policy":
        value["campaigns"][0]["experimental_policy"]["maxEntries"] = True
    elif failure == "missing-policy":
        del value["campaigns"][0]["experimental_policy"]["maxEntries"]
    with pytest.raises(campaign.Refusal):
        campaign.validate_campaigns(value)


def test_explicit_cold_replicates_get_distinct_stores_without_warm_retry() -> None:
    value = recipe()
    replica = deepcopy(value["campaigns"][0])
    replica["id"] = "repeated-100-chromium-second-cold-store"
    value["campaigns"].append(replica)
    assert [row["id"] for row in campaign.validate_campaigns(value)] == [
        "repeated-100-chromium",
        "repeated-100-chromium-second-cold-store",
    ]


def test_new_store_refuses_preexisting_empty_directory_and_symlink(tmp_path: Path) -> None:
    empty = tmp_path / "used"
    empty.mkdir()
    with pytest.raises(campaign.Refusal, match="Never-used"):
        campaign.fresh_directory(empty)
    linked = tmp_path / "linked"
    linked.symlink_to(empty, target_is_directory=True)
    with pytest.raises(campaign.Refusal, match="Symlink"):
        campaign.fresh_directory(linked)


def test_historical_guidance_bodies_never_enter_the_source_capsule(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    names = [
        str(campaign.CONFIG),
        "tests/support/entry_filter_campaign.py",
        "docs/PRODUCT_SPEC.md",
        "docs/RELEASE_NOTES.md",
        "apps/web/src/App.tsx",
    ]
    historical = b"guidance-body-must-never-be-copied"
    for name in names:
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(historical if name.startswith("docs/") else b"selected source\n")
    monkeypatch.setattr(
        campaign, "__file__", str(tmp_path / "tests/support/entry_filter_campaign.py")
    )
    monkeypatch.setattr(campaign, "git", lambda *_: "\0".join(names).encode())
    sources = campaign.source_inventory(tmp_path)
    capsule = tmp_path / "source.zip"
    campaign.source_capsule(tmp_path, capsule, sources)
    assert "apps/web/src/App.tsx" in sources
    assert "docs/PRODUCT_SPEC.md" not in sources
    assert "docs/RELEASE_NOTES.md" not in sources
    assert "docs/PRODUCT_SPEC.md" in campaign.guidance_hashes(tmp_path)
    with zipfile.ZipFile(capsule) as archive:
        assert archive.testzip() is None
        assert all(historical not in archive.read(name) for name in archive.namelist())


def test_raw_retention_copies_every_present_sidecar_and_records_absence(tmp_path: Path) -> None:
    store = tmp_path / "store"
    store.mkdir()
    bodies = {
        "one.db": b"original database",
        "one.db-wal": b"original wal",
        "one.db-shm": b"original shm",
        "nested/two.sqlite3": b"second database",
    }
    for name, data in bodies.items():
        path = store / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    receipt = campaign.retain_raw(store, tmp_path / "closed-raw")
    assert receipt["primary_diagnostic_sql_before_copy"] is False
    assert len(receipt["files"]) == 4
    for name, data in bodies.items():
        assert (store / name).read_bytes() == (tmp_path / "closed-raw" / name).read_bytes() == data
    assert receipt["database_sidecar_presence"] == [
        {"database": str(store / "nested/two.sqlite3"), "wal_present": False, "shm_present": False},
        {"database": str(store / "one.db"), "wal_present": True, "shm_present": True},
    ]


def test_raw_retention_refuses_symlink_without_opening_target(tmp_path: Path) -> None:
    store = tmp_path / "store"
    store.mkdir()
    external = tmp_path / "external.db"
    external.write_bytes(b"must remain outside owned store")
    (store / "alias.db").symlink_to(external)
    with pytest.raises(campaign.Refusal, match="Symlink"):
        campaign.retain_raw(store, tmp_path / "closed-raw")
    assert external.read_bytes() == b"must remain outside owned store"


@pytest.mark.parametrize("code", [0, 1])
@pytest.mark.parametrize("kind", ["launch-session", "exact-campaign-environment"])
def test_terminal_wrapper_orphans_receive_owned_session_cleanup(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    code: int,
    kind: str,
) -> None:
    uid = campaign.os.getuid()
    child = campaign.ProcessIdentity(500, uid, 1, 500, 100, "child-command", "S")
    orphan = campaign.ProcessIdentity(
        501, uid, 1, 700 if kind == "exact-campaign-environment" else 500, 101, "owned-server", "S"
    )
    cleaned: list[campaign.ProcessIdentity] = []
    process = SimpleNamespace(pid=500, wait=lambda **_: code, poll=lambda: code)
    monkeypatch.setattr(campaign.subprocess, "Popen", lambda *_, **__: process)
    monkeypatch.setattr(campaign.time, "clock_gettime", lambda _: 0.0)
    monkeypatch.setattr(campaign, "process_identity", lambda _: child)
    proof = campaign.ProcessOwnership(orphan, kind, "a" * 64, str(tmp_path / "store"))
    monkeypatch.setattr(campaign, "owned_processes", lambda *_: [proof])
    monkeypatch.setattr(
        campaign, "terminate_owned_processes", lambda item, *_: cleaned.append(item) or []
    )
    result = campaign.launch(["fake"], tmp_path, launch_environment(tmp_path), tmp_path, 5, [])
    assert cleaned == [child]
    assert result["exit_code"] == code
    assert result["process"]["session"] == 500


def test_failed_closure_never_calls_raw_retention(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    attempts: list[Path] = []

    def refuse(*_: object) -> dict[str, Any]:
        raise campaign.Refusal("Active campaign owners: [123]")

    monkeypatch.setattr(campaign, "inspect_closure", refuse)
    monkeypatch.setattr(campaign, "retain_raw", lambda source, _: attempts.append(source))
    result = campaign.run_campaign(tmp_path, tmp_path, specification(), recipe()["ports"], [], None)
    assert result["pass"] is False
    assert "Active campaign owners" in result["error"]
    assert "Active campaign owners" in result["closure_or_retention_error"]
    assert attempts == []


def test_discovery_warming_is_retained_and_stops_native_launch(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[list[str]] = []
    monkeypatch.setattr(campaign, "inspect_closure", lambda *_: {"positive_closed": True})

    def launch(
        argv: list[str],
        _root: Path,
        environment: dict[str, str],
        directory: Path,
        _timeout: int,
        _children: list[campaign.ProcessIdentity],
    ) -> dict[str, Any]:
        calls.append(argv)
        store = Path(environment["NEISTRA_E2E_DATA_DIR"])
        store.mkdir()
        (store / "unexpected.db").write_bytes(b"unexpected discovery side effect")
        value = report(directory / "output", executed=False)
        Path(environment["PLAYWRIGHT_JSON_OUTPUT_FILE"]).write_text(json.dumps(value))
        return {"exit_code": 0, "error": None}

    monkeypatch.setattr(campaign, "launch", launch)
    result = campaign.run_campaign(tmp_path, tmp_path, specification(), recipe()["ports"], [], None)
    assert len(calls) == 1 and "--list" in calls[0]
    assert result["pass"] is False
    assert result["positive_closed"] is True and result["raw_retained"] is True
    assert "Discovery created a store" in result["error"]
    assert (tmp_path / specification()["id"] / "store/unexpected.db").is_file()


def test_failed_native_and_partial_raw_copy_keep_both_failures(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(campaign, "inspect_closure", lambda *_: {"positive_closed": True})

    def launch(
        argv: list[str],
        _root: Path,
        environment: dict[str, str],
        directory: Path,
        _timeout: int,
        _children: list[campaign.ProcessIdentity],
    ) -> dict[str, Any]:
        if "--list" in argv:
            value = report(directory / "output", executed=False)
            Path(environment["PLAYWRIGHT_JSON_OUTPUT_FILE"]).write_text(json.dumps(value))
            return {"exit_code": 0, "error": None}
        store = Path(environment["NEISTRA_E2E_DATA_DIR"])
        store.mkdir()
        (store / "original.db").write_bytes(b"original failure store")
        return {"exit_code": 1, "error": None}

    def partial_copy(_source: Path, destination: Path) -> dict[str, Any]:
        destination.mkdir()
        (destination / "original.db").write_bytes(b"partial")
        raise OSError("copy failed after retaining partial body")

    monkeypatch.setattr(campaign, "launch", launch)
    monkeypatch.setattr(campaign, "retain_raw", partial_copy)
    result = campaign.run_campaign(tmp_path, tmp_path, specification(), recipe()["ports"], [], None)
    directory = tmp_path / specification()["id"]
    assert result["pass"] is False
    assert "native process failed" in result["error"]
    assert "copy failed" in result["closure_or_retention_error"]
    assert (directory / "store/original.db").read_bytes() == b"original failure store"
    assert (directory / "closed-raw/original.db").read_bytes() == b"partial"
    assert json.loads((directory / "campaign.json").read_bytes())["error"] == result["error"]


def test_environment_separates_profiled_capacity_from_unprofiled_timing(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("MOLWEAVE_DATABASE_URL", "must-not-inherit")
    monkeypatch.setenv("NEISTRA_ENTRY_FILTER_CACHE_TRACE", "1")
    monkeypatch.setenv("DATABASE_URL", "must-not-inherit")
    item = specification()
    environment = campaign.campaign_environment(
        tmp_path, tmp_path / "case", item, recipe()["ports"]
    )
    assert "DATABASE_URL" not in environment and "MOLWEAVE_DATABASE_URL" not in environment
    assert "NEISTRA_ENTRY_FILTER_CACHE_TRACE" not in environment
    assert environment["NEISTRA_PROPERTY_WORKER_TRACE"].endswith(
        "/store/qualification/worker-turns.jsonl"
    )
    assert environment["NEISTRA_PERFORMANCE"] == "0"
    assert json.loads(environment[campaign.POLICY_VARIABLE]) == item["experimental_policy"]
    item["cache_profile"] = True
    profiled = campaign.campaign_environment(tmp_path, tmp_path / "case2", item, recipe()["ports"])
    assert profiled["NEISTRA_ENTRY_FILTER_CACHE_TRACE"] == "1"
    item["cache_profile"] = False
    item["worker_trace"] = False
    ordinary = campaign.campaign_environment(
        tmp_path, tmp_path / "ordinary", item, recipe()["ports"]
    )
    assert "NEISTRA_PROPERTY_WORKER_TRACE" not in ordinary
    assert "NEISTRA_ENTRY_FILTER_CACHE_TRACE" not in ordinary


def test_cache_profiling_cannot_silently_run_without_its_worker_entry_point() -> None:
    configured = recipe()
    configured["campaigns"][0].update({"cache_profile": True, "worker_trace": False})
    with pytest.raises(campaign.Refusal, match="traced-worker"):
        campaign.validate_campaigns(configured)


def baseline_metadata() -> dict[str, Any]:
    return {
        "implementation": "legacy161",
        "released161": {
            "tag": "v0.39.0",
            "runtimeCommit": "a" * 40,
            "verificationReceiptPath": "/tmp/owned-prerequisite.json",
            "verificationReceiptSha256": "b" * 64,
        },
    }


def test_baseline_metadata_is_explicit_and_does_not_inherit_an_environment_overlay(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv(campaign.BASELINE_VARIABLE, '{"DATABASE_URL":"must-not-inherit"}')
    item = specification()
    plain = campaign.campaign_environment(tmp_path, tmp_path / "plain", item, recipe()["ports"])
    assert campaign.BASELINE_VARIABLE not in plain
    item["browser_baseline"] = baseline_metadata()
    configured = recipe()
    configured["campaigns"] = [item]
    campaign.validate_campaigns(configured)
    environment = campaign.campaign_environment(
        tmp_path, tmp_path / "baseline", item, configured["ports"]
    )
    assert json.loads(environment[campaign.BASELINE_VARIABLE]) == item["browser_baseline"]
    assert "DATABASE_URL" not in environment


@pytest.mark.parametrize(
    "failure",
    [
        "unknown-mode",
        "wrong-tag",
        "bad-commit",
        "bad-hash",
        "relative-path",
        "traversal",
        "extra-env",
    ],
)
def test_baseline_metadata_refuses_ambiguous_prerequisites_and_extra_environment(
    failure: str,
) -> None:
    value = baseline_metadata()
    if failure == "unknown-mode":
        value["implementation"] = "whichever-selector-exists"
    elif failure == "wrong-tag":
        value["released161"]["tag"] = "v0.38.0"
    elif failure == "bad-commit":
        value["released161"]["runtimeCommit"] = "master"
    elif failure == "bad-hash":
        value["released161"]["verificationReceiptSha256"] = "unverified"
    elif failure == "relative-path":
        value["released161"]["verificationReceiptPath"] = "receipt.json"
    elif failure == "traversal":
        value["released161"]["verificationReceiptPath"] = "/tmp/owned/../other.json"
    elif failure == "extra-env":
        value["DATABASE_URL"] = "must-not-forward"
    configured = recipe()
    configured["campaigns"][0]["browser_baseline"] = value
    with pytest.raises(campaign.Refusal):
        campaign.validate_campaigns(configured)


def install_processes(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    rows: dict[int, campaign.ProcessMetadata | Exception],
) -> None:
    """Use file-free process controls; never inspect or signal real test-host PIDs."""
    fake = tmp_path / "fake-proc"
    fake.mkdir()
    for pid in rows:
        (fake / str(pid)).mkdir()
    original = Path.iterdir
    monkeypatch.setattr(
        Path, "iterdir", lambda path: original(fake if path == Path("/proc") else path)
    )

    def metadata(pid: int) -> campaign.ProcessMetadata | None:
        row = rows.get(pid)
        if isinstance(row, Exception):
            raise row
        return row

    monkeypatch.setattr(campaign, "process_metadata", metadata)

    def identity(pid: int) -> campaign.ProcessIdentity | None:
        item = metadata(pid)
        if item is None:
            return None
        return campaign.ProcessIdentity(
            item.pid,
            item.uid,
            item.ppid,
            item.session,
            item.start_ticks,
            "checked-command",
            item.state,
        )

    monkeypatch.setattr(campaign, "process_identity", identity)


@pytest.mark.parametrize("denied_command", [False, True])
def test_known_foreign_uid_session_blocks_closure_before_command_access(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    denied_command: bool,
) -> None:
    uid = campaign.os.getuid()
    child = campaign.ProcessIdentity(500, uid, 1, 500, 100, "child", "S")
    install_processes(
        tmp_path,
        monkeypatch,
        {
            700: campaign.ProcessMetadata(700, uid + 1, 1, 500, 101, "S"),
        },
    )
    attempted: list[int] = []

    def command_identity(pid: int) -> campaign.ProcessIdentity:
        attempted.append(pid)
        if denied_command:
            raise PermissionError("changed UID denies command access")
        return campaign.ProcessIdentity(pid, uid + 1, 1, 500, 101, "readable", "S")

    monkeypatch.setattr(campaign, "process_identity", command_identity)
    with pytest.raises(campaign.Refusal, match="Active campaign owners"):
        campaign.inspect_closure([tmp_path / "evidence"], (), [child], [], None)
    assert attempted == []


def test_unrelated_foreign_uid_process_does_not_require_command_access(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    uid = campaign.os.getuid()
    child = campaign.ProcessIdentity(500, uid, 1, 500, 100, "child", "S")
    install_processes(
        tmp_path,
        monkeypatch,
        {
            700: campaign.ProcessMetadata(700, uid + 1, 1, 999, 101, "S"),
        },
    )

    def forbidden(_: int) -> campaign.ProcessIdentity:
        raise AssertionError("unrelated foreign command must not be inspected")

    monkeypatch.setattr(campaign, "process_identity", forbidden)
    assert campaign.inspect_closure([tmp_path / "evidence"], (), [child], [], None)[
        "positive_closed"
    ]


def test_unreadable_stat_cannot_establish_process_is_unrelated(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    install_processes(tmp_path, monkeypatch, {700: PermissionError("stat denied")})
    with pytest.raises(campaign.Refusal, match="Cannot positively inspect processes"):
        campaign.inspect_closure([tmp_path / "evidence"], (), [], [], None)


def environment_bytes(nonce: str, directory: str) -> bytes:
    return (f"{campaign.NONCE_VARIABLE}={nonce}\0{campaign.DATA_VARIABLE}={directory}\0").encode()


@pytest.mark.parametrize("change", ["none", "nonce", "directory", "uid", "old-start", "duplicate"])
def test_detached_cleanup_requires_exact_nonce_data_uid_and_launch_boundary(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    change: str,
) -> None:
    uid = campaign.os.getuid()
    child = campaign.ProcessIdentity(500, uid, 1, 500, 100, "child", "S")
    environment = launch_environment(tmp_path)
    nonce = "b" * 64 if change == "nonce" else environment[campaign.NONCE_VARIABLE]
    directory = (
        str(tmp_path / "other") if change == "directory" else environment[campaign.DATA_VARIABLE]
    )
    raw = environment_bytes(nonce, directory)
    if change == "duplicate":
        raw += f"{campaign.NONCE_VARIABLE}={nonce}\0".encode()
    install_processes(
        tmp_path,
        monkeypatch,
        {
            700: campaign.ProcessMetadata(
                700, uid + int(change == "uid"), 1, 700, 99 if change == "old-start" else 101, "S"
            ),
        },
    )
    monkeypatch.setattr(
        campaign,
        "environment_owns_process",
        lambda _pid, token, data: campaign.environment_matches(raw, token, data),
    )
    found = campaign.owned_processes(child, environment)
    if change == "none":
        assert len(found) == 1
        assert found[0].identity.session == 700
        assert found[0].kind == "exact-campaign-environment"
        assert found[0].data_directory == environment[campaign.DATA_VARIABLE]
    else:
        assert found == []


def test_detached_server_cleanup_retains_identity_and_exact_proof_before_signal(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    uid = campaign.os.getuid()
    child = campaign.ProcessIdentity(500, uid, 1, 500, 100, "child", "S")
    server = campaign.ProcessIdentity(700, uid, 1, 700, 101, "server", "S")
    environment = launch_environment(tmp_path)
    proof = campaign.ProcessOwnership(
        server,
        "exact-campaign-environment",
        environment[campaign.NONCE_VARIABLE],
        environment[campaign.DATA_VARIABLE],
    )
    live = [proof]
    children = [child]
    actions: list[dict[str, Any]] = []
    signalled: list[tuple[int, int]] = []
    monkeypatch.setattr(campaign, "owned_processes", lambda *_: list(live))
    monkeypatch.setattr(campaign, "process_identity", lambda _: server)
    monkeypatch.setattr(campaign, "environment_owns_process", lambda *_: True)
    monkeypatch.setattr(campaign.os, "pidfd_open", lambda _: 42)
    monkeypatch.setattr(campaign.os, "close", lambda _: None)

    def send(descriptor: int, sig: int) -> None:
        assert children == [child, server]
        assert actions[0]["ownership"]["identity"]["pid"] == 700
        assert actions[0]["outcome"] == "not-sent"
        signalled.append((descriptor, sig))
        live.clear()

    monkeypatch.setattr(campaign.signal, "pidfd_send_signal", send)
    campaign.terminate_owned_processes(child, environment, children, actions)
    assert signalled == [(42, campaign.signal.SIGTERM)]
    assert actions[0]["outcome"] == "signal-sent"
    assert actions[0]["ownership"]["kind"] == "exact-campaign-environment"


def test_detached_ownership_rechecked_before_pidfd_signal_and_refusal_is_retained(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    uid = campaign.os.getuid()
    child = campaign.ProcessIdentity(500, uid, 1, 500, 100, "child", "S")
    server = campaign.ProcessIdentity(700, uid, 1, 700, 101, "server", "S")
    environment = launch_environment(tmp_path)
    proof = campaign.ProcessOwnership(
        server,
        "exact-campaign-environment",
        environment[campaign.NONCE_VARIABLE],
        environment[campaign.DATA_VARIABLE],
    )
    children = [child]
    actions: list[dict[str, Any]] = []
    signals: list[object] = []
    monkeypatch.setattr(campaign, "owned_processes", lambda *_: [proof])
    monkeypatch.setattr(campaign, "process_identity", lambda _: server)
    monkeypatch.setattr(campaign, "environment_owns_process", lambda *_: False)
    monkeypatch.setattr(campaign.os, "pidfd_open", lambda _: 42)
    monkeypatch.setattr(campaign.os, "close", lambda _: None)
    monkeypatch.setattr(campaign.signal, "pidfd_send_signal", lambda *args: signals.append(args))
    with pytest.raises(campaign.Refusal, match="ownership changed"):
        campaign.terminate_owned_processes(child, environment, children, actions)
    assert signals == []
    assert children == [child, server]
    assert actions[0]["outcome"] == "refused"
    assert "ownership changed" in actions[0]["error"]


def test_wrapper_identity_loss_keeps_failure_and_nonce_bound_cleanup(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    uid = campaign.os.getuid()
    server = campaign.ProcessIdentity(700, uid, 1, 700, 101, "server", "S")
    process = SimpleNamespace(pid=500, wait=lambda **_: 1, poll=lambda: 1)
    seen: list[campaign.LaunchBoundary] = []
    monkeypatch.setattr(campaign.subprocess, "Popen", lambda *_, **__: process)
    monkeypatch.setattr(campaign, "process_identity", lambda _: None)

    def cleanup(
        boundary: campaign.LaunchBoundary,
        _environment: dict[str, str],
        children: list[campaign.ProcessIdentity],
        actions: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        seen.append(boundary)
        children.append(server)
        actions.append({"outcome": "signal-sent", "proof": "exact-campaign-environment"})
        return actions

    monkeypatch.setattr(campaign, "terminate_owned_processes", cleanup)
    result = campaign.launch(["fake"], tmp_path, launch_environment(tmp_path), tmp_path, 5, [])
    assert len(seen) == 1 and seen[0].pid == 500
    assert "not an observed child identity" in seen[0].basis
    assert result["exit_code"] is None and "Missing isolated child identity" in result["error"]
    assert "process" not in result
    assert result["known_campaign_processes"][0]["pid"] == 700
    assert result["termination_actions"][0]["outcome"] == "signal-sent"


def test_constructor_interruption_retains_unobserved_boundary_for_nonce_cleanup(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: list[campaign.LaunchBoundary] = []

    def interrupted(*_: object, **__: object) -> None:
        raise KeyboardInterrupt("interrupted while obtaining the child handle")

    def cleanup(
        boundary: campaign.LaunchBoundary,
        _environment: dict[str, str],
        _children: list[campaign.ProcessIdentity],
        actions: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        seen.append(boundary)
        return actions

    monkeypatch.setattr(campaign.subprocess, "Popen", interrupted)
    monkeypatch.setattr(campaign, "terminate_owned_processes", cleanup)
    result = campaign.launch(["fake"], tmp_path, launch_environment(tmp_path), tmp_path, 5, [])
    assert result["interrupted"] is True and result["exit_code"] is None
    assert len(seen) == 1 and seen[0].pid is None and seen[0].session is None
    assert seen[0].start_ticks > 0
    assert "process" not in result and result["known_campaign_processes"] == []


@pytest.mark.parametrize("change", ["uid", "old-start"])
def test_observed_wrapper_mismatch_retains_session_but_uses_original_launch_uid(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    change: str,
) -> None:
    uid = campaign.os.getuid()
    floor = campaign.os.sysconf("SC_CLK_TCK")
    observed = campaign.ProcessIdentity(
        500,
        uid + int(change == "uid"),
        1,
        500,
        floor - 1 if change == "old-start" else floor,
        "observed-command",
        "S",
    )
    process = SimpleNamespace(pid=500, wait=lambda **_: 1, poll=lambda: 1)
    seen: list[campaign.LaunchBoundary] = []
    monkeypatch.setattr(campaign.time, "clock_gettime", lambda _: 1.0)
    monkeypatch.setattr(campaign.subprocess, "Popen", lambda *_, **__: process)
    monkeypatch.setattr(campaign, "process_identity", lambda _: observed)

    def cleanup(
        boundary: campaign.LaunchBoundary,
        _environment: dict[str, str],
        _children: list[campaign.ProcessIdentity],
        actions: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        seen.append(boundary)
        return actions

    monkeypatch.setattr(campaign, "terminate_owned_processes", cleanup)
    result = campaign.launch(["fake"], tmp_path, launch_environment(tmp_path), tmp_path, 5, [])
    assert result["exit_code"] is None and "launch UID/start boundary" in result["error"]
    assert len(seen) == 1 and seen[0].uid == uid and seen[0].start_ticks == floor
    assert result["known_campaign_processes"][0]["session"] == 500
    assert result["process"]["uid"] == observed.uid


def integrated_specification(
    file: str = "entry-filters.spec.ts", project: str = "chromium"
) -> dict[str, Any]:
    return {
        **specification(),
        "suite": "integrated-entry-filters-e2e-v1",
        "file": file,
        "project": project,
        "title_path": ["real filter workflow (light)"],
    }


def test_legacy_campaign_argv_is_unchanged_by_absent_suite() -> None:
    item = specification()
    assert campaign.campaign_command(item) == [
        "corepack",
        "pnpm",
        "exec",
        "playwright",
        "test",
        "--config",
        "tests/qualification/entry-filters/playwright.config.ts",
        "tests/qualification/entry-filters/acquisition.spec.ts",
        "--project",
        "chromium",
        "--grep",
        campaign.exact_grep(item["title_path"]),
        "--workers",
        "1",
        "--retries",
        "0",
        "--repeat-each",
        "1",
        "--forbid-only",
        "--reporter",
        "json",
    ]


@pytest.mark.parametrize(
    ("file", "project"),
    [
        ("entry-filters.spec.ts", "chromium"),
        ("entry-filters.spec.ts", "mobile-chromium"),
        ("entry-filters-zoom.spec.ts", "chromium"),
    ],
)
def test_integrated_suite_has_only_its_fixed_config_and_allowlisted_workflow(
    file: str, project: str
) -> None:
    item = integrated_specification(file, project)
    configured = recipe()
    configured["campaigns"] = [item]
    assert campaign.validate_campaigns(configured) == [item]
    argv = campaign.campaign_command(item)
    assert argv == [
        "corepack",
        "pnpm",
        "exec",
        "playwright",
        "test",
        "--config",
        "tests/qualification/entry-filters/integrated.playwright.config.ts",
        f"tests/e2e/{file}",
        "--project",
        project,
        "--grep",
        campaign.exact_grep(item["title_path"]),
        "--workers",
        "1",
        "--retries",
        "0",
        "--repeat-each",
        "1",
        "--forbid-only",
        "--reporter",
        "json",
    ]


@pytest.mark.parametrize("value", [None, False, True, 1, [], {}, "", "other", "../e2e"])
def test_integrated_suite_rejects_unknown_null_and_nonstring_suite(value: Any) -> None:
    configured = recipe()
    configured["campaigns"] = [{**integrated_specification(), "suite": value}]
    with pytest.raises(campaign.Refusal):
        campaign.validate_campaigns(configured)


@pytest.mark.parametrize(
    "file",
    [
        "acquisition.spec.ts",
        "../e2e/entry-filters.spec.ts",
        "tests/e2e/entry-filters.spec.ts",
        "/tmp/entry-filters.spec.ts",
        "entry-filters.spec.ts/../entry-filters.spec.ts",
        "entry-filters.spec.ts\0",
        None,
        True,
        7,
        [],
        {},
    ],
)
def test_integrated_suite_rejects_file_overlay_and_wrong_type(file: Any) -> None:
    configured = recipe()
    configured["campaigns"] = [{**integrated_specification(), "file": file}]
    with pytest.raises(campaign.Refusal):
        campaign.validate_campaigns(configured)


@pytest.mark.parametrize("field", ["config", "config_path", "path", "env", "environment", "files"])
@pytest.mark.parametrize("location", ["campaign", "recipe"])
def test_integrated_suite_rejects_extra_configuration_and_environment_overlays(
    field: str, location: str
) -> None:
    configured = recipe()
    configured["campaigns"] = [integrated_specification()]
    target = configured["campaigns"][0] if location == "campaign" else configured
    target[field] = {"DATABASE_URL": "must-not-forward"}
    with pytest.raises(campaign.Refusal):
        campaign.validate_campaigns(configured)


@pytest.mark.parametrize("project", ["mobile-chromium", "webkit", None, [], {}])
def test_actual_zoom_refuses_an_unqualified_runner(project: Any) -> None:
    configured = recipe()
    configured["campaigns"] = [
        {**integrated_specification("entry-filters-zoom.spec.ts"), "project": project}
    ]
    with pytest.raises(campaign.Refusal):
        campaign.validate_campaigns(configured)


def integrated_report(output: Path, *, executed: bool) -> dict[str, Any]:
    value = report(output, executed=executed)
    item = integrated_specification()
    value["suites"][0]["file"] = item["file"]
    value["suites"][0]["title"] = item["file"]
    spec = value["suites"][0]["specs"][0]
    spec["file"] = item["file"]
    spec["title"] = item["title_path"][0]
    return value


def test_integrated_discovery_and_execution_keep_exact_report_identity(tmp_path: Path) -> None:
    item = integrated_specification()
    listed = campaign.report_identity(
        integrated_report(tmp_path, executed=False), item, tmp_path, executed=False
    )
    executed = campaign.report_identity(
        integrated_report(tmp_path, executed=True), item, tmp_path, executed=True
    )
    assert listed == executed
    assert listed == {
        "file": item["file"],
        "title_path": item["title_path"],
        "project": item["project"],
        "id": "stable-case-identity",
        "tags": [],
    }
    with pytest.raises(campaign.Refusal, match="Selected test identity differs"):
        campaign.report_identity(report(tmp_path, executed=True), item, tmp_path, executed=True)


@pytest.mark.parametrize("changed_identity", [False, True])
def test_integrated_run_refuses_discovery_execution_id_change_without_native_launch(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, changed_identity: bool
) -> None:
    calls: list[list[str]] = []
    monkeypatch.setattr(campaign, "inspect_closure", lambda *_: {"positive_closed": True})
    # Metadata-only mock: neither this test nor the helper connects to or copies a database.
    monkeypatch.setattr(campaign, "retain_raw", lambda *_: {"files": [{"fixture": "no-SQL"}]})

    def launch(
        argv: list[str],
        _root: Path,
        environment: dict[str, str],
        directory: Path,
        _timeout: int,
        _children: list[campaign.ProcessIdentity],
    ) -> dict[str, Any]:
        calls.append(argv)
        executed = "--list" not in argv
        value = integrated_report(directory / "output", executed=executed)
        if executed and changed_identity:
            value["suites"][0]["specs"][0]["id"] = "substituted-native-identity"
        Path(environment["PLAYWRIGHT_JSON_OUTPUT_FILE"]).write_text(json.dumps(value))
        return {"exit_code": 0, "error": None}

    monkeypatch.setattr(campaign, "launch", launch)
    result = campaign.run_campaign(
        tmp_path, tmp_path, integrated_specification(), recipe()["ports"], [], None
    )
    assert len(calls) == 2
    assert all(
        argv[: len(campaign.campaign_command(integrated_specification()))]
        == campaign.campaign_command(integrated_specification())
        for argv in calls
    )
    assert ("--list" in calls[0]) and ("--list" not in calls[1])
    assert result["pass"] is not changed_identity
    if changed_identity:
        assert "Execution identity differs from discovery" in result["error"]
    else:
        assert result["identity"]["id"] == "stable-case-identity"
