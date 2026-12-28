import { useQueryClient } from "@tanstack/react-query";
import { LockKeyhole, PackagePlus, RefreshCw, RotateCcw, Trash2, Wrench } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  environmentApi, ManagementError, type Change, type EnvironmentState,
  type EnvironmentVersion, type LockedPackage, type Operation, type PackageSelection,
} from "../api/environment";
import { IconButton } from "./IconButton";
import { Modal } from "./Modal";
import "./plugin-manager.css";

export function PluginManagerButton({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return <>
    {compact ?
      <IconButton label="Manage plugins" ref={trigger} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <PackagePlus size={16} />
      </IconButton> :
      <button type="button" ref={trigger} className="secondary-button compact-button"
        aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <PackagePlus size={14} /> Manage plugins
      </button>}
    <PluginManager open={open} onOpenChange={setOpen} returnFocus={() => trigger.current} />
  </>;
}

interface PluginManagerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus?: () => HTMLElement | null;
}

export function PluginManager(props: PluginManagerProps) {
  return <Modal {...props} title="Manage plugins"
    description="Manage environments for this instance. Check tool readiness in New job.">
    {props.open && <ManagementSession />}
  </Modal>;
}

function running(operation: Operation) {
  return !["idle", "completed", "failed"].includes(operation.stage);
}

const labels = { install: "Install", repair: "Repair", rollback: "Restore", remove: "Remove" };

function ManagementSession() {
  const client = useQueryClient();
  const [key, setKey] = useState("");
  const [state, setState] = useState<EnvironmentState>();
  const [review, setReview] = useState<Change>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const beforeReview = useRef<HTMLElement | null>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  const run = useCallback(async (command: "refresh" | Change | PackageSelection) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setBusy(true);
    setError("");
    setReview(undefined);
    let reading = false;
    try {
      if (command !== "refresh") {
        if ("catalog_sha256" in command) {
          const { packages } = await environmentApi.preview(key, command, signal);
          setReview({ action: "install", selection: command, packages });
          return;
        }
        const operation = await environmentApi.apply(key, command, signal);
        setState(previous => previous && { ...previous, operation });
      }
      reading = true;
      const next = await environmentApi.state(key, signal);
      setState(next);
      setStale(false);
      if (!running(next.operation)) void client.invalidateQueries({ queryKey: ["host-tools"] });
    } catch (reason) {
      if (signal.aborted) return;
      if (reason instanceof ManagementError && [401, 403].includes(reason.status)) {
        setState(undefined);
        setKey("");
      }
      setStale(reading || !(reason instanceof ManagementError) || reason.status >= 409);
      setError(reason instanceof ManagementError ? reason.message :
        "Connection interrupted. Refresh to verify the environment before trying again.");
    } finally {
      request.current = null;
      setBusy(false);
    }
  }, [client, key]);

  const pending = state && running(state.operation);
  useEffect(() => {
    if (!pending || busy || stale || error) return;
    const timer = window.setTimeout(() => void run("refresh"), 900);
    return () => window.clearTimeout(timer);
  }, [busy, error, pending, run, stale]);

  if (!state) return <form className="plugin-manager" autoComplete="off"
    onSubmit={event => { event.preventDefault(); void run("refresh"); }}>
    <label>Operator key
      <input type="password" autoComplete="off" spellCheck={false} required pattern="[0-9a-f]{64}"
        title="64 lowercase hexadecimal characters" value={key} disabled={busy}
        onChange={event => setKey(event.target.value)} />
    </label>
    <span>Use the key from your operator. Closing this dialog clears it.</span>
    {error && <div role="alert">{error}</div>}
    <button type="submit" className="primary-button" disabled={busy || !/^[0-9a-f]{64}$/.test(key)}>
      {busy ? "Connecting…" : "Connect"}
    </button>
  </form>;

  const active = state.versions.find(version => version.digest === state.active);
  const blocked = busy || pending || stale;
  function rememberTrigger() {
    beforeReview.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  function reviewVersion(change: Change) {
    rememberTrigger();
    setReview(change);
  }
  function back() {
    setReview(undefined);
    requestAnimationFrame(() => beforeReview.current?.focus());
  }
  return <div className="plugin-manager">
    <div className="plugin-row">
      <strong>{state.platform} · Python {state.python}</strong>
      <IconButton label="Refresh environments and tool readiness" disabled={busy || !!review}
        onClick={() => void run("refresh")}><RefreshCw size={15} /></IconButton>
    </div>
    {error && <div role="alert">{error}</div>}
    {stale ? <span>Refresh to check the current state.</span> : pending ?
      <div role="status">Environment {state.operation.stage}… <progress aria-label="Environment change" />
        <div>Closing this dialog leaves the operation running.</div>
      </div> : busy ? <div role="status">Checking environment…</div> :
      state.operation.stage === "failed" ?
        <div role="alert">Last change failed. {state.operation.error?.replaceAll(key, "••••")} Review your selection or restore a version.</div> :
        state.operation.stage === "completed" && <div role="status">Last change completed.</div>}
    {review && <Confirmation change={review} active={active} onCancel={back}
      onConfirm={() => void run(review)} />}
    <div hidden={!!review}>
      <Packages key={state.catalog.catalog_sha256 + state.active} state={state} active={active}
        disabled={blocked} preview={selection => { rememberTrigger(); void run(selection); }} />
      <details className="plugin-versions">
        <summary>Environment versions ({state.versions.length})</summary>
        {state.versions.map(version =>
          <div className="plugin-row" key={version.digest}>
            <div>
              <strong>{version === active ? "Active · " : ""}{version.external ? "External" : "Managed"} · {version.digest.slice(0, 12)}</strong>
              <div>{version.package_ids.join(", ")}</div>
              {version.platform && version.python && <small>{version.platform} · Python {version.python}</small>}
              {version.engines?.map(engine => <small key={engine.package_id}>
                {engine.package_id} {engine.version} · {engine.qualification === "tested" ? "Tested" : "Qualification unknown"}
              </small>)}
            </div>
            {version === active ? !version.external &&
              <IconButton label="Repair active environment" disabled={blocked}
                onClick={() => reviewVersion({ action: "repair", version })}><Wrench size={15} /></IconButton> :
              <IconButton label={`Restore ${version.digest.slice(0, 12)}`} disabled={blocked}
                onClick={() => reviewVersion({ action: "rollback", version })}><RotateCcw size={15} /></IconButton>}
            <IconButton label={`Remove ${version.digest.slice(0, 12)}`} disabled={blocked}
              onClick={() => reviewVersion({ action: "remove", version })}><Trash2 size={15} /></IconButton>
          </div>)}
      </details>
    </div>
  </div>;
}

function size(bytes: number) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MiB` : `${Math.ceil(bytes / 1024)} KiB`;
}

function total(packages: LockedPackage[]) {
  return size(packages.reduce((sum, item) => sum + item.size, 0));
}

// Mirror catalog edges for immediate feedback. The server resolves and validates the final plan.
function resolve(packages: LockedPackage[], selected: string[]) {
  const index = new Map(packages.map(item => [item.package_id, item]));
  const required = new Set<string>();
  const included = new Set(selected);
  for (const item of packages) {
    if (item.kind === "core") {
      required.add(item.package_id);
      included.add(item.package_id);
    }
  }
  for (const id of included) {
    for (const dependency of index.get(id)?.requires ?? []) {
      included.add(dependency);
      required.add(dependency);
    }
  }
  return { required, included };
}

interface PackagesProps {
  state: EnvironmentState;
  active?: EnvironmentVersion;
  disabled: boolean;
  preview: (selection: PackageSelection) => void;
}

function Packages({ state, active, disabled, preview }: PackagesProps) {
  const { packages, catalog_sha256, profiles = [] } = state.catalog;
  const [preset, setPreset] = useState("");
  const profile = profiles.find(item => item.id === preset);
  const [selected, setSelected] = useState(() => {
    const installed = new Set(active?.package_ids);
    return packages.filter(item => installed.has(item.package_id) &&
      item.kind !== "dependency" && item.kind !== "core").map(item => item.package_id);
  });
  const { required, included } = resolve(packages, selected);
  const planned = packages.filter(item => included.has(item.package_id));
  const problems: string[] = [];
  if (state.platform !== state.catalog.platform) problems.push(`Requires ${state.catalog.platform}.`);
  const minor = Number(state.python.split(".")[1]);
  for (const item of planned) {
    for (const id of item.conflicts) {
      if (included.has(id)) problems.push(`${item.package_id} conflicts with ${id}. Select them in separate environments.`);
    }
    if (minor < Number(item.python_min.split(".")[1]) || minor > Number(item.python_max.split(".")[1])) {
      problems.push(`${item.package_id} requires Python ${item.python_min}–${item.python_max}.`);
    }
  }
  const core = packages.find(item => item.kind === "core");
  const package_ids = selected.length ? selected : core ? [core.package_id] : [];
  return <>
    <div className="plugin-row">
      <strong>{active ? `Active · ${active.digest.slice(0, 12)}` : "No active environment"}</strong>
      <button type="button" className="secondary-button compact-button" disabled={disabled}
        onClick={() => { setPreset(""); setSelected([]); }}>Start fresh</button>
    </div>
    {!!profiles.length && <div className="plugin-profile">
      <label>Environment profile
        <select value={preset} disabled={disabled} onChange={event => {
          const next = profiles.find(item => item.id === event.target.value);
          setPreset(event.target.value);
          if (next) setSelected(next.package_ids);
        }}>
          <option value="">Custom selection</option>
          {profiles.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </label>
      {profile ? <small>
        {state.catalog.platform} · {profile.tested_python.length
          ? `Tested with Python ${profile.tested_python.join(", ")}` : "Qualification unknown"}
        {profile.tested_python.length > 0 && !profile.tested_python.includes(state.python) &&
          ` · Python ${state.python} not listed as tested`}
      </small> : <small>Choosing a profile replaces the selections below.</small>}
    </div>}
    <div className="plugin-packages">
      {(["core", "plugin", "gui", "engine", "dependency"] as const).map(kind => {
        const items = packages.filter(item => item.kind === kind &&
          (kind !== "dependency" || included.has(item.package_id)));
        if (!items.length) return null;
        const title = { core: "Core", plugin: "Plugins", gui: "GUI services", engine: "Optional engines", dependency: "Dependencies" };
        return <fieldset key={kind} disabled={disabled}>
          <legend>{title[kind]}</legend>
          {items.map(item => {
            const id = item.package_id;
            const locked = required.has(id);
            return <label className="plugin-row" key={id}>
              <input type="checkbox" checked={included.has(id)} disabled={locked}
                onChange={event => {
                  setPreset("");
                  setSelected(event.target.checked ? [...selected, id] : selected.filter(x => x !== id));
                }} />
              <span>{id} {item.version}
                {required.has(id) && <> <LockKeyhole aria-hidden size={12} /> Required</>}
                {item.kind === "engine" &&
                  <small>Python {item.python_min}–{item.python_max} · {item.qualification === "tested" ? "Tested" : "Qualification unknown"}</small>}
              </span>
              <span>{size(item.size)}</span>
            </label>;
          })}
        </fieldset>;
      })}
    </div>
    {problems.length > 0 && <div role="alert">{problems.join(" ")}</div>}
    <div className="plugin-row">
      <span>{planned.length} packages · {total(planned)}</span>
      <button type="button" className="primary-button compact-button"
        disabled={disabled || !!problems.length || !package_ids.length}
        onClick={() => preview({ catalog_sha256, package_ids })}>Review changes</button>
    </div>
  </>;
}

function Confirmation({ change, active, onCancel, onConfirm }: {
  change: Change;
  active?: EnvironmentVersion;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const label = labels[change.action];
  const ids = new Set(change.action === "install" ? change.packages.map(item => item.package_id) : change.version.package_ids);
  const removed = active?.package_ids.filter(id => !ids.has(id)) ?? [];
  const heading = useRef<HTMLDivElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return <div className="plugin-manager-review">
    <div tabIndex={-1} ref={heading}><strong>{label} environment{change.action !== "install" && ` · ${change.version.digest.slice(0, 12)}`}?</strong></div>
    {change.action === "install" ? <>
      <span>Create and activate a new environment · {total(change.packages)} of packages</span>
      <div className="plugin-packages">
        {change.packages.map(item => <div className="plugin-row" key={item.package_id}>
          <span>{item.package_id} {item.version}</span><span>{size(item.size)}</span>
        </div>)}
      </div>
    </> : <>
      <span>{change.version.package_ids.join(", ")}</span>
      {change.action === "remove" ?
        <strong>{change.version.external ? "Unregister this external environment. Its files will remain." :
          "Permanently delete this managed environment."}
          {change.version === active && " No environment will be active."}</strong> :
        change.action === "repair" ? "Rebuild the active environment from its saved selection." :
          "Activate this saved version."}
    </>}
    {change.action !== "remove" && active && <>
      <span>The current version will remain available to restore.</span>
      {!!removed.length && <strong>No longer active after this change · {removed.join(", ")}</strong>}
    </>}
    <div className="plugin-row">
      <button type="button" className="secondary-button" onClick={onCancel}>Back</button>
      <button type="button" className="primary-button" onClick={onConfirm}>Confirm {label.toLowerCase()}</button>
    </div>
  </div>;
}
