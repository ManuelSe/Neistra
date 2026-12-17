import { deepStrictEqual, match, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import type { APIResponse, Page, Request } from "@playwright/test";
import type { Project } from "../../../apps/web/src/api/types";
import type { PropertyAggregate, PropertyDemand, PropertySource } from "../../../apps/web/src/ligandProperties/types";
import type { ExperimentalEntryFilterPolicy } from "../../../apps/web/src/test/entryFilterAcquisitionHarness";
import type { Stamp, TraceRecord } from "./activeFairness";
import { traceRecords } from "./activeFairness";
import { controlBody, type ControlBody, type ControlRecord, type NaturalFairnessInputs, type NaturalProgressFence, type NaturalTrigger } from "./naturalFairness";
import { source } from "./workloads";

/** Only a conditional runtime load from the controlled traced test may load
 * this module during measurement. It has no import-time file/process effects. */
export const STAGING_MODE = "first-bulk-turn-v1" as const;
export const CONTROLLED_TITLE = "qualifies actual active App priority and ordinary fairness across a controlled first bulk turn of distinct 1000-entry filter work";
export const STAGING_SCHEMA = "entry-filter-first-bulk-turn-record-v1" as const;
export type Phase = "arm" | "entered" | "trigger" | "release" | "terminal" | "abort";
export interface FileRef { readonly filename: string; readonly bytes: number; readonly sha256: string }
export interface Actor { readonly pid: number; readonly ppid: number; readonly session: number; readonly uid: number;
  readonly start_ticks: number; readonly boot_id: string; readonly command_sha256: string }
export interface Scheduler { readonly property_streak: number; readonly active_property_streak: number }
export interface Authority { readonly project_id: string; readonly consumer_id: string; readonly generation: number; readonly descriptor_ids: readonly string[] }
export interface Manifest { readonly schema: "entry-filter-staging-cohort-v1"; readonly candidate: string; readonly campaign_nonce: string;
  readonly project_id: string; readonly entries: readonly PropertySource[]; readonly descriptor_ids: readonly string[]; readonly atom_count_each: 21 }
export interface Arm { readonly cohort_project_id: string; readonly cohort_count: 1000; readonly manifest: FileRef; readonly descriptor_ids: readonly string[];
  readonly selector: "first-productive-cohort-turn"; readonly policy: ExperimentalEntryFilterPolicy; readonly active_project_id: string;
  readonly initial_active_source: PropertySource; readonly expected_edit: { readonly operation: "atom.element"; readonly element: "N" };
  readonly node_started_ms: number; readonly node_deadline_ms: number }
export type StageTraceRecord = TraceRecord & { readonly streak?: number; readonly active_streak?: number; readonly streak_before?: number; readonly active_streak_before?: number; readonly streak_after?: number; readonly active_streak_after?: number };
export interface Entered { readonly arm: FileRef; readonly worker_source_pins: FileRef; readonly producer_prefix: FileRef;
  readonly turn_byte_range: { readonly start: number; readonly end: number }; readonly anchor_live_record: TraceRecord;
  readonly anchor_bind_record: TraceRecord; readonly turn_end_record: TraceRecord; readonly completed_bindings: readonly TraceRecord[];
  readonly owner_generation_coverage: Authority; readonly scheduler_before: Scheduler; readonly scheduler_after: Scheduler;
  readonly delegated_calls: 1; readonly context_closed: true }
export interface Trigger { readonly arm: FileRef; readonly entered: FileRef; readonly first_pending_ack: ControlRecord;
  readonly accepted_wave: readonly PropertySource[]; readonly prospective_unbound_members: readonly PropertySource[];
  readonly anchor: TraceRecord; readonly owner_generation_coverage: Authority; readonly positive_unsettled: number;
  readonly node_recorded_ms: number; readonly node_deadline_ms: number }
/** Histories are Node-side passive request/full-body observations. Browser
 * performance clocks never enter this protocol. This nested envelope closes the
 * accepted outer release fields while proving parked authority continuity. */
export interface ActiveAckEnvelope { readonly record: ControlRecord; readonly app_history: readonly ControlRecord[]; readonly bulk_history: readonly ControlRecord[] }
export interface Release { readonly trigger: FileRef; readonly ordinary_ack: ControlRecord; readonly model_edit_request: ControlRecord;
  readonly model_edit_response: ControlRecord; readonly new_active_source: PropertySource; readonly active_put_request: ControlRecord;
  readonly active_put_ack: ActiveAckEnvelope; readonly node_recorded_ms: number }
export interface Terminal { readonly entered: FileRef | null; readonly trigger: FileRef | null; readonly release: FileRef | null; readonly abort: FileRef | null;
  readonly outcome: "RELEASED" | "REFUSED"; readonly scheduler_at_park: Scheduler | null; readonly scheduler_at_exit: Scheduler;
  readonly producer_bytes_at_park: number | null; readonly producer_bytes_at_exit: number; readonly failure: string | null }
export interface Abort { readonly arm: FileRef; readonly entered: FileRef | null; readonly trigger: FileRef | null;
  readonly reason: string; readonly preceding_records: readonly FileRef[]; readonly node_recorded_ms: number }
interface Bodies { arm: Arm; entered: Entered; trigger: Trigger; release: Release; terminal: Terminal; abort: Abort }
export interface StageRecord<P extends Phase = Phase> { readonly schema: typeof STAGING_SCHEMA; readonly phase: P; readonly campaign_nonce: string;
  readonly candidate: string; readonly cohort_manifest_sha256: string; readonly actor: Actor; readonly body: Bodies[P] }
export interface ActorReceipt { readonly schema: "entry-filter-staging-actor-receipt-v1"; readonly candidate: string; readonly campaign_nonce: string;
  readonly actor: Actor; readonly entered: FileRef; readonly process: { readonly pid: number; readonly uid: number; readonly ppid: number;
    readonly session: number; readonly start_ticks: number; readonly command_sha256: string; readonly state: string };
  readonly trace_worker_pid: number; readonly store: string; readonly phase_running: FileRef; readonly observed_utc: string }
export interface Supplement { readonly schema: "entry-filter-first-bulk-turn-staging-v1"; readonly mode: typeof STAGING_MODE;
  readonly candidate: string; readonly campaign_nonce: string; readonly manifest: FileRef; readonly arm: FileRef; readonly entered: FileRef;
  readonly trigger: FileRef; readonly release: FileRef; readonly terminal: FileRef; readonly abort: null;
  readonly stage_actor_receipt: FileRef; readonly proof_anchor: number; readonly proof_unbound_member: Stamp }
const KEYS: { readonly [P in Phase]: readonly (keyof Bodies[P])[] } = {
  arm: ["cohort_project_id", "cohort_count", "manifest", "descriptor_ids", "selector", "policy", "active_project_id", "initial_active_source", "expected_edit", "node_started_ms", "node_deadline_ms"],
  entered: ["arm", "worker_source_pins", "producer_prefix", "turn_byte_range", "anchor_live_record", "anchor_bind_record", "turn_end_record", "completed_bindings", "owner_generation_coverage", "scheduler_before", "scheduler_after", "delegated_calls", "context_closed"],
  trigger: ["arm", "entered", "first_pending_ack", "accepted_wave", "prospective_unbound_members", "anchor", "owner_generation_coverage", "positive_unsettled", "node_recorded_ms", "node_deadline_ms"],
  release: ["trigger", "ordinary_ack", "model_edit_request", "model_edit_response", "new_active_source", "active_put_request", "active_put_ack", "node_recorded_ms"],
  terminal: ["entered", "trigger", "release", "abort", "outcome", "scheduler_at_park", "scheduler_at_exit", "producer_bytes_at_park", "producer_bytes_at_exit", "failure"],
  abort: ["arm", "entered", "trigger", "reason", "preceding_records", "node_recorded_ms"],
};
const sha = (body: Uint8Array | string) => createHash("sha256").update(body).digest("hex");
const integer = (value: unknown) => ok(typeof value === "number" && Number.isSafeInteger(value) && value >= 0, "nonnegative safe integer");
const finite = (value: unknown) => ok(typeof value === "number" && Number.isFinite(value) && value >= 0, "nonnegative finite Node time");
function fields(value: unknown, keys: readonly string[], label: string): asserts value is Record<string, unknown> {
  ok(value !== null && typeof value === "object" && !Array.isArray(value), `${label}: object`);
  deepStrictEqual(Object.keys(value).sort(), [...keys].sort(), `${label}: closed fields`);
}
export function reference(filename: string, body: Buffer): FileRef { return { filename, bytes: body.byteLength, sha256: sha(body) }; }
function validateRef(value: FileRef, filename: string) { fields(value, ["filename", "bytes", "sha256"], "file ref"); strictEqual(value.filename, filename); integer(value.bytes); match(value.sha256, /^[a-f0-9]{64}$/); }
const stamp = (value: PropertySource): Stamp => {
  fields(value, ["entry_id", "source_artifact_id", "instance_id", "atom_ids"], "property source");
  for (const id of [value.entry_id, value.source_artifact_id, value.instance_id]) ok(typeof id === "string" && id.length > 0);
  ok(Array.isArray(value.atom_ids) && value.atom_ids.length > 0); for (const id of value.atom_ids) integer(id);
  strictEqual(new Set(value.atom_ids).size, value.atom_ids.length);
  return { entry_id: value.entry_id, source_artifact_id: value.source_artifact_id, instance_id: value.instance_id,
    atom_count: value.atom_ids.length, membership_sha256: sha(JSON.stringify(value.atom_ids)) };
};
const stampKey = (value: Stamp) => JSON.stringify([value.entry_id, value.source_artifact_id, value.instance_id, value.atom_count, value.membership_sha256]);
function scheduler(value: Scheduler) { fields(value, ["property_streak", "active_property_streak"], "scheduler"); integer(value.property_streak); integer(value.active_property_streak); }
function authority(value: Authority) { fields(value, ["project_id", "consumer_id", "generation", "descriptor_ids"], "authority"); ok(value.project_id && value.consumer_id); integer(value.generation); strictEqual(value.descriptor_ids.length, 14); strictEqual(new Set(value.descriptor_ids).size, 14); }
function actorShape(value: Actor) {
  fields(value, ["pid", "ppid", "session", "uid", "start_ticks", "boot_id", "command_sha256"], "actor");
  for (const item of [value.pid, value.ppid, value.session, value.uid, value.start_ticks]) integer(item);
  match(value.boot_id, /^[0-9a-f-]{36}$/); match(value.command_sha256, /^[0-9a-f]{64}$/);
}
export function actualActor(pid = process.pid): Actor {
  const base = `/proc/${pid}`, before = fs.statSync(base), body = fs.readFileSync(`${base}/stat`, "utf8").split(")").at(-1)!.trim().split(/\s+/);
  const command = fs.readFileSync(`${base}/cmdline`), after = fs.statSync(base);
  strictEqual(before.ino, after.ino); strictEqual(before.uid, after.uid);
  const value = { pid, ppid: Number(body[1]), session: Number(body[3]), uid: before.uid, start_ticks: Number(body[19]),
    boot_id: fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(), command_sha256: sha(command) };
  actorShape(value); return value;
}

/** JSON.parse alone silently accepts duplicate object keys. Scan the complete
 * standard JSON token stream first, maintaining an independent key set per
 * object, then use the native parser for values. Never coerce control scalars. */
export function strictJson(bytes: Buffer): unknown {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); let at = 0;
  const space = () => { while (/\s/.test(text[at] ?? "") && at < text.length) at++; };
  const string = (): string => { const start = at++; for (;;) { ok(at < text.length, "unterminated string"); const ch = text[at++];
    if (ch === "\\") at++; else if (ch === '"') break; } return JSON.parse(text.slice(start, at)) as string; };
  const value = (): void => { space(); const ch = text[at];
    if (ch === "{") { at++; space(); const keys = new Set<string>(); if (text[at] === "}") { at++; return; }
      for (;;) { space(); strictEqual(text[at], '"'); const key = string(); ok(!keys.has(key), "duplicate JSON key"); keys.add(key); space(); strictEqual(text[at++], ":"); value(); space();
        const next = text[at++]; if (next === "}") return; strictEqual(next, ","); } }
    if (ch === "[") { at++; space(); if (text[at] === "]") { at++; return; } for (;;) { value(); space(); const next = text[at++]; if (next === "]") return; strictEqual(next, ","); } }
    if (ch === '"') { string(); return; }
    const scalar = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(at)); ok(scalar, "JSON scalar");
    if (!/^(?:true|false|null)$/.test(scalar[0])) ok(Number.isFinite(Number(scalar[0])), "finite JSON scalar"); at += scalar[0].length;
  };
  value(); space(); strictEqual(at, text.length, "complete single JSON document"); return JSON.parse(text) as unknown;
}

/** All acceptance uses one caller-created absolute Node performance deadline. */
export class StageDeadline {
  constructor(readonly started: number, readonly deadline: number = started + 30_000) { finite(started); strictEqual(deadline, started + 30_000); }
  guard() { ok(performance.now() < this.deadline, "original shared Node observation deadline exceeded"); }
  async next() { this.guard(); await new Promise<void>(yes => setTimeout(yes, Math.min(5, Math.max(0, this.deadline - performance.now())))); this.guard(); }
  async bound<T>(promise: Promise<T>): Promise<T> {
    this.guard(); let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([promise, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("original shared Node observation deadline exceeded")), Math.max(0, this.deadline - performance.now())); })]); }
    finally { if (timer) clearTimeout(timer); }
  }
}

function publicationAliases(directory: string, filename: string, before: fs.Stats): string[] | null {
  strictEqual(before.nlink, 2, "only the exact two-link publisher state may retry");
  const temporary = `.publish-${filename}`, aliases: string[] = [];
  for (const name of fs.readdirSync(directory)) {
    let linked: fs.Stats;
    try { linked = fs.lstatSync(resolve(directory, name)); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || name !== temporary) throw error;
      const current = fs.lstatSync(resolve(directory, filename)); ok(current.isFile()); strictEqual(current.uid, process.getuid!());
      deepStrictEqual([current.dev, current.ino, current.size, current.nlink], [before.dev, before.ino, before.size, 1], "fixed artifact unchanged after exact publisher alias vanishes");
      return null;
    }
    if (linked.dev === before.dev && linked.ino === before.ino) aliases.push(name);
  }
  return aliases.sort();
}

export class StageDirectory {
  readonly path: string; readonly fd: number; private readonly dev: number; private readonly ino: number;
  private readonly seen = new Map<string, string>();
  private readonly identities = new Map<string, readonly number[]>();
  constructor(store: string, create = false) {
    ok(isAbsolute(store) && resolve(store) === store); this.path = resolve(store, "qualification/staged-fairness");
    let cursor = this.path; for (;;) { try { ok(!fs.lstatSync(cursor).isSymbolicLink(), "symlink staging ancestry"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      const parent = resolve(cursor, ".."); if (parent === cursor) break; cursor = parent; }
    if (create) fs.mkdirSync(this.path, { mode: 0o700 });
    this.fd = fs.openSync(this.path, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW);
    const identity = fs.fstatSync(this.fd); ok(identity.isDirectory()); strictEqual(identity.uid, process.getuid!()); this.dev = identity.dev; this.ino = identity.ino;
  }
  close() { fs.closeSync(this.fd); }
  check() {
    const current = fs.lstatSync(this.path); ok(current.isDirectory()); strictEqual(current.dev, this.dev); strictEqual(current.ino, this.ino); strictEqual(current.uid, process.getuid!());
    const allowed = ["cohort-manifest.json", ...Object.keys(KEYS).map(phase => `${phase}.json`)];
    ok(fs.readdirSync(this.path).every(name => allowed.includes(name) || allowed.some(value => name === `.publish-${value}`)), "unknown file in fixed stage namespace");
    for (const [name, expected] of this.identities) { const row = fs.lstatSync(`${this.path}/${name}`); ok(row.isFile()); strictEqual(row.uid, process.getuid!()); strictEqual(row.nlink, 1);
      deepStrictEqual([row.dev, row.ino, row.size, row.mtimeMs, row.ctimeMs], expected, "previously observed stage artifact mutated/replaced"); }
  }
  private name(name: string) { ok(name === "cohort-manifest.json" || Object.keys(KEYS).some(phase => name === `${phase}.json`), "fixed control filename"); }
  async read<T>(name: string, budget: StageDeadline, missing = false): Promise<{ value: T; ref: FileRef } | null> {
    this.name(name);
    for (;;) { budget.guard(); this.check(); let fd: number;
      try { fd = fs.openSync(`/proc/self/fd/${this.fd}/${name}`, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); }
      catch (error) { if (missing && (error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
      try {
        const before = fs.fstatSync(fd), maximum = name === "cohort-manifest.json" ? 2_097_152 : 1_048_576;
        ok(before.isFile()); strictEqual(before.uid, process.getuid!()); ok(before.size > 0 && before.size <= maximum, "bounded control");
        if (before.nlink !== 1) {
          const aliases = publicationAliases(this.path, name, before);
          if (aliases !== null) deepStrictEqual(aliases, [`.publish-${name}`, name].sort(), "only exact publication transient may retry");
          await budget.next(); continue;
        }
        const bytes = Buffer.alloc(before.size + 1); const count = fs.readSync(fd, bytes, 0, bytes.length, 0); strictEqual(count, before.size); const body = bytes.subarray(0, count);
        const after = fs.fstatSync(fd), current = fs.lstatSync(`${this.path}/${name}`);
        const identity = (st: fs.Stats) => [st.dev, st.ino, st.uid, st.size, st.mtimeMs, st.ctimeMs, st.nlink];
        deepStrictEqual(identity(before), identity(after)); deepStrictEqual(identity(before), identity(current)); strictEqual(after.nlink, 1);
        const pin = JSON.stringify([...identity(before), sha(body)]); ok(!this.seen.has(name) || this.seen.get(name) === pin, "observed control mutated"); this.seen.set(name, pin); this.identities.set(name, [before.dev, before.ino, before.size, before.mtimeMs, before.ctimeMs]); this.check(); budget.guard();
        return { value: strictJson(body) as T, ref: reference(name, body) };
      } finally { fs.closeSync(fd); }
    }
  }
  publish(name: string, value: unknown): FileRef {
    this.name(name); this.check(); const bytes = Buffer.from(JSON.stringify(value) + "\n"); ok(bytes.length <= (name === "cohort-manifest.json" ? 2_097_152 : 1_048_576));
    const base = `/proc/self/fd/${this.fd}`, temporary = `${base}/.publish-${name}`;
    const fd = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
    try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); this.check(); fs.linkSync(temporary, `${base}/${name}`); fs.unlinkSync(temporary); fs.fsyncSync(this.fd);
      const published = fs.lstatSync(`${this.path}/${name}`); strictEqual(published.nlink, 1);
      this.identities.set(name, [published.dev, published.ino, published.size, published.mtimeMs, published.ctimeMs]);
    }
    finally { fs.closeSync(fd); }
    return reference(name, bytes);
  }
}

export function validateRecord<P extends Phase>(row: StageRecord<P>, phase: P, identity: { candidate: string; campaign_nonce: string; manifest: FileRef }): Bodies[P] {
  fields(row, ["schema", "phase", "campaign_nonce", "candidate", "cohort_manifest_sha256", "actor", "body"], "stage record");
  strictEqual(row.schema, STAGING_SCHEMA); strictEqual(row.phase, phase); strictEqual(row.candidate, identity.candidate); strictEqual(row.campaign_nonce, identity.campaign_nonce);
  strictEqual(row.cohort_manifest_sha256, identity.manifest.sha256); actorShape(row.actor); fields(row.body, KEYS[phase], `${phase} body`); return row.body;
}
function raw<T>(value: ControlBody): T {
  fields(value, ["base64", "bytes", "sha256"], "raw control body"); const bytes = Buffer.from(value.base64, "base64");
  strictEqual(bytes.toString("base64"), value.base64); strictEqual(bytes.byteLength, value.bytes); strictEqual(sha(bytes), value.sha256); return (bytes.byteLength ? strictJson(bytes) : null) as T;
}
export function validateControl(row: ControlRecord, status = 200) {
  fields(row, ["id", "method", "url", "requestAtNodeMs", "requestBody", "status", "responseBody", "completedAtNodeMs", "error"], "control");
  integer(row.id); ok(row.id > 0); finite(row.requestAtNodeMs); finite(row.completedAtNodeMs); ok(row.requestAtNodeMs <= row.completedAtNodeMs!); strictEqual(row.error, null); strictEqual(row.status, status); ok(row.responseBody);
  return { request: raw<unknown>(row.requestBody), response: raw<unknown>(row.responseBody) };
}
function demandAck(row: ControlRecord) {
  const decoded = validateControl(row), demand = decoded.request as PropertyDemand, ack = decoded.response as PropertyAggregate;
  const keys = ["sequence", "active_entry_id", "entries", "descriptor_ids"];
  if (demand.active_entry_id === null) {
    keys.push("scope");
    strictEqual(demand.scope, "project_filter");
  }
  fields(demand, keys, "demand"); integer(demand.sequence); ok(demand.sequence > 0);
  ok(Array.isArray(demand.entries)); demand.entries.forEach(stamp); strictEqual(ack.sequence, demand.sequence); deepStrictEqual(ack.entries.map(entry => entry.source), demand.entries);
  ok(typeof ack.expires_at === "string" && Number.isFinite(Date.parse(ack.expires_at)), "actual lease expiry");
  return { demand, ack };
}
function history(rows: readonly ControlRecord[], projectId: string, until: number, allowOldActiveRetirement = false) {
  let owner: string | null = null, sequence = 0, generation = 0, previous: PropertyDemand | null = null, released = false;
  for (const [index, row] of rows.entries()) {
    strictEqual(row.id, index + 1); const decoded = validateControl(row); ok(row.completedAtNodeMs! <= until); const url = new URL(row.url), base = `/api/v1/projects/${projectId}/ligand-properties/consumers`;
    if (row.method !== "DELETE") strictEqual(url.search, "");
    if (row.method === "POST") { ok(owner === null || allowOldActiveRetirement && released, "one unreleased allocated owner"); strictEqual(url.pathname, base); strictEqual(row.requestBody.bytes, 0); const ack = decoded.response as PropertyAggregate;
      strictEqual(ack.project_id, projectId); strictEqual(ack.sequence, 0); deepStrictEqual(ack.entries, []); ok(ack.consumer_id); owner = ack.consumer_id; sequence = 0; generation = 0; previous = null; released = false; continue; }
    ok(owner); strictEqual(url.pathname, `${base}/${owner}`);
    if (row.method === "DELETE") {
      ok(allowOldActiveRetirement, "parked bulk release refused"); strictEqual(row.requestBody.bytes, 0); deepStrictEqual([...url.searchParams.keys()], ["sequence"]);
      const next = Number(url.searchParams.get("sequence")); integer(next); ok(next > sequence || released && next === sequence);
      deepStrictEqual(decoded.response, { consumer_id: owner, sequence: next, released: true });
      if (!released || next > sequence) generation++; sequence = next; released = true; previous = null; continue;
    }
    strictEqual(row.method, "PUT", "closed owner method");
    const { demand, ack } = demandAck(row); strictEqual(ack.project_id, projectId); strictEqual(ack.consumer_id, owner); ok(demand.sequence >= sequence && (!released || demand.sequence > sequence));
    if (demand.sequence === sequence) deepStrictEqual(demand, previous, "equal-sequence renewal is exact-body identity");
    if (demand.sequence > sequence) generation++;
    sequence = demand.sequence; previous = demand; released = false;
  }
  ok(owner); return { owner, sequence, generation, previous };
}

export function validateManifest(manifest: Manifest, arm: Arm, manifestRef: FileRef, candidate: string, nonce: string) {
  fields(manifest, ["schema", "candidate", "campaign_nonce", "project_id", "entries", "descriptor_ids", "atom_count_each"], "manifest");
  strictEqual(manifest.schema, "entry-filter-staging-cohort-v1"); strictEqual(manifest.candidate, candidate); strictEqual(manifest.campaign_nonce, nonce); strictEqual(manifest.project_id, arm.cohort_project_id);
  strictEqual(manifest.atom_count_each, 21); strictEqual(manifest.entries.length, 1000); strictEqual(new Set(manifest.entries.map(value => stampKey(stamp(value)))).size, 1000);
  ok(manifest.entries.every(value => value.atom_ids.length === 21)); deepStrictEqual(manifest.descriptor_ids, arm.descriptor_ids); strictEqual(new Set(arm.descriptor_ids).size, 14); strictEqual(arm.descriptor_ids.length, 14);
  validateRef(arm.manifest, "cohort-manifest.json"); deepStrictEqual(arm.manifest, manifestRef); strictEqual(arm.cohort_count, 1000); strictEqual(arm.selector, "first-productive-cohort-turn");
  fields(arm.policy, ["maxEntries", "maxAtoms", "pollMs", "releaseRetryMs", "disposeTimeoutMs"], "policy"); strictEqual(arm.policy.maxEntries, 32); strictEqual(arm.policy.maxAtoms, 16384); strictEqual(arm.policy.pollMs, 250);
  for (const value of Object.values(arm.policy)) { integer(value); ok(typeof value === "number" && value > 0); } stamp(arm.initial_active_source); ok(arm.active_project_id !== arm.cohort_project_id);
  deepStrictEqual(arm.expected_edit, { operation: "atom.element", element: "N" }); finite(arm.node_started_ms); strictEqual(arm.node_deadline_ms, arm.node_started_ms + 30_000);
}

/** Validate the entire fresh producer prefix prospectively, including any prior
 * binding by any owner. Staging markers/counts never replace trace evidence. */
export function validateEntered(entered: Entered, arm: Arm, manifest: Manifest, prefix: Buffer) {
  fields(entered.turn_byte_range, ["start", "end"], "turn byte range"); integer(entered.turn_byte_range.start); integer(entered.turn_byte_range.end);
  validateRef(entered.producer_prefix, "worker-turns.jsonl"); strictEqual(prefix.byteLength, entered.producer_prefix.bytes); strictEqual(sha(prefix), entered.producer_prefix.sha256);
  strictEqual(entered.turn_byte_range.end, prefix.byteLength); ok(entered.turn_byte_range.start < entered.turn_byte_range.end); strictEqual(prefix.at(-1), 10);
  const parsed = traceRecords(prefix, true), rows = parsed.records as readonly StageTraceRecord[];
  const selected = rows.filter(row => row.turn === entered.turn_end_record.turn);
  const lines = prefix.toString("utf8").split("\n"); let position = 0, selectedStart = -1;
  for (const line of lines) { if (!line) continue; const row = JSON.parse(line) as TraceRecord;
    if (row.record === selected[0]?.record) selectedStart = position;
    position += Buffer.byteLength(line) + 1;
  }
  strictEqual(selectedStart, entered.turn_byte_range.start, "literal first selected-turn byte offset");
  const begin = selected[0], end = selected.at(-1)!; strictEqual(begin.event, "turn_begin"); strictEqual(end.event, "turn_end"); strictEqual(end.worked, true);
  deepStrictEqual(end, entered.turn_end_record); strictEqual(end.materialize?.kind, "Job");
  const cohort = new Set(manifest.entries.map(value => stampKey(stamp(value))));
  const binds = rows.filter(row => row.event === "bind_return" && row.target?.project_id === arm.cohort_project_id);
  strictEqual(binds.length, 8, "first cohort productive turn, never later fallback"); deepStrictEqual(binds, entered.completed_bindings); ok(binds.every(row => row.turn === end.turn));
  strictEqual(new Set(binds.map(row => stampKey(row.target!.source))).size, 8);
  authority(entered.owner_generation_coverage); const auth = entered.owner_generation_coverage; strictEqual(auth.project_id, arm.cohort_project_id); deepStrictEqual([...auth.descriptor_ids].sort(), [...arm.descriptor_ids].sort());
  for (const binding of binds) { const target = binding.target!; strictEqual(target.active, false); ok(cohort.has(stampKey(target.source)));
    deepStrictEqual(target.consumers, [{ id: auth.consumer_id, generation: auth.generation, descriptor_ids: [...auth.descriptor_ids] }]);
    ok(selected.some(row => row.record < binding.record && row.event === "target_live" && row.live === true && JSON.stringify(row.target) === JSON.stringify(target)), "actual live-before-bind within first completed turn"); }
  const firstLive = selected.find(row => row.event === "target_live" && row.live === true && row.target?.project_id === arm.cohort_project_id)!;
  deepStrictEqual(firstLive, entered.anchor_live_record); deepStrictEqual(binds[0], entered.anchor_bind_record);
  scheduler(entered.scheduler_before); scheduler(entered.scheduler_after); strictEqual(entered.delegated_calls, 1); strictEqual(entered.context_closed, true);
  strictEqual(begin.streak, entered.scheduler_before.property_streak); strictEqual(begin.active_streak, entered.scheduler_before.active_property_streak);
  strictEqual(end.streak_after, entered.scheduler_after.property_streak); strictEqual(end.active_streak_after, entered.scheduler_after.active_property_streak);
  return parsed;
}

export function validateTrigger(trigger: Trigger, entered: Entered, arm: Arm, manifest: Manifest, prefix: Buffer, controls: readonly ControlRecord[]) {
  const parsed = validateEntered(entered, arm, manifest, prefix); deepStrictEqual(trigger.anchor, entered.anchor_live_record); deepStrictEqual(trigger.owner_generation_coverage, entered.owner_generation_coverage);
  strictEqual(trigger.node_deadline_ms, arm.node_deadline_ms); finite(trigger.node_recorded_ms); ok(trigger.node_recorded_ms < arm.node_deadline_ms); integer(trigger.positive_unsettled); ok(trigger.positive_unsettled > 0);
  const accepted = history(controls, arm.cohort_project_id, trigger.node_recorded_ms);
  strictEqual(accepted.generation, entered.owner_generation_coverage.generation, "producer generation derives from complete accepted transitions, never sequence");
  const pending = controls.filter(row => row.method === "PUT" && row.status === 200 && row.responseBody && raw<PropertyAggregate>(row.responseBody).entries.some(entry => entry.status === "pending"))
    .sort((a, b) => a.completedAtNodeMs! - b.completedAtNodeMs! || a.id - b.id)[0];
  ok(pending, "first actual full pending ACK"); deepStrictEqual(pending, trigger.first_pending_ack);
  const { demand, ack } = demandAck(pending); strictEqual(demand.active_entry_id, null); strictEqual(demand.entries.length, 32); strictEqual(ack.consumer_id, entered.owner_generation_coverage.consumer_id);
  deepStrictEqual(demand.entries, trigger.accepted_wave); deepStrictEqual([...demand.descriptor_ids].sort(), [...arm.descriptor_ids].sort());
  ok(pending.completedAtNodeMs! <= trigger.node_recorded_ms); ok(demand.entries.every(value => manifest.entries.some(item => JSON.stringify(item) === JSON.stringify(value))));
  const bound = new Set(parsed.records.filter(row => row.event === "bind_return" && row.target && parsed.records.some(end => end.event === "turn_end" && end.turn === row.turn && end.worked === true && end.record > row.record)).map(row => stampKey(row.target!.source)));
  const unbound = demand.entries.filter(value => !bound.has(stampKey(stamp(value)))); strictEqual(unbound.length, 24, "fully bound or prior member binding refused"); deepStrictEqual(trigger.prospective_unbound_members, unbound);
  for (const row of controls.filter(row => row.requestAtNodeMs >= pending.requestAtNodeMs)) {
    strictEqual(row.method, "PUT"); strictEqual(row.url, pending.url); deepStrictEqual(row.requestBody, pending.requestBody, "prospective parked wave unchanged"); }
}

export function validateRelease(release: Release, trigger: Trigger, arm: Arm) {
  const ordinary = validateControl(release.ordinary_ack, 201), edit = validateControl(release.model_edit_response), active = demandAck(release.active_put_ack.record);
  fields(release.active_put_ack, ["record", "app_history", "bulk_history"], "active ACK envelope"); deepStrictEqual(release.model_edit_request, release.model_edit_response); deepStrictEqual(release.active_put_request, release.active_put_ack.record);
  const ordinaryRequest = ordinary.request as { job_type: string; parameters: unknown; inputs: unknown[] }, job = ordinary.response as { id: string; project_id: string };
  strictEqual(release.ordinary_ack.method, "POST"); strictEqual(new URL(release.ordinary_ack.url).pathname, `/api/v1/projects/${arm.active_project_id}/jobs`); strictEqual(ordinaryRequest.job_type, "molweave.demo.structure_statistics"); strictEqual(job.project_id, arm.active_project_id);
  const editRequest = edit.request as { action: Arm["expected_edit"]; expected_artifact_id: string }, editReply = edit.response as { project: Project; applied: boolean };
  strictEqual(release.model_edit_response.method, "POST"); strictEqual(new URL(release.model_edit_response.url).pathname, `/api/v1/projects/${arm.active_project_id}/entries/${arm.initial_active_source.entry_id}/model-edits`);
  deepStrictEqual(editRequest.action, arm.expected_edit); strictEqual(editRequest.expected_artifact_id, arm.initial_active_source.source_artifact_id); strictEqual(editReply.applied, true); strictEqual(editReply.project.id, arm.active_project_id);
  const next = editReply.project.entries.find(entry => entry.id === arm.initial_active_source.entry_id); ok(next); deepStrictEqual(source(next), release.new_active_source); ok(release.new_active_source.source_artifact_id !== arm.initial_active_source.source_artifact_id);
  strictEqual(active.demand.active_entry_id, release.new_active_source.entry_id); deepStrictEqual(active.demand.entries, [release.new_active_source]); strictEqual(active.ack.project_id, arm.active_project_id);
  const app = history(release.active_put_ack.app_history, arm.active_project_id, release.node_recorded_ms, true); strictEqual(active.ack.consumer_id, app.owner); deepStrictEqual(app.previous, active.demand, "selected exact new-source ACK remains the current App acquisition");
  strictEqual(new URL(release.active_put_request.url).pathname, `/api/v1/projects/${arm.active_project_id}/ligand-properties/consumers/${app.owner}`); strictEqual(release.active_put_request.method, "PUT");
  deepStrictEqual([...active.demand.descriptor_ids].sort(), [...arm.descriptor_ids].sort());
  const bulk = release.active_put_ack.bulk_history; history(bulk, arm.cohort_project_id, release.node_recorded_ms); ok(bulk.some(row => JSON.stringify(row) === JSON.stringify(trigger.first_pending_ack)));
  for (const row of bulk.filter(item => item.requestAtNodeMs >= trigger.first_pending_ack.requestAtNodeMs)) { strictEqual(row.method, "PUT"); strictEqual(row.url, trigger.first_pending_ack.url); deepStrictEqual(row.requestBody, trigger.first_pending_ack.requestBody, "parked accepted wave replaced/revoked"); }
  ok(release.active_put_ack.app_history.some(row => JSON.stringify(row) === JSON.stringify(release.active_put_ack.record)));
  const times = [trigger.node_recorded_ms, release.ordinary_ack.requestAtNodeMs, release.ordinary_ack.completedAtNodeMs!, release.model_edit_response.requestAtNodeMs, release.active_put_request.requestAtNodeMs];
  times.forEach(finite); ok(times.every((value, index) => !index || value >= times[index - 1]));
  ok(release.model_edit_response.completedAtNodeMs! <= release.node_recorded_ms && release.active_put_request.completedAtNodeMs! <= release.node_recorded_ms,
    "both genuine full responses complete before release; observer retrieval completions have no cross-request order");
  ok(release.node_recorded_ms < arm.node_deadline_ms, "release inside original Node budget");
  // Wall expiry checks belong to the live worker. Postclosure replay joins
  // immutable actual expiry with original Node elapsed bounds, never Date.now().
}

/** Passive Node-side raw transport tap covering real App model edits and property
 * owner requests. Listeners do not route/fulfill/hold or change request delivery. */
export function observeStageApp(page: Page, projectId: string) {
  const records: ControlRecord[] = [], map = new Map<Request, number>(), tasks = new Set<Promise<void>>(); const failures: unknown[] = [];
  const base = `/api/v1/projects/${projectId}`;
  const request = (row: Request) => { const path = new URL(row.url()).pathname;
    if (!(path.startsWith(`${base}/ligand-properties/consumers`) || path.startsWith(`${base}/entries/`) && path.endsWith("/model-edits"))) return;
    map.set(row, records.length); records.push({ id: records.length + 1, method: row.method(), url: row.url(), requestAtNodeMs: performance.now(), requestBody: controlBody(row.postDataBuffer() ?? Buffer.alloc(0)), status: null, responseBody: null, completedAtNodeMs: null, error: null }); };
  page.on("request", request);
  page.on("response", response => { const index = map.get(response.request()); if (index === undefined) return;
    const task = (async () => { try { const bytes = await response.body(); records[index] = { ...records[index], status: response.status(), responseBody: controlBody(bytes), completedAtNodeMs: performance.now() }; }
      catch (error) { records[index] = { ...records[index], error: String(error) }; failures.push(error); } })();
    tasks.add(task); void task.then(() => tasks.delete(task), error => { failures.push(error); tasks.delete(task); }); });
  page.on("requestfailed", row => { const index = map.get(row); if (index !== undefined) { const error = row.failure()?.errorText ?? "request failed"; records[index] = { ...records[index], error }; failures.push(new Error(error)); } });
  return { snapshot: () => structuredClone(records), async drain() { while (tasks.size) await Promise.all([...tasks]); if (failures.length) throw new AggregateError(failures, "Stage App capture failed"); } };
}
export async function apiControl(response: APIResponse, started: number, method: string, data: unknown): Promise<ControlRecord> {
  const bytes = await response.body(); return { id: 1, method, url: response.url(), requestAtNodeMs: started, requestBody: controlBody(Buffer.from(JSON.stringify(data))), status: response.status(), responseBody: controlBody(bytes), completedAtNodeMs: performance.now(), error: null };
}

export class ControlledStage {
  readonly directory: StageDirectory; readonly candidate: string; readonly nonce: string;
  private manifestRef!: FileRef; private armRef!: FileRef; private armBody!: Arm; private manifestBody!: Manifest;
  private enteredValue: { value: StageRecord<"entered">; ref: FileRef } | null = null;
  private triggerValue: { value: StageRecord<"trigger">; ref: FileRef } | null = null;
  constructor(readonly store: string) {
    strictEqual(process.env.NEISTRA_ENTRY_FILTER_WORKER_STAGING, STAGING_MODE); ok(process.env.NEISTRA_PROPERTY_WORKER_TRACE); strictEqual(process.env.NEISTRA_ENTRY_FILTER_CACHE_TRACE, undefined);
    this.candidate = process.env.NEISTRA_ENTRY_FILTER_CANDIDATE!; this.nonce = process.env.NEISTRA_ENTRY_FILTER_CAMPAIGN_NONCE!; match(this.candidate, /^[0-9a-f]{40}$/); match(this.nonce, /^[0-9a-f]{64}$/);
    this.directory = new StageDirectory(store, true);
  }
  private record<P extends Phase>(phase: P, body: Bodies[P]): StageRecord<P> { return { schema: STAGING_SCHEMA, phase, candidate: this.candidate, campaign_nonce: this.nonce, cohort_manifest_sha256: this.manifestRef.sha256, actor: actualActor(), body }; }
  arm(project: Project, descriptors: readonly string[], active: Project, policy: ExperimentalEntryFilterPolicy, budget: StageDeadline) {
    this.manifestBody = { schema: "entry-filter-staging-cohort-v1", candidate: this.candidate, campaign_nonce: this.nonce, project_id: project.id, entries: project.entries.map(source), descriptor_ids: [...descriptors], atom_count_each: 21 };
    this.manifestRef = this.directory.publish("cohort-manifest.json", this.manifestBody);
    this.armBody = { cohort_project_id: project.id, cohort_count: 1000, manifest: this.manifestRef, descriptor_ids: [...descriptors], selector: "first-productive-cohort-turn", policy, active_project_id: active.id,
      initial_active_source: source(active.entries[0]), expected_edit: { operation: "atom.element", element: "N" }, node_started_ms: budget.started, node_deadline_ms: budget.deadline };
    validateManifest(this.manifestBody, this.armBody, this.manifestRef, this.candidate, this.nonce); this.armRef = this.directory.publish("arm.json", this.record("arm", this.armBody)); budget.guard();
  }
  async entered(budget: StageDeadline) {
    for (;;) { const value = await this.directory.read<StageRecord<"entered">>("entered.json", budget, true); if (value) {
      validateRecord(value.value, "entered", { candidate: this.candidate, campaign_nonce: this.nonce, manifest: this.manifestRef }); deepStrictEqual(value.value.body.arm, this.armRef); this.enteredValue = value; return value; } await budget.next(); }
  }
  trigger(ack: ControlRecord, controls: readonly ControlRecord[], unsettled: number, budget: StageDeadline) {
    ok(this.enteredValue); const entered = this.enteredValue.value.body;
    const prefix = readPinnedExternal(resolve(this.store, "qualification/worker-turns.jsonl"), entered.producer_prefix, true);
    const { demand } = demandAck(ack);
    const binds = new Set(entered.completed_bindings.map(row => stampKey(row.target!.source)));
    const body: Trigger = { arm: this.armRef, entered: this.enteredValue.ref, first_pending_ack: ack, accepted_wave: demand.entries,
      prospective_unbound_members: demand.entries.filter(value => !binds.has(stampKey(stamp(value)))), anchor: entered.anchor_live_record,
      owner_generation_coverage: entered.owner_generation_coverage, positive_unsettled: unsettled, node_recorded_ms: performance.now(), node_deadline_ms: budget.deadline };
    validateTrigger(body, entered, this.armBody, this.manifestBody, prefix, controls); budget.guard(); const value = this.record("trigger", body);
    this.triggerValue = { value, ref: this.directory.publish("trigger.json", value) }; return body;
  }
  /** Call synchronously before actualActiveEdit. The observer already exists
   * before openActiveApp, so capture includes allocation and initial ownership. */
  resumeAfterGenuineEdit(ordinary: ControlRecord, app: ReturnType<typeof observeStageApp>, bulk: { snapshot(): ControlRecord[]; drain(): Promise<void> }, budget: StageDeadline) {
    ok(this.triggerValue); const trigger = this.triggerValue; const promise = (async () => {
      for (;;) {
        budget.guard(); await budget.bound(Promise.all([app.drain(), bulk.drain()])); const appRows = app.snapshot();
        if (appRows.some(row => row.error)) throw new Error("Active App transport failed during stage");
        const edits = appRows.filter(row => row.method === "POST" && new URL(row.url).pathname.endsWith("/model-edits")); ok(edits.length <= 1, "one trusted edit invocation");
        const edit = edits[0];
        if (edit?.responseBody && edit.completedAtNodeMs !== null) {
          const decoded = validateControl(edit), next = (decoded.response as { project: Project }).project.entries.find(value => value.id === this.armBody.initial_active_source.entry_id); ok(next); const changed = source(next);
          const puts = appRows.filter(row => row.method === "PUT" && row.responseBody && row.completedAtNodeMs !== null && row.requestAtNodeMs >= edit.requestAtNodeMs);
          const active = puts.find(row => { const { demand } = demandAck(row); return demand.active_entry_id === changed.entry_id && JSON.stringify(demand.entries) === JSON.stringify([changed]); });
          if (active) {
            const appHistory = appRows.filter(row => !new URL(row.url).pathname.endsWith("/model-edits")).map((row, index) => ({ ...row, id: index + 1 }));
            const selected = appHistory.find(row => row.url === active.url && row.requestAtNodeMs === active.requestAtNodeMs)!;
            const body: Release = { trigger: trigger.ref, ordinary_ack: ordinary, model_edit_request: edit, model_edit_response: edit, new_active_source: changed,
              active_put_request: selected, active_put_ack: { record: selected, app_history: appHistory, bulk_history: bulk.snapshot() }, node_recorded_ms: performance.now() };
            // New requests during capture require another snapshot in the same
            // original budget. Unknown authority transitions are not retryable.
            if (body.active_put_ack.app_history.some(row => row.completedAtNodeMs === null) || body.active_put_ack.bulk_history.some(row => row.completedAtNodeMs === null)) { await budget.next(); continue; }
            validateRelease(body, trigger.value.body, this.armBody); budget.guard(); return this.directory.publish("release.json", this.record("release", body));
          }
        }
        await budget.next();
      }
    })(); void promise.catch(() => undefined); return promise;
  }
  abort(reason: unknown) {
    if (!this.armRef) return;
    const body: Abort = { arm: this.armRef, entered: this.enteredValue?.ref ?? null, trigger: this.triggerValue?.ref ?? null, reason: String(reason),
      preceding_records: [this.armRef, ...(this.enteredValue ? [this.enteredValue.ref] : []), ...(this.triggerValue ? [this.triggerValue.ref] : [])], node_recorded_ms: performance.now() };
    this.directory.publish("abort.json", this.record("abort", body));
  }
  async supplement(order: { proof: { pendingAtActive: { witness: { earlierLiveRecord: number; generation: number; source: Stamp } } } }, budget: StageDeadline): Promise<Supplement> {
    ok(this.enteredValue && this.triggerValue);
    const terminal = await this.directory.read<StageRecord<"terminal">>("terminal.json", budget); ok(terminal);
    const body = validateRecord(terminal.value, "terminal", { candidate: this.candidate, campaign_nonce: this.nonce, manifest: this.manifestRef }); strictEqual(body.outcome, "RELEASED"); strictEqual(body.failure, null);
    const release = await this.directory.read<StageRecord<"release">>("release.json", budget); ok(release);
    const receiptPath = resolve(this.store, "..", "native/stage-actor-receipt.json");
    const capturedReceipt = await readStageActorReceipt(receiptPath, budget);
    const witness = order.proof.pendingAtActive.witness;
    return { schema: "entry-filter-first-bulk-turn-staging-v1", mode: STAGING_MODE, candidate: this.candidate, campaign_nonce: this.nonce, manifest: this.manifestRef, arm: this.armRef, entered: this.enteredValue.ref,
      trigger: this.triggerValue.ref, release: release.ref, terminal: terminal.ref, abort: null, stage_actor_receipt: capturedReceipt.ref, proof_anchor: witness.earlierLiveRecord, proof_unbound_member: witness.source };
  }
  close() { this.directory.close(); }
}

export function validateStagingInputJoin(arm: Arm, trigger: Trigger, release: Release, inputs: NaturalFairnessInputs, natural: NaturalTrigger) {
  fields(natural, ["firstPendingAckId", "inspectedAtNodeMs", "unsettledRows", "ordinarySubmittedAtNodeMs", "editInvokedAtNodeMs", "ordinarySubmissions", "editInvocations"], "source-bound natural trigger");
  strictEqual(natural.firstPendingAckId, trigger.first_pending_ack.id); strictEqual(natural.unsettledRows, trigger.positive_unsettled);
  strictEqual(natural.ordinarySubmissions, 1); strictEqual(natural.editInvocations, 1); integer(natural.unsettledRows); ok(natural.unsettledRows > 0);
  for (const value of [natural.inspectedAtNodeMs, natural.ordinarySubmittedAtNodeMs, natural.editInvokedAtNodeMs]) finite(value);
  ok(arm.node_started_ms <= trigger.first_pending_ack.requestAtNodeMs && trigger.first_pending_ack.completedAtNodeMs! <= natural.inspectedAtNodeMs
    && natural.inspectedAtNodeMs <= trigger.node_recorded_ms, "actual full pending ACK/inspection precedes immutable prospective trigger");
  strictEqual(natural.ordinarySubmittedAtNodeMs, release.ordinary_ack.requestAtNodeMs, "one actual ordinary submission clock");
  ok(trigger.node_recorded_ms <= natural.ordinarySubmittedAtNodeMs && release.ordinary_ack.completedAtNodeMs! <= natural.editInvokedAtNodeMs
    && natural.editInvokedAtNodeMs <= release.model_edit_request.requestAtNodeMs && natural.editInvokedAtNodeMs < arm.node_deadline_ms,
    "prospective trigger, genuine ordinary ACK and trusted edit invocation share the original Node timeline");
  const job = raw<{ id: string; project_id: string; created_at: string }>(release.ordinary_ack.responseBody!);
  ok(typeof job.id === "string" && job.id.length > 0 && typeof job.created_at === "string" && Number.isFinite(Date.parse(job.created_at)), "actual ordinary ACK creation identity");
  strictEqual(job.id, inputs.ordinary.id, "stage release and unchanged replay use the same actual ordinary job");
  strictEqual(job.created_at, inputs.ordinary.created_at, "literal API ordinary creation timestamp, without rounding");
  strictEqual(job.project_id, arm.active_project_id);
  const edits = inputs.appRequests.filter(row => row.method === "POST" && row.path.endsWith("/model-edits"));
  strictEqual(edits.length, 1, "one actual App model-edit transport in the original browser observation");
  strictEqual(edits[0].path, new URL(release.model_edit_request.url).pathname); strictEqual(edits[0].status, 200);
  strictEqual(inputs.activeProjectId, arm.active_project_id); deepStrictEqual(inputs.activeSource, release.new_active_source);
  const selected = demandAck(release.active_put_ack.record);
  const replayDemand = inputs.appRequests.find(row => row.method === "PUT" && row.status === 200 && row.consumerId && row.sequence
    && row.sources.some(value => stampKey(stamp(value)) === stampKey(stamp(release.new_active_source))));
  ok(replayDemand, "same first accepted changed-source App PUT used by unchanged priority proof");
  strictEqual(replayDemand.consumerId, selected.ack.consumer_id); strictEqual(replayDemand.sequence, selected.ack.sequence);
  strictEqual(replayDemand.path, new URL(release.active_put_ack.record.url).pathname); deepStrictEqual(replayDemand.sources, [release.new_active_source]);
  deepStrictEqual([...selected.demand.descriptor_ids].sort(), [...inputs.descriptorIds].sort());
  const report = inputs.appRequests.flatMap(row => row.results ?? []).find(row => stampKey(stamp(row.source)) === stampKey(stamp(release.new_active_source))
    && row.status === "ready" && row.report?.input_hash === inputs.activeInputHash)?.report;
  ok(report, "same automatically published exact-source active report"); deepStrictEqual([...report.coverage].sort(), [...selected.demand.descriptor_ids].sort());
}

export function validateStagingFenceWindow(arm: Arm, trigger: Trigger, release: Release, natural: NaturalTrigger, fence: NaturalProgressFence) {
  strictEqual(fence.schema, "entry-filter-natural-work-order-v1"); finite(fence.frozenAtNodeMs);
  strictEqual(arm.node_deadline_ms, arm.node_started_ms + 30_000);
  ok(arm.node_started_ms <= trigger.node_recorded_ms && trigger.node_recorded_ms <= release.node_recorded_ms
    && release.node_recorded_ms <= fence.frozenAtNodeMs && fence.frozenAtNodeMs < arm.node_deadline_ms,
    "literal witness fence must freeze within the original arm observation budget; deadline equality refuses");
  deepStrictEqual(fence.trigger, natural, "unchanged replay consumes the same actual one-shot trigger");
  deepStrictEqual(fence.controls.slice(0, release.active_put_ack.bulk_history.length), release.active_put_ack.bulk_history,
    "unchanged replay literally extends complete public control history captured before release");
}

export interface StagingValidationInput { readonly supplement: Supplement; readonly records: { readonly manifest: Manifest; readonly arm: StageRecord<"arm">; readonly entered: StageRecord<"entered">;
  readonly trigger: StageRecord<"trigger">; readonly release: StageRecord<"release">; readonly terminal: StageRecord<"terminal"> };
  readonly refs: { readonly manifest: FileRef; readonly arm: FileRef; readonly entered: FileRef; readonly trigger: FileRef; readonly release: FileRef; readonly terminal: FileRef };
  readonly parkedPrefix: Buffer; readonly workerSourceBytes: Buffer; readonly workerHelperBytes: Buffer; readonly actorReceipt: ActorReceipt; readonly actorReceiptRef: FileRef;
  readonly runningBytes: Buffer; readonly inputs: NaturalFairnessInputs; readonly trigger: NaturalTrigger;
  readonly finalInventory?: readonly ActorReceipt["process"][] }
export type StagingProvenanceInput = Omit<StagingValidationInput, "supplement">;
export function validateStagingProvenance(input: StagingProvenanceInput) {
  const { records: r, refs } = input;
  const s = { candidate: r.arm.candidate, campaign_nonce: r.arm.campaign_nonce };
  const identity = { candidate: s.candidate, campaign_nonce: s.campaign_nonce, manifest: refs.manifest };
  for (const phase of ["arm", "entered", "trigger", "release", "terminal"] as const) validateRecord(r[phase], phase, identity); const arm = r.arm.body, entered = r.entered.body, trigger = r.trigger.body, release = r.release.body, terminal = r.terminal.body;
  deepStrictEqual(r.arm.actor, r.trigger.actor); deepStrictEqual(r.arm.actor, r.release.actor); deepStrictEqual(r.entered.actor, r.terminal.actor);
  strictEqual(r.arm.actor.uid, r.entered.actor.uid); strictEqual(r.arm.actor.boot_id, r.entered.actor.boot_id);
  const header = strictJson(input.parkedPrefix.subarray(0, input.parkedPrefix.indexOf(10))) as { worker_pid: number; data_dir: string; source_count: number; source_digest: string };
  strictEqual(header.worker_pid, r.entered.actor.pid); strictEqual(header.data_dir, input.actorReceipt.store);
  validateManifest(r.manifest, arm, refs.manifest, s.candidate, s.campaign_nonce); deepStrictEqual(entered.arm, refs.arm); deepStrictEqual(trigger.arm, refs.arm); deepStrictEqual(trigger.entered, refs.entered); deepStrictEqual(release.trigger, refs.trigger);
  validateTrigger(trigger, entered, arm, r.manifest, input.parkedPrefix, release.active_put_ack.bulk_history.filter(row => row.completedAtNodeMs! <= trigger.node_recorded_ms)); validateRelease(release, trigger, arm);
  strictEqual(terminal.outcome, "RELEASED"); strictEqual(terminal.failure, null); strictEqual(terminal.abort, null); deepStrictEqual(terminal.entered, refs.entered); deepStrictEqual(terminal.trigger, refs.trigger); deepStrictEqual(terminal.release, refs.release);
  deepStrictEqual(terminal.scheduler_at_park, entered.scheduler_after); deepStrictEqual(terminal.scheduler_at_exit, entered.scheduler_after); strictEqual(terminal.producer_bytes_at_park, entered.producer_prefix.bytes); strictEqual(terminal.producer_bytes_at_exit, entered.producer_prefix.bytes);
  validateRef(entered.worker_source_pins, "worker-turns.sources.json"); deepStrictEqual(entered.worker_source_pins, reference("worker-turns.sources.json", input.workerSourceBytes));
  const inventory = strictJson(input.workerSourceBytes) as Record<string, string>; match(inventory["tests/support/entry_filter_staging.py"], /^[a-f0-9]{64}$/);
  const sortedInventory = Object.fromEntries(Object.entries(inventory).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  strictEqual(Object.keys(sortedInventory).length, header.source_count); strictEqual(sha(JSON.stringify(sortedInventory)), header.source_digest);
  strictEqual(sha(input.workerHelperBytes), inventory["tests/support/entry_filter_staging.py"]);
  const a = input.actorReceipt; fields(a, ["schema", "candidate", "campaign_nonce", "actor", "entered", "process", "trace_worker_pid", "store", "phase_running", "observed_utc"], "independent actor receipt");
  strictEqual(a.schema, "entry-filter-staging-actor-receipt-v1"); strictEqual(a.candidate, s.candidate); strictEqual(a.campaign_nonce, s.campaign_nonce); deepStrictEqual(a.actor, r.entered.actor); deepStrictEqual(a.entered, refs.entered); strictEqual(a.trace_worker_pid, a.actor.pid);
  for (const key of ["pid", "ppid", "session", "uid", "start_ticks", "command_sha256"] as const) strictEqual(a.process[key], a.actor[key]);
  deepStrictEqual(a.phase_running, reference("running.json", input.runningBytes));
  const running = strictJson(input.runningBytes) as { process_start_boundary: { uid: number; start_ticks: number }; known_campaign_processes?: ActorReceipt["process"][] };
  strictEqual(running.process_start_boundary.uid, a.actor.uid); ok(a.actor.start_ticks >= running.process_start_boundary.start_ticks);
  if (input.finalInventory) ok(input.finalInventory.some(value => JSON.stringify(value) === JSON.stringify(a.process)), "whole closed birth inventory includes independently captured worker");
  strictEqual(input.inputs.bulkProjectId, arm.cohort_project_id); deepStrictEqual(input.inputs.bulkSources, r.manifest.entries); strictEqual(input.inputs.activeProjectId, arm.active_project_id); deepStrictEqual(input.inputs.activeSource, release.new_active_source);
  validateStagingInputJoin(arm, trigger, release, input.inputs, input.trigger);
  return { candidate: s.candidate, mode: STAGING_MODE, anchor: entered.anchor_live_record.record, unboundMembers: trigger.prospective_unbound_members.map(stamp), authority: entered.owner_generation_coverage,
    activeAuthority: { project_id: arm.active_project_id, consumer_id: raw<PropertyAggregate>(release.active_put_ack.record.responseBody!).consumer_id!,
      sequence: raw<PropertyAggregate>(release.active_put_ack.record.responseBody!).sequence!, source: stamp(release.new_active_source), descriptor_ids: [...arm.descriptor_ids] } };
}
export function validateStagingSupplement(input: StagingValidationInput) {
  const s = input.supplement;
  fields(s, ["schema", "mode", "candidate", "campaign_nonce", "manifest", "arm", "entered", "trigger", "release", "terminal", "abort", "stage_actor_receipt", "proof_anchor", "proof_unbound_member"], "staging supplement");
  strictEqual(s.schema, "entry-filter-first-bulk-turn-staging-v1"); strictEqual(s.mode, STAGING_MODE); strictEqual(s.abort, null);
  const validated = validateStagingProvenance(input); strictEqual(s.candidate, validated.candidate); strictEqual(s.campaign_nonce, input.records.arm.campaign_nonce);
  for (const phase of ["manifest", "arm", "entered", "trigger", "release", "terminal"] as const) deepStrictEqual(s[phase], input.refs[phase]);
  deepStrictEqual(s.stage_actor_receipt, input.actorReceiptRef); strictEqual(s.proof_anchor, validated.anchor);
  ok(validated.unboundMembers.some(value => stampKey(value) === stampKey(s.proof_unbound_member)), "actual B belongs to prospective unbound24");
  return { ...validated, unboundMember: s.proof_unbound_member };

}

/** Call before accepting native evidence and before postclosure order replay.
 * An analysis I/O budget never replaces this original experimental deadline. */
export function validateStagingFence(input: StagingProvenanceInput, fence: NaturalProgressFence, frozenPrefix: Uint8Array) {
  const provenance = validateStagingProvenance(input);
  const arm = input.records.arm.body, trigger = input.records.trigger.body, release = input.records.release.body;
  validateStagingFenceWindow(arm, trigger, release, input.trigger, fence);
  const bytes = Buffer.from(frozenPrefix); strictEqual(bytes.length, fence.bytes); strictEqual(sha(bytes), fence.sha256);
  const rows = traceRecords(bytes, true).records; strictEqual(rows.at(-1)?.record, fence.lastRecord);
  const selected = provenance.activeAuthority, expected = stampKey(selected.source);
  const owners = rows.flatMap(row => row.event === "active_owners" ? row.owners ?? [] : []).filter(owner => owner.project_id === selected.project_id
    && owner.id === selected.consumer_id && owner.sequence === selected.sequence && stampKey(owner.source) === expected);
  ok(owners.length, "selected genuine changed-source ACK has actual producer active-owner authority");
  const generation = owners[0].generation; integer(generation); ok(generation > 0); ok(owners.every(owner => owner.generation === generation), "one actual active generation");
  const app = history(release.active_put_ack.app_history, arm.active_project_id, release.node_recorded_ms, true);
  strictEqual(generation, app.generation, "active generation derives from complete accepted transitions, never sequence identity");
  const selectedTargets = rows.flatMap(row => [...(row.target ? [row.target] : []), ...(row.admitted ?? [])]).filter(target => target.active
    && target.project_id === selected.project_id && stampKey(target.source) === expected);
  ok(selectedTargets.length, "actual selected-source admission/publication target");
  for (const target of selectedTargets) {
    const consumer = target.consumers.find(owner => owner.id === selected.consumer_id && owner.generation === generation);
    ok(consumer, "selected active owner/G belongs to every actual selected-source producer target");
    deepStrictEqual([...consumer.descriptor_ids].sort(), [...selected.descriptor_ids].sort(), "actual active effective descriptor coverage");
  }
  ok(rows.some(row => row.event === "bind_return" && row.input_hash === input.inputs.activeInputHash && row.target?.active
    && row.target.project_id === selected.project_id && stampKey(row.target.source) === expected), "actual selected-source publication identity");
  // This joins identity/coverage only. The unchanged replay exclusively checks
  // productive order, priority bounds, completion and the two bulk witnesses.
  return { ...provenance, activeProducerGeneration: generation };
}

/** Field-specific fixed namespaces only. Producer prefix reads intentionally
 * tolerate later append growth, while comparing both literal prefix reads. */
export function readPinnedExternal(path: string, expected: FileRef, prefix = false): Buffer {
  ok(isAbsolute(path) && resolve(path) === path); let cursor = path;
  for (;;) { ok(!fs.lstatSync(cursor).isSymbolicLink()); const parent = resolve(cursor, ".."); if (parent === cursor) break; cursor = parent; }
  const fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const before = fs.fstatSync(fd); ok(before.isFile()); strictEqual(before.uid, process.getuid!()); strictEqual(before.nlink, 1);
    integer(expected.bytes); ok(expected.bytes > 0 && expected.bytes <= 128 * 1024 * 1024); ok(prefix ? before.size >= expected.bytes : before.size === expected.bytes);
    const a = Buffer.alloc(expected.bytes), b = Buffer.alloc(expected.bytes); strictEqual(fs.readSync(fd, a, 0, a.length, 0), a.length); strictEqual(fs.readSync(fd, b, 0, b.length, 0), b.length); deepStrictEqual(a, b); strictEqual(sha(a), expected.sha256);
    const after = fs.fstatSync(fd), current = fs.lstatSync(path); deepStrictEqual([before.dev, before.ino, before.uid, 1], [after.dev, after.ino, after.uid, after.nlink]); deepStrictEqual([after.dev, after.ino, after.uid, after.nlink], [current.dev, current.ino, current.uid, current.nlink]);
    if (prefix) ok(after.size >= before.size); else deepStrictEqual([before.size, before.mtimeMs, before.ctimeMs], [after.size, after.mtimeMs, after.ctimeMs]);
    return a;
  } finally { fs.closeSync(fd); }
}

export async function readStageActorReceipt(path: string, budget: StageDeadline): Promise<{ bytes: Buffer; ref: FileRef }> {
  ok(isAbsolute(path) && resolve(path) === path); strictEqual(resolve(dirname(path), "stage-actor-receipt.json"), path);
  for (;;) {
    budget.guard(); let cursor = dirname(path);
    for (;;) { ok(!fs.lstatSync(cursor).isSymbolicLink()); const parent = resolve(cursor, ".."); if (parent === cursor) break; cursor = parent; }
    let state: fs.Stats;
    try { state = fs.lstatSync(path); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; await budget.next(); continue; }
    ok(state.isFile()); strictEqual(state.uid, process.getuid!()); ok(state.size > 0 && state.size <= 1_048_576);
    if (state.nlink !== 1) {
      const aliases = publicationAliases(dirname(path), "stage-actor-receipt.json", state);
      if (aliases !== null) deepStrictEqual(aliases, [".publish-stage-actor-receipt.json", "stage-actor-receipt.json"].sort());
      await budget.next(); continue;
    }
    const fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
      const before = fs.fstatSync(fd); deepStrictEqual([before.dev, before.ino, before.size, before.nlink], [state.dev, state.ino, state.size, 1]);
      const body = Buffer.alloc(before.size); strictEqual(fs.readSync(fd, body, 0, body.length, 0), body.length);
      const after = fs.fstatSync(fd); deepStrictEqual([before.dev, before.ino, before.size, before.mtimeMs, before.ctimeMs, before.nlink], [after.dev, after.ino, after.size, after.mtimeMs, after.ctimeMs, after.nlink]);
      const ref = reference("stage-actor-receipt.json", body); return { bytes: readPinnedExternal(path, ref), ref };
    } finally { fs.closeSync(fd); }
  }
}

export async function loadStagingProvenance(store: string, inputs: NaturalFairnessInputs, naturalTrigger: NaturalTrigger,
  budget: StageDeadline, finalInventory?: readonly ActorReceipt["process"][]): Promise<StagingProvenanceInput> {
  const directory = new StageDirectory(store);
  try {
    const manifest = await directory.read<Manifest>("cohort-manifest.json", budget); ok(manifest);
    const arm = await directory.read<StageRecord<"arm">>("arm.json", budget), entered = await directory.read<StageRecord<"entered">>("entered.json", budget),
      trigger = await directory.read<StageRecord<"trigger">>("trigger.json", budget), release = await directory.read<StageRecord<"release">>("release.json", budget), terminal = await directory.read<StageRecord<"terminal">>("terminal.json", budget);
    ok(arm && entered && trigger && release && terminal); strictEqual(await directory.read("abort.json", budget, true), null);
    const receiptPath = resolve(store, "../native/stage-actor-receipt.json");
    const capturedReceipt = await readStageActorReceipt(receiptPath, budget), receiptRef = capturedReceipt.ref;
    const receipt = strictJson(capturedReceipt.bytes) as ActorReceipt;
    validateRef(receipt.phase_running, "running.json"); const runningBytes = readPinnedExternal(resolve(store, "../native/running.json"), receipt.phase_running);
    const e = entered.value.body; validateRef(e.producer_prefix, "worker-turns.jsonl"); validateRef(e.worker_source_pins, "worker-turns.sources.json");
    const parkedPrefix = readPinnedExternal(resolve(store, "qualification/worker-turns.jsonl"), e.producer_prefix, true), workerSourceBytes = readPinnedExternal(resolve(store, "qualification/worker-turns.sources.json"), e.worker_source_pins);
    const workerInventory = strictJson(workerSourceBytes) as Record<string, string>, helperPath = resolve("tests/support/entry_filter_staging.py");
    const helperStat = fs.lstatSync(helperPath); ok(helperStat.isFile() && helperStat.size <= 2_097_152);
    const workerHelperBytes = readPinnedExternal(helperPath, { filename: "entry_filter_staging.py", bytes: helperStat.size, sha256: workerInventory["tests/support/entry_filter_staging.py"] });
    const result: StagingProvenanceInput = { records: { manifest: manifest.value, arm: arm.value, entered: entered.value, trigger: trigger.value, release: release.value, terminal: terminal.value },
      refs: { manifest: manifest.ref, arm: arm.ref, entered: entered.ref, trigger: trigger.ref, release: release.ref, terminal: terminal.ref }, parkedPrefix, workerSourceBytes, workerHelperBytes, actorReceipt: receipt, actorReceiptRef: receiptRef,
      runningBytes, inputs, trigger: naturalTrigger, ...(finalInventory ? { finalInventory } : {}) };
    validateStagingProvenance(result); budget.guard(); return result;
  } finally { directory.close(); }
}

/** Called only after the unchanged actual natural proof, for the final B/A/G
 * relation; all phase/provenance checks run before that unchanged replay. */
export function validateStagingProof(validation: ReturnType<typeof validateStagingSupplement>, proof: {
  readonly activeOwner: { readonly id: string; readonly project_id: string; readonly sequence: number; readonly source: Stamp };
  readonly pendingAtActive: { readonly witness: { readonly earlierLiveRecord: number; readonly generation: number; readonly source: Stamp;
    readonly waveAnchor: { readonly record: number; readonly projectId: string; readonly consumerId: string; readonly generation: number; readonly source: Stamp } } } }) {
  strictEqual(proof.activeOwner.id, validation.activeAuthority.consumer_id); strictEqual(proof.activeOwner.project_id, validation.activeAuthority.project_id);
  strictEqual(proof.activeOwner.sequence, validation.activeAuthority.sequence); deepStrictEqual(proof.activeOwner.source, validation.activeAuthority.source);
  const witness = proof.pendingAtActive.witness; strictEqual(witness.earlierLiveRecord, validation.anchor); strictEqual(witness.waveAnchor.record, validation.anchor);
  strictEqual(witness.generation, validation.authority.generation); strictEqual(witness.waveAnchor.generation, validation.authority.generation);
  strictEqual(witness.waveAnchor.consumerId, validation.authority.consumer_id); strictEqual(witness.waveAnchor.projectId, validation.authority.project_id);
  deepStrictEqual(witness.source, validation.unboundMember); return validation;
}

export async function loadStagingValidation(store: string, supplement: Supplement, inputs: NaturalFairnessInputs, naturalTrigger: NaturalTrigger,
  budget: StageDeadline, finalInventory?: readonly ActorReceipt["process"][]): Promise<StagingValidationInput> {
  const provenance = await loadStagingProvenance(store, inputs, naturalTrigger, budget, finalInventory);
  const result = { ...provenance, supplement }; validateStagingSupplement(result); return result;
}

export async function firstControlledPendingAck(bulk: { snapshot(): ControlRecord[]; drain(): Promise<void> }, budget: StageDeadline): Promise<ControlRecord> {
  for (;;) { budget.guard(); await budget.bound(bulk.drain()); const rows = bulk.snapshot();
    const failed = rows.find(row => row.error); ok(!failed, `bulk transport failed: ${failed?.error}`);
    const pending = rows.filter(row => row.method === "PUT" && row.status === 200 && row.responseBody !== null && raw<PropertyAggregate>(row.responseBody).entries.some(value => value.status === "pending"))
      .sort((a, b) => a.completedAtNodeMs! - b.completedAtNodeMs! || a.id - b.id)[0];
    if (pending) return structuredClone(pending); await budget.next(); }
}
