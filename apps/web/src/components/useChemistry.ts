import { useQuery } from "@tanstack/react-query";
import { projectApi } from "../api/client";
import type { Entry, Project } from "../api/types";

export function useChemistry(project: Project, entry: Entry | undefined, instance: string | null, atoms: number[], enabled: boolean) {
  const artifact = entry?.current_artifact_id;
  const ids = [...atoms].sort((a, b) => a - b);
  return useQuery({
    queryKey: ["chemistry", project.id, project.revision, entry?.id, artifact, instance, ids],
    enabled: enabled && !!artifact && !!ids.length,
    retry: false, staleTime: Infinity, gcTime: 60_000,
    queryFn: async ({ signal }) => {
      if (!entry || !artifact) throw new Error("Select a current molecule.");
      const report = await projectApi.chemistry(project, entry.id, artifact, instance, ids, signal);
      const members = new Set(ids);
      if (report.entry_id !== entry.id || report.artifact_id !== artifact || report.revision !== project.revision
        || report.instance_id !== instance || report.atom_ids.length !== ids.length || report.atom_ids.some((id, i) => id !== ids[i])
        || report.sites.some(site => !site.atom_ids.length || site.atom_ids.length > 2
          || !site.atom_ids.some(id => members.has(id)) || (site.editable && (!site.atom_ids.every(id => members.has(id))
            || !(site.field === "formal_charge" && site.atom_ids.length === 1
              || site.field === "order" && site.atom_ids.length === 2 && site.bond_id !== null))))) {
        throw new Error("The chemical sites changed. Refresh the target and try again.");
      }
      return report;
    },
  });
}
