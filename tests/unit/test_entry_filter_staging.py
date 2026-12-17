"""Adversarial disposable protocol controls; never program evidence or SQL."""

from __future__ import annotations

import base64
import copy
import json
import os
import threading
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import UUID

import pytest
from neistra_core.ligand_properties.registry import descriptor_coverage

from tests.support import entry_filter_staging as staging

J = dict[str, Any]


def source(index: int) -> J:
    return {
        "entry_id": f"entry-{index}",
        "source_artifact_id": f"source-{index}",
        "instance_id": str(UUID(int=index + 1)),
        "atom_ids": list(range(1, 22)),
    }


def raw(value: Any) -> J:
    body = b"" if value is None else json.dumps(value, separators=(",", ":")).encode()
    return {
        "base64": base64.b64encode(body).decode(),
        "bytes": len(body),
        "sha256": staging.digest(body),
    }


def control(identifier: int, method: str, path: str, request: Any, response: Any) -> J:
    return {
        "id": identifier,
        "method": method,
        "url": "http://disposable" + path,
        "requestAtNodeMs": identifier * 2 - 1,
        "requestBody": raw(request),
        "status": 200,
        "responseBody": raw(response),
        "completedAtNodeMs": identifier * 2,
        "error": None,
    }


def wave() -> tuple[J, J, J]:
    descriptors = list(descriptor_coverage())
    members = [source(index) for index in range(32)]
    owner = {
        "project_id": "bulk",
        "consumer_id": "owner",
        "generation": 1,
        "descriptor_ids": descriptors,
    }
    demand = {
        "sequence": 9,
        "scope": "project_filter",
        "active_entry_id": None,
        "entries": members,
        "descriptor_ids": descriptors,
    }
    ack = {
        "project_id": "bulk",
        "consumer_id": "owner",
        "sequence": 9,
        "expires_at": (datetime.now(UTC) + timedelta(seconds=60)).isoformat(),
        "entries": [
            {
                "source": member,
                "binding_key": f"binding-{index}",
                "status": "pending",
                "report": None,
                "reason": None,
                "progress": 0,
            }
            for index, member in enumerate(members)
        ],
    }
    anchor = {"record": 3, "event": "target_live"}
    entered = {
        "owner_generation_coverage": owner,
        "anchor_live_record": anchor,
        "completed_bindings": [
            {"target": {"source": staging.source_stamp(member)}} for member in members[:8]
        ],
    }
    arm = {"cohort_project_id": "bulk", "descriptor_ids": descriptors}
    trigger = {
        "first_pending_ack": control(
            2, "PUT", "/api/v1/projects/bulk/ligand-properties/consumers/owner", demand, ack
        ),
        "accepted_wave": members,
        "prospective_unbound_members": members[8:],
        "positive_unsettled": 1000,
        "anchor": anchor,
        "owner_generation_coverage": owner,
    }
    return trigger, arm, entered


@pytest.mark.parametrize(
    "kind",
    [
        "positive",
        "project",
        "owner",
        "generation",
        "source",
        "coverage",
        "fully-bound",
        "old-ACK",
        "expired",
    ],
)
def test_exact_first_wave_authority_and_prospective_members(kind: str) -> None:
    trigger, arm, entered = copy.deepcopy(wave())
    if kind == "project":
        arm["cohort_project_id"] = "other"
    elif kind == "owner":
        entered["owner_generation_coverage"]["consumer_id"] = "other"
    elif kind == "generation":
        trigger["owner_generation_coverage"] = {
            **trigger["owner_generation_coverage"],
            "generation": 2,
        }
    elif kind == "source":
        trigger["prospective_unbound_members"][0] = source(999)
    elif kind == "coverage":
        arm["descriptor_ids"] = arm["descriptor_ids"][:-1]
    elif kind == "fully-bound":
        trigger["prospective_unbound_members"] = []
    elif kind == "old-ACK":
        ack = staging.raw_json(trigger["first_pending_ack"]["responseBody"])
        ack["sequence"] = 8
        trigger["first_pending_ack"]["responseBody"] = raw(ack)
    elif kind == "expired":
        ack = staging.raw_json(trigger["first_pending_ack"]["responseBody"])
        ack["expires_at"] = "2000-01-01T00:00:00Z"
        trigger["first_pending_ack"]["responseBody"] = raw(ack)
    if kind == "positive":
        staging.validate_wave(trigger, arm, entered)
    else:
        with pytest.raises((staging.StagingRefusal, ValueError)):
            staging.validate_wave(trigger, arm, entered)


@pytest.mark.parametrize(
    "kind",
    [
        "positive",
        "symlink",
        "alias",
        "collision",
        "mutation",
        "oversized",
        "duplicate",
        "unknown-name",
    ],
)
def test_held_directory_refuses_ambiguous_or_mutated_artifacts(tmp_path: Path, kind: str) -> None:
    held = staging.HeldDirectory(tmp_path, create=True)
    path = held.path / "arm.json"
    try:
        if kind == "symlink":
            target = tmp_path / "external"
            target.write_bytes(b"{}")
            path.symlink_to(target)
        elif kind == "oversized":
            path.write_bytes(b"x" * (staging.LIMIT + 1))
        elif kind == "duplicate":
            path.write_bytes(b'{"body":{"x":1,"x":2}}')
        else:
            held.publish("arm.json", {"test": True})
            if kind == "alias":
                os.link(path, held.path / "unknown-alias")
            elif kind == "mutation":
                held.read("arm.json", time.monotonic() + 1)
                path.write_bytes(b'{"test":false}\n')
        if kind == "positive":
            assert held.read("arm.json", time.monotonic() + 1)[0] == {"test": True}  # type: ignore[index]
        else:
            with pytest.raises((staging.StagingRefusal, OSError, ValueError)):
                if kind == "collision":
                    held.publish("arm.json", {"test": False})
                else:
                    held.read(
                        "unknown.json" if kind == "unknown-name" else "arm.json",
                        time.monotonic() + 1,
                    )
    finally:
        held.close()


@pytest.mark.parametrize("phase", list(staging.BODY))
def test_every_control_phase_has_closed_fields_and_candidate_identity(phase: str) -> None:
    body = dict.fromkeys(staging.BODY[phase])
    record = {
        "schema": staging.SCHEMA,
        "phase": phase,
        "campaign_nonce": "b" * 64,
        "candidate": "a" * 40,
        "cohort_manifest_sha256": "c" * 64,
        "actor": staging.actor(),
        "body": body,
    }
    staging.validate_record(record, phase, "b" * 64, "a" * 40, "c" * 64)
    with pytest.raises(staging.StagingRefusal):
        staging.validate_record({**record, "extra": None}, phase, "b" * 64, "a" * 40, "c" * 64)
    with pytest.raises(staging.StagingRefusal):
        staging.validate_record(record, phase, "b" * 64, "f" * 40, "c" * 64)


@pytest.mark.parametrize("mode", [None, "later-turn", staging.MODE])
def test_untraced_activation_is_always_refused(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, mode: str | None
) -> None:
    if mode:
        monkeypatch.setenv(staging.MODE_ENV, mode)
    else:
        monkeypatch.delenv(staging.MODE_ENV, raising=False)
    monkeypatch.delenv("NEISTRA_PROPERTY_WORKER_TRACE", raising=False)
    with pytest.raises(staging.StagingRefusal):
        staging.FirstBulkTurnGate(SimpleNamespace(path=tmp_path / "trace"), tmp_path)


@pytest.mark.parametrize("mutation", ["cancel", "counter", "producer", "missing", "malformed"])
def test_park_refuses_outside_original_function_and_retains_terminal(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    mutation: str,
) -> None:
    path = tmp_path / "qualification/worker-turns.jsonl"
    path.parent.mkdir()
    path.write_bytes(b"parked producer prefix\n")
    monkeypatch.setenv(staging.MODE_ENV, staging.MODE)
    monkeypatch.setenv("NEISTRA_PROPERTY_WORKER_TRACE", str(path))
    monkeypatch.setenv(staging.NONCE_ENV, "b" * 64)
    monkeypatch.setenv(staging.CANDIDATE_ENV, "a" * 40)
    recorder = SimpleNamespace(
        path=path, bytes=path.stat().st_size, context=None, materializing=False
    )
    gate = staging.FirstBulkTurnGate(recorder, tmp_path)
    held = staging.HeldDirectory(tmp_path, create=True)
    gate.directory = staging.HeldDirectory(tmp_path)
    gate.manifest_ref = {"filename": "cohort-manifest.json", "bytes": 1, "sha256": "c" * 64}
    gate.arm_ref = {"filename": "arm.json", "bytes": 1, "sha256": "d" * 64}
    gate.arm = {"node_started_ms": 0, "node_deadline_ms": 30000}
    worker = SimpleNamespace(_property_streak=1, _active_property_streak=3)
    counters = staging.scheduler(worker)
    entered = {"scheduler_after": counters, "producer_prefix": {"bytes": recorder.bytes}}
    errors: list[BaseException] = []

    def parked() -> None:
        try:
            gate.park(worker, entered)
        except BaseException as error:
            errors.append(error)

    original = time.monotonic
    if mutation == "missing":
        # Real protocol watchdog is30s; a local deterministic clock control
        # exercises its refusal without changing implementation bounds.
        calls = 0

        def clock() -> float:
            nonlocal calls
            calls += 1
            return original() + (31 if calls > 1 else 0)

        monkeypatch.setattr(time, "monotonic", clock)
    thread = threading.Thread(target=parked)
    thread.start()
    try:
        deadline = original() + 2
        while not (held.path / "entered.json").exists() and original() < deadline:
            time.sleep(0.001)
        if mutation == "cancel":
            held.publish(
                "abort.json",
                gate.record(
                    "abort",
                    {
                        "arm": gate.arm_ref,
                        "entered": None,
                        "trigger": None,
                        "reason": "disposable cancellation control",
                        "preceding_records": [],
                        "node_recorded_ms": 1,
                    },
                ),
            )
        elif mutation == "counter":
            worker._property_streak = 2
        elif mutation == "producer":
            recorder.bytes += 1
        elif mutation == "malformed":
            held.publish("release.json", {"unexpected": True})
        thread.join(timeout=3)
        assert not thread.is_alive()
        assert errors
        terminal, _ = held.read("terminal.json", original() + 1)  # type: ignore[misc]
        assert terminal["body"]["outcome"] == "REFUSED"
        assert terminal["body"]["failure"]
        assert recorder.context is None
    finally:
        if thread.is_alive():
            recorder.bytes += 1
            thread.join(timeout=2)
        gate.directory.close()
        held.close()


def test_prior_control_replacement_is_detected_before_reading_a_later_phase(tmp_path: Path) -> None:
    held = staging.HeldDirectory(tmp_path, create=True)
    try:
        held.publish("arm.json", {"test": True})
        path = held.path / "arm.json"
        original = path.read_bytes()
        path.unlink()
        path.write_bytes(original)
        with pytest.raises(staging.StagingRefusal, match="replaced or mutated"):
            held.read("release.json", time.monotonic() + 1, missing=True)
    finally:
        held.close()


@pytest.mark.parametrize(
    "mutation", ["untraced", "wrong-title", "cache-profile", "wrong-policy", "unknown-mode"]
)
def test_campaign_staging_activation_requires_exact_controlled_recipe(mutation: str) -> None:
    from tests.support import entry_filter_campaign as campaign

    case: J = {
        "id": "controlled-disposable",
        "file": "active-fairness.spec.ts",
        "title_path": [campaign.CONTROLLED_TITLE],
        "project": "chromium",
        "cache_profile": False,
        "timeout_seconds": 60,
    }
    value: J = {
        "schema": "entry-filter-fresh-campaigns-v1",
        "ports": dict(zip(campaign.PORT_NAMES, (8340, 8341, 5423), strict=True)),
        "campaigns": [case],
    }
    case.update(
        {
            "file": "active-fairness.spec.ts",
            "title_path": [campaign.CONTROLLED_TITLE],
            "worker_trace": True,
            "worker_staging": campaign.STAGING_MODE,
            "experimental_policy": {
                "maxEntries": 32,
                "maxAtoms": 16384,
                "pollMs": 250,
                "releaseRetryMs": 1000,
                "disposeTimeoutMs": 15000,
            },
        }
    )
    if mutation == "untraced":
        case["worker_trace"] = False
    elif mutation == "wrong-title":
        case["title_path"] = [
            "measures untraced actual active App edit during naturally advancing "
            "distinct 1000-entry filter work"
        ]
    elif mutation == "cache-profile":
        case["cache_profile"] = True
    elif mutation == "wrong-policy":
        case["experimental_policy"]["maxEntries"] = 200
    else:
        case["worker_staging"] = "later-turn"
    with pytest.raises(campaign.Refusal):
        campaign.validate_campaigns(value)


def test_coordinator_stage_actor_receipt_is_complete_single_link_and_never_replaced(
    tmp_path: Path,
) -> None:
    from tests.support import entry_filter_campaign as campaign

    campaign.publish_stage_actor_receipt(tmp_path, {"disposable": True})
    path = tmp_path / "stage-actor-receipt.json"
    original = path.read_bytes()
    assert json.loads(original) == {"disposable": True}
    assert path.stat().st_nlink == 1
    assert not (tmp_path / ".publish-stage-actor-receipt.json").exists()
    with pytest.raises(FileExistsError):
        campaign.publish_stage_actor_receipt(tmp_path, {"disposable": False})
    assert path.read_bytes() == original


@pytest.mark.parametrize(
    "publication", ["completed-known", "during-alias-stat", "unknown-alias", "never-completes"]
)
def test_actual_load_arm_has_bounded_known_publication_retry(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    publication: str,
) -> None:
    path = tmp_path / "qualification/worker-turns.jsonl"
    path.parent.mkdir()
    path.write_bytes(b"disposable trace control\n")
    monkeypatch.setenv(staging.MODE_ENV, staging.MODE)
    monkeypatch.setenv(staging.NONCE_ENV, "b" * 64)
    monkeypatch.setenv(staging.CANDIDATE_ENV, "a" * 40)
    monkeypatch.setenv("NEISTRA_PROPERTY_WORKER_TRACE", str(path))
    monkeypatch.delenv("NEISTRA_ENTRY_FILTER_CACHE_TRACE", raising=False)
    held = staging.HeldDirectory(tmp_path, create=True)
    descriptors = list(descriptor_coverage())
    manifest = {
        "schema": "entry-filter-staging-cohort-v1",
        "candidate": "a" * 40,
        "campaign_nonce": "b" * 64,
        "project_id": "bulk",
        "entries": [source(index) for index in range(1000)],
        "descriptor_ids": descriptors,
        "atom_count_each": 21,
    }
    manifest_ref = held.publish("cohort-manifest.json", manifest)
    arm = {
        "cohort_project_id": "bulk",
        "cohort_count": 1000,
        "manifest": manifest_ref,
        "descriptor_ids": descriptors,
        "selector": "first-productive-cohort-turn",
        "policy": {
            "maxEntries": 32,
            "maxAtoms": 16384,
            "pollMs": 250,
            "releaseRetryMs": 1000,
            "disposeTimeoutMs": 15000,
        },
        "active_project_id": "active",
        "initial_active_source": source(1001),
        "expected_edit": {"operation": "atom.element", "element": "N"},
        "node_started_ms": 0,
        "node_deadline_ms": 30000,
    }
    record = {
        "schema": staging.SCHEMA,
        "phase": "arm",
        "candidate": "a" * 40,
        "campaign_nonce": "b" * 64,
        "cohort_manifest_sha256": manifest_ref["sha256"],
        "actor": staging.actor(),
        "body": arm,
    }
    temporary = held.path / (
        "unknown-alias" if publication == "unknown-alias" else ".publish-arm.json"
    )
    temporary.write_bytes(staging.encode(record))
    os.link(temporary, held.path / "arm.json")
    gate = staging.FirstBulkTurnGate(SimpleNamespace(path=path), tmp_path)
    completed_during_stat = False
    original_stat = os.stat
    if publication == "during-alias-stat":

        def complete_during_alias_stat(value: Any, *args: Any, **kwargs: Any) -> Any:
            nonlocal completed_during_stat
            if value == ".publish-arm.json" and not completed_during_stat:
                temporary.unlink()
                completed_during_stat = True
            return original_stat(value, *args, **kwargs)

        monkeypatch.setattr(os, "stat", complete_during_alias_stat)
    timer = threading.Timer(0.02, temporary.unlink) if publication == "completed-known" else None
    if timer is not None:
        timer.start()
    started = time.monotonic()
    try:
        if publication in {"completed-known", "during-alias-stat"}:
            gate.load_arm()
            assert gate.arm is not None and len(gate.members) == 1000
            if publication == "during-alias-stat":
                assert completed_during_stat
        else:
            with pytest.raises(staging.StagingRefusal):
                gate.load_arm()
        assert time.monotonic() - started < 1, "Publication I/O is independently bounded"
    finally:
        if timer is not None:
            timer.join(timeout=1)
        if gate.directory is not None:
            gate.directory.close()
        held.close()
