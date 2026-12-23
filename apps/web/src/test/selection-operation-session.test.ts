import { present, recordingEntry } from "./trajectoryDisplayFixture";
import { retireFrame } from "../trajectory/presented";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Project, Selection } from "../api/types";
import { SelectionOperationSession, type SelectionOperationCapture, type SelectionOperationCompute,
  type SelectionOperationProgress, type SelectionOperationRequest } from "../selection/operationSession";
import { canonicalSelection } from "../selection/selection";
import { useSelectionStore } from "../store/selection";
import { useWorkspaceStore } from "../store/workspace";
import { molecularEntry, molecularProject } from "./molecular-fixtures";

const refs = (...ids: number[]) => ids.map(atom_id => ({ structure_id: "protein", atom_id }));
const selected = (...ids: number[]) => canonicalSelection(refs(...ids));
const predicate: SelectionOperationRequest = { kind: "predicate", field: "element", value: "C", mode: "replace" };
const deferred = <T,>() => {
  let resolve!: (value: T) => void; let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const cleanup: (() => void)[] = [];
afterEach(() => { cleanup.splice(0).reverse().forEach(run => { run(); }); });

function setup(before?: () => void, workspace = false) {
  let project: Project = molecularProject();
  let activeProjectId: string | null = project.id;
  if (workspace) useWorkspaceStore.getState().setActiveProjectId(project.id);
  useSelectionStore.setState({ projectId: project.id, projectEpoch: 3, selection: selected(1), rangeAnchor: null, inspectionOrder: null });
  before?.();
  let includeVisit = true;
  const session = new SelectionOperationSession({ readContext: () => ({ activeProjectId: workspace ? useWorkspaceStore.getState().activeProjectId : activeProjectId, project,
    ...(workspace && includeVisit ? { workspaceVisit: useWorkspaceStore.getState().projectVisit } : {}),
    selectionProjectId: useSelectionStore.getState().projectId, projectEpoch: useSelectionStore.getState().projectEpoch,
    selection: useSelectionStore.getState().selection }) });
  session.activate();
  if (workspace) cleanup.push(useWorkspaceStore.subscribe(() => { session.observeContext(); }));
  const ticket = session.open()!;
  cleanup.push(() => { session.dispose(); });
  return { session, ticket, get project() { return project; }, setProject: (value: Project) => { project = value; },
    setActive: (value: string | null) => { if (workspace) useWorkspaceStore.getState().setActiveProjectId(value); else activeProjectId = value; },
    omitVisit: (omit: boolean) => { includeVisit = !omit; }, store: () => useSelectionStore.getState() };
}

describe("transient selection operation ownership", () => {
  it("refuses hidden workspace ABA admission from an earlier subscriber before its observer runs", async () => {
    let stage = 0; let result: Promise<unknown> | undefined; const compute = vi.fn<SelectionOperationCompute>();
    const h = setup(() => { cleanup.push(useWorkspaceStore.subscribe(() => {
      const id = useWorkspaceStore.getState().activeProjectId;
      if (stage === 0 && id === "B") { stage = 1; useWorkspaceStore.getState().setActiveProjectId("project-1"); }
      else if (stage === 1 && id === "project-1") { stage = 2; result = h.session.run(h.ticket, predicate, compute); }
    })); }, true);
    const seed = h.store().selection; h.setActive("B");
    expect(await result).toEqual({ status: "refused", applied: false }); expect(compute).not.toHaveBeenCalled();
    expect(h.store().projectEpoch).toBe(3); expect(h.store().selection).toBe(seed);
    const fresh = h.session.capture()!; expect(fresh).not.toBe(h.ticket); expect(fresh.workspaceVisit).toBe(useWorkspaceStore.getState().projectVisit);
    expect((await h.session.run(fresh, predicate, () => Promise.resolve(selected(2)))).status).toBe("applied");
  });

  it("preserves fresh C work and exact progress after delayed outer workspace notifications", async () => {
    let navigated = false;
    const h = setup(() => { cleanup.push(useWorkspaceStore.subscribe(() => {
      if (!navigated && useWorkspaceStore.getState().activeProjectId === "B") { navigated = true; useWorkspaceStore.getState().setActiveProjectId("C"); }
    })); }, true);
    const old = deferred<Selection>(); const first = h.session.run(h.ticket, predicate, () => old.promise);
    const pending = deferred<Selection>(); let fresh: ReturnType<SelectionOperationSession["capture"]> = null;
    let newer: Promise<unknown> | undefined; let progress: SelectionOperationProgress | null = null;
    cleanup.push(useWorkspaceStore.subscribe(() => {
      if (!fresh && useWorkspaceStore.getState().activeProjectId === "C") {
        h.setProject({ ...h.project, id: "C" }); useSelectionStore.setState({ projectId: "C" });
        fresh = h.session.open();
        newer = h.session.run(fresh!, predicate, (_capture, _signal, report) => {
          expect(report({ stage: "loading", completed: 1, total: 2 })).toBe(true);
          progress = h.session.snapshot().progress; return pending.promise;
        });
      }
    }));
    h.setActive("B");
    expect(await first).toEqual({ status: "retired", applied: false });
    expect(h.session.snapshot()).toMatchObject({ phase: "running", ticket: fresh }); expect(h.session.snapshot().progress).toBe(progress);
    expect(h.session.capture()).toBe(fresh);
    h.session.observeProjectTransition("B"); expect(h.session.capture()).toBe(fresh);
    expect(h.session.snapshot().phase).toBe("running");
    pending.resolve(selected(3)); expect(await newer).toEqual({ status: "applied", applied: true, count: 1 });
    old.reject(new Error("late A failure")); await Promise.resolve(); expect(h.store().selection.atoms).toEqual(refs(3));
  });

  it("retires before an abort listener navigates and starts a new operation", async () => {
    const h = setup(undefined, true); const old = deferred<Selection>(); const pending = deferred<Selection>();
    let fresh: ReturnType<SelectionOperationSession["capture"]> = null; let newer: Promise<unknown> | undefined;
    const first = h.session.run(h.ticket, predicate, (_capture, signal) => {
      signal.addEventListener("abort", () => {
        h.setActive("C"); h.setProject({ ...h.project, id: "C" }); useSelectionStore.setState({ projectId: "C" });
        fresh = h.session.open(); newer = h.session.run(fresh!, predicate, (_value, _signal, report) => {
          report({ stage: "computing", completed: 1, total: 3 }); return pending.promise;
        });
      }, { once: true }); return old.promise;
    });
    h.setActive("B");
    expect(await first).toEqual({ status: "retired", applied: false });
    expect(h.session.capture()).toBe(fresh); expect(h.session.snapshot()).toMatchObject({ phase: "running", progress: { stage: "computing", completed: 1, total: 3 } });
    pending.resolve(selected(2)); expect(await newer).toEqual({ status: "applied", applied: true, count: 1 }); old.resolve(selected(3));
  });

  it("never downgrades established token authority when a context omits it", async () => {
    const h = setup(undefined, true); const pending = deferred<Selection>(); const compute = vi.fn<SelectionOperationCompute>();
    const first = h.session.run(h.ticket, predicate, () => pending.promise);
    h.omitVisit(true); h.session.observeContext();
    expect(await first).toEqual({ status: "retired", applied: false }); expect(h.session.capture()).toBeNull(); expect(h.session.open()).toBeNull();
    expect(await h.session.run(h.ticket, predicate, compute)).toEqual({ status: "refused", applied: false }); expect(compute).not.toHaveBeenCalled();
    h.omitVisit(false); const fresh = h.session.capture()!; expect(fresh).not.toBe(h.ticket);
    expect((await h.session.run(fresh, predicate, () => Promise.resolve(selected(2)))).status).toBe("applied"); pending.resolve(selected(3));
  });

  it("rejects old progress before the workspace observer and never replaces newer completion feedback", async () => {
    let armed = false; let report!: (value: SelectionOperationProgress) => boolean; let progressAccepted: boolean | undefined;
    const h = setup(() => { cleanup.push(useWorkspaceStore.subscribe(() => {
      if (armed && useWorkspaceStore.getState().activeProjectId === "B") {
        armed = false;
        progressAccepted = report({ stage: "computing", completed: 1, total: 1 });
      }
    })); }, true);
    const pending = deferred<Selection>(); const first = h.session.run(h.ticket, predicate, (_capture, _signal, progress) => { report = progress; return pending.promise; });
    armed = true; h.setActive("B"); expect(progressAccepted).toBe(false);
    h.setActive(h.project.id); const fresh = h.session.capture()!;
    expect(await h.session.run(fresh, predicate, () => Promise.resolve(selected(2)))).toEqual({ status: "applied", applied: true, count: 1 });
    const final = h.session.snapshot(); pending.reject(new Error("late old failure"));
    expect(await first).toEqual({ status: "retired", applied: false }); expect(h.session.snapshot()).toBe(final);
    expect(h.store().selection.atoms).toEqual(refs(2));
  });

  it("preserves current token work through same-ID preferences and retires null/reconnect visits", async () => {
    const h = setup(undefined, true); const pending = deferred<Selection>(); const first = h.session.run(h.ticket, predicate, () => pending.promise);
    h.setActive(h.project.id); useWorkspaceStore.getState().setTheme("dark"); useWorkspaceStore.getState().setMobilePanel("information");
    useWorkspaceStore.getState().setHorizontalLayout([20, 60, 20]);
    expect(h.session.capture()).toBe(h.ticket); expect(h.session.snapshot().phase).toBe("running");
    h.session.deactivate(); h.setActive(null); h.setActive(h.project.id); h.session.activate(); const fresh = h.session.open();
    expect(fresh).not.toBe(h.ticket); expect(fresh?.workspaceVisit).toBe(useWorkspaceStore.getState().projectVisit);
    expect(await first).toEqual({ status: "retired", applied: false }); pending.resolve(selected(3));
  });

  it("captures included locked membership, excludes hidden inputs and independent scalar/seed copies", async () => {
    const h = setup(); h.project.entries.forEach(entry => { entry.visible = entry.id === "protein"; entry.locked = true; });
    const request: SelectionOperationRequest = { kind: "predicate", field: "residue_number", value: "0", mode: "add" };
    let capture!: SelectionOperationCapture;
    const pending = deferred<Selection>();
    const result = h.session.run(h.ticket, request, value => { capture = value; return pending.promise; });
    request.value = "changed";
    expect(capture.request).toEqual({ kind: "predicate", field: "residue_number", value: "0", mode: "add" });
    expect(capture.projectId).toBe(h.project.id); expect(capture.expectedRevision).toBe(2);
    expect(capture.selection).not.toBe(h.store().selection); expect(capture.selection.atoms).not.toBe(h.store().selection.atoms);
    expect(capture.sources.map(source => [source.entryId, source.artifactId, source.atomIds])).toEqual([
      ["protein", "current-protein", [1, 2, 3]],
    ]);
    expect(Object.isFrozen(capture.selection.atoms)).toBe(true); expect(Object.isFrozen(capture.sources)).toBe(true);
    pending.resolve(selected(2)); expect(await result).toEqual({ status: "applied", applied: true, count: 2 });
    expect(h.store().selection.atoms).toEqual(refs(1, 2));
  });

  it("uses only selected-entry sources for granularity expansion", async () => {
    const h = setup(); h.project.entries[1].current_artifact_id = null;
    await expect(h.session.run(h.ticket, { kind: "expand", granularity: "residue" }, capture => {
      expect(capture.scope).toBe("selected"); expect(capture.sources.map(source => source.entryId)).toEqual(["protein"]);
      return Promise.resolve(selected(1, 2));
    })).resolves.toEqual({ status: "applied", applied: true, count: 2 });
  });

  it("fails the whole required-project operation before computing a missing artifact", async () => {
    const h = setup(); h.project.entries[1].current_artifact_id = null;
    const before = h.store().selection; const compute = vi.fn<SelectionOperationCompute>();
    expect(await h.session.run(h.ticket, predicate, compute)).toMatchObject({ status: "failed", applied: false });
    expect(compute).not.toHaveBeenCalled(); expect(h.store().selection).toBe(before); expect(h.session.snapshot().phase).toBe("failed");
  });

  it("accepts a valid empty full-project result", async () => {
    const h = setup();
    expect(await h.session.run(h.ticket, predicate, () => Promise.resolve(selected()))).toEqual({ status: "applied", applied: true, count: 0 });
    expect(h.store().selection.atoms).toEqual([]); expect(h.session.snapshot().phase).toBe("succeeded");
  });

  it.each(["atom_name", "atom_index", "atom_reference", "element", "residue_name", "residue_number", "chain", "structure"] as const)("passes %s scalar predicate without altering its value", async field => {
    const h = setup();
    expect(await h.session.run(h.ticket, { kind: "predicate", field, value: " 0 ", mode: "replace" }, capture => {
      expect(capture.request).toEqual({ kind: "predicate", field, value: " 0 ", mode: "replace" }); return Promise.resolve(selected(2));
    })).toEqual({ status: "applied", applied: true, count: 1 });
  });

  it.each(["replace", "add", "subtract", "toggle"] as const)("publishes %s through the central reducer", async mode => {
    const h = setup();
    const outcome = await h.session.run(h.ticket, { ...predicate, mode }, () => Promise.resolve(selected(2)));
    expect(outcome.status).toBe("applied");
    expect(h.store().selection.atoms).toEqual(mode === "replace" ? refs(2) : mode === "subtract" ? refs(1) : refs(1, 2));
  });

  it("accepts a no-op empty toggle and permits repeated runs with the same task ticket", async () => {
    const h = setup(); const original = h.store().selection;
    expect(await h.session.run(h.ticket, { ...predicate, mode: "toggle" }, () => Promise.resolve(selected()))).toEqual({ status: "applied", applied: true, count: 1 });
    expect(h.store().selection).toBe(original);
    expect(await h.session.run(h.ticket, predicate, () => Promise.resolve(selected(2)))).toEqual({ status: "applied", applied: true, count: 1 });
  });

  it("retains zero-inclusive within separately from positive-distance expansion", async () => {
    const h = setup(); const compute = vi.fn<SelectionOperationCompute>().mockResolvedValue(selected(1));
    expect((await h.session.run(h.ticket, { kind: "within", distance: 0, granularity: "atom", mode: "replace" }, compute)).status).toBe("applied");
    expect((await h.session.run(h.ticket, { kind: "expand-distance", distance: 0, granularity: "atom" }, compute)).status).toBe("failed");
    expect(compute).toHaveBeenCalledTimes(1);
    expect((await h.session.run(h.ticket, { kind: "expand-distance", distance: 2, granularity: "residue" }, compute)).status).toBe("applied");
  });

  it.each([NaN, Infinity, -1])("refuses invalid distance %s without computing or publishing", async distance => {
    const h = setup(); const compute = vi.fn<SelectionOperationCompute>(); const original = h.store().selection;
    expect((await h.session.run(h.ticket, { kind: "within", distance, granularity: "atom", mode: "replace" }, compute)).status).toBe("failed");
    expect(compute).not.toHaveBeenCalled(); expect(h.store().selection).toBe(original);
  });

  it.each(["revision", "artifact", "membership", "entry-added", "seed", "seed-mutated", "epoch", "project"])("retires on current %s change and ignores late success", async change => {
    const h = setup(); const pending = deferred<Selection>(); let signal!: AbortSignal;
    const result = h.session.run(h.ticket, predicate, (_capture, value) => { signal = value; return pending.promise; });
    if (change === "revision") h.setProject({ ...h.project, revision: 3 });
    if (change === "artifact") h.project.entries[0].current_artifact_id = "new-artifact";
    if (change === "membership") h.project.entries[0].atom_ids = [1, 2];
    if (change === "entry-added") h.project.entries.push(molecularEntry("new", "New", "ligand"));
    if (change === "seed") h.store().replace(selected(3));
    if (change === "seed-mutated") h.store().selection.atoms[0].atom_id = 3;
    if (change === "epoch") useSelectionStore.setState({ projectEpoch: 4 });
    if (change === "project") h.setActive("other");
    h.session.observeContext();
    expect(signal.aborted).toBe(true); expect(h.session.snapshot().phase).toBe("idle");
    const current = h.store().selection; pending.resolve(selected(2));
    expect(await result).toEqual({ status: "retired", applied: false }); expect(h.store().selection).toBe(current);
  });

  it("retires synchronous A-B-A before selection/project effects can advance", async () => {
    const h = setup(); const pending = deferred<Selection>();
    const result = h.session.run(h.ticket, predicate, () => pending.promise);
    h.session.observeProjectTransition("B"); h.session.observeProjectTransition(h.project.id);
    expect(h.store().projectEpoch).toBe(3);
    expect(await result).toEqual({ status: "retired", applied: false });
    pending.resolve(selected(2));
    expect((await h.session.run(h.ticket, predicate, () => Promise.resolve(selected(2)))).status).toBe("refused");
    const newTicket = h.session.snapshot().ticket!; expect(newTicket.visit).toBe(h.ticket.visit + 2);
    expect((await h.session.run(newTicket, predicate, () => Promise.resolve(selected(3)))).status).toBe("applied");
  });

  it.each(["close-open", "deactivate-activate", "dispose", "intent"])("invalidates old task closures after %s", async change => {
    const h = setup(); const pending = deferred<Selection>();
    const result = h.session.run(h.ticket, predicate, () => pending.promise);
    if (change === "close-open") { h.session.close(); h.session.open(); }
    if (change === "deactivate-activate") { h.session.deactivate(); h.session.activate(); h.session.open(); }
    if (change === "dispose") { h.session.dispose(); h.session.activate(); h.session.open(); }
    if (change === "intent") h.session.retireIntent();
    expect(await result).toEqual({ status: "retired", applied: false });
    const compute = vi.fn<SelectionOperationCompute>();
    expect(await h.session.run(h.ticket, predicate, compute)).toEqual({ status: "refused", applied: false });
    expect(compute).not.toHaveBeenCalled(); pending.reject(new Error("late failed old work"));
    await Promise.resolve(); expect(h.session.snapshot().error).toBeNull();
  });

  it("retires before abort callbacks reenter, preserving the newer operation", async () => {
    const h = setup(); const a = deferred<Selection>(); const b = deferred<Selection>();
    let nested: Promise<unknown> | undefined;
    const first = h.session.run(h.ticket, predicate, (_capture, signal) => {
      signal.addEventListener("abort", () => { nested = h.session.run(h.ticket, predicate, () => b.promise); }, { once: true });
      return a.promise;
    });
    const displaced = vi.fn<SelectionOperationCompute>().mockResolvedValue(selected(2));
    expect(await h.session.run(h.ticket, predicate, displaced)).toEqual({ status: "retired", applied: false });
    expect(displaced).not.toHaveBeenCalled(); expect(h.session.snapshot().phase).toBe("running");
    expect(await first).toEqual({ status: "retired", applied: false });
    b.resolve(selected(3)); expect(await nested).toEqual({ status: "applied", applied: true, count: 1 });
    a.resolve(selected(2)); expect(h.store().selection.atoms).toEqual(refs(3));
  });

  it("keeps later pending state when old computation rejects", async () => {
    const h = setup(); const a = deferred<Selection>(); const b = deferred<Selection>();
    const first = h.session.run(h.ticket, predicate, () => a.promise);
    const second = h.session.run(h.ticket, predicate, () => b.promise);
    expect(await first).toEqual({ status: "retired", applied: false });
    a.reject(new Error("late old error")); await Promise.resolve();
    expect(h.session.snapshot().phase).toBe("running"); expect(h.session.snapshot().error).toBeNull();
    b.resolve(selected(2)); expect((await second).status).toBe("applied");
  });

  it("validates monotone bounded stage counts and ignores late progress", async () => {
    const h = setup(); const pending = deferred<Selection>(); let report!: (value: SelectionOperationProgress) => boolean;
    const result = h.session.run(h.ticket, predicate, (_capture, _signal, progress) => { report = progress; return pending.promise; });
    expect(report({ stage: "loading", completed: 1, total: 2 })).toBe(true);
    for (const value of [{ stage: "loading", completed: 0, total: 2 }, { stage: "loading", completed: 1, total: 3 },
      { stage: "loading", completed: 3, total: 2 }, { stage: "loading", completed: NaN, total: 2 },
      { stage: "computing", completed: 1, total: Infinity }] satisfies SelectionOperationProgress[]) expect(report(value)).toBe(false);
    expect(report({ stage: "computing", completed: 0, total: 3 })).toBe(true);
    expect(report({ stage: "loading", completed: 2, total: 2 })).toBe(false);
    expect(report({ stage: "computing", completed: 3, total: 3 })).toBe(true);
    h.session.cancel(); expect(report({ stage: "computing", completed: 3, total: 3 })).toBe(false);
    expect(h.session.snapshot().progress).toBeNull(); expect(await result).toEqual({ status: "retired", applied: false });
    pending.resolve(selected(2));
  });

  it("fails genuine current computation once without publishing a partial operand", async () => {
    const h = setup(); const original = h.store().selection;
    expect(await h.session.run(h.ticket, predicate, () => Promise.reject(new Error("middle source failed"))))
      .toEqual({ status: "failed", applied: false, message: "middle source failed" });
    expect(h.store().selection).toBe(original); expect(h.session.snapshot().phase).toBe("failed");
  });

  it("refuses a computed result outside captured entry-qualified membership", async () => {
    const h = setup(); const original = h.store().selection;
    expect((await h.session.run(h.ticket, predicate, () => Promise.resolve(selected(999)))).status).toBe("failed");
    expect(h.store().selection).toBe(original);
  });

  it("guards canonical state when an earlier listener performs a foreign pick", async () => {
    let armed = false; let handled = false;
    const h = setup(() => { cleanup.push(useSelectionStore.subscribe(() => {
      if (armed && !handled) { handled = true; useSelectionStore.getState().replace(selected(3)); }
    })); });
    armed = true;
    expect(await h.session.run(h.ticket, predicate, () => Promise.resolve(selected(2)))).toEqual({ status: "retired", applied: true });
    expect(h.store().selection.atoms).toEqual(refs(3)); expect(h.session.snapshot().phase).toBe("idle");
  });

  it("keeps a reentrant replacement operation despite stale outer notification arguments", async () => {
    const b = deferred<Selection>(); let handled = false; let nested: Promise<unknown> | undefined;
    const h = setup(() => { cleanup.push(useSelectionStore.subscribe((_next, previous) => {
      if (!handled && previous.selection.atoms[0]?.atom_id === 1) {
        handled = true; nested = h.session.run(h.ticket, predicate, () => b.promise);
      }
    })); });
    expect(await h.session.run(h.ticket, predicate, () => Promise.resolve(selected(2)))).toEqual({ status: "retired", applied: true });
    expect(h.session.snapshot().phase).toBe("running");
    b.resolve(selected(3)); expect(await nested).toEqual({ status: "applied", applied: true, count: 1 });
    expect(h.store().selection.atoms).toEqual(refs(3));
  });

  it("does not describe an exception from a post-publication observer as unapplied", async () => {
    const h = setup(); const off = useSelectionStore.subscribe(() => { throw new Error("observer failed after set"); });
    const outcome = await h.session.run(h.ticket, predicate, () => Promise.resolve(selected(2)));
    off(); expect(outcome).toEqual({ status: "applied", applied: true, count: 1 });
    expect(h.store().selection.atoms).toEqual(refs(2)); expect(h.session.snapshot().error).toBeNull();
  });

  it.each(["", "   "])("refuses blank predicate %j without computation", async value => {
    const h = setup(); const compute = vi.fn<SelectionOperationCompute>();
    expect((await h.session.run(h.ticket, { ...predicate, value }, compute)).status).toBe("failed");
    expect(compute).not.toHaveBeenCalled(); expect(h.store().selection.atoms).toEqual(refs(1));
  });

  it("preserves all gapped atom identities in a large captured seed", async () => {
    const h = setup(); const ids = Array.from({ length: 1000 }, (_, i) => 10 + i * 3);
    h.project.entries[0].atom_ids = ids;
    h.store().replace(selected(...ids));
    expect(await h.session.run(h.ticket, { kind: "expand", granularity: "atom" }, capture => {
      expect(capture.selection.atoms).toHaveLength(1000); return Promise.resolve(selected(...ids));
    })).toEqual({ status: "applied", applied: true, count: 1000 });
  });

  it("retires on stale source at completion even without an earlier cache notification", async () => {
    const h = setup(); const pending = deferred<Selection>();
    const result = h.session.run(h.ticket, predicate, () => pending.promise);
    h.project.entries[0].current_artifact_id = "replacement";
    pending.resolve(selected(2));
    expect(await result).toEqual({ status: "retired", applied: false });
    expect(h.session.snapshot().phase).toBe("idle"); expect(h.store().selection.atoms).toEqual(refs(1));
  });

  it.each(["success", "failure"])("retires old %s feedback if its listener performs a foreign pick", async kind => {
    const h = setup(); let changed = false;
    cleanup.push(h.session.subscribe(() => {
      if (!changed && h.session.snapshot().phase === (kind === "success" ? "succeeded" : "failed")) {
        changed = true; h.store().replace(selected(3));
      }
    }));
    const compute = () => kind === "success" ? Promise.resolve(selected(2)) : Promise.reject(new Error("computation failed"));
    expect(await h.session.run(h.ticket, predicate, compute)).toEqual({ status: "retired", applied: kind === "success" });
    expect(h.store().selection.atoms).toEqual(refs(3));
    expect(h.session.snapshot().phase).toBe("idle"); expect(h.session.snapshot().error).toBeNull();
  });

  it("stops the failed operation before abort reentry and preserves the replacement", async () => {
    const h = setup(); const next = deferred<Selection>(); let replacement: Promise<unknown> | undefined;
    const result = await h.session.run(h.ticket, predicate, (_capture, signal) => {
      signal.addEventListener("abort", () => { replacement = h.session.run(h.ticket, predicate, () => next.promise); }, { once: true });
      return Promise.reject(new Error("failed current source"));
    });
    expect(result).toEqual({ status: "retired", applied: false }); expect(h.session.snapshot().phase).toBe("running");
    next.resolve(selected(3)); expect(await replacement).toEqual({ status: "applied", applied: true, count: 1 });
  });

  it("isolates feedback listeners and never restores the seed after success", async () => {
    const h = setup(); cleanup.push(h.session.subscribe(() => { throw new Error("feedback failed"); }));
    expect(await h.session.run(h.ticket, predicate, () => Promise.resolve(selected(2)))).toEqual({ status: "applied", applied: true, count: 1 });
    expect(h.store().selection.atoms).toEqual(refs(2)); expect(h.session.snapshot().phase).toBe("succeeded");
  });
});

it("requires an acknowledged sample and retires a distance result after a seek", async () => {
  const h = setup();
  const e = recordingEntry(h.project.entries[0]);
  h.setProject({ ...h.project, entries: [e, ...h.project.entries.slice(1)] });
  const request = { kind: "expand-distance", granularity: "atom", distance: 3 } as const;
  expect((await h.session.run(h.ticket, request, vi.fn())).status).toBe("failed");
  present(e, 2);
  try {
    const seed = h.store().selection;
    const pending = deferred<Selection>();
    const result = h.session.run(h.ticket, request, () => pending.promise);
    present(e, 3);
    pending.resolve(selected(2));
    expect((await result).status).toBe("retired");
    expect(h.store().selection).toBe(seed);
  } finally { retireFrame("project-1", e.id); }
});
