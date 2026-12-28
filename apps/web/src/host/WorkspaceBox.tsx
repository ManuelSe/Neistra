import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { molecularApi } from "../api/client";
import type { Project } from "../api/types";
import { snapshot } from "./roleBindings";

import { bounds } from "./workspaceBounds";

export function WorkspaceBox({ project }: { project: Project }) {
  const [choice, choose] = useState("");
  const [padding, setPadding] = useState("");
  const [confirmed, confirm] = useState(false);
  const entries = project.entries.filter(entry => snapshot(entry));
  const entry = entries.find(item => item.id === choice);
  const source = entry && snapshot(entry);
  const query = useQuery({
    queryKey: ["workspace-box", project.id, source],
    enabled: !!source,
    retry: false,
    queryFn: ({ signal }) => molecularApi.structure(project.id, source!.entry_id, source!.artifact_id, signal),
  });
  if (!entries.length) return null;
  const box = entry && query.data && padding !== "" && bounds(entry, query.data, Number(padding));
  return <details className="workspace-box">
    <summary>Search box from workspace</summary>
    <label>Source entry
      <select value={choice} onChange={e => { choose(e.target.value); confirm(false); }}>
        <option value="">Choose a static entry</option>
        {entries.map(item => <option key={item.id} value={item.id}>{item.name} · {item.id}</option>)}
      </select>
    </label>
    {entry && <>
      <label>Padding per face (Å)
        <input type="number" min="0" step="any" value={padding}
          onChange={e => { setPadding(e.target.value); confirm(false); }} />
      </label>
      {query.isError ? <p role="alert">Could not verify coordinates. <button type="button"
        onClick={() => void query.refetch()}>Retry</button></p>
        : !query.data ? <p role="status">Reading coordinates…</p> : box ? <>
          <small>All {entry.atom_count} atoms{box.alternate ? ", including alternate locations" : ""} · Axis-aligned bounds</small>
          <label><input type="checkbox" checked={confirmed} onChange={e => confirm(e.target.checked)} />
            This entry has 3D coordinates in the receptor frame.</label>
          {confirmed && <>
            <dl><div><dt>Center XYZ (Å)</dt><dd>{box.center.join(", ")}</dd></div>
              <div><dt>Full lengths XYZ (Å)</dt><dd>{box.lengths.join(", ")}</dd></div></dl>
            <small>Enter these values only in matching settings in Å. No settings have changed.</small>
          </>}
        </> : padding && <p role="alert">Check coordinates and padding. All three lengths must be positive.</p>}
    </>}
  </details>;
}
