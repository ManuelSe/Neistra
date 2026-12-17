/** Explicit synthetic protocol/transport fixtures. Never native, scientific,
 * timing, worker custody, full1000-settlement or application-acceptance evidence.
 * Imports have no file/service side effects. Only createStagingFixture writes,
 * solely inside its explicit fresh caller-owned disposable path. */
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { actualActor, reference, StageDirectory, type ActorReceipt, type Arm, type Entered, type Manifest, type Release,
  type StageRecord, type StageTraceRecord, type StagingValidationInput, type Supplement, type Trigger } from "./stagedFairness";
import { controlBody, type ControlRecord, type NaturalFairnessInputs, type NaturalProgressFence, type NaturalTrigger } from "./naturalFairness";
import type { DescriptorReport, PropertyAggregate, PropertyDemand, PropertySource } from "../../../apps/web/src/ligandProperties/types";
import { ok } from "node:assert/strict";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
export const fixtureDescriptors = Array.from({ length: 14 }, (_, index) => `descriptor-${index}`);
export const fixtureSource = (index: number): PropertySource => ({ entry_id: `entry-${index}`, source_artifact_id: `source-${index}`,
  instance_id: `instance-${index}`, atom_ids: Array.from({ length: 21 }, (_, atom) => atom + 1) });
const stamp = (value: PropertySource) => ({ entry_id: value.entry_id, source_artifact_id: value.source_artifact_id, instance_id: value.instance_id,
  atom_count: value.atom_ids.length, membership_sha256: sha(JSON.stringify(value.atom_ids)) });
const target = (value: PropertySource) => ({ project_id: "bulk", active: false, source: stamp(value), consumers: [{ id: "bulk-owner", generation: 1, descriptor_ids: fixtureDescriptors }] });
export function stagingUnitFixture() {
  const manifest: Manifest = { schema: "entry-filter-staging-cohort-v1", candidate: "a".repeat(40), campaign_nonce: "b".repeat(64), project_id: "bulk",
    entries: Array.from({ length: 1000 }, (_, index) => fixtureSource(index)), descriptor_ids: fixtureDescriptors, atom_count_each: 21 };
  const manifestRef = reference("cohort-manifest.json", Buffer.from(JSON.stringify(manifest) + "\n"));
  const arm: Arm = { cohort_project_id: "bulk", cohort_count: 1000, manifest: manifestRef, descriptor_ids: fixtureDescriptors,
    selector: "first-productive-cohort-turn", policy: { maxEntries: 32, maxAtoms: 16384, pollMs: 250, releaseRetryMs: 1000, disposeTimeoutMs: 15000 },
    active_project_id: "active", initial_active_source: fixtureSource(1000), expected_edit: { operation: "atom.element", element: "N" }, node_started_ms: 0, node_deadline_ms: 30000 };
  const skeleton: Omit<StageTraceRecord, "record" | "epoch_us" | "monotonic_ns">[] = [
    { event: "header", turn: null, format_version: 1, caps: { bytes: 134217728, records: 200000, turns: 100000, record_bytes: 262144 } },
    { event: "turn_begin", turn: 1, streak: 0, active_streak: 2 },
    ...manifest.entries.slice(0, 8).map(value => ({ event: "target_live", turn: 1, live: true, target: target(value) })),
    { event: "materialize_return", turn: 1, kind: "Job", admitted: manifest.entries.slice(0, 8).map(target) },
    ...manifest.entries.slice(0, 8).map(value => ({ event: "bind_return", turn: 1, target: target(value), input_hash: "c".repeat(64) })),
    { event: "turn_end", turn: 1, worked: true, materialize: { kind: "Job", prefer_bulk: false }, streak_before: 0, active_streak_before: 2, streak_after: 1, active_streak_after: 3 },
  ];
  const rows: StageTraceRecord[] = skeleton.map((row, index) => ({ ...row, record: index + 1, epoch_us: index + 1, monotonic_ns: String(index) }));
  const prefix = Buffer.from(rows.map(row => JSON.stringify(row) + "\n").join("")), headerBytes = Buffer.byteLength(JSON.stringify(rows[0]) + "\n");
  const armRef = reference("arm.json", Buffer.from("arm fixture"));
  const entered: Entered = { arm: armRef, worker_source_pins: reference("worker-turns.sources.json", Buffer.from("{}")), producer_prefix: reference("worker-turns.jsonl", prefix),
    turn_byte_range: { start: headerBytes, end: prefix.byteLength }, anchor_live_record: rows[2], anchor_bind_record: rows.find(row => row.event === "bind_return")!, turn_end_record: rows.at(-1)!,
    completed_bindings: rows.filter(row => row.event === "bind_return"), owner_generation_coverage: { project_id: "bulk", consumer_id: "bulk-owner", generation: 1, descriptor_ids: fixtureDescriptors },
    scheduler_before: { property_streak: 0, active_property_streak: 2 }, scheduler_after: { property_streak: 1, active_property_streak: 3 }, delegated_calls: 1, context_closed: true };
  const demand: PropertyDemand = { sequence: 9, active_entry_id: null, scope: "project_filter", entries: manifest.entries.slice(0, 32).map(value => structuredClone(value)), descriptor_ids: fixtureDescriptors };
  const aggregate: PropertyAggregate = { project_id: "bulk", consumer_id: "bulk-owner", sequence: 9, expires_at: "2099-01-01T00:00:00Z", entries: demand.entries.map(value => ({ source: value, binding_key: `binding-${value.entry_id}`, status: "pending", report: null, reason: null, progress: 0 })) };
  const body = (value: unknown) => controlBody(Buffer.from(value === null ? "" : JSON.stringify(value)));
  const controls: ControlRecord[] = [
    { id: 1, method: "POST", url: "http://test/api/v1/projects/bulk/ligand-properties/consumers", requestAtNodeMs: 1, requestBody: body(null), status: 200, responseBody: body({ project_id: "bulk", consumer_id: "bulk-owner", sequence: 0, entries: [] }), completedAtNodeMs: 2, error: null },
    { id: 2, method: "PUT", url: "http://test/api/v1/projects/bulk/ligand-properties/consumers/bulk-owner", requestAtNodeMs: 3, requestBody: body(demand), status: 200, responseBody: body(aggregate), completedAtNodeMs: 4, error: null },
  ];
  const trigger: Trigger = { arm: armRef, entered: reference("entered.json", Buffer.from("entered fixture")), first_pending_ack: controls[1], accepted_wave: demand.entries,
    prospective_unbound_members: demand.entries.slice(8), anchor: entered.anchor_live_record, owner_generation_coverage: entered.owner_generation_coverage,
    positive_unsettled: 1000, node_recorded_ms: 5, node_deadline_ms: 30000 };
  return { manifest, manifestRef, arm, entered, prefix, controls, trigger, rows };
}

export function stagingReleaseFixture() {
  const f = stagingUnitFixture(), initial = f.arm.initial_active_source, changed = { ...initial, source_artifact_id: "genuine-new-source" };
  const wire = (value: unknown) => controlBody(Buffer.from(value === null ? "" : JSON.stringify(value)));
  const record = (id: number, method: string, path: string, request: unknown, response: unknown, started: number, completed: number, status = 200): ControlRecord => ({
    id, method, url: "http://test" + path, requestAtNodeMs: started, requestBody: wire(request), status, responseBody: wire(response), completedAtNodeMs: completed, error: null,
  });
  const base = "/api/v1/projects/active/ligand-properties/consumers", owner = "active-owner";
  const demand = (value: PropertySource, sequence: number): PropertyDemand => ({ sequence, active_entry_id: value.entry_id, entries: [value], descriptor_ids: fixtureDescriptors });
  const ack = (value: PropertySource, sequence: number): PropertyAggregate => ({ project_id: "active", consumer_id: owner, sequence, expires_at: "2099-01-01T00:00:00Z",
    entries: [{ source: value, binding_key: "active-binding", status: "pending", report: null, reason: null, progress: 0 }] });
  const app = [record(1, "POST", base, null, { project_id: "active", consumer_id: owner, sequence: 0, entries: [] }, 0.1, 0.2),
    record(2, "PUT", base + "/" + owner, demand(initial, 1), ack(initial, 1), 0.3, 0.4),
    // The real App also retires old READY automatically before the later edit.
    record(3, "DELETE", base + "/" + owner + "?sequence=2", null, { consumer_id: owner, sequence: 2, released: true }, 0.5, 0.6),
    record(4, "PUT", base + "/" + owner, demand(changed, 3), ack(changed, 3), 10, 11)];
  const edit = record(1, "POST", `/api/v1/projects/active/entries/${initial.entry_id}/model-edits`,
    { expected_artifact_id: initial.source_artifact_id, action: f.arm.expected_edit }, { applied: true, project: { id: "active", entries: [{ id: changed.entry_id,
      current_artifact_id: changed.source_artifact_id, ligand_designation: { status: "resolved", source_artifact_id: changed.source_artifact_id,
        instance_id: changed.instance_id, atom_ids: changed.atom_ids } }] } }, 8, 9);
  const ordinary = record(1, "POST", "/api/v1/projects/active/jobs", { job_type: "molweave.demo.structure_statistics", parameters: {}, inputs: [] }, { id: "ordinary", project_id: "active", created_at: "2026-11-28T12:00:00.123456Z" }, 6, 7, 201);
  const release: Release = { trigger: reference("trigger.json", Buffer.from("trigger fixture")), ordinary_ack: ordinary, model_edit_request: edit, model_edit_response: edit,
    new_active_source: changed, active_put_request: app[3], active_put_ack: { record: app[3], app_history: app, bulk_history: f.controls }, node_recorded_ms: 12 };
  return { ...f, release };
}

export function stagingJoinedFixture() {
  const f = stagingReleaseFixture();
  const trigger: NaturalTrigger = { firstPendingAckId: f.trigger.first_pending_ack.id, inspectedAtNodeMs: 4.5, unsettledRows: 1000,
    ordinarySubmittedAtNodeMs: 6, editInvokedAtNodeMs: 7.5, ordinarySubmissions: 1, editInvocations: 1 };
  const activeReport: DescriptorReport = { schema_version: 1, input_hash: "c".repeat(64), implementation_version: "synthetic-control", library_version: "synthetic-control", policy_version: "synthetic-control",
    created_at: "2026-11-28T12:00:00Z", model_status: "qualified", model_reason: null, provenance: ["synthetic transport control, no chemistry computation"], contains_formally_charged_atoms: false,
    coverage: [...fixtureDescriptors], values: fixtureDescriptors.map(descriptor_id => ({ descriptor_id, status: "ready", value: 1, reason: null })) };
  const inputs: NaturalFairnessInputs = { bulkProjectId: f.arm.cohort_project_id, bulkSources: f.manifest.entries, descriptorIds: fixtureDescriptors,
    activeProjectId: f.arm.active_project_id, activeSource: f.release.new_active_source, activeInputHash: "c".repeat(64),
    ordinary: { id: "ordinary", created_at: "2026-11-28T12:00:00.123456Z" }, appRequests: [{ method: "POST", path: new URL(f.release.model_edit_request.url).pathname,
      at: 100, sources: [], status: 200 }, { method: "PUT", path: new URL(f.release.active_put_request.url).pathname, at: 102, finished: 103, observedAt: 104,
      sources: [f.release.new_active_source], consumerId: "active-owner", sequence: 3, status: 200,
      results: [{ source: f.release.new_active_source, status: "pending", report: null }] },
    { method: "POST", path: "/api/v1/projects/active/ligand-properties/read", at: 105, finished: 106, observedAt: 107, sources: [f.release.new_active_source], status: 200,
      results: [{ source: f.release.new_active_source, status: "ready", report: activeReport }] }] };
  const fence: NaturalProgressFence = { schema: "entry-filter-natural-work-order-v1", bytes: f.prefix.length, sha256: sha(f.prefix.toString()),
    lastRecord: f.rows.at(-1)!.record, frozenAtNodeMs: 13, controls: f.release.active_put_ack.bulk_history, trigger };
  return { ...f, natural: trigger, inputs, fence };
}


export function createStagingFixture(store: string, options: { overlapModelBodyObservation?: boolean; sourceRoot?: string } = {}) {
  ok(isAbsolute(store) && resolve(store) === store, "explicit canonical disposable store");
  let ancestor = dirname(store);
  for (;;) { ok(!lstatSync(ancestor).isSymbolicLink(), "no disposable ancestor symlinks"); const parent = dirname(ancestor); if (parent === ancestor) break; ancestor = parent; }
  const native = resolve(dirname(store), "native");
  mkdirSync(store); mkdirSync(resolve(store, "qualification")); mkdirSync(native);
  const f = stagingJoinedFixture(), currentActor = actualActor();
  const process = { pid: currentActor.pid, ppid: currentActor.ppid, session: currentActor.session, uid: currentActor.uid,
    start_ticks: currentActor.start_ticks, command_sha256: currentActor.command_sha256, state: "R" };
  const workerHelperBytes = readFileSync(resolve(options.sourceRoot ?? ".", "tests/support/entry_filter_staging.py"));
  const inventory = { "tests/support/entry_filter_staging.py": createHash("sha256").update(workerHelperBytes).digest("hex") };
  const workerSourceBytes = Buffer.from(JSON.stringify(inventory) + "\n");
  writeFileSync(resolve(store, "qualification/worker-turns.sources.json"), workerSourceBytes);
  const rows = structuredClone(f.rows);
  rows[0] = { ...rows[0], database: resolve(store, "neistra.db"), data_dir: store, sources: "worker-turns.sources.json",
    source_count: 1, source_digest: sha(JSON.stringify(inventory)), worker_pid: currentActor.pid } as StageTraceRecord;
  const created = f.inputs.ordinary.created_at, epoch = Date.parse(created) * 1000;
  for (const row of rows) row.epoch_us = epoch - 1000 + row.record;
  const encodeRows = (values: readonly StageTraceRecord[]) => Buffer.from(values.map(row => JSON.stringify(row) + "\n").join(""));
  const parkedPrefix = encodeRows(rows), directory = new StageDirectory(store, true);
  const manifestRef = directory.publish("cohort-manifest.json", f.manifest);
  const arm: Arm = { ...f.arm, manifest: manifestRef };
  const record = <P extends "arm" | "entered" | "trigger" | "release" | "terminal">(phase: P, body: StageRecord<P>["body"]): StageRecord<P> => ({
    schema: "entry-filter-first-bulk-turn-record-v1", phase, campaign_nonce: f.manifest.campaign_nonce, candidate: f.manifest.candidate,
    cohort_manifest_sha256: manifestRef.sha256, actor: currentActor, body,
  });
  const armRecord = record("arm", arm), armRef = directory.publish("arm.json", armRecord);
  writeFileSync(resolve(store, "qualification/worker-turns.jsonl"), parkedPrefix);
  const entered: Entered = { ...f.entered, arm: armRef, producer_prefix: reference("worker-turns.jsonl", parkedPrefix),
    worker_source_pins: reference("worker-turns.sources.json", workerSourceBytes),
    turn_byte_range: { start: Buffer.byteLength(JSON.stringify(rows[0]) + "\n"), end: parkedPrefix.byteLength },
    anchor_live_record: rows[2], anchor_bind_record: rows.find(row => row.event === "bind_return")!, turn_end_record: rows.at(-1)!,
    completed_bindings: rows.filter(row => row.event === "bind_return") };
  const enteredRecord = record("entered", entered), enteredRef = directory.publish("entered.json", enteredRecord);
  const trigger: Trigger = { ...f.trigger, arm: armRef, entered: enteredRef, anchor: entered.anchor_live_record };
  const triggerRecord = record("trigger", trigger), triggerRef = directory.publish("trigger.json", triggerRecord);
  const edit = { ...f.release.model_edit_response, completedAtNodeMs: options.overlapModelBodyObservation === false ? 9 : 12 };
  const release: Release = { ...f.release, trigger: triggerRef, model_edit_request: edit, model_edit_response: edit, node_recorded_ms: 13 };
  const releaseRecord = record("release", release), releaseRef = directory.publish("release.json", releaseRecord);
  const terminalRecord = record("terminal", { entered: enteredRef, trigger: triggerRef, release: releaseRef, abort: null, outcome: "RELEASED",
    scheduler_at_park: entered.scheduler_after, scheduler_at_exit: entered.scheduler_after,
    producer_bytes_at_park: parkedPrefix.length, producer_bytes_at_exit: parkedPrefix.length, failure: null });
  const terminalRef = directory.publish("terminal.json", terminalRecord); directory.close();
  const runningBytes = Buffer.from(JSON.stringify({ process_start_boundary: { uid: currentActor.uid, start_ticks: currentActor.start_ticks }, process }) + "\n");
  writeFileSync(resolve(native, "running.json"), runningBytes);
  const actorReceipt: ActorReceipt = { schema: "entry-filter-staging-actor-receipt-v1", candidate: f.manifest.candidate,
    campaign_nonce: f.manifest.campaign_nonce, actor: currentActor, entered: enteredRef, process, trace_worker_pid: currentActor.pid,
    store, phase_running: reference("running.json", runningBytes), observed_utc: "2026-11-28T12:00:00Z" };
  const actorReceiptBytes = Buffer.from(JSON.stringify(actorReceipt) + "\n"), actorReceiptRef = reference("stage-actor-receipt.json", actorReceiptBytes);
  writeFileSync(resolve(native, "stage-actor-receipt.json"), actorReceiptBytes);
  writeFileSync(resolve(native, "execution.json"), JSON.stringify({ known_campaign_processes: [process] }) + "\n");
  const add = (body: Omit<StageTraceRecord, "record" | "epoch_us" | "monotonic_ns">) => {
    const ordinal = rows.length + 1; rows.push({ ...body, record: ordinal, epoch_us: epoch + 1000 + ordinal, monotonic_ns: String(ordinal) });
  };
  const changed = f.release.new_active_source, activeTarget = { project_id: arm.active_project_id, source: stamp(changed), active: true,
    consumers: [{ id: "active-owner", generation: 3, descriptor_ids: fixtureDescriptors }] };
  add({ event: "turn_begin", turn: 2 });
  add({ event: "active_owners", turn: 2, owners: [{ id: "active-owner", project_id: arm.active_project_id, sequence: 3, generation: 3, source: stamp(changed) }] });
  add({ event: "materialize_return", turn: 2, kind: "Job", admitted: [activeTarget] });
  add({ event: "bind_return", turn: 2, target: activeTarget, input_hash: f.inputs.activeInputHash });
  add({ event: "turn_end", turn: 2, worked: true, materialize: { kind: "Job", prefer_bulk: false } });
  const b = f.manifest.entries[8], bTarget = target(b);
  add({ event: "turn_begin", turn: 3 }); add({ event: "target_live", turn: 3, live: true, target: bTarget });
  add({ event: "materialize_return", turn: 3, kind: "Job", admitted: [bTarget] });
  add({ event: "bind_return", turn: 3, target: bTarget, input_hash: "d".repeat(64) });
  add({ event: "turn_end", turn: 3, worked: true, materialize: { kind: "Job", prefer_bulk: false } });
  const ordinary = { id: f.inputs.ordinary.id, project_id: arm.active_project_id, purpose: "user", created_at: created };
  add({ event: "turn_begin", turn: 4 }); add({ event: "ordinary_claim", turn: 4, job: ordinary });
  add({ event: "turn_end", turn: 4, worked: true, ordinary_claims: [ordinary] });
  const c = f.manifest.entries[32], cTarget = { ...target(c), consumers: [{ id: "bulk-owner", generation: 2, descriptor_ids: fixtureDescriptors }] };
  add({ event: "turn_begin", turn: 5 }); add({ event: "target_live", turn: 5, live: true, target: cTarget });
  add({ event: "materialize_return", turn: 5, kind: "Job", admitted: [cTarget] });
  add({ event: "bind_return", turn: 5, target: cTarget, input_hash: "e".repeat(64) });
  add({ event: "turn_end", turn: 5, worked: true, materialize: { kind: "Job", prefer_bulk: false } });
  const laterDemand: PropertyDemand = { sequence: 10, active_entry_id: null, scope: "project_filter", entries: [c], descriptor_ids: fixtureDescriptors };
  const later: ControlRecord = { id: 3, method: "PUT", url: trigger.first_pending_ack.url, requestAtNodeMs: 14, requestBody: controlBody(Buffer.from(JSON.stringify(laterDemand))),
    status: 200, responseBody: controlBody(Buffer.from(JSON.stringify({ project_id: "bulk", consumer_id: "bulk-owner", sequence: 10, expires_at: "2099-01-01T00:00:00Z",
      entries: [{ source: c, binding_key: "later-binding", status: "pending", report: null, reason: null, progress: 0 }] }))), completedAtNodeMs: 15, error: null };
  const prefix = encodeRows(rows), fence: NaturalProgressFence = { ...f.fence, bytes: prefix.length, sha256: createHash("sha256").update(prefix).digest("hex"),
    lastRecord: rows.length, frozenAtNodeMs: 20, controls: [...release.active_put_ack.bulk_history, later] };
  add({ event: "worker_stopped", turn: null }); const finalTrace = encodeRows(rows);
  writeFileSync(resolve(store, "qualification/worker-turns.jsonl"), finalTrace);
  const supplement: Supplement = { schema: "entry-filter-first-bulk-turn-staging-v1", mode: "first-bulk-turn-v1", candidate: f.manifest.candidate,
    campaign_nonce: f.manifest.campaign_nonce, manifest: manifestRef, arm: armRef, entered: enteredRef, trigger: triggerRef, release: releaseRef,
    terminal: terminalRef, abort: null, stage_actor_receipt: actorReceiptRef, proof_anchor: entered.anchor_live_record.record, proof_unbound_member: stamp(b) };
  const validation: StagingValidationInput = { supplement, records: { manifest: f.manifest, arm: armRecord, entered: enteredRecord, trigger: triggerRecord, release: releaseRecord, terminal: terminalRecord },
    refs: { manifest: manifestRef, arm: armRef, entered: enteredRef, trigger: triggerRef, release: releaseRef, terminal: terminalRef }, parkedPrefix,
    workerSourceBytes, workerHelperBytes, actorReceipt, actorReceiptRef, runningBytes, inputs: f.inputs, trigger: f.natural, finalInventory: [process] };
  return { store, inputs: f.inputs, trigger: f.natural, fence, prefix, finalTrace, supplement, validation };
}
