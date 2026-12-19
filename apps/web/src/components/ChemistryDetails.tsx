import type { useChemistry } from "./useChemistry";
import { ChevronRight, Crosshair, FlaskConical, Pencil } from "lucide-react";
import { useState } from "react";
import type { ChemistryReport, ChemistrySite } from "../api/types";
import "./chemistry-details.css";

export type ChemistryAction = (report: ChemistryReport, site: ChemistrySite, action: "locate" | "edit",
  opener: HTMLButtonElement) => string | null;

const sources: Record<string, string> = {
  explicit: "Explicit", template: "Template", retained: "Retained", valence: "Inferred from valence", geometry: "Inferred from geometry",
  aromatic: "Inferred aromatic", resonance: "Inferred from resonance", coordination: "External coordination",
  capped: "Virtual H cap · standalone only", unresolved: "Unresolved", conflict: "Conflict", supplied: "Supplied",
};

function summary(report: ChemistryReport) {
  const sites = report.sites;
  const has = (source: string) => sites.some(site => site.source === source);
  if (has("conflict")) return "Conflict";
  if (has("unresolved")) return "Unresolved";
  if (has("capped")) return "Virtual cap";
  if (sites.some(site => site.overridden)) return "Explicit choice";
  if (sites.some(site => site.field !== "hydrogen_count" && ["valence", "geometry", "aromatic", "resonance"].includes(site.source))) return "Inferred";
  if (has("coordination")) return "Coordination";
  if (has("template")) return "Template";
  return "";
}

function describe(site: ChemistrySite) {
  const value = site.value ?? "unknown";
  switch (site.field) {
    case "formal_charge": return `Charge ${value}`;
    case "order": return `Order ${value}`;
    case "hydrogen_count": return `H count ${value}`;
    case "boundary": return "Attachment";
  }
}

export function ChemistryDetails({ query, onAction, disabled, hint, onExpand }: {
  query: ReturnType<typeof useChemistry>; onAction: ChemistryAction; disabled: boolean;
  hint?: string; onExpand?: (open: boolean) => void;
}) {
  const report = query.data;
  const [error, setError] = useState<{ report: ChemistryReport; site: ChemistrySite; message: string } | null>(null);
  const [limit, setLimit] = useState(12);
  const [filter, setFilter] = useState("");
  const searchable = report && report.instance_id !== null && report.sites.length > 12;
  const term = searchable ? filter.trim().toLowerCase() : "";
  const visible = report?.sites.filter(site => !term || site.label.toLowerCase().includes(term)
    || site.atom_ids.some(id => String(id) === term)) ?? [];
  const status = report ? summary(report) : hint;
  const labels = new Map<string, Set<string>>();
  for (const site of report?.sites ?? []) {
    const ids = labels.get(site.label) ?? new Set<string>();
    ids.add(site.atom_ids.join("–"));
    labels.set(site.label, ids);
  }
  const siteName = (site: ChemistrySite) => (labels.get(site.label)?.size ?? 0) > 1
    ? `${site.label} (#${site.atom_ids.join("–")})` : site.label;
  const act = (site: ChemistrySite, action: "locate" | "edit", opener: HTMLButtonElement) => {
    if (!report) return;
    const message = onAction(report, site, action, opener);
    setError(message ? { report, site, message } : null);
  };
  return <details className="chemistry-details" data-information-disclosure={onExpand ? "chemistry" : undefined} onToggle={event => onExpand?.(event.currentTarget.open)}>
    <summary><ChevronRight size={14} aria-hidden="true" /><FlaskConical size={15} aria-hidden="true" /> Chemistry
      {status && <span>{status}</span>}</summary>
    {query.isError ? <div role="alert">Cannot check this target. <button type="button" onClick={() => void query.refetch()}>Retry chemistry</button></div>
      : !report ? <p role="status">Checking chemistry…</p>
      : !report.sites.length ? <p>No assumptions reported at this target.</p>
      : <>{searchable && <input type="search" aria-label="Filter chemistry sites" placeholder="Atom name or ID"
          value={filter} onChange={event => { setFilter(event.target.value); setLimit(12); }} />}
        {term && <p role="status">{visible.length === 1 ? "1 site" : `${visible.length} sites`}</p>}
        <ul>{visible.slice(0, limit).map(site =>
        <li key={JSON.stringify([site.field, site.atom_ids, site.bond_id, site.source, site.reason])}>
          <strong>{siteName(site)} · {describe(site)}</strong>
          <div>{site.overridden && site.source !== "explicit" ? "Explicit choice · " : ""}
            {site.field === "hydrogen_count" && site.source === "valence" ? "Automatic" : sources[site.source] ?? "Current interpretation"}</div>
          {site.reason && <p>{site.reason}</p>}
          <div className="chemistry-actions">
            <button type="button" disabled={disabled} aria-label={`Locate ${siteName(site)}`} onClick={event => act(site, "locate", event.currentTarget)}>
              <Crosshair size={14} aria-hidden="true" />Locate</button>
            {site.editable && <button type="button" disabled={disabled}
              aria-label={`Edit ${site.field === "order" ? "order" : "charge"} for ${siteName(site)}`}
              onClick={event => act(site, "edit", event.currentTarget)}>
              <Pencil size={14} aria-hidden="true" />Edit {site.field === "order" ? "order" : "charge"}</button>}
          </div>
          {error?.report === report && error.site === site && <p role="alert">{error.message}</p>}
        </li>)}</ul>
        {visible.length > limit && <button type="button" onClick={() => setLimit(limit + 12)}>More sites ({visible.length - limit})</button>}
        {report.total > report.sites.length && <p>Showing {report.sites.length} of {report.total} sites. Select atoms in Edit to inspect another site.</p>}
      </>}
  </details>;
}
