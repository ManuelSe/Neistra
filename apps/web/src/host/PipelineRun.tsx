import "./pipelineEditor.css";
import { ReviewFields, type ProducerSummary } from "./ReviewFields";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { refreshSubmittedRuns, request, type Summary } from "./runQueries";
import type { Graph, State } from "./pipelineGraph";
import type { Monitor } from "./RunMonitor";

interface Review {
  id: string;
  fingerprint: string;
  effective: Record<string, unknown>;
  producer_review?: Record<string, ProducerSummary>;
  warnings: { stage?: string; blocking?: boolean; message: string }[];
}

function post<T>(url: string, body: unknown) {
  return request<T>(url, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body) });
}

export function PipelineLaunch({ project, state, disabled }: {
  project: string; state: State; disabled: boolean;
}) {
  const client = useQueryClient();
  const base = "/api/v1/projects/" + encodeURIComponent(project) + "/host";
  const review = useMutation({ retry: false,
    mutationFn: () => post<Review>(base + "/pipeline/review", state) });
  const submit = useMutation({ retry: false, mutationKey: ["submit-pipeline", project], mutationFn: (item: Review) =>
    post<Summary>(base + "/reviews/" + encodeURIComponent(item.id) + "/submit", { fingerprint: item.fingerprint }),
    onSettled: () => refreshSubmittedRuns(client, project) });
  const item = review.data;
  return <section className="pipeline-launch" aria-label="Pipeline review">
    {item && !submit.data && <>
      <strong>Local · {state.graph?.compute?.name ?? "Instance default"}</strong>
      {Object.entries(item.effective).map(([id, settings]) => <details key={id}>
        <summary>{id} · Effective settings</summary><pre>{JSON.stringify(settings, null, 2)}</pre>
      </details>)}
      {Object.entries(item.producer_review ?? {}).map(([id, values]) =>
        <ReviewFields key={id} stage={id} values={values} />)}
      {item.warnings.map((warning, i) => <div key={i} role="alert">{warning.stage && warning.stage + " · "}{warning.message}</div>)}
    </>}
    {submit.data ? <small role="status">Submitted · Open Runs to track {submit.data.id.slice(0, 8)}.</small> :
      <div className="pipeline-actions">
        <button type="button" disabled={disabled || review.isPending || submit.isPending || item?.warnings.some(w => w.blocking)}
          onClick={() => item ? submit.mutate(item) : review.mutate()}>
          {review.isPending ? "Reviewing…" : submit.isPending ? "Submitting…" : item ? "Submit pipeline" : "Review pipeline"}
        </button>
        {item && <button type="button" disabled={submit.isPending}
          onClick={() => { submit.reset(); review.reset(); }}>Discard review</button>}
      </div>}
    {review.error && <div role="alert">{review.error.message}</div>}
    {submit.error && <div role="alert">{submit.error.message} Check Runs before trying again.</div>}
  </section>;
}

interface Plan {
  eligible: boolean;
  blocked: number;
  fingerprint: string;
  tasks: { job: string; action: string }[];
}

export interface PipelineDetails {
  can_review_recovery: boolean;
  stages: { stage: string; phase: string; child: string | null }[];
  monitor?: Monitor | null;
}

export function PipelineStatus({ graph, run, project }: {
  graph: Graph; run: Summary & PipelineDetails; project: string;
}) {
  const [selected, select] = useState(graph.stages[0]?.id);
  const client = useQueryClient();
  const url = "/api/v1/projects/" + encodeURIComponent(project) + "/host/pipeline/" +
    encodeURIComponent(run.id) + "/recovery";
  const plan = useMutation({ retry: false, mutationFn: () => post<Plan>(url, {}) });
  const resume = useMutation({ retry: false, mutationFn: (fingerprint: string) => post<Summary>(url, { fingerprint }),
    onSettled: () => refreshSubmittedRuns(client, project) });
  const { reset } = plan;
  useEffect(() => { reset(); }, [run.updated, reset]);
  const current = graph.stages.find(s => s.id === selected);
  return <section className="pipeline-launch" aria-label="Pipeline stages">
    <strong>{graph.name}</strong>
    <div className="pipeline-actions">{graph.stages.map(stage => {
      const row = run.stages.find(r => r.stage === stage.id);
      const child = run.monitor?.children.find(c => c.job === row?.child);
      return <button key={stage.id} type="button" aria-pressed={stage.id === selected}
        onClick={() => select(stage.id)}>{stage.id} · {child?.status ?? row?.phase ?? "pending"}</button>;
    })}</div>
    {current && <>
      <small>{current.id} · {current.tool_id}</small>
      {Object.entries(current.links).map(([port, from]) => <div key={port}>{from.stage}.{from.output} → {port}</div>)}
    </>}
    {run.complete && ["FAILED", "CANCELLED"].includes(run.status) && !run.can_review_recovery &&
      <small>Recovery unavailable. Review the saved pipeline to start a new run.</small>}
    {run.can_review_recovery && <>
      <button type="button" disabled={plan.isPending || resume.isPending}
        onClick={() => { resume.reset(); plan.mutate(); }}>Review recovery</button>
      {plan.data && <>
        {plan.data.tasks.map((task, i) => <div key={i}>
          {run.stages.find(s => s.child === task.job)?.stage ?? task.job} · {task.action}
        </div>)}
        {plan.data.eligible ? <button type="button" disabled={resume.isPending || resume.isSuccess}
          onClick={() => plan.data && resume.mutate(plan.data.fingerprint)}>Resume pipeline</button> :
          <div role="alert">Recovery unavailable · {plan.data.blocked} blockers</div>}
      </>}
      {(resume.error || plan.error) && <div role="alert">{resume.error?.message ?? plan.error?.message}</div>}
    </>}
  </section>;
}
