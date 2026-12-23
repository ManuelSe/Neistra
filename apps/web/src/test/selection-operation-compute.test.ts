import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AtomReference, MolecularAtom, NormalizedStructure, Selection, SelectionMode, StructureProjection } from "../api/types";
import { molecularApi } from "../api/client";
import { createSelectionOperationCompute } from "../selection/computeOperation";
import type { SelectionOperationCapture, SelectionOperationProgress, SelectionOperationRequest } from "../selection/operationSession";
import { combineSelection } from "../selection/selection";
import { computeSpatialSelection } from "../selection/spatial";
import { spatialSelectionInWorker } from "../selection/spatialClient";
import { structureQueryKey } from "../structures/query";

vi.mock("../selection/spatialClient", () => ({ spatialSelectionInWorker: vi.fn() }));
const clients: QueryClient[] = [];
const ref = (structure_id: string, atom_id: number): AtomReference => ({ structure_id, atom_id });
const seed = (...atoms: AtomReference[]): Selection => ({ schema_version: 1, atoms, granularity: "atom", source: "viewer" });
const ids = (selection: Selection) => selection.atoms.map(atom => `${atom.structure_id}:${atom.atom_id}`);
const progress = () => true;
beforeEach(() => {
  vi.mocked(spatialSelectionInWorker).mockImplementation((atoms, selected, distance, granularity, options) => Promise.resolve(
    computeSpatialSelection({ id: 1, atoms, seed: selected, distance, granularity, preserveOrphans: options?.preserveOrphans }).atoms));
  vi.spyOn(molecularApi, "structure").mockRejectedValue(new Error("Unexpected synthetic source read"));
});
afterEach(() => { for (const client of clients.splice(0)) client.clear(); vi.restoreAllMocks(); vi.mocked(spatialSelectionInWorker).mockReset(); });

function source(b = false): NormalizedStructure {
  const atom = (id: number, name: string, element: string, x: number, residue_id: number | null): MolecularAtom => ({
    id, name, element, residue_id, coordinates: [x, 0, 0], formal_charge: 0, source_index: id,
    alternate_location: null, occupancy: null, b_factor: null, inferred_fields: [],
  });
  return { schema_version: 1, title: "Declared synthetic facts", structure_type: "unknown", conformers: [], bonds: [], warnings: [],
    chains: [{ id: 0, name: "A", entity_type: "polymer" }, { id: 3, name: "B", entity_type: "polymer" }],
    residues: [{ id: 0, chain_id: 0, name: b ? "ALA" : "GLY", author_number: b ? 5 : 0, label_number: 1, insertion_code: null, component_type: "polymer" },
      { id: 9, chain_id: 3, name: "SER", author_number: null, label_number: 17, insertion_code: null, component_type: "polymer" }],
    atoms: b ? [atom(0, "CB", "N", 3, 0), atom(11, "Far", "C", 20, 0)]
      : [atom(0, "cA", "C", 0, 0), atom(7, "H1", "H", 4, 0), atom(40, "O", "O", 4.5, 9), atom(90, "Orphan", "C", 0, null)] };
}
function setup(request: SelectionOperationRequest, selection = seed(ref("A", 0))) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }); clients.push(client);
  const sources = new Map([["A", source()], ["B", source(true)]]);
  for (const [entryId, structure] of sources) client.setQueryData(structureQueryKey("project", entryId, `artifact-${entryId}`), {
    entry_id: entryId, artifact_id: `artifact-${entryId}`, structure, hierarchy: { schema_version: 1, components: [], warnings: [] }, viewer: { format: "sdf", data: "synthetic" },
  } satisfies StructureProjection);
  const selectedEntries = new Set(selection.atoms.map(atom => atom.structure_id));
  // These are full canonical captured memberships, independent of display/filter/lock state.
  const capture: SelectionOperationCapture = { projectId: "project", expectedRevision: 4, projectEpoch: 2, visit: 1, connection: 1,
    intent: 1, generation: 1, selection, request, scope: request.kind === "expand" ? "selected" : "project",
    sources: [...sources].filter(([entryId]) => request.kind !== "expand" || selectedEntries.has(entryId))
      .map(([entryId, structure]) => ({ entryId, artifactId: `artifact-${entryId}`, atomIds: structure.atoms.map(atom => atom.id) })) };
  return { client, capture, sources, compute: createSelectionOperationCompute(client) };
}

describe("complete captured selection computation", () => {
  it.each([
    { field: "atom_name", value: " CA ", expected: ["A:0"] },
    { field: "atom_index", value: "0", expected: ["A:0", "B:0"] },
    { field: "atom_reference", value: "a:7", expected: ["A:7"] },
    { field: "element", value: "h", expected: ["A:7"] },
    { field: "residue_name", value: "gLy", expected: ["A:0", "A:7"] },
    { field: "residue_number", value: "0", expected: ["A:0", "A:7"] },
    { field: "residue_number", value: "17", expected: ["A:40"] },
    { field: "chain", value: "a", expected: ["A:0", "A:7", "B:0", "B:11"] },
    { field: "structure", value: "b", expected: ["B:0", "B:11"] },
  ] as const)("preserves exact predicate $field=$value", async value => {
    const h = setup({ kind: "predicate", field: value.field, value: value.value, mode: "replace" });
    expect(ids(await h.compute(h.capture, new AbortController().signal, progress))).toEqual(value.expected);
    expect(spatialSelectionInWorker).not.toHaveBeenCalled();
  });
  it("inverts over the entire captured universe including H and every captured entry", async () => {
    const h = setup({ kind: "invert" });
    expect(ids(await h.compute(h.capture, new AbortController().signal, progress))).toEqual(["A:7", "A:40", "A:90", "B:0", "B:11"]);
  });
  it("distinguishes a successful empty predicate operand from unavailable input", async () => {
    const h = setup({ kind: "predicate", field: "element", value: "Xe", mode: "replace" });
    expect(ids(await h.compute(h.capture, new AbortController().signal, progress))).toEqual([]);
  });
  it("supports a genuinely empty captured project without loading or inventing atoms", async () => {
    const h = setup({ kind: "invert" }, seed());
    expect(ids(await h.compute({ ...h.capture, sources: [] }, new AbortController().signal, progress))).toEqual([]);
    expect(molecularApi.structure).not.toHaveBeenCalled();
  });
  it.each([
    { granularity: "atom", expected: ["A:0"] }, { granularity: "residue", expected: ["A:0", "A:7"] },
    { granularity: "chain", expected: ["A:0", "A:7"] }, { granularity: "structure", expected: ["A:0", "A:7", "A:40", "A:90"] },
  ] as const)("uses selected-entry scope and existing $granularity completion", async value => {
    const h = setup({ kind: "expand", granularity: value.granularity });
    expect(h.capture.sources.map(source => source.entryId)).toEqual(["A"]);
    expect(ids(await h.compute(h.capture, new AbortController().signal, progress))).toEqual(value.expected);
  });
  it.each([
    { distance: 0, granularity: "atom", expected: ["A:0", "A:90"] },
    { distance: 4, granularity: "atom", expected: ["A:0", "A:7", "A:90", "B:0"] },
    { distance: 4, granularity: "residue", expected: ["A:0", "A:7", "B:0", "B:11"] },
  ] as const)("uses analytic inclusive cutoff $distance with $granularity semantics", async value => {
    const h = setup({ kind: "within", distance: value.distance, granularity: value.granularity, mode: "replace" });
    expect(ids(await h.compute(h.capture, new AbortController().signal, progress))).toEqual(value.expected);
    expect(vi.mocked(spatialSelectionInWorker).mock.calls[0][4]?.preserveOrphans).toBe(false);
  });
  it("positive residue expansion retains genuine orphans and captured seed union", async () => {
    const h = setup({ kind: "expand-distance", distance: 4, granularity: "residue" }, seed(ref("A", 90)));
    expect(ids(await h.compute(h.capture, new AbortController().signal, progress))).toEqual(["A:0", "A:7", "A:90", "B:0", "B:11"]);
    expect(vi.mocked(spatialSelectionInWorker).mock.calls[0][4]?.preserveOrphans).toBe(true);
  });
  it.each([
    { mode: "replace", expected: ["A:7"] }, { mode: "add", expected: ["A:0", "A:7"] },
    { mode: "subtract", expected: ["A:0"] }, { mode: "toggle", expected: ["A:0", "A:7"] },
  ] satisfies { mode: SelectionMode; expected: string[] }[])("returns the same operand for session-owned $mode publication", async value => {
    const h = setup({ kind: "predicate", field: "element", value: "H", mode: value.mode });
    const operand = await h.compute(h.capture, new AbortController().signal, progress);
    expect(ids(operand)).toEqual(["A:7"]); expect(ids(combineSelection(h.capture.selection, operand, value.mode))).toEqual(value.expected);
    expect(ids(h.capture.selection)).toEqual(["A:0"]);
  });
  it("retains toggle subtraction when every operand member was selected", async () => {
    const h = setup({ kind: "predicate", field: "element", value: "H", mode: "toggle" }, seed(ref("A", 7)));
    const operand = await h.compute(h.capture, new AbortController().signal, progress);
    expect(ids(combineSelection(h.capture.selection, operand, "toggle"))).toEqual([]);
  });
  it.each(["warning", "source-fact", "nonfinite", "shape"])("fails the whole spatial result for nonseed candidate coordinates: %s", async kind => {
    const h = setup({ kind: "within", distance: 4, granularity: "atom", mode: "replace" }), b = h.sources.get("B")!;
    if (kind === "warning") b.warnings.push({ code: "missing_coordinates", severity: "warning", blocking: false, field: "coordinates", operation: "import", message: "Declared unavailable" });
    if (kind === "source-fact") Object.assign(b, { source: { facts: { missing_coordinates: true } } });
    if (kind === "nonfinite") b.atoms[1].coordinates = [Infinity, 0, 0];
    if (kind === "shape") b.atoms[1].coordinates = [0, 0] as unknown as [number, number, number];
    await expect(h.compute(h.capture, new AbortController().signal, progress)).rejects.toThrow();
    expect(spatialSelectionInWorker).not.toHaveBeenCalled(); expect(ids(h.capture.selection)).toEqual(["A:0"]);
  });
  it("nonspatial independent facts remain available when coordinates or unrelated hierarchy are missing", async () => {
    const h = setup({ kind: "predicate", field: "element", value: "H", mode: "replace" }), a = h.sources.get("A")!;
    a.atoms[1].residue_id = 999; a.atoms[1].coordinates = [NaN, 0, 0];
    a.warnings.push({ code: "missing_coordinates", severity: "warning", blocking: false, field: "coordinates", operation: "import", message: "Declared unavailable" });
    expect(ids(await h.compute(h.capture, new AbortController().signal, progress))).toEqual(["A:7"]);
  });
  it.each(["residue-predicate", "residue-spatial", "chain-expand"])("does not reinterpret required dangling hierarchy as an orphan: %s", async kind => {
    const request: SelectionOperationRequest = kind === "residue-predicate" ? { kind: "predicate", field: "residue_name", value: "GLY", mode: "replace" }
      : kind === "residue-spatial" ? { kind: "within", distance: 4, granularity: "residue", mode: "replace" } : { kind: "expand", granularity: "chain" };
    const h = setup(request), a = h.sources.get("A")!;
    if (kind === "chain-expand") a.residues[0].chain_id = 999; else a.atoms[1].residue_id = 999;
    await expect(h.compute(h.capture, new AbortController().signal, progress)).rejects.toThrow(/membership/);
    expect(spatialSelectionInWorker).not.toHaveBeenCalled();
  });
  it("all captured seed references must resolve even for a nonspatial operation", async () => {
    const h = setup({ kind: "invert" }, seed(ref("A", 0), ref("B", 999)));
    await expect(h.compute(h.capture, new AbortController().signal, progress)).rejects.toThrow(/seed/);
  });
  it("rejects duplicate raw atom records before cached molecular indexes can hide them", async () => {
    const h = setup({ kind: "within", distance: 4, granularity: "atom", mode: "replace" }), a = h.sources.get("A")!;
    a.atoms.push({ ...a.atoms[0] });
    await expect(h.compute(h.capture, new AbortController().signal, progress)).rejects.toThrow(/identities/);
    expect(spatialSelectionInWorker).not.toHaveBeenCalled();
  });
  it("refuses numerical range violations before worker dispatch", async () => {
    const h = setup({ kind: "within", distance: 4, granularity: "atom", mode: "replace" });
    const stages: SelectionOperationProgress[] = [];
    h.sources.get("A")!.atoms[1].coordinates = [2 ** -512, 0, 0];
    await expect(h.compute(h.capture, new AbortController().signal, value => { stages.push(value); return true; })).rejects.toThrow(/numerical range/);
    const preparing = stages.filter(value => value.stage === "preparing").at(-1)!;
    expect(preparing.completed).toBeLessThan(preparing.total);
    expect(stages.some(value => value.stage === "computing")).toBe(false);
    expect(spatialSelectionInWorker).not.toHaveBeenCalled();
  });
  it("allows known identical huge coordinates at zero without rescaling", async () => {
    const h = setup({ kind: "within", distance: 0, granularity: "atom", mode: "replace" });
    for (const structure of h.sources.values()) for (const atom of structure.atoms) atom.coordinates = [1e308, -1e308, 1e308];
    expect(ids(await h.compute(h.capture, new AbortController().signal, progress))).toEqual(["A:0", "A:7", "A:40", "A:90", "B:0", "B:11"]);
  });
  it("worker failure cannot return a partial operand", async () => {
    const h = setup({ kind: "within", distance: 4, granularity: "atom", mode: "replace" });
    vi.mocked(spatialSelectionInWorker).mockRejectedValueOnce(new Error("Declared worker failure"));
    await expect(h.compute(h.capture, new AbortController().signal, progress)).rejects.toThrow("Declared worker failure");
    expect(ids(h.capture.selection)).toEqual(["A:0"]);
  });
  it("passes only its operation signal to the worker and settles worker cancellation", async () => {
    const h = setup({ kind: "within", distance: 4, granularity: "atom", mode: "replace" }), abort = new AbortController();
    let started!: () => void; const ready = new Promise<void>(resolve => { started = resolve; });
    vi.mocked(spatialSelectionInWorker).mockImplementationOnce((_atoms, _seed, _distance, _granularity, options) => {
      expect(options?.signal).toBe(abort.signal); started();
      return new Promise((_resolve, reject) => { options!.signal!.addEventListener("abort", () => reject(new DOMException("Retired", "AbortError")), { once: true }); });
    });
    const pending = h.compute(h.capture, abort.signal, progress), rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await ready; abort.abort(); await rejected;
  });
  it("false preparation progress retires before worker dispatch", async () => {
    const h = setup({ kind: "within", distance: 4, granularity: "atom", mode: "replace" });
    await expect(h.compute(h.capture, new AbortController().signal, value => value.stage !== "preparing")).rejects.toMatchObject({ name: "AbortError" });
    expect(spatialSelectionInWorker).not.toHaveBeenCalled();
  });
  it("requires a positive distance for seed-union expansion", async () => {
    const h = setup({ kind: "expand-distance", distance: 0, granularity: "residue" });
    await expect(h.compute(h.capture, new AbortController().signal, progress)).rejects.toThrow(/valid distance/);
    expect(spatialSelectionInWorker).not.toHaveBeenCalled();
  });
});

it.each(["within", "expand-distance"] as const)("uses displayed source indices for %s against a static seed", async kind => {
  const h = setup({ kind, distance: 4, granularity: "atom", mode: "replace" });
  const xyz = new Float32Array(36);
  xyz[0] = 20;
  xyz[33] = 1;
  const display = new Map([["B", { artifact: "artifact-B", topology: "top", segments: ["seg"], basis: "Average",
    frame: { index: 4, topology: "top", segment: "seg", step: 4, time_ps: null, box: null, warnings: [], access: "active" as const, xyz } }]]);
  const result = await h.compute({ ...h.capture, display }, new AbortController().signal, progress);
  expect(ids(result)).toContain("B:11");
  expect(ids(result)).not.toContain("B:0");
});
