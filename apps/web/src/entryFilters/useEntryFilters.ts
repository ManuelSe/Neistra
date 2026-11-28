import { useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { projectApi } from "../api/client";
import type { Project } from "../api/types";
import type { ProjectBrowserFilters } from "../components/ProjectBrowser";
import type { EntryFilterControlsProps } from "../components/EntryFilterControls";
import type { LigandInventoryOwner } from "../ligands/inventoryQualification";
import { PROFILE_REGISTRY_KEY } from "../ligandProfiles/api";
import type { ProfileRegistry } from "../ligandProfiles/types";
import type { ProfilePresentation } from "../ligandProfiles/useProfiles";
import { ligandPropertyApi } from "../ligandProperties/api";
import { ProjectPropertyAcquisition, type PropertyAcquisitionSnapshot } from "./acquisition";
import { createPropertyAdmission } from "./admission";
import { filterDependencies } from "./criteria";
import { projectFilterEntries } from "./project";
import { createEntryFilterProjectRefresh } from "./projectRefresh";
import { useEntryFilterSession } from "./useEntryFilterSession";
import { useProjectPropertyMatrix } from "./useProjectPropertyMatrix";

export function entryFilterUpdates(snapshot: PropertyAcquisitionSnapshot, pausedRows: number): EntryFilterControlsProps["updates"] {
  if (snapshot.lease.state === "allocation_uncertain") return { status: "error",
    message: "Update ownership could not be confirmed. Reload to reconnect; current values are retained." };
  if (snapshot.lease.state === "release_uncertain") return { status: "error",
    message: "Waiting to confirm update ownership was released. Current values are retained." };
  if (snapshot.reading || snapshot.unsettledRows > 0) return { status: "updating",
    message: pausedRows ? "Updating changed entries; other updates remain stopped." : "Updating properties…" };
  if (pausedRows > 0) return { status: "stopped", message: "Update stopped" };
  if (snapshot.reason) return { status: "error", message: snapshot.reason };
  return { status: "idle" };
}

/** One App lifetime above both responsive presentations; canonical data stays unfiltered. */
export function useEntryFilters({ project, inventory, profiles, committedBasis }: {
  project: Project | undefined; inventory: LigandInventoryOwner; profiles: ProfilePresentation; committedBasis: boolean;
}): ProjectBrowserFilters {
  const client = useQueryClient(), session = useEntryFilterSession();
  const { owner, snapshot, transition, isCurrentScope } = session;
  const { criteria, projectId, visit, connection } = snapshot;
  // A refetch error does not revoke already parsed metadata or erase drafts.
  const registry = profiles.registry ?? client.getQueryData<ProfileRegistry>(PROFILE_REGISTRY_KEY) ?? null;
  const dependencies = useMemo(() => {
    if (registry) {
      try { return { ids: filterDependencies(criteria, registry), error: null }; }
      catch { /* Retain explicit demands while changed definitions are reviewed. */ }
    }
    return { ids: [...new Set([...criteria.ranges.filter(row => row.enabled).map(row => row.descriptorId),
      ...(criteria.domain?.descriptorIds ?? [])])], error: registry ? "Filter definitions changed. Review the current preset." : null };
  }, [criteria, registry]);
  const { matrix, snapshot: matrixSnapshot } = useProjectPropertyMatrix(dependencies.ids, inventory);
  const [acquisition] = useState(() => new ProjectPropertyAcquisition({ api: ligandPropertyApi,
    clock: { now: () => Date.now(), setTimeout: (callback, delay) => globalThis.setTimeout(callback, delay),
      clearTimeout: handle => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>) },
    admit: createPropertyAdmission(32, 16_384), pollMs: 250, releaseRetryMs: 1_000 }));
  const binding = useMemo(() => ({ matrix, refreshProject: createEntryFilterProjectRefresh({ client, owner,
    ticket: owner.capture({ projectId, visit, connection }), readProject: projectApi.get }) }),
  [client, owner, matrix, projectId, visit, connection]);
  useLayoutEffect(() => { acquisition.activate(); return () => acquisition.deactivate(); }, [acquisition]);
  useLayoutEffect(() => { acquisition.bind(binding); return () => acquisition.bind(null); }, [acquisition, binding]);
  const updates = useSyncExternalStore(acquisition.subscribe, acquisition.getSnapshot);
  const focusScope = useMemo(() => ({ owner, visit, connection }), [owner, visit, connection]);
  const projection = useMemo(() => projectFilterEntries((project?.id === projectId ? project.entries : []).map(entry => ({ entry,
    facts: matrixSnapshot.facts.get(entry.id) ?? { state: "pending" as const, reason: "Waiting for current properties." } })), criteria),
  [project, projectId, matrixSnapshot, criteria]);
  return { projection, controls: { criteria, onTransition: transition, focusScope, isCurrentScope, registry,
    definitionsStatus: profiles.error || dependencies.error ? "error" : registry ? "ready" : "loading",
    definitionsError: dependencies.error ?? (profiles.error ? "Filter definitions could not be refreshed. Existing limits are retained." : null),
    onRetryDefinitions: profiles.retry, transitionError: snapshot.error,
    updates: entryFilterUpdates(updates, matrixSnapshot.pausedRows), committedBasis,
    onStopUpdates: () => { if (isCurrentScope()) acquisition.stop(); },
    onRetryUpdates: updates.lease.state === "allocation_uncertain" ? undefined
      : () => { if (isCurrentScope()) acquisition.retry(); } } };
}
