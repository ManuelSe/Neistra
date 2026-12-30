import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";

interface Group {
  protocol: string;
  leg: string;
  repeat_id: string;
  kind: "series" | "matrices";
  label: string;
  x_axis: string;
  y_axis: string;
  unit: string;
}

interface Point {
  ordinal: number;
  x: string;
  y: string;
  value: string;
  lower: string;
  upper: string;
}

interface Diagnostic {
  groups: Group[];
  points: Point[];
  issue: string | null;
}

function scale(numbers: number[]) {
  const min = Math.min(...numbers), max = Math.max(...numbers);
  const factor = Math.max(Math.abs(min), Math.abs(max)) || 1;
  const range = max / factor - min / factor;
  return { min, max, project: (v: number) => range ? (v / factor - min / factor) / range : 0.5 };
}

function invalid(point: Point) {
  return [point.x, point.y, point.value, point.lower, point.upper].some(value =>
    value !== "" && !Number.isFinite(Number(value)));
}

function Series({ group, points }: { group: Group; points: Point[] }) {
  const [index, setIndex] = useState(0);
  if (points.some(p => invalid(p) || !p.x || p.y || (!!p.lower !== !!p.upper)
    || (p.lower && (!p.value || Number(p.lower) > Number(p.upper))))) {
    return <small role="alert">Invalid series or incomplete bounds. Inspect the original rows.</small>;
  }
  const available = points.filter(p => p.value !== "");
  if (!available.length) return <small>No values available.</small>;
  const x = scale(points.map(p => Number(p.x)));
  const y = scale(available.flatMap(p => p.lower ? [p.value, p.lower, p.upper] : [p.value]).map(Number));
  const cy = (v: string) => 154 - y.project(Number(v)) * 136;
  const selected = available[index];
  return <>
    <strong>{group.y_axis} · {group.unit || "Unit unspecified"}</strong>
    <svg viewBox="0 0 384 194" role="img" aria-label={group.y_axis + " versus " + group.x_axis}>
      <path d="M86 12 V162 H376" stroke="currentColor" fill="none" />
      <g fill="currentColor" fontSize="12">
        {y.min === y.max ? <text x="79" y="90" textAnchor="end">{y.min.toPrecision(4)}</text> : <>
          <text x="79" y="23" textAnchor="end">{y.max.toPrecision(4)}</text>
          <text x="79" y="158" textAnchor="end">{y.min.toPrecision(4)}</text>
        </>}
        {x.min === x.max ? <text x="231" y="181" textAnchor="middle">{x.min.toPrecision(4)}</text> : <>
          <text x="86" y="181">{x.min.toPrecision(4)}</text>
          <text x="376" y="181" textAnchor="end">{x.max.toPrecision(4)}</text>
        </>}
      </g>
      {available.map((point, i) => <g key={point.ordinal}
        transform={`translate(${94 + x.project(Number(point.x)) * 274},0)`}
        onClick={() => setIndex(i)}>
        <title>{`Row ${point.ordinal} · ${point.x}, ${point.value}`}</title>
        {point.lower && <path stroke="var(--info)" fill="none"
          d={`M-4 ${cy(point.lower)}h8m-4 0V${cy(point.upper)}m-4 0h8`} />}
        <circle cy={cy(point.value)} r="3" fill="var(--accent-strong)" />
      </g>)}
      <circle cx={94 + x.project(Number(selected.x)) * 274} cy={cy(selected.value)}
        r="6" fill="none" stroke="currentColor" pointerEvents="none" />
    </svg>
    <small>{available.length} of {points.length} values · {group.x_axis}</small>
    {available.length > 1 && <input type="range" aria-label="Inspect point" min={0}
      max={available.length - 1} value={index} onChange={e => setIndex(Number(e.target.value))} />}
    <output>Row {selected.ordinal} · {group.x_axis} {selected.x} · {group.y_axis} {selected.value}
      {selected.lower ? ` · Bounds [${selected.lower}, ${selected.upper}]` : " · Bounds unavailable"}
    </output>
  </>;
}

const matrixRows = 12;

function Matrix({ group, points }: { group: Group; points: Point[] }) {
  const [start, setStart] = useState(0);
  const cells = new Map<string, Point>();
  const xs = new Set<string>(), ys = new Set<string>();
  for (const point of points) {
    const key = point.y + "," + point.x;
    if (invalid(point) || ![point.x, point.y].every(v => /^(0|[1-9]\d*)$/.test(v) && Number.isSafeInteger(+v))
      || cells.has(key) || point.lower || point.upper) {
      return <small role="alert">Ambiguous or invalid matrix. Inspect the original rows.</small>;
    }
    xs.add(point.x);
    ys.add(point.y);
    cells.set(key, point);
  }
  if (xs.size > 128 || ys.size > 128) {
    return <small role="alert">Matrix exceeds the preview limit. Download the original file.</small>;
  }
  const ordered = (axis: Set<string>) => [...axis].sort((a, b) => Number(a) - Number(b));
  const columns = ordered(xs), rows = ordered(ys);
  const available = points.filter(p => p.value !== "");
  const range = scale(available.map(p => Number(p.value)));
  return <>
    <div>{rows.length} × {columns.length} · {group.unit || "Unit unspecified"} · {rows.length * columns.length - available.length} missing</div>
    {rows.length > matrixRows && <div className="run-page">
      <button type="button" className="secondary-button compact-button" disabled={!start}
        onClick={() => setStart(start - matrixRows)}>Previous rows</button>
      <span role="status">{start + 1}–{Math.min(start + matrixRows, rows.length)} of {rows.length}</span>
      <button type="button" className="secondary-button compact-button" disabled={start + matrixRows >= rows.length}
        onClick={() => setStart(start + matrixRows)}>Next rows</button>
    </div>}
    <div className="run-grid" role="region" aria-label="Scroll matrix" tabIndex={0}>
      <table aria-label={group.label}>
        <thead><tr><th scope="col">{group.y_axis} ↓<br />{group.x_axis} →</th>
          {columns.map(x => <th key={x} scope="col">{x}</th>)}</tr></thead>
        <tbody>{rows.slice(start, start + matrixRows).map(y => <tr key={y}>
          <th scope="row">{y}</th>
          {columns.map(x => {
            const point = cells.get(y + "," + x);
            if (!point?.value) return <td key={x} aria-label="Missing" />;
            const tint = 4 + 30 * range.project(Number(point.value));
            return <td key={x} title={`Row ${point.ordinal}`}
              style={{ backgroundColor: `color-mix(in srgb, var(--accent) ${tint}%, var(--surface))` }}>
              {point.value}
            </td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}

function label(group: Group) {
  return [group.label, group.leg, "Repeat " + group.repeat_id, group.protocol, group.kind,
    group.x_axis, group.y_axis, group.unit].filter(Boolean).join(" · ");
}

function Inspector({ url }: { url: string }) {
  const [index, setIndex] = useState(0);
  const query = useQuery({
    queryKey: ["run-diagnostic", url, index],
    queryFn: async ({ signal }) => {
      const response = await fetch(`${url}?diagnostic=${index}`, {
        signal, mode: "same-origin", redirect: "error", cache: "no-store",
      });
      if (!response.ok) throw new Error("Diagnostic unavailable.");
      return await response.json() as Diagnostic;
    },
    retry: false, placeholderData: keepPreviousData, gcTime: 0,
  });
  const data = query.data;
  const current = data?.groups[index];
  return <>
    {data && <select aria-label="Diagnostic" value={index} onChange={e => setIndex(Number(e.target.value))}>
      {data.groups.map((group, i) => <option key={i} value={i}>{label(group)}</option>)}
    </select>}
    {query.isError ? <div role="alert">Diagnostic unavailable. Inspect the original rows or
      <button type="button" className="secondary-button compact-button" onClick={() => void query.refetch()}>Retry</button>
      {index !== 0 && <button type="button" className="secondary-button compact-button" onClick={() => setIndex(0)}>First view</button>}
    </div> : !data || query.isPlaceholderData ? <small role="status">Loading diagnostic…</small> :
      current && <>
        <small>{current.protocol} · {current.leg} · Repeat {current.repeat_id}</small>
        <strong>{current.label}</strong>
        {data.issue ? <small role="alert">{data.issue}</small> :
          current.kind === "series" ? <Series key={index} group={current} points={data.points} /> :
          <Matrix key={index} group={current} points={data.points} />}
      </>}
  </>;
}

export function DiagnosticView({ url }: { url: string }) {
  const [open, setOpen] = useState(false);
  return <details className="run-diagnostic" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Plots and matrices · All rows</summary>
    {open && <Inspector url={url} />}
  </details>;
}
