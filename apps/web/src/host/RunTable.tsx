import { DiagnosticView } from "./DiagnosticView";
import { SeriesPlot } from "./ResultPreview";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { Entry, Project } from "../api/types";
import { useNavigationStore } from "../store/navigation";
import "./runTable.css";

export interface Evidence {
  id: string;
  input: string;
  ordinal: number;
  entry_id: string | null;
  artifact_id: string | null;
}

interface Page {
  diagnostics?: boolean;
  total: number;
  offset: number;
  warnings: string[];
  columns: { name: string; role: string; unit: string | null; ranking: "ascending" | "descending" | null }[];
  rows: {
    ordinal: number;
    joinable: boolean;
    derived?: boolean;
    values: Record<string, string>;
    warnings: string[];
    frame: string | null;
    source: Evidence | null;
    reference: Evidence | null;
    record: { index: number; one_based_record: number } | null;
  }[];
}

interface Props {
  project: Project;
  name: string;
  url: string;
  filesUrl: string;
  canImport: (target: number) => boolean;
  disabled: boolean;
  review: (target: number, ordinals: number[]) => void;
}

const pageSize = 50;

export function Source({ label, evidence, entries, projectId, passive }: {
  passive?: boolean;
  label: string; evidence: Evidence; entries: Map<string, Entry>; projectId: string;
}) {
  const entry = evidence.entry_id && entries.get(evidence.entry_id);
  const exact = entry && evidence.artifact_id && entry.current_artifact_id === evidence.artifact_id;
  return <div>
    {label} · {evidence.input} #{evidence.ordinal + 1} · {evidence.id}
    {exact && entry ? passive ? <span> · {entry.name} ({entry.id})</span> : <button type="button" className="secondary-button compact-button"
      aria-label={`Select ${label} ${entry.name} (${entry.id})`} onClick={() => {
        const navigation = useNavigationStore.getState();
        if (navigation.projectId !== projectId) return;
        navigation.setTab("entries");
        navigation.selectRow(projectId, entry.id, "replace", []);
      }}>{entry.name}</button> : evidence.entry_id && <small> · Entry changed or unavailable</small>}
  </div>;
}

export function RunTable({ project, name, url, filesUrl, canImport, disabled, review }: Props) {
  const [rank, setRank] = useState("");
  const [offset, setOffset] = useState(0);
  const entries = useMemo(() => new Map(project.entries.map(entry => [entry.id, entry])), [project.entries]);
  const query = useQuery({
    queryKey: ["run-table", url, offset, rank],
    queryFn: async ({ signal }) => {
      const sort = rank ? "&rank_by=" + encodeURIComponent(rank) : "";
      const response = await fetch(`${url}?offset=${offset}&limit=${pageSize}${sort}`, {
        signal, mode: "same-origin", redirect: "error", cache: "no-store",
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { detail?: { message?: string } } | null;
        throw new Error(payload?.detail?.message || "Table preview unavailable.");
      }
      return await response.json() as Page;
    },
    retry: false,
  });
  const page = query.data;
  const [selected, setSelected] = useState<number[]>([]);
  const current = (row: Page["rows"][number]) => !!row.source?.entry_id && !!row.source.artifact_id
    && entries.get(row.source.entry_id)?.current_artifact_id === row.source.artifact_id;
  const eligible = (row: Page["rows"][number]) => row.record && !row.warnings.length
    && (row.derived ? (!!row.source && (!row.source.entry_id || current(row))) : row.joinable && current(row))
    && !page?.warnings.length
    && (!row.reference?.entry_id || (!!row.reference.artifact_id
      && entries.get(row.reference.entry_id)?.current_artifact_id === row.reference.artifact_id))
    && canImport(row.record.index);
  const picked = page?.rows.filter(row => selected.includes(row.ordinal) && eligible(row)) ?? [];
  const target = picked[0]?.record?.index;
  const [joined, setJoined] = useState(false);
  const matches = page?.rows.filter(row => row.joinable && current(row)) ?? [];
  const visible = joined ? matches : page?.rows ?? [];
  function move(next: number) {
    setSelected([]);
    setOffset(next);
  }
  return <section className="run-table">
    <div className="run-page">
      <button className="secondary-button compact-button" type="button" disabled={!offset}
        onClick={() => move(offset - pageSize)}>Previous</button>
      <span role="status">{query.isPending ? "Loading rows…" : page &&
        (page.total ? `${page.offset + 1}–${page.offset + page.rows.length} of ${page.total}` : "No rows")}</span>
      <button className="secondary-button compact-button" type="button"
        disabled={!page || offset + pageSize >= page.total} onClick={() => move(offset + pageSize)}>Next</button>
    </div>
    {(rank || page?.columns.some(c => c.ranking)) && <label>Order by
      <select value={rank} onChange={event => { setRank(event.target.value); move(0); }}>
        <option value="">File order</option>
        {!page && rank && <option value={rank}>{rank}</option>}
        {page?.columns.filter(c => c.ranking).map(c => <option key={c.name} value={c.name}>
          {c.name} · {c.ranking}
        </option>)}
      </select>
    </label>}
    {query.isError && <div role="alert">{query.error.message} Download the original file or
      <button type="button" className="secondary-button compact-button" onClick={() => void query.refetch()}>Retry</button>
    </div>}
    {page && <div className="run-page">
      {(joined || matches.length > 0) && <label><input type="checkbox" checked={joined}
        onChange={event => { setJoined(event.target.checked); setSelected([]); }} />
        Current entry matches ({matches.length} on page)</label>}
      {target !== undefined && <button type="button" disabled={disabled || query.isError || query.isFetching}
        onClick={() => review(target, picked.map(row => row.ordinal))}>
        Review selected records ({picked.length})
      </button>}
    </div>}
    {page?.diagnostics ? <DiagnosticView key={url} url={url} /> :
      page && <SeriesPlot columns={page.columns} rows={visible} />}
    {page?.warnings.map((message, i) => <div key={i} role="alert">{message}</div>)}
    {page && <div className="run-grid" tabIndex={0} role="region" aria-label={`Scroll ${name}`}>
      <table aria-label={name}>
        <thead><tr>
          <th scope="col">Row</th>
          {page.columns.map(column => <th scope="col" key={column.name}>
            {column.name}{column.unit && ` (${column.unit})`}
            {!page.diagnostics && <small>{column.role}{column.ranking && ` · Rank ${column.ranking}`}</small>}
          </th>)}
          <th scope="col">Provenance</th>
        </tr></thead>
        <tbody>{visible.map(row => <tr key={row.ordinal}>
          <th scope="row">{eligible(row) && <input type="checkbox"
            aria-label={`Import record ${row.record?.one_based_record} from row ${row.ordinal}`}
            checked={selected.includes(row.ordinal)}
            disabled={disabled || (target !== undefined && row.record?.index !== target)}
            onChange={event => setSelected(event.target.checked
              ? [...selected, row.ordinal] : selected.filter(id => id !== row.ordinal))} />}
            {row.ordinal}</th>
          {page.columns.map(column => <td key={column.name}>{row.values[column.name]}</td>)}
          <td>
            {row.warnings.map((message, i) => <div key={i} role="alert">{message}</div>)}
            {row.source && <Source label="source" evidence={row.source} entries={entries} projectId={project.id} />}
            {row.reference && <Source label="reference" evidence={row.reference} entries={entries} projectId={project.id} />}
            {row.frame && <div>Frame · {row.frame}</div>}
            {row.record && <a download href={`${filesUrl}/${row.record.index}`}>
              Download structure file · Record {row.record.one_based_record}
            </a>}
          </td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}
