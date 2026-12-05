"""Startup-monitor regression proposals; no services, scientific jobs or SQL.

The controlled-launch test starts one real owned Python child through the existing
campaign launcher. Two filesystem handshakes establish actual monitor observation
before and after child-created empty storage, without a guessed startup delay.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

import pytest

from tests.support import entry_filter_campaign as campaign
from tests.support.entry_filter_staging import StagingRefusal

J = dict[str, Any]
ROOT = Path(__file__).resolve().parents[2]

# Executed only by the explicitly selected disposable regression, never on import.
# This is a bootstrap/lifecycle child, not a substitute molecular worker or API.
BOOTSTRAP = r"""
import json
import os
from pathlib import Path
import sys
import time

store, absent_observed, created_observed, receipt = map(Path, sys.argv[1:])
deadline = time.monotonic() + 5
while not absent_observed.is_file():
    if time.monotonic() >= deadline:
        raise RuntimeError("The real monitor never observed absent cold storage")
    time.sleep(0.005)
if os.path.lexists(store):
    raise RuntimeError("Something created/warmed the cold store before its child")
store.mkdir()
while not created_observed.is_file():
    if time.monotonic() >= deadline:
        raise RuntimeError("The real monitor never observed child-created storage")
    time.sleep(0.005)
if list(store.iterdir()):
    raise RuntimeError("The startup monitor warmed the empty store")
with receipt.open("x") as handle:
    json.dump({"pid": os.getpid(), "created_by_child": True,
               "store_empty": True, "two_monitor_observations": True}, handle)
    handle.flush()
    os.fsync(handle.fileno())
"""


def environment(store: Path) -> dict[str, str]:
    result = {
        key: value
        for key, value in os.environ.items()
        if key in {"PATH", "LANG", "LC_ALL", "LC_CTYPE", "TZ"}
    }
    result.update(
        {
            campaign.NONCE_VARIABLE: "c" * 64,
            campaign.DATA_VARIABLE: str(store),
            campaign.STAGING_VARIABLE: campaign.STAGING_MODE,
            "NEISTRA_ENTRY_FILTER_CANDIDATE": "a" * 40,
            "PYTHONDONTWRITEBYTECODE": "1",
        }
    )
    return result


def filesystem_state(root: Path) -> dict[str, tuple[int, ...]]:
    """No-follow identity/size/write metadata, excluding ordinary read atime."""
    result: dict[str, tuple[int, ...]] = {}
    for path in [root, *sorted(root.rglob("*"))]:
        value = path.lstat()
        result[str(path.relative_to(root))] = (
            value.st_dev,
            value.st_ino,
            value.st_mode,
            value.st_nlink,
            value.st_size,
            value.st_mtime_ns,
            value.st_ctime_ns,
        )
    return result


def test_controlled_launch_waits_for_child_created_cold_store(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    native = tmp_path / "native"
    native.mkdir()
    store = tmp_path / "store"
    absent = native / "monitor-observed-absent.json"
    created = native / "monitor-observed-created.json"
    receipt = native / "bootstrap-receipt.json"
    original = campaign.capture_stage_actor
    observations: list[str] = []

    def observed_capture(
        root: Path,
        env: dict[str, str],
        directory: Path,
        children: list[campaign.ProcessIdentity],
    ) -> J | None:
        first = not absent.exists()
        existed_before = os.path.lexists(store)
        result = original(root, env, directory, children)
        assert result is None  # This bootstrap child never publishes entered.
        if first:
            assert not existed_before and not os.path.lexists(store)
            with absent.open("x") as handle:
                json.dump({"absent_before_and_after_real_monitor": True}, handle)
            observations.append("absent")
        elif existed_before:
            assert store.is_dir() and list(store.iterdir()) == []
            if not created.exists():
                with created.open("x") as handle:
                    json.dump({"empty_after_real_monitor": True}, handle)
                observations.append("child-created-empty")
        return result

    monkeypatch.setattr(campaign, "capture_stage_actor", observed_capture)
    children: list[campaign.ProcessIdentity] = []
    result = campaign.launch(
        [
            sys.executable,
            "-B",
            "-c",
            BOOTSTRAP,
            str(store),
            str(absent),
            str(created),
            str(receipt),
        ],
        ROOT,
        environment(store),
        native,
        10,
        children,
    )
    assert result["exit_code"] == 0, result["error"]
    assert result["error"] is None and result["interrupted"] is False
    assert observations == ["absent", "child-created-empty"]
    child = json.loads(receipt.read_bytes())
    assert child == {
        "pid": result["process"]["pid"],
        "created_by_child": True,
        "store_empty": True,
        "two_monitor_observations": True,
    }
    assert store.is_dir() and list(store.iterdir()) == []
    assert not (store / "qualification").exists()
    assert not (native / "stage-actor-receipt.json").exists()
    assert "stage_actor_receipt" not in result
    assert len(children) == 1 and children[0].pid == child["pid"]
    assert result["termination_actions"] == []
    assert json.loads((native / "execution.json").read_bytes()) == result
    current = campaign.process_metadata(children[0].pid)
    assert current is None or current.start_ticks != children[0].start_ticks


@pytest.mark.parametrize("missing", ["store", "qualification", "staging", "entered"])
def test_known_startup_absence_is_read_only_and_grants_no_actor(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    missing: str,
) -> None:
    store = tmp_path / "store"
    native = tmp_path / "native"
    native.mkdir()
    if missing != "store":
        store.mkdir()
    if missing in {"staging", "entered"}:
        (store / "qualification").mkdir()
    if missing == "entered":
        (store / "qualification/staged-fairness").mkdir(mode=0o700)
    before = filesystem_state(tmp_path)

    def no_actor_probe(_pid: int) -> campaign.ProcessIdentity | None:
        raise AssertionError("Missing protocol state grants no PID/kernel probe")

    monkeypatch.setattr(campaign, "process_identity", no_actor_probe)
    children: list[campaign.ProcessIdentity] = []
    assert campaign.capture_stage_actor(ROOT, environment(store), native, children) is None
    assert children == []
    assert filesystem_state(tmp_path) == before


@pytest.mark.parametrize(
    "invalid",
    [
        "relative",
        "traversal",
        "symlink-store",
        "symlink-parent",
        "file-store",
        "qualification-file",
        "staging-file",
        "symlink-staging",
        "entered-symlink",
        "entered-alias",
        "unknown-stage-file",
        "malformed-entered",
    ],
)
def test_startup_absence_exception_does_not_suppress_path_or_protocol_refusal(
    tmp_path: Path,
    invalid: str,
) -> None:
    store = tmp_path / "store"
    native = tmp_path / "native"
    native.mkdir()
    if invalid == "relative":
        store = Path("relative-store")
    elif invalid == "traversal":
        store = tmp_path / "store/../other"
    elif invalid == "symlink-store":
        actual = tmp_path / "actual"
        actual.mkdir()
        store.symlink_to(actual, target_is_directory=True)
    elif invalid == "symlink-parent":
        actual = tmp_path / "actual"
        actual.mkdir()
        alias = tmp_path / "alias"
        alias.symlink_to(actual, target_is_directory=True)
        store = alias / "store"
    elif invalid == "file-store":
        store.write_bytes(b"not a directory\n")
    else:
        store.mkdir()
        qualification = store / "qualification"
        if invalid == "qualification-file":
            qualification.write_bytes(b"not a directory\n")
        else:
            qualification.mkdir()
            stage = qualification / "staged-fairness"
            if invalid == "staging-file":
                stage.write_bytes(b"not a directory\n")
            elif invalid == "symlink-staging":
                actual = tmp_path / "actual-stage"
                actual.mkdir()
                stage.symlink_to(actual, target_is_directory=True)
            else:
                stage.mkdir(mode=0o700)
                if invalid == "entered-symlink":
                    actual = tmp_path / "external.json"
                    actual.write_bytes(b"{}\n")
                    (stage / "entered.json").symlink_to(actual)
                elif invalid == "entered-alias":
                    (stage / "entered.json").write_bytes(b"{}\n")
                    os.link(stage / "entered.json", stage / "foreign-alias")
                elif invalid == "unknown-stage-file":
                    (stage / "unexpected.json").write_bytes(b"{}\n")
                else:
                    (stage / "entered.json").write_bytes(b"{not valid JSON}\n")
    before = filesystem_state(tmp_path)
    children: list[campaign.ProcessIdentity] = []
    with pytest.raises((campaign.Refusal, StagingRefusal, OSError, ValueError)):
        campaign.capture_stage_actor(ROOT, environment(store), native, children)
    assert children == []
    assert filesystem_state(tmp_path) == before
    assert not (native / "stage-actor-receipt.json").exists()
