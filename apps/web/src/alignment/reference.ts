import { useQueries } from "@tanstack/react-query";
import { createContext, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { LigandPanelState } from "./ligand";
import type { Entry, Project, StructureProjection } from "../api/types";
import { entryComparator } from "../entryFilters/project";
import type { EntrySort } from "../entryFilters/types";
import type { WorkspaceProjectVisit } from "../store/workspace";
import { isCompleteProjection, structureQueryOptions } from "../structures/query";
import { included } from "../structures/workspace";

export function orderedCandidates(project: Project | undefined, sort: EntrySort): Entry[] {
  if (!project) return [];
  const groups = new Map(project.groups.map((group, index) => [group.id, index]));
  const rank = (entry: Entry) => entry.group_id === null ? groups.size : groups.get(entry.group_id) ?? groups.size;
  const compare = entryComparator(sort);
  return project.entries.filter(entry => included(entry) && !entry.trajectory && entry.current_artifact_id)
    .sort((left, right) => rank(left) - rank(right) || compare(left, right));
}

export function entryLabels(entries: Entry[]) {
  const totals = new Map<string, number>(), seen = new Map<string, number>();
  for (const { name } of entries) totals.set(name, (totals.get(name) ?? 0) + 1);
  return new Map(entries.map(({ name, id }) => {
    const index = (seen.get(name) ?? 0) + 1;
    seen.set(name, index);
    return [id, totals.get(name) === 1 ? name : `${name} · entry ${index}`];
  }));
}

export function useAlignmentReference(project: Project | undefined, visit: WorkspaceProjectVisit, sort: EntrySort) {
  const candidates = useMemo(() => orderedCandidates(project, sort), [project, sort]);
  // Subscribe to the same immutable projections already acquired for the workspace.
  // Keep a trailing slot so a shrinking list also releases its last observer.
  const queries = useMemo(() => [
    ...candidates.map(entry => ({
      ...structureQueryOptions(project!.id, entry.id, entry.current_artifact_id),
      enabled: false,
      select: (data: StructureProjection) => isCompleteProjection(data, entry.id, entry.current_artifact_id)
        ? data.hierarchy.components.some(c => c.category === "protein" && c.classification_status === "assigned")
        : undefined,
    })),
    { ...structureQueryOptions(project?.id ?? "", "", "alignment-end"), select: () => false },
  ], [candidates, project]);
  const membership = useQueries({
    queries,
    combine: results => {
      // A partial list cannot establish a safe reference or mobile count.
      // Keep cache progress below the workspace until all inputs are known.
      const sources = results.slice(0, candidates.length);
      if (sources.some(result => result.isError)) return ["failed"];
      if (sources.some(result => result.data === undefined)) return ["pending"];
      return sources.map(result => result.data ? "protein" : "other");
    },
  });
  const entries = useMemo(() => candidates.filter((_, i) => membership[i] === "protein"), [candidates, membership]);
  const labels = useMemo(() => entryLabels(entries), [entries]);
  const [choice, setChoice] = useState<{ visit: WorkspaceProjectVisit; id: string } | null>(null);
  const [fallback, setFallback] = useState<WorkspaceProjectVisit | null>(null);
  const previous = useRef<{ visit: WorkspaceProjectVisit; id: string } | null>(null);
  const pin = useCallback((id: string | null) => {
    setChoice(id ? { visit, id } : null);
    setFallback(null);
  }, [visit]);
  const pinnedId = choice?.visit === visit ? choice.id : null;
  const pinnedEntry = entries.find(entry => entry.id === pinnedId);
  const incomplete = membership.includes("failed") ? "Retry loading included structures before aligning."
    : membership.includes("pending") ? "Checking included proteins…" : null;
  const reference = incomplete ? null : pinnedEntry ?? entries[0] ?? null;
  useLayoutEffect(() => {
    // Never retire a pin while new artifacts are loading after a coordinate change.
    if (incomplete) return;
    const last = previous.current;
    if (last?.visit === visit && !labels.has(last.id)) setFallback(visit);
    if (pinnedId && !pinnedEntry) setChoice(null);
    previous.current = reference ? { visit, id: reference.id } : null;
  }, [incomplete, labels, pinnedEntry, pinnedId, reference, visit]);
  const mobileIds = useMemo(() => reference ? entries.filter(entry => entry !== reference).map(entry => entry.id) : [],
    [entries, reference]);
  return { entries, labels, reference, mobileIds, pin, pinned: Boolean(pinnedEntry),
    fallback: fallback === visit, dismissFallback: () => setFallback(null),
    unavailable: incomplete ?? (entries.length < 2 ? "Include at least two protein structures to align." : null) };
}

export type AlignmentControls = ReturnType<typeof useAlignmentReference> & {
  onQuick?: () => void;
  onAdvanced?: () => void;
  onLigand?: () => void;
  ligandPanel?: LigandPanelState;
  ligandBlocked?: string;
};
export const AlignmentContext = createContext<AlignmentControls | null>(null);
