import { AlertTriangle, Check, CircleHelp, LoaderCircle } from "lucide-react";
import { useState } from "react";
import type { LegacyEditJournalRecord, LegacyEditSnapshot } from "../editing/legacyEdit";
import "./legacy-edit-status.css";

export interface LegacyEditStatusProps {
  snapshot: LegacyEditSnapshot;
  onReview: () => Promise<void>;
  onContinue: () => void | Promise<void>;
  onReload: () => void;
  projectLabel?: string;
}

function scopeLabel(record: LegacyEditJournalRecord): string {
  const scope = record.capture.scope;
  switch (scope.kind) {
    case "all": return "Entire entry";
    case "atoms": return `Selected atoms (${scope.ids.length})`;
    case "residues": return `Selected residues (${scope.ids.length})`;
    case "chains": return `Selected chains (${scope.ids.length})`;
    case "bond": return `Bond ${scope.bondId} · moving atoms (${scope.movableAtomIds.length})`;
  }
}

function RetainedRecord({ record }: { record: LegacyEditJournalRecord }) {
  const [intentOpen, setIntentOpen] = useState(false);
  return <li>
    <p><strong>{record.capture.targetLabel}</strong> · {record.capture.intent.edit.operation}</p>
    <p>{scopeLabel(record)}</p>
    <p>{record.outcome === "not-sent" ? "Not submitted."
      : record.outcome === "confirmed" ? `Confirmed${record.confirmation ? ` at revision ${record.confirmation.revision}` : ""}.`
        : "Outcome unknown; an earlier result may still arrive."}</p>
    {record.acknowledged ? <p>Reviewed continuation retained at revision {record.acknowledged.revision}. The earlier outcome remains unknown.</p> : null}
    <details onToggle={event => { if (event.target === event.currentTarget) setIntentOpen(event.currentTarget.open); }}>
      <summary>Exact retained intent</summary>
      {intentOpen ? <pre aria-label={`Retained intent for ${record.id}`}>{JSON.stringify(record.capture, null, 2)}</pre> : null}
    </details>
  </li>;
}

/** Controlled recovery presentation. Review and continuation never dispatch an edit here. */
export function LegacyEditStatus({ snapshot, onReview, onContinue, onReload, projectLabel }: LegacyEditStatusProps) {
  const [recordsOpen, setRecordsOpen] = useState(false);
  const unknown = snapshot.records.filter(record => record.outcome === "unknown");
  const unresolved = unknown.filter(record => !record.acknowledged);
  const pendingTarget = unresolved.length === 1 ? unresolved[0].capture.targetLabel : null;
  const unavailable = snapshot.recovery.kind === "unavailable";
  const invalid = snapshot.recovery.kind === "invalid";
  const uncertainty = snapshot.recovery.uncertainty;
  const review = !snapshot.pending ? snapshot.review?.current : null;
  const feedback = snapshot.feedback;
  const result = feedback?.result;
  const feedbackRecord = feedback ? snapshot.records.find(record => record.id === feedback.recordId) : undefined;
  const hasUnknownHistory = unknown.length > 0 || uncertainty !== null;
  const needsRecovery = snapshot.blocked || unavailable || invalid || uncertainty !== null;
  if (!snapshot.pending && !snapshot.blocked && !snapshot.error && !result && !snapshot.records.length && !uncertainty) return null;
  const heading = snapshot.pending ? pendingTarget ? `Applying to ${pendingTarget}…` : "Applying edit…"
    : snapshot.blocked ? "Status unknown" : hasUnknownHistory ? "Earlier outcome remains unknown" : result ? "Edit confirmed" : "Retained edit information";
  const StatusIcon = snapshot.pending ? LoaderCircle : snapshot.blocked || hasUnknownHistory ? CircleHelp : result ? Check : AlertTriangle;
  return <section className="legacy-edit-status" aria-label="Captured edit status" data-state={snapshot.pending ? "pending" : snapshot.blocked ? "unknown" : "retained"}>
    <p className="legacy-edit-heading" role="status" aria-live="polite" aria-atomic="true"><StatusIcon size={16} aria-hidden="true" className={snapshot.pending ? "legacy-edit-progress" : undefined} /><strong>{heading}</strong></p>
    {snapshot.pending ? <p>You can close this tool.</p> : null}
    {snapshot.blocked ? <p>Earlier edit outcome is unknown. It may still arrive. Do not repeat the earlier command.</p> : null}
    {unavailable ? <p>Recovery information is unavailable. Editing remains paused.</p> : invalid ? <p>Recovery information could not be read completely. Earlier edit information remains unknown.</p> : null}
    {uncertainty ? <p>Earlier edit identity is unavailable.{!snapshot.blocked && !snapshot.pending ? " Reviewed continuation is retained for this project; the earlier outcome remains unknown." : ""}</p> : null}
    {snapshot.error ? <p className="legacy-edit-error" role="alert">{snapshot.error}</p> : null}
    {needsRecovery || snapshot.error ? <div className="legacy-edit-actions">
      <button type="button" disabled={!snapshot.canReview || snapshot.pending} onClick={() => { if (snapshot.canReview && !snapshot.pending) void onReview(); }}>
        {snapshot.records.length ? "Review captured project/history" : "Review current project/history"}
      </button>
      <button type="button" disabled={snapshot.pending} onClick={onReload}>Reload recovery information</button>
    </div> : null}
    {review ? <div className="legacy-edit-review" role="region" aria-label="Reviewed current project and history">
      {projectLabel ? <p><strong>{projectLabel}</strong></p> : null}
      <p>Reviewed revision {review.revision} · checkpoint revision {review.checkpointRevision}.</p>
      {review.targets.length ? <ul>{review.targets.map(target => <li key={target.entryId}>
        <p>Entry {target.entryId}</p><p>{target.artifactId === null ? "Target absent or current structure unavailable." : `Current artifact: ${target.artifactId}`}</p>
        <p>{target.locked === null ? "Lock state unavailable." : target.locked ? "Locked." : "Unlocked."}</p>
      </li>)}</ul> : <p>No earlier target identity is available; this review covers the current project and history.</p>}
      <p>Next undo: {review.undo ?? "None"}. Next redo: {review.redo ?? "None"}.</p>
      <p>The earlier outcome remains unknown. Continuing does not repeat or undo the earlier edit. A new command requires a separate deliberate action.</p>
      <button type="button" disabled={!snapshot.canReview || snapshot.pending} onClick={() => { if (snapshot.review && snapshot.canReview && !snapshot.pending) void onContinue(); }}>Continue from reviewed state</button>
    </div> : null}
    {result ? <div className="legacy-edit-result" role="region" aria-label="Confirmed captured edit result">
      <p><strong>{feedbackRecord?.capture.targetLabel ?? projectLabel ?? "Captured edit"}</strong> · {result.report.operation}</p>
      <p>Confirmed revision {result.project.revision}.</p>
      {result.report.operation === "coordinates.cleanup" && "force_field" in result.report ? <dl>
        <div><dt>Method</dt><dd>{result.report.force_field ?? "Unavailable"}</dd></div>
        <div><dt>Convergence</dt><dd>{result.report.converged === true ? "Converged" : result.report.converged === false ? "Not converged" : "Unavailable"}</dd></div>
      </dl> : null}
      <details><summary>Warnings ({result.warnings.length})</summary><ul>{result.warnings.map((warning, index) => <li key={`${warning.code}-${index}`}>{warning.message}</li>)}</ul></details>
    </div> : null}
    {snapshot.records.length ? <details className="legacy-edit-records" onToggle={event => { if (event.target === event.currentTarget) setRecordsOpen(event.currentTarget.open); }}>
      <summary>Earlier edit records ({snapshot.records.length})</summary>
      {recordsOpen ? <ul>{snapshot.records.map(record => <RetainedRecord key={record.id} record={record} />)}</ul> : null}
    </details> : null}
  </section>;
}
