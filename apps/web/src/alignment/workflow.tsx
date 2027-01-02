import { WindowFrame } from "../components/WindowFrame";
import { useSequenceFit } from "./useSequenceFit";
import { createContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { definitelyUnapplied, type EditAttemptController } from "../editing/attempt";
import { apiRequest } from "../api/client";
import type { CoordinatePatch, Entry, Project, Selection } from "../api/types";
import { useWorkspaceStore, type WorkspaceProjectVisit } from "../store/workspace";
import { Advanced, type Draft } from "./Advanced";
import { entryLabels, orderedCandidates, type AlignmentControls } from "./reference";
import { ligandDraft, ligandRequest, type AlignmentOutcome, type LigandDraft, type LigandPanelState, type LigandReport } from "./ligand";
import type { EntrySort } from "../entryFilters/types";
import "./workflow.css";

type Report = {
  method: string; reason: string; mapping: number[][]; atom_pairs: number[][];
  reference_coverage: number; mobile_coverage: number; region_count: number; retained_region_count: number;
  fit: { rmsd: number; retained: number[] }; warnings: string[];
};
type Outcome = AlignmentOutcome<Report>;
type Session = {
  revision: number; visit: WorkspaceProjectVisit; labels: Map<string, string>;
  advanced: boolean; message?: string; committed?: number;
} & (
  | { kind: "protein"; draft: Draft; result?: Outcome }
  | { kind: "ligand"; draft: LigandDraft; entries: Entry[]; result?: AlignmentOutcome<LigandReport> }
);
export const AlignmentPreview = createContext<CoordinatePatch[] | null>(null);

function renderDetails({ result, labels }: { result: Outcome; labels: Map<string,string> }) {
  return <details open={Boolean(result.patches.length)}>
    <summary>Details</summary>
    {Object.entries(result.reports).map(([id, r]) =>
      <section key={id}>
        <strong>{labels.get(id)} · {r.method}</strong>
        <div>{r.reason}</div>
        <div>{r.mapping.length} mapped residues · {r.retained_region_count} of {r.region_count} reference targets retained</div>
        <div>Mapping coverage {Math.round(100*r.reference_coverage)}% reference / {Math.round(100*r.mobile_coverage)}% mobile</div>
        <div>{r.fit.retained.length} matched atoms · {r.atom_pairs.length-r.fit.retained.length} rejected · RMSD {r.fit.rmsd.toFixed(2)} Å</div>
      </section>)}
  </details>;
}

export function useAlignment(project: Project | undefined, visit: WorkspaceProjectVisit,
  controls: AlignmentControls, sort: EntrySort, selection: Selection, mutate: (run: () => Promise<Project>) => Promise<Project>,
  attempts: EditAttemptController, check: (owner: string) => Promise<void>,
  undo: () => void, blocked: boolean, onReserve: (reserved: boolean) => void) {
  const sequenceFit = useSequenceFit(project, visit, controls.entries.length >= 2);
  const [session, set] = useState<Session | null>(null);
  const [phase, setPhase] = useState<"preview" | "apply" | null>(null);
  const [progressId, setProgressId] = useState<string>();
  const [expanded, setExpanded] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const active = session?.visit === visit ? session : null;
  const stale = active && active.revision !== project?.revision && active.committed === undefined;
  const state = active && !stale ? active : null;
  const reserved = !!state && (phase !== null || !!state.result?.patches.length);
  useLayoutEffect(() => { onReserve(reserved); }, [onReserve, reserved]);
  const close = () => {
    if (phase === "apply") return;
    pending.current?.abort();
    pending.current = null;
    set(null);
    setPhase(null);
    document.querySelector<HTMLButtonElement>(state?.kind === "ligand"
      ? 'button[aria-label="Alignment options"]' : 'button[aria-label="Align"]')?.focus();
  };
  useLayoutEffect(() => {
    if (session && (!active || (stale && phase !== "apply"))) {
      pending.current?.abort();
      pending.current = null;
      set(null);
      setPhase(null);
    }
  }, [active, session, phase, stale]);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => { if (state?.advanced) panel.current?.focus(); }, [state?.advanced]);

  useLayoutEffect(() => {
    if (state?.advanced && (state.result || state.message) && !phase) {
      feedback.current?.focus();
      feedback.current?.scrollIntoView({ block: "start" });
      if (feedback.current) feedback.current.scrollTop = 0;
    }
  }, [state, phase]);

  async function run(current: Session, apply = false) {
    if (!project || pending.current || blocked || project.revision !== current.revision) return;
    const controller = new AbortController();
    pending.current = controller;
    const owns = () => pending.current === controller && useWorkspaceStore.getState().projectVisit === current.visit;
    const request = async (digest?: string, attemptId?: string): Promise<Session> => {
      const progress = current.kind === "ligand" ? crypto.randomUUID() : undefined;
      setProgressId(progress);
      const send = <R,>() => apiRequest<AlignmentOutcome<R>>(`/api/v1/projects/${project.id}/alignments`, {
        method: "POST", signal: attemptId ? undefined : controller.signal,
        body: JSON.stringify({
          ...(current.kind === "ligand" ? ligandRequest(current.draft) : current.draft),
          include_preview: current.advanced, selection, expected_revision: current.revision,
          preview_digest: digest, attempt_id: attemptId, progress_id: progress,
        }),
      });
      return current.kind === "ligand"
        ? { ...current, result: await send<LigandReport>() }
        : { ...current, result: await send<Report>() };
    };
    let submitting = false;
    try {
      setPhase(apply ? "apply" : "preview");
      const reviewed = apply ? current : await request();
      const result = reviewed.result;
      if (!owns() || !result) return;
      if (Object.keys(result.errors).length || (!apply && current.advanced)) {
        setExpanded(false);
        set({ ...reviewed, message: undefined });
        return;
      }
      submitting = true;
      setPhase("apply");
      const next = await mutate(async () => {
        if (!owns()) throw new Error("Alignment cancelled.");
        const entryId = current.draft.reference_id;
        const artifactId = project.entries.find(e => e.id === entryId)?.current_artifact_id;
        if (!artifactId) throw new Error("Reference unavailable.");
        const submitted = await attempts.submitTracked({
          projectId: project.id, entryId, artifactId, expectedRevision: current.revision,
          kind: "alignment", operation: "coordinates.align",
          targetLabel: "Align to " + current.labels.get(entryId),
        }, async attemptId => {
          const { result: committed } = await request(result.digest, attemptId);
          if (!committed?.project) throw new Error("Missing alignment confirmation.");
          return { project: committed.project, warnings: [], applied: committed.project.revision !== current.revision };
        });
        return submitted.project;
      });
      if (owns()) {
        if (reviewed.kind === "protein" && reviewed.result) {
          sequenceFit.confirm(next, reviewed.draft.reference_id, reviewed.result.reports);
        }
        const done = { ...reviewed, advanced: false, committed: next.revision, message: undefined };
        if (done.result) done.result = { ...done.result, patches: [] };
        set(done);
      }
    } catch (error) {
      if (submitting && !definitelyUnapplied(error)) {
        if (owns()) set(null);
        await check(project.id);
      } else if (owns()) {
        set({ ...current, result: undefined, message: error instanceof Error ? error.message : "Unable to preview the alignment." });
      }
    } finally {
      if (pending.current === controller) { pending.current = null; setPhase(null); }
    }
  }

  function start(advanced: boolean) {
    if (blocked || !project || !controls.reference || pending.current) return;
    const current: Session = { kind: "protein", visit, revision: project.revision, labels: controls.labels, advanced,
      draft: { reference_id: controls.reference.id, mobile_ids: controls.mobileIds, copies: false,
        options: { method: "auto", anchors: "ca", cutoff: null, region: "whole", ids: [],
          ligand_id: null, radius: 5, overrides: {}, pairs: {} } } };
    set(current);
    if (!advanced) void run(current);
  }
  const occupied = phase ? "Wait for alignment to finish." : state?.advanced
    ? `Cancel ${state.kind === "protein" ? "Protein Alignment" : "Ligand Superposition"} before starting another fit.` : undefined;
  function startLigand() {
    if (blocked || occupied || !project || pending.current) return;
    const entries = orderedCandidates(project, sort).filter(e =>
      e.structure_type === "ligand" || e.structure_type === "complex" || e.structure_type === "protein");
    set({ kind: "ligand", visit, revision: project.revision, entries, labels: entryLabels(entries),
      advanced: true, draft: ligandDraft(entries) });
  }
  const ligandPanel: LigandPanelState | undefined = state?.kind === "ligand" ? {
    ...state, phase, progressId, blocked, close, undo,
    change: draft => { if (!pending.current) set({ ...state, draft, result: undefined, message: undefined }); },
    run: (draft, apply) => {
      const next = apply ? state : { ...state, draft, result: undefined, message: undefined };
      if (!apply && !blocked && !pending.current) set(next);
      void run(next, apply);
    },
    stop: () => {
      if (phase !== "preview") return;
      pending.current?.abort();
      pending.current = null;
      setPhase(null);
      set({ ...state, result: undefined, message: "Preview cancelled. Nothing applied." });
    },
  } : undefined;
  const failed = state?.message || Object.keys(state?.result?.errors ?? {}).length;
  const finished = state?.committed !== undefined;
  const preview = state?.result?.patches.length ? state.result.patches : null;
  return {
    controls: { ...controls,
      unavailable: occupied ?? controls.unavailable, ligandBlocked: occupied,
      onLigand: startLigand, ligandPanel,
      onQuick: () => start(false), onAdvanced: () => start(true) },
    preview,
    sequenceFit: sequenceFit.display,
    panel: state?.kind === "protein" && <aside data-floating-panel className="alignment-panel protein-panel" data-preview={preview ? expanded ? "expanded" : "compact" : undefined} aria-label="Protein alignment results"
      tabIndex={-1} ref={panel} onKeyDown={e => {
        if (e.key === "Escape") { e.stopPropagation(); close(); }
        // Enter the form directly. Shift+Tab from Reference still reaches placement.
        if (e.key === "Tab" && !e.shiftKey && e.target === e.currentTarget) {
          const reference = e.currentTarget.querySelector<HTMLSelectElement>(".alignment-advanced select:enabled");
          if (reference?.getClientRects().length) { e.preventDefault(); reference.focus(); }
        }
      }}>
      <WindowFrame name="Protein Alignment" kind="tool" headingClass="alignment-heading"
        closeLabel={!phase && !state.advanced ? "Dismiss alignment" : null} onClose={close}
        title={<strong role="status">{phase === "apply" ? "Applying alignment…" : phase ? "Aligning…" :
          finished ? state.revision === state.committed ? "Already aligned" :
          `Aligned ${state.draft.mobile_ids.length} to ${state.labels.get(state.draft.reference_id)}` :
          failed ? "No changes" : "Protein Alignment"}</strong>}>
      <div className="window-body" ref={body}>
      {state.advanced && <Advanced value={state.draft} controls={controls} disabled={!!phase}
        onChange={draft => set({ ...state, draft, message: undefined, result: undefined })}/>}
      {(state.message || state.result) && <div className="alignment-feedback" ref={feedback} tabIndex={-1}>
      {state.message && <div role="alert">{state.message}</div>}
      {state.result && <>
        {Object.entries(state.result.errors).map(([id, text]) => <div role="alert" key={id}>{state.labels.get(id)} · {text}</div>)}
        {Object.entries(state.result.reports).map(([id,r]) => r.warnings.map(w => <div key={id+w}>{state.labels.get(id)} · {w}</div>))}
        {renderDetails({ result: state.result, labels: state.labels })}
      </>}
      </div>}
      </div>
      <footer>
        {finished && state.committed === project?.revision && state.revision !== state.committed &&
          <button disabled={blocked} onClick={() => { close(); undo(); }}>Undo</button>}
        {!!failed && !state.advanced && <button onClick={() => set({ ...state, advanced: true })}>Review</button>}
        {state.advanced && <>
          {preview && <button className="alignment-expand" disabled={!!phase} aria-expanded={expanded}
            onClick={() => { setExpanded(!expanded); if (body.current) body.current.scrollTop = 0; }}>
            {expanded ? "Show fit" : "Fit settings"}
          </button>}
          <button className="alignment-refresh" disabled={!!phase || blocked || !state.draft.mobile_ids.length} onClick={() => void run(state)}>Preview</button>
          <button disabled={!!phase || blocked || !preview} onClick={() => void run(state, true)}>Apply</button>
        </>}
        {(state.advanced || phase) && <button disabled={phase === "apply"} onClick={close}>Cancel</button>}
      </footer>
      </WindowFrame>
    </aside>,
  };
}
