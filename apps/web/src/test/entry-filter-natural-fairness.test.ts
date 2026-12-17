import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import type { Page, Request, Response } from "@playwright/test";
import { replayFinalWorkOrder, type FairnessInputs, type HeldPrefixFence, type Target, type TraceRecord } from "../../../../tests/qualification/entry-filters/activeFairness";
import { controlBody, freezeNaturalFence, naturalAuthority, observeNaturalControls, type ControlRecord, type NaturalFairnessInputs, type NaturalProgressFence } from "../../../../tests/qualification/entry-filters/naturalFairness";
import type { PropertyAggregate, PropertyDemand, PropertySource } from "../ligandProperties/types";

// Synthetic protocol records exercise refusal. These are never native/scientific evidence.
const hash = (body: Uint8Array | string) => createHash("sha256").update(body).digest("hex");
const descriptorIds = Array.from({ length: 14 }, (_, index) => `descriptor-${index}`);
const source = (entry: string): PropertySource => ({ entry_id: entry, source_artifact_id: `artifact-${entry}`, instance_id: `instance-${entry}`,
  atom_ids: Array.from({ length: 21 }, (_, index) => index + 1) });
const a = source("a"), b = source("b"), c = source("c"), active = source("active");
const stamp = (value: PropertySource) => ({ entry_id: value.entry_id, source_artifact_id: value.source_artifact_id,
  instance_id: value.instance_id, atom_count: value.atom_ids.length, membership_sha256: hash(JSON.stringify(value.atom_ids)) });
const target = (value: PropertySource, generation: number): Target => ({ project_id: "bulk", source: stamp(value), active: false,
  consumers: [{ id: "bulk-owner", generation, descriptor_ids: [...descriptorIds] }] });
const activeTarget: Target = { project_id: "active-project", source: stamp(active), active: true,
  consumers: [{ id: "active-owner", generation: 3, descriptor_ids: [...descriptorIds] }] };
const demand = (value: PropertySource, sequence: number): PropertyDemand => ({ sequence, active_entry_id: null, scope: "project_filter", entries: [value], descriptor_ids: [...descriptorIds] });
const aggregate = (value: PropertyDemand): PropertyAggregate => ({ project_id: "bulk", consumer_id: "bulk-owner", sequence: value.sequence,
  entries: value.entries.map(source => ({ source, binding_key: `binding-${source.entry_id}`, status: "pending", report: null, reason: null, progress: 0 })) });
const wire = (value: unknown) => controlBody(Buffer.from(value === null ? "" : JSON.stringify(value)));
function control(id: number, method: string, request: unknown, response: unknown, suffix = "/bulk-owner"): ControlRecord {
  return { id, method, url: `http://fixture/api/v1/projects/bulk/ligand-properties/consumers${suffix}`, requestAtNodeMs: id * 2 - 1,
    requestBody: wire(request), status: 200, responseBody: wire(response), completedAtNodeMs: id * 2, error: null };
}
function legacyHeldFixture() {
  const input: NaturalFairnessInputs = { bulkProjectId: "bulk", bulkSources: [a, b], descriptorIds: [...descriptorIds], activeProjectId: "active-project",
    activeSource: active, activeInputHash: "a".repeat(64), ordinary: { id: "ordinary", created_at: "2026-01-01T00:00:00Z" },
    appRequests: [{ method: "PUT", path: "/active-owner", at: 1, sources: [active], status: 200, consumerId: "active-owner", sequence: 7 }] };
  const rows: Omit<TraceRecord, "record" | "epoch_us" | "monotonic_ns">[] = [
    { event: "header", turn: null, format_version: 1, caps: { bytes: 128 * 1024 * 1024, records: 200_000, turns: 100_000, record_bytes: 256 * 1024 } },
    { event: "target_live", turn: 1, live: true, target: target(a, 1) },
    { event: "turn_end", turn: 1, worked: true, materialize: { kind: "True", prefer_bulk: true } },
    { event: "active_owners", turn: 2, owners: [{ id: "active-owner", project_id: "active-project", sequence: 7, generation: 3, source: stamp(active) }] },
    { event: "materialize_return", turn: 2, kind: "Job", admitted: [activeTarget] },
    { event: "turn_end", turn: 2, worked: true, materialize: { kind: "Job", prefer_bulk: false } },
    { event: "bind_return", turn: 3, target: target(a, 1), input_hash: "b".repeat(64) },
    { event: "turn_end", turn: 3, worked: true, materialize: { kind: "True", prefer_bulk: true } },
    { event: "ordinary_claim", turn: 4, job: { id: "ordinary", project_id: "active-project", purpose: "user", created_at: input.ordinary.created_at } },
    { event: "turn_end", turn: 4, worked: true, ordinary_claims: [{ id: "ordinary", project_id: "active-project", purpose: "user", created_at: input.ordinary.created_at }] },
    { event: "bind_return", turn: 5, target: activeTarget, input_hash: input.activeInputHash },
    { event: "turn_end", turn: 5, worked: true, materialize: { kind: "True", prefer_bulk: false } },
    { event: "target_live", turn: 6, live: true, target: target(b, 2) },
    { event: "bind_return", turn: 6, target: target(b, 2), input_hash: "c".repeat(64) },
    { event: "turn_end", turn: 6, worked: true, materialize: { kind: "True", prefer_bulk: true } },
  ];
  const records: TraceRecord[] = rows.map((row, index) => ({ ...row, record: index + 1,
    epoch_us: Date.parse(input.ordinary.created_at) * 1000 + index, monotonic_ns: String(index) }));
  const controls = [control(1, "POST", null, { project_id: "bulk", consumer_id: "bulk-owner", sequence: 0, entries: [] }, ""),
    control(2, "PUT", demand(a, 4), aggregate(demand(a, 4))),
    control(3, "PUT", demand(a, 4), aggregate(demand(a, 4))),
    control(4, "PUT", demand(b, 9), aggregate(demand(b, 9)))];
  const fence: NaturalProgressFence = { schema: "entry-filter-natural-work-order-v1", bytes: 1, sha256: "0".repeat(64), lastRecord: records.length,
    frozenAtNodeMs: 20, controls, trigger: { firstPendingAckId: 2, inspectedAtNodeMs: 5, unsettledRows: 1000,
      ordinarySubmittedAtNodeMs: 6, editInvokedAtNodeMs: 7, ordinarySubmissions: 1, editInvocations: 1 } };
  return { input, records, fence };
}
/** The production worker materializes, executes and publishes each Job inside
 * one synchronous run_once. A's completed turn anchors the immutable [A,B]
 * wave; B is still unbound when the new active owner is first observed. */
function crossMemberFixture() {
  const value = legacyHeldFixture();
  value.input = { ...value.input, bulkSources: [a, b, c] };
  const firstWave: PropertyDemand = { ...demand(a, 4), entries: [a, b] };
  value.fence = { ...value.fence, controls: [value.fence.controls[0],
    control(2, "PUT", firstWave, aggregate(firstWave)), control(3, "PUT", firstWave, aggregate(firstWave)),
    control(4, "PUT", demand(c, 9), aggregate(demand(c, 9)))] };
  const ordinary = { id: "ordinary", project_id: "active-project", purpose: "user", created_at: value.input.ordinary.created_at };
  const rows: Omit<TraceRecord, "record" | "epoch_us" | "monotonic_ns">[] = [
    value.records[0],
    { event: "target_live", turn: 1, live: true, target: target(a, 1) },
    { event: "materialize_return", turn: 1, kind: "Job", admitted: [target(a, 1)] },
    { event: "bind_return", turn: 1, target: target(a, 1), input_hash: "b".repeat(64) },
    { event: "turn_end", turn: 1, worked: true, materialize: { kind: "Job", prefer_bulk: true } },
    { event: "active_owners", turn: 2, owners: [{ id: "active-owner", project_id: "active-project", sequence: 7, generation: 3, source: stamp(active) }] },
    { event: "materialize_return", turn: 2, kind: "Job", admitted: [activeTarget] },
    { event: "bind_return", turn: 2, target: activeTarget, input_hash: value.input.activeInputHash },
    { event: "turn_end", turn: 2, worked: true, materialize: { kind: "Job", prefer_bulk: false } },
    { event: "target_live", turn: 3, live: true, target: target(b, 1) },
    { event: "materialize_return", turn: 3, kind: "Job", admitted: [target(b, 1)] },
    { event: "bind_return", turn: 3, target: target(b, 1), input_hash: "c".repeat(64) },
    { event: "turn_end", turn: 3, worked: true, materialize: { kind: "Job", prefer_bulk: true } },
    { event: "ordinary_claim", turn: 4, job: ordinary },
    { event: "turn_end", turn: 4, worked: true, ordinary_claims: [ordinary] },
    { event: "target_live", turn: 5, live: true, target: target(c, 2) },
    { event: "materialize_return", turn: 5, kind: "Job", admitted: [target(c, 2)] },
    { event: "bind_return", turn: 5, target: target(c, 2), input_hash: "d".repeat(64) },
    { event: "turn_end", turn: 5, worked: true, materialize: { kind: "Job", prefer_bulk: true } },
  ];
  value.records = rows.map((row, index) => ({ ...row, record: index + 1,
    epoch_us: Date.parse(value.input.ordinary.created_at) * 1000 + index, monotonic_ns: String(index) }));
  return value;
}
function fixture() { return crossMemberFixture(); }
type Fixture = ReturnType<typeof fixture>;
function event(value: Fixture, name: string, entryId?: string) {
  const found = value.records.find(row => row.event === name && (entryId === undefined || row.target?.source.entry_id === entryId));
  if (!found) throw new Error(`Missing fixture event ${name}/${entryId ?? "any"}.`);
  return found;
}
function turnEnd(value: Fixture, row: TraceRecord) { return value.records.find(candidate => candidate.event === "turn_end" && candidate.turn === row.turn)!; }
function insertBefore(value: Fixture, before: TraceRecord, ...rows: TraceRecord[]) { value.records.splice(value.records.indexOf(before), 0, ...rows); }
function prefix(value: Fixture) {
  value.records.forEach((row, index) => { row.record = index + 1; });
  const bytes = Buffer.from(value.records.map(row => JSON.stringify(row)).join("\n") + "\n");
  value.fence = { ...value.fence, bytes: bytes.byteLength, sha256: hash(bytes), lastRecord: value.records.length };
  return bytes;
}
function replay(value: Fixture) { const bytes = prefix(value); return replayFinalWorkOrder(bytes, bytes, value.input, value.fence); }
function changeControl(value: Fixture, index: number, changes: Partial<ControlRecord>) {
  value.fence = { ...value.fence, controls: value.fence.controls.map((row, at) => at === index ? { ...row, ...changes } : row) };
}

describe("natural fairness frozen authority", () => {
  const utcCases: readonly [string, string, string, string | null][] = [
    ["accepts equivalent UTC Z and offset text without changing microseconds", "2026-01-01T00:00:00.789158Z", "2026-01-01T00:00:00.789158+00:00", null],
    ["accepts reverse equivalent UTC representation", "2026-01-01T00:00:00.789158+00:00", "2026-01-01T00:00:00.789158Z", null],
    ["accepts equivalent absent fraction", "2026-01-01T00:00:00Z", "2026-01-01T00:00:00+00:00", null],
    ["accepts exact fractional zero padding", "2026-01-01T00:00:00.789Z", "2026-01-01T00:00:00.789000+00:00", null],
    ["accepts equivalent explicit zero microseconds", "2026-01-01T00:00:00.000000Z", "2026-01-01T00:00:00+00:00", null],
    ["rejects a one-microsecond creation mismatch", "2026-01-01T00:00:00.789158Z", "2026-01-01T00:00:00.789159+00:00", "actual submitted ordinary job creation"],
    ["rejects a one-second creation mismatch", "2026-01-01T00:00:00Z", "2026-01-01T00:00:01+00:00", "actual submitted ordinary job creation"],
    ["rejects unsupported non-UTC creation offsets", "2026-01-01T00:00:00Z", "2026-01-01T01:00:00+01:00", "ordinary creation requires a UTC microsecond timestamp"],
    ["rejects unsupported sub-microsecond creation precision", "2026-01-01T00:00:00.7891580Z", "2026-01-01T00:00:00.7891580+00:00", "ordinary creation requires a UTC microsecond timestamp"],
    ["rejects an invalid creation calendar", "2026-02-30T00:00:00Z", "2026-02-30T00:00:00Z", "ordinary creation calendar fields"],
  ];
  for (const [name, api, producer, error] of utcCases) it(name, () => {
    const value = fixture(); value.input.ordinary.created_at = api;
    const claim = value.records.find(row => row.event === "ordinary_claim")!;
    claim.job!.created_at = producer;
    // All synthetic turns follow the valid case's submitted instant; Node and
    // browser clocks remain independent of these absolute producer timestamps.
    value.records.forEach((row, index) => { row.epoch_us = Date.parse("2026-01-01T00:00:01Z") * 1000 + index; });
    if (error === null) expect(() => replay(value)).not.toThrow();
    else expect(() => replay(value)).toThrow(error);
  });

  it("accepts same-turn production work with bound A anchoring the accepted wave's unbound B", () => {
    const value = crossMemberFixture();
    for (const admission of value.records.filter(row => row.event === "materialize_return" && row.kind === "Job")) {
      const end = value.records.find(row => row.event === "turn_end" && row.turn === admission.turn)!;
      for (const target of admission.admitted!) {
        expect(value.records.some(row => row.event === "bind_return" && row.turn === admission.turn && row.record > admission.record
          && row.record < end.record && row.target?.source.entry_id === target.source.entry_id)).toBe(true);
      }
    }
    const result = replay(value);
    expect(result.proof).toMatchObject({ pendingAtActive: { witness: { generation: 1, source: stamp(b),
      waveAnchor: { source: stamp(a), generation: 1 } } }, laterAuthorizedBindings: [{ generation: 2, source: stamp(c) }] });
  });
  it("passively records a complete raw body before resolving the first pending ACK", async () => {
    const events = new EventEmitter(), page = { on: events.on.bind(events) } as unknown as Page;
    const observed = observeNaturalControls(page), body = Buffer.from(JSON.stringify(aggregate(demand(a, 4))));
    const request = { url: () => "http://fixture/api/v1/projects/bulk/ligand-properties/consumers/bulk-owner",
      method: () => "PUT", postDataBuffer: () => Buffer.from(JSON.stringify(demand(a, 4))) } as unknown as Request;
    let release: (body: Buffer) => void = () => { throw new Error("Body barrier was not installed."); };
    const responseBody = new Promise<Buffer>(resolve => { release = resolve; });
    const response = { request: () => request, status: () => 200, body: () => responseBody } as unknown as Response;
    let completed = false;
    const acknowledgement = observed.firstPendingAck().then(row => { completed = true; return row; });
    events.emit("request", request); events.emit("response", response); await Promise.resolve();
    expect(completed).toBe(false); expect(observed.snapshot()[0].completedAtNodeMs).toBeNull();
    release(body); const actual = await acknowledgement; await observed.drain();
    expect(actual.responseBody).toEqual(controlBody(body));
    expect(actual.completedAtNodeMs).toBeGreaterThanOrEqual(actual.requestAtNodeMs);
    expect(Object.isFrozen(actual.responseBody)).toBe(true);
    expect(events.eventNames().sort()).toEqual(["request", "requestfailed", "response"]);
  });
  it("accepts sequence gaps, identical renewal, and separate witness generations through actual replay dispatch", () => {
    const value = fixture(), result = replay(value);
    expect(naturalAuthority(value.input, value.fence).map(wave => wave.generation)).toEqual([1, 1, 2]);
    expect(result.proof).toMatchObject({ pendingAtActive: { witness: { generation: 1 } }, laterAuthorizedBindings: [{ generation: 2 }] });
  });
  it("deep freezes raw complete controls and trigger independently of mutable originals", () => {
    const value = fixture(), frozen = freezeNaturalFence(value.fence);
    value.fence = { ...value.fence, trigger: { ...value.fence.trigger, unsettledRows: 0 } };
    expect(frozen.trigger.unsettledRows).toBe(1000); expect(Object.isFrozen(frozen.controls[0].requestBody)).toBe(true);
  });
  it("retains an actual higher-sequence release in complete history without inventing a wave", () => {
    const value = fixture(), release = control(5, "DELETE", null, { consumer_id: "bulk-owner", sequence: 10, released: true }, "/bulk-owner?sequence=10");
    value.fence = { ...value.fence, controls: [...value.fence.controls, release] };
    expect(() => replay(value)).not.toThrow();
  });
  const controlNegatives: [string, (value: Fixture) => void][] = [
    ["missing allocation", value => { value.fence = { ...value.fence, controls: value.fence.controls.slice(1).map((row, index) => ({ ...row, id: index + 1 })) }; }],
    ["missing completed ACK", value => changeControl(value, 3, { responseBody: null, completedAtNodeMs: null })],
    ["missing full-body completion timestamp", value => changeControl(value, 3, { completedAtNodeMs: null })],
    ["altered raw response hash", value => changeControl(value, 1, { responseBody: { ...value.fence.controls[1].responseBody!, sha256: "f".repeat(64) } })],
    ["ACK after fence", value => changeControl(value, 3, { completedAtNodeMs: 21 })],
    ["wrong project", value => changeControl(value, 3, { url: value.fence.controls[3].url.replace("/bulk/", "/foreign/") })],
    ["wrong allocated owner", value => changeControl(value, 3, { url: value.fence.controls[3].url.replace("bulk-owner", "unknown-owner") })],
    ["wrong source membership", value => changeControl(value, 3, { requestBody: wire(demand(source("foreign"), 9)) })],
    ["wrong effective coverage", value => changeControl(value, 3, { requestBody: wire({ ...demand(b, 9), descriptor_ids: [descriptorIds[0]] }) })],
    ["wrong ACK sources", value => changeControl(value, 3, { responseBody: wire(aggregate(demand(a, 9))) })],
    ["altered equal-sequence renewal", value => changeControl(value, 2, { requestBody: wire(demand(b, 4)), responseBody: wire(aggregate(demand(b, 4))) })],
    ["late chosen pending ACK", value => { value.fence = { ...value.fence, trigger: { ...value.fence.trigger, firstPendingAckId: 3 } }; }],
    ["count-only empty prospective work", value => { value.fence = { ...value.fence, trigger: { ...value.fence.trigger, unsettledRows: 0 } }; }],
    ["inspection before completed ACK", value => { value.fence = { ...value.fence, trigger: { ...value.fence.trigger, inspectedAtNodeMs: 3 } }; }],
    ["unknown fence overlay", value => { Object.assign(value.fence, { extra: true }); }],
    ["unknown schema", value => { Object.assign(value.fence, { schema: "entry-filter-unknown-work-order-v1" }); }],
    ["nonfinite completion time", value => changeControl(value, 3, { completedAtNodeMs: Number.NaN })],
    ["conflicting accepted sequence", value => changeControl(value, 3, { responseBody: wire(aggregate(demand(b, 4))) })],
    ["duplicate ordinary submission", value => { Object.assign(value.fence.trigger, { ordinarySubmissions: 2 }); }],
    ["duplicate edit", value => { Object.assign(value.fence.trigger, { editInvocations: 2 }); }],
  ];
  it.each(controlNegatives)("refuses %s", (_label, mutate) => { const value = fixture(); mutate(value); expect(() => replay(value)).toThrow(); });
  const producerNegatives: [string, (value: Fixture) => void, string?][] = [
    ["generation equals sequence assumption", value => { event(value, "bind_return", "c").target!.consumers[0].generation = 9; }],
    ["producer source substitution", value => { event(value, "bind_return", "c").target!.source = stamp(a); }],
    ["producer wrong project", value => { event(value, "bind_return", "c").target!.project_id = "foreign"; }],
    ["producer wrong owner", value => { event(value, "bind_return", "c").target!.consumers[0].id = "foreign"; }],
    ["producer wrong coverage", value => { event(value, "bind_return", "c").target!.consumers[0].descriptor_ids = []; }],
    ["counts and live check without later same-generation bind", value => { event(value, "bind_return", "b").event = "removed"; }],
    ["member previously successfully bound before active observation", value => {
      const bound = { ...structuredClone(event(value, "bind_return", "b")), turn: 1 };
      const live = { ...structuredClone(event(value, "target_live", "b")), turn: 1 };
      value.records.find(row => row.event === "materialize_return" && row.turn === 1)!.admitted!.push(target(b, 1));
      insertBefore(value, turnEnd(value, event(value, "bind_return", "a")), live, bound);
    }, "source-bound pending-at-active interval requires"],
    ["interval revocation", value => { insertBefore(value, event(value, "target_live", "b"), { ...structuredClone(event(value, "target_live", "a")), turn: 3, live: false }); }],
    ["interval generation changes", value => { insertBefore(value, event(value, "target_live", "b"), { ...structuredClone(event(value, "target_live", "c")), turn: 3 }); }],
    ["unfinished pending witness turn", value => { turnEnd(value, event(value, "bind_return", "b")).worked = false; }],
    ["unfinished later progress turn", value => { turnEnd(value, event(value, "bind_return", "c")).worked = false; }],
    ["missing independent producer wave observation", value => { event(value, "target_live", "c").event = "removed"; }],
    ["wrong ordinary project", value => { event(value, "ordinary_claim").job!.project_id = "foreign"; }],
    ["ordinary productive-turn bound", value => {
      const ordinary = event(value, "ordinary_claim");
      for (const row of value.records) if (row.turn !== null && row.turn >= 4) row.turn += 2;
      const warm = structuredClone(turnEnd(value, event(value, "bind_return", "b")));
      warm.materialize = { kind: "True", prefer_bulk: true };
      insertBefore(value, ordinary, { ...warm, turn: 4 }, { ...structuredClone(warm), turn: 5 });
    }],
    ["active delay on a nonpreferred bulk turn", value => {
      const observed = event(value, "active_owners");
      for (const row of value.records) if (row !== observed && row.turn !== null && row.turn >= 2) row.turn++;
      const warm = { ...structuredClone(turnEnd(value, event(value, "bind_return", "a"))), turn: 2,
        materialize: { kind: "True", prefer_bulk: false } };
      value.records.splice(value.records.indexOf(observed) + 1, 0, warm);
    }],
  ];
  it.each(producerNegatives)("refuses %s", (_label, mutate, error) => { const value = fixture(); mutate(value); expect(() => replay(value)).toThrow(error); });
  const memberNegatives: [string, (value: Fixture) => void][] = [
    ["unbound B absent from the accepted wave", value => {
      for (const index of [1, 2]) changeControl(value, index, { requestBody: wire(demand(a, 4)), responseBody: wire(aggregate(demand(a, 4))) });
    }],
    ["unbound B with another producer generation", value => { event(value, "bind_return", "b").target!.consumers[0].generation = 2; }],
    ["unbound B with another owner", value => { event(value, "bind_return", "b").target!.consumers[0].id = "foreign"; }],
    ["unbound B with different coverage", value => { event(value, "bind_return", "b").target!.consumers[0].descriptor_ids = []; }],
    ["unbound B without its actual later live observation", value => { event(value, "target_live", "b").event = "removed"; }],
    ["wave anchor A observed only after active work", value => {
      const anchor = event(value, "target_live", "a");
      value.records.splice(value.records.indexOf(anchor), 1);
      value.records.splice(value.records.indexOf(event(value, "active_owners")) + 1, 0, anchor);
    }],
  ];
  it.each(memberNegatives)("refuses cross-member interval with %s", (_label, mutate) => {
    const value = fixture(); mutate(value); expect(() => replay(value)).toThrow();
  });
  it("a post-fence B binding cannot repair missing unbound-binding continuity", () => {
    const value = fixture(), late = value.records.filter(row => row.turn === 3).map(row => structuredClone(row));
    value.records = value.records.filter(row => row.turn !== 3); const bytes = prefix(value);
    late.forEach((row, index) => { row.record = value.records.length + index + 1; });
    const final = Buffer.concat([bytes, Buffer.from(late.map(row => JSON.stringify(row)).join("\n") + "\n")]);
    expect(() => replayFinalWorkOrder(final, bytes, value.input, value.fence)).toThrow("source-bound pending-at-active interval requires");
  });
  it("a later final-trace bind cannot repair an absent prefix witness", () => {
    const value = fixture(), at = value.records.indexOf(event(value, "target_live", "c")), later = structuredClone(value.records.slice(at));
    value.records.splice(at); const bytes = prefix(value);
    later.forEach((row, index) => { row.record = value.records.length + index + 1; });
    const final = Buffer.concat([bytes, Buffer.from(later.map(row => JSON.stringify(row)).join("\n") + "\n")]);
    expect(() => replayFinalWorkOrder(final, bytes, value.input, value.fence)).toThrow("authorized bulk bind after both");
  });
  it("a missing wave ACK cannot be repaired from later mutable observer history", () => {
    const value = fixture(); value.fence = freezeNaturalFence({ ...value.fence, controls: value.fence.controls.slice(0, 3) });
    expect(() => replay(value)).toThrow("producer generation has complete accepted wave ACK");
  });
  it("refuses a producer prefix with altered literal bytes", () => {
    const value = fixture(), bytes = prefix(value);
    expect(() => replayFinalWorkOrder(Buffer.from("x"), bytes, value.input, value.fence)).toThrow();
  });
  it("keeps held-v1 replay and both historical overlap refusals", () => {
    const value = legacyHeldFixture();
    // Historical held replay fixture is retained separately from natural cases.
    // Held fixture has one genuine generation. Its pending member binds later.
    for (const row of value.records) if (row.target?.project_id === "bulk") row.target = target(a, 1);
    const bytes = prefix(value), request = demand(a, 4), response = aggregate(request);
    const accepted = { projectId: "bulk", consumerId: "bulk-owner", sequence: 4, request, response, status: 200,
      acceptedNodeMs: 4, responseBody: JSON.stringify(response) };
    const input: FairnessInputs = { ...value.input, accepted };
    const firstPut = { method: "PUT", url: value.fence.controls[1].url, requestBody: JSON.stringify(request), requestAt: 3,
      status: 200, responseAt: 4, responseBody: JSON.stringify(response), responseBytes: Buffer.byteLength(JSON.stringify(response)) };
    const witness = { observedNodeMs: 5, acknowledgementHeld: true as const, mutation: "demand" as const, consumerId: "bulk-owner", sequence: 4 };
    const fence: HeldPrefixFence = { schema: "entry-filter-held-work-order-v1", bytes: bytes.byteLength, sha256: hash(bytes), lastRecord: value.records.length,
      generationAuthority: { record: 2, turn: 1, event: "target_live", generation: 1, target: target(a, 1) }, firstPut, before: witness, after: { ...witness, observedNodeMs: 6 } };
    expect(replayFinalWorkOrder(bytes, bytes, input, fence).proof).toMatchObject({ actualAcceptedWaveGeneration: 1 });
    const changed = structuredClone(value.records); changed[13].target!.consumers[0].generation = 2;
    const changedBytes = Buffer.from(changed.map(row => JSON.stringify(row)).join("\n") + "\n");
    expect(() => replayFinalWorkOrder(changedBytes, changedBytes, input, { ...fence, bytes: changedBytes.byteLength, sha256: hash(changedBytes) })).toThrow("changed producer generation");
    const short = Buffer.from(value.records.slice(0, 12).map(row => JSON.stringify(row)).join("\n") + "\n");
    expect(() => replayFinalWorkOrder(bytes, short, input, { ...fence, bytes: short.byteLength, sha256: hash(short), lastRecord: 12 })).toThrow("No completed same-generation");
  });
});
