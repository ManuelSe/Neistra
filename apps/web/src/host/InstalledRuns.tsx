import type { Notify } from "../components/ApplicationNotice";
import { PipelineStatus, type PipelineDetails } from "./PipelineRun";
import type { Graph } from "./pipelineGraph";
import { request, type Summary, updating, useRunList } from "./runQueries";
import { NumericReport } from "./ResultPreview";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, CopyPlus, Download, RefreshCw } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import type { ImportResult, Project } from "../api/types";
import { Modal } from "../components/Modal";
import type { Profile } from "./compute";
import { SlurmResources } from "./SlurmResources";
import { RunMonitor, type Monitor } from "./RunMonitor";
import type { RoleBindings } from "./roleBindings";
import { PoseBrowser, StructurePreview } from "./PoseBrowser";
import { RepresentativeResults } from "./RepresentativeResults";
import { TrajectoryResult } from "./TrajectoryResult";
import { RunTable } from "./RunTable";
import "./installedRuns.css";

type Draft = { tool_id: string; settings: Record<string, unknown>; inputs: RoleBindings };
interface ProjectActions {
  project: Project;
  writeBlocked: boolean;
  assertWritable?: (projectId: string) => void;
  onProjectUpdate: (project: Project) => void;
  onNotice: Notify;
}

function reportImport(onNotice: Notify, message: string, warnings: ImportResult["warnings"]) {
  onNotice("success", [message, ...warnings.map(item => item.message)].join(" "),
    warnings.length ? "persistent" : "transient");
}

interface Props extends ProjectActions {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onReuse: (draft: Draft) => void;
}

type Result = { name: string; kind: "metric"; value: string | boolean | number }
  | { name: string; kind: "artifact"; available: boolean; sha256?: string; suffix?: string; pdb_frame?: string; representatives?: boolean; incorporable?: boolean; import_warning?: string; trajectory_pair?: boolean; poses?: boolean; table?: boolean; report?: boolean };

interface Details extends Summary, PipelineDetails {
  rows: Result[];
  draft: Draft & { compute?: Profile | null; graph?: Graph };
  monitor?: Monitor | null;
  logs: string[];
  effective: Record<string, unknown>;
  sources: Record<string, unknown>[];
  warnings: { message: string; role?: string; stage?: string }[];
}

function timestamp(seconds: number) {
  return new Date(seconds * 1000).toLocaleString();
}

function canCancel(run: Summary) {
  return !run.complete && !run.cancel && !["CANCELLED", "FAILED", "COMPLETED", "REJECTED"].includes(run.status);
}

interface Selection {
  table_index?: number;
  ordinals?: number[];
  index: number;
  file: string;
  frame?: string;
  primary?: boolean;
  revision: number;
}

function Results({ run, url, actions }: { run: Details; url: string; actions: ProjectActions }) {
  const { rows } = run;
  const { project, writeBlocked, assertWritable, onProjectUpdate, onNotice } = actions;
  const [selection, setSelection] = useState<Selection>();
  const incorporate = useMutation({
    retry: false,
    mutationFn: ({ index, revision, table_index, ordinals }: Selection) => {
      if (writeBlocked || revision !== project.revision) throw new Error("Review the current project before importing.");
      assertWritable?.(project.id);
      return request<ImportResult>(`${url}/files/${index}/incorporate`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expected_revision: revision, table_index, ordinals }),
      });
    },
    onSuccess: (result, request) => {
      onProjectUpdate(result.project);
      const count = result.imported_entry_ids.length;
      const message = request.ordinals ? (result.project.revision === request.revision
        ? "Selected records already present." : "Added missing records to the result group.") : count ? `Imported ${count} ${count === 1 ? "entry" : "entries"}.` : "No new entries added.";
      reportImport(onNotice, message, result.warnings);
      setSelection(undefined);
    },
    onError: error => onNotice("error", error.message),
  });
  const changed = selection && selection.revision !== project.revision;
  const [preview, setPreview] = useState<number>();
  const [limit, setLimit] = useState(50);
  if (!rows.length) return <small>No committed results.</small>;
  return <>
    <table aria-label="Run results">
      <tbody>{rows.slice(0, limit).map((row, index) =>
        <Fragment key={row.kind + ":" + row.name}>
        <tr>
          <th scope="row">{row.name}</th>
          <td className={row.kind === "artifact" && row.representatives ? "representative-file" : undefined}>
            {row.kind === "metric" ? String(row.value) : row.available ?
            <><a download href={`${url}/files/${index}`} aria-label={`Download ${row.name}`}>
              <Download size={13} /> {row.name}{row.suffix}
            </a>
              {row.sha256 && <details><summary>SHA-256</summary><code style={{ overflowWrap: "anywhere" }}>{row.sha256}</code></details>}
              {row.report && <button type="button" className="secondary-button compact-button run-import"
                aria-expanded={preview === index} aria-label={`Inspect report ${row.name}`}
                onClick={() => setPreview(preview === index ? undefined : index)}>
                {preview === index ? "Hide values" : "View values"}
              </button>}
              {row.trajectory_pair && <TrajectoryResult project={project} run={run.id} index={index}
                disabled={writeBlocked || incorporate.isPending} assertWritable={assertWritable} onProjectUpdate={onProjectUpdate} />}
              {row.representatives && <button type="button" className="secondary-button compact-button run-import"
                aria-expanded={preview === index} aria-label={`${preview === index ? "Hide" : "View"} representatives for ${row.name}`}
                onClick={() => setPreview(preview === index ? undefined : index)}>
                {preview === index ? "Hide representatives" : "View representatives"}
              </button>}
              {row.poses && <button type="button" className="secondary-button compact-button run-import"
                aria-expanded={preview === index} aria-label={`Inspect poses ${row.name}`}
                onClick={() => setPreview(preview === index ? undefined : index)}>
                {preview === index ? "Hide poses" : "View poses"}
              </button>}
              {row.table === true &&
                <button type="button" className="secondary-button compact-button run-import"
                  aria-expanded={preview === index} aria-label={`Inspect table ${row.name}`}
                  onClick={() => setPreview(preview === index ? undefined : index)}>
                  {preview === index ? "Hide table" : "View table"}
                </button>}
              {row.import_warning && <small>{row.import_warning}</small>}
              {row.incorporable === true &&
                <button type="button" className="secondary-button compact-button run-import"
                  disabled={writeBlocked || incorporate.isPending} aria-label={row.representatives ? `Import primary PDB ${row.name}` : `Review import of ${row.name}`}
                  onClick={() => {
                    incorporate.reset();
                    setSelection({ index, frame: row.pdb_frame, primary: row.representatives, file: row.name + (row.suffix ?? ""), revision: project.revision });
                  }}>{row.representatives ? "Import primary PDB…" : "Import…"}</button>}
            </> : "Unavailable"}</td>
        </tr>
        {row.kind === "artifact" && row.available && row.report && preview === index &&
          <tr><td colSpan={2}><NumericReport url={`${url}/files/${index}/report`} /></td></tr>}
        {row.kind === "artifact" && row.available && row.representatives && preview === index &&
          <tr><td colSpan={2}><RepresentativeResults url={`${url}/files/${index}/representatives`} /></td></tr>}
        {row.kind === "artifact" && row.available && row.poses && preview === index &&
          <tr><td colSpan={2}><PoseBrowser project={project} url={`${url}/files/${index}/poses`}
            disabled={writeBlocked || incorporate.isPending || !run.complete || !!run.error || run.status !== "COMPLETED"}
            onImported={result => {
              onProjectUpdate(result.project);
              reportImport(onNotice, result.project.revision === project.revision ? "Selection already present." :
                `Imported ${result.imported_entry_ids.length} structures.`, result.warnings);
            }} /></td></tr>}
        {row.kind === "artifact" && row.available && row.table === true && preview === index &&
          <tr><td colSpan={2}><RunTable project={project} url={`${url}/files/${index}/table`}
            name={row.name} filesUrl={`${url}/files`} key={project.revision}
            canImport={target => {
              const file = rows[target];
              return file?.kind === "artifact" && file.available && file.incorporable === true;
            }}
            disabled={writeBlocked || incorporate.isPending}
            review={(target, ordinals) => {
              const file = rows[target];
              if (file?.kind !== "artifact" || !file.incorporable) return;
              incorporate.reset();
              setSelection({ index: target, table_index: index, ordinals,
                file: file.name + (file.suffix ?? ""), revision: project.revision });
            }} /></td></tr>}
        </Fragment>)}</tbody>
    </table>
    {incorporate.data?.warnings.map((warning, index) =>
      <div key={index} role="alert">{warning.message}</div>)}
    <Modal kind="prompt" open={!!selection} title={selection?.primary ? "Import primary PDB?" : "Import structures?"} description={selection?.file}
      onOpenChange={open => { if (!open && !incorporate.isPending) setSelection(undefined); }}>
      <p>Add structures from {run.tool_id} to {project.name} as an undoable group.</p>
      {selection?.primary && <p role="note">The primary PDB is fixed. Browsing other ranks leaves this file unchanged.</p>}
      {selection?.frame && <>
        <StructurePreview url={`${url}/files/${selection.index}/structure`} />
        <p role="note">
        {selection.frame === "input" ? "Input frame" : "Workflow output frame"} · Å · Separate copy. Atom identities may have changed. Check the producer’s
        reports for changes to residues, hydrogens and bonds. The original entry stays unchanged.
      </p></>}
      {selection?.ordinals && <p>Table rows {selection.ordinals.join(", ")} · Add missing records in file order.</p>}
      <p role="note">Check the output geometry, charge and stereochemistry before use. Imported records keep the producer’s coordinates.</p>
      {changed ? <p role="alert">Project changed during review. Close and review the import again.</p> :
        run.revision !== project.revision && <p role="alert">
          Project changed since this run. Results use revision {run.revision}. Import into revision {project.revision}?
        </p>}
      {writeBlocked && <p role="alert">Project edits are currently blocked.</p>}
      {incorporate.error && <p role="alert">{incorporate.error.message}</p>}
      <div className="dialog-actions">
        <button type="button" className="secondary-button" disabled={incorporate.isPending}
          onClick={() => setSelection(undefined)}>Cancel</button>
        <button type="button" className="primary-button" disabled={writeBlocked || changed || incorporate.isPending}
          onClick={() => selection && incorporate.mutate(selection)}>
          {incorporate.isPending ? "Importing…" : "Import structures"}
        </button>
      </div>
    </Modal>
    {limit < rows.length && <button className="secondary-button compact-button" type="button"
      onClick={() => setLimit(limit + 50)}>Show more ({rows.length - limit} remaining)</button>}
  </>;
}

function CancelDialog({ run, close, cancel }: {
  run: Details;
  close: () => void;
  cancel: (key?: string) => Promise<void>;
}) {
  const [key, setKey] = useState("");
  const slurm = run.draft.compute?.backend === "slurm";
  const secure = window.isSecureContext !== false;
  const canRequest = !slurm || (secure && /^[0-9a-f]{64}$/.test(key));
  return <Modal kind="prompt" title="Cancel run?" description={`${run.tool_id} · ${run.id}`} open onOpenChange={close}>
    {slurm && <label className="cancel-operator">Operator key
      <input type="password" autoComplete="off" spellCheck={false} disabled={!secure}
        value={key} onChange={event => setKey(event.target.value)} />
      <small>{secure ? "Requires schedule permission. Cancellation includes child jobs." :
        "Use HTTPS or localhost to cancel scheduled work."}</small>
    </label>}
    <div className="dialog-actions">
      <button type="button" className="secondary-button" onClick={close}>Keep running</button>
      <button type="button" className="danger-button" disabled={!canRequest}
        onClick={() => void cancel(slurm ? key : undefined)}>Request cancellation</button>
    </div>
  </Modal>;
}

function RunDetails({ run, actions, url, onReuse }: {
  run: Details; actions: ProjectActions; url: string; onReuse: Props["onReuse"];
}) {
  const client = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [stopping, setStopping] = useState(false);
  const retention = useMutation({
    mutationFn: (action: "retry" | "stop") => request<Summary>(url + "/retention", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, updated: run.updated }),
    }),
    retry: false,
    onSettled: () => {
      setStopping(false);
      return client.invalidateQueries({ queryKey: ["installed-runs", actions.project.id] });
    },
  });
  const [showSources, setShowSources] = useState(false);
  // Keep the operator key out of the shared mutation cache.
  async function cancel(key?: string) {
    if (cancelling) return;
    setCancelling(true);
    setConfirm(false);
    setCancelError("");
    try {
      const receipt = await request<Summary>(url + "/cancel", {
        method: "POST", ...(key && { headers: { "X-Neistra-Management": key } }),
      });
      setAcknowledged(receipt.cancel);
    } catch (error) {
      setCancelError(key ? "Cancellation unconfirmed. Check the operator key and refresh status." :
        error instanceof Error ? error.message : "Cancellation unconfirmed.");
    } finally {
      setCancelling(false);
      void client.invalidateQueries({ queryKey: ["installed-runs", actions.project.id] });
    }
  }
  const requested = run.cancel || acknowledged;
  return <>
    <div className="run-heading">
      <strong>{run.tool_id}</strong>
      <small title={run.id}>{run.id.slice(0, 8)}</small>
      <span className="job-status" role="status">{run.status}</span>
      {canCancel(run) && !requested && <button type="button" className="danger-button compact-button"
        disabled={cancelling} onClick={() => setConfirm(true)}>
        <Ban size={14} /> Cancel
      </button>}
      {run.archived && <span>Archived</span>}
      {run.complete && !run.archived && !run.draft.graph && <button type="button" className="secondary-button compact-button"
        onClick={() => {
          const { tool_id, settings, inputs } = run.draft;
          onReuse({ tool_id, settings, inputs });
        }}><CopyPlus size={14} /> New draft</button>}
    </div>
    <small>Updated {timestamp(run.updated)} · Revision {run.revision}</small>
    {run.import_state && run.import_state !== "off" && <div role="status">
      Automatic import · {run.import_state === "review" ? "review required" : run.import_state}
      {run.import_error && " · " + run.import_error.replaceAll("_", " ")}
    </div>}
    {run.draft.compute?.backend === "slurm" && <SlurmResources profile={run.draft.compute} />}
    {(run.status === "UNCERTAIN" || run.monitor?.uncertain) && <div role="alert">
      {run.monitor ? "Execution status unconfirmed. Waiting for all jobs to reconnect." :
        "Submission unconfirmed. Wait for recovery before starting another run."}
    </div>}
    {run.retention_paused && <section aria-label="Result transfer">
      <p role="status">Result transfer paused. The environment stays pinned until transfer finishes or you stop it.</p>
      {stopping ? <>
        <p>Keep only the files already transferred? You cannot resume after stopping.</p>
        <button type="button" disabled={retention.isPending} onClick={() => retention.mutate("stop")}>Keep partial results</button>
        <button type="button" disabled={retention.isPending} onClick={() => setStopping(false)}>Back</button>
      </> : <>
        <button type="button" disabled={retention.isPending} onClick={() => retention.mutate("retry")}>Retry transfer</button>
        <button type="button" disabled={retention.isPending} onClick={() => setStopping(true)}>Stop transfer…</button>
      </>}
      {retention.isError && <div role="alert">{retention.error.message}</div>}
    </section>}
    {!run.retention_paused && !run.complete && !canCancel(run) && !run.cancel && <div role="status">Checking results…</div>}
    {requested && !run.retention_paused && !run.complete && <div role="status">Cancellation requested. Waiting for confirmation.</div>}
    {cancelError && !requested && !run.complete && <div role="alert">{cancelError} Retry cancellation.</div>}
    {run.error && <div role="alert">{run.error.replaceAll("_", " ")}</div>}
    {run.warnings.map((warning, i) => <div key={i} role="alert">
      {warning.stage && warning.stage + " · "}{warning.role && `${warning.role} · `}{warning.message}
    </div>)}
    {run.draft.graph && <PipelineStatus run={run} graph={run.draft.graph} project={actions.project.id} />}
    {run.monitor && <RunMonitor monitor={run.monitor} />}
    <Results run={run} url={url} actions={actions} />
    <details><summary>Logs</summary><pre>{run.logs.join("\n") || "No logs available."}</pre></details>
    <details onToggle={e => setShowSources(e.currentTarget.open)}><summary>Inputs and provenance</summary>
      <div>Run · {run.id}</div>
      {run.monitor && <div>Job reference · {run.monitor.job}</div>}
      <div>Environment · {run.environment}</div>
      <div>Created · {timestamp(run.created)}</div>
      {showSources && <pre>{JSON.stringify(run.sources, null, 2)}</pre>}
    </details>
    {run.draft.compute?.backend === "local" && <div>
      Local · {run.draft.compute.name} · Thread hint {run.draft.compute.cpus}
    </div>}
    <details><summary>Effective settings</summary><pre>{JSON.stringify(run.effective, null, 2)}</pre></details>
    {confirm && canCancel(run) && <CancelDialog run={run} close={() => setConfirm(false)} cancel={cancel} />}
  </>;
}

export function InstalledRuns({ selectedId, onSelect, onReuse, ...actions }: Props) {
  const { project } = actions;
  const [filter, setFilter] = useState("");
  const path = `/api/v1/projects/${encodeURIComponent(project.id)}/host/runs`;
  const client = useQueryClient();
  const key = ["installed-runs", project.id];
  const list = useRunList(project, true);
  const runs = (list.data ?? []).filter(run =>
    [run.id, run.tool_id, run.status].join(" ").toLowerCase().includes(filter.toLowerCase().trim()));
  // A newly admitted ID is authoritative even while the list is refreshing.
  const currentId = selectedId ?? runs[0]?.id;
  const outside = !!selectedId && !!filter.trim() && !runs.some(run => run.id === selectedId);
  const url = `${path}/${encodeURIComponent(currentId ?? "")}`;
  const detail = useQuery({
    queryKey: [...key, currentId],
    queryFn: ({ signal }) => request<Details>(url, { signal }),
    enabled: !!currentId,
    retry: false,
    refetchInterval: query => query.state.data && !updating(query.state.data) ? false : 3000,
  });
  // Another client can resume a terminal parent without changing its ID.
  const latest = list.data?.find(run => run.id === currentId);
  const stale = !!latest && !!detail.data && !updating(detail.data) && latest.updated > detail.data.updated;
  const { refetch } = detail;
  useEffect(() => {
    if (stale) void refetch({ cancelRefetch: false });
  }, [stale, list.dataUpdatedAt, refetch]);
  return <div className="jobs-workspace installed-runs">
    <div className="jobs-list-pane">
      <div className="jobs-toolbar">
        <input type="search" value={filter} aria-label="Search installed runs" placeholder="Search runs"
          onChange={event => { setFilter(event.target.value); onSelect(null); }} />
        <button type="button" className="secondary-button compact-button" aria-label="Refresh runs"
          disabled={list.isFetching} onClick={() => void client.invalidateQueries({ queryKey: key })}>
          <RefreshCw size={14} />
        </button>
      </div>
      <div className="job-list">
        {list.isError && <div role="alert">Run list unavailable. Refresh to retry.</div>}
        {list.isPending && <p role="status">Loading runs…</p>}
        {list.isSuccess && !runs.length && <p>{filter ? "No matching runs." : "No installed runs yet."}</p>}
        {runs.map(run => <button key={run.id} type="button" onClick={() => onSelect(run.id)}
          className={run.id === currentId ? "active" : ""} aria-pressed={run.id === currentId}>
          <span className="job-list-title">{run.tool_id}</span>
          <span className="job-status">{run.status}</span>
          <small>{timestamp(run.created)} · {run.id.slice(0, 8)}</small>
        </button>)}
      </div>
    </div>
    <div className="installed-run-detail">
      {outside && <p role="status">Showing selected run outside the filtered list.{" "}
        <button type="button" className="secondary-button compact-button" onClick={() => setFilter("")}>Clear search</button>
      </p>}
      {currentId && detail.isError && <div role="alert">Run details unavailable. {detail.data && !stale && "Showing last observation. "}
        <button className="secondary-button compact-button" type="button" disabled={detail.isFetching}
          onClick={() => void detail.refetch()}>Check status</button>
      </div>}
      {currentId && (detail.isPending || (stale && !detail.isError)) && <p role="status">Loading details…</p>}
      {currentId && detail.data && !stale && <RunDetails key={project.id + currentId + (detail.data.complete ? "-terminal" : "")} actions={actions}
        run={detail.data} url={url} onReuse={onReuse} />}

    </div>
  </div>;
}
