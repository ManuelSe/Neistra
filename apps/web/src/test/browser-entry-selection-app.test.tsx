import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { molecularApi, workspacePresentationApi } from "../api/client";
import type { AtomReference, Entry, Project, Selection, StructureProjection } from "../api/types";
import type { ProjectBrowser } from "../components/ProjectBrowser";
import type { WorkspaceCanvas } from "../components/WorkspaceCanvas";
import { useMinimizationStore } from "../minimization/store";
import { canonicalSelection, emptySelection } from "../selection/selection";
import { computeSpatialSelection } from "../selection/spatial";
import { spatialSelectionInWorker } from "../selection/spatialClient";
import { useEditingStore } from "../store/editing";
import { useInteractionStore } from "../store/interactions";
import { useNavigationStore } from "../store/navigation";
import { useSelectionStore } from "../store/selection";
import { useWorkspaceStore } from "../store/workspace";
import { structureQueryKey } from "../structures/query";
import { componentHierarchy, molecularEntry, molecularProject, proteinStructure } from "./molecular-fixtures";

const ports = vi.hoisted(() => ({ browser: null as ComponentProps<typeof ProjectBrowser> | null,
  canvas: null as ComponentProps<typeof WorkspaceCanvas> | null }));
// Typed browser callback seam: fact consumers are excluded from this operand-construction test.
vi.mock("../components/ProjectBrowser", () => ({ ProjectBrowser: (props: ComponentProps<typeof ProjectBrowser>) => { ports.browser = props; return null; } }));
vi.mock("../components/WorkspaceCanvas", () => ({ WorkspaceCanvas: (props: ComponentProps<typeof WorkspaceCanvas>) => {
  ports.canvas = props; return <button type="button" aria-label="Selection tools" aria-expanded={props.selectionToolsOpen} onClick={props.onSelectionTools}>Selection tools</button>;
} }));
vi.mock("../components/LigandInformationPanel", () => ({ LigandInformationPanel: () => null }));
vi.mock("../components/LowerPanel", () => ({ LowerPanel: () => null }));
vi.mock("../selection/spatialClient", () => ({ spatialSelectionInWorker: vi.fn() }));
const clients: QueryClient[] = [], releases: (() => void)[] = [];
const ref = (structure_id: string, atom_id: number): AtomReference => ({ structure_id, atom_id });
const selected = (...atoms: AtomReference[]): Selection => canonicalSelection(atoms, "atom", "viewer");
const aAtoms = [ref("A", 0), ref("A", 7), ref("A", 500)];
function deferred<T>() {
  let resolve!: (value: T) => void; let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject };
}
beforeEach(() => {
  vi.restoreAllMocks(); localStorage.clear(); sessionStorage.clear(); ports.browser = null; ports.canvas = null;
  useWorkspaceStore.getState().setActiveProjectId(null);
  useWorkspaceStore.setState({ theme: "light", mobilePanel: null, leftCollapsed: false, rightCollapsed: false, lowerCollapsed: false });
  useEditingStore.getState().setProject(null, true); useNavigationStore.getState().setProject(null);
  useInteractionStore.getState().setProject(null); useMinimizationStore.getState().setProject(null);
  useSelectionStore.setState({ projectId: null, projectEpoch: 0, selection: emptySelection(), rangeAnchor: null, inspectionOrder: null, pickingGranularity: "atom" });
  vi.spyOn(workspacePresentationApi, "read").mockResolvedValue({ schema_version: 1, revision: 0, camera: null, updated_at: null });
  vi.mocked(spatialSelectionInWorker).mockReset().mockImplementation((atoms, seed, distance, granularity, options) => Promise.resolve(
    computeSpatialSelection({ id: 1, atoms, seed, distance, granularity, preserveOrphans: options?.preserveOrphans }).atoms));
});
afterEach(async () => {
  await act(async () => { cleanup(); releases.splice(0).reverse().forEach(release => { release(); }); clients.splice(0).forEach(client => { client.clear(); }); await Promise.resolve(); });
  vi.restoreAllMocks(); localStorage.clear(); sessionStorage.clear();
});
function source(entry: Entry): StructureProjection {
  const base = proteinStructure();
  const structure = { ...base, title: `Declared synthetic ${entry.id}`, chains: [{ ...base.chains[0], id: 0 }],
    residues: [{ ...base.residues[0], id: 0, chain_id: 0 }], bonds: [], conformers: [], warnings: [],
    atoms: entry.atom_ids.map((id, index) => ({ ...base.atoms[0], id, residue_id: 0, element: id === 7 ? "H" : "C",
      coordinates: [index + (entry.id === "B" ? 3 : 0), 0, 0] as [number, number, number] })) };
  return { entry_id: entry.id, artifact_id: entry.current_artifact_id!, structure, hierarchy: componentHierarchy(structure), viewer: { format: "mmcif", data: "declared synthetic entry source" } };
}
async function setup(options: { mutate?: (project: Project) => void; beforeRender?: () => void } = {}) {
  const entries = [["A", [500, 0, 7]], ["B", [0, 9]], ["empty", []]] as const;
  const project = molecularProject(entries.map(([id, atomIds]) => ({ ...molecularEntry(id, "Repeated entry name", "protein"),
    atom_ids: [...atomIds], atom_count: atomIds.length, bond_count: 0, residue_count: atomIds.length ? 1 : 0, visible: true, locked: true })));
  options.mutate?.(project);
  const other = { ...molecularProject([]), id: "other-project" }, server = new Map([[project.id, project], [other.id, other]]);
  const query = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } }); clients.push(query);
  query.setQueryData(["project", project.id], project); query.setQueryData(["project", other.id], other);
  const sources = new Map(project.entries.map(entry => [entry.id, source(entry)]));
  const reads = vi.spyOn(molecularApi, "structure").mockImplementation((_id, entry, artifact) => {
    const projection = sources.get(entry); return projection?.artifact_id === artifact ? Promise.resolve(projection) : Promise.reject(new Error("Synthetic source unavailable"));
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(input => {
    const path = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const current = [...server.values()].find(value => path.endsWith(`/projects/${value.id}`));
    return Promise.resolve(Response.json(current ?? (path === "/api/v1/projects" ? [...server.values()].map(value => ({ ...value, entry_count: value.entries.length })) : [])));
  });
  useWorkspaceStore.getState().setActiveProjectId(project.id); options.beforeRender?.();
  render(<QueryClientProvider client={query}><App /></QueryClientProvider>);
  await waitFor(() => expect(useSelectionStore.getState().projectId).toBe(project.id));
  act(() => { useSelectionStore.getState().replace(selected(ref("A", 0), ref("B", 0))); });
  const publish = (next: Project) => { server.set(next.id, next); next.entries.forEach(entry => { sources.set(entry.id, source(entry)); }); query.setQueryData(["project", next.id], next); };
  return { project, other, sources, query, reads, publish, user: userEvent.setup() };
}
async function open(user: ReturnType<typeof userEvent.setup>) {
  const launcher = screen.getByRole("button", { name: "Selection tools" }); act(() => { launcher.focus(); }); await user.keyboard("{Enter}");
  const dialog = await screen.findByRole("dialog", { name: "Selection tools" });
  await waitFor(() => expect(within(dialog).getByRole("heading", { name: "Selection tools" })).toHaveFocus());
}
async function startQuery(user: ReturnType<typeof userEvent.setup>, worker = false) {
  await open(user);
  if (worker) await user.click(screen.getByRole("button", { name: "Run distance selection" }));
  else {
    await user.selectOptions(screen.getByLabelText("Select by"), "element"); await user.clear(screen.getByLabelText("Value")); await user.type(screen.getByLabelText("Value"), "H");
    await user.click(screen.getByRole("button", { name: "Apply query" }));
  }
}

describe("App browser whole-entry selection ownership", () => {
  it("retires excluded selection even across same-turn reinclusion", async () => {
    const f = await setup();
    act(() => {
      f.publish({ ...f.project, revision: f.project.revision + 1,
        entries: f.project.entries.map(entry => entry.id === "B" ? { ...entry, visible: false } : entry) });
      f.publish({ ...f.project, revision: f.project.revision + 2 });
    });
    expect(useSelectionStore.getState().selection.atoms).toEqual([ref("A", 0)]);
    expect(f.reads).not.toHaveBeenCalled();
  });

  it.each(["replace", "add", "subtract", "toggle"] as const)("constructs an exact projection-free canonical %s operand with structure/project metadata", async mode => {
    const f = await setup(), requested = { ...f.project.entries[0], atom_ids: [999], atom_count: 1, locked: false, visible: true };
    expect(f.query.getQueryData(structureQueryKey(f.project.id, "A", "current-A"))).toBeUndefined();
    act(() => { ports.browser!.onSelectEntries!([requested], mode); });
    const expected = mode === "replace" ? aAtoms : mode === "subtract" ? [ref("B", 0)] : [...aAtoms, ref("B", 0)];
    expect(useSelectionStore.getState().selection).toEqual({ schema_version: 1, atoms: expected, granularity: "structure", source: "project" });
    expect(f.reads).not.toHaveBeenCalled(); expect(spatialSelectionInWorker).not.toHaveBeenCalled();
    expect(f.project.entries[0].atom_ids).toEqual([500, 0, 7]);
  });

  it.each(["missing", "stale", "duplicate-request", "count", "missing-artifact"] as const)("refuses the complete browser group for %s and preserves the prior selection", async invalid => {
    const f = await setup({ mutate: project => {
      if (invalid === "count") project.entries[0].atom_count = 0;
      if (invalid === "missing-artifact") project.entries[0].current_artifact_id = null;
    } });
    const before = useSelectionStore.getState().selection;
    const target = { ...f.project.entries[0] }, requested = [f.project.entries[1], target];
    if (invalid === "missing") target.id = "missing";
    if (invalid === "stale") target.current_artifact_id = "older-A";
    if (invalid === "duplicate-request") requested.push({ ...target });
    act(() => { ports.browser!.onSelectEntries!(requested, "replace"); });
    expect(useSelectionStore.getState().selection).toBe(before); expect(f.reads).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/Current entry membership.*Reload/);
  });

  it("supports a consistent known-empty null-artifact entry using canonical metadata alone", async () => {
    const f = await setup({ mutate: project => { project.entries[2].current_artifact_id = null; } });
    act(() => { ports.browser!.onSelectEntries!([f.project.entries[2]], "replace"); });
    expect(useSelectionStore.getState().selection).toEqual({ schema_version: 1, atoms: [], granularity: "structure", source: "project" });
    expect(f.reads).not.toHaveBeenCalled();
  });

  it.each(["loading-empty", "loading-known-empty", "worker-empty", "worker-known-empty"] as const)("retires held General work for a deliberate unchanged browser toggle: %s", async stage => {
    const f = await setup(), before = useSelectionStore.getState().selection;
    const heldSources = f.project.entries.map(() => deferred<StructureProjection>()), heldWorker = deferred<AtomReference[]>();
    if (stage.startsWith("loading")) f.reads.mockImplementation((_id, entry) => heldSources[f.project.entries.findIndex(value => value.id === entry)].promise);
    else vi.mocked(spatialSelectionInWorker).mockReturnValueOnce(heldWorker.promise);
    await startQuery(f.user, stage.startsWith("worker"));
    await waitFor(() => expect(stage.startsWith("loading") ? f.reads : spatialSelectionInWorker).toHaveBeenCalledTimes(stage.startsWith("loading") ? 3 : 1));
    const sharedSignals = f.reads.mock.calls.map(call => call[3]);
    const browser = ports.browser!.onSelectEntries!;
    act(() => { browser(stage.endsWith("known-empty") ? [f.project.entries[2]] : [], "toggle"); });
    expect(useSelectionStore.getState().selection).toBe(before); expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    await act(async () => {
      if (stage.startsWith("loading")) {
        heldSources.forEach((pending, index) => pending.resolve(f.sources.get(f.project.entries[index].id)!)); await Promise.all(heldSources.map(value => value.promise));
      } else { heldWorker.resolve([ref("A", 7)]); await heldWorker.promise; }
    });
    expect(useSelectionStore.getState().selection).toBe(before);
    if (stage.startsWith("loading")) {
      expect(sharedSignals.every(signal => signal !== undefined && !signal.aborted)).toBe(true);
      expect(f.query.getQueryData(structureQueryKey(f.project.id, "A", "current-A"))).toBe(f.sources.get("A"));
    }
  });

  it("keeps an earlier reentrant foreign pick over the browser publication", async () => {
    let armed = false; const foreign = selected(ref("B", 9));
    const f = await setup({ beforeRender: () => { releases.push(useSelectionStore.subscribe(() => {
      if (armed) { armed = false; useSelectionStore.getState().replace(foreign); }
    })); } });
    armed = true; act(() => { ports.browser!.onSelectEntries!([f.project.entries[0]], "replace"); });
    expect(useSelectionStore.getState().selection).toBe(foreign); expect(f.reads).not.toHaveBeenCalled();
  });

  it.each(["revision", "artifact", "cache-object", "epoch", "seed", "visit"] as const)("refuses an old browser callback after %s without cancelling a fresh General query", async changed => {
    const f = await setup(), old = ports.browser!.onSelectEntries!, oldRow = { ...f.project.entries[0] };
    act(() => {
      if (changed === "revision") f.publish({ ...f.project, revision: 3 });
      if (changed === "artifact") f.publish({ ...f.project, entries: f.project.entries.map(entry => entry.id === "A" ? { ...entry, current_artifact_id: "replacement-A" } : entry) });
      if (changed === "cache-object") f.publish({ ...f.project, name: "Refreshed canonical project metadata" });
      if (changed === "epoch") {
        useSelectionStore.getState().setProject(null); useSelectionStore.getState().setProject(f.project.id);
        useSelectionStore.getState().replace(selected(ref("A", 0), ref("B", 0)));
      }
      if (changed === "seed") useSelectionStore.getState().replace(selected(ref("B", 9)));
      if (changed === "visit") { useWorkspaceStore.getState().setActiveProjectId(f.other.id); useWorkspaceStore.getState().setActiveProjectId(f.project.id); }
    });
    const held = deferred<AtomReference[]>(); vi.mocked(spatialSelectionInWorker).mockReturnValueOnce(held.promise);
    await startQuery(f.user, true); await waitFor(() => expect(spatialSelectionInWorker).toHaveBeenCalledOnce());
    const before = useSelectionStore.getState().selection, signal = vi.mocked(spatialSelectionInWorker).mock.calls[0][4]!.signal!;
    const reads = f.reads.mock.calls.length;
    act(() => { old([oldRow], "replace"); });
    expect(useSelectionStore.getState().selection).toBe(before); expect(signal.aborted).toBe(false);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible(); expect(f.reads).toHaveBeenCalledTimes(reads);
    const expected = [...aAtoms, ref("B", 0), ref("B", 9)];
    await act(async () => { held.resolve(expected); await held.promise; });
    await waitFor(() => expect(useSelectionStore.getState().selection.atoms).toEqual(expected));
  });

  it("refuses an old browser callback inside an earlier hidden ABA notification and permits a current action afterward", async () => {
    let armed = false, stage = 0;
    const row = { ...molecularEntry("A", "Old row", "protein"), current_artifact_id: "current-A" };
    const f = await setup({ beforeRender: () => { releases.push(useWorkspaceStore.subscribe(() => {
      const id = useWorkspaceStore.getState().activeProjectId;
      if (armed && stage === 0 && id === "other-project") { stage = 1; useWorkspaceStore.getState().setActiveProjectId("project-1"); }
      else if (armed && stage === 1 && id === "project-1") { stage = 2; old!([row], "replace"); }
    })); } });
    const old = ports.browser!.onSelectEntries; const before = useSelectionStore.getState().selection; armed = true;
    act(() => { useWorkspaceStore.getState().setActiveProjectId(f.other.id); });
    expect(stage).toBe(2); expect(useSelectionStore.getState().selection).toBe(before); expect(f.reads).not.toHaveBeenCalled();
    act(() => { ports.browser!.onSelectEntries!([f.project.entries[0]], "replace"); });
    expect(useSelectionStore.getState().selection.atoms).toEqual(aAtoms); expect(f.reads).not.toHaveBeenCalled();
  });

  it("preserves a newer canonical browser action invoked during retirement before public state publication", async () => {
    const f = await setup(), first = deferred<AtomReference[]>();
    vi.mocked(spatialSelectionInWorker).mockImplementationOnce((_atoms, _seed, _distance, _granularity, options) => {
      options!.signal!.addEventListener("abort", () => {
        ports.browser!.onSelectEntries!([f.project.entries[1]], "replace");
      }, { once: true });
      return first.promise;
    });
    await startQuery(f.user, true); await waitFor(() => expect(spatialSelectionInWorker).toHaveBeenCalledOnce());
    act(() => { ports.browser!.onSelectEntries!([f.project.entries[0]], "replace"); });
    const expected = { schema_version: 1, atoms: [ref("B", 0), ref("B", 9)], granularity: "structure", source: "project" };
    expect(useSelectionStore.getState().selection).toEqual(expected);
    const winner = useSelectionStore.getState().selection;
    await act(async () => { first.resolve(aAtoms); await first.promise; });
    expect(useSelectionStore.getState().selection).toBe(winner);
  });

  it("preserves newer work started by an abort listener before an older browser action can publish", async () => {
    const f = await setup(), first = deferred<AtomReference[]>(), second = deferred<AtomReference[]>();
    let newer: Promise<unknown> | undefined;
    vi.mocked(spatialSelectionInWorker).mockImplementationOnce((_atoms, _seed, _distance, _granularity, options) => {
      options!.signal!.addEventListener("abort", () => { newer = ports.canvas!.onExpandDistance!(2, "atom", new AbortController().signal).catch((error: unknown) => error); }, { once: true });
      return first.promise;
    }).mockReturnValueOnce(second.promise);
    await startQuery(f.user, true); await waitFor(() => expect(spatialSelectionInWorker).toHaveBeenCalledOnce());
    const before = useSelectionStore.getState().selection;
    act(() => { ports.browser!.onSelectEntries!([f.project.entries[0]], "replace"); });
    await waitFor(() => expect(spatialSelectionInWorker).toHaveBeenCalledTimes(2));
    expect(useSelectionStore.getState().selection).toBe(before); expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
    const expected = [...aAtoms, ref("B", 0), ref("B", 9)];
    await act(async () => { second.resolve(expected); expect(await newer).toBe(5); });
    const final = useSelectionStore.getState().selection;
    await act(async () => { first.resolve([ref("B", 9)]); await first.promise; });
    expect(useSelectionStore.getState().selection).toBe(final); expect(final.atoms).toEqual(expected);
  });
});
