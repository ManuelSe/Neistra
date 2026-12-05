import { createHash } from "node:crypto";
import type { PropertySource } from "../../../apps/web/src/ligandProperties/types";
import type { CacheSample, TraceRecord } from "./foreignPins";

export const CONTENT_RECORD_LIMIT = 2048;
export const CONTENT_BYTE_LIMIT = 16 * 1024 * 1024;
const hash = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

/** Below-capacity observation is evidence of a completed prune, not computed pins. */
export function isUnpressuredPrune(sample: CacheSample, minimumLoaded: number): boolean {
  const retained = sample.planned_remaining_excluding_replacement_and_victims_count;
  const bytes = sample.observed_planned_remaining_bytes, required = sample.required_bytes;
  return count(minimumLoaded) && sample.operation === "prune" && sample.scope === "worker_process_sample_precommit"
    && sample.schema === "complete" && sample.outcome === "returned" && sample.exception === null
    && sample.content_record_limit === CONTENT_RECORD_LIMIT && sample.content_byte_limit === CONTENT_BYTE_LIMIT
    && sample.pin_lookup === "not_observed" && sample.actual_pin_count === null
    && sample.loaded_pinned_count === null && sample.loaded_pinned_observed_bytes === null
    && sample.selected_uncommitted_victims_count === 0 && sample.selected_uncommitted_victims_bytes === 0
    && count(sample.loaded_before_count) && sample.loaded_before_count >= minimumLoaded
    && count(sample.loaded_before_bytes) && count(retained) && retained < CONTENT_RECORD_LIMIT
    && sample.loaded_before_count >= retained && sample.loaded_before_count - retained <= 1
    && count(bytes) && sample.loaded_before_bytes >= bytes
    && count(required) && required > 0 && bytes + required <= CONTENT_BYTE_LIMIT
    && hash(sample.replacement_input_hash);
}

/** Actual full-pressure pins remain mandatory; unobserved and null never qualify. */
export function isPinnedCapacityFailure(sample: CacheSample): boolean {
  return sample.operation === "prune" && sample.scope === "worker_process_sample_precommit"
    && sample.schema === "partial_exception" && sample.outcome === "raised" && sample.exception === "PropertyCacheError"
    && sample.content_record_limit === CONTENT_RECORD_LIMIT && sample.content_byte_limit === CONTENT_BYTE_LIMIT
    && sample.pin_lookup === "observed" && sample.loaded_before_count === CONTENT_RECORD_LIMIT
    && sample.planned_remaining_excluding_replacement_and_victims_count === CONTENT_RECORD_LIMIT
    && sample.loaded_pinned_count === CONTENT_RECORD_LIMIT
    && count(sample.actual_pin_count) && sample.actual_pin_count >= CONTENT_RECORD_LIMIT
    && count(sample.loaded_pinned_observed_bytes) && sample.loaded_pinned_observed_bytes > 0
    && sample.selected_uncommitted_victims_count === 0 && sample.selected_uncommitted_victims_bytes === 0
    && count(sample.required_bytes) && sample.required_bytes > 0
    && count(sample.observed_planned_remaining_bytes) && sample.observed_planned_remaining_bytes > 0
    && sample.observed_planned_remaining_bytes + sample.required_bytes <= CONTENT_BYTE_LIMIT
    && hash(sample.replacement_input_hash);
}

export interface ForegroundPruneScope {
  readonly projectId: string;
  readonly consumerId: string;
  readonly sources: readonly PropertySource[];
  readonly minimumLoaded: number;
}
export interface ForegroundPruneWitness {
  readonly sample: CacheSample;
  readonly live: TraceRecord;
  readonly binding: TraceRecord;
  readonly completedTurn: TraceRecord;
}

function matchingTarget(value: unknown, scope: ForegroundPruneScope): { sourceKey: string; generation: number; entryId: string } | null {
  if (!record(value) || value.project_id !== scope.projectId || value.active !== false
    || !hash(value.source_key) || !record(value.source) || !Array.isArray(value.consumers)) return null;
  const source = value.source;
  const expected = scope.sources.find(expected => expected.entry_id === source.entry_id);
  if (!expected || source.source_artifact_id !== expected.source_artifact_id || source.instance_id !== expected.instance_id
    || source.atom_count !== expected.atom_ids.length
    || source.membership_sha256 !== createHash("sha256").update(JSON.stringify(expected.atom_ids)).digest("hex")) return null;
  const owner = value.consumers.find(owner => record(owner) && owner.id === scope.consumerId && count(owner.generation));
  return record(owner) && count(owner.generation)
    ? { sourceKey: value.source_key, generation: owner.generation, entryId: expected.entry_id } : null;
}

/** Join the precise report hash and source to the issued foreground owner and
 * successful worker turn. These method observations remain precommit evidence;
 * the caller separately verifies complete current API reports and canonical state. */
export function foregroundPruneWitness(sample: CacheSample, records: readonly TraceRecord[],
  scope: ForegroundPruneScope): ForegroundPruneWitness | null {
  if (!isUnpressuredPrune(sample, scope.minimumLoaded) || !count(sample.turn) || sample.turn === 0
    || !count(sample.record) || sample.record === 0) return null;
  const retainedSample: unknown = records.find(row => row.record === sample.record && row.event === "cache_observation");
  if (retainedSample !== sample) return null;
  const sameTurn = records.filter(row => row.turn === sample.turn);
  const completedTurn = sameTurn.find(row => row.event === "turn_end" && row.worked === true && row.record > sample.record);
  if (!completedTurn) return null;
  for (const binding of sameTurn) {
    if (binding.event !== "bind_return" || binding.input_hash !== sample.replacement_input_hash || binding.record >= sample.record) continue;
    const bound = matchingTarget(binding.target, scope);
    if (!bound) continue;
    for (const live of sameTurn) {
      if (live.event !== "target_live" || live.live !== true || live.phase !== "execution_or_publication"
        || live.record >= binding.record) continue;
      const current = matchingTarget(live.target, scope);
      if (current && current.sourceKey === bound.sourceKey && current.generation === bound.generation && current.entryId === bound.entryId) {
        return { sample, live, binding, completedTurn };
      }
    }
  }
  return null;
}
