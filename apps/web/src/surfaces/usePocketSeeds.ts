import { QueryClient, useQueries } from "@tanstack/react-query";
import { useLayoutEffect, useState } from "react";
import { apiRequest } from "../api/client";
import type { AtomReference, Entry } from "../api/types";
import { entryLabel, sameSeed, type PocketSeed } from "./pocketSeeds";

interface SeedInventory {
  entry_id: string;
  artifact_id: string;
  candidates: { label: string; atom_ids: number[] }[];
}

function checkSource(entries: readonly Entry[], assigned: PocketSeed[], selection: AtomReference[]) {
  const id = selection[0]?.structure_id;
  if (!id || selection.some(atom => atom.structure_id !== id)) return {};
  const entry = entries.find(item => item.visible && item.id === id);
  if (!entry?.current_artifact_id) return { unavailable: true };
  const seed = assigned.find(item => sameSeed(item.atoms, selection));
  if (seed) return { seed };
  return { entry, artifact: entry.current_artifact_id };
}

/** Share checks within this form only. Removing a source cancels its pending request. */
export function usePocketSeeds(projectId: string | undefined, entries: readonly Entry[], assigned: PocketSeed[],
  selections: AtomReference[][]) {
  const [client] = useState(() => new QueryClient());
  const sources = selections.map(selection => checkSource(entries, assigned, selection));
  const owners = new Map<string, string>();
  for (const { entry, artifact } of sources) if (projectId && entry && artifact) owners.set(entry.id, artifact);
  const ids = [...owners.keys()];
  useLayoutEffect(() => {
    client.removeQueries({ predicate: query => {
      const [, owner, entry, artifact] = query.queryKey;
      return owner !== projectId || typeof entry !== "string" || !owners.has(entry) || owners.get(entry) !== artifact;
    } });
  });
  const queries = useQueries({ queries: ids.map(id => {
    const artifact = owners.get(id)!;
    return {
      queryKey: ["pocket-seeds", projectId, id, artifact], retry: false, staleTime: Infinity, gcTime: 0,
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const path = `/api/v1/projects/${encodeURIComponent(projectId!)}/entries/${encodeURIComponent(id)}/pocket-seeds`;
        const result = await apiRequest<SeedInventory>(`${path}?expected_artifact_id=${encodeURIComponent(artifact)}`, { signal });
        if (result.entry_id !== id || result.artifact_id !== artifact || !Array.isArray(result.candidates)
          || result.candidates.some(item => typeof item.label !== "string" || !Array.isArray(item.atom_ids)
            || !item.atom_ids.length || !item.atom_ids.every(Number.isSafeInteger))) throw new Error("Invalid ligand inventory");
        return result;
      },
    };
  }) }, client);
  return sources.map(({ seed, entry, unavailable }, index): {
    seed?: PocketSeed; pending?: boolean; failed?: boolean; retry?: () => void;
  } => {
    if (unavailable) return { failed: true };
    if (!entry || !projectId) return { seed };
    const query = queries[ids.indexOf(entry.id)];
    if (query.isFetching || query.isPending) return { pending: true };
    if (query.isError) return { failed: true, retry: () => { void query.refetch(); } };
    const selection = selections[index];
    for (const candidate of query.data.candidates) {
      if (candidate.atom_ids.length !== selection.length) continue;
      const atoms = candidate.atom_ids.map(atom_id => ({ structure_id: entry.id, atom_id }));
      if (sameSeed(atoms, selection)) return { seed: { active: false, atoms,
        label: `Selection · ${candidate.label} · ${entryLabel(entry, entries)} · atom #${candidate.atom_ids[0]}` } };
    }
    return {};
  });
}
