import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { declaration, type RoleBindings, type RoleInput, type UploadBinding } from "./roleBindings";
import "./tableInput.css";

interface Preview {
  columns: { name: string; numeric: boolean; missing: number }[];
  rows: string[][];
  total: number;
  warnings: string[];
}

async function tableRequest<T>(projectId: string, route: string, data: unknown, signal?: AbortSignal) {
  const response = await fetch(`/api/v1/projects/${encodeURIComponent(projectId)}/host/tables/${route}`, {
    method: "POST", cache: "no-store", mode: "same-origin", redirect: "error", signal,
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null) as { detail?: { message?: string } } | null;
    throw new Error(result?.detail?.message ?? "Table unavailable. Check the file and retry.");
  }
  return await response.json() as T;
}

export function useTableInput(projectId: string, revision: number, inputs: RoleInput[], value: RoleBindings) {
  const [selected, setSelected] = useState("");
  const uploads = new Map<string, UploadBinding>();
  for (const input of inputs) {
    const spec = declaration(input);
    if (!spec || spec.inline || !spec.formats.some(format => ["csv", "tsv"].includes(format))) continue;
    const items = value[input.name];
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (item && typeof item === "object" && "upload_id" in item && /\.(csv|tsv)$/i.test(item.name))
        uploads.set(item.upload_id, item);
    }
  }
  const binding = uploads.get(selected) ?? uploads.values().next().value;
  const query = useQuery({
    queryKey: ["table-input", projectId, binding],
    enabled: !!binding,
    queryFn: ({ signal }) => tableRequest<Preview>(projectId, "preview", { binding }, signal),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });
  const data = query.data;
  const preview = binding && <div className="table-input">
    {uploads.size > 1 && <select aria-label="Table to preview" value={binding.upload_id}
      onChange={event => setSelected(event.target.value)}>
      {Array.from(uploads, ([id, item]) => <option value={id} key={id}>{item.name} · {id.slice(0, 8)}</option>)}
    </select>}
    {query.isPending && <small role="status">Reading table…</small>}
    {query.error && <div role="alert">{query.error.message}
      <button className="secondary-button compact-button" type="button" onClick={() => void query.refetch()}>
        Retry preview
      </button>
    </div>}
    {data && <>
      {data.warnings.map((message, i) => <small role="alert" key={i}>{message}</small>)}
      <details><summary>Preview · {data.total} rows · {data.columns.length} columns</summary>
        <div tabIndex={0} role="region" aria-label="Scroll preview">
          <table aria-label={`Preview of ${binding.name}`}>
            <thead><tr>{data.columns.map(column => <th key={column.name} scope="col">{column.name}
              <small>{column.numeric ? "Numeric" : "Text or mixed"} · {column.missing} missing</small>
            </th>)}</tr></thead>
            <tbody>{data.rows.map((row, i) => <tr key={i}>
              {row.map((cell, j) => <td key={j}>{cell}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
        <small>Showing {data.rows.length} of {data.total} rows. Review checks the installed parser.</small>
      </details>
    </>}
  </div>;
  return {
    preview, columns: data?.columns.map(column => column.name),
    exportProperties: (ids: string[]) => tableRequest<UploadBinding>(projectId, "export",
      { expected_revision: revision, entry_ids: ids }),
  };
}
