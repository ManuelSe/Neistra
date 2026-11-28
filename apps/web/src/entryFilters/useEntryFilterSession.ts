import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { useWorkspaceStore } from "../store/workspace";
import type { CriteriaTransition } from "./types";
import { EntryFilterSession, type EntryFilterSessionSnapshot, type EntryFilterUpdate } from "./session";

export interface EntryFilterSessionBridge {
  readonly owner: EntryFilterSession;
  readonly snapshot: EntryFilterSessionSnapshot;
  readonly transition: (updateLatest: EntryFilterUpdate) => CriteriaTransition | null;
  readonly isCurrentScope: () => boolean;
}

/** One App-level criteria owner per canonical client binding; no DTO/cache observer. */
export function useEntryFilterSession(): EntryFilterSessionBridge {
  const client = useQueryClient();
  // The client deliberately keys this lifetime without becoming criteria state.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const owner = useMemo(() => new EntryFilterSession(), [client]);

  useLayoutEffect(() => {
    const releaseWorkspace = useWorkspaceStore.subscribe((next, previous) => {
      if (next.activeProjectId !== previous.activeProjectId) owner.observeProjectTransition(next.activeProjectId);
    });
    owner.activate(useWorkspaceStore.getState().activeProjectId);
    return () => { releaseWorkspace(); owner.deactivate(); };
  }, [owner]);

  const snapshot = useSyncExternalStore(owner.subscribe, owner.getSnapshot);
  const { projectId, visit, connection } = snapshot;
  const ticket = useMemo(() => owner.capture({ projectId, visit, connection }), [owner, projectId, visit, connection]);
  const isCurrentScope = useCallback(() => (
    useWorkspaceStore.getState().activeProjectId === ticket.projectId && owner.isCurrent(ticket)
  ), [owner, ticket]);
  const transition = useCallback((updateLatest: EntryFilterUpdate) => {
    // The ticket belongs to this render, even when the caller delays this action.
    // Checking canonical identity outside render never grants a replacement ticket.
    if (!isCurrentScope()) return null;
    return owner.transition(ticket, updateLatest);
  }, [owner, ticket, isCurrentScope]);

  return useMemo(() => ({ owner, snapshot, transition, isCurrentScope }), [owner, snapshot, transition, isCurrentScope]);
}
