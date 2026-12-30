import { Cpu, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { IconButton } from "../components/IconButton";
import { Modal } from "../components/Modal";
import { ComputeError, profileFromForm, send, type Command, type ComputeState, type ProfileState } from "./compute";
import "./compute.css";

export function ComputeButton() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return <>
    <IconButton label="Compute" ref={trigger} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Cpu size={16} />
    </IconButton>
    <Modal title="Compute" description="Personal profiles and environment packs" open={open}
      onOpenChange={setOpen} returnFocus={() => trigger.current}>
      {open && <Session />}
    </Modal>
  </>;
}

function Session() {
  const [key, setKey] = useState("");
  const [state, setState] = useState<ComputeState>();
  const [environments, setEnvironments] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const run = useCallback(async (command: Command) => {
    if (request.current) return false;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await send(key, command, controller.signal);
      if (result.profiles) {
        setState(previous => previous && { ...previous, profiles: result.profiles });
        setMessage("Profiles saved.");
      } else if (result.state) setState(result.state);
      else setState(previous => previous && { ...previous, error: null, progress: "Request accepted" });
      return true;
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof ComputeError ? reason.message :
        "Connection interrupted. Refresh to check the operation before retrying.");
      return false;
    } finally {
      setBusy(false);
      request.current = null;
    }
  }, [key]);

  const pending = !!state?.progress && state.progress !== "failed";
  useEffect(() => {
    if (!pending || busy || error) return;
    const timer = window.setTimeout(() => void run({ path: "state" }), 1000);
    return () => window.clearTimeout(timer);
  }, [pending, busy, error, run, state]);

  if (!state) return <form className="compute-dialog" autoComplete="off"
    onSubmit={event => { event.preventDefault(); void run({ path: "state" }); }}>
    <label>Operator key
      <input type="password" autoComplete="off" spellCheck={false} required pattern="[0-9a-f]{64}"
        disabled={busy} value={key} onChange={event => setKey(event.target.value)} />
    </label>
    <small>Requires schedule permission. Closing this dialog clears the key.</small>
    {error && <div role="alert">{error}</div>}
    <button className="primary-button" type="submit" disabled={busy || !/^[0-9a-f]{64}$/.test(key)}>Connect</button>
  </form>;
  return <div className="compute-dialog">
    <div className="compute-actions">
      <button type="button" aria-pressed={!environments} onClick={() => setEnvironments(false)}>Profiles</button>
      <button type="button" aria-pressed={environments} onClick={() => setEnvironments(true)}>Environments</button>
      <button type="button" disabled={busy} aria-label="Refresh compute" onClick={() => void run({ path: "state" })}>
        <RefreshCw size={14} />
      </button>
    </div>
    {error && <div role="alert">{error}</div>}
    {message && <div role="status">{message}</div>}
    {state.site?.issue && <div role="alert">{state.site.issue.replaceAll("_", " ")}</div>}
    {!state.site && <small>Slurm is not configured.</small>}
    {pending && <div role="status">{state.progress}…</div>}
    {state.progress === "failed" && <div role="alert">{state.error || "Pack operation failed."}</div>}
    <fieldset disabled={busy || pending}>
      <div hidden={!environments}><Packs state={state} execute={command => void run(command)} /></div>
      <div hidden={environments}><Profiles state={state} save={body => run({ path: "profiles", body })} /></div>
    </fieldset>
  </div>;
}

function Packs({ state, execute }: { state: ComputeState; execute: (command: Command) => void }) {
  const { site, environment_digest: digest, packs } = state;
  const [source, setSource] = useState("");
  const [retire, setRetire] = useState("");
  return <>
    <small>{digest ? `Active environment · ${digest}` : "Activate an environment in Plugins."}</small>
    <button type="button" className="primary-button" disabled={!digest || !site?.allow_builds}
      onClick={() => digest && execute({ path: "packs/create", body: { environment_digest: digest } })}>
      Create pack
    </button>
    {site && !site.allow_builds && <small>Local pack creation is disabled by site policy.</small>}
    {!!site?.sources.length && <div className="compute-actions">
      <select aria-label="Administrator pack" value={source} onChange={event => setSource(event.target.value)}>
        <option value="">Administrator pack…</option>
        {site.sources.map(name => <option key={name}>{name}</option>)}
      </select>
      <button type="button" disabled={!digest || !site.sources.includes(source)}
        onClick={() => digest && execute({ path: "packs/register", body: { environment_digest: digest, source } })}>
        Register
      </button>
    </div>}
    {!packs.length && <small>No packs registered.</small>}
    {packs.map(pack => {
      const inUse = state.profiles.profiles.some(p => p.backend === "slurm" && p.pack_digest === pack.digest);
      return <section key={pack.digest}>
        <strong>{pack.source} · {pack.size_bytes.toLocaleString()} bytes · {pack.pins} pinned</strong>
        <div>SHA-256 · {pack.digest}</div>
        <small>Environment · {pack.environment_digest}</small>
        {pack.issue && <div role="alert">{pack.issue.replaceAll("_", " ")}</div>}
        {pack.pins > 0 && <small>Retirement waits for all runs to release this pack.</small>}
        {inUse && <small>Referenced by a profile.</small>}
        {retire === pack.digest ? <div className="compute-actions">
          <button type="button" onClick={() => setRetire("")}>Keep</button>
          <button type="button" disabled={inUse || pack.pins > 0} onClick={() => {
            setRetire("");
            execute({ path: "packs/retire", body: { digest: pack.digest } });
          }}>Confirm retirement</button>
        </div> : <button type="button" disabled={inUse || pack.pins > 0} onClick={() => setRetire(pack.digest)}>Retire</button>}
      </section>;
    })}
  </>;
}

function Profiles({ state, save }: { state: ComputeState; save: (body: ProfileState) => Promise<boolean> }) {
  const registry = state.profiles;
  const [selected, setSelected] = useState(registry.default ?? registry.profiles[0]?.name ?? "");
  const active = registry.profiles.find(p => p.name === selected);
  return <>
    <label>Saved profile
      <select value={active?.name ?? ""} onChange={event => setSelected(event.target.value)}>
        <option value="">New profile</option>
        {registry.profiles.map(p => <option key={p.name} value={p.name}>
          {p.name}{registry.default === p.name ? " (default)" : ""}
        </option>)}
      </select>
    </label>
    <ProfileForm key={JSON.stringify([registry.revision, active?.name])} {...{ state, selected: active?.name }}
      save={(next, name) => { void save(next).then(ok => { if (ok) setSelected(name); }); }} />
  </>;
}

function numberField(name: string, label: string, value: number) {
  return <label>{label}
    <input name={name} type="number" min={name === "gpus" ? 0 : 1} max={2147483647} required defaultValue={value} />
  </label>;
}

function choice(name: string, label: string, options: string[], value?: string | null, optional = false) {
  return <label>{label}
    <select name={name} defaultValue={value ?? ""} required={!optional}>
      <option value="">{optional ? "None" : "Choose…"}</option>
      {options.map(option => <option key={option}>{option}</option>)}
    </select>
    {value && !options.includes(value) && <small>Unavailable · {value}</small>}
  </label>;
}

function ProfileForm({ state, selected, save }: {
  state: ComputeState; selected?: string; save: (body: ProfileState, name: string) => void;
}) {
  const { profiles: registry, site, packs } = state;
  const active = registry.profiles.find(p => p.name === selected);
  const [backend, setBackend] = useState(active?.backend ?? (site?.allow_local === false ? "slurm" : "local"));
  const [copy, setCopy] = useState(false);
  const defaultBox = useRef<HTMLInputElement>(null);
  const [remove, setRemove] = useState(false);
  const [issue, setIssue] = useState("");
  const slurm = active?.backend === "slurm" ? active : undefined;
  const available = packs.filter(pack => !pack.issue && pack.environment_digest === state.environment_digest);
  const blocked = backend === "local" ? site?.allow_local === false : !site || !!site.issue || !available.length;

  return <form onSubmit={event => {
    event.preventDefault();
    if (blocked) return;
    const profile = profileFromForm(event.currentTarget);
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9 ._-]*[A-Za-z0-9_-])?$/.test(profile.name)) {
      setIssue("Start the name with a letter or number. Use letters, numbers, spaces, periods, dashes or underscores.");
      return;
    }
    setIssue("");
    const remaining = registry.profiles.filter(item => copy || item.name !== selected);
    if (remaining.some(item => item.name.toLowerCase() === profile.name.toLowerCase())) {
      setIssue("Use a unique profile name.");
      return;
    }
    const makeDefault = new FormData(event.currentTarget).has("default");
    const previous = !copy && selected === registry.default ? null : registry.default;
    save({ ...registry, profiles: [...remaining, profile], default: makeDefault ? profile.name : previous }, profile.name);
  }}>
    <div className="compute-fields">
      <label>Name<input name="name" required maxLength={64} defaultValue={active?.name} /></label>
      <label>Backend<select name="backend" value={backend} onChange={event => setBackend(event.target.value === "local" ? "local" : "slurm")}>
        <option value="local" disabled={site?.allow_local === false}>Local</option>
        <option value="slurm" disabled={!site}>Slurm</option>
      </select></label>
      {numberField("cpus", "CPUs", active?.cpus ?? 1)}
      {backend === "slurm" && <>
        {choice("partition", "Partition", site?.partitions ?? [], slurm?.partition)}
        {choice("account", "Account", site?.accounts ?? [], slurm?.account)}
        {choice("pack_digest", "Environment pack", available.map(pack => pack.digest), slurm?.pack_digest)}
        {numberField("nodes", "Nodes", slurm?.nodes ?? 1)}
        {numberField("tasks", "Tasks", slurm?.tasks ?? 1)}
        {numberField("gpus", "GPUs", slurm?.gpus ?? 0)}
        {numberField("memory_mb", "Memory (MB)", slurm?.memory_mb ?? 1024)}
        {numberField("time_minutes", "Time (minutes)", slurm?.time_minutes ?? 60)}
        {choice("distribution", "Distribution", ["block", "cyclic"], slurm?.distribution ?? "block")}
        {choice("qos", "Quality of service", site?.qos ?? [], slurm?.qos, true)}
        {choice("constraint", "Constraint", site?.constraints ?? [], slurm?.constraint, true)}
        <label><input name="cache" type="checkbox" defaultChecked={slurm?.cache ?? true} />Cache pack</label>
      </>}
      <label><input ref={defaultBox} name="default" type="checkbox" defaultChecked={active?.name === registry.default} />Default</label>
    </div>
    {backend === "slurm" && <small>For dispatch use one node, one task, block distribution, no quality of service and no constraint.</small>}
    {backend === "slurm" && !available.length && <small>Create or register a compatible pack in Environments.</small>}
    {issue && <div role="alert">{issue}</div>}
    <div className="compute-actions">
      <button type="submit" className="primary-button" disabled={blocked}>{copy ? "Save as" : "Save"}</button>
      {active && <button type="button" aria-pressed={copy} onClick={() => {
        if (defaultBox.current) defaultBox.current.checked = copy && active.name === registry.default;
        setCopy(!copy);
        setRemove(false);
      }}>Duplicate</button>}
      {active && !copy && (remove ?
        <button type="button" onClick={() => save({
          ...registry, profiles: registry.profiles.filter(item => item.name !== selected),
          default: selected === registry.default ? null : registry.default,
        }, "")}>Confirm deletion</button> :
        <button type="button" onClick={() => setRemove(true)}>Delete</button>)}
    </div>
  </form>;
}
