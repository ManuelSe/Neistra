import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { entryLabels } from "../alignment/reference";
import type { Project } from "../api/types";
import { useNavigationStore } from "../store/navigation";
import "./resultBrowser.css";

interface Props {
  project: Project;
  onOpen: (id: string) => void;
}

interface Page {
  offset: number;
  total: number;
  warnings: string[];
}

interface Collection extends Page {
  items: {
    id: string;
    tool_id: string;
    created: number;
    status: string;
    archived: boolean;
    error: string | null;
    inputs: string[];
    tables: { index: number; name: string }[];
    files: number;
  }[];
}

interface Link {
  id: string;
  input: string;
  ordinal: number;
  entry_id: string | null;
  artifact_id: string | null;
}

type Measurement = { ordinal: number; status: string; values: Record<string, string> };
interface Comparison extends Page {
  method: { tool_id: string; distribution: string; version: string; settings: Record<string, unknown> };
  columns: { name: string; role: string; unit: string | null; ranking: string | null }[];
  rows: {
    source: Link;
    reference: Link | null;
    product?: string | null;
    frame: string | null;
    left: Measurement;
    right: Measurement;
  }[];
}

type Choice = { id: string; index: number; name: string };
const limit = 50;

function useResults<T>(path: string, filters: Record<string, string>, offset: number, enabled = true) {
  const query = new URLSearchParams({ ...filters, offset: String(offset), limit: String(limit) });
  return useQuery({
    queryKey: ["project-results", path, query.toString()],
    enabled,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await fetch(path + "?" + query.toString(), {
        signal, cache: "no-store", mode: "same-origin", redirect: "error",
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { detail?: { message?: string } } | null;
        throw new Error(body?.detail?.message ?? "Results unavailable. Refresh to retry.");
      }
      return await response.json() as T;
    },
  });
}

function Pager({ page, change }: { page: Page; change: (offset: number) => void }) {
  const { offset, total } = page;
  return <>
    <div className="results-bar">
      <button type="button" disabled={!offset} onClick={() => change(offset - limit)}>Previous</button>
      <span role="status">{total ? `${offset + 1}–${Math.min(total, offset + limit)} of ${total}` : "No results"}</span>
      <button type="button" disabled={offset + limit >= total} onClick={() => change(offset + limit)}>Next</button>
    </div>
    {page.warnings.map((warning, index) => <div role="alert" key={index}>{warning}</div>)}
  </>;
}

function Compare({ project, onOpen, path, left, right, back }: Props & {
  path: string; left: Choice; right: Choice; back: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const { data, error, isPending, refetch } = useResults<Comparison>(path + "/compare", {
    left_id: left.id, left_index: String(left.index), right_id: right.id, right_index: String(right.index),
  }, offset);
  const entries = useMemo(() => new Map(project.entries.map(entry => [entry.id, entry])), [project.entries]);
  function locate(link: Link) {
    const entry = link.entry_id && entries.get(link.entry_id);
    return <div>
      {link.input} #{link.ordinal + 1} · {link.id}
      {entry && link.artifact_id && entry.current_artifact_id === link.artifact_id ?
        <button type="button" aria-label={`Select ${entry.name} (${entry.id})`} onClick={() => {
          const navigation = useNavigationStore.getState();
          if (navigation.projectId !== project.id) return;
          navigation.setTab("entries");
          navigation.selectRow(project.id, entry.id, "replace", []);
        }}>{entry.name}</button> : link.entry_id && " · Entry changed or unavailable"}
    </div>;
  }
  return <div className="project-results">
    <div className="results-bar">
      <button type="button" onClick={back}>Back to results</button>
      {[left, right].map((choice, index) => <button type="button" key={index} title={choice.id}
        onClick={() => onOpen(choice.id)}>{index ? "B" : "A"} · {choice.name} · {choice.id.slice(0, 8)}</button>)}
    </div>
    {isPending && <p role="status">Comparing…</p>}
    {error && <div role="alert">{error.message} <button type="button" onClick={() => void refetch()}>Retry</button></div>}
    {data && <>
      <details><summary>{data.method.tool_id} · {data.method.distribution} {data.method.version}</summary>
        <pre>{JSON.stringify(data.method.settings, null, 2)}</pre></details>
      <Pager page={data} change={setOffset} />
      <table aria-label="Compared measurements">
        <thead><tr><th scope="col">Source and reference</th><th scope="col">Run · Row · Status</th>
          {data.columns.map(column => <th key={column.name} scope="col">
            {column.name}{column.unit && ` (${column.unit})`}
            <small>{column.role}{column.ranking && ` · Rank ${column.ranking}`}</small>
          </th>)}
        </tr></thead>
        {data.rows.map(row => <tbody key={row.left.ordinal}>
          {[row.left, row.right].map((value, index) => <tr key={index}>
            {index === 0 && <td rowSpan={2}>
              {locate(row.source)}{row.reference && locate(row.reference)}
              {row.product && <small>Product · {row.product}</small>}
              {row.frame && <small>Frame · {row.frame}</small>}
            </td>}
            <th scope="row">{index ? "B" : "A"} · {value.ordinal} · {value.status}</th>
            {data.columns.map(column => <td key={column.name}>{value.values[column.name]}</td>)}
          </tr>)}
        </tbody>)}
      </table>
    </>}
  </div>;
}

export function ResultBrowser({ project, onOpen }: Props) {
  const path = `/api/v1/projects/${encodeURIComponent(project.id)}/host/results`;
  const [offset, setOffset] = useState(0);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [reset, setReset] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [compare, setCompare] = useState(false);
  const labels = useMemo(() => entryLabels(project.entries), [project.entries]);
  const { data, isPending, error, refetch } = useResults<Collection>(path, filters, offset, !compare);
  const [left, right] = choices;
  if (compare && left && right) return <Compare {...{ project, onOpen, path, left, right }}
    back={() => setCompare(false)} />;

  function filter(form: HTMLFormElement) {
    const fields = new FormData(form);
    const next: Record<string, string> = {};
    for (const key of ["tool_id", "entry_id", "after", "before"]) {
      const value = fields.get(key);
      if (typeof value !== "string" || !value.trim()) continue;
      next[key] = key === "after" || key === "before" ? String(Date.parse(value + "T00:00:00Z") / 1000) : value.trim();
    }
    const bad = Number(next.after) >= Number(next.before);
    setInvalid(bad);
    if (!bad) {
      setFilters(next);
      setOffset(0);
    }
  }

  return <div className="project-results">
    <form key={reset} className="results-bar" onSubmit={event => { event.preventDefault(); filter(event.currentTarget); }}
      onReset={() => { setReset(reset + 1); setFilters({}); setOffset(0); setInvalid(false); }}>
      <input name="tool_id" aria-label="Tool ID" placeholder="Exact tool ID" defaultValue={filters.tool_id} />
      <select name="entry_id" aria-label="Input entry" defaultValue={filters.entry_id}>
        <option value="">All inputs</option>
        {Array.from(labels, ([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      {["after", "before"].map(key => <label key={key}>{key === "after" ? "From" : "Before"} (UTC)
        <input type="date" name={key} defaultValue={filters[key] ?
          new Date(Number(filters[key]) * 1000).toISOString().slice(0, 10) : ""} />
      </label>)}
      <button type="submit">Filter</button><button type="reset">Clear</button>
      <button type="button" onClick={() => void refetch()}>Refresh</button>
    </form>
    {invalid && <div role="alert">Choose a start date earlier than the end date.</div>}
    {choices.length > 0 && <div className="results-bar">
      {choices.map((choice, i) => <button key={choice.id} type="button"
        onClick={() => setChoices(choices.filter(item => item !== choice))}>
        {i ? "B" : "A"} · {choice.name} · {choice.id.slice(0, 8)} ×
      </button>)}
      <button type="button" disabled={!right} onClick={() => setCompare(true)}>Compare</button>
    </div>}
    {isPending && <p role="status">Loading results…</p>}
    {error && <div role="alert">{error.message}</div>}
    {data && <>
      <Pager page={data} change={setOffset} />
      {!!data.items.length && <table aria-label="Project results">
        <thead><tr><th>Tool · Run</th><th>Created</th><th>Inputs</th><th>Files</th><th>Compare tables</th></tr></thead>
        <tbody>{data.items.map(run => <tr key={run.id}>
          <td><button type="button" title={run.id} onClick={() => onOpen(run.id)}>{run.tool_id} · {run.id.slice(0, 8)}</button>
            <small>{run.status}{run.archived && " · Archived"} {run.error}</small></td>
          <td>{new Date(run.created * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC</td>
          <td>{run.inputs.map(id => labels.get(id) ?? id).join(", ")}</td>
          <td><button type="button" onClick={() => onOpen(run.id)}>{run.files} files</button></td>
          <td>{run.tables.map(table => {
            const selected = choices.find(choice => choice.id === run.id);
            return <button key={table.index} type="button" aria-pressed={selected?.index === table.index}
              disabled={!selected && !!right} onClick={() => {
                const others = choices.filter(choice => choice.id !== run.id);
                setChoices(selected?.index === table.index ? others : [...others, { id: run.id, ...table }]);
              }}>{table.name}</button>;
          })}</td>
        </tr>)}</tbody>
      </table>}
    </>}
  </div>;
}
