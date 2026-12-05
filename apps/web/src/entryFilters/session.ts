import { createFilterCriteria } from "./criteria";
import type { CriteriaTransition, FilterCriteria } from "./types";

export interface EntryFilterSessionSnapshot {
  readonly projectId: string | null;
  readonly visit: object;
  readonly connection: object | null;
  readonly revision: number;
  readonly criteria: FilterCriteria;
  readonly error: string | null;
}
export interface EntryFilterActionTicket {
  readonly owner: EntryFilterSession;
  readonly projectId: string | null;
  readonly visit: object;
  readonly connection: object | null;
}
export type EntryFilterUpdate = (latest: FilterCriteria) => FilterCriteria | CriteriaTransition;
const token = () => Object.freeze({});

/** Current view intent only. Mount its bridge once above responsive browser views. */
export class EntryFilterSession {
  private readonly listeners = new Set<() => void>();
  private snapshot: EntryFilterSessionSnapshot = Object.freeze({ projectId: null, visit: token(), connection: null,
    revision: 0, criteria: createFilterCriteria(), error: null });

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = (): EntryFilterSessionSnapshot => this.snapshot;

  private publish(next: Omit<EntryFilterSessionSnapshot, "revision">) {
    this.snapshot = Object.freeze({ ...next, revision: this.snapshot.revision + 1 });
    for (const listener of this.listeners) listener();
  }
  observeProjectTransition(projectId: string | null): void {
    if (this.snapshot.projectId === projectId) return;
    this.publish({ ...this.snapshot, projectId, visit: token(), criteria: createFilterCriteria(), error: null });
  }
  activate(projectId: string | null): void {
    const current = this.snapshot, changedProject = current.projectId !== projectId;
    if (!changedProject && current.connection !== null) return;
    this.publish({ ...current, projectId,
      visit: changedProject ? token() : current.visit,
      connection: current.connection ?? token(),
      criteria: changedProject ? createFilterCriteria() : current.criteria,
      error: changedProject ? null : current.error });
  }
  deactivate(): void {
    if (this.snapshot.connection === null) return;
    this.publish({ ...this.snapshot, connection: null });
  }
  /** Snapshot-derived capability creation is pure and safe during rendering. */
  capture(
    snapshot: Pick<EntryFilterSessionSnapshot, "projectId" | "visit" | "connection"> = this.snapshot,
  ): EntryFilterActionTicket {
    return Object.freeze({ owner: this, projectId: snapshot.projectId, visit: snapshot.visit, connection: snapshot.connection });
  }
  private owns(ticket: EntryFilterActionTicket): boolean {
    const current = this.snapshot;
    return ticket.owner === this && current.projectId !== null && current.connection !== null
      && ticket.projectId === current.projectId && ticket.visit === current.visit && ticket.connection === current.connection;
  }
  /** Read-only lifetime check; ordinary criteria edits do not retire a capability. */
  isCurrent(ticket: EntryFilterActionTicket): boolean {
    return this.owns(ticket);
  }
  transition(ticket: EntryFilterActionTicket, updateLatest: EntryFilterUpdate): CriteriaTransition | null {
    if (!this.owns(ticket)) return null;
    const current = this.snapshot, updated = updateLatest(current.criteria);
    // An updater cannot overwrite a visit/connection or another transition it changed reentrantly.
    if (!this.owns(ticket) || this.snapshot !== current) return null;
    const result: CriteriaTransition = "state" in updated ? updated : { ok: true, state: updated, error: null };
    // Invalid drafts are current view intent; existing pure transitions retain the last valid predicate.
    if (result.state !== current.criteria || result.error !== current.error) {
      this.publish({ ...current, criteria: result.state, error: result.error });
    }
    return result;
  }
}
