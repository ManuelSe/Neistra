import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { CONTENT_BYTE_LIMIT, CONTENT_RECORD_LIMIT, foregroundPruneWitness, isPinnedCapacityFailure,
  isUnpressuredPrune } from "../../../../tests/qualification/entry-filters/cacheWitness";
import type { CacheSample, TraceRecord } from "../../../../tests/qualification/entry-filters/foreignPins";

type Mutable<T> = { -readonly [Key in keyof T]: T[Key] };

function fixture() {
  const source = { entry_id: "entry", source_artifact_id: "current", instance_id: "ligand", atom_ids: [1, 2] };
  const scope = { projectId: "project", consumerId: "foreground", sources: [source], minimumLoaded: 500 };
  const target = { project_id: scope.projectId, active: false, source_key: "b".repeat(64),
    source: { entry_id: source.entry_id, source_artifact_id: source.source_artifact_id,
      instance_id: source.instance_id, atom_count: source.atom_ids.length,
      membership_sha256: createHash("sha256").update(JSON.stringify(source.atom_ids)).digest("hex") },
    consumers: [{ id: scope.consumerId, generation: 1 }] };
  const sample: Mutable<CacheSample> & TraceRecord = { event: "cache_observation", record: 3, turn: 7,
    operation: "prune", scope: "worker_process_sample_precommit", schema: "complete", outcome: "returned", exception: null,
    content_record_limit: CONTENT_RECORD_LIMIT, content_byte_limit: CONTENT_BYTE_LIMIT,
    loaded_before_count: 500, loaded_before_bytes: 5000,
    planned_remaining_excluding_replacement_and_victims_count: 500, observed_planned_remaining_bytes: 5000,
    selected_uncommitted_victims_count: 0, selected_uncommitted_victims_bytes: 0,
    required_bytes: 100, replacement_input_hash: "a".repeat(64), pin_lookup: "not_observed",
    actual_pin_count: null, loaded_pinned_count: null, loaded_pinned_observed_bytes: null };
  const live = { event: "target_live", record: 1, turn: 7, phase: "execution_or_publication", live: true, target: structuredClone(target) };
  const binding = { event: "bind_return", record: 2, turn: 7, input_hash: sample.replacement_input_hash, target: structuredClone(target) };
  const end = { event: "turn_end", record: 4, turn: 7, worked: true };
  const records: TraceRecord[] = [live, binding, sample, end];
  return { sample, scope, live, binding, end, records };
}

describe("below-capacity foreign ownership witness", () => {
  it("joins actual sample, source, issued owner, generation, hash and completed turn", () => {
    const f = fixture();
    expect(isUnpressuredPrune(f.sample, 500)).toBe(true);
    const witness = foregroundPruneWitness(f.sample, f.records, f.scope);
    expect(witness).toEqual({ sample: f.sample, live: f.live, binding: f.binding, completedTurn: f.end });
    expect(witness?.sample).toBe(f.sample);
  });

  it("uses retained rows excluding replacement at exact count and byte boundaries", () => {
    const f = fixture();
    f.sample.loaded_before_count = CONTENT_RECORD_LIMIT;
    f.sample.planned_remaining_excluding_replacement_and_victims_count = CONTENT_RECORD_LIMIT - 1;
    f.sample.loaded_before_bytes = CONTENT_BYTE_LIMIT;
    f.sample.observed_planned_remaining_bytes = CONTENT_BYTE_LIMIT - f.sample.required_bytes!;
    expect(isUnpressuredPrune(f.sample, 500)).toBe(true);
    f.sample.observed_planned_remaining_bytes++;
    expect(isUnpressuredPrune(f.sample, 500)).toBe(false);
  });

  const badSamples: [string, Partial<CacheSample>][] = [
    ["observed pins", { pin_lookup: "observed" }], ["zero instead of unobserved", { loaded_pinned_count: 0 }],
    ["missing unobserved count", { actual_pin_count: undefined }], ["zero unobserved bytes", { loaded_pinned_observed_bytes: 0 }],
    ["raised lookup", { outcome: "raised", exception: "RuntimeError", schema: "partial_exception" }],
    ["partial sample", { schema: "partial_exception" }], ["wrong scope", { scope: "global_peak" }],
    ["selected victim", { selected_uncommitted_victims_count: 1 }], ["selected bytes", { selected_uncommitted_victims_bytes: 1 }],
    ["not enough loaded foreign rows", { loaded_before_count: 499 }], ["missing loaded bytes", { loaded_before_bytes: undefined }],
    ["inconsistent loaded bytes", { loaded_before_bytes: 4999 }],
    ["record pressure", { loaded_before_count: CONTENT_RECORD_LIMIT, planned_remaining_excluding_replacement_and_victims_count: CONTENT_RECORD_LIMIT }],
    ["zero publication bytes", { required_bytes: 0 }], ["nonfinite bytes", { required_bytes: Infinity }],
    ["different bound", { content_record_limit: 1024 }], ["missing bound", { content_byte_limit: undefined }],
    ["missing report hash", { replacement_input_hash: null }], ["unqualified hash", { replacement_input_hash: "A".repeat(64) }],
  ];
  it.each(badSamples)("rejects %s", (_label, patch) => {
    const f = fixture(); Object.assign(f.sample, patch);
    expect(isUnpressuredPrune(f.sample, 500)).toBe(false);
    expect(foregroundPruneWitness(f.sample, f.records, f.scope)).toBeNull();
  });

  const badJoins: [string, (f: ReturnType<typeof fixture>) => void][] = [
    ["failed turn", f => { f.end.worked = false; }], ["absent turn completion", f => { f.records.pop(); }],
    ["different turn", f => { f.binding.turn = 8; }], ["completion before sample", f => { f.end.record = 2; }],
    ["binding after sample", f => { f.binding.record = 4; }], ["different report", f => { f.binding.input_hash = "c".repeat(64); }],
    ["not a live target", f => { f.live.live = false; }], ["materialization only", f => { f.live.phase = "materialize"; }],
    ["another project", f => { f.binding.target.project_id = "other"; }],
    ["active-ligand target", f => { f.binding.target.active = true; }],
    ["another owner", f => { f.binding.target.consumers[0].id = "other"; }],
    ["changed owner generation", f => { f.binding.target.consumers[0].generation = 2; }],
    ["changed source key", f => { f.binding.target.source_key = "c".repeat(64); }],
    ["another artifact", f => { f.binding.target.source.source_artifact_id = "other"; }],
    ["another instance", f => { f.binding.target.source.instance_id = "other"; }],
    ["different atom count", f => { f.binding.target.source.atom_count = 3; }],
    ["different same-size membership", f => { f.binding.target.source.membership_sha256 = "d".repeat(64); }],
    ["unbound sample object", f => { f.records[2] = { ...f.sample }; }],
    ["unbound sample record", f => { f.records[2] = { ...f.sample, event: "something_else" }; }],
    ["unobserved turn", f => { f.sample.turn = null; }],
  ];
  it.each(badJoins)("rejects %s", (_label, corrupt) => {
    const f = fixture(); corrupt(f);
    expect(foregroundPruneWitness(f.sample, f.records, f.scope)).toBeNull();
  });

  it("cannot join different issued sources through an accidentally equal key", () => {
    const f = fixture();
    f.scope.sources.push({ ...f.scope.sources[0], entry_id: "other" });
    f.live.target.source.entry_id = "other";
    expect(foregroundPruneWitness(f.sample, f.records, f.scope)).toBeNull();
  });
});

function pressure(): Mutable<CacheSample> {
  return { ...fixture().sample, schema: "partial_exception", outcome: "raised", exception: "PropertyCacheError",
    pin_lookup: "observed", loaded_before_count: CONTENT_RECORD_LIMIT, actual_pin_count: CONTENT_RECORD_LIMIT,
    planned_remaining_excluding_replacement_and_victims_count: CONTENT_RECORD_LIMIT,
    loaded_pinned_count: CONTENT_RECORD_LIMIT, loaded_pinned_observed_bytes: 10000 };
}

describe("actual full-capacity pin evidence", () => {
  it("requires all2048 loaded pins and permits additional pins absent from loaded rows", () => {
    const sample = pressure(); expect(isPinnedCapacityFailure(sample)).toBe(true);
    sample.actual_pin_count = CONTENT_RECORD_LIMIT + 1;
    expect(isPinnedCapacityFailure(sample)).toBe(true);
  });
  const corruptions: [string, Partial<CacheSample>][] = [
    ["unobserved", { pin_lookup: "not_observed" }], ["null actual pins", { actual_pin_count: null }],
    ["null loaded pins", { loaded_pinned_count: null }], ["missing loaded pins", { loaded_pinned_count: undefined }],
    ["null observed bytes", { loaded_pinned_observed_bytes: null }], ["zero observed bytes", { loaded_pinned_observed_bytes: 0 }],
    ["fewer loaded pins", { loaded_pinned_count: CONTENT_RECORD_LIMIT - 1 }],
    ["inconsistent actual pins", { actual_pin_count: CONTENT_RECORD_LIMIT - 1 }],
    ["nonfinite count", { actual_pin_count: Infinity }], ["not full", { loaded_before_count: CONTENT_RECORD_LIMIT - 1 }],
    ["eligible victim selected", { selected_uncommitted_victims_count: 1 }], ["victim bytes selected", { selected_uncommitted_victims_bytes: 1 }],
    ["different error", { exception: "RuntimeError" }], ["normal return", { outcome: "returned" }],
    ["incomplete capture", { schema: "incomplete" }], ["wrong operation", { operation: "publish" }],
    ["wrong scope", { scope: "global_peak" }], ["different byte limit", { content_byte_limit: 1 }],
    ["zero request", { required_bytes: 0 }], ["no report hash", { replacement_input_hash: null }],
    ["replacement freed a record", { planned_remaining_excluding_replacement_and_victims_count: CONTENT_RECORD_LIMIT - 1 }],
    ["byte pressure", { observed_planned_remaining_bytes: CONTENT_BYTE_LIMIT }],
  ];
  it.each(corruptions)("rejects %s", (_label, patch) => {
    expect(isPinnedCapacityFailure({ ...pressure(), ...patch })).toBe(false);
  });
});
