import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

type Mapping = { status: "partial" | "unconfirmed" } | {
  status: "matched";
  structure: string;
  ligand: string;
  count: number;
  ligand_count: number;
  frame?: number;
  radius?: number;
  retained?: number;
  added?: number;
  missing?: number | null;
  pairs: { serial: number; element: string; source: number | null; ligand: number }[];
};

function Correspondence({ mapping }: { mapping: Mapping }) {
  if (mapping.status !== "matched") return <p role="alert">
    {mapping.status === "partial" ? "Partial producer mapping." : "Atom correspondence could not be confirmed."}
    {" "}Inspect the files separately.
  </p>;
  const pocket = mapping.frame !== undefined;
  return <section aria-label="Output atom correspondence">
    <strong>Matched outputs · {mapping.structure} and {mapping.ligand}</strong>
    <p>{mapping.count} structure atoms · {mapping.ligand_count} mapped ligand atoms</p>
    <p>{pocket ? <>Source frame {mapping.frame} · Radius {mapping.radius} Å</> :
      <>Producer input · {mapping.retained} retained · {mapping.added} added · {mapping.missing ?? "Unknown"} missing</>}</p>
    <small>Indices start at zero. Output matches do not establish a workspace replacement.</small>
    <details>
      <summary>Ligand atom pairs{mapping.ligand_count > mapping.pairs.length && " · First 100"}</summary>
      <div className="run-grid" tabIndex={0} role="region" aria-label="Ligand atom pairs">
        <table aria-label="Ligand atom pairs">
          <thead><tr><th>{pocket ? "Source" : "Input"}</th><th>PDB serial</th><th>SDF index</th><th>Element</th></tr></thead>
          <tbody>{mapping.pairs.map(pair => <tr key={pair.serial}>
            <td>{pair.source ?? "Added"}</td><td>{pair.serial}</td><td>{pair.ligand}</td><td>{pair.element}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>
  </section>;
}

interface Report {
  mapping?: Mapping;
  role: string;
  description: string | null;
  unit: string | null;
  omitted: boolean;
  values: { field: string[]; value: string }[];
}

export function NumericReport({ url }: { url: string }) {
  const { data, isError } = useQuery({
    queryKey: ["numeric-report", url],
    queryFn: async ({ signal }) => {
      const response = await fetch(url, { signal, mode: "same-origin", cache: "no-store", redirect: "error" });
      if (!response.ok) throw new Error("Report unavailable");
      return await response.json() as Report;
    },
    retry: false,
  });
  if (isError) return <small role="alert">Diagnostic preview unavailable. Download the report to inspect it.</small>;
  if (!data) return <small role="status">Loading values…</small>;
  return <div className="run-table">
    <strong>{data.role}{data.unit && " · " + data.unit}</strong>
    {data.description && <p>{data.description}</p>}
    {data.mapping && <Correspondence mapping={data.mapping} />}
    <small>Fields retain their original units. {data.omitted && "Some fields omitted. See the original report."}</small>
    {data.values.length > 0 && <div className="run-grid" tabIndex={0} role="region" aria-label="Report fields">
      <table aria-label="Diagnostic report"><tbody>{data.values.map(item =>
        <tr key={JSON.stringify(item.field)}>
          <th scope="row">{item.field.join(" › ")}</th><td>{item.value}</td>
        </tr>)}</tbody></table>
    </div>}
  </div>;
}

interface Series {
  columns: { name: string; unit: string | null }[];
  rows: { ordinal: number; values: Record<string, string> }[];
}

function numeric(text: string) {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text?.trim())) return;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}

function scale(values: number[]) {
  const min = Math.min(...values), max = Math.max(...values);
  const factor = Math.max(Math.abs(min), Math.abs(max)) || 1;
  return { min, max, project: (v: number) => max === min ? 0.5 :
    (v / factor - min / factor) / (max / factor - min / factor) };
}

export function SeriesPlot({ columns, rows }: Series) {
  const available = columns.filter(c => rows.some(r => numeric(r.values[c.name]) !== undefined));
  const [x, setX] = useState("");
  const [y, setY] = useState("");
  const first = available.find(c => c.name === x) ?? available[0];
  const second = available.find(c => c.name === y && c.name !== first?.name)
    ?? available.find(c => c.name !== first?.name);
  if (!first || !second) return null;
  const points = rows.flatMap(({ ordinal, values }) => {
    const a = numeric(values[first.name]), b = numeric(values[second.name]);
    return a === undefined || b === undefined ? [] : [{ a, b, ordinal }];
  });
  const sx = scale(points.map(p => p.a)), sy = scale(points.map(p => p.b));
  const label = (c: Series["columns"][number]) => c.name + (c.unit ? " (" + c.unit + ")" : "");
  return <details className="series-preview">
    <summary>Plot current page</summary>
    <div className="run-page">
      {([first, second] as const).map((c, i) =>
        <label key={i}>{i ? "Y" : "X"} <select value={c.name} onChange={event =>
          (i ? setY : setX)(event.target.value)}>
          {available.map(option => <option key={option.name} value={option.name}
            disabled={i === 1 && option === first}>{label(option)}</option>)}
        </select></label>)}
    </div>
    <small>{points.length} of {rows.length} rows with numeric pairs</small>
    {points.length > 0 && <svg viewBox="0 0 420 200" role="img"
      aria-label={label(second) + " versus " + label(first) + ", current page"}>
      <path d="M90 12 V172 H406" stroke="currentColor" fill="none"/>
      <g fill="currentColor" fontSize="11">
        <text x="83" y="20" textAnchor="end">{sy.max.toPrecision(4)}</text>
        <text x="83" y="168" textAnchor="end">{sy.min.toPrecision(4)}</text>
        <text x="90" y="190">{sx.min.toPrecision(4)}</text>
        <text x="406" y="190" textAnchor="end">{sx.max.toPrecision(4)}</text>
      </g>
      {points.map(p => <circle key={p.ordinal} r="3.5" cx={95 + sx.project(p.a) * 305}
        cy={166 - sy.project(p.b) * 149} fill="var(--accent)" opacity=".85">
        <title>Row {p.ordinal} · {p.a}, {p.b}</title>
      </circle>)}
    </svg>}
  </details>;
}
