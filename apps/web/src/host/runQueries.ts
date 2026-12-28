import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { Project } from "../api/types";

export interface Summary {
  id: string;
  tool_id: string;
  environment: string;
  revision: number;
  status: string;
  error: string | null;
  cancel: boolean;
  complete: boolean;
  retention_paused?: boolean;
  archived?: boolean;
  import_state?: "off" | "pending" | "importing" | "imported" | "review" | "skipped";
  import_error?: string | null;
  created: number;
  updated: number;
}

export async function request<T>(url: string, options: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, mode: "same-origin", cache: "no-store", redirect: "error" });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { detail?: { message?: string } } | null;
    throw new Error(payload?.detail?.message ?? "Run service unavailable. Retry when connected.");
  }
  return await response.json() as T;
}

export function updating(run: Summary) {
  if (run.retention_paused) return false;
  return !run.complete || run.import_state === "pending" || run.import_state === "importing";
}

// The server records the submitted revision. A successful automatic import
// advances it once, so equality still means the workspace needs a refresh.
function behind(run: Summary, revision: number) {
  return !run.archived && run.import_state === "imported" && run.revision >= revision;
}

export function useRunList(project: Project | undefined, visible: boolean) {
  const id = project?.id;
  return useQuery({
    queryKey: ["installed-runs", id],
    enabled: !!id,
    queryFn: ({ signal }) => request<Summary[]>(`/api/v1/projects/${encodeURIComponent(id ?? "")}/host/runs`, { signal }),
    retry: false,
    refetchInterval: query => {
      if (!project) return false;
      const runs = query.state.data;
      if (visible) return runs?.some(updating) ? 3000 : 15000;
      if (query.state.status === "error") return 15000;
      return runs?.some(run => behind(run, project.revision) ||
        (!run.archived && !run.retention_paused &&
          (run.import_state === "pending" || run.import_state === "importing"))) ? 3000 : false;
    },
  });
}

export function useAutomaticImports(project: Project | undefined) {
  const client = useQueryClient();
  const { data, dataUpdatedAt } = useRunList(project, false);
  const id = project?.id;
  const revision = project?.revision;
  useEffect(() => {
    if (!id || revision === undefined || !data?.some(run => behind(run, revision))) return;
    // Retry on the next successful observation if the project read failed.
    // Leave in-flight reads intact even if a second run finishes meanwhile.
    void client.invalidateQueries({ queryKey: ["project", id] }, { cancelRefetch: false });
    void client.invalidateQueries({ queryKey: ["projects"] }, { cancelRefetch: false });
  }, [client, id, revision, data, dataUpdatedAt]);
}

export async function refreshSubmittedRuns(client: QueryClient, id: string) {
  // A list read started before admission may have no data yet. Cancel it
  // explicitly, even on a lost acknowledgement or after leaving setup.
  const queryKey = ["installed-runs", id];
  await client.cancelQueries({ queryKey, exact: true });
  await client.invalidateQueries({ queryKey });
}
