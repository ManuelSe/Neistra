import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { molecularApi, workspacePresentationApi } from "../api/client";
import type { AtomReference, Project, Selection, StructureProjection } from "../api/types";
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

const observed = vi.hoisted(() => ({ canvas: null as ComponentProps<typeof WorkspaceCanvas> | null,
  canvasRenders: vi.fn(), propertiesRenders: vi.fn(), informationRenders: vi.fn(), canvasKey: 0 }));
vi.mock("../components/WorkspaceCanvas", () => ({ WorkspaceCanvas: (props: ComponentProps<typeof WorkspaceCanvas>) => {
  observed.canvas = props; observed.canvasRenders();
  return <button key={observed.canvasKey} type="button" aria-label="Selection tools" aria-expanded={props.selectionToolsOpen}
    onClick={props.onSelectionTools}>Selection tools</button>;
} }));
vi.mock("../components/LigandInformationPanel", () => ({ LigandInformationPanel: () => { observed.informationRenders(); return null; } }));
vi.mock("../components/LowerPanel", () => ({ LowerPanel: () => { observed.propertiesRenders(); return <p>Synthetic property boundary</p>; } }));
// Only the browser worker transport is replaced; compute, source qualification and session are real.
vi.mock("../selection/spatialClient", () => ({ spatialSelectionInWorker: vi.fn() }));
const clients: QueryClient[] = [], releases: (() => void)[] = [];
const ref = (structure_id: string, atom_id: number): AtomReference => ({ structure_id, atom_id });
const selected = (...atoms: AtomReference[]): Selection => canonicalSelection(atoms, "atom", "viewer");
const ids = () => useSelectionStore.getState().selection.atoms.map(atom => `${atom.structure_id}:${atom.atom_id}`);
function deferred<T>() {
  let resolve!: (value: T) => void; let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject };
}

beforeEach(() => {
  vi.restoreAllMocks(); localStorage.clear(); sessionStorage.clear();
  useWorkspaceStore.getState().setActiveProjectId(null);
  useWorkspaceStore.setState({ theme: "light", mobilePanel: null, leftCollapsed: false, rightCollapsed: false, lowerCollapsed: false });
  useEditingStore.getState().setProject(null, true); useNavigationStore.getState().setProject(null);
  useInteractionStore.getState().setProject(null); useMinimizationStore.getState().setProject(null);
  useSelectionStore.setState({ projectId: null, projectEpoch: 0, selection: emptySelection(), rangeAnchor: null, inspectionOrder: null, pickingGranularity: "atom" });
  observed.canvas = null; observed.canvasKey = 0; observed.canvasRenders.mockClear(); observed.propertiesRenders.mockClear(); observed.informationRenders.mockClear();
  vi.spyOn(workspacePresentationApi, "read").mockResolvedValue({ schema_version: 1, revision: 0, camera: null, updated_at: null });
  vi.mocked(spatialSelectionInWorker).mockReset().mockImplementation((atoms, seed, distance, granularity, options) => Promise.resolve(
    computeSpatialSelection({ id: 1, atoms, seed, distance, granularity, preserveOrphans: options?.preserveOrphans }).atoms));
});
afterEach(async () => {
  await act(async () => { cleanup(); releases.splice(0).reverse().forEach(release => { release(); }); clients.splice(0).forEach(client => { client.clear(); }); await Promise.resolve(); });
  vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear();
});

function projection(entry: Project["entries"][number], index: number): StructureProjection {
  const base = proteinStructure();
  const atom = (id: number, element: string, x: number, residue_id: number | null) => ({ ...base.atoms[0], id,
    name: id === 7 ? "H1" : id === 90 ? "Orphan" : "CA", element, residue_id, coordinates: [x, 0, 0] as [number, number, number], formal_charge: 0 });
  const structure = { ...base, title: `Declared synthetic ${entry.id}`, chains: [{ ...base.chains[0], id: 0 }],
    residues: [{ ...base.residues[0], id: 0, chain_id: 0, author_number: 0 }],
    atoms: [atom(0, "C", index * 3, 0), atom(7, "H", index * 3 + 1, 0), ...(index === 0 ? [atom(90, "O", 0, null)] : [])],
    bonds: [], conformers: [], warnings: [] };
  return { entry_id: entry.id, artifact_id: entry.current_artifact_id!, structure, hierarchy: componentHierarchy(structure), viewer: { format: "mmcif", data: "declared synthetic selection projection" } };
}

async function setup(options: { count?: number; seed?: Selection; warm?: boolean; beforeRender?: () => void } = {}) {
  const entries = Array.from({ length: options.count ?? 2 }, (_, index) => ({ ...molecularEntry(String.fromCharCode(65 + index), `Entry ${String.fromCharCode(65 + index)}`, "protein"),
    visible: false, locked: true, atom_ids: index === 0 ? [0, 7, 90] : [0, 7], atom_count: index === 0 ? 3 : 2, bond_count: 0, residue_count: 1 }));
  const project = molecularProject(entries), other = { ...molecularProject([]), id: "other-project" };
  const server = new Map([[project.id, project], [other.id, other]]);
  const sources = new Map(entries.map((entry, index) => [entry.id, projection(entry, index)]));
  const query = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } }); clients.push(query);
  query.setQueryData(["project", project.id], project); query.setQueryData(["project", other.id], other);
  if (options.warm) sources.forEach(source => { query.setQueryData(structureQueryKey(project.id, source.entry_id, source.artifact_id), source); });
  const reads = vi.spyOn(molecularApi, "structure").mockImplementation((_id, entry, artifact) => {
    const source = sources.get(entry);
    return source?.artifact_id === artifact ? Promise.resolve(source) : Promise.reject(new Error("Synthetic complete source unavailable"));
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(input => {
    const path = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const current = [...server.values()].find(value => path.endsWith(`/projects/${value.id}`));
    return Promise.resolve(Response.json(current ?? (path === "/api/v1/projects" ? [...server.values()].map(value => ({ ...value, entry_count: value.entries.length })) : [])));
  });
  useWorkspaceStore.getState().setActiveProjectId(project.id); options.beforeRender?.();
  const view = render(<QueryClientProvider client={query}><App /></QueryClientProvider>);
  await waitFor(() => expect(useSelectionStore.getState().projectId).toBe(project.id));
  act(() => { useSelectionStore.getState().replace(options.seed ?? selected(ref("A", 0))); });
  const user = userEvent.setup();
  const publishProject = (next: Project) => { server.set(next.id, next); query.setQueryData(["project", next.id], next); };
  return { project, other, query, sources, reads, user, view, publishProject,
    remountCanvas: () => { observed.canvasKey++; view.rerender(<QueryClientProvider client={query}><App /></QueryClientProvider>); } };
}
async function open(user: ReturnType<typeof userEvent.setup>) {
  const launcher = screen.getByRole("button", { name: "Selection tools" });
  act(() => { launcher.focus(); }); await user.keyboard("{Enter}");
  const dialog = await screen.findByRole("dialog", { name: "Selection tools" });
  await waitFor(() => expect(within(dialog).getByRole("heading", { name: "Selection tools" })).toHaveFocus());
  return dialog;
}
async function predicate(user: ReturnType<typeof userEvent.setup>, value: string, field = "element") {
  await user.selectOptions(screen.getByLabelText("Select by"), field);
  await user.clear(screen.getByLabelText("Value")); await user.type(screen.getByLabelText("Value"), value);
  await user.click(screen.getByRole("button", { name: "Apply query" }));
}
function status() { return within(screen.getByRole("dialog", { name: "Selection tools" })).getByRole("status"); }

describe("App-owned complete Selection tools workflow", () => {
  it("opens without source reads and keeps form/progress/cache updates below App and Properties", async () => {
    const f = await setup({ count: 6 }); const held = f.project.entries.map(() => deferred<StructureProjection>());
    f.reads.mockImplementation((_id, entry) => held[f.project.entries.findIndex(value => value.id === entry)].promise);
    await open(f.user); expect(f.reads).not.toHaveBeenCalled();
    const canvas = observed.canvasRenders.mock.calls.length, properties = observed.propertiesRenders.mock.calls.length;
    await f.user.clear(screen.getByLabelText("Value")); await f.user.type(screen.getByLabelText("Value"), "C"); await f.user.selectOptions(screen.getByLabelText("Select by"), "element");
    expect(observed.canvasRenders).toHaveBeenCalledTimes(canvas); expect(observed.propertiesRenders).toHaveBeenCalledTimes(properties);
    await f.user.click(screen.getByRole("button", { name: "Apply query" })); await waitFor(() => expect(f.reads).toHaveBeenCalledTimes(4));
    expect(status()).toHaveTextContent("Loading selection inputs… 0 of 6");
    await act(async () => { held[0].resolve(f.sources.get("A")!); await held[0].promise; });
    await waitFor(() => expect(f.reads).toHaveBeenCalledTimes(5)); expect(status()).toHaveTextContent("1 of 6");
    expect(observed.canvasRenders).toHaveBeenCalledTimes(canvas); expect(observed.propertiesRenders).toHaveBeenCalledTimes(properties);
    await f.user.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => { held.slice(1).forEach((pending, index) => pending.resolve(f.sources.get(f.project.entries[index + 1].id)!)); await Promise.all(held.map(value => value.promise)); });
    expect(f.reads).toHaveBeenCalledTimes(5); expect(ids()).toEqual(["A:0"]);
    expect(observed.canvasRenders).toHaveBeenCalledTimes(canvas); expect(observed.propertiesRenders).toHaveBeenCalledTimes(properties);
  });

  it.each(["replace", "add", "subtract", "toggle"] as const)("applies the entire hidden/filtered/locked predicate operand with %s mode", async mode => {
    const f = await setup({ seed: selected(ref("A", 0), ref("A", 7)) });
    const search = screen.getByRole("searchbox", { name: "Search entry names" });
    await f.user.clear(search); await f.user.type(search, "Entry A"); expect(search).toHaveValue("Entry A");
    await waitFor(() => expect(screen.queryByText("Entry B", { exact: true })).toBeNull());
    await open(f.user); await f.user.click(within(screen.getByRole("group", { name: "Selection operation mode" })).getByRole("button", { name: mode[0].toUpperCase() + mode.slice(1) }));
    await predicate(f.user, "H");
    const expected = mode === "replace" ? ["A:7", "B:7"] : mode === "subtract" ? ["A:0"] : ["A:0", "A:7", "B:7"];
    await waitFor(() => expect(ids()).toEqual(expected));
    expect(f.reads.mock.calls.map(call => call[1]).sort()).toEqual(["A", "B"]);
    expect(f.project.entries.every(entry => entry.locked && !entry.visible)).toBe(true);
    expect(status()).toHaveTextContent(`Selected ${expected.length} ${expected.length === 1 ? "atom" : "atoms"}.`);
    expect(screen.getByRole("dialog", { name: "Selection tools" })).toBeVisible();
  });

  it.each(["cancel", "close", "foreign-pick", "revision", "artifact", "ABA"] as const)("retires held loading on %s without partial publication or new admissions", async retirement => {
    const f = await setup({ count: 6 }); const held = f.project.entries.slice(0, 4).map(() => deferred<StructureProjection>());
    f.reads.mockImplementation((_id, entry) => held[f.project.entries.findIndex(value => value.id === entry)].promise);
    await open(f.user); await predicate(f.user, "H"); await waitFor(() => expect(f.reads).toHaveBeenCalledTimes(4));
    if (retirement === "cancel") await f.user.click(screen.getByRole("button", { name: "Cancel" }));
    if (retirement === "close") await f.user.click(screen.getByRole("button", { name: "Close selection tools" }));
    if (retirement === "foreign-pick") act(() => { useSelectionStore.getState().replace(selected(ref("B", 7))); });
    if (retirement === "revision" || retirement === "artifact") act(() => { f.publishProject({ ...f.project, revision: retirement === "revision" ? 3 : 2,
      entries: f.project.entries.map((entry, index) => retirement === "artifact" && index === 0 ? { ...entry, current_artifact_id: "replaced-A" } : entry) }); });
    if (retirement === "ABA") act(() => { useWorkspaceStore.getState().setActiveProjectId(f.other.id); useWorkspaceStore.getState().setActiveProjectId(f.project.id); });
    const current = useSelectionStore.getState().selection;
    await act(async () => { held.forEach((pending, index) => pending.resolve(f.sources.get(f.project.entries[index].id)!)); await Promise.all(held.map(value => value.promise)); });
    await waitFor(() => expect(f.query.getQueryData(structureQueryKey(f.project.id, "D", "current-D"))).toBe(f.sources.get("D")));
    expect(f.reads).toHaveBeenCalledTimes(4); expect(useSelectionStore.getState().selection).toBe(current);
    if (retirement !== "close" && retirement !== "ABA") expect(status()).not.toHaveTextContent("Selected");
    else expect(screen.queryByRole("dialog", { name: "Selection tools" })).toBeNull();
  });

  it("lets a fresh UI query supersede cancelled work while sharing its already admitted source reads", async () => {
    const f = await setup({ count: 6 }); const held = f.project.entries.slice(0, 4).map(() => deferred<StructureProjection>());
    f.reads.mockImplementation((_id, entry) => {
      const index = f.project.entries.findIndex(value => value.id === entry); return index < 4 ? held[index].promise : Promise.resolve(f.sources.get(entry)!);
    });
    await open(f.user); await predicate(f.user, "H"); await waitFor(() => expect(f.reads).toHaveBeenCalledTimes(4));
    await f.user.click(screen.getByRole("button", { name: "Cancel" })); await predicate(f.user, "C");
    expect(f.reads).toHaveBeenCalledTimes(4);
    await act(async () => { held.forEach((pending, index) => pending.resolve(f.sources.get(f.project.entries[index].id)!)); await Promise.all(held.map(value => value.promise)); });
    await waitFor(() => expect(ids()).toEqual(["A:0", "B:0", "C:0", "D:0", "E:0", "F:0"]));
    expect(f.reads).toHaveBeenCalledTimes(6); expect(status()).toHaveTextContent("Selected 6 atoms.");
  });

  it.each(["middle-source", "worker", "coordinates"] as const)("preserves the complete prior selection after a %s failure", async failure => {
    const f = await setup({ count: failure === "middle-source" ? 6 : 2 }); const before = useSelectionStore.getState().selection;
    const held = deferred<StructureProjection>();
    if (failure === "middle-source") f.reads.mockImplementation((_id, entry) => entry === "B" ? Promise.reject(new Error("Synthetic middle source failed")) : held.promise);
    if (failure === "worker") vi.mocked(spatialSelectionInWorker).mockRejectedValueOnce(new Error("Synthetic worker failed"));
    if (failure === "coordinates") f.sources.get("B")!.structure.atoms[0].coordinates[0] = NaN;
    await open(f.user);
    if (failure === "middle-source") await predicate(f.user, "H");
    else await f.user.click(screen.getByRole("button", { name: "Run distance selection" }));
    await waitFor(() => expect(status()).toHaveTextContent("Selection unchanged."));
    expect(within(screen.getByRole("dialog", { name: "Selection tools" })).getByRole("alert")).toBeVisible();
    expect(useSelectionStore.getState().selection).toBe(before);
    if (failure === "coordinates") expect(spatialSelectionInWorker).not.toHaveBeenCalled();
    if (failure === "middle-source") expect(f.reads.mock.calls.every(call => !["E", "F"].includes(call[1]))).toBe(true);
    if (failure === "middle-source") await act(async () => { held.reject(new Error("Synthetic already-admitted shared read failed later")); await held.promise.catch(() => {}); });
  });

  it("keeps zero-inclusive general Within distinct from positive residue expansion with orphan seed union", async () => {
    const f = await setup({ seed: selected(ref("A", 90)) }); await open(f.user);
    await f.user.clear(screen.getByLabelText("Within (Å)")); await f.user.type(screen.getByLabelText("Within (Å)"), "0");
    await f.user.selectOptions(screen.getByLabelText("Result"), "residue"); await f.user.click(screen.getByRole("button", { name: "Run distance selection" }));
    await waitFor(() => expect(ids()).toEqual(["A:0", "A:7"]));
    expect(vi.mocked(spatialSelectionInWorker).mock.calls[0][4]?.preserveOrphans).toBe(false);
    act(() => { useSelectionStore.getState().replace(selected(ref("A", 90))); });
    const expand = observed.canvas!.onExpandDistance!; const before = useSelectionStore.getState().selection;
    await expect(expand(0, "residue", new AbortController().signal)).rejects.toThrow("invalid"); expect(useSelectionStore.getState().selection).toBe(before);
    let count = 0; await act(async () => { count = await observed.canvas!.onExpandDistance!(3, "residue", new AbortController().signal); });
    expect(count).toBe(5); expect(ids()).toEqual(["A:0", "A:7", "A:90", "B:0", "B:7"]);
    expect(vi.mocked(spatialSelectionInWorker).mock.lastCall?.[4]?.preserveOrphans).toBe(true);
  });

  it("binds external cancellation to its own expansion generation and ignores a superseded signal", async () => {
    const f = await setup({ warm: true }); const first = deferred<AtomReference[]>(), second = deferred<AtomReference[]>();
    vi.mocked(spatialSelectionInWorker).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const oldAbort = new AbortController(), currentAbort = new AbortController(); let old!: Promise<unknown>, current!: Promise<number>;
    act(() => { old = observed.canvas!.onExpandDistance!(1, "atom", oldAbort.signal).catch((error: unknown) => error); });
    await waitFor(() => expect(spatialSelectionInWorker).toHaveBeenCalledOnce());
    act(() => { current = observed.canvas!.onExpandDistance!(3, "atom", currentAbort.signal); oldAbort.abort(); });
    await waitFor(() => expect(spatialSelectionInWorker).toHaveBeenCalledTimes(2));
    expect(await old).toBeInstanceOf(DOMException);
    await act(async () => { second.resolve([ref("A", 0), ref("A", 7), ref("A", 90), ref("B", 0)]); expect(await current).toBe(4); });
    const published = useSelectionStore.getState().selection;
    await act(async () => { first.resolve([ref("B", 7)]); await first.promise; }); expect(useSelectionStore.getState().selection).toBe(published);
    const held = deferred<AtomReference[]>(); vi.mocked(spatialSelectionInWorker).mockReturnValueOnce(held.promise);
    const activeAbort = new AbortController(); let cancelled!: Promise<unknown>;
    act(() => { cancelled = observed.canvas!.onExpandDistance!(1, "atom", activeAbort.signal).catch((error: unknown) => error); });
    await waitFor(() => expect(spatialSelectionInWorker).toHaveBeenCalledTimes(3)); act(() => { activeAbort.abort(); });
    expect(await cancelled).toBeInstanceOf(DOMException); expect(useSelectionStore.getState().selection).toBe(published);
    held.resolve([ref("B", 7)]); expect(f.reads).not.toHaveBeenCalled();
  });

  it("refuses saved root selection callbacks during earlier-subscriber hidden ABA and accepts a fresh current gesture", async () => {
    let armed = false, stage = 0; let rejected: Promise<unknown> | undefined;
    const f = await setup({ beforeRender: () => { releases.push(useWorkspaceStore.subscribe(() => {
      const id = useWorkspaceStore.getState().activeProjectId;
      if (armed && stage === 0 && id === "other-project") { stage = 1; useWorkspaceStore.getState().setActiveProjectId("project-1"); }
      else if (armed && stage === 1 && id === "project-1") {
        stage = 2; oldOpen!(); rejected = oldExpand!(1, "atom", new AbortController().signal).catch((error: unknown) => error);
      }
    })); } });
    await open(f.user); const oldOpen = observed.canvas!.onSelectionTools, oldExpand = observed.canvas!.onExpandDistance; armed = true;
    act(() => { useWorkspaceStore.getState().setActiveProjectId(f.other.id); });
    expect(stage).toBe(2); expect(await rejected).toBeInstanceOf(Error); expect(f.reads).not.toHaveBeenCalled(); expect(spatialSelectionInWorker).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Selection tools" })).toBeNull();
    await open(f.user); await predicate(f.user, "H"); await waitFor(() => expect(ids()).toEqual(["A:7", "B:7"])); expect(f.reads).toHaveBeenCalledTimes(2);
  });

  it("retains task draft and focus ownership when only the Canvas presentation remounts, then closes and reopens deliberately", async () => {
    const f = await setup(); await open(f.user); const value = screen.getByLabelText("Value");
    await f.user.clear(value); await f.user.type(value, "CA");
    expect(value).toHaveValue("CA");
    const oldLauncher = screen.getByRole("button", { name: "Selection tools" });
    act(() => { f.remountCanvas(); });
    expect(oldLauncher.isConnected).toBe(false); expect(value.isConnected).toBe(true); expect(screen.getByLabelText("Value")).toBe(value); expect(value).toHaveValue("CA");
    expect(f.reads).not.toHaveBeenCalled(); await f.user.click(screen.getByRole("button", { name: "Close selection tools" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Selection tools" })).toHaveFocus());
    expect(screen.getByRole("button", { name: "Selection tools" })).toHaveAttribute("aria-expanded", "false");
    await open(f.user); expect(screen.getByLabelText("Value")).toHaveValue(""); expect(f.reads).not.toHaveBeenCalled();
  });
});
