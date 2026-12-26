import { useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { chooseMobiles, methods, type LigandReport, type LigandPanelState } from "./ligand";

type Progress = { mobile: number; total: number; sample: number; samples: number };

export function LigandProgress({ project, phase, id }: { project: string; phase: "preview" | "apply"; id?: string }) {
  const [progress, setProgress] = useState<Progress | null>(null);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    const { signal } = controller;
    const poll = async () => {
      try {
        const value = await apiRequest<Progress | null>(`/api/v1/projects/${project}/alignments/progress/${id}`, { signal });
        if (!signal.aborted) setProgress(value);
      } catch {
        // The POST owns the outcome. Progress is advisory and short-lived.
        if (!signal.aborted) setProgress(null);
      }
      if (!signal.aborted) timer = window.setTimeout(() => void poll(), 400);
    };
    let timer = window.setTimeout(() => void poll(), 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [project, id]);

  return <div role="status" className="alignment-stack">
    {phase === "preview" ? "Preparing preview…" : "Applying alignment…"}
    {progress && <span>Mobile {progress.mobile} of {progress.total}
      {progress.samples > 0 && ` · Sample ${progress.sample} of ${progress.samples}`}</span>}
    <progress aria-label="Alignment progress" value={progress ? progress.mobile - 1 +
      (progress.samples ? progress.sample / progress.samples : 0) : undefined} max={progress?.total || 1}/>
  </div>;
}

function Scores({ report }: { report: LigandReport }) {
  const { rmsd, atom_pairs: pairs, reference_coverage: ref, mobile_coverage: mobile,
    shape_score: shape, feature_score: features, matched_features: count, sampling } = report;
  return <>
    {rmsd != null && <div>Mapped RMSD {rmsd.toFixed(2)} Å · {pairs.length} atoms</div>}
    {ref != null && mobile != null && <div>Coverage {Math.round(100 * ref)}% reference / {Math.round(100 * mobile)}% mobile</div>}
    {shape != null && <div>Shape overlap {shape.toFixed(3)}</div>}
    {features != null && <div>Feature overlap {features.toFixed(3)}{count != null && ` · ${count} sites`}</div>}
    {sampling && <div>Conformer {sampling.active_conformer_id} · internal change {sampling.change_rmsd.toFixed(2)} Å RMSD</div>}
    <small>{report.reason}</small>
    {pairs.length > 0 && <details>
      <summary>Atom mapping</summary>
      <div>Reference → mobile</div>
      {pairs.map(([left, right], index) => <div key={index}>{index + 1}. #{left} → #{right}</div>)}
    </details>}
    {sampling && <details>
      <summary>Sampling</summary>
      <div>{sampling.accepted} accepted · {sampling.generated} generated of {sampling.requested} requested</div>
      <div>Seed {sampling.seed} · {sampling.version}</div>
      <div>Internal change compares heavy atoms after removing rigid motion.</div>
    </details>}
  </>;
}

export function LigandResults({ state }: { state: LigandPanelState }) {
  const { draft, labels, result, committed, phase, blocked, run } = state;
  if (!result) return null;
  const failed = Object.entries(result.errors);
  const valid = draft.mobile_ids.filter(id => Object.hasOwn(result.reports, id));
  const warnings = Object.entries(result.reports).flatMap(([id, r]) => r.warnings.map(w => `${labels.get(id)} · ${w}`));
  return <>
    {committed === undefined && <strong role="status">
      {valid.length} of {draft.mobile_ids.length} previewed{failed.length > 0 && ` · ${failed.length} failed`} · Nothing applied
    </strong>}
    <div>Reference · {labels.get(draft.reference_id)}{draft.embedded && ` · ${draft.embedded.candidate.label}`}</div>
    <div>{draft.copies ? "Aligned copies" : "In place"} · {draft.options.flexible ? "Flexible" : "Rigid"}</div>
    {failed.map(([id, message]) => <div key={id} role="alert">{labels.get(id)} · {message}</div>)}
    {failed.length > 0 && valid.length > 0 && <button disabled={blocked || !!phase}
      onClick={() => run(chooseMobiles(draft, valid))}>Remove failed and preview again</button>}
    {warnings.map((warning, i) => <div key={i} className="ligand-warning">{warning}</div>)}
    {valid.length > 0 && <>
      <small>Overlap alone cannot establish a shared binding mode or affinity.</small>
      <details open>
        <summary>Details</summary>
        {valid.map(id => {
          const report = result.reports[id];
          return <section key={id}>
            <strong>{labels.get(id)} · {methods[report.method]?.[0] ?? report.method}</strong>
            <Scores report={report}/>
          </section>;
        })}
      </details>
    </>}
  </>;
}
