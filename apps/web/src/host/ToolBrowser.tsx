import { RefreshCw, Star } from "lucide-react";
import { useState, type RefObject } from "react";
import { useCatalog, useReadiness, type Catalog, type Target, type Tool } from "./toolCatalog";
import "./toolBrowser.css";

const favoritesKey = "neistra-tool-favorites-v1";

function favorites() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(favoritesKey) ?? "[]");
    if (Array.isArray(saved)) return new Set(saved.filter((key): key is string => typeof key === "string"));
  } catch { /* Favorites still work in memory when storage is unavailable. */ }
  return new Set<string>();
}

function status(reasons: string[]) {
  return reasons.length ? reasons.map(reason => reason.replaceAll("_", " ")).join(", ") : "supported";
}

function diagnostic(code: string) {
  if (code === "no_active_environment") return "Activate an environment in Plugins.";
  if (code === "not_configured") return "Ask your administrator to configure plugin management.";
  return `Discovery issue (${code.replaceAll("_", " ")}). Refresh or check Plugins.`;
}

function TargetCheck({ tool, catalog }: { tool: Tool; catalog: Catalog }) {
  const [target, setTarget] = useState<Target>("planning");
  const report = useReadiness(tool, catalog, target);
  return <div className="tool-check">
    <select aria-label="Check target" value={target} onChange={e => setTarget(e.target.value as Target)}>
      <option value="planning">Planning</option>
      <option value="local">Local</option>
      <option value="allocated">Allocated worker</option>
    </select>
    <button type="button" disabled={report.isFetching} onClick={() => void report.refetch()}>Recheck</button>
    <div role="status">
      {report.isFetching ? "Checking…" : report.isError ? report.error.message :
        report.data && <>
          <strong>{report.data.status === "ready" && report.data.checks.some(
            c => c.required_without_input && c.status !== "ready") ? "Depends on inputs" : report.data.status}</strong> {report.data.reason}
          {report.data.checks.filter(check => check.status !== "ready").map((check, i) => <div key={i}>
            {check.name} {check.versions} · {check.status} {check.observed}
            {check.required_without_input ? ` (required without ${check.required_without_input})` : !check.required && " (optional)"} {check.administrator && "Ask your administrator."} {check.remedy}
          </div>)}
        </>}
    </div>
  </div>;
}

interface Props {
  origin?: RefObject<HTMLButtonElement | null>;
  onChoose: (tool: Tool, catalog: Catalog) => void;
}

export function ToolBrowser({ onChoose, origin }: Props) {
  const query = useCatalog();
  const catalog = query.data;
  const [filter, setFilter] = useState("");
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [stars, setStars] = useState(favorites);
  const [temporary, setTemporary] = useState(false);
  const [checking, setChecking] = useState<string>();
  function toggle(id: string) {
    const next = new Set(stars);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setStars(next);
    try {
      localStorage.setItem(favoritesKey, JSON.stringify([...next]));
      setTemporary(false);
    } catch { setTemporary(true); }
  }

  const words = filter.trim().toLowerCase().split(/\s+/);
  const tools = catalog?.tools.filter(tool => {
    if (onlyFavorites && !stars.has(tool.id)) return false;
    const text = [tool.title, tool.description, tool.id, tool.operation, tool.provider.distribution,
      ...[...tool.inputs, ...tool.outputs].flatMap(port => [port.name, port.kind, port.semantics?.role])]
      .join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  }) ?? [];
  return <div className="tool-browser">
    <div className="tool-actions">
      <input type="search" aria-label="Search tools" placeholder="Search tools or tasks"
        value={filter} onChange={e => setFilter(e.target.value)} />
      <button type="button" title="Favorites" aria-label="Favorites" aria-pressed={onlyFavorites}
        onClick={() => setOnlyFavorites(!onlyFavorites)}><Star size={15} /></button>
      <button type="button" title="Refresh tools" aria-label="Refresh tools" disabled={query.isFetching}
        onClick={() => void query.refetch()}><RefreshCw size={15} /></button>
    </div>
    {temporary && <small role="status">Favorites could not be saved on this device.</small>}
    {query.isFetching && <div role="status">Discovering tools…</div>}
    {query.isError ? <div role="alert">{query.error.message}</div> : catalog && <>
      {Array.from(new Set(catalog.diagnostics)).map((code, i) => <small key={i} role="status">{diagnostic(code)}</small>)}
      {!tools.length && !catalog.diagnostics.length &&
        <div role="status">{catalog.tools.length ? "No matching tools." : "No tools installed."}</div>}
      {tools.map(tool => <section key={tool.id}>
        <div className="tool-actions">
          <button type="button" aria-label={`Favorite ${tool.title}`} aria-pressed={stars.has(tool.id)}
            onClick={() => toggle(tool.id)}><Star size={15} /></button>
          <button type="button" className="tool-choose"
            disabled={query.isFetching || !catalog.catalog_digest || !!tool.blockers.setup.length || tool.operation === "session"}
            onClick={event => {
              if (origin) origin.current = event.currentTarget;
              onChoose(tool, catalog);
            }}>{tool.title}</button>
          <small>{tool.provider.version}</small>
        </div>
        {tool.workbench_provider && <small>
          Settings provider · {tool.workbench_provider.distribution} {tool.workbench_provider.version} {tool.workbench_provider.status.replaceAll("_", " ")}
        </small>}
        {tool.description && <div>{tool.description}</div>}
        {tool.operation === "session" && <small>
          Interactive sessions are unavailable. Check Target readiness for dependencies and choose a supported batch alternative.
        </small>}
        <small>Setup · {tool.operation === "session" ? "unavailable" : status(tool.blockers.setup)}<br />
          Execution · {tool.operation === "session" ? "unavailable" : status(tool.blockers.execution)}<br />
          Results · {status(tool.blockers.results)}</small>
        <button type="button" aria-expanded={checking === tool.id} onClick={() => setChecking(
          checking === tool.id ? undefined : tool.id)}>Target readiness</button>
        {checking === tool.id && <TargetCheck tool={tool} catalog={catalog} />}
      </section>)}
    </>}
  </div>;
}
