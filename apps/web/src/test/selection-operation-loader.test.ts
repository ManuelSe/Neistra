import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { molecularApi } from "../api/client";
import type { StructureProjection } from "../api/types";
import { loadOperationSources, SELECTION_LOAD_CONCURRENCY } from "../selection/loadOperationSources";
import type { SelectionOperationCapture } from "../selection/operationSession";
import { structureQueryKey, structureQueryOptions } from "../structures/query";

const clients: QueryClient[] = [];
afterEach(() => { for (const client of clients.splice(0)) client.clear(); vi.restoreAllMocks(); });
const client = () => { const value = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }); clients.push(value); return value; };
function deferred<T>() { let resolve!: (value: T) => void, reject!: (reason: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function projection(id: string): StructureProjection {
  return { entry_id: id, artifact_id: `artifact-${id}`, hierarchy: { schema_version: 1, components: [], warnings: [] }, viewer: { format: "sdf", data: "synthetic" },
    structure: { schema_version: 1, title: "Declared identities", structure_type: "unknown", residues: [], chains: [], bonds: [], conformers: [], warnings: [],
      atoms: [0, 77].map(atomId => ({ id: atomId, name: "Declared", element: "C", coordinates: [0, 0, 0], residue_id: null,
        formal_charge: 0, source_index: atomId, alternate_location: null, occupancy: null, b_factor: null, inferred_fields: [] })) } };
}
function capture(ids = ["A"]): SelectionOperationCapture {
  return { projectId: "project", expectedRevision: 4, projectEpoch: 2, visit: 1, connection: 1, intent: 1, generation: 1,
    selection: { schema_version: 1, atoms: [], granularity: "atom", source: "inspector" }, scope: "project",
    request: { kind: "invert" }, sources: ids.map(entryId => ({ entryId, artifactId: `artifact-${entryId}`, atomIds: [0, 77] })) };
}
const progress = () => true;
const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

describe("captured selection source loading", () => {
  it("admits at most four unresolved inputs and returns every source in captured order", async () => {
    expect(SELECTION_LOAD_CONCURRENCY).toBe(4);
    const query = client(), ids = ["A", "B", "C", "D", "E", "F"], waits = new Map(ids.map(id => [id, deferred<StructureProjection>()]));
    const calls: string[] = [];
    vi.spyOn(molecularApi, "structure").mockImplementation((_project, id) => { calls.push(id); return waits.get(id)!.promise; });
    const loading = loadOperationSources(query, capture(ids), new AbortController().signal, progress);
    await tick(); expect(calls).toEqual(["A", "B", "C", "D"]);
    waits.get("D")!.resolve(projection("D")); await tick(); expect(calls).toEqual(["A", "B", "C", "D", "E"]);
    waits.get("C")!.resolve(projection("C")); await tick(); expect(calls).toEqual(["A", "B", "C", "D", "E", "F"]);
    for (const id of ["F", "B", "E", "A"]) waits.get(id)!.resolve(projection(id));
    const result = await loading; expect([...result.keys()]).toEqual(ids);
    expect([...result.values()].every(value => value.atoms.map(atom => atom.id).join() === "0,77")).toBe(true);
  });
  it("retirement preserves both an imperative shared waiter and an observing consumer", async () => {
    const query = client(), wait = deferred<StructureProjection>(); let transportSignal: AbortSignal | undefined;
    const read = vi.spyOn(molecularApi, "structure").mockImplementation((_project, _entry, _artifact, signal) => { transportSignal = signal; return wait.promise; });
    const options = structureQueryOptions("project", "A", "artifact-A");
    const imperative = query.fetchQuery(options);
    const observer = new QueryObserver(query, options); const observed: string[] = [];
    const unsubscribe = observer.subscribe(value => { if (value.data) observed.push(value.data.artifact_id); });
    try {
      const abort = new AbortController(), loading = loadOperationSources(query, capture(), abort.signal, progress);
      const rejected = expect(loading).rejects.toMatchObject({ name: "AbortError" });
      await tick(); expect(read).toHaveBeenCalledOnce(); abort.abort(); await rejected;
      expect(transportSignal?.aborted).toBe(false);
      const result = projection("A"); wait.resolve(result);
      expect(await imperative).toBe(result); await tick(); expect(observed).toContain("artifact-A");
      expect(query.getQueryData(options.queryKey)).toBe(result);
    } finally { unsubscribe(); }
  });
  it("joins an existing pending imperative query without starting a second read", async () => {
    const query = client(), wait = deferred<StructureProjection>();
    const read = vi.spyOn(molecularApi, "structure").mockReturnValue(wait.promise);
    const first = query.fetchQuery(structureQueryOptions("project", "A", "artifact-A"));
    const second = loadOperationSources(query, capture(), new AbortController().signal, progress);
    await tick(); expect(read).toHaveBeenCalledOnce(); wait.resolve(projection("A"));
    expect((await second).get("A")).toBe((await first).structure);
  });
  it("local cancellation also preserves an imperative consumer when no observer exists", async () => {
    const query = client(), wait = deferred<StructureProjection>(); let transportSignal: AbortSignal | undefined;
    vi.spyOn(molecularApi, "structure").mockImplementation((_project, _entry, _artifact, signal) => { transportSignal = signal; return wait.promise; });
    const imperative = query.fetchQuery(structureQueryOptions("project", "A", "artifact-A"));
    const abort = new AbortController(), local = loadOperationSources(query, capture(), abort.signal, progress);
    const rejected = expect(local).rejects.toMatchObject({ name: "AbortError" }); await tick(); abort.abort(); await rejected;
    expect(transportSignal?.aborted).toBe(false); wait.resolve(projection("A"));
    expect((await imperative).artifact_id).toBe("artifact-A");
  });
  it("uses complete immutable cache entries without transport and refreshes a coordinate seed", async () => {
    const query = client(), a = projection("A"), b = projection("B");
    query.setQueryData(structureQueryKey("project", "A", "artifact-A"), a);
    query.setQueryData(structureQueryKey("project", "B", "artifact-B"), { ...b, projection_state: "coordinate-seed" });
    const read = vi.spyOn(molecularApi, "structure").mockResolvedValue(b);
    const result = await loadOperationSources(query, capture(["A", "B"]), new AbortController().signal, progress);
    expect(read).toHaveBeenCalledExactlyOnceWith("project", "B", "artifact-B", expect.any(AbortSignal));
    expect([...result.keys()]).toEqual(["A", "B"]); expect(result.get("A")).toBe(a.structure); expect(result.get("B")).toBe(b.structure);
  });
  it("first middle failure stops admissions and settles local siblings while late shared outcomes remain handled", async () => {
    const query = client(), ids = ["A", "B", "C", "D", "E"], waits = new Map(ids.map(id => [id, deferred<StructureProjection>()]));
    const calls: string[] = [];
    vi.spyOn(molecularApi, "structure").mockImplementation((_project, id) => { calls.push(id); return waits.get(id)!.promise; });
    const loading = loadOperationSources(query, capture(ids), new AbortController().signal, progress);
    const rejected = expect(loading).rejects.toThrow("middle failed"); await tick();
    waits.get("B")!.reject(new Error("middle failed")); await rejected; expect(calls).toEqual(["A", "B", "C", "D"]);
    waits.get("A")!.resolve(projection("A")); waits.get("C")!.reject(new Error("late failure")); waits.get("D")!.resolve(projection("D"));
    await tick(); expect(query.getQueryData(structureQueryKey("project", "A", "artifact-A"))).toEqual(projection("A"));
    expect(calls).not.toContain("E");
  });
  it("false progress retires local work before any new admission", async () => {
    const query = client(), wait = deferred<StructureProjection>(); const calls: string[] = [];
    vi.spyOn(molecularApi, "structure").mockImplementation((_project, id) => { calls.push(id); return id === "A" ? Promise.resolve(projection(id)) : wait.promise; });
    await expect(loadOperationSources(query, capture(["A", "B", "C", "D", "E"]), new AbortController().signal,
      value => value.completed === 0)).rejects.toMatchObject({ name: "AbortError" });
    expect(calls).toEqual(["A", "B", "C", "D"]); wait.reject(new Error("late after retirement")); await tick();
  });
  it.each(["entry", "artifact", "seed", "duplicate", "missing", "extra"])("refuses complete-source violation %s without returning a partial map", async kind => {
    const query = client(), data = projection("A");
    if (kind === "entry") data.entry_id = "other";
    if (kind === "artifact") data.artifact_id = "old";
    if (kind === "seed") data.projection_state = "coordinate-seed";
    if (kind === "duplicate") data.structure.atoms.push({ ...data.structure.atoms[0] });
    if (kind === "missing") data.structure.atoms.pop();
    if (kind === "extra") data.structure.atoms.push({ ...data.structure.atoms[0], id: 999 });
    vi.spyOn(molecularApi, "structure").mockResolvedValue(data);
    await expect(loadOperationSources(query, capture(), new AbortController().signal, progress)).rejects.toThrow();
  });
  it("preaborted or initially retired work starts no read", async () => {
    const query = client(), read = vi.spyOn(molecularApi, "structure").mockRejectedValue(new Error("Unexpected synthetic read")), abort = new AbortController(); abort.abort();
    await expect(loadOperationSources(query, capture(), abort.signal, progress)).rejects.toMatchObject({ name: "AbortError" });
    await expect(loadOperationSources(query, capture(), new AbortController().signal, () => false)).rejects.toMatchObject({ name: "AbortError" });
    expect(read).not.toHaveBeenCalled();
  });
  it.each(["duplicate-entry", "duplicate-atom", "invalid-atom", "missing-entry", "missing-artifact"])("refuses invalid captured identities before admission: %s", async kind => {
    const query = client(), original = capture(), first = original.sources[0];
    const sources = kind === "duplicate-entry" ? [first, first] : [{ ...first,
      ...(kind === "duplicate-atom" ? { atomIds: [0, 0] } : kind === "invalid-atom" ? { atomIds: [NaN] }
        : kind === "missing-entry" ? { entryId: "" } : { artifactId: "" }) }];
    const read = vi.spyOn(molecularApi, "structure").mockRejectedValue(new Error("Unexpected synthetic read"));
    await expect(loadOperationSources(query, { ...original, sources }, new AbortController().signal, progress)).rejects.toThrow();
    expect(read).not.toHaveBeenCalled();
  });
  it("keeps old and replacement immutable keys independent during supersession", async () => {
    const query = client(), old = deferred<StructureProjection>();
    vi.spyOn(molecularApi, "structure").mockImplementation((_project, _entry, artifact) => artifact === "artifact-A" ? old.promise
      : Promise.resolve({ ...projection("A"), artifact_id: "replacement" }));
    const abort = new AbortController(), earlier = loadOperationSources(query, capture(), abort.signal, progress);
    const retired = expect(earlier).rejects.toMatchObject({ name: "AbortError" }); await tick(); abort.abort(); await retired;
    const next = { ...capture(), sources: [{ entryId: "A", artifactId: "replacement", atomIds: [0, 77] }] };
    expect((await loadOperationSources(query, next, new AbortController().signal, progress)).size).toBe(1);
    old.resolve(projection("A")); await tick();
    expect(query.getQueryData<StructureProjection>(structureQueryKey("project", "A", "replacement"))?.artifact_id).toBe("replacement");
  });
});
