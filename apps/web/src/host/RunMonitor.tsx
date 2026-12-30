import { useState } from "react";

interface Observation {
  job: string;
  status: string;
  stage: string | null;
  heartbeat: string | null;
  telemetry: "current" | "stale" | "unavailable";
  scheduler_id: string | null;
  uncertain: boolean;
}

export interface Monitor extends Observation {
  children: (Observation & { pipeline_stage: string | null })[];
  cache?: "installed" | "reused" | "private" | null;
  pin: string | null;
}

function Activity({ item }: { item: Observation }) {
  return <>
    {item.scheduler_id && <div>Slurm ID · {item.scheduler_id}</div>}
    {item.stage && <div>Stage · {item.stage}</div>}
    <small>Heartbeat · {item.telemetry}{item.heartbeat &&
      <> · <time dateTime={item.heartbeat}>{new Date(item.heartbeat).toLocaleString()}</time></>}</small>
  </>;
}

export function RunMonitor({ monitor }: { monitor: Monitor }) {
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(50);
  const count = monitor.children.length;
  return <section aria-label="Execution status" className="run-monitor">
    <Activity item={monitor} />
    {monitor.pin && <small>Pack pin · {monitor.pin}</small>}
    {monitor.cache && <small>Worker cache · {monitor.cache}</small>}
    {count > 0 && <details onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>Child jobs ({count})</summary>
      {expanded && monitor.children.slice(0, limit).map(item => <div key={item.job}>
        <strong>{item.pipeline_stage && item.pipeline_stage + " · "}{item.job} · {item.status}</strong>
        {item.uncertain && <div>Status unconfirmed</div>}
        <Activity item={item} />
      </div>)}
      {count > limit && <button type="button" className="secondary-button compact-button"
        onClick={() => setLimit(limit + 50)}>Show more ({count - limit} remaining)</button>}
    </details>}
  </section>;
}
