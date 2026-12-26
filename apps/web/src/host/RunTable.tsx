import { SeriesPlot } from "./ResultPreview";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { Entry, Project } from "../api/types";
import { useNavigationStore } from "../store/navigation";
import "./runTable.css";

interface Evidence {
  id: string;
  input: string;
  ordinal: number;
  entry_id: string | null;
  artifact_id: string | null;
}

interface Page {
  total: number;
  offset: number;
  warnings: string[];
  columns: { name: string; role: string; unit: string | null; ranking: "ascending" | "descending" | null }[];
  rows: {
    ordinal: number;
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
}

const pageSize = 50;

function Source({ label, evidence, entries, projectId }: {
  label: string; evidence: Evidence; entries: Map<string, Entry>; projectId: string;
}) {
  const entry = evidence.entry_id && entries.get(evidence.entry_id);
  const exact = entry && evidence.artifact_id && entry.current_artifact_id === evidence.artifact_id;
  return <div>
    {label} · {evidence.input} #{evidence.ordinal + 1} · {evidence.id}
    {exact && entry ? <button type="button" className="secondary-button compact-button"
      aria-label={`Select ${label} ${entry.name} (${entry.id})`} onClick={() => {
        const navigation = useNavigationStore.getState();
        if (navigation.projectId !== projectId) return;
        navigation.setTab("entries");
        navigation.selectRow(projectId, entry.id, "replace", []);
      }}>{entry.name}</button> : evidence.entry_id && <small> · Entry changed or unavailable</small>}
  </div>;
}

export function RunTable({ project, name, url, filesUrl }: Props) {
  const [offset, setOffset] = useState(0);
  const entries = useMemo(() => new Map(project.entries.map(entry => [entry.id, entry])), [project.entries]);
  const query = useQuery({
    queryKey: ["run-table", url, offset],
    queryFn: async ({ signal }) => {
      const response = await fetch(`${url}?offset=${offset}&limit=${pageSize}`, {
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
  return <section className="run-table">
    <div className="run-page">
      <button className="secondary-button compact-button" type="button" disabled={!offset}
        onClick={() => setOffset(offset - pageSize)}>Previous</button>
      <span role="status">{query.isPending ? "Loading rows…" : page &&
        (page.total ? `${page.offset + 1}–${page.offset + page.rows.length} of ${page.total}` : "No rows")}</span>
      <button className="secondary-button compact-button" type="button"
        disabled={!page || offset + pageSize >= page.total} onClick={() => setOffset(offset + pageSize)}>Next</button>
    </div>
    {query.isError && <div role="alert">{query.error.message} Download the original file or
      <button type="button" className="secondary-button compact-button" onClick={() => void query.refetch()}>Retry</button>
    </div>}
    {page && <SeriesPlot columns={page.columns} rows={page.rows} />}
    {page?.warnings.map((message, i) => <div key={i} role="alert">{message}</div>)}
    {page && <div className="run-grid" tabIndex={0} role="region" aria-label={`Scroll ${name}`}>
      <table aria-label={name}>
        <thead><tr>
          <th scope="col">Row</th>
          {page.columns.map(column => <th scope="col" key={column.name}>
            {column.name}{column.unit && ` (${column.unit})`}
            <small>{column.role}{column.ranking && ` · Rank ${column.ranking}`}</small>
          </th>)}
          <th scope="col">Provenance</th>
        </tr></thead>
        <tbody>{page.rows.map(row => <tr key={row.ordinal}>
          <th scope="row">{row.ordinal}</th>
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
