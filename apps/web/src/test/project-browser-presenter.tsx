import { useCallback, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ComponentProps } from "react";
import metadata from "../../../../tests/fixtures/profiles/registry.json";
import { ProjectBrowser as Browser } from "../components/ProjectBrowser";
import { projectFilterEntries } from "../entryFilters/project";
import { EntryFilterSession, type EntryFilterUpdate } from "../entryFilters/session";
import { parseProfileRegistry } from "../ligandProfiles/validate";
import { useWorkspaceStore } from "../store/workspace";

const registry = parseProfileRegistry(metadata);
type Props = Omit<ComponentProps<typeof Browser>, "filters"> & { session?: EntryFilterSession };

/** Isolated browser presenter with a real criteria owner; no acquisition transport. */
export function ProjectBrowser({ session: supplied, ...props }: Props) {
  const [local] = useState(() => new EntryFilterSession());
  const owner = supplied ?? local;
  useLayoutEffect(() => {
    const release = useWorkspaceStore.subscribe((next, before) => {
      if (next.activeProjectId !== before.activeProjectId) owner.observeProjectTransition(next.activeProjectId);
    });
    owner.activate(useWorkspaceStore.getState().activeProjectId);
    return () => { release(); owner.deactivate(); };
  }, [owner]);
  const snapshot = useSyncExternalStore(owner.subscribe, owner.getSnapshot);
  const { projectId, visit, connection, criteria } = snapshot;
  const ticket = useMemo(() => owner.capture({ projectId, visit, connection }), [owner, projectId, visit, connection]);
  const isCurrentScope = useCallback(() => owner.isCurrent(ticket)
    && useWorkspaceStore.getState().activeProjectId === projectId && props.project?.id === projectId,
  [owner, ticket, projectId, props.project?.id]);
  const transition = useCallback((update: EntryFilterUpdate) => isCurrentScope() ? owner.transition(ticket, update) : null,
    [isCurrentScope, owner, ticket]);
  const projection = projectFilterEntries((props.project?.entries ?? []).map(entry => ({ entry,
    facts: { state: "pending" as const, reason: "No properties requested by presenter fixture." } })), criteria);
  return <Browser {...props} filters={{ projection, controls: {
    criteria, onTransition: transition, focusScope: ticket, isCurrentScope,
    registry, definitionsStatus: "ready", transitionError: snapshot.error, updates: { status: "idle" },
  } }} />;
}
