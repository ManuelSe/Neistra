import { afterEach, describe, expect, it, vi } from "vitest";
import { EditingTaskOwner } from "../editing/taskOwner";
import { canonicalSelection } from "../selection/selection";
import { useEditingStore } from "../store/editing";
import { useSelectionStore } from "../store/selection";
import { useWorkspaceStore } from "../store/workspace";
import { molecularProject } from "./molecular-fixtures";

const refs = (...ids: number[]) => ids.map(atom_id => ({ structure_id: "protein", atom_id }));
const selected = (...ids: number[]) => canonicalSelection(refs(...ids));
const cleanups: (() => void)[] = [];
afterEach(() => { cleanups.splice(0).reverse().forEach(cleanup => { cleanup(); }); });
function setup(before?: () => void, onProjectTransition?: () => void) {
  const project = molecularProject();
  useWorkspaceStore.getState().setActiveProjectId(project.id);
  useSelectionStore.setState({ projectId: project.id, projectEpoch: 4, selection: selected(1, 2), rangeAnchor: null, inspectionOrder: null });
  useEditingStore.setState({ projectId: project.id, open: true, section: "atoms", targetEntryId: "protein",
    pending: false, placement: null, rotationDraft: null, focusRequested: false });
  before?.();
  let task = "basic/atoms/protein";
  const owner = new EditingTaskOwner({ readTask: () => task, onProjectTransition });
  owner.activate(); cleanups.push(() => { owner.dispose(); });
  return { owner, project, ticket: owner.capture()!, setTask: (value: string) => { task = value; },
    selection: () => useSelectionStore.getState().selection, editing: () => useEditingStore.getState() };
}

describe("App-lifetime editing task ownership", () => {
  it("refuses an old capability inside an earlier nested ABA subscriber before its own observer runs", () => {
    let stage = 0; const load = vi.fn(); const send = vi.fn();
    const h = setup(() => { cleanups.push(useWorkspaceStore.subscribe(() => {
      const id = useWorkspaceStore.getState().activeProjectId;
      if (stage === 0 && id === "B") { stage = 1; useWorkspaceStore.getState().setActiveProjectId("project-1"); }
      else if (stage === 1 && id === "project-1") {
        stage = 2;
        if (h.owner.isCurrent(h.ticket)) { load(); send(); }
      }
    })); });
    const epoch = useSelectionStore.getState().projectEpoch;
    useWorkspaceStore.getState().setActiveProjectId("B");
    expect(stage).toBe(2); expect(load).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
    expect(useSelectionStore.getState().projectEpoch).toBe(epoch);
    expect(h.owner.isCurrent(h.ticket)).toBe(false); expect(h.owner.isCurrent(h.owner.capture())).toBe(true);
  });

  it("preserves an exact new C ticket after nested navigation and delayed outer workspace notifications", () => {
    let navigated = false;
    const h = setup(() => { cleanups.push(useWorkspaceStore.subscribe(() => {
      if (!navigated && useWorkspaceStore.getState().activeProjectId === "B") {
        navigated = true; useWorkspaceStore.getState().setActiveProjectId("C");
      }
    })); });
    let fresh: ReturnType<EditingTaskOwner["capture"]> = null;
    cleanups.push(useWorkspaceStore.subscribe(() => {
      if (!fresh && useWorkspaceStore.getState().activeProjectId === "C") {
        useEditingStore.getState().setProject("C"); useSelectionStore.getState().setProject("C");
        useEditingStore.getState().setOpen(true); fresh = h.owner.capture();
      }
    }));
    useWorkspaceStore.getState().setActiveProjectId("B");
    expect(h.owner.capture()?.projectId).toBe("C"); expect(h.owner.capture()).toBe(fresh); expect(h.owner.isCurrent(fresh)).toBe(true);
    expect(h.owner.isCurrent(h.ticket)).toBe(false);
    useWorkspaceStore.getState().setTheme("dark"); useWorkspaceStore.getState().setActiveProjectId("C");
    expect(h.owner.capture()).toBe(fresh);
  });

  it("distinguishes null project visits across a disconnected responsive owner", () => {
    const h = setup(); h.owner.deactivate();
    useWorkspaceStore.getState().setActiveProjectId(null); useWorkspaceStore.getState().setActiveProjectId(h.project.id);
    h.owner.activate(); const current = h.owner.capture();
    expect(h.owner.isCurrent(h.ticket)).toBe(false); expect(h.owner.isCurrent(current)).toBe(true);
    expect(current?.visit).toBeGreaterThan(h.ticket.visit);
  });

  it("keeps one immutable ticket and stable predicates for an eligible task", () => {
    const h = setup(); const predicate = h.owner.isCurrent;
    expect(h.ticket).not.toBeNull(); expect(h.owner.snapshot()).toBe(h.ticket);
    expect(h.owner.capture()).toBe(h.ticket); expect(h.owner.isCurrent).toBe(predicate);
    expect(Object.isFrozen(h.ticket)).toBe(true); expect(h.owner.isCurrent(h.ticket)).toBe(true);
  });

  it("ignores pending, result, error, focus, draft initialization and layout bookkeeping", () => {
    const h = setup();
    h.editing().setPending(true); h.editing().setFocusRequested(true); h.editing().setLauncherFocusRequested(true);
    h.editing().setInspectingPlacement(true); h.editing().setPreviewBondChanges(true);
    h.editing().setAtomDraft({ element: "N", charge: "0" });
    h.editing().setPlacement({ id: "preview", context: "synthetic", action: { operation: "atom.add", element: "C", charge: 0, direction: 0, coordinates: [0, 0, 0] }, error: "synthetic response error" });
    h.editing().setRotationDraft({ context: "synthetic", open: true, movingEndpointId: 2, angle: "30" });
    useWorkspaceStore.getState().setTheme("dark"); useWorkspaceStore.getState().setMobilePanel("history");
    useWorkspaceStore.getState().setHorizontalLayout([30, 40, 30]);
    expect(h.owner.capture()).toBe(h.ticket);
    h.owner.retireIntent(); expect(h.owner.isCurrent(h.ticket)).toBe(false);
  });

  it("retains the owner across responsive view unsubscribe/remount", () => {
    const h = setup(); const first = vi.fn(); const unsubscribe = h.owner.subscribe(first);
    unsubscribe(); const second = vi.fn(); cleanups.push(h.owner.subscribe(second));
    expect(h.owner.capture()).toBe(h.ticket); expect(h.owner.isCurrent(h.ticket)).toBe(true);
    h.owner.retireIntent(); expect(first).not.toHaveBeenCalled(); expect(second).toHaveBeenCalledOnce();
  });

  it.each(["close-open", "section", "target", "additional-task", "explicit-input"])("retires immediately on genuine %s changes", kind => {
    const h = setup();
    if (kind === "close-open") { h.editing().setOpen(false); expect(h.owner.snapshot()).toBeNull(); h.editing().setOpen(true); }
    if (kind === "section") h.editing().setSection("bonds");
    if (kind === "target") h.editing().setTargetEntryId("ligand");
    if (kind === "additional-task") { h.setTask("more/protein/ligand"); h.owner.observeContext(); }
    if (kind === "explicit-input") h.owner.retireIntent();
    expect(h.owner.isCurrent(h.ticket)).toBe(false); expect(h.owner.capture()).not.toBe(h.ticket);
  });

  it("retires synchronous workspace ABA before React project/epoch effects", () => {
    const h = setup(); const notify = vi.fn(); cleanups.push(h.owner.subscribe(notify));
    useWorkspaceStore.getState().setActiveProjectId("B"); expect(h.owner.snapshot()).toBeNull();
    useWorkspaceStore.getState().setActiveProjectId(h.project.id);
    expect(useSelectionStore.getState().projectEpoch).toBe(4); expect(h.owner.isCurrent(h.ticket)).toBe(false);
    expect(h.owner.capture()?.visit).toBe(h.ticket.visit + 2); expect(notify).toHaveBeenCalledTimes(2);
  });

  it("retires before the synchronous project-transition callback closes/reset presentation", () => {
    let retiredInCallback = false;
    const h = setup(undefined, () => { retiredInCallback = !h.owner.isCurrent(h.ticket) && h.owner.capture() === null;
      h.setTask("basic/atoms/none"); useEditingStore.getState().setOpen(false); });
    useWorkspaceStore.getState().setActiveProjectId("B");
    expect(retiredInCallback).toBe(true); expect(h.editing().open).toBe(false); expect(h.owner.capture()).toBeNull();
  });

  it("keeps project, editing and selection consistency distinct from source metadata", () => {
    const h = setup(); const updated = { ...h.project, revision: 99, entries: h.project.entries.map(entry => ({ ...entry, current_artifact_id: "new-source" })) };
    expect(h.owner.canonicalPrune(updated, () => true)).toEqual({ applied: false, current: true });
    expect(h.owner.isCurrent(h.ticket)).toBe(true);
    useSelectionStore.setState({ projectId: "foreign" }); expect(h.owner.snapshot()).toBeNull();
    useSelectionStore.setState({ projectId: h.project.id }); expect(h.owner.capture()).not.toBe(h.ticket);
  });

  it("retires a same-content foreign selection object and keeps selection/task intents distinct", () => {
    const h = setup(); useSelectionStore.getState().replace(selected(1, 2));
    const next = h.owner.capture()!;
    expect(next.selectionIntent).toBe(h.ticket.selectionIntent + 1); expect(next.taskIntent).toBe(h.ticket.taskIntent);
    expect(h.owner.isCurrent(h.ticket)).toBe(false);
    h.owner.retireIntent(); const task = h.owner.capture()!;
    expect(task.taskIntent).toBe(next.taskIntent + 1); expect(task.selectionIntent).toBe(next.selectionIntent);
  });

  it("supports modern selection_after new IDs without pruning them against old source metadata", () => {
    const h = setup(); const result = h.owner.publishSelection(h.ticket, selected(9, 11));
    expect(result).toEqual({ applied: true, current: true }); expect(h.selection().atoms).toEqual(refs(9, 11));
    expect(h.owner.capture()).toBe(h.ticket);
    expect(h.owner.publishTarget(h.ticket, "ligand")).toEqual({ applied: true, current: true });
    expect(h.editing().targetEntryId).toBe("ligand"); expect(h.owner.isCurrent(h.ticket)).toBe(true);
  });

  it("supports empty modern selection and exact owned target repair without losing warnings", () => {
    const h = setup();
    expect(h.owner.publishSelection(h.ticket, selected())).toEqual({ applied: true, current: true });
    expect(h.owner.publishTarget(h.ticket, null)).toEqual({ applied: true, current: true });
    expect(h.owner.isCurrent(h.ticket)).toBe(true); expect(h.selection().atoms).toEqual([]);
    expect(h.owner.publishTarget(h.ticket, "protein")).toEqual({ applied: true, current: true });
    expect(h.owner.isCurrent(h.ticket)).toBe(true);
  });

  it("does not whitelist old selection references after consuming an owned publication", () => {
    const h = setup(); const before = h.selection();
    h.owner.publishSelection(h.ticket, selected(9)); const after = h.selection();
    expect(h.owner.isCurrent(h.ticket)).toBe(true);
    useSelectionStore.getState().replace(before); expect(h.owner.isCurrent(h.ticket)).toBe(false);
    const second = h.owner.capture()!; useSelectionStore.getState().replace(after);
    expect(h.owner.isCurrent(second)).toBe(false); expect(h.selection()).toBe(after);
  });

  it("does not whitelist a target string after its one owned transition", () => {
    const h = setup(); h.owner.publishTarget(h.ticket, "ligand"); expect(h.owner.isCurrent(h.ticket)).toBe(true);
    h.editing().setTargetEntryId("protein"); expect(h.owner.isCurrent(h.ticket)).toBe(false);
    const second = h.owner.capture()!; h.editing().setTargetEntryId("ligand"); expect(h.owner.isCurrent(second)).toBe(false);
  });

  it("preserves an earlier reentrant foreign pick and ignores stale outer selection arguments", () => {
    let changed = false;
    const h = setup(() => { cleanups.push(useSelectionStore.subscribe(() => {
      if (!changed) { changed = true; useSelectionStore.getState().replace(selected(3)); }
    })); });
    expect(h.owner.publishSelection(h.ticket, selected(9))).toEqual({ applied: true, current: false });
    expect(h.selection().atoms).toEqual(refs(3)); expect(h.owner.isCurrent(h.ticket)).toBe(false);
    const fresh = h.owner.capture(); expect(h.owner.isCurrent(fresh)).toBe(true);
  });

  it("retires the old publication when an earlier listener starts a new task", () => {
    let changed = false;
    const h = setup(() => { cleanups.push(useSelectionStore.subscribe(() => {
      if (!changed) { changed = true; h.setTask("more/protein/protein"); h.owner.observeContext(); }
    })); });
    expect(h.owner.publishSelection(h.ticket, selected(9))).toEqual({ applied: true, current: false });
    expect(h.selection().atoms).toEqual(refs(9)); expect(h.owner.isCurrent(h.ticket)).toBe(false);
    const newer = h.owner.capture(); expect(h.owner.isCurrent(newer)).toBe(true);
  });

  it("does not hide a foreign target transition behind owned target repair", () => {
    let changed = false;
    const h = setup(() => { cleanups.push(useEditingStore.subscribe(() => {
      if (!changed) { changed = true; useEditingStore.getState().setTargetEntryId("foreign-choice"); }
    })); });
    expect(h.owner.publishTarget(h.ticket, "ligand")).toEqual({ applied: true, current: false });
    expect(h.editing().targetEntryId).toBe("foreign-choice"); expect(h.owner.isCurrent(h.ticket)).toBe(false);
  });

  it("does not call a post-publication observer exception an unapplied selection", () => {
    const h = setup(() => { cleanups.push(useSelectionStore.subscribe(() => { throw new Error("observer after assignment"); })); });
    expect(h.owner.publishSelection(h.ticket, selected(9))).toEqual({ applied: true, current: true });
    expect(h.selection().atoms).toEqual(refs(9)); expect(h.owner.isCurrent(h.ticket)).toBe(true);
  });

  it("does not call a post-assignment target observer exception an unapplied repair", () => {
    const h = setup(() => { cleanups.push(useEditingStore.subscribe(() => { throw new Error("observer after assignment"); })); });
    expect(h.owner.publishTarget(h.ticket, "ligand")).toEqual({ applied: true, current: true });
    expect(h.editing().targetEntryId).toBe("ligand"); expect(h.owner.isCurrent(h.ticket)).toBe(true);
  });

  it("prunes only current canonical membership without restoring a captured old seed", () => {
    const h = setup(); const before = selected(1, 2, 99); useSelectionStore.getState().replace(before);
    const ticket = h.owner.capture()!; const project = { ...h.project, revision: 3,
      entries: [{ ...h.project.entries[0], current_artifact_id: "changed", atom_ids: [2, 3] }] };
    expect(h.owner.canonicalPrune(project, () => true)).toEqual({ applied: true, current: true });
    expect(h.selection().atoms).toEqual(refs(2)); expect(h.owner.isCurrent(ticket)).toBe(true);
    expect(before.atoms).toEqual(refs(1, 2, 99)); expect(project.entries[0].atom_ids).toEqual([2, 3]);
  });

  it("keeps current success warnings eligible after legitimate canonical deletion", () => {
    const h = setup();
    const project = { ...h.project, revision: 3, entries: [{ ...h.project.entries[0], atom_ids: [2, 3] }] };
    h.owner.canonicalPrune(project, () => true);
    expect(h.owner.capture()).toBe(h.ticket); expect(h.owner.isCurrent(h.ticket)).toBe(true);
    expect(h.selection().atoms).toEqual(refs(2));
  });

  it("reconciles metadata while Edit is closed without opening it or loading projections", () => {
    const h = setup(); h.editing().setOpen(false);
    const project = { ...h.project, entries: [{ ...h.project.entries[0], atom_ids: [2] }] };
    expect(h.owner.canonicalPrune(project, () => true)).toEqual({ applied: true, current: true });
    expect(h.selection().atoms).toEqual(refs(2)); expect(h.editing().open).toBe(false); expect(h.owner.snapshot()).toBeNull();
  });

  it.each(["missing-project", "missing-cache", "workspace", "selection-project", "inactive"])("does no canonical prune without %s context", kind => {
    const h = setup(); const before = h.selection();
    if (kind === "workspace") useWorkspaceStore.getState().setActiveProjectId("other");
    if (kind === "selection-project") useSelectionStore.setState({ projectId: "other" });
    if (kind === "inactive") h.owner.deactivate();
    const project = { ...h.project, entries: [] };
    expect(h.owner.canonicalPrune(kind === "missing-project" ? undefined : project, () => kind !== "missing-cache"))
      .toEqual({ applied: false, current: false });
    expect(h.selection()).toBe(before);
  });

  it("refuses a stale cache identity at the actual store publication guard", () => {
    const h = setup(); const before = h.selection(); let checks = 0;
    expect(h.owner.canonicalPrune({ ...h.project, entries: [] }, () => ++checks < 3)).toEqual({ applied: false, current: false });
    expect(h.selection()).toBe(before); expect(h.owner.isCurrent(h.ticket)).toBe(true);
  });

  it.each(["epoch", "reference"])("does not overwrite changed canonical %s during prune preparation", kind => {
    const h = setup(); const before = h.selection(); let changed = false; const foreign = selected(3);
    const entry = { ...h.project.entries[0] };
    Object.defineProperty(entry, "atom_ids", { get: () => {
      if (!changed) { changed = true;
        if (kind === "epoch") useSelectionStore.setState({ projectEpoch: 5 });
        else useSelectionStore.getState().replace(foreign);
      }
      return [2, 3];
    } });
    expect(h.owner.canonicalPrune({ ...h.project, entries: [entry] }, () => true)).toEqual({ applied: false, current: false });
    expect(h.selection()).toBe(kind === "reference" ? foreign : before);
    expect(h.owner.isCurrent(h.ticket)).toBe(false);
  });

  it("keeps a reentrant foreign pick over canonical pruning", () => {
    let changed = false;
    const h = setup(() => { cleanups.push(useSelectionStore.subscribe(() => {
      if (!changed) { changed = true; useSelectionStore.getState().replace(selected(3)); }
    })); });
    expect(h.owner.canonicalPrune({ ...h.project, entries: [{ ...h.project.entries[0], atom_ids: [2, 3] }] }, () => true))
      .toEqual({ applied: true, current: false });
    expect(h.selection().atoms).toEqual(refs(3)); expect(h.owner.isCurrent(h.ticket)).toBe(false);
  });

  it("observes a foreign selection ABA hidden inside an earlier reentrant listener", () => {
    let original = selected(1, 2); let changed = false;
    const h = setup(() => { original = useSelectionStore.getState().selection;
      cleanups.push(useSelectionStore.subscribe(() => {
        if (!changed) { changed = true; useSelectionStore.getState().replace(original); }
      })); });
    useSelectionStore.getState().replace(selected(3));
    expect(h.selection()).toBe(original); expect(h.owner.isCurrent(h.ticket)).toBe(false);
    expect(h.owner.capture()!.selectionIntent).toBeGreaterThan(h.ticket.selectionIntent);
  });

  it("observes Close/Open ABA hidden inside an earlier editing listener", () => {
    let changed = false;
    const h = setup(() => { cleanups.push(useEditingStore.subscribe(() => {
      if (!changed) { changed = true; useEditingStore.getState().setOpen(true); }
    })); });
    h.editing().setOpen(false);
    expect(h.editing().open).toBe(true); expect(h.owner.isCurrent(h.ticket)).toBe(false);
  });

  it("does not retire a newer task because an older owned notification arrives later", () => {
    let changed = false; let newer: ReturnType<EditingTaskOwner["capture"]> = null;
    const h = setup(() => { cleanups.push(useSelectionStore.subscribe(() => {
      if (!changed) { changed = true; h.setTask("more/protein/protein"); h.owner.observeContext(); newer = h.owner.capture(); }
    })); });
    expect(h.owner.publishSelection(h.ticket, selected(9))).toEqual({ applied: true, current: false });
    expect(h.owner.isCurrent(newer)).toBe(true);
  });

  it("does not report target repair as unapplied after a foreign nested target and observer throw", () => {
    let changed = false;
    const h = setup(() => { cleanups.push(useEditingStore.subscribe(() => {
      if (!changed) { changed = true; useEditingStore.getState().setTargetEntryId("foreign-choice"); throw new Error("after nested target"); }
    })); });
    expect(h.owner.publishTarget(h.ticket, "ligand")).toEqual({ applied: true, current: false });
    expect(h.editing().targetEntryId).toBe("foreign-choice");
  });

  it("observes target ABA inside an earlier editing listener without reviving the ticket", () => {
    let changed = false;
    const h = setup(() => { cleanups.push(useEditingStore.subscribe(() => {
      if (!changed) { changed = true; useEditingStore.getState().setTargetEntryId("protein"); }
    })); });
    h.editing().setTargetEntryId("ligand");
    expect(h.editing().targetEntryId).toBe("protein"); expect(h.owner.isCurrent(h.ticket)).toBe(false);
  });

  it("keeps a nested newer owned selection over the retired outer publication", () => {
    let changed = false; let newer: ReturnType<EditingTaskOwner["capture"]> = null;
    const h = setup(() => { cleanups.push(useSelectionStore.subscribe(() => {
      if (!changed) {
        changed = true; h.setTask("more/ligand/protein"); h.owner.observeContext(); newer = h.owner.capture();
        expect(h.owner.publishSelection(newer, selected(11))).toEqual({ applied: true, current: true });
      }
    })); });
    expect(h.owner.publishSelection(h.ticket, selected(9))).toEqual({ applied: true, current: false });
    expect(h.selection().atoms).toEqual(refs(11)); expect(h.owner.isCurrent(newer)).toBe(true);
  });

  it("cleans subscriptions on deactivation and permits a fresh StrictMode connection", () => {
    const h = setup(); const observer = vi.fn(); cleanups.push(h.owner.subscribe(observer));
    h.owner.deactivate(); expect(h.owner.snapshot()).toBeNull(); expect(h.editing().open).toBe(true);
    const calls = observer.mock.calls.length;
    useSelectionStore.getState().replace(selected(3)); h.editing().setPending(true);
    expect(observer).toHaveBeenCalledTimes(calls);
    h.owner.activate(); const next = h.owner.capture()!;
    expect(next.connection).toBeGreaterThan(h.ticket.connection); expect(h.owner.isCurrent(h.ticket)).toBe(false);
    expect(h.owner.isCurrent(next)).toBe(true);
    h.owner.dispose(); h.owner.activate(); expect(h.owner.capture()).toBeNull();
    expect(h.owner.publishSelection(next, selected(9))).toEqual({ applied: false, current: false });
  });
});
