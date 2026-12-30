import { WorkspaceBox } from "./WorkspaceBox";
import { ScopedEditor, type Proof } from "./ScopedEditor";
import { useTableInput } from "./TableInput";
import { refreshSubmittedRuns } from "./runQueries";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { declaration, validResult, type ReusableResult } from "./roleBindings";
import type { Profile } from "./compute";
import { useRunCompute } from "./RunCompute";
import { useEffect, useState } from "react";
import type { Project } from "../api/types";
import { RolePicker, type RoleBindings } from "./RolePicker";
import { SettingsEditor } from "./SettingsEditor";
import { object, type Data, type FieldError } from "./settingsSchema";
import { compareDraft, useReadiness, type Catalog, type Tool } from "./toolCatalog";
import { upload } from "./upload";
import "./toolSetup.css";

interface Props {
  project: Project;
  tool: Tool;
  catalog: Catalog;
  onSubmitted: (id: string) => void;
  disabled: boolean;
  hidden?: boolean;
  initial?: Draft;
  onSeedApplied?: () => void;
  onBusyChange?: (busy: boolean) => void;
}

interface Draft {
  settings: Data;
  inputs: RoleBindings;
}

interface Review {
  id: string;
  fingerprint: string;
  effective: Data;
  producer_settings?: Data[];
  producer_review?: Record<string, string | number | boolean | null>;
  warnings: { message: string; blocking?: boolean }[];
}

interface Failure {
  code?: string;
  message: string;
  fields?: FieldError[];
}

function validInputs(value: unknown): value is RoleBindings {
  return object(value) === value && Object.values(object(value)).every(entries =>
    Array.isArray(entries) && entries.every((entry: unknown) => {
      const item = object(entry);
      return typeof entry === "string" || validResult(item)
        || (typeof item.entry_id === "string" && typeof item.artifact_id === "string")
        || (typeof item.upload_id === "string" && typeof item.name === "string" && typeof item.sha256 === "string");
    }));
}

type EditorDraft = Draft & { compute?: Profile; auto_import?: boolean; settings_review_id?: string };

interface EditorSession {
  id: string;
  draft?: EditorDraft;
  deferred?: Data;
}

function restoreSession(key: string, tool: Tool): EditorSession | undefined {
  try {
    const text = localStorage.getItem(key);
    if (!text) return;
    if (/^[a-f0-9]{32}$/.test(text)) return { id: text };
    const { id, draft, deferred } = JSON.parse(text) as EditorSession;
    if (typeof id !== "string" || !/^[a-f0-9]{32}$/.test(id) || !draft || !validInputs(draft.inputs)
      || object(draft.settings) !== draft.settings) return;
    const hint = draft.compute;
    if (hint && (hint.backend !== "local" || typeof hint.name !== "string" || !Number.isSafeInteger(hint.cpus)
      || hint.cpus < 1 || hint.cpus > 2147483647)) return;
    const prior = draft.settings_review_id;
    if (prior !== undefined && (typeof prior !== "string" || !/^[a-f0-9]{32}$/.test(prior))) return { id };
    const skipped = Object.fromEntries(Object.entries(object(deferred)).filter(([key]) =>
      !prior && !Object.hasOwn(draft.settings, key) && tool.settings.some(spec => spec.config_field === key)));
    return { id, deferred: skipped, draft: { inputs: draft.inputs, settings: draft.settings,
      ...(prior && { settings_review_id: prior }),
      compute: hint ? { name: hint.name, backend: "local", cpus: hint.cpus } : undefined,
      ...(draft.auto_import === true && { auto_import: true }) } };
  } catch { return; }
}

function copiedDraft(initial: Draft, tool: Tool) {
  const migration = compareDraft({schema: {}, defaults: {}}, tool, initial.settings);
  return { draft: { settings: migration.retained, inputs: initial.inputs },
    notice: "Copied from a previous run. Check the compute profile, defaults and inputs.", migration };
}

function restore(key: string, identity: string, tool: Tool) {
  const empty: Draft = { settings: {}, inputs: {} };
  try {
    const text = localStorage.getItem(key);
    if (!text) return { draft: empty };
    const saved = object(JSON.parse(text));
    if (typeof saved.identity !== "string" || !validInputs(saved.inputs) || object(saved.settings) !== saved.settings)
      return { draft: empty, notice: "Saved draft is unreadable. Start a new draft." };
    const previous = { schema: object(saved.schema), defaults: object(saved.defaults) };
    const diff = compareDraft(previous, tool, object(saved.settings));
    const draft: Draft = { settings: diff.retained, inputs: saved.inputs };
    return { draft, notice: "Draft restored.", migration: saved.identity === identity ? undefined : diff };
  } catch {
    return { draft: empty, notice: "Could not restore a saved draft." };
  }
}

class SetupFailure extends Error {
  constructor(readonly detail: Failure) { super(detail.message); }
}

async function post<T>(url: string, data: Data, operatorKey?: string): Promise<T> {
  const response = await fetch(url, {
    method: "POST", mode: "same-origin", redirect: "error", cache: "no-store",
    headers: { "Content-Type": "application/json", ...(operatorKey && { "X-Neistra-Management": operatorKey }) }, body: JSON.stringify(data),
  });
  if (!response.ok) {
    const body = await response.text();
    let payload: { detail?: Failure } | undefined;
    try {
      payload = JSON.parse(operatorKey ? body.replaceAll(operatorKey, "••••") : body) as { detail?: Failure };
    } catch { /* Use a generic failure for non-JSON responses. */ }
    if (typeof payload?.detail?.message === "string") throw new SetupFailure(payload.detail);
    throw new SetupFailure({ message: "Request failed. Check the draft and retry." });
  }
  return await response.json() as T;
}

function missingInput(check: { status: string; required_without_input?: string }, inputs: RoleBindings) {
  const port = check.required_without_input;
  return !!port && check.status !== "ready" && !(Object.hasOwn(inputs, port) && inputs[port].length > 0);
}

function ready(query: ReturnType<typeof useReadiness>, inputs: RoleBindings) {
  return !query.isFetching && !query.isError && query.data?.status === "ready" && !query.data.checks.some(c => missingInput(c, inputs));
}

function Check({ label, query, inputs }: { inputs: RoleBindings; label: string; query: ReturnType<typeof useReadiness> }) {
  return <div>
    {label} · {query.isFetching ? "Checking…" : query.isError ? query.error.message :
      <>{query.data?.status === "ready" && !ready(query, inputs) ? "blocked" : query.data?.status} {query.data?.reason}
        {query.data?.checks.filter(check => check.status !== "ready" && (!check.required_without_input || missingInput(check, inputs))).map((check, index) =>
          <div key={index}>{check.name} {check.versions} · {check.status} {check.observed} {check.required_without_input && `Required without ${check.required_without_input}. `}{check.remedy}</div>)}</>}
    {!ready(query, inputs) && !query.isFetching &&
      <button type="button" onClick={() => void query.refetch()}>Retry {label}</button>}
  </div>;
}

export function ToolSetup(props: Props) {
  const { project, catalog, tool } = props;
  const identity = JSON.stringify([catalog.environment_digest, catalog.catalog_digest, tool.descriptor_fingerprint]);
  const storageKey = "neistra-draft-v1:" + JSON.stringify([project.id, tool.id]);
  return <Setup key={storageKey + identity + (tool.editor ? project.revision : "")} {...props} identity={identity} storageKey={storageKey} />;
}

function ReviewFields({ values }: { values: NonNullable<Review["producer_review"]> }) {
  const prefix = "Preparation · ";
  const rows = Object.entries(values);
  const preparation = rows.filter(([key]) => key.startsWith(prefix));
  const fields = (entries: typeof rows, offset = 0) => <dl>{entries.map(([key, value]) => <div key={key}>
    <dt>{key.slice(offset)}</dt><dd>{value === null ? "Unavailable" : String(value)}</dd>
  </div>)}</dl>;
  return <>
    <strong>Producer review</strong>
    {fields(rows.filter(([key]) => !key.startsWith(prefix)))}
    {preparation.length > 0 && <details open={preparation.length <= 12}>
      <summary>Input preparation ({preparation.length})</summary>
      {fields(preparation, prefix.length)}
    </details>}
  </>;
}

function Setup({ project, tool, catalog, onSubmitted, disabled, hidden, initial, storageKey, identity, onSeedApplied, onBusyChange }:
  Props & { storageKey: string; identity: string }) {
  const client = useQueryClient();
  const proofKey = "editor:" + storageKey + identity + ":" + project.revision;
  const [session, setSession] = useState(() => tool.editor ? restoreSession(proofKey, tool) : undefined);
  const [confirmImport, setConfirmImport] = useState(() => !!session?.draft?.auto_import);
  const [saved, setSaved] = useState<ReturnType<typeof restore>>(() => {
    if (session?.draft) return {
      draft: { settings: { ...session.draft.settings, ...session.deferred }, inputs: session.draft.inputs },
      notice: initial ? "An editor draft is already open. Discard it before copying a different run." : "Editor inputs restored.",
    };
    if (!initial || session) return restore(storageKey, identity, tool);
    return copiedDraft(initial, tool);
  });
  const { draft, migration, notice } = saved;
  const [review, setReview] = useState<(Review & { revision: number; computeIdentity: string })>();
  const table = useTableInput(project.id, project.revision, tool.inputs, draft.inputs);
  const [loaded, setLoaded] = useState<{ revision: number; id: string; settings: Data[] }>();
  const providers = loaded?.revision === project.revision ? loaded.settings : undefined;
  const loadingSettings = !!tool.settings.length && !providers;
  const [failure, setFailure] = useState<Failure>();
  const [busy, setBusy] = useState<"review" | "submit">();
  useEffect(() => {
    if (busy) {
      onBusyChange?.(true);
      return () => onBusyChange?.(false);
    }
  }, [busy, onBusyChange]);
  const [proof, setProof] = useState<(Proof & { revision: number })>();
  const [locked, setLocked] = useState(!!session);
  const accepted = proof?.revision === project.revision ? proof : undefined;
  const [automatic, setAutomatic] = useState(false);
  const regenerated = tool.outputs.some(({semantics}) => semantics?.coordinate_frame === "regenerated");
  const depiction = tool.outputs.some(({semantics}) => semantics?.coordinate_frame === "generated 2D");
  const coordinateFree = tool.outputs.some(({semantics}) =>
    semantics && ["smi", "smiles"].includes(String(semantics.format)));
  const primary = !regenerated && !depiction && tool.outputs.some(({ semantics }) => semantics?.purpose === "primary"
    && semantics.format === "sdf" && semantics.representation === "structure"
    && (semantics.unit == null || typeof semantics.unit === "string" && ["Å", "angstrom", "Angstrom"].includes(semantics.unit)));
  const [inputsValid, setInputsValid] = useState(false);
  const [settingsValid, setSettingsValid] = useState(false);
  const reusable = useQuery({
    queryKey: ["reusable-results", project.id],
    enabled: tool.inputs.some(input => {
      const spec = declaration(input, tool.inputs);
      return spec && !spec.unsupported && !spec.inline;
    }),
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/v1/projects/${encodeURIComponent(project.id)}/host/reusable`,
        { signal, mode: "same-origin", cache: "no-store", redirect: "error" });
      if (!response.ok) throw new Error("Prior results unavailable.");
      return await response.json() as ReusableResult[];
    },
    retry: false,
  });
  const planning = useReadiness(tool, catalog, "planning");
  const url = `/api/v1/projects/${encodeURIComponent(project.id)}/host/reviews`;
  const compute = useRunCompute(() => {
    setReview(undefined);
    setFailure(undefined);
  }, session?.draft?.compute?.backend === "local" ? session.draft.compute : session?.draft ? null : undefined, !!tool.editor, hidden);
  const local = useReadiness(compute.scheduled ? undefined : tool, catalog, "local");
  const reviewed = review?.revision === project.revision && review.computeIdentity === compute.identity ? review : undefined;
  const blocked = disabled || compute.blocked || !!busy || !!migration || !inputsValid || !settingsValid || !ready(planning, draft.inputs)
    || !catalog.catalog_digest || !!tool.blockers.setup.length || tool.operation !== "batch";

  // A provider lookup can reveal controls, but cannot amend a scoped editor.
  // Always bind its review to the original settings and prior receipt, including after reload.
  const deferred = session?.deferred ?? (loadingSettings && !session
    ? Object.fromEntries(Object.entries(draft.settings).filter(([key]) =>
      tool.settings.some(spec => spec.config_field === key)))
    : {});
  const hasDeferred = Object.keys(deferred).length > 0;
  const scope: EditorDraft = session?.draft ?? {
    inputs: draft.inputs,
    settings: hasDeferred ? Object.fromEntries(Object.entries(draft.settings).filter(([key]) =>
      !Object.hasOwn(deferred, key))) : draft.settings,
    ...(providers && loaded && { settings_review_id: loaded.id }),
    ...(compute.hint && { compute: compute.hint }),
    ...(automatic && primary && { auto_import: true }),
  };
  const payload = {
    expected_revision: project.revision, tool_id: tool.id, catalog_digest: catalog.catalog_digest,
    descriptor_fingerprint: tool.descriptor_fingerprint,
    settings: scope.settings, inputs: scope.inputs,
    ...(scope.compute && { compute: scope.compute }),
    ...(scope.settings_review_id && { settings_review_id: scope.settings_review_id }),
    ...(scope.auto_import && { auto_import: true }),
  };

  function edit(next: Draft) {
    onSeedApplied?.();
    setProof(undefined);
    if (next.inputs !== draft.inputs) setLoaded(undefined);
    setReview(undefined);
    setFailure(undefined);
    try {
      localStorage.setItem(storageKey, JSON.stringify({ ...next, identity, schema: tool.schema, defaults: tool.defaults }));
      setSaved({ draft: next });
    } catch {
      setSaved({ draft: next, notice: "Saving failed. Keep this panel open to retain changes." });
    }
  }

  async function request() {
    if (blocked || confirmImport || (tool.editor && !accepted)) return;
    setFailure(undefined);
    setBusy(reviewed ? "submit" : "review");
    try {
      if (reviewed) {
        const job = await post<{ id: string }>(`${url}/${encodeURIComponent(reviewed.id)}/submit`,
          { fingerprint: reviewed.fingerprint }, compute.operatorKey);
        setReview(undefined);
        if (tool.editor) {
          try { localStorage.removeItem(proofKey); } catch { /* No persisted link. */ }
          setProof(undefined);
        }
        onSubmitted(job.id);
      } else {
        const result = await post<Review>(url, {
          ...payload, ...(accepted && { editor_id: accepted.editor_id, editor_revision: accepted.editor_revision }),
        }, compute.operatorKey);
        if (tool.settings.length) {
          const resolved = result.producer_settings;
          if (!resolved || resolved.length !== tool.settings.length || tool.settings.some((spec, i) =>
            spec.config_field !== resolved[i].config_field || resolved[i].version !== 1)) {
            setFailure({ message: "The installed provider did not return supported settings." });
            return;
          }
          if (!providers) {
            setLoaded({ revision: project.revision, id: result.id, settings: resolved });
            return;
          }
          if (resolved.some((spec, i) => spec.engine_version !== providers[i].engine_version
            || spec.source !== providers[i].source || spec.engine_name !== providers[i].engine_name)) {
            setLoaded(undefined);
            setFailure({ message: "The settings provider changed. Check the new settings and review again." });
            return;
          }
        }
        setReview({ ...result, revision: project.revision, computeIdentity: compute.identity });
      }
    } catch (reason) {
      if (reason instanceof SetupFailure && reason.detail.code === "stale_settings_review") {
        setLoaded(undefined);
        if (session) {
          setFailure({ message: "Settings expired. Discard the editor draft and reopen the editor to load current settings." });
          return;
        }
      }
      setFailure(reason instanceof SetupFailure ? reason.detail : {
        message: reviewed ? "Submission unconfirmed. Check Runs before retrying." : "Review unavailable. Retry when connected.",
      });
    } finally {
      if (reviewed) void refreshSubmittedRuns(client, project.id);
      setBusy(undefined);
    }
  }

  return <div className="tool-setup">
    {notice && <small role="status">{notice}</small>}
    {migration && <div role="status">
      {!initial && "Installed tools changed. Review the updated draft before running."}
      {!!migration.removed.length && <div>Removed fields · {migration.removed.join(", ")}</div>}
      {!!migration.changedDefaults.length && <div>Changed defaults · {migration.changedDefaults.join(", ")}</div>}
      <button type="button" onClick={() => edit(draft)}>Use updated draft</button>
    </div>}
    <div className="setup-checks">
      <Check inputs={draft.inputs} label="Planning" query={planning} />
      {compute.scheduled ? <div>Slurm · Worker requirements checked on allocation</div> :
        <Check inputs={draft.inputs} label="Local" query={local} />}
      {tool.operation !== "batch" && <div>This operation needs a different setup workflow.</div>}
      {[...tool.blockers.setup, ...tool.blockers.execution].map((issue, index) =>
        <div key={index}>{issue.replaceAll("_", " ")}</div>)}
    </div>
    <fieldset className="setup-controls" disabled={disabled || locked || !!busy || !!migration}>
      {reusable.isError && <div role="status">Prior results unavailable.
        <button type="button" onClick={() => void reusable.refetch()}>Retry</button>
      </div>}
      <RolePicker exportProperties={table.exportProperties} reusable={reusable.isError ? undefined : reusable.data} project={project} inputs={tool.inputs} value={draft.inputs} onValidityChange={setInputsValid}
        upload={file => upload(project.id, file)} onChange={inputs => edit({ ...draft, inputs })} />
      {table.preview}
      {(tool.outputs.some(port => port.semantics?.representation === "pose")
        || ("box_center" in object(tool.schema.properties) && "box_size" in object(tool.schema.properties))) &&
        <WorkspaceBox project={project} key={JSON.stringify([project.id, project.revision, draft.inputs])} />}
      <SettingsEditor columns={table.columns} schema={tool.schema} defaults={tool.defaults} groups={tool.groups} settings={providers ?? tool.settings} pendingProviders={loadingSettings}
        value={session?.draft?.settings ?? draft.settings} errors={failure?.fields} onValidityChange={setSettingsValid}
        onChange={settings => edit({ ...draft, settings })} />
      {depiction && <small role="note">Generated 2D depictions are download-only and have no 3D coordinates.</small>}
      {regenerated && <small role="note">This tool generates new coordinates. Review the new frame before importing.</small>}
      {coordinateFree && <small role="note">SMILES outputs contain no 3D coordinates.</small>}
      {compute.controls}
      {primary && !confirmImport && <label><input type="checkbox" checked={automatic} onChange={event => {
        setAutomatic(event.target.checked);
        setReview(undefined);
      }} /> Import small primary structures automatically if the project is unchanged and all records match</label>}
    </fieldset>
    {confirmImport && !primary && <p role="alert">Automatic import is unavailable. Discard the draft before continuing.</p>}
    {confirmImport && primary && <label><input type="checkbox" checked={false} onChange={() => {
      setConfirmImport(false);
      setAutomatic(true);
    }} /> Reconfirm automatic import of eligible primary structures for this saved editor draft</label>}
    {tool.editor && hasDeferred && <small role="status">
      Saved protocol overrides are set aside. This editor uses the producer defaults.
    </small>}
    {tool.editor && session && !!tool.settings.length && <small role="note">
      {loadingSettings ? "Save the editor and load settings first. " : ""}
      To edit protocol settings, discard the editor draft, change settings and open a new editor.
    </small>}
    {tool.editor && <ScopedEditor key={proofKey} storage={proofKey} editor={tool.editor}
      url={`/api/v1/projects/${encodeURIComponent(project.id)}/host/editors`}
      draft={payload} deferred={hasDeferred ? deferred : undefined}
      resumeId={session?.id} onSession={id => {
        setSession(id ? { id, draft: scope, deferred } : undefined);
        if (!id) {
          if (initial) setLoaded(undefined);
          setSaved(initial ? copiedDraft(initial, tool) : { draft });
          setConfirmImport(false);
          setAutomatic(false);
        }
      }}
      lock={setLocked} disabled={blocked} saved={accepted} onSave={next => {
        setReview(undefined);
        setFailure(undefined);
        setProof(next ? {...next, revision:project.revision} : undefined);
      }} />}
    {review && !reviewed && <div role="status">{review.revision === project.revision ? "Compute profiles" : "Project"} changed. Review again.</div>}
    {reviewed && <section>
      {reviewed.producer_review && Object.keys(reviewed.producer_review).length > 0 &&
        <ReviewFields values={reviewed.producer_review} />}
      <strong>Effective settings</strong>
      <dl>{Object.entries(reviewed.effective).map(([key, value]) => <div key={key}>
        <dt>{key}</dt><dd>{JSON.stringify(value)}</dd>
      </div>)}</dl>
      {reviewed.warnings.map(({ message }, index) => <div key={index} role="alert">{message}</div>)}
    </section>}
    {failure && <div role="alert">{failure.message}</div>}
    <div className="setup-actions">
      {reviewed && <button type="button" disabled={!!busy} onClick={() => setReview(undefined)}>Review again</button>}
      <button type="button" className="setup-primary" disabled={blocked || confirmImport || (!!tool.editor && !accepted) ||
        (!!reviewed && ((!compute.scheduled && !ready(local, draft.inputs)) || !!tool.blockers.execution.length || reviewed.warnings.some(w => w.blocking)))} onClick={() => void request()}>
        {busy === "review" ? "Reviewing…" : busy === "submit" ? "Submitting…" : reviewed ? "Submit" : loadingSettings ? "Load settings" : "Review"}
      </button>
    </div>
  </div>;
}
