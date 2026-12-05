import type { QueryClient } from "@tanstack/react-query";
import type { Project } from "../api/types";
import { useWorkspaceStore } from "../store/workspace";
import type { PropertyAcquisitionBinding } from "./acquisition";
import type { EntryFilterActionTicket, EntryFilterSession } from "./session";

export interface EntryFilterProjectRefreshOptions {
  readonly client: QueryClient;
  readonly owner: EntryFilterSession;
  readonly ticket: EntryFilterActionTicket;
  readonly readProject: (projectId: string, signal: AbortSignal) => Promise<Project>;
}

/** Captured canonical publication authority; criteria edits do not replace this binding. */
export function createEntryFilterProjectRefresh(options: EntryFilterProjectRefreshOptions): PropertyAcquisitionBinding["refreshProject"] {
  const { client, owner, readProject } = options;
  const ticket = Object.freeze({ ...options.ticket });
  return async (projectId, signal) => {
    const currentScope = () => !signal.aborted && projectId === ticket.projectId
      && useWorkspaceStore.getState().activeProjectId === ticket.projectId && owner.isCurrent(ticket);
    if (!currentScope()) return;
    const key = ["project", projectId] as const, cache = client.getQueryCache();
    const query = cache.find<Project>({ queryKey: key, exact: true });
    if (!query || !query.state.data || query.state.data.id !== projectId) return;
    const updateCount = query.state.dataUpdateCount;
    let invalidated = false;
    const unsubscribe = cache.subscribe(event => {
      if (event.query !== query) return;
      // Counters may return to their earlier value after reset/cancellation.
      if (event.type === "removed" || event.type === "updated"
        && (event.action.type === "success" || event.action.type === "setState")) invalidated = true;
    });
    let listening = true;
    const release = () => { if (listening) { listening = false; unsubscribe(); } };
    const onAbort = () => { invalidated = true; release(); };
    signal.addEventListener("abort", onAbort, { once: true });
    const currentRequest = () => !invalidated && currentScope()
      && cache.find({ queryKey: key, exact: true }) === query && query.state.dataUpdateCount === updateCount;
    try {
      if (!currentRequest()) return;
      const next = await readProject(projectId, signal);
      if (!currentRequest() || next.id !== projectId) return;
      client.setQueryData<Project>(key, current => {
        if (!currentRequest() || !current || current !== query.state.data
          || current.id !== projectId || next.revision < current.revision) return undefined;
        // Use the existing Query's structural-sharing policy. Returning current
        // on rejection would publish another success even if its pointer survives.
        return next;
      });
    } finally {
      signal.removeEventListener("abort", onAbort);
      release();
    }
  };
}
