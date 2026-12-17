import type { Project, Selection } from "../api/types";
import { useEditingStore } from "../store/editing";
import { useSelectionStore, type OwnedSelectionPublication } from "../store/selection";
import { useWorkspaceStore, type WorkspaceProjectVisit } from "../store/workspace";

export interface EditingTaskTicket {
  readonly projectId: string;
  readonly visit: number;
  readonly connection: number;
  readonly taskIntent: number;
  readonly selectionIntent: number;
  readonly generation: number;
}
export interface EditingTaskPublication { applied: boolean; current: boolean }
interface Context {
  workspaceProjectId: string | null;
  workspaceVisit: WorkspaceProjectVisit;
  editingProjectId: string | null;
  selectionProjectId: string | null;
  projectEpoch: number;
  open: boolean;
  section: ReturnType<typeof useEditingStore.getState>["section"];
  targetEntryId: string | null;
  selection: Selection;
  task: string;
}
interface SelectionPublication {
  generation: number; before: Selection; after: Selection;
}
interface TargetPublication {
  generation: number; before: string | null; after: string | null;
}
const refused = (): EditingTaskPublication => ({ applied: false, current: false });

/** Edit presentation ownership only. Dispatched requests and source guards live elsewhere. */
export class EditingTaskOwner {
  private active = false;
  private disposed = false;
  private connection = 0;
  private visit = 0;
  private taskIntent = 0;
  private selectionIntent = 0;
  private generation = 0;
  private transitioning = 0;
  private observed: Context;
  private ticket: EditingTaskTicket | null = null;
  private notifiedTicket: EditingTaskTicket | null = null;
  private selectionPublication: SelectionPublication | null = null;
  private targetPublication: TargetPublication | null = null;
  // Only synchronous publications awaiting their exact notification; never a ref whitelist.
  private pendingSelectionEvents: SelectionPublication[] = [];
  private pendingTargetEvents: TargetPublication[] = [];
  private unsubscribers: (() => void)[] = [];
  private listeners = new Set<() => void>();

  constructor(private readonly options: { readTask: () => string; onProjectTransition?: () => void }) {
    this.observed = this.read();
  }

  snapshot = (): EditingTaskTicket | null => this.ticket;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  capture = (): EditingTaskTicket | null => { this.observeContext(); return this.ticket; };
  isCurrent = (ticket: EditingTaskTicket | null): boolean => {
    this.observeContext();
    return ticket !== null && this.active && !this.disposed && ticket === this.ticket;
  };

  activate(): void {
    if (this.active || this.disposed) return;
    this.active = true; this.connection++; this.retire();
    this.unsubscribers = [
      useWorkspaceStore.subscribe(() => { this.observeContext(); }),
      useEditingStore.subscribe((next, previous) => {
        const targetChanged = next.targetEntryId !== previous.targetEntryId;
        const owned = targetChanged && this.consumeTargetEvent(previous.targetEntryId, next.targetEntryId);
        this.observe({ task: next.open !== previous.open || next.section !== previous.section
          || next.projectId !== previous.projectId || (targetChanged && !owned) });
      }),
      useSelectionStore.subscribe((next, previous) => {
        const changed = next.selection !== previous.selection;
        const owned = changed && this.consumeSelectionEvent(previous.selection, next.selection);
        this.observe({ selection: changed && !owned });
      }),
    ];
    this.observeContext();
  }

  deactivate(): void {
    if (!this.active) return;
    this.active = false; this.connection++; this.retire();
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    this.refresh(this.read());
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.deactivate(); this.listeners.clear();
  }

  observeContext = (): void => { this.observe({}); };

  /** Call for deliberate form/scope input, never automatic draft initialization. */
  retireIntent(): void {
    this.observeContext();
    this.taskIntent++; this.retire(); this.refresh(this.read());
  }

  publishSelection(ticket: EditingTaskTicket | null, selection: Selection): EditingTaskPublication {
    if (!this.isCurrent(ticket)) return refused();
    const before = useSelectionStore.getState().selection;
    const generation = this.generation;
    return this.applySelection(selection, before, generation, () => this.currentWithoutObservation(ticket)
      && this.generation === generation && useSelectionStore.getState().selection === before);
  }

  publishTarget(ticket: EditingTaskTicket | null, entryId: string | null): EditingTaskPublication {
    if (!this.isCurrent(ticket)) return refused();
    const before = useEditingStore.getState().targetEntryId;
    const generation = this.generation;
    const publication: TargetPublication = { generation, before, after: entryId };
    this.targetPublication = publication;
    this.pendingTargetEvents.push(publication);
    let applied = false;
    try {
      if (!this.isCurrent(ticket) || this.generation !== generation || useEditingStore.getState().targetEntryId !== before) return refused();
      // The setter assigns synchronously before notifying; its other effects are bookkeeping.
      const beforeState = useEditingStore.getState();
      try { beforeState.setTargetEntryId(entryId); applied = true; }
      catch {
        // An observer may throw after assignment. Never call that an unapplied target update.
        applied = useEditingStore.getState() !== beforeState;
      }
      this.observeContext();
      return { applied, current: applied && this.isCurrent(ticket) };
    } finally {
      if (this.targetPublication === publication) this.targetPublication = null;
      this.pendingTargetEvents = this.pendingTargetEvents.filter(value => value !== publication);
    }
  }

  /** The caller binds isProjectCurrent to the exact active canonical cache object. */
  canonicalPrune(project: Project | undefined, isProjectCurrent: () => boolean): EditingTaskPublication {
    this.observeContext();
    if (!this.active || this.disposed || !project) return refused();
    const workspace = useWorkspaceStore.getState(); const state = useSelectionStore.getState();
    if (workspace.activeProjectId !== project.id || state.projectId !== project.id || !isProjectCurrent()) return refused();
    const generation = this.generation; const epoch = state.projectEpoch; const before = state.selection;
    const members = new Map(project.entries.map(entry => [entry.id, new Set(entry.visible ? entry.atom_ids : [])]));
    if (members.size !== project.entries.length) return refused();
    const atoms = before.atoms.filter(reference => members.get(reference.structure_id)?.has(reference.atom_id));
    const current = () => {
      const cacheCurrent = isProjectCurrent();
      const latest = useSelectionStore.getState();
      return cacheCurrent && this.active && !this.disposed && this.generation === generation
        && this.sameContext(this.read(), this.observed)
        && useWorkspaceStore.getState().activeProjectId === project.id && latest.projectId === project.id
        && latest.projectEpoch === epoch && latest.selection === before;
    };
    if (!current()) return refused();
    if (atoms.length === before.atoms.length) return { applied: false, current: true };
    return this.applySelection({ ...before, atoms }, before, generation, current);
  }

  private applySelection(selection: Selection, before: Selection, generation: number,
    current: () => boolean): EditingTaskPublication {
    let publication: SelectionPublication | null = null;
    const capability: OwnedSelectionPublication = Object.freeze({
      isCurrent: current,
      // Private one-use recorder: no callbacks, notifications, awaits or store writes.
      willPublish: (after: Selection) => {
        publication = Object.freeze({ generation, before, after });
        this.selectionPublication = publication;
        this.pendingSelectionEvents.push(publication);
      },
    });
    let applied = false;
    try {
      try { applied = useSelectionStore.getState().applyOwned(selection, "replace", capability); }
      catch { applied = publication !== null; }
      this.observeContext();
      return { applied, current: applied && this.active && !this.disposed && this.generation === generation };
    } finally {
      if (this.selectionPublication === publication) this.selectionPublication = null;
      this.pendingSelectionEvents = this.pendingSelectionEvents.filter(value => value !== publication);
    }
  }

  // Guard callbacks inside applyOwned must remain read-only: no observer notification.
  private currentWithoutObservation(ticket: EditingTaskTicket | null): boolean {
    return ticket !== null && this.active && !this.disposed && this.ticket === ticket
      && this.sameContext(this.read(), this.observed);
  }

  private sameContext(left: Context, right: Context): boolean {
    return left.workspaceProjectId === right.workspaceProjectId && left.workspaceVisit === right.workspaceVisit
      && left.editingProjectId === right.editingProjectId
      && left.selectionProjectId === right.selectionProjectId && left.projectEpoch === right.projectEpoch
      && left.open === right.open && left.section === right.section && left.targetEntryId === right.targetEntryId
      && left.selection === right.selection && left.task === right.task;
  }

  private read(): Context {
    const workspace = useWorkspaceStore.getState(); const editing = useEditingStore.getState(); const selection = useSelectionStore.getState();
    return { workspaceProjectId: workspace.activeProjectId, workspaceVisit: workspace.projectVisit, editingProjectId: editing.projectId,
      selectionProjectId: selection.projectId, projectEpoch: selection.projectEpoch,
      open: editing.open, section: editing.section, targetEntryId: editing.targetEntryId,
      selection: selection.selection, task: this.options.readTask() };
  }

  // A late outer notification can belong to a retired publication. Consuming that
  // exact call-scoped event avoids retiring the newer task a second time; it grants
  // no ownership. Only the current-generation markers in observe can do that.
  private consumeSelectionEvent(before: Selection, after: Selection): boolean {
    let index = this.pendingSelectionEvents.findIndex(value => value.before === before && value.after === after);
    // Zustand can pair the outer previous state with the canonical nested next state.
    // Its nested change is already observed; this is still the pending outer event.
    if (index < 0 && after === this.observed.selection && after === useSelectionStore.getState().selection) {
      index = this.pendingSelectionEvents.findIndex(value => value.before === before);
    }
    if (index < 0) return false;
    this.pendingSelectionEvents.splice(index, 1);
    return true;
  }

  private consumeTargetEvent(before: string | null, after: string | null): boolean {
    let index = this.pendingTargetEvents.findIndex(value => value.before === before && value.after === after);
    if (index < 0 && after === this.observed.targetEntryId && after === useEditingStore.getState().targetEntryId) {
      index = this.pendingTargetEvents.findIndex(value => value.before === before);
    }
    if (index < 0) return false;
    this.pendingTargetEvents.splice(index, 1);
    return true;
  }

  private observe(hints: { task?: boolean; selection?: boolean }): void {
    const context = this.read(); const previous = this.observed;
    const projectChanged = context.workspaceProjectId !== previous.workspaceProjectId || context.workspaceVisit !== previous.workspaceVisit;
    const selectionChanged = context.selection !== previous.selection;
    const targetChanged = context.targetEntryId !== previous.targetEntryId;
    const ownSelection = selectionChanged && this.selectionPublication?.generation === this.generation
      && this.selectionPublication.before === previous.selection && this.selectionPublication.after === context.selection;
    const ownTarget = targetChanged && this.targetPublication?.generation === this.generation
      && this.targetPublication.before === previous.targetEntryId && this.targetPublication.after === context.targetEntryId;
    if (selectionChanged) this.selectionPublication = null;
    if (targetChanged) this.targetPublication = null;
    const foreignSelection = hints.selection === true || (selectionChanged && !ownSelection);
    const taskChanged = hints.task === true || context.editingProjectId !== previous.editingProjectId
      || context.selectionProjectId !== previous.selectionProjectId || context.projectEpoch !== previous.projectEpoch
      || context.open !== previous.open || context.section !== previous.section || context.task !== previous.task
      || (targetChanged && !ownTarget);
    this.observed = context;
    if (projectChanged) this.visit++;
    if (foreignSelection) this.selectionIntent++;
    if (projectChanged || taskChanged) this.taskIntent++;
    if (projectChanged || taskChanged || foreignSelection) this.retire();
    if (projectChanged && this.active && !this.disposed && this.options.onProjectTransition) {
      // Ownership is already retired before App closes/reset its presentation.
      this.transitioning++;
      try { this.options.onProjectTransition(); } catch { /* Keep the old ticket retired. */ }
      finally { this.transitioning--; }
      this.observeContext();
      return;
    }
    this.refresh(context);
  }

  private retire(): void {
    this.generation++; this.ticket = null;
    this.selectionPublication = null; this.targetPublication = null;
  }

  private refresh(context: Context): void {
    const eligible = this.active && !this.disposed && !this.transitioning && context.open
      && context.workspaceProjectId !== null && context.workspaceProjectId === context.editingProjectId
      && context.workspaceProjectId === context.selectionProjectId;
    if (!eligible) this.ticket = null;
    else if (!this.ticket) this.ticket = Object.freeze({ projectId: context.workspaceProjectId!, visit: this.visit,
      connection: this.connection, taskIntent: this.taskIntent, selectionIntent: this.selectionIntent, generation: this.generation });
    if (this.notifiedTicket === this.ticket) return;
    this.notifiedTicket = this.ticket;
    for (const listener of [...this.listeners]) {
      try { listener(); } catch { /* Presentation observers do not own request or molecular truth. */ }
    }
  }
}
