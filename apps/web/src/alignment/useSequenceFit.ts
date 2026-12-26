import { createContext, useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import type { Project } from "../api/types";
import { useWorkspaceStore, type WorkspaceProjectVisit } from "../store/workspace";
import { includedEntry } from "../structures/workspace";
import type { SequenceFit } from "./sequence";

type Display = { fit: SequenceFit | null; aligned: boolean; unavailable: boolean; switchMode: (aligned: boolean) => void };
export const SequenceFitContext = createContext<Display | null>(null);

type Receipt = { visit: WorkspaceProjectVisit; revision: number; fit: SequenceFit | null; failed?: boolean };

export function currentFit(project: Project, fit: SequenceFit) {
  return fit.revision === project.revision &&
    includedEntry(project, fit.reference_id)?.current_artifact_id === fit.reference_artifact_id &&
    fit.mobiles.every(m => includedEntry(project, m.output_entry_id)?.current_artifact_id === m.output_artifact_id);
}

export function useSequenceFit(project: Project | undefined, visit: WorkspaceProjectVisit, eligible: boolean) {
  const [history, setHistory] = useState<Receipt>();
  const [confirmed, setConfirmed] = useState<Receipt>();
  const [mode, setMode] = useState<{ visit: WorkspaceProjectVisit; aligned: boolean }>();
  const projectId = project?.id;
  const revision = project?.revision;
  const direct = confirmed?.visit === visit && confirmed.revision === revision ? confirmed.fit : null;
  useEffect(() => {
    if (!eligible || !projectId || revision === undefined || direct) return;
    const controller = new AbortController();
    const { signal } = controller;
    void apiRequest<SequenceFit | null>(`/api/v1/projects/${projectId}/alignments/current`, { signal, cache: "no-store" })
      .then(fit => { if (!signal.aborted) setHistory({ visit, revision, fit }); })
      .catch(() => { if (!signal.aborted) setHistory({ visit, revision, fit: null, failed: true }); });
    return () => controller.abort();
  }, [eligible, projectId, revision, visit, direct]);

  const result = history?.visit === visit && history.revision === revision ? history : null;
  const candidate = direct ?? result?.fit;
  const fit = eligible && project && candidate && currentFit(project, candidate) ? candidate : null;
  const switchMode = (aligned: boolean) => setMode({ visit, aligned });
  const display: Display = {
    fit, aligned: Boolean(fit) && (mode?.visit !== visit || mode.aligned),
    unavailable: eligible && !direct && Boolean(result?.failed), switchMode,
  };

  function confirm(next: Project, referenceId: string, reports: Record<string, SequenceFit["mobiles"][number]["fit"]>) {
    // Changed batches must read published output identities (including copies).
    // A successful no-op has no command and retains the original entries.
    const unchanged = next.revision === revision;
    const reference = includedEntry(next, referenceId);
    if (!reference?.current_artifact_id) return;
    const fit = unchanged ? {
      command_id: "session", revision: next.revision, reference_id: referenceId,
      reference_artifact_id: reference.current_artifact_id,
      mobiles: Object.entries(reports).map(([id, report]) => ({
        output_entry_id: id, output_artifact_id: includedEntry(next, id)?.current_artifact_id ?? "", fit: report,
      })),
    } : null;
    setConfirmed({ visit, revision: next.revision, fit });
    switchMode(useWorkspaceStore.getState().sequenceDisplay === "expanded");
  }
  return { display, confirm };
}
