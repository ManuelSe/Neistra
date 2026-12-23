import { pausePlayback, presentedFrames, type PresentedFrames } from "../trajectory/presented";
import { workspaceEntries } from "../structures/workspace";
import type { Project, Selection, SelectionGranularity, SelectionMode } from "../api/types";
import { useSelectionStore, type OwnedSelectionPublication } from "../store/selection";
import type { PredicateField } from "./selection";

export interface SelectionOperationContext {
  /** App ports supply the canonical transient workspace visit; isolated legacy ports may omit it. */
  readonly workspaceVisit?: object;
  activeProjectId: string | null;
  selectionProjectId: string | null;
  projectEpoch: number;
  project: Project | undefined;
  selection: Selection;
}

export type SelectionOperationRequest =
  | { kind: "predicate"; field: PredicateField; value: string; mode: SelectionMode }
  | { kind: "invert" }
  | { kind: "expand"; granularity: SelectionGranularity }
  | { kind: "within"; distance: number; granularity: "atom" | "residue"; mode: SelectionMode }
  | { kind: "expand-distance"; distance: number; granularity: "atom" | "residue" };

export interface SelectionOperationTicket {
  readonly workspaceVisit?: object;
  readonly visit: number;
  readonly connection: number;
  readonly intent: number;
  readonly projectId: string | null;
}

export interface SelectionOperationSource {
  readonly entryId: string;
  readonly artifactId: string;
  readonly atomIds: readonly number[];
}

export interface SelectionOperationCapture {
  readonly display?: PresentedFrames;
  readonly workspaceVisit?: object;
  readonly projectId: string;
  readonly expectedRevision: number;
  readonly projectEpoch: number;
  readonly visit: number;
  readonly connection: number;
  readonly intent: number;
  readonly generation: number;
  /** Independent copy; the original canonical selection identity stays private. */
  readonly selection: Selection;
  readonly request: Readonly<SelectionOperationRequest>;
  readonly scope: "project" | "selected";
  readonly sources: readonly SelectionOperationSource[];
}

export interface SelectionOperationProgress {
  stage: "loading" | "preparing" | "computing";
  completed: number;
  total: number;
}

export interface SelectionOperationSnapshot {
  readonly phase: "inactive" | "closed" | "idle" | "running" | "succeeded" | "failed";
  readonly ticket: SelectionOperationTicket | null;
  readonly generation: number;
  readonly progress: Readonly<SelectionOperationProgress> | null;
  readonly resultCount: number | null;
  readonly error: string | null;
}

export type SelectionOperationOutcome =
  | { status: "applied"; applied: true; count: number }
  | { status: "retired"; applied: boolean }
  | { status: "failed"; applied: false; message: string }
  | { status: "refused"; applied: false };

export type SelectionOperationCompute = (
  capture: SelectionOperationCapture,
  signal: AbortSignal,
  progress: (value: SelectionOperationProgress) => boolean,
) => Promise<Selection>;

interface Operation {
  capture: SelectionOperationCapture;
  ticket: SelectionOperationTicket;
  seed: Selection;
  abort: AbortController;
  recorded: Selection | null;
  progress: Readonly<SelectionOperationProgress> | null;
}

const granularities = new Set<SelectionGranularity>(["atom", "residue", "chain", "structure"]);
const modes = new Set<SelectionMode>(["replace", "add", "subtract", "toggle"]);
const fields = new Set<PredicateField>(["atom_name", "atom_index", "atom_reference", "element",
  "residue_name", "residue_number", "chain", "structure"]);
const stages = ["loading", "preparing", "computing"] as const;
const abortError = () => new DOMException("Selection operation retired.", "AbortError");
const computeError = (error: unknown) => error instanceof Error ? error : new Error("The selection operation failed.", { cause: error });

function copyRequest(request: SelectionOperationRequest): Readonly<SelectionOperationRequest> {
  switch (request.kind) {
    case "predicate":
      if (!fields.has(request.field) || typeof request.value !== "string" || !request.value.trim() || !modes.has(request.mode)) break;
      return Object.freeze({ kind: request.kind, field: request.field, value: request.value, mode: request.mode });
    case "invert": return Object.freeze({ kind: request.kind });
    case "expand":
      if (!granularities.has(request.granularity)) break;
      return Object.freeze({ kind: request.kind, granularity: request.granularity });
    case "within":
    case "expand-distance": {
      if (!Number.isFinite(request.distance) || request.distance < 0
        || (request.kind === "expand-distance" && request.distance === 0)
        || (request.granularity !== "atom" && request.granularity !== "residue")) break;
      if (request.kind === "within") {
        if (!modes.has(request.mode)) break;
        return Object.freeze({ kind: request.kind, distance: request.distance, granularity: request.granularity, mode: request.mode });
      }
      return Object.freeze({ kind: request.kind, distance: request.distance, granularity: request.granularity });
    }
  }
  throw new Error("The selection operation parameters are invalid.");
}

function copiedSelection(selection: Selection): Selection {
  const copy = { ...selection, atoms: selection.atoms.map(reference => Object.freeze({ ...reference })) };
  Object.freeze(copy.atoms);
  return Object.freeze(copy);
}

function modeFor(request: Readonly<SelectionOperationRequest>): SelectionMode {
  return request.kind === "predicate" || request.kind === "within" ? request.mode : "replace";
}

/** App-lifetime transient ownership. Computation and all molecular loading are injected. */
export class SelectionOperationSession {
  private active = false;
  private disposed = false;
  private opened = false;
  private visit = 0;
  private connection = 0;
  private intent = 0;
  private generation = 0;
  private projectId: string | null;
  private workspaceVisit: object | undefined;
  private tokenBound = false;
  private visitAvailable = true;
  private ticket: SelectionOperationTicket | null = null;
  private operation: Operation | null = null;
  private unsubscribe: (() => void) | null = null;
  private listeners = new Set<() => void>();
  private state: SelectionOperationSnapshot = Object.freeze({ phase: "inactive", ticket: null,
    generation: 0, progress: null, resultCount: null, error: null });

  constructor(private readonly options: { readContext: () => SelectionOperationContext }) {
    const context = options.readContext();
    this.projectId = context.activeProjectId;
    this.workspaceVisit = context.workspaceVisit;
    this.tokenBound = context.workspaceVisit !== undefined;
  }

  snapshot = (): SelectionOperationSnapshot => this.state;
  capture = (): SelectionOperationTicket | null => this.synchronizeVisit() ? this.ticket : null;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  activate(): void {
    if (this.disposed || this.active) return;
    this.active = true;
    this.connection++;
    this.unsubscribe = useSelectionStore.subscribe(() => { this.observeContext(); });
    if (!this.synchronizeVisit()) return;
    this.setState("closed");
  }

  deactivate(): void {
    if (!this.active) return;
    this.active = false;
    this.connection++;
    this.opened = false;
    this.ticket = null;
    this.intent++;
    this.unsubscribe?.(); this.unsubscribe = null;
    const generation = this.retireOperation();
    if (this.generation === generation && !this.active) this.setState("inactive");
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.deactivate();
    this.listeners.clear();
  }

  /** Call synchronously from workspace transitions, before React/store effects. */
  observeProjectTransition(projectId: string | null): void {
    if (this.tokenBound || this.options.readContext().workspaceVisit !== undefined) { this.observeContext(); return; }
    if (projectId === this.projectId || this.disposed) return;
    this.projectId = projectId;
    this.visit++;
    this.replaceIntent();
  }

  /** Cache/context subscriptions call this without forwarding stale event arguments. */
  observeContext(): void {
    if (!this.synchronizeVisit()) return;
    const operation = this.operation;
    if (operation && !this.current(operation)) this.cancel();
  }

  open(): SelectionOperationTicket | null {
    if (!this.active || this.disposed || !this.synchronizeVisit()) return null;
    this.opened = true;
    return this.replaceIntent();
  }

  close(): void {
    this.opened = false;
    this.retireIntent();
  }

  retireIntent(): SelectionOperationTicket | null {
    if (!this.synchronizeVisit()) return null;
    return this.replaceIntent();
  }

  private replaceIntent(): SelectionOperationTicket | null {
    this.intent++;
    this.ticket = this.active && this.opened && !this.disposed && this.visitAvailable ? Object.freeze({
      visit: this.visit, connection: this.connection, intent: this.intent, projectId: this.projectId,
      ...(this.tokenBound ? { workspaceVisit: this.workspaceVisit } : {}),
    }) : null;
    const ticket = this.ticket;
    const generation = this.retireOperation();
    if (this.generation === generation) this.setState(this.active ? this.opened ? "idle" : "closed" : "inactive");
    return this.generation === generation && this.ticket === ticket ? ticket : null;
  }

  private synchronizeVisit(): boolean {
    if (this.disposed) return false;
    const context = this.options.readContext();
    const available = !this.tokenBound || context.workspaceVisit !== undefined;
    const changed = context.activeProjectId !== this.projectId || available !== this.visitAvailable
      || (context.workspaceVisit !== undefined && context.workspaceVisit !== this.workspaceVisit);
    if (!changed) return true;
    this.projectId = context.activeProjectId;
    this.visitAvailable = available;
    if (context.workspaceVisit !== undefined) { this.workspaceVisit = context.workspaceVisit; this.tokenBound = true; }
    this.visit++;
    // Publish the observed visit and retire ownership before abort can reenter navigation/open/run.
    this.intent++;
    this.ticket = this.active && this.opened && available ? Object.freeze({
      visit: this.visit, connection: this.connection, intent: this.intent, projectId: this.projectId,
      ...(this.tokenBound ? { workspaceVisit: this.workspaceVisit } : {}),
    }) : null;
    const ticket = this.ticket;
    const generation = this.retireOperation();
    if (this.generation !== generation || this.ticket !== ticket) return false;
    this.setState(this.active ? this.opened ? "idle" : "closed" : "inactive");
    return this.generation === generation && this.ticket === ticket;
  }

  cancel(): void {
    const generation = this.retireOperation();
    if (this.generation === generation) this.setState(this.active ? this.opened ? "idle" : "closed" : "inactive");
  }

  async run(ticket: SelectionOperationTicket, request: SelectionOperationRequest,
    compute: SelectionOperationCompute): Promise<SelectionOperationOutcome> {
    if (!this.synchronizeVisit() || !this.ticketCurrent(ticket)) return { status: "refused", applied: false };
    const generation = this.retireOperation();
    if (!this.generationCurrent(ticket, generation)) return { status: "retired", applied: false };
    let operation: Operation;
    try {
      operation = this.captureOperation(ticket, generation, request);
    } catch (error) {
      if (!this.generationCurrent(ticket, generation)) return { status: "retired", applied: false };
      const message = error instanceof Error ? error.message : "The selection operation could not start.";
      this.setState("failed", null, null, message);
      return this.generationCurrent(ticket, generation) ? { status: "failed", applied: false, message }
        : { status: "retired", applied: false };
    }
    this.operation = operation;
    this.setState("running");
    if (!this.current(operation)) return this.retired(operation, false);
    try {
      const operand = await this.compute(operation, compute);
      if (!this.current(operation)) return this.retired(operation, false);
      this.validateOperand(operation, operand);
      const capability: OwnedSelectionPublication = Object.freeze({
        isCurrent: () => this.current(operation),
        // This is deliberately a private recorder, before store listener notification.
        willPublish: (selection: Selection) => { operation.recorded = selection; },
      });
      let accepted = false;
      try {
        accepted = useSelectionStore.getState().applyOwned(operand, modeFor(operation.capture.request), capability);
      } catch (error) {
        // Synchronous store observers can throw after the selection has been applied.
        if (operation.recorded === null) throw error;
        accepted = true;
      }
      if (!accepted) {
        if (this.operation === operation) this.cancel();
        return { status: "retired", applied: false };
      }
      if (!this.current(operation)) return this.retired(operation, true);
      const count = operation.recorded!.atoms.length;
      this.setState("succeeded", null, count);
      if (!this.current(operation)) return this.retired(operation, true);
      this.operation = null;
      return { status: "applied", applied: true, count };
    } catch (error) {
      if (operation.recorded !== null) return this.retired(operation, true);
      if (!this.current(operation)) return this.retired(operation, false);
      const message = error instanceof Error ? error.message : "The selection operation failed.";
      this.setState("failed", null, null, message);
      if (!this.current(operation)) return this.retired(operation, false);
      this.operation = null;
      operation.abort.abort();
      if (this.contextCurrent(operation)) return { status: "failed", applied: false, message };
      if (this.generationCurrent(ticket, generation)) this.cancel();
      return { status: "retired", applied: false };
    }
  }

  private retired(operation: Operation, applied: boolean): SelectionOperationOutcome {
    if (this.operation === operation) this.cancel();
    return { status: "retired", applied };
  }

  private ticketCurrent(ticket: SelectionOperationTicket): boolean {
    const context = this.options.readContext();
    return this.active && !this.disposed && this.opened && ticket === this.ticket
      && ticket.visit === this.visit && ticket.connection === this.connection
      && ticket.intent === this.intent && ticket.projectId === this.projectId
      && context.activeProjectId === this.projectId && this.visitAvailable
      && (!this.tokenBound || (context.workspaceVisit !== undefined && context.workspaceVisit === this.workspaceVisit
        && ticket.workspaceVisit === this.workspaceVisit));
  }

  private generationCurrent(ticket: SelectionOperationTicket, generation: number): boolean {
    return this.ticketCurrent(ticket) && this.generation === generation;
  }

  private retireOperation(): number {
    const previous = this.operation;
    this.operation = null;
    const generation = ++this.generation;
    // Reentrancy sees retired ownership before any abort callback or notification.
    previous?.abort.abort();
    return generation;
  }

  private consistentContext(context: SelectionOperationContext): boolean {
    const store = useSelectionStore.getState();
    return context.activeProjectId === this.projectId && context.selectionProjectId === this.projectId
      && this.visitAvailable && (!this.tokenBound || context.workspaceVisit === this.workspaceVisit)
      && context.project?.id === this.projectId && store.projectId === context.selectionProjectId
      && store.projectEpoch === context.projectEpoch && store.selection === context.selection;
  }

  private captureOperation(ticket: SelectionOperationTicket, generation: number, input: SelectionOperationRequest): Operation {
    const context = this.options.readContext();
    if (!this.consistentContext(context) || !context.project) throw new Error("Select the current project before applying selection tools.");
    const request = copyRequest(input);
    if ((request.kind === "within" || request.kind === "expand-distance") && !context.selection.atoms.length) {
      throw new Error("Select seed atoms before using a distance query.");
    }
    const scope = request.kind === "expand" ? "selected" : "project";
    const selectedIds = new Set(context.selection.atoms.map(reference => reference.structure_id));
    const included = workspaceEntries(context.project.entries);
    const required = scope === "project" ? included : included.filter(entry => selectedIds.has(entry.id));
    const entries = new Map(context.project.entries.map(entry => [entry.id, entry]));
    if (entries.size !== context.project.entries.length) throw new Error("The project contains duplicate entry identities.");
    const sources = required.map(entry => {
      if (!entry.current_artifact_id) throw new Error(`The current structure for ${entry.name} is unavailable.`);
      return Object.freeze({ entryId: entry.id, artifactId: entry.current_artifact_id, atomIds: Object.freeze([...entry.atom_ids]) });
    });
    const memberships = new Map(sources.map(source => [source.entryId, new Set(source.atomIds)]));
    for (const reference of context.selection.atoms) {
      if (!memberships.get(reference.structure_id)?.has(reference.atom_id)) throw new Error("The selected atoms are no longer current.");
    }
    let display: PresentedFrames | undefined;
    if ((request.kind === "within" || request.kind === "expand-distance") && required.some(entry => entry.trajectory)) {
      pausePlayback(context.project.id);
      display = presentedFrames(context.project.id, required);
      if ([...display.values()].includes(null)) throw new Error("Open each visible trajectory and wait for its frame before selecting by distance.");
    }
    const capture = Object.freeze({ ...(display ? { display } : {}), projectId: context.project.id, expectedRevision: context.project.revision,
      ...(this.tokenBound ? { workspaceVisit: this.workspaceVisit } : {}),
      projectEpoch: context.projectEpoch, visit: ticket.visit, connection: ticket.connection, intent: ticket.intent,
      generation, selection: copiedSelection(context.selection), request, scope, sources: Object.freeze(sources) });
    return { capture, ticket, seed: context.selection, abort: new AbortController(), recorded: null, progress: null };
  }

  private current(operation: Operation): boolean {
    if (this.operation !== operation || operation.abort.signal.aborted
      || !this.generationCurrent(operation.ticket, operation.capture.generation)) return false;
    return this.contextCurrent(operation);
  }

  private contextCurrent(operation: Operation): boolean {
    if (!this.generationCurrent(operation.ticket, operation.capture.generation)) return false;
    const context = this.options.readContext();
    const capture = operation.capture;
    if (!this.consistentContext(context) || !context.project
      || context.project.revision !== capture.expectedRevision || context.projectEpoch !== capture.projectEpoch
      || context.selection !== (operation.recorded ?? operation.seed)) return false;
    if (operation.recorded === null && (context.selection.granularity !== capture.selection.granularity
      || context.selection.source !== capture.selection.source || context.selection.atoms.length !== capture.selection.atoms.length
      || context.selection.atoms.some((reference, i) => reference.structure_id !== capture.selection.atoms[i].structure_id
        || reference.atom_id !== capture.selection.atoms[i].atom_id))) return false;
    const included = workspaceEntries(context.project.entries);
    if (capture.display) {
      const now = presentedFrames(context.project.id, included);
      if (now.size !== capture.display.size) return false;
      for (const [id, sample] of capture.display) if (now.get(id) !== sample) return false;
    }
    if (capture.scope === "project" && included.length !== capture.sources.length) return false;
    const entries = new Map(included.map(entry => [entry.id, entry]));
    return capture.sources.every((source, index) => {
      const entry = entries.get(source.entryId);
      return Boolean(entry && entry.current_artifact_id === source.artifactId
        && (capture.scope !== "project" || included[index].id === source.entryId)
        && entry.atom_ids.length === source.atomIds.length
        && entry.atom_ids.every((id, i) => id === source.atomIds[i]));
    });
  }

  private progress(operation: Operation, value: SelectionOperationProgress): boolean {
    if (!this.current(operation)) { this.retired(operation, false); return false; }
    const index = stages.indexOf(value.stage);
    const previous = operation.progress;
    if (index < 0 || !Number.isSafeInteger(value.completed) || !Number.isSafeInteger(value.total)
      || value.completed < 0 || value.total < 0 || value.completed > value.total
      || (value.stage === "loading" && value.total !== operation.capture.sources.length)
      || (previous && (index < stages.indexOf(previous.stage)
        || (value.stage === previous.stage && (value.total !== previous.total || value.completed < previous.completed))))) return false;
    operation.progress = Object.freeze({ ...value });
    this.setState("running", operation.progress);
    return this.current(operation);
  }

  private compute(operation: Operation, compute: SelectionOperationCompute): Promise<Selection> {
    const signal = operation.abort.signal;
    return new Promise((resolve, reject) => {
      const aborted = () => { signal.removeEventListener("abort", aborted); reject(abortError()); };
      if (signal.aborted || !this.current(operation)) { reject(abortError()); return; }
      signal.addEventListener("abort", aborted, { once: true });
      try {
        const pending = compute(operation.capture, signal, value => this.progress(operation, value));
        pending.then(value => { signal.removeEventListener("abort", aborted); resolve(value); },
          error => { signal.removeEventListener("abort", aborted); reject(computeError(error)); });
      } catch (error) { signal.removeEventListener("abort", aborted); reject(computeError(error)); }
    });
  }

  private validateOperand(operation: Operation, operand: Selection): void {
    const members = new Map(operation.capture.sources.map(source => [source.entryId, new Set(source.atomIds)]));
    if (operand.schema_version !== 1 || !granularities.has(operand.granularity)
      || operand.atoms.some(reference => !members.get(reference.structure_id)?.has(reference.atom_id))) {
      throw new Error("The selection result contains unavailable atoms.");
    }
  }

  private setState(phase: SelectionOperationSnapshot["phase"], progress: Readonly<SelectionOperationProgress> | null = null,
    resultCount: number | null = null, error: string | null = null): void {
    this.state = Object.freeze({ phase, ticket: this.ticket, generation: this.generation, progress, resultCount, error });
    for (const listener of [...this.listeners]) {
      try { listener(); } catch { /* Observer failure cannot turn an applied selection into an unapplied failure. */ }
    }
  }
}
