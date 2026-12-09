import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { molecularApi } from "../api/client";
import type { Project, Selection, StructureProjection } from "../api/types";
import { SelectionToolsTask } from "../components/SelectionToolsTask";
import type { SelectionTools as SelectionToolsComponent, SelectionToolsProps } from "../components/SelectionTools";
import { SelectionOperationSession, type SelectionOperationCompute, type SelectionOperationProgress, type SelectionOperationRequest } from "../selection/operationSession";
import { canonicalSelection } from "../selection/selection";
import { useSelectionStore } from "../store/selection";
import { structureQueryKey } from "../structures/query";
import { componentHierarchy, molecularEntry, molecularProject, proteinStructure } from "./molecular-fixtures";

const { toolRenders } = vi.hoisted(() => ({ toolRenders: [] as SelectionToolsProps[] }));
vi.mock("../components/SelectionTools", async importOriginal => {
  const actual = await importOriginal<{ SelectionTools: typeof SelectionToolsComponent }>();
  return { ...actual, SelectionTools: (props: SelectionToolsProps) => {
    toolRenders.push(props);
    return <actual.SelectionTools {...props} />;
  } };
});

const releases: (() => void)[] = [];
afterEach(() => { cleanup(); releases.splice(0).reverse().forEach(release => release()); vi.restoreAllMocks(); toolRenders.length = 0; });
const selected = (...ids: number[]): Selection => canonicalSelection(ids.map(atom_id => ({ structure_id: "a", atom_id })));
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
function projection(entryId = "a"): StructureProjection {
  const template = proteinStructure();
  const structure = { ...template, atoms: template.atoms.slice(0, 2).map((atom, index) => ({ ...atom, id: index + 1, residue_id: 0 })),
    residues: [{ ...template.residues[0], id: 0, chain_id: 0, author_number: 0 }], chains: [{ id: 0, name: "A", entity_type: "polymer" }] };
  return { entry_id: entryId, artifact_id: `current-${entryId}`, structure, hierarchy: componentHierarchy(structure), viewer: { format: "sdf", data: "synthetic" } };
}
function setup(seed: Selection = selected(1), supplied?: SelectionOperationCompute, initialize?: (session: SelectionOperationSession) => void) {
  const entries = ["a", "b"].map(id => ({ ...molecularEntry(id, id, "protein"), visible: false, locked: true, atom_ids: [1, 2], atom_count: 2 }));
  const project = molecularProject(entries), client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  client.setQueryData(["project", project.id], project);
  useSelectionStore.setState({ projectId: project.id, projectEpoch: 4, selection: seed, pickingGranularity: "atom", rangeAnchor: null, inspectionOrder: null });
  const session = new SelectionOperationSession({ readContext: () => ({ activeProjectId: project.id, project: client.getQueryData<Project>(["project", project.id]),
    selectionProjectId: useSelectionStore.getState().projectId, projectEpoch: useSelectionStore.getState().projectEpoch, selection: useSelectionStore.getState().selection }) });
  session.activate(); session.open();
  initialize?.(session);
  releases.push(() => { session.dispose(); client.clear(); });
  const compute = vi.fn<SelectionOperationCompute>(supplied ?? (() => Promise.resolve(selected(2))));
  const reads = vi.spyOn(molecularApi, "structure");
  const before = vi.fn(() => true), close = vi.fn(), focus = vi.fn(), parent = vi.fn(), properties = vi.fn(), visit = {};
  function Properties() { properties(); return <p>Independent properties</p>; }
  function Owner({ presentProject = true }: { presentProject?: boolean }) {
    parent(); const [open, setOpen] = useState(true);
    return <QueryClientProvider client={client}><Properties /><button type="button">Workspace focus</button><SelectionToolsTask session={session} compute={compute} project={presentProject ? project : undefined} open={open} visit={visit}
      beforeOperation={before} onPicking={value => useSelectionStore.getState().setPickingGranularity(value)}
      onClose={() => { close(); setOpen(false); }} onReturnFocus={focus} /></QueryClientProvider>;
  }
  const view = render(<Owner />);
  const put = (value: StructureProjection, keyEntry = value.entry_id, artifact = value.artifact_id) => act(() => { client.setQueryData(structureQueryKey(project.id, keyEntry, artifact), value); });
  return { ...view, project, client, session, compute, reads, before, close, focus, parent, properties, visit, put,
    hideProject: () => view.rerender(<Owner presentProject={false} />) };
}
function counts() {
  const summary = screen.getByLabelText("Current selection summary");
  return (label: string) => within(summary).getByText(label).parentElement!.querySelector("dd")!;
}

describe("application-isolated Selection tools task", () => {
  it("opens and edits drafts without eager projection reads, compute, App or Properties rerenders", async () => {
    const f = setup(), user = userEvent.setup(), parent = f.parent.mock.calls.length, properties = f.properties.mock.calls.length;
    expect(counts()("Atoms")).toHaveTextContent("1"); expect(counts()("Structures")).toHaveTextContent("1");
    expect(counts()("Residues")).toHaveTextContent("—"); expect(counts()("Chains")).toHaveTextContent("—");
    await user.type(screen.getByLabelText("Value"), "CA");
    expect(f.reads).not.toHaveBeenCalled(); expect(f.compute).not.toHaveBeenCalled();
    expect(f.parent).toHaveBeenCalledTimes(parent); expect(f.properties).toHaveBeenCalledTimes(properties);
  });

  it("passes all eight exact predicate fields and retains the open form for repeat queries", async () => {
    const f = setup(), user = userEvent.setup(); await user.type(screen.getByLabelText("Value"), "0");
    for (const field of ["atom_name", "atom_index", "atom_reference", "element", "residue_name", "residue_number", "chain", "structure"]) {
      await user.selectOptions(screen.getByLabelText("Select by"), field);
      await user.click(screen.getByRole("button", { name: "Apply query" }));
      await waitFor(() => expect(f.session.snapshot().phase).toBe("succeeded"));
      expect(f.compute.mock.lastCall?.[0].request).toEqual({ kind: "predicate", field, value: "0", mode: "replace" });
      expect(f.compute.mock.lastCall?.[0].sources.map(value => value.entryId)).toEqual(["a", "b"]);
    }
    expect(f.close).not.toHaveBeenCalled(); expect(screen.getByRole("dialog", { name: "Selection tools" })).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("Selected 1 atom.");
  });

  it.each(["replace", "add", "subtract", "toggle"] as const)("publishes %s through the real central selection reducer", async mode => {
    const f = setup(mode === "subtract" ? selected(1, 2) : selected(1)), user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: mode[0].toUpperCase() + mode.slice(1) })); await user.type(screen.getByLabelText("Value"), "C");
    await user.click(screen.getByRole("button", { name: "Apply query" }));
    await waitFor(() => expect(f.session.snapshot().phase).toBe("succeeded"));
    expect(f.compute.mock.calls[0][0].request).toMatchObject({ mode });
    expect(useSelectionStore.getState().selection.atoms).toEqual((mode === "replace" ? selected(2) : mode === "subtract" ? selected(1) : selected(1, 2)).atoms);
  });

  it("keeps group Toggle semantics for a partially selected operand", async () => {
    const f = setup(selected(1), () => Promise.resolve(selected(1, 2))), user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Toggle" })); await user.type(screen.getByLabelText("Value"), "C");
    await user.click(screen.getByRole("button", { name: "Apply query" })); await waitFor(() => expect(f.session.snapshot().phase).toBe("succeeded"));
    expect(useSelectionStore.getState().selection.atoms).toEqual(selected(1, 2).atoms);
  });

  it("accepts explicit zero within distance, while blank input issues no request", async () => {
    const f = setup(), user = userEvent.setup();
    await user.clear(screen.getByLabelText("Within (Å)")); expect(screen.getByRole("button", { name: "Run distance selection" })).toBeDisabled();
    fireEvent.submit(screen.getByRole("form", { name: "Within distance selection" })); expect(f.compute).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Within (Å)"), "0"); await user.selectOptions(screen.getByLabelText("Result"), "residue");
    await user.click(screen.getByRole("button", { name: "Run distance selection" })); await waitFor(() => expect(f.session.snapshot().phase).toBe("succeeded"));
    expect(f.compute.mock.calls[0][0].request).toEqual({ kind: "within", distance: 0, granularity: "residue", mode: "replace" });
  });

  it("routes Invert and all granularity expansions through the controller without applying a second computation", async () => {
    const f = setup(), user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "Invert selection" }));
    await waitFor(() => expect(f.session.snapshot().phase).toBe("succeeded")); expect(f.compute.mock.lastCall?.[0].request).toEqual({ kind: "invert" });
    for (const granularity of ["residue", "chain", "structure"] as const) {
      await user.click(screen.getByRole("button", { name: `To ${granularity}` })); await waitFor(() => expect(f.session.snapshot().phase).toBe("succeeded"));
      expect(f.compute.mock.lastCall?.[0].request).toEqual({ kind: "expand", granularity });
    }
    expect(f.compute).toHaveBeenCalledTimes(4); expect(f.reads).not.toHaveBeenCalled();
  });

  it("retires current intent before deliberate picking and Clear, leaving no partial computed result", async () => {
    const pending = deferred<Selection>(); let signal!: AbortSignal;
    const f = setup(selected(1), (_capture, value) => { signal = value; return pending.promise; }), user = userEvent.setup();
    const picking = screen.getByRole("group", { name: "Viewer picking granularity" });
    for (const mode of ["atom", "residue", "chain", "structure"] as const) { await user.click(within(picking).getByRole("button", { name: mode[0].toUpperCase() + mode.slice(1) })); expect(useSelectionStore.getState().pickingGranularity).toBe(mode); }
    await user.type(screen.getByLabelText("Value"), "C"); await user.click(screen.getByRole("button", { name: "Apply query" }));
    await user.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(signal.aborted).toBe(true); expect(useSelectionStore.getState().selection.atoms).toEqual([]);
    await act(async () => { pending.resolve(selected(2)); await pending.promise; }); expect(useSelectionStore.getState().selection.atoms).toEqual([]);
    expect(f.close).not.toHaveBeenCalled();
  });

  it("keeps 1000 operation progress notifications below App and Properties", async () => {
    const pending = deferred<Selection>(); let report!: (value: SelectionOperationProgress) => boolean;
    const f = setup(selected(1), (_capture, _signal, progress) => { report = progress; return pending.promise; }), user = userEvent.setup();
    await user.type(screen.getByLabelText("Value"), "C"); await user.click(screen.getByRole("button", { name: "Apply query" }));
    const parent = f.parent.mock.calls.length, properties = f.properties.mock.calls.length;
    act(() => { for (let i = 0; i < 1000; i++) expect(report({ stage: "loading", completed: 1, total: 2 })).toBe(true); });
    expect(screen.getByRole("status")).toHaveTextContent("Loading selection inputs… 1 of 2");
    expect(f.parent).toHaveBeenCalledTimes(parent); expect(f.properties).toHaveBeenCalledTimes(properties);
    await act(async () => { pending.resolve(selected(2)); await pending.promise; });
  });

  it("keyboard Cancel preserves the selection and draft and returns to the originating operation", async () => {
    const pending = deferred<Selection>(); let signal!: AbortSignal;
    const f = setup(selected(1), (_capture, value) => { signal = value; return pending.promise; }), user = userEvent.setup();
    const apply = screen.getByRole("button", { name: "Apply query" }), draft = screen.getByLabelText("Value");
    const original = useSelectionStore.getState().selection;
    await user.type(draft, "C");
    await user.click(apply);
    act(() => screen.getByRole("button", { name: "Cancel" }).focus());
    await user.keyboard("{Enter}");
    expect(signal.aborted).toBe(true);
    expect(useSelectionStore.getState().selection).toBe(original);
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    expect(apply).toBeEnabled();
    expect(apply).toHaveFocus();
    expect(draft).toHaveValue("C");
    expect(screen.getByRole("dialog", { name: "Selection tools" })).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("Selection operation cancelled.");
    expect(f.close).not.toHaveBeenCalled();
    await act(async () => { pending.resolve(selected(2)); await pending.promise; }); expect(useSelectionStore.getState().selection).toBe(original);
    expect(screen.getByRole("status")).toHaveTextContent("Selection operation cancelled.");
  });

  it.each(["Cancel", "Workspace focus"] as const)("keeps result focus scoped when %s is focused", async focusedName => {
    const pending = deferred<Selection>();
    const f = setup(selected(1), () => pending.promise), user = userEvent.setup();
    const invert = screen.getByRole("button", { name: "Invert selection" });
    await user.click(invert);
    const focused = screen.getByRole("button", { name: focusedName });
    act(() => focused.focus());
    await act(async () => { pending.resolve(selected(2)); await pending.promise; });
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    expect(f.session.snapshot().phase).toBe("succeeded");
    expect(screen.getByRole("status")).toHaveTextContent("Selected 1 atom.");
    expect(focusedName === "Cancel" ? invert : focused).toHaveFocus();
  });

  it("explicit owned Close cancels computation, preserves selection and delegates captured-visit focus", async () => {
    const pending = deferred<Selection>(); let signal!: AbortSignal;
    const f = setup(selected(1), (_capture, value) => { signal = value; return pending.promise; }), user = userEvent.setup();
    const original = useSelectionStore.getState().selection; await user.type(screen.getByLabelText("Value"), "C"); await user.click(screen.getByRole("button", { name: "Apply query" }));
    await user.click(screen.getByRole("button", { name: "Close selection tools" }));
    expect(signal.aborted).toBe(true); expect(f.session.snapshot().phase).toBe("closed"); expect(useSelectionStore.getState().selection).toBe(original);
    await waitFor(() => expect(f.focus).toHaveBeenCalledExactlyOnceWith(f.visit)); expect(f.close).toHaveBeenCalledOnce();
  });

  it.each(["Close", "Cancel"] as const)("keeps %s usable when canonical project data disappears during owned work", async action => {
    const pending = deferred<Selection>(); let signal!: AbortSignal;
    const f = setup(selected(1), (_capture, value) => { signal = value; return pending.promise; }), user = userEvent.setup();
    const original = useSelectionStore.getState().selection;
    await user.type(screen.getByLabelText("Value"), "C"); await user.click(screen.getByRole("button", { name: "Apply query" }));
    act(() => { f.client.removeQueries({ queryKey: ["project", f.project.id], exact: true }); });
    f.hideProject();
    expect(f.session.snapshot().ticket?.projectId).toBe(f.project.id);
    expect(screen.getByRole("button", { name: "Apply query" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: action === "Close" ? "Close selection tools" : "Cancel" }));
    expect(signal.aborted).toBe(true); expect(useSelectionStore.getState().selection).toBe(original);
    if (action === "Close") {
      expect(f.session.snapshot().phase).toBe("closed"); expect(f.close).toHaveBeenCalledOnce();
      await waitFor(() => expect(f.focus).toHaveBeenCalledExactlyOnceWith(f.visit));
    } else {
      expect(f.session.snapshot().phase).toBe("idle"); expect(f.close).not.toHaveBeenCalled(); expect(f.focus).not.toHaveBeenCalled();
      expect(screen.getByRole("dialog", { name: "Selection tools" })).toBeVisible();
      expect(screen.getByRole("heading", { name: "Selection tools" })).toHaveFocus();
    }
    await act(async () => { pending.resolve(selected(2)); await pending.promise; });
    expect(useSelectionStore.getState().selection).toBe(original);
    expect(f.compute).toHaveBeenCalledOnce(); expect(f.reads).not.toHaveBeenCalled();
  });

  it("refuses saved Close and Cancel callbacks after a newer ticket owns running work", async () => {
    const f = setup(), pending = deferred<Selection>(), old = toolRenders.at(-1)!;
    let signal!: AbortSignal;
    act(() => {
      const ticket = f.session.retireIntent()!;
      void f.session.run(ticket, { kind: "invert" }, (_capture, value) => { signal = value; return pending.promise; });
    });
    const newer = f.session.snapshot();
    act(() => { old.onCancel(); old.onClose(); old.onReturnFocus?.(f.visit); });
    expect(signal.aborted).toBe(false); expect(f.session.snapshot()).toBe(newer);
    expect(f.close).not.toHaveBeenCalled(); expect(f.focus).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Selection tools" })).toBeVisible();
    await act(async () => { pending.resolve(selected(2)); await pending.promise; });
    expect(useSelectionStore.getState().selection.atoms).toEqual(selected(2).atoms); expect(f.reads).not.toHaveBeenCalled();
  });

  it("does not close newer work opened synchronously by the old operation's abort listener", async () => {
    const f = setup(), first = deferred<Selection>(), next = deferred<Selection>(), user = userEvent.setup();
    let nextSignal!: AbortSignal;
    act(() => {
      void f.session.run(f.session.snapshot().ticket!, { kind: "invert" }, (_capture, signal) => {
        signal.addEventListener("abort", () => {
          const ticket = f.session.open();
          if (ticket) void f.session.run(ticket, { kind: "invert" }, (_nextCapture, value) => { nextSignal = value; return next.promise; });
        }, { once: true });
        return first.promise;
      });
    });
    await user.click(screen.getByRole("button", { name: "Close selection tools" }));
    expect(nextSignal.aborted).toBe(false); expect(f.session.snapshot().phase).toBe("running");
    expect(f.close).not.toHaveBeenCalled(); expect(f.focus).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Selection tools" })).toBeVisible();
    await act(async () => { next.resolve(selected(2)); first.resolve(selected(1)); await Promise.all([next.promise, first.promise]); });
    expect(useSelectionStore.getState().selection.atoms).toEqual(selected(2).atoms); expect(f.reads).not.toHaveBeenCalled();
  });

  it.each(["closed", "inactive"] as const)("dismisses an inert %s null-ticket presentation without changing session state", async phase => {
    const f = setup(selected(1), undefined, session => phase === "closed" ? session.close() : session.deactivate()), user = userEvent.setup();
    const original = useSelectionStore.getState().selection, state = f.session.snapshot();
    f.hideProject();
    await user.click(screen.getByRole("button", { name: "Close selection tools" }));
    expect(f.session.snapshot()).toBe(state); expect(useSelectionStore.getState().selection).toBe(original);
    expect(f.close).toHaveBeenCalledOnce(); await waitFor(() => expect(f.focus).toHaveBeenCalledExactlyOnceWith(f.visit));
    expect(f.compute).not.toHaveBeenCalled(); expect(f.reads).not.toHaveBeenCalled();
  });

  it("refuses a saved null-ticket Close callback after another null-ticket snapshot replaces it", async () => {
    const f = setup(selected(1), undefined, session => session.close()), old = toolRenders.at(-1)!, user = userEvent.setup();
    const before = f.session.snapshot(); act(() => { f.session.cancel(); });
    const newer = f.session.snapshot(); expect(newer).not.toBe(before); expect(newer.ticket).toBeNull(); expect(newer.phase).toBe("closed");
    act(() => { old.onClose(); old.onReturnFocus?.(f.visit); });
    expect(f.session.snapshot()).toBe(newer); expect(f.close).not.toHaveBeenCalled(); expect(f.focus).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Selection tools" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Close selection tools" }));
    expect(f.session.snapshot()).toBe(newer); expect(f.close).toHaveBeenCalledOnce(); expect(f.reads).not.toHaveBeenCalled();
  });

  it("refuses a stale command when beforeOperation changes the task ticket", async () => {
    const f = setup(), user = userEvent.setup(); await user.type(screen.getByLabelText("Value"), "C");
    f.before.mockImplementation(() => { f.session.retireIntent(); return true; });
    await user.click(screen.getByRole("button", { name: "Apply query" })); expect(f.compute).not.toHaveBeenCalled();
    expect(useSelectionStore.getState().selection.atoms).toEqual(selected(1).atoms);
  });

  it("lets a newer reentrant operation win over a draft change or Clear", async () => {
    const f = setup(), first = deferred<Selection>(), next = deferred<Selection>();
    const request: SelectionOperationRequest = { kind: "predicate", field: "element", value: "C", mode: "replace" };
    let replacements = 0, replaceOnIdle = false;
    releases.push(f.session.subscribe(() => {
      const state = f.session.snapshot();
      if (!replaceOnIdle || state.phase !== "idle" || !state.ticket) return;
      replaceOnIdle = false; replacements++;
      void f.session.run(state.ticket, request, () => next.promise);
    }));
    const initial = f.session.snapshot().ticket!;
    act(() => {
      void f.session.run(initial, request, (_capture, signal) => {
        signal.addEventListener("abort", () => { replaceOnIdle = true; }, { once: true });
        return first.promise;
      });
      fireEvent.change(screen.getByLabelText("Value"), { target: { value: "retired draft" } });
    });
    expect(replacements).toBe(1); expect(f.session.snapshot().phase).toBe("running"); expect(screen.getByLabelText("Value")).toHaveValue("");
    await act(async () => { next.resolve(selected(2)); await next.promise; });
    expect(useSelectionStore.getState().selection.atoms).toEqual(selected(2).atoms);
  });

  it("does not overwrite a newer same-ticket operation started by a Clear abort listener", async () => {
    const first = deferred<Selection>(), next = deferred<Selection>(); const f = setup(), user = userEvent.setup();
    const request: SelectionOperationRequest = { kind: "predicate", field: "element", value: "C", mode: "replace" };
    let replaceOnIdle = false;
    releases.push(f.session.subscribe(() => {
      const state = f.session.snapshot();
      if (!replaceOnIdle || state.phase !== "idle" || !state.ticket) return;
      replaceOnIdle = false; void f.session.run(state.ticket, request, () => next.promise);
    }));
    act(() => { void f.session.run(f.session.snapshot().ticket!, request, (_capture, signal) => {
      signal.addEventListener("abort", () => { replaceOnIdle = true; }, { once: true }); return first.promise;
    }); });
    await user.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(f.session.snapshot().phase).toBe("running"); expect(useSelectionStore.getState().selection.atoms).toEqual(selected(1).atoms);
    await act(async () => { next.resolve(selected(2)); await next.promise; }); expect(useSelectionStore.getState().selection.atoms).toEqual(selected(2).atoms);
  });

  it("does not adopt a newer idle generation even when its ticket and phase match the retirement result", async () => {
    const f = setup(), first = deferred<Selection>(), next = deferred<Selection>(), user = userEvent.setup();
    const original = useSelectionStore.getState().selection;
    const request: SelectionOperationRequest = { kind: "predicate", field: "element", value: "C", mode: "replace" };
    let replaceOnIdle = false, newerIntent = false;
    releases.push(f.session.subscribe(() => {
      const state = f.session.snapshot();
      if (!replaceOnIdle || state.phase !== "idle" || !state.ticket) return;
      replaceOnIdle = false;
      void f.session.run(state.ticket, request, () => next.promise);
      f.session.cancel(); newerIntent = true;
    }));
    act(() => { void f.session.run(f.session.snapshot().ticket!, request, (_capture, signal) => {
      signal.addEventListener("abort", () => { replaceOnIdle = true; }, { once: true }); return first.promise;
    }); });
    await user.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(newerIntent).toBe(true); expect(f.session.snapshot().phase).toBe("idle");
    expect(useSelectionStore.getState().selection).toBe(original);
    expect(f.close).not.toHaveBeenCalled();
  });

  it("uses cache-only complete hierarchy facts, including residue/chain ID zero and genuine orphan zero counts", () => {
    const f = setup(); f.put(projection()); expect(counts()("Residues")).toHaveTextContent("1"); expect(counts()("Chains")).toHaveTextContent("1");
    const orphan = projection(); orphan.structure.atoms = orphan.structure.atoms.map(atom => ({ ...atom, residue_id: null }));
    f.put(orphan); expect(counts()("Residues")).toHaveTextContent("0"); expect(counts()("Chains")).toHaveTextContent("0");
    expect(f.reads).not.toHaveBeenCalled();
  });

  it.each(["seed", "wrong-artifact", "missing-atom", "extra-atom", "duplicate-atom", "duplicate-residue", "duplicate-chain", "missing-residue", "missing-chain"])("keeps whole hierarchy totals unavailable for %s source facts", kind => {
    const f = setup(), data = projection();
    if (kind === "seed") data.projection_state = "coordinate-seed";
    if (kind === "wrong-artifact") data.artifact_id = "older-artifact";
    if (kind === "missing-atom") data.structure.atoms = data.structure.atoms.slice(0, 1);
    if (kind === "extra-atom") data.structure.atoms.push({ ...data.structure.atoms[0], id: 99 });
    if (kind === "duplicate-atom") data.structure.atoms[1] = { ...data.structure.atoms[1], id: 1 };
    if (kind === "duplicate-residue") data.structure.residues.push({ ...data.structure.residues[0] });
    if (kind === "duplicate-chain") data.structure.chains.push({ ...data.structure.chains[0] });
    if (kind === "missing-residue") data.structure.residues = [];
    if (kind === "missing-chain") data.structure.chains = [];
    f.put(data, "a", "current-a"); expect(counts()("Residues")).toHaveTextContent("—"); expect(counts()("Chains")).toHaveTextContent("—"); expect(f.reads).not.toHaveBeenCalled();
  });

  it("retires stale-artifact totals on canonical cache change before App rerenders", () => {
    const f = setup(); f.put(projection()); const parent = f.parent.mock.calls.length;
    act(() => { f.client.setQueryData(["project", f.project.id], { ...f.project, entries: f.project.entries.map(entry => entry.id === "a" ? { ...entry, current_artifact_id: "next-a" } : entry) }); });
    expect(counts()("Residues")).toHaveTextContent("—");
    f.put(projection()); expect(counts()("Residues")).toHaveTextContent("—");
    const fresh = { ...projection(), artifact_id: "next-a" }; f.put(fresh);
    expect(counts()("Residues")).toHaveTextContent("1"); expect(f.parent).toHaveBeenCalledTimes(parent); expect(f.reads).not.toHaveBeenCalled();
  });

  it("does not certify hierarchy totals from old props after canonical project context is removed", () => {
    const f = setup(); f.put(projection()); expect(counts()("Residues")).toHaveTextContent("1");
    act(() => { f.client.removeQueries({ queryKey: ["project", f.project.id], exact: true }); });
    expect(counts()("Residues")).toHaveTextContent("—"); expect(counts()("Chains")).toHaveTextContent("—");
    expect(counts()("Atoms")).toHaveTextContent("1");
    act(() => { f.client.setQueryData(["project", f.project.id], f.project); });
    expect(counts()("Residues")).toHaveTextContent("1"); expect(f.reads).not.toHaveBeenCalled();
  });

  it("never turns one missing selected source into a partial total or failed compute into partial success", async () => {
    const seed = canonicalSelection([{ structure_id: "a", atom_id: 1 }, { structure_id: "b", atom_id: 1 }]);
    const f = setup(seed, () => Promise.reject(new Error("Required source failed."))), user = userEvent.setup();
    f.put(projection("a")); expect(counts()("Residues")).toHaveTextContent("—");
    f.put(projection("b")); expect(counts()("Residues")).toHaveTextContent("2"); expect(counts()("Chains")).toHaveTextContent("2");
    const original = useSelectionStore.getState().selection; await user.type(screen.getByLabelText("Value"), "C"); await user.click(screen.getByRole("button", { name: "Apply query" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Required source failed."); expect(screen.getByRole("status")).toHaveTextContent("Selection unchanged.");
    expect(useSelectionStore.getState().selection).toBe(original);
  });
});
