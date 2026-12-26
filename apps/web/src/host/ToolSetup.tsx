import { ScopedEditor, type Proof } from "./ScopedEditor";
import { useTableInput } from "./TableInput";
import { useQuery } from "@tanstack/react-query";
import { declaration, validResult, type ReusableResult } from "./roleBindings";
import { useRunCompute } from "./RunCompute";
import { useState } from "react";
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
  initial?: Draft;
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

async function post<T>(url: string, data: Data): Promise<T> {
  const response = await fetch(url, {
    method: "POST", mode: "same-origin", redirect: "error",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { detail?: Failure } | null;
    if (typeof payload?.detail?.message === "string") throw new SetupFailure(payload.detail);
    throw new SetupFailure({ message: "Request failed. Check the draft and retry." });
  }
  return await response.json() as T;
}

function ready(query: ReturnType<typeof useReadiness>) {
  return !query.isFetching && !query.isError && query.data?.status === "ready";
}

function Check({ label, query }: { label: string; query: ReturnType<typeof useReadiness> }) {
  return <div>
    {label} · {query.isFetching ? "Checking…" : query.isError ? query.error.message :
      <>{query.data?.status} {query.data?.reason}
        {query.data?.checks.filter(check => check.status !== "ready").map((check, index) =>
          <div key={index}>{check.name} {check.versions} · {check.status} {check.observed} {check.remedy}</div>)}</>}
    {!ready(query) && !query.isFetching &&
      <button type="button" onClick={() => void query.refetch()}>Retry {label}</button>}
  </div>;
}

export function ToolSetup(props: Props) {
  const { project, catalog, tool } = props;
  const identity = JSON.stringify([catalog.environment_digest, catalog.catalog_digest, tool.descriptor_fingerprint]);
  const storageKey = "neistra-draft-v1:" + JSON.stringify([project.id, tool.id]);
  return <Setup key={storageKey + identity} {...props} identity={identity} storageKey={storageKey} />;
}

function Setup({ project, tool, catalog, onSubmitted, disabled, initial, storageKey, identity }:
  Props & { storageKey: string; identity: string }) {
  const [saved, setSaved] = useState<ReturnType<typeof restore>>(() => {
    if (!initial) return restore(storageKey, identity, tool);
    const migration = compareDraft({schema: {}, defaults: {}}, tool, initial.settings);
    return { draft: { settings: migration.retained, inputs: initial.inputs },
      notice: "Copied from a previous run. Check the current defaults and inputs.", migration };
  });
  const { draft, migration, notice } = saved;
  const [review, setReview] = useState<(Review & { revision: number; computeIdentity: string })>();
  const table = useTableInput(project.id, project.revision, tool.inputs, draft.inputs);
  const [loaded, setLoaded] = useState<{ revision: number; id: string; settings: Data[] }>();
  const providers = loaded?.revision === project.revision ? loaded.settings : undefined;
  const loadingSettings = !!tool.settings.length && !providers;
  const [failure, setFailure] = useState<Failure>();
  const [busy, setBusy] = useState<"review" | "submit">();
  const [proof, setProof] = useState<(Proof & { revision: number })>();
  const [locked, setLocked] = useState(false);
  const proofKey = "editor:" + storageKey + identity + ":" + project.revision;
  const accepted = proof?.revision === project.revision ? proof : undefined;
  const [automatic, setAutomatic] = useState(false);
  const regenerated = tool.outputs.some(({semantics}) => semantics?.coordinate_frame === "regenerated");
  const coordinateFree = tool.outputs.some(({semantics}) =>
    semantics && ["smi", "smiles"].includes(String(semantics.format)));
  const primary = !regenerated && tool.outputs.some(({ semantics }) => semantics?.purpose === "primary"
    && semantics.format === "sdf" && semantics.representation === "structure");
  const [inputsValid, setInputsValid] = useState(false);
  const [settingsValid, setSettingsValid] = useState(false);
  const reusable = useQuery({
    queryKey: ["reusable-results", project.id],
    enabled: tool.inputs.some(input => {
      const spec = declaration(input);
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
  const local = useReadiness(tool, catalog, "local");
  const url = `/api/v1/projects/${encodeURIComponent(project.id)}/host/reviews`;
  const compute = useRunCompute(() => {
    setReview(undefined);
    setFailure(undefined);
  });
  const reviewed = review?.revision === project.revision && review.computeIdentity === compute.identity ? review : undefined;
  const blocked = disabled || compute.blocked || !!busy || !!migration || !inputsValid || !settingsValid || !ready(planning)
    || !catalog.catalog_digest || !!tool.blockers.setup.length || tool.operation !== "batch";

  function edit(next: Draft) {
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
    if (blocked || (tool.editor && !accepted)) return;
    setFailure(undefined);
    setBusy(reviewed ? "submit" : "review");
    try {
      if (reviewed) {
        const job = await post<{ id: string }>(`${url}/${encodeURIComponent(reviewed.id)}/submit`,
          { fingerprint: reviewed.fingerprint });
        setReview(undefined);
        if (tool.editor) {
          try { localStorage.removeItem(proofKey); } catch { /* No persisted link. */ }
          setProof(undefined);
        }
        onSubmitted(job.id);
      } else {
        // Resolve the current producer defaults before applying any restored
        // overrides. An obsolete override must remain editable after reload.
        const payload = loadingSettings ? { ...draft, settings: Object.fromEntries(
          Object.entries(draft.settings).filter(([key]) => !tool.settings.some(spec => spec.config_field === key)),
        ) } : draft;
        const result = await post<Review>(url, {
          expected_revision: project.revision, tool_id: tool.id, catalog_digest: catalog.catalog_digest,
          descriptor_fingerprint: tool.descriptor_fingerprint, ...payload,
          ...(compute.hint && { compute: compute.hint }),
          ...(accepted ? {editor_id:accepted.editor_id, editor_revision:accepted.editor_revision} : {}),
          ...(providers && loaded ? { settings_review_id: loaded.id } : {}),
          ...(automatic && primary ? { auto_import: true } : {}),
        });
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
      if (reason instanceof SetupFailure && reason.detail.code === "stale_settings_review") setLoaded(undefined);
      setFailure(reason instanceof SetupFailure ? reason.detail : {
        message: reviewed ? "Submission unconfirmed. Check Runs before retrying." : "Review unavailable. Retry when connected.",
      });
    } finally {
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
      <Check label="Planning" query={planning} />
      <Check label="Local" query={local} />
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
      <SettingsEditor columns={table.columns} schema={tool.schema} defaults={tool.defaults} groups={tool.groups} settings={providers ?? tool.settings} pendingProviders={loadingSettings}
        value={draft.settings} errors={failure?.fields} onValidityChange={setSettingsValid}
        onChange={settings => edit({ ...draft, settings })} />
      {regenerated && <small role="note">This tool generates new coordinates. Review the new frame before importing.</small>}
      {coordinateFree && <small role="note">SMILES outputs contain no 3D coordinates.</small>}
      {compute.controls}
      {primary && <label><input type="checkbox" checked={automatic} onChange={event => {
        setAutomatic(event.target.checked);
        setReview(undefined);
      }} /> Import small primary structures automatically if the project is unchanged and all records match</label>}
    </fieldset>
    {tool.editor && <ScopedEditor key={proofKey} storage={proofKey} editor={tool.editor}
      url={`/api/v1/projects/${encodeURIComponent(project.id)}/host/editors`}
      draft={{
        expected_revision: project.revision, tool_id: tool.id, catalog_digest: catalog.catalog_digest,
        descriptor_fingerprint: tool.descriptor_fingerprint, ...draft,
        ...(compute.hint && { compute: compute.hint }),
        ...(automatic && primary ? { auto_import:true } : {}),
      }}
      lock={setLocked} disabled={blocked} saved={accepted} onSave={next => {
        setReview(undefined);
        setFailure(undefined);
        setProof(next ? {...next, revision:project.revision} : undefined);
      }} />}
    {review && !reviewed && <div role="status">{review.revision === project.revision ? "Compute profiles" : "Project"} changed. Review again.</div>}
    {reviewed && <section>
      <strong>Effective settings</strong>
      <dl>{Object.entries(reviewed.effective).map(([key, value]) => <div key={key}>
        <dt>{key}</dt><dd>{JSON.stringify(value)}</dd>
      </div>)}</dl>
      {reviewed.warnings.map(({ message }, index) => <div key={index} role="alert">{message}</div>)}
    </section>}
    {failure && <div role="alert">{failure.message}</div>}
    <div className="setup-actions">
      {reviewed && <button type="button" disabled={!!busy} onClick={() => setReview(undefined)}>Review again</button>}
      <button type="button" className="setup-primary" disabled={blocked || (!!tool.editor && !accepted) ||
        (!!reviewed && (!ready(local) || !!tool.blockers.execution.length || reviewed.warnings.some(w => w.blocking)))} onClick={() => void request()}>
        {busy === "review" ? "Reviewing…" : busy === "submit" ? "Submitting…" : reviewed ? "Submit" : loadingSettings ? "Load settings" : "Review"}
      </button>
    </div>
  </div>;
}
