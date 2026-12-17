"""Disposable real JobWorker/API control. No retained campaign store is opened.

API calls use the actual application ASGI transport, worker transactions and
spawned descriptor child. Thread-local instrumentation isolates real worker
turns from the in-process API,
matching native process separation without changing either production method.
Python monotonic values are explicitly test fixtures
for the protocol's Node fields; this does not qualify native Node/browser timing,
whole1000 settlement, process custody or the unchanged final work-order oracle.
"""

from __future__ import annotations

import base64
import copy
import json
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from neistra_api.job_service import JobService
from neistra_api.job_worker import JobWorker
from neistra_api.ligand_property_service import LigandPropertyService
from neistra_core.ligand_properties.registry import descriptor_coverage

from tests.support.api_client import ApiClient
from tests.support.entry_filter_staging import (
    CANDIDATE_ENV,
    MODE,
    MODE_ENV,
    NONCE_ENV,
    SCHEMA,
    FirstBulkTurnGate,
    HeldDirectory,
    StagingRefusal,
    actor,
    digest,
    scheduler,
    validate_release,
)
from tests.support.ligand_property_performance_qualification import (
    QualificationWorkerTrace,
    bulk_smiles,
    source,
)

J = dict[str, Any]


def monotonic_ms() -> float:
    return time.perf_counter() * 1000


def wire(body: bytes) -> J:
    return {"base64": base64.b64encode(body).decode(), "bytes": len(body), "sha256": digest(body)}


def request(client: ApiClient, rows: list[J], method: str, path: str, data: J | None = None) -> Any:
    started = monotonic_ms()
    response = client.request(method, path, **({"json": data} if data is not None else {}))
    rows.append(
        {
            "id": len(rows) + 1,
            "method": method,
            "url": str(response.request.url),
            "requestAtNodeMs": started,
            "requestBody": wire(response.request.content),
            "status": response.status_code,
            "responseBody": wire(response.content),
            "completedAtNodeMs": monotonic_ms(),
            "error": None,
        }
    )
    assert response.status_code in {200, 201}, response.text
    return response


def direct_children() -> set[int]:
    result: set[int] = set()
    for path in Path("/proc/self/task").glob("*/children"):
        try:
            for value in path.read_text().split():
                pid = int(value)
                try:
                    command = Path(f"/proc/{pid}/cmdline").read_bytes()
                except FileNotFoundError:
                    continue
                # The stdlib spawn resource tracker has interpreter lifetime;
                # it is not the descriptor child owned by this original turn.
                if b"multiprocessing.resource_tracker" not in command:
                    result.add(pid)
        except FileNotFoundError:
            continue
    return result


def test_original_worker_cleans_resources_then_api_acknowledges_real_edit_while_parked(
    client: ApiClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = client.app.state.settings
    store = settings.data_dir.resolve()
    path = store / "qualification/worker-turns.jsonl"
    active = client.post("/api/v1/projects", json={"name": "Disposable actual active edit"}).json()
    fixture = Path(__file__).parents[1] / "fixtures/editing/ethanol-3d.mol"
    imported = client.post(
        f"/api/v1/projects/{active['id']}/imports",
        data={"expected_revision": 0, "generate_3d": "false"},
        files={"files": (fixture.name, fixture.read_bytes(), "chemical/x-mdl-molfile")},
    )
    assert imported.status_code == 201, imported.text
    active = imported.json()["project"]
    active_id = active["entries"][0]["id"]
    bulk = client.post("/api/v1/projects", json={"name": "Disposable controlled cohort"}).json()
    for offset in range(0, 1000, 50):
        response = client.post(
            f"/api/v1/projects/{bulk['id']}/imports",
            data={"expected_revision": bulk["revision"], "generate_3d": "false"},
            files=[
                (
                    "files",
                    (
                        f"distinct-{index}.smi",
                        (bulk_smiles("distinct", index) + " qualification\n").encode(),
                        "chemical/x-daylight-smiles",
                    ),
                )
                for index in range(offset, offset + 50)
            ],
        )
        assert response.status_code == 201, response.text
        bulk = response.json()["project"]
    members = [source(entry) for entry in bulk["entries"]]
    assert len(members) == 1000 and all(len(value["atom_ids"]) == 21 for value in members)
    descriptors = list(descriptor_coverage())
    monkeypatch.setenv(MODE_ENV, MODE)
    monkeypatch.setenv(NONCE_ENV, "b" * 64)
    monkeypatch.setenv(CANDIDATE_ENV, "a" * 40)
    monkeypatch.setenv("NEISTRA_PROPERTY_WORKER_TRACE", str(path))
    monkeypatch.delenv("NEISTRA_ENTRY_FILTER_CACHE_TRACE", raising=False)
    # Record and restore every actual tracer class patch; do not leak hooks.
    patched = [
        (JobWorker, "run_once"),
        (LigandPropertyService, "materialize"),
        (JobService, "claim_next"),
        (LigandPropertyService, "_live_consumers"),
        (LigandPropertyService, "_target_live"),
        (LigandPropertyService, "_bind"),
    ]
    originals = {(owner, name): getattr(owner, name) for owner, name in patched}
    for owner, name in patched:
        monkeypatch.setattr(owner, name, getattr(owner, name))
    original_run = JobWorker.run_once
    active_sessions: set[int] = set()
    closed_sessions: set[int] = set()
    factory = client.app.state.session_factory

    @contextmanager
    def sessions() -> Iterator[Any]:
        with factory() as session:
            active_sessions.add(id(session))
            try:
                yield session
            finally:
                active_sessions.remove(id(session))
        closed_sessions.add(id(session))

    returns: list[J] = []

    def observed_original(worker: JobWorker) -> bool:
        result = original_run(worker)
        returns.append(
            {
                "worker": id(worker),
                "active_sessions": len(active_sessions),
                "closed_sessions": len(closed_sessions),
                "children": direct_children(),
                "remaining_work": list((store / "work/jobs").glob("*")),
                "scheduler": scheduler(worker),
            }
        )
        return result

    monkeypatch.setattr(JobWorker, "run_once", observed_original)
    recorder = QualificationWorkerTrace(path, settings)
    recorder.install()
    # Native API/worker live in different processes. This ASGI control keeps
    # actual methods and requests, isolating only observation to real worker
    # turns so API callbacks cannot manufacture worker producer records.
    trace_scope = threading.local()
    actual_api_original_calls: list[str] = []

    def scoped_service(owner: Any, name: str) -> None:
        traced = getattr(owner, name)
        original = originals[(owner, name)]

        def dispatch(*args: Any, **kwargs: Any) -> Any:
            if getattr(trace_scope, "worker_turn", False):
                return traced(*args, **kwargs)
            actual_api_original_calls.append(name)
            return original(*args, **kwargs)

        setattr(owner, name, dispatch)

    for owner, name in patched:
        if owner is not JobWorker:
            scoped_service(owner, name)
    traced_run = JobWorker.run_once

    def scoped_run(current: JobWorker) -> bool:
        trace_scope.worker_turn = True
        try:
            return traced_run(current)
        finally:
            trace_scope.worker_turn = False

    monkeypatch.setattr(JobWorker, "run_once", scoped_run)
    gate = FirstBulkTurnGate(recorder, store)
    held = HeldDirectory(store, create=True)

    def gate_record(phase: str, body: J, manifest: J) -> J:
        return {
            "schema": SCHEMA,
            "phase": phase,
            "candidate": "a" * 40,
            "campaign_nonce": "b" * 64,
            "cohort_manifest_sha256": manifest["sha256"],
            "actor": actor(),
            "body": body,
        }

    manifest = {
        "schema": "entry-filter-staging-cohort-v1",
        "candidate": "a" * 40,
        "campaign_nonce": "b" * 64,
        "project_id": bulk["id"],
        "entries": members,
        "descriptor_ids": descriptors,
        "atom_count_each": 21,
    }
    manifest_ref = held.publish("cohort-manifest.json", manifest)
    app: list[J] = []
    bulk_history: list[J] = []
    app_base = f"/api/v1/projects/{active['id']}/ligand-properties/consumers"
    active_owner = request(client, app, "POST", app_base).json()["consumer_id"]
    initial = {
        "sequence": 1,
        "active_entry_id": active_id,
        "entries": [source(active["entries"][0])],
        "descriptor_ids": descriptors,
    }
    request(client, app, "PUT", app_base + "/" + active_owner, initial)
    worker = JobWorker(
        settings, factory, client.app.state.job_registry, "controlled-disposable-worker"
    )
    monkeypatch.setattr(worker, "session_factory", sessions)
    assert worker.run_once() is True
    ready = client.post(
        f"/api/v1/projects/{active['id']}/ligand-properties/read",
        json={"entries": [source(active["entries"][0])], "descriptor_ids": descriptors},
    ).json()
    assert ready["entries"][0]["status"] == "ready"
    assert ready["entries"][0]["report"]["model_status"] == "qualified"
    # Match the real App's automatic READY retirement before arm/edit. Reuse
    # this same worker and both existing counter values for the controlled turn.
    request(client, app, "DELETE", app_base + "/" + active_owner + "?sequence=2")
    started = monotonic_ms()
    arm = {
        "cohort_project_id": bulk["id"],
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
        "active_project_id": active["id"],
        "initial_active_source": source(active["entries"][0]),
        "expected_edit": {"operation": "atom.element", "element": "N"},
        "node_started_ms": started,
        "node_deadline_ms": started + 30000,
    }
    arm_ref = held.publish("arm.json", gate_record("arm", arm, manifest_ref))

    bulk_base = f"/api/v1/projects/{bulk['id']}/ligand-properties/consumers"
    bulk_owner = request(client, bulk_history, "POST", bulk_base).json()["consumer_id"]
    request(
        client,
        bulk_history,
        "PUT",
        bulk_base + "/" + bulk_owner,
        {
            "sequence": 9,
            "active_entry_id": None,
            "scope": "project_filter",
            "entries": members[:32],
            "descriptor_ids": descriptors,
        },
    )
    before_children = direct_children()
    original_park = gate.park
    observed_park: list[J] = []

    def park(worker: JobWorker, entered: J) -> None:
        assert returns and returns[-1]["worker"] == id(worker)
        assert returns[-1]["active_sessions"] == 0
        assert returns[-1]["closed_sessions"] > 0
        assert returns[-1]["children"] == before_children
        assert not returns[-1]["remaining_work"]
        assert recorder.context is None and not recorder.materializing
        observed_park.append(
            {"worker": id(worker), "scheduler": scheduler(worker), "bytes": recorder.bytes}
        )
        original_park(worker, entered)

    monkeypatch.setattr(gate, "park", park)
    gate.install()
    errors: list[BaseException] = []

    stop = threading.Event()

    def execute() -> None:
        try:
            while not gate.decided and not stop.is_set():
                if not worker.run_once():
                    stop.wait(settings.job_worker_poll_seconds)
        except BaseException as error:
            errors.append(error)

    thread = threading.Thread(target=execute)
    thread.start()
    failures: list[BaseException] = []
    try:
        wait = time.monotonic() + 25
        while not (held.path / "entered.json").exists() and time.monotonic() < wait:
            assert thread.is_alive(), errors
            time.sleep(0.005)
        entered_record, entered_ref = held.read("entered.json", time.monotonic() + 1)  # type: ignore[misc]
        entered = entered_record["body"]
        assert len(entered["completed_bindings"]) == 8
        assert observed_park[-1]["worker"] == id(worker)
        assert scheduler(worker) == entered["scheduler_after"]
        bindings = {row["target"]["source"]["entry_id"] for row in entered["completed_bindings"]}
        trigger = {
            "arm": arm_ref,
            "entered": entered_ref,
            "first_pending_ack": bulk_history[1],
            "accepted_wave": members[:32],
            "prospective_unbound_members": [
                member for member in members[:32] if member["entry_id"] not in bindings
            ],
            "anchor": entered["anchor_live_record"],
            "owner_generation_coverage": entered["owner_generation_coverage"],
            "positive_unsettled": 1000,
            "node_recorded_ms": monotonic_ms(),
            "node_deadline_ms": arm["node_deadline_ms"],
        }
        trigger_ref = held.publish("trigger.json", gate_record("trigger", trigger, manifest_ref))
        api_calls_at_park = len(actual_api_original_calls)
        ordinary_rows: list[J] = []
        request(
            client,
            ordinary_rows,
            "POST",
            f"/api/v1/projects/{active['id']}/jobs",
            {
                "job_type": "molweave.demo.structure_statistics",
                "parameters": {"step_count": 1, "delay_ms": 0},
                "inputs": [{"role": "structure", "entry_id": active_id}],
            },
        )
        edits: list[J] = []
        changed = request(
            client,
            edits,
            "POST",
            f"/api/v1/projects/{active['id']}/entries/{active_id}/model-edits",
            {
                "expected_revision": active["revision"],
                "expected_artifact_id": active["entries"][0]["current_artifact_id"],
                "selection": {
                    "schema_version": 1,
                    "atoms": [{"structure_id": active_id, "atom_id": 1}],
                    "granularity": "atom",
                    "source": "viewer",
                },
                "action": {"operation": "atom.element", "element": "N"},
            },
        ).json()["project"]
        new_source = source(changed["entries"][0])
        request(
            client,
            app,
            "PUT",
            app_base + "/" + active_owner,
            {
                "sequence": 3,
                "active_entry_id": active_id,
                "entries": [new_source],
                "descriptor_ids": descriptors,
            },
        )
        # Actual application commands/ACKs completed while the same worker was
        # parked: no turn, producer byte or scheduler mutation occurred.
        assert (
            thread.is_alive()
            and recorder.bytes == observed_park[-1]["bytes"]
            and scheduler(worker) == observed_park[-1]["scheduler"]
        )
        assert len(actual_api_original_calls) > api_calls_at_park
        producer_rows = [json.loads(line) for line in path.read_bytes().splitlines()]
        assert all(row["turn"] is not None for row in producer_rows if row["event"] != "header")
        release: J = {
            "trigger": trigger_ref,
            "ordinary_ack": ordinary_rows[0],
            "model_edit_request": edits[0],
            "model_edit_response": edits[0],
            "new_active_source": new_source,
            "active_put_request": app[-1],
            "active_put_ack": {"record": app[-1], "app_history": app, "bulk_history": bulk_history},
            "node_recorded_ms": monotonic_ms(),
        }
        # Adversarial clones never enter the actual mailbox or alter the real
        # worker. They prove refusal of real-wire old/expired/replaced/late ACKs.
        for mutation in (
            "old-source",
            "expired",
            "replacement",
            "late",
            "unknown",
            "wrong-retirement-owner",
            "retirement-ACK",
            "reordered-retirement",
        ):
            invalid = copy.deepcopy(release)
            if mutation == "old-source":
                invalid["active_put_request"] = invalid["active_put_ack"]["record"] = app[1]
            elif mutation == "expired":
                ack = json.loads(
                    base64.b64decode(invalid["active_put_ack"]["record"]["responseBody"]["base64"])
                )
                ack["expires_at"] = "2000-01-01T00:00:00Z"
                invalid["active_put_ack"]["record"]["responseBody"] = wire(json.dumps(ack).encode())
                invalid["active_put_request"] = invalid["active_put_ack"]["record"]
            elif mutation == "replacement":
                invalid["active_put_ack"]["bulk_history"].append(
                    {**bulk_history[-1], "id": 3, "method": "DELETE"}
                )
            elif mutation == "late":
                invalid["node_recorded_ms"] = arm["node_deadline_ms"]
            elif mutation == "wrong-retirement-owner":
                invalid["active_put_ack"]["app_history"][2]["url"] = app_base + "/other?sequence=2"
            elif mutation == "retirement-ACK":
                invalid["active_put_ack"]["app_history"][2]["responseBody"] = wire(
                    json.dumps(
                        {"consumer_id": active_owner, "sequence": 1, "released": True}
                    ).encode()
                )
            elif mutation == "reordered-retirement":
                invalid["active_put_ack"]["app_history"][-2:] = list(
                    reversed(invalid["active_put_ack"]["app_history"][-2:])
                )
            else:
                invalid["active_put_ack"]["unexpected"] = True
            with pytest.raises((StagingRefusal, ValueError)):
                validate_release(invalid, trigger, arm, entered)
        validate_release(release, trigger, arm, entered)
        held.publish("release.json", gate_record("release", release, manifest_ref))
        thread.join(timeout=3)
        assert not thread.is_alive() and not errors
        terminal, _ = held.read("terminal.json", time.monotonic() + 1)  # type: ignore[misc]
        assert terminal["body"]["outcome"] == "RELEASED" and terminal["body"]["failure"] is None
        assert (
            terminal["body"]["scheduler_at_park"]
            == terminal["body"]["scheduler_at_exit"]
            == scheduler(worker)
        )
        assert (
            terminal["body"]["producer_bytes_at_park"] == terminal["body"]["producer_bytes_at_exit"]
        )
        (store / "controlled-worker-component-observation.json").write_text(
            json.dumps(
                {
                    "scope": (
                        "Disposable component only; no native process custody, "
                        "main-loop or full-cohort qualification"
                    ),
                    "same_worker": observed_park[-1]["worker"] == id(worker),
                    "actual_api_original_calls": actual_api_original_calls,
                    "closed_sessions": returns[-1]["closed_sessions"],
                    "worker_turn_records_only": True,
                    "initial_ready_then_actual_delete": app[2]["method"] == "DELETE",
                    "completed_first_bindings": 8,
                    "real_new_source_ack_while_parked": True,
                    "original_counters_preserved": True,
                    "release": release,
                    "terminal": terminal,
                },
                indent=2,
            )
            + "\n"
        )
    except BaseException as error:
        failures.append(error)
    finally:
        stop.set()  # Also stops the original driver before any park exists.
        if thread.is_alive():
            try:
                held.publish(
                    "abort.json",
                    gate_record(
                        "abort",
                        {
                            "arm": arm_ref,
                            "entered": None,
                            "trigger": None,
                            "reason": "disposable integration cleanup",
                            "preceding_records": [arm_ref],
                            "node_recorded_ms": monotonic_ms(),
                        },
                        manifest_ref,
                    ),
                )
            except BaseException as error:
                failures.append(error)
            thread.join(timeout=31)
        if thread.is_alive():
            failures.append(
                AssertionError("Disposable original worker did not stop after cancellation")
            )
        else:
            recorder.handle.close()
            if gate.directory is not None:
                gate.directory.close()
        held.close()
    if len(failures) > 1:
        raise BaseExceptionGroup("Real worker control and cleanup failed", failures)
    if failures:
        raise failures[0]
