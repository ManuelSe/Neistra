import { deepStrictEqual, match, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import type { Page, Request } from "@playwright/test";
import type { PropertyAggregate, PropertyDemand, PropertySource } from "../../../apps/web/src/ligandProperties/types";
import type { FairnessInputs, Stamp, Target, TraceRecord, priorityWorkOrderProof } from "./activeFairness";

export interface NaturalFairnessInputs extends Omit<FairnessInputs, "accepted"> {
  readonly bulkProjectId: string;
  readonly bulkSources: readonly PropertySource[];
  readonly descriptorIds: readonly string[];
}
export interface ControlBody { readonly base64: string; readonly bytes: number; readonly sha256: string }
export interface ControlRecord {
  readonly id: number; readonly method: string; readonly url: string; readonly requestAtNodeMs: number;
  readonly requestBody: ControlBody;
  readonly status: number | null; readonly responseBody: ControlBody | null;
  readonly completedAtNodeMs: number | null; readonly error: string | null;
}
export interface NaturalTrigger {
  readonly firstPendingAckId: number; readonly inspectedAtNodeMs: number; readonly unsettledRows: number;
  readonly ordinarySubmittedAtNodeMs: number; readonly editInvokedAtNodeMs: number;
  readonly ordinarySubmissions: 1; readonly editInvocations: 1;
}
export interface NaturalProgressFence {
  readonly schema: "entry-filter-natural-work-order-v1";
  readonly bytes: number; readonly sha256: string; readonly lastRecord: number;
  readonly frozenAtNodeMs: number; readonly controls: readonly ControlRecord[]; readonly trigger: NaturalTrigger;
}
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const controlBody = (bytes: Uint8Array): ControlBody => ({ base64: Buffer.from(bytes).toString("base64"), bytes: bytes.byteLength, sha256: sha(bytes) });
const sourceStamp = (value: PropertySource): Stamp => ({ entry_id: value.entry_id, source_artifact_id: value.source_artifact_id,
  instance_id: value.instance_id, atom_count: value.atom_ids.length, membership_sha256: sha(Buffer.from(JSON.stringify(value.atom_ids))) });
const sourceKey = (value: Stamp) => JSON.stringify([value.entry_id, value.source_artifact_id, value.instance_id, value.atom_count, value.membership_sha256]);
const key = (values: readonly string[]) => JSON.stringify([...values].sort());
function fields(value: object, expected: readonly string[], label: string) {
  deepStrictEqual(Object.keys(value).sort(), [...expected].sort(), `${label}: closed fields`);
}
function finite(value: number, label: string) { ok(Number.isFinite(value) && value >= 0, label); }
function integer(value: number, label: string) { ok(Number.isSafeInteger(value) && value >= 0, label); }
function decode(body: ControlBody): Buffer {
  fields(body, ["base64", "bytes", "sha256"], "raw body");
  const bytes = Buffer.from(body.base64, "base64");
  strictEqual(bytes.toString("base64"), body.base64, "canonical lossless base64");
  strictEqual(bytes.byteLength, body.bytes, "raw body byte count"); strictEqual(sha(bytes), body.sha256, "raw body hash");
  return bytes;
}
function json<T>(body: ControlBody): T { return JSON.parse(decode(body).toString("utf8")) as T; }
function pending(row: ControlRecord): boolean {
  return row.method === "PUT" && row.status === 200 && row.responseBody !== null
    && json<PropertyAggregate>(row.responseBody).entries.some(entry => entry.status === "pending");
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") { for (const item of Object.values(value)) freeze(item); Object.freeze(value); }
  return value;
}
export function freezeNaturalFence(value: NaturalProgressFence): NaturalProgressFence { return freeze(structuredClone(value)); }

/** Passive observation only: never routes, holds, fulfills or changes a request.
 * The completion time follows response.body(), rather than response headers. */
export function observeNaturalControls(page: Page) {
  const records: ControlRecord[] = [], lookup = new Map<Request, number>(), tasks = new Set<Promise<void>>();
  let notify: (() => void) | null = null;
  page.on("request", request => {
    if (!/\/ligand-properties\/consumers(?:\/[^/]+)?$/.test(new URL(request.url()).pathname)) return;
    const row: ControlRecord = { id: records.length + 1, method: request.method(), url: request.url(), requestAtNodeMs: performance.now(),
      requestBody: controlBody(request.postDataBuffer() ?? Buffer.alloc(0)), status: null, responseBody: null, completedAtNodeMs: null, error: null };
    lookup.set(request, records.length); records.push(row);
  });
  page.on("response", response => {
    const index = lookup.get(response.request()); if (index === undefined) return;
    const task = (async () => {
      try {
        const body = await response.body();
        records[index] = { ...records[index], status: response.status(), responseBody: controlBody(body), completedAtNodeMs: performance.now() };
      } catch (error) { records[index] = { ...records[index], error: String(error) }; }
      notify?.();
    })();
    tasks.add(task); void task.then(() => tasks.delete(task));
  });
  page.on("requestfailed", request => {
    const index = lookup.get(request); if (index === undefined) return;
    records[index] = { ...records[index], error: request.failure()?.errorText ?? "request failed" }; notify?.();
  });
  return {
    snapshot: () => structuredClone(records),
    async drain() { while (tasks.size) await Promise.all([...tasks]); },
    async firstPendingAck(): Promise<ControlRecord> {
      for (;;) {
        const failed = records.find(row => row.error); if (failed) throw new Error(`Control request ${failed.id}: ${failed.error}`);
        const first = records.filter(pending).sort((a, b) => a.completedAtNodeMs! - b.completedAtNodeMs! || a.id - b.id)[0];
        if (first) return freeze(structuredClone(first));
        await new Promise<void>(resolve => { notify = resolve; }); notify = null;
      }
    },
  };
}

interface Wave { readonly generation: number; readonly sequence: number; readonly consumerId: string;
  readonly demand: PropertyDemand; readonly acknowledgement: ControlRecord }
/** Replay real service generation transitions, including sequence gaps and equal renewals. */
export function naturalAuthority(input: NaturalFairnessInputs, fence: NaturalProgressFence): readonly Wave[] {
  fields(fence, ["schema", "bytes", "sha256", "lastRecord", "frozenAtNodeMs", "controls", "trigger"], "natural fence");
  strictEqual(fence.schema, "entry-filter-natural-work-order-v1"); integer(fence.bytes, "prefix bytes"); ok(fence.bytes > 0);
  match(fence.sha256, /^[0-9a-f]{64}$/); integer(fence.lastRecord, "last record"); ok(fence.lastRecord > 0); finite(fence.frozenAtNodeMs, "fence Node time");
  const trigger = fence.trigger;
  fields(trigger, ["firstPendingAckId", "inspectedAtNodeMs", "unsettledRows", "ordinarySubmittedAtNodeMs", "editInvokedAtNodeMs", "ordinarySubmissions", "editInvocations"], "trigger");
  integer(trigger.firstPendingAckId, "trigger request"); integer(trigger.unsettledRows, "prospective unsettled rows"); ok(trigger.unsettledRows > 0, "prospective unsettled rows");
  strictEqual(trigger.ordinarySubmissions, 1); strictEqual(trigger.editInvocations, 1);
  for (const time of [trigger.inspectedAtNodeMs, trigger.ordinarySubmittedAtNodeMs, trigger.editInvokedAtNodeMs]) finite(time, "trigger Node time");
  ok(trigger.inspectedAtNodeMs <= trigger.ordinarySubmittedAtNodeMs && trigger.ordinarySubmittedAtNodeMs <= trigger.editInvokedAtNodeMs
    && trigger.editInvokedAtNodeMs <= fence.frozenAtNodeMs, "prospective one-shot trigger order");
  const controls = fence.controls;
  ok(controls.length > 1, "complete allocation and demand history");
  for (const [index, row] of controls.entries()) {
    fields(row, ["id", "method", "url", "requestAtNodeMs", "requestBody", "status", "responseBody", "completedAtNodeMs", "error"], "control record");
    strictEqual(row.id, index + 1, "complete request identity order"); finite(row.requestAtNodeMs, "request Node time");
    if (index) ok(row.requestAtNodeMs >= controls[index - 1].requestAtNodeMs, "request order");
    strictEqual(row.error, null, "control transport succeeded"); ok(row.responseBody && row.completedAtNodeMs !== null, "complete ACK required");
    decode(row.requestBody); decode(row.responseBody); finite(row.completedAtNodeMs, "full-body completion");
    ok(row.requestAtNodeMs <= row.completedAtNodeMs && row.completedAtNodeMs <= fence.frozenAtNodeMs, "ACK inside Node fence");
    strictEqual(row.status, 200, "successful genuine control ACK required");
  }
  const first = [...controls].filter(pending).sort((a, b) => a.completedAtNodeMs! - b.completedAtNodeMs! || a.id - b.id)[0];
  ok(first, "first genuine pending ACK"); strictEqual(first.id, trigger.firstPendingAckId, "first pending ACK, never a later chosen wave");
  ok(first.completedAtNodeMs! <= trigger.inspectedAtNodeMs, "inspection follows complete ACK");
  const knownSources = new Set(input.bulkSources.map(value => sourceKey(sourceStamp(value))));
  strictEqual(knownSources.size, input.bulkSources.length, "unambiguous bulk source inventory");
  let consumer: string | null = null, sequence = 0, generation = 0, released = false, previous: PropertyDemand | null = null;
  const waves: Wave[] = [];
  for (const row of controls) {
    const url = new URL(row.url), base = `/api/v1/projects/${input.bulkProjectId}/ligand-properties/consumers`;
    ok(url.pathname === base || url.pathname.startsWith(`${base}/`), "exact bulk project control path");
    if (row.method === "POST") {
      strictEqual(url.pathname, base); strictEqual(url.search, ""); strictEqual(consumer, null, "one allocated bulk owner"); strictEqual(row.requestBody.bytes, 0, "allocation has no input overlay");
      const ack = json<PropertyAggregate>(row.responseBody!); strictEqual(ack.project_id, input.bulkProjectId); strictEqual(ack.sequence, 0); deepStrictEqual(ack.entries, []);
      ok(ack.consumer_id, "issued allocation identity"); consumer = ack.consumer_id; continue;
    }
    ok(consumer, "allocation precedes owner mutation"); strictEqual(url.pathname, `${base}/${consumer}`, "exact allocated owner");
    if (row.method === "DELETE") {
      strictEqual(row.requestBody.bytes, 0); deepStrictEqual([...url.searchParams.keys()], ["sequence"], "exact release query"); const next = Number(url.searchParams.get("sequence"));
      integer(next, "release sequence"); ok(next > sequence || released && next === sequence, "release advances sequence");
      const ack = json<{ consumer_id: string; sequence: number; released: boolean }>(row.responseBody!);
      deepStrictEqual(ack, { consumer_id: consumer, sequence: next, released: true });
      if (next > sequence || !released) generation++; sequence = next; released = true; continue;
    }
    strictEqual(row.method, "PUT", "closed control method"); strictEqual(url.search, "", "no PUT query overlay");
    const demand = json<PropertyDemand>(row.requestBody);
    fields(demand, ["scope", "sequence", "active_entry_id", "entries", "descriptor_ids"], "bulk demand");
    strictEqual(demand.scope, "project_filter", "project filter scope");
    strictEqual(demand.active_entry_id, null, "bulk has no priority-only transition"); integer(demand.sequence, "demand sequence");
    ok(demand.sequence >= sequence && demand.sequence > 0, "nondecreasing demand sequence");
    deepStrictEqual(key(demand.descriptor_ids), key(input.descriptorIds), "effective full-registry coverage");
    ok(demand.entries.length > 0 && demand.entries.length <= 32, "unchanged 32-source wave");
    ok(demand.entries.reduce((sum, item) => sum + item.atom_ids.length, 0) <= 16_384, "unchanged atom budget");
    const members = demand.entries.map(item => sourceKey(sourceStamp(item)));
    strictEqual(new Set(members).size, members.length, "unique wave membership"); ok(members.every(member => knownSources.has(member)), "exact fixture sources");
    if (demand.sequence === sequence) { ok(!released && previous, "live renewal"); deepStrictEqual(demand, previous, "equal sequence is identical renewal"); }
    else generation++;
    const ack = json<PropertyAggregate>(row.responseBody!);
    strictEqual(ack.project_id, input.bulkProjectId); strictEqual(ack.consumer_id, consumer); strictEqual(ack.sequence, demand.sequence);
    deepStrictEqual(ack.entries.map(item => item.source), demand.entries, "ACK exact ordered source membership");
    waves.push({ generation, sequence: demand.sequence, consumerId: consumer, demand, acknowledgement: row });
    previous = demand; sequence = demand.sequence; released = false;
  }
  return waves;
}

/** API and producer serialize the same UTC instant with Z or +00:00.
 * Canonicalize exactly six fractional digits; never round through milliseconds. */
function utcMicrosecondKey(value: string | undefined): string {
  const parts = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/.exec(value ?? "");
  ok(parts, "ordinary creation requires a UTC microsecond timestamp");
  const whole = Date.parse(`${parts[1]}Z`);
  ok(Number.isFinite(whole), "ordinary creation requires a valid UTC timestamp");
  strictEqual(new Date(whole).toISOString().slice(0, 19), parts[1], "ordinary creation calendar fields");
  return `${parts[1]}.${(parts[2] ?? "").padEnd(6, "0")}Z`;
}

type PriorityProof = ReturnType<typeof priorityWorkOrderProof>;
export function naturalWorkOrderProof(records: readonly TraceRecord[], input: NaturalFairnessInputs, fence: NaturalProgressFence, priority: PriorityProof) {
  const waves = naturalAuthority(input, fence);
  strictEqual(records.at(-1)?.record, fence.lastRecord, "literal prefix boundary");
  ok(records.every(row => row.record <= fence.lastRecord), "post-fence producer evidence refused");
  const ownerId = waves[0].consumerId, byGeneration = new Map<number, Wave>();
  for (const wave of waves) {
    const existing = byGeneration.get(wave.generation);
    if (existing) deepStrictEqual(existing.demand, wave.demand, "generation has one immutable authority");
    else byGeneration.set(wave.generation, wave);
  }
  function authorized(target: Target): Wave | null {
    const owners = target.consumers.filter(owner => owner.id === ownerId);
    if (target.project_id === input.bulkProjectId) {
      strictEqual(target.consumers.length, 1, "one observed bulk owner matches complete public history");
      strictEqual(owners.length, 1, "unknown bulk producer owner refused");
    }
    if (!owners.length) return null;
    strictEqual(owners.length, 1, "unambiguous producer owner"); strictEqual(target.project_id, input.bulkProjectId, "producer bulk project");
    strictEqual(target.active, false); const owner = owners[0], wave = byGeneration.get(owner.generation);
    ok(wave, "producer generation has complete accepted wave ACK");
    strictEqual(key(owner.descriptor_ids), key(wave.demand.descriptor_ids), "producer effective coverage");
    ok(wave.demand.entries.some(value => sourceKey(sourceStamp(value)) === sourceKey(target.source)), "producer exact wave source");
    return wave;
  }
  // Inspect every occurrence, including failed live checks and materialize admissions.
  for (const row of records) for (const target of [...(row.target ? [row.target] : []), ...(row.admitted ?? [])]) authorized(target);
  for (const row of [priority.ordinary, priority.admission, priority.publication]) {
    ok(priority.completed.get(row.turn)?.worked && priority.completed.get(row.turn)!.record > row.record,
      "priority witness requires a subsequent successful turn completion inside prefix");
  }
  strictEqual(priority.ordinary.job?.project_id, input.activeProjectId, "ordinary job project");
  strictEqual(utcMicrosecondKey(priority.ordinary.job?.created_at), utcMicrosecondKey(input.ordinary.created_at), "actual submitted ordinary job creation");
  const completedBind = (row: TraceRecord) => row.event === "bind_return" && !!row.target && !!priority.completed.get(row.turn)?.worked
    && priority.completed.get(row.turn)!.record > row.record;
  const bulkBinds = records.filter(row => completedBind(row) && authorized(row.target!));
  for (const row of bulkBinds) {
    const generation = authorized(row.target!)!.generation;
    match(row.input_hash ?? "", /^[0-9a-f]{64}$/, "actual successful bulk input hash");
    ok(records.some(live => live.record < row.record && live.event === "target_live" && live.live === true && live.target
      && sourceKey(live.target.source) === sourceKey(row.target!.source)
      && authorized(live.target)?.generation === authorized(row.target!)!.generation), "independent live producer wave observation");
    ok(!records.some(live => live.record < row.record && live.event === "target_live" && live.live === true && live.target
      && (authorized(live.target)?.generation ?? 0) > generation), "successful binding cannot revive a superseded producer generation");
  }
  const interval = bulkBinds.flatMap(bind => {
    if (bind.record <= priority.seen.row.record) return [];
    const wave = authorized(bind.target!)!, member = sourceKey(bind.target!.source);
    // The earlier live observation anchors the whole accepted immutable wave.
    // That observed member may already be bound; a different member of the
    // same acknowledged wave can still require binding when active work arrives.
    // Inspect the complete fresh prefix, including other owners, for any earlier
    // successful binding of this particular later member.
    if (records.some(row => completedBind(row) && row.record < bind.record && sourceKey(row.target!.source) === member)) return [];
    const earlier = records.find(row => row.record < priority.seen.row.record && row.event === "target_live" && row.live === true && row.target
      && authorized(row.target)?.generation === wave.generation);
    if (!earlier) return [];
    const memberLive = records.find(row => row.record > priority.seen.row.record && row.record < bind.record
      && row.event === "target_live" && row.live === true && row.target && sourceKey(row.target.source) === member
      && authorized(row.target)?.generation === wave.generation);
    if (!memberLive) return [];
    const changed = records.some(row => row.record > earlier.record && row.record < bind.record
      && [...(row.target ? [row.target] : []), ...(row.admitted ?? [])].some(target => {
        const own = target.consumers.find(owner => owner.id === ownerId);
        return own && (own.generation !== wave.generation || row.event === "target_live" && row.live === false);
      }));
    if (changed) return [];
    return [{ earlierLiveRecord: earlier.record, activeObservedRecord: priority.seen.row.record, memberLiveRecord: memberLive.record,
      successfulBindRecord: bind.record, successfulTurnEndRecord: priority.completed.get(bind.turn)!.record,
      generation: wave.generation, sequence: wave.sequence, source: bind.target!.source,
      waveAnchor: { record: earlier.record, turn: earlier.turn, projectId: earlier.target!.project_id, consumerId: ownerId,
        generation: wave.generation, sequence: wave.sequence, source: earlier.target!.source,
        descriptorIds: [...earlier.target!.consumers.find(owner => owner.id === ownerId)!.descriptor_ids],
        acceptedControlId: wave.acknowledgement.id } }];
  });
  ok(interval.length, "source-bound pending-at-active interval requires a never-previously-bound member and later same-generation completed bind, without intervening revocation or generation change");
  const later = bulkBinds.filter(row => row.record > priority.publication.record && row.record > priority.ordinary.record);
  ok(later.length, "authorized bulk bind after both active publication and ordinary claim inside prefix");
  return { ordinaryClaimRecord: priority.ordinary.record, precedingProductiveTurns: priority.preceding.map(row => row.turn),
    activeOwner: priority.seen.owner, activeObservedRecord: priority.seen.row.record, activeAdmissionRecord: priority.admission.record,
    activePublicationRecord: priority.publication.record, interveningBulkTurns: priority.intervening.map(row => row.turn),
    pendingAtActive: { kind: "source-bound unbound-binding continuity reconstruction; not a literal simultaneous pending snapshot or CPU-work proof", witness: interval[0] },
    laterAuthorizedBindings: later.map(row => ({ record: row.record, successfulTurnEndRecord: priority.completed.get(row.turn)!.record,
      generation: authorized(row.target!)!.generation, sequence: authorized(row.target!)!.sequence, source: row.target!.source, inputHash: row.input_hash })),
    bulkConsumerId: ownerId, acceptedWaves: waves.map(wave => ({ generation: wave.generation, sequence: wave.sequence, controlId: wave.acknowledgement.id })),
    scope: "Two independent witnesses within literal frozen producer prefix; Node completion/trigger clocks remain separate from browser timing and producer ordering. No SQL, closure or private-store qualification." };
}
