import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronLeft, ChevronRight, Eye, RotateCcw, X } from "lucide-react";
import { Source, type Evidence } from "./RunTable";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ImportResult, Project } from "../api/types";
import { IconButton } from "../components/IconButton";
import { Modal } from "../components/Modal";
import "./poseBrowser.css";

interface Props {
  url: string;
  project: Project;
  disabled: boolean;
  onImported: (result: ImportResult) => void;
}

interface Pose {
  ordinal: number;
  source: string | null;
  evidence?: Evidence | null;
  pose: string | null;
  frame: string | null;
  policy: string | null;
  record: number | null;
  receptor: string | null;
  rank: number | null;
  available: boolean;
  values: Record<string, string>;
  warnings: string[];
}

interface Page {
  rows: Pose[];
  columns: { name: string; role: string; ranking?: "ascending" | "descending" | null; unit?: string | null }[];
  total: number;
  warnings: string[];
}

interface Scene {
  atoms: [number, number, number, string][];
  bonds: [number, number][];
  ligand_start: number;
  warnings: string[];
}

const pageSize = 50;
const selectionLimit = 25;

async function request<T>(url: string, options: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, mode: "same-origin", redirect: "error", cache: "no-store" });
  if (!response.ok) {
    const data = await response.json().catch(() => null) as {detail?: {message?: string}} | null;
    throw new Error(data?.detail?.message || "Pose request failed. Check the run and retry.");
  }
  return response.json() as Promise<T>;
}

// Orthographic inspection only. The same rigid transform applies to both partners.
function draw(canvas: HTMLCanvasElement, scene: Scene, yaw: number, pitch: number, focus: boolean) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { atoms, bonds, ligand_start: split } = scene;
  const target = focus ? atoms.slice(split) : atoms;
  const [cx, cy, cz] = [0, 1, 2].map(axis =>
    target.reduce((sum, point) => sum + Number(point[axis]), 0) / target.length);
  const radius = target.reduce((r, [x,y,z]) => Math.max(r, Math.hypot(x-cx,y-cy,z-cz)), 1);
  const scale = canvas.height * .45 / (radius + (focus ? 3 : 0));
  const cosY = Math.cos(yaw), sinY = Math.sin(yaw), cosX = Math.cos(pitch), sinX = Math.sin(pitch);
  const points = atoms.map(([x,y,z]) => {
    const depth = cosY*(z-cz) - sinY*(x-cx);
    return {
      x: canvas.width/2 + scale*(cosY*(x-cx) + sinY*(z-cz)),
      y: canvas.height/2 - scale*(cosX*(y-cy) - sinX*depth),
    };
  });
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const theme = getComputedStyle(canvas);
  for (const ligand of [false, true]) {
    ctx.strokeStyle = theme.getPropertyValue(ligand ? "--brand" : "--info");
    ctx.lineCap = "round";
    ctx.globalAlpha = ligand ? 1 : .5;
    ctx.lineWidth = ligand ? 6 : 2;
    ctx.beginPath();
    for (const [a,b] of bonds) {
      if ((Math.max(a,b) >= split) !== ligand) continue;
      ctx.moveTo(points[a].x, points[a].y);
      ctx.lineTo(points[b].x, points[b].y);
    }
    ctx.stroke();
    // A zero-length stroke with round caps also shows atoms without bonds.
    ctx.lineWidth = ligand ? 12 : 4;
    ctx.beginPath();
    for (let i = ligand ? split : 0; i < (ligand ? points.length : split); i++) {
      const { x, y } = points[i];
      ctx.moveTo(x,y);
      ctx.lineTo(x,y);
    }
    ctx.stroke();
  }
}

function StructureView({ scene, row }: {scene: Scene; row?: Pose}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [yaw, turn] = useState(0);
  const [pitch, tilt] = useState(0);
  const [focus, setFocus] = useState(false);
  const step = Math.PI / 12;
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const paint = () => draw(canvas, scene, yaw, pitch, focus);
    paint();
    const observer = new MutationObserver(paint);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, [scene, yaw, pitch, focus]);
  return <>
    <canvas ref={ref} width={840} height={480} role="img"
      aria-label={row ? `Pose ${row.pose} with ${row.policy} receptor ${row.receptor}` : "Structure preview"} />
    <div className="pose-controls">
      {row ? <><span className="pose-key">Ligand · {scene.atoms.length - scene.ligand_start} atoms</span>
      <span className="pose-key partner">Receptor · {scene.ligand_start} atoms</span></> : <span>{scene.atoms.length} atoms</span>}
    </div>
    <div className="pose-controls" role="group" aria-label={row ? "Rotate pair" : "Rotate structure"}>
      <IconButton label="Rotate left" onClick={() => turn(yaw-step)}><ArrowLeft size={16} /></IconButton>
      <IconButton label="Rotate right" onClick={() => turn(yaw+step)}><ArrowRight size={16} /></IconButton>
      <IconButton label="Rotate up" onClick={() => tilt(pitch+step)}><ArrowUp size={16} /></IconButton>
      <IconButton label="Rotate down" onClick={() => tilt(pitch-step)}><ArrowDown size={16} /></IconButton>
      <IconButton label="Reset view" onClick={() => { turn(0); tilt(0); setFocus(false); }}><RotateCcw size={16} /></IconButton>
      {row && <button type="button" className="secondary-button compact-button" onClick={() => setFocus(!focus)}>
        {focus ? "Fit pair" : "Focus ligand"}
      </button>}
    </div>
  </>;
}

export function StructurePreview({url, fallback = "Download the PDB for inspection."}: {
  url: string;
  fallback?: string;
}) {
  const query = useQuery({
    queryKey: ["result-structure", url],
    queryFn: ({signal}) => request<Scene>(url, {signal}),
    retry: false, gcTime: 0,
  });
  if (query.isPending) return <span role="status">Loading structure…</span>;
  if (query.isError) return <div role="alert">Preview unavailable. {fallback}</div>;
  return <div className="pose-browser"><div className="pose-preview">
    {query.data.warnings.map((warning,i) => <div role="alert" key={i}>{warning}</div>)}
    <StructureView scene={query.data} />
  </div></div>;
}

function Preview({url, row}: {url: string; row: Pose}) {
  const query = useQuery({
    queryKey: ["pose-pair", url, row.ordinal],
    queryFn: ({signal}) => request<Scene>(url + "/" + row.ordinal, {signal}),
    retry: false, gcTime: 0,
  });
  if (query.isPending) return <span role="status">Loading pair…</span>;
  if (query.isError) return <div role="alert">{query.error.message}
    <button type="button" className="secondary-button compact-button" onClick={() => void query.refetch()}>Retry preview</button>
  </div>;
  return <>
    {query.data.warnings.map((warning,i) => <div role="alert" key={i}>{warning}</div>)}
    <StructureView row={row} scene={query.data} />
  </>;
}

export function PoseBrowser(props: Props) {
  return <Browser key={props.project.id + "/" + props.url} {...props} />;
}

function Browser({url, project, disabled, onImported}: Props) {
  const entries = useMemo(() => new Map(project.entries.map(entry => [entry.id, entry])), [project.entries]);
  function source(row: Pose, passive = false) {
    return row.evidence && row.source === row.evidence.id
      ? <Source label="ligand" entries={entries} evidence={row.evidence} projectId={project.id} passive={passive} />
      : row.source ?? "Unassigned";
  }
  const [offset, setOffset] = useState(0);
  const [best, setBest] = useState(false);
  const [rank, setRank] = useState("");
  const [selected, select] = useState<number[]>([]);
  const [preview, inspect] = useState<number>();
  const previewPanel = useRef<HTMLElement>(null);
  const origin = useRef<HTMLButtonElement>(null);
  const [review, setReview] = useState<{revision: number; poses: Pose[]}>();
  const query = useQuery({
    queryKey: ["pose-collection", url, offset, best, rank],
    queryFn: ({signal}) => request<Page>(url + `?offset=${offset}&limit=${pageSize}&best=${best}`
      + (rank ? "&rank_by=" + encodeURIComponent(rank) : ""), {signal}),
    retry: false,
  });
  const mutation = useMutation({
    retry: false,
    mutationFn: (choice: NonNullable<typeof review>) => {
      if (disabled || choice.revision !== project.revision) throw new Error("Review the current project first.");
      return request<ImportResult>(url, {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({expected_revision: choice.revision, ordinals: choice.poses.map(r => r.ordinal)}),
      });
    },
    onSuccess: result => { setReview(undefined); select([]); onImported(result); },
  });
  const page = query.data;
  const rows = page?.rows ?? [];
  const ranked = page?.columns.filter(c => c.ranking) ?? [];
  const available = rows.filter(row => row.available);
  const picked = available.filter(row => selected.includes(row.ordinal));
  const current = available.findIndex(row => row.ordinal === preview);
  const active = available[current];
  useEffect(() => {
    if (active) previewPanel.current?.focus();
  }, [active]);
  function closePreview() {
    inspect(undefined);
    origin.current?.focus();
  }
  const changed = review && review.revision !== project.revision;
  function move(start: number) {
    select([]);
    inspect(undefined);
    setOffset(start);
  }

  return <section className="pose-browser" aria-label="Pose browser">
    <div className="pose-controls">
      <IconButton label="Previous page" disabled={!offset} onClick={() => move(offset-pageSize)}><ChevronLeft size={16} /></IconButton>
      <span role="status">{query.isPending ? "Loading poses…" : page &&
        (page.total ? `${offset+1}–${offset+rows.length} of ${page.total}` : "No poses")}</span>
      <IconButton label="Next page" disabled={!page || offset+pageSize >= page.total}
        onClick={() => move(offset+pageSize)}><ChevronRight size={16} /></IconButton>
      <label title="Show rank 1 for each ligand regardless of the sort column"><input type="checkbox" checked={best}
        onChange={event => {setBest(event.target.checked); move(0);}} />Engine rank 1</label>
      {(rank || ranked.length > 0) && <label>Order by
        <select value={rank} onChange={event => {setRank(event.target.value); move(0);}}>
          <option value="">File order</option>
          {!page && rank && <option value={rank}>{rank}</option>}
          {ranked.map(c => <option value={c.name} key={c.name}>{c.name} · {c.ranking}</option>)}
        </select>
      </label>}
    </div>
    {query.isError && <div role="alert">{query.error.message}
      <button className="secondary-button compact-button" type="button" onClick={() => void query.refetch()}>Retry</button>
    </div>}
    {page?.warnings.map((warning,i) => <div role="alert" key={i}>{warning}</div>)}
    {!!available.length && <div className="pose-controls">
      <button type="button" className="secondary-button compact-button" disabled={disabled || !picked.length || mutation.isPending}
        onClick={() => { mutation.reset(); setReview({revision: project.revision, poses: picked}); }}>
        Review pairs ({picked.length})
      </button>
      {picked.length > 0 && <button type="button" className="secondary-button compact-button"
        onClick={() => select([])}>Clear</button>}
      <small>Up to {selectionLimit} on this page</small>
    </div>}
    {active && <section ref={previewPanel} aria-label="Pose preview" tabIndex={-1} className="pose-preview"
      onKeyDown={event => {
        if (event.key === "Escape") closePreview();
        else if (event.key === "ArrowLeft" && current > 0) inspect(available[current-1].ordinal);
        else if (event.key === "ArrowRight" && current+1 < available.length) inspect(available[current+1].ordinal);
        else return;
        event.preventDefault();
        event.stopPropagation();
      }}>
      <div className="pose-controls">
        <IconButton label="Previous available pose" disabled={!current} onClick={() => inspect(available[current-1].ordinal)}>
          <ChevronLeft size={16} />
        </IconButton>
        <strong>{active.pose} · Row {active.ordinal}</strong>
        <IconButton label="Next available pose" disabled={current+1 === available.length}
          onClick={() => inspect(available[current+1].ordinal)}><ChevronRight size={16} /></IconButton>
        <IconButton label="Close preview" onClick={closePreview}><X size={16} /></IconButton>
      </div>
      {source(active)}<small>{active.policy} · {active.frame} · Record {active.record}</small>
      <details><summary>Receptor SHA-256</summary>{active.receptor}</details>
      <Preview key={active.ordinal} url={url} row={active} />
    </section>}
    {!!rows.length && <div className="pose-grid" tabIndex={0} role="region" aria-label="Scroll pose results">
      <table aria-label="Pose results">
        <thead><tr>
          <th scope="col">Row</th><th scope="col">Ligand · Pose</th>
          {ranked.map(c => <th scope="col" key={c.name}>{c.name}{c.unit && ` (${c.unit})`}
            <small>{c.role} · {c.ranking}</small></th>)}
          <th scope="col">Receptor state</th>
        </tr></thead>
        <tbody>{rows.map(row => {
          const checked = selected.includes(row.ordinal);
          return <tr key={row.ordinal} className={row === active ? "pose-shown" : undefined}>
            <th scope="row">{row.ordinal}
              {row.available && <label><input type="checkbox" aria-label={`Select pair from row ${row.ordinal}`}
                disabled={disabled || (!checked && picked.length >= selectionLimit)} checked={checked}
                onChange={() => select(checked ? selected.filter(id => id !== row.ordinal) : [...selected, row.ordinal])} /></label>}
            </th>
            <td>{source(row)}<small>{row.pose}{row.rank != null && ` · Rank ${row.rank}`}</small>
              {row.record != null && <small>Record {row.record}</small>}
              {row.available && <button type="button" aria-label={`Preview row ${row.ordinal}`} className="secondary-button compact-button"
                aria-pressed={row === active} onClick={event => {
                  origin.current = event.currentTarget;
                  inspect(row === active ? undefined : row.ordinal);
                }}>
                <Eye size={14} /> Preview
              </button>}
              {row.warnings.map((warning,i) => <div role="alert" key={i}>{warning}</div>)}
            </td>
            {ranked.map(c => <td key={c.name}>{row.values[c.name] || "—"}</td>)}
            <td>{row.policy} <small>{row.frame}</small>{row.receptor ?
              <details><summary>SHA-256</summary>{row.receptor}</details> : "Unavailable"}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>}
    <Modal kind="prompt" open={!!review} title="Import selected pairs?" description={project.name}
      onOpenChange={open => {if (!open && !mutation.isPending) setReview(undefined);}}>
      <p>Import these poses with their matched receptor states in one undoable step.</p>
      <ul className="pose-review">{review?.poses.map(row => <li key={row.ordinal}>
        {row.evidence && source(row, true)}
        Row {row.ordinal} · {row.source} · {row.pose} · Record {row.record} · {row.frame} · {row.policy} · {row.receptor}
      </li>)}</ul>
      {changed && <p role="alert">Project changed. Close and review again.</p>}
      {disabled && <p role="alert">Project edits are currently blocked.</p>}
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
      <div className="dialog-actions">
        <button type="button" className="secondary-button" disabled={mutation.isPending} onClick={() => setReview(undefined)}>Cancel</button>
        <button type="button" className="primary-button" disabled={disabled || changed || mutation.isPending}
          onClick={() => review && mutation.mutate(review)}>{mutation.isPending ? "Importing…" : "Import pairs"}</button>
      </div>
    </Modal>
  </section>;
}
