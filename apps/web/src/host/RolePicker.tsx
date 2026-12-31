import { ArrowDown, ArrowUp, X } from "lucide-react";
import { useContext, useLayoutEffect, useMemo, useState } from "react";
import { AlignmentContext, entryLabels } from "../alignment/reference";
import type { Project } from "../api/types";
import { groupLabels } from "../groups/membership";
import { useNavigationStore } from "../store/navigation";
import { useSelectionStore } from "../store/selection";
import { included } from "../structures/workspace";
import { acceptsResult, declaration, roleIssues, snapshot, type Items, type ReusableResult, type RoleBindings, type RoleInput, type UploadBinding } from "./roleBindings";
import "./rolePicker.css";

export type { RoleBindings, RoleInput, UploadBinding } from "./roleBindings";

interface Props {
  project: Project;
  inputs: RoleInput[];
  value: RoleBindings;
  onChange: (value: RoleBindings) => void;
  onValidityChange: (ok: boolean) => void;
  reusable?: ReusableResult[];
  exportProperties?: (ids: string[]) => Promise<UploadBinding>;
  upload?: (file: File) => Promise<UploadBinding>;
}

function useSources(project: Project) {
  const rows = useNavigationStore(state => state.projectId === project.id ? state.selectedRows : null);
  const selection = useSelectionStore(state => state.projectId === project.id ? state.selection : null);
  const alignment = useContext(AlignmentContext);
  const pin = alignment?.pinned ? alignment.reference?.id : null;
  return useMemo(() => {
    const labels = entryLabels(project.entries);
    const groups = groupLabels(project.groups);
    const selected = new Set(selection?.atoms.map(atom => atom.structure_id));
    const sources = new Map<string, { label: string; entries: Project["entries"] }>();
    if (pin && labels.has(pin))
      sources.set("pin", { label: `Pinned · ${labels.get(pin)}`, entries: project.entries.filter(e => e.id === pin) });
    sources.set("rows", { label: "Selected rows", entries: project.entries.filter(e => rows?.has(e.id)) });
    sources.set("atoms", { label: `Whole entries from ${selection?.atoms.length ?? 0} selected atoms`,
      entries: project.entries.filter(e => selected.has(e.id)) });
    sources.set("included", { label: "Included structures", entries: project.entries.filter(included) });
    for (const [id, name] of groups) sources.set(`group-${id}`, { label: `Group · ${name}`, entries: [] });
    for (const entry of project.entries) {
      if (entry.group_id) sources.get(`group-${entry.group_id}`)?.entries.push(entry);
      sources.set(`entry-${entry.id}`, { label: labels.get(entry.id)!, entries: [entry] });
    }
    return { labels, sources };
  }, [project, selection, rows, pin]);
}

type Sources = ReturnType<typeof useSources>;
type Spec = NonNullable<ReturnType<typeof declaration>>;

function resultKey(result: ReusableResult) {
  return JSON.stringify([result.run_id, result.index, result.sha256]);
}

function RoleEditor({ input, spec, sources, items, update, upload, exportProperties, reusable = [] }: {
  input: RoleInput; spec: Spec; sources: Sources["sources"]; items: Items;
  exportProperties?: Props["exportProperties"];
  reusable?: ReusableResult[]; update: (next: Items) => void; upload: Props["upload"];
}) {
  const [source, setSource] = useState(spec.workspace ? "rows" : upload && !spec.retained ? "upload" : "");
  const options = reusable.filter(result => acceptsResult(spec, result));
  const selected = options.find(result => resultKey(result) === source);
  const prior = selected && {
    run_id: selected.run_id, index: selected.index, name: selected.name, sha256: selected.sha256, format: selected.format,
  };
  const [text, setText] = useState("");
  const [files, setFiles] = useState<UploadBinding[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const properties = !spec.retained && !!exportProperties && spec.formats.includes("csv") && !spec.inline;
  const exporting = properties && source === "properties";
  const [scope, setScope] = useState("rows");
  const entries = scope === "all" ? Array.from(sources).filter(([key]) => key.startsWith("entry-")).flatMap(([, option]) => option.entries) : sources.get(scope)?.entries ?? [];
  const uploading = !spec.retained && !spec.inline && source === "upload";
  const records = spec.workspace ? sources.get(source)?.entries.map(entry => snapshot(entry, spec.pdb)) ?? [] : [];
  const values = text.split(/\r?\n/).filter(line => line.trim());
  const count = prior ? 1 : spec.inline ? values.length : uploading || exporting ? files.length : records.length;
  const max = spec.items.maximum ?? Infinity;
  const incompatible = !spec.inline && !uploading && records.includes(null);
  const first = items[0];
  const sameSource = spec.inline || (first && typeof first === "object" && (prior ? "run_id" in first : uploading || exporting ? "upload_id" in first : "entry_id" in first));
  const disabled = !count || incompatible || count > max || busy;
  const label = spec.role;

  async function stageFiles(selected: File[]) {
    if (!upload || !selected.length) return;
    setFiles([]);
    setError("");
    if (selected.length > max) {
      setError(`Select at most ${max}.`);
      return;
    }
    setBusy(true);
    try {
      const uploaded: UploadBinding[] = [];
      for (const file of selected) uploaded.push(await upload(file));
      setFiles(uploaded);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Upload failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function stageExport() {
    if (!exportProperties || !entries.length) return;
    setBusy(true);
    setFiles([]);
    setError("");
    try {
      setFiles([await exportProperties(entries.map(entry => entry.id))]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not export properties.");
    } finally {
      setBusy(false);
    }
  }

  function assign(append: boolean) {
    const additions = prior ? [prior] : spec.inline ? values : uploading || exporting ? files : records.filter(record => record !== null);
    update(append ? [...items, ...additions] as Items : additions);
    setText("");
    setFiles([]);
  }

  if (spec.retained && !options.length)
    return <span role="status">No matching retained result for {input.name}. {spec.retained.length ?
      `Complete a run producing ${spec.retained.map(item => item.tool + " · " + item.result_path_key).join(" or ")} (${spec.formats.join(", ")}).`
      : "Check the installed provider for supported sources."}</span>;
  if (spec.unsupported || (!spec.inline && !spec.workspace && !upload && !properties && !options.length))
    return <span>Binding unavailable for {input.name}.</span>;
  return <>
    {spec.inline ? <textarea rows={max === 1 ? 1 : 2} aria-label={`${label} values`}
      placeholder={max === 1 ? "Enter value" : "One value per line"}
      value={text} onChange={event => setText(event.target.value)} /> :
      (spec.workspace || properties || options.length > 0) && <select aria-label={`${label} source`} value={sources.has(source) || exporting || uploading || selected ? source : ""}
        disabled={busy} onChange={event => { setSource(event.target.value); setFiles([]); setError(""); }}>
        <option value="" disabled>Choose source</option>
        {spec.workspace && Array.from(sources, ([id, option]) => <option key={id} value={id}>
          {option.label} ({option.entries.length})
        </option>)}
        {upload && !spec.retained && <option value="upload">Upload files</option>}
        {properties && <option value="properties">Export entry properties</option>}
        {options.length > 0 && <optgroup label="Prior results">
          {options.map(result => <option key={resultKey(result)} value={resultKey(result)}>
            {result.name}{result.replica && ` · ${result.replica}`} · {result.format} · {result.tool_id} · {new Date(result.created * 1000).toLocaleString()} · {result.run_id.slice(0, 8)}
          </option>)}
        </optgroup>}
      </select>}
    {exporting && <div className="role-actions">
      <select aria-label={`${label} property rows`} disabled={busy}
        value={scope === "all" || sources.has(scope) ? scope : ""}
        onChange={event => { setScope(event.target.value); setFiles([]); setError(""); }}>
        <option value="" disabled>Choose entries</option>
        <option value="all">All entries</option>
        {Array.from(sources, ([key, group]) => <option key={key} value={key}>
          {group.label} ({group.entries.length})
        </option>)}
      </select>
      <button type="button" disabled={busy || !entries.length} onClick={() => void stageExport()}>
        Export CSV ({entries.length})
      </button>
    </div>}
    {uploading && <input type="file" aria-label={`${label} upload`} disabled={busy} multiple={max > 1}
      accept={spec.formats.map(format => "." + format).join(",")}
      onChange={event => { void stageFiles(Array.from(event.target.files ?? [])); event.target.value = ""; }} />}
    {(uploading || exporting) && files.length > 0 && <span>{files.map(file => file.name).join(", ")}</span>}
    <div className="role-actions">
      <button type="button" disabled={disabled} onClick={() => assign(false)}>
        {busy ? "Preparing…" : items.length ? "Replace" : "Assign"} ({count})
      </button>
      {items.length > 0 && max > 1 && <button type="button"
        disabled={disabled || !sameSource || count + items.length > max}
        onClick={() => assign(true)}>Add</button>}
    </div>
    {spec.pdb && !uploading && !selected && <span>Choose one unchanged, single-model PDB or upload a file.</span>}
    {incompatible && !spec.pdb && <span>Choose static structures with one conformer and coordinates.</span>}
    {count > max && <span>Select at most {max}.</span>}
    {error && <span role="alert">{error}</span>}
  </>;
}

function RoleGroup({ allInputs, inputs, value, onChange, upload, reusable, exportProperties, sources, labels }: Pick<Props, "inputs" | "value" | "onChange" | "upload" | "reusable" | "exportProperties"> & Sources & { allInputs: RoleInput[] }) {
  const [choice, setChoice] = useState(inputs[0].name);
  const assigned = inputs.filter(input => Object.hasOwn(value, input.name) && value[input.name]?.length);
  const input = assigned[0] ?? inputs.find(port => port.name === choice) ?? inputs[0];
  const spec = declaration(input, allInputs);
  if (!spec) return null;
  const update = (items: Items) => {
    const next = { ...value, [input.name]: items };
    if (!items.length) delete next[input.name];
    onChange(next);
  };
  const items = Object.hasOwn(value, input.name) && Array.isArray(value[input.name]) ? value[input.name] : [];
  const max = spec.items.maximum;
  const range = max === spec.items.minimum ? max : `${spec.items.minimum}–${max ?? "∞"}`;
  const required = spec.group ? spec.rule === "exactly_one" : input.required;
  const move = (index: number, direction: number) => {
    const next = items.slice();
    const target = index + direction;
    [next[index], next[target]] = [next[target], next[index]];
    update(next);
  };
  return <fieldset>
    <legend>{spec.role} · {items.length} assigned · {range}{spec.ordered && " ordered"}{!required && " optional"}</legend>
    {inputs.length > 1 ? <select aria-label={`${spec.group} format`} disabled={assigned.length > 0}
      value={input.name} onChange={event => setChoice(event.target.value)}>
      {inputs.map(port => <option key={port.name} value={port.name}>
        {port.name} · {declaration(port)?.formats.join(", ")}
      </option>)}
    </select> : <span>{input.name} · {spec.formats.join(", ")}</span>}
    {spec.constraints.length > 0 && <details><summary>Input requirements</summary>
      <ul>{spec.constraints.map((constraint, index) => <li key={index}>{constraint}</li>)}</ul>
    </details>}
    {input.description && <span>{input.description}</span>}
    {items.length > 0 && <>
      <ol>{items.map((item, index) => {
        const name = typeof item === "string" ? item : !item || typeof item !== "object" ? "Invalid item"
          : "entry_id" in item ? labels.get(item.entry_id) ?? item.entry_id
          : "run_id" in item ? `${item.name} · Run ${item.run_id.slice(0, 8)}` : item.name;
        return <li key={index}><div className="role-actions">
          <span>{name}</span>
          {spec.ordered && items.length > 1 && <>
            <button type="button" aria-label={`Move ${name} up`} disabled={!index}
              onClick={() => move(index, -1)}><ArrowUp size={14}/></button>
            <button type="button" aria-label={`Move ${name} down`} disabled={index === items.length - 1}
              onClick={() => move(index, 1)}><ArrowDown size={14}/></button>
          </>}
          <button type="button" aria-label={`Remove ${name}`}
            onClick={() => update(items.filter((_, i) => i !== index) as Items)}><X size={14}/></button>
        </div></li>;
      })}</ol>
      <button type="button" onClick={() => update([])}>Clear {spec.role}</button>
    </>}
    <RoleEditor key={input.name} {...{ input, spec, sources, items, update, upload, reusable, exportProperties }}/>
  </fieldset>;
}

export function RolePicker({ project, inputs, value, onChange, onValidityChange, upload, reusable, exportProperties }: Props) {
  const sources = useSources(project);
  const issues = roleIssues(inputs, value, project, reusable ?? []);
  const valid = !issues.length;
  useLayoutEffect(() => { onValidityChange(valid); }, [valid, onValidityChange]);
  const groups = new Map<string, RoleInput[]>();
  const pairs = new Map<string, string[]>();
  const seen = new Set<string>();
  let overlap = false;
  for (const input of inputs) {
    const spec = declaration(input, inputs);
    if (!spec) continue;
    if (spec.pair && !spec.unsupported) pairs.set(spec.pair, [...pairs.get(spec.pair) ?? [], spec.role]);
    const key = spec.group ? "group-" + spec.group : "port-" + input.name;
    groups.set(key, [...groups.get(key) ?? [], input]);
    const items = value[input.name];
    if (Array.isArray(items)) for (const item of items) {
      if (!item || typeof item !== "object" || !("entry_id" in item)) continue;
      if (seen.has(item.entry_id)) overlap = true;
      seen.add(item.entry_id);
    }
  }
  return <div className="role-picker">
    {Array.from(pairs, ([pair, roles]) => <span role="status" key={pair}>
      {roles.join(" + ")} · Pair files in matching order. Check that both files use the same atom order. Matching counts alone cannot verify it.
    </span>)}
    {Array.from(groups, ([id, ports]) => <RoleGroup key={id} inputs={ports} allInputs={inputs}
      {...{ value, onChange, upload, reusable, exportProperties }} {...sources}/>)}
    {overlap && <span role="status">The same structure is assigned more than once.</span>}
    {!!issues.length && <span role="status">{issues.join(" ")}</span>}
    {issues.length > 0 && Object.keys(value).length > 0 &&
      <button type="button" onClick={() => onChange({})}>Clear all inputs</button>}
  </div>;
}
