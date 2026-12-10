import type { QueryClient } from "@tanstack/react-query";
import type { NormalizedStructure, StructureProjection } from "../api/types";
import { isCompleteProjection, structureQueryOptions } from "../structures/query";
import type { SelectionOperationCapture, SelectionOperationCompute, SelectionOperationSource } from "./operationSession";
import type { StructureMap } from "./selection";

export const SELECTION_LOAD_CONCURRENCY = 4;
type Progress = Parameters<SelectionOperationCompute>[2];
const retired = () => new DOMException("Selection operation retired.", "AbortError");
interface Waiter<T> {
  resolve: ((value: T) => void) | null;
  reject: ((error: unknown) => void) | null;
  signal: AbortSignal | null;
  abort: (() => void) | null;
}

function detach<T>(waiter: Waiter<T>): void {
  if (waiter.abort) waiter.signal?.removeEventListener("abort", waiter.abort);
  waiter.resolve = null; waiter.reject = null; waiter.signal = null; waiter.abort = null;
}

/** Local waiting lifetime only: the shared query promise always retains both handlers. */
function localWait<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const waiter: Waiter<T> = { resolve, reject, signal, abort: null };
    const abort = () => { const reject = waiter.reject; detach(waiter); reject?.(retired()); };
    waiter.abort = abort;
    void pending.then(value => { const resolve = waiter.resolve; detach(waiter); resolve?.(value); },
      error => { const reject = waiter.reject; detach(waiter); reject?.(error instanceof Error ? error : new Error("Structure loading failed.", { cause: error })); });
    if (signal.aborted) abort(); else signal.addEventListener("abort", abort, { once: true });
  });
}

function validateSource(source: SelectionOperationSource, projection: StructureProjection): NormalizedStructure {
  if (!isCompleteProjection(projection, source.entryId, source.artifactId)) throw new Error("A complete captured molecular source is unavailable.");
  // Inspect raw records before any molecular map/index can hide duplicate identities.
  const expected = new Set(source.atomIds);
  const actual = new Set<number>();
  for (const atom of projection.structure.atoms) {
    if (!Number.isSafeInteger(atom.id) || actual.has(atom.id) || !expected.has(atom.id)) throw new Error("The captured molecular atom identities do not match the complete source.");
    actual.add(atom.id);
  }
  if (actual.size !== expected.size) throw new Error("The captured molecular source is incomplete.");
  return projection.structure;
}

/** Four captured inputs at most; cancellation never cancels or removes shared queries. */
export async function loadOperationSources(
  client: QueryClient, capture: SelectionOperationCapture, signal: AbortSignal, progress: Progress,
): Promise<StructureMap> {
  signal.throwIfAborted();
  const entries = new Set<string>();
  for (const source of capture.sources) {
    const ids = new Set(source.atomIds);
    if (!source.entryId || !source.artifactId || entries.has(source.entryId) || ids.size !== source.atomIds.length
      || [...ids].some(id => !Number.isSafeInteger(id))) throw new Error("Captured molecular source identities are invalid.");
    entries.add(source.entryId);
  }
  const group = new AbortController();
  const abort = () => { group.abort(retired()); };
  signal.addEventListener("abort", abort, { once: true });
  const results = new Array<NormalizedStructure | undefined>(capture.sources.length);
  let next = 0, completed = 0;
  let failed = false, failure: unknown;
  const check = () => { if (signal.aborted || group.signal.aborted) throw retired(); };
  const report = () => { check(); if (!progress({ stage: "loading", completed, total: capture.sources.length })) throw retired(); check(); };
  const lane = async () => {
    try {
      while (!group.signal.aborted && next < capture.sources.length) {
        check();
        const index = next++, source = capture.sources[index];
        const pending = client.fetchQuery(structureQueryOptions(capture.projectId, source.entryId, source.artifactId));
        const projection = await localWait(pending, group.signal);
        check();
        results[index] = validateSource(source, projection);
        completed++;
        report();
      }
    } catch (error) {
      if (!failed) { failed = true; failure = error; group.abort(retired()); }
    }
  };
  try {
    report();
    await Promise.all(Array.from({ length: Math.min(SELECTION_LOAD_CONCURRENCY, capture.sources.length) }, lane));
    if (failed) throw failure;
    check();
    const ordered = new Map<string, NormalizedStructure>();
    for (let i = 0; i < capture.sources.length; i++) {
      const structure = results[i];
      if (!structure) throw new Error("The captured molecular sources are incomplete.");
      ordered.set(capture.sources[i].entryId, structure);
    }
    return ordered;
  } finally {
    signal.removeEventListener("abort", abort);
    group.abort(retired());
    results.length = 0;
  }
}
