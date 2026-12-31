import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ComputeError, send, type ComputeState, type Profile, type ProfileState } from "./compute";
import { SlurmResources, type SlurmProfile } from "./SlurmResources";
import "./runCompute.css";

interface Choices {
  profiles: ProfileState;
  allow_local: boolean;
  allow_slurm?: boolean;
  unavailable_default?: boolean;
}

function unavailable(state: ComputeState, profile?: SlurmProfile) {
  const site = state.site;
  if (!site) return "Slurm is not configured.";
  if (site.issue) return site.issue.replaceAll("_", " ");
  if (!profile) return "Choose a Slurm profile or create one in Compute.";
  if (!site.accounts.includes(profile.account) || !site.partitions.includes(profile.partition))
    return "Account or partition unavailable. Edit the profile in Compute.";
  if (profile.nodes !== 1 || profile.tasks !== 1 || profile.distribution !== "block" || profile.qos || profile.constraint)
    return "Choose one node and task, block distribution, and no quality of service or constraint in Compute.";
  const pack = state.packs.find(pack => pack.digest === profile.pack_digest);
  if (!pack || pack.issue || !state.environment_digest || pack.environment_digest !== state.environment_digest)
    return "Pack unavailable or incompatible. Select a verified pack for the active environment in Compute.";
}

type LocalHint = Extract<Profile, { backend: "local" }>;

export function useRunCompute(onChange: () => void, frozen?: LocalHint | null, editor = false, hidden = false) {
  const choices = useQuery({
    queryKey: ["compute-choices"],
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/v1/compute/choices", {
        signal, mode: "same-origin", cache: "no-store", redirect: "error",
      });
      if (!response.ok) throw new Error("Compute profiles unavailable.");
      return await response.json() as Choices;
    },
    retry: false,
  });
  const [selected, setSelected] = useState<string>();
  const [override, setOverride] = useState<string>();
  const [key, setKey] = useState("");
  const [state, setState] = useState<ComputeState>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);
  const registry = choices.data?.profiles;
  const locals = registry?.profiles.filter(profile => profile.backend === "local") ?? [];
  const allowed = choices.data?.allow_local === true;
  const secure = window.isSecureContext !== false;
  const canConnect = !!choices.data?.allow_slurm && !editor && !hidden && secure;
  const preferred = locals.find(profile => profile.name === registry?.default);
  const needsLogin = choices.data?.unavailable_default || (!allowed && choices.data?.allow_slurm);
  const value = frozen !== undefined ? frozen?.name ?? "" :
    selected ?? (needsLogin ? "!slurm" : preferred?.name ?? "");
  const scheduled = value.startsWith("!slurm");
  const profiles = state?.profiles.profiles.filter(item => item.backend === "slurm") ?? [];
  const cluster = profiles.find(item => value === "!slurm:" + item.name);
  const local = frozen ?? locals.find(item => item.name === value);
  const base = scheduled ? cluster : local;
  const cpus = Number(frozen?.cpus ?? override ?? base?.cpus);
  const invalid = !!base && (!Number.isSafeInteger(cpus) || cpus < 1 || cpus > 2147483647);
  const hint: Profile | undefined = base && !invalid ? { ...base, cpus } : undefined;
  const stale = !!value && value !== "!slurm" && !base;
  const issue = scheduled && state && unavailable(state, cluster);
  const blocked = choices.isFetching || choices.isError || pending || stale || invalid ||
    (scheduled ? !canConnect || !state || !cluster || !!issue : !allowed);
  const identity = JSON.stringify([registry?.revision, state?.profiles.revision, hint]);

  // Keep the key outside request caches and drafts, and clear it when leaving setup.
  useEffect(() => {
    if (!scheduled || !canConnect) {
      setState(undefined);
      setKey("");
      setError("");
      setPending(false);
    }
    return () => request.current?.abort();
  }, [scheduled, canConnect]);

  async function connect() {
    const controller = new AbortController();
    request.current = controller;
    setSelected(value);
    setPending(true);
    setError("");
    onChange();
    try {
      const result = await send(key, { path: "state" }, controller.signal);
      if (controller.signal.aborted || !result.state) return;
      const registry = result.state.profiles;
      const preferred = registry.profiles.find(item => item.backend === "slurm" && item.name === registry.default);
      setState(result.state);
      setSelected(value === "!slurm" && preferred ? "!slurm:" + preferred.name : value);
    } catch (reason) {
      if (controller.signal.aborted) return;
      setState(undefined);
      setError(reason instanceof ComputeError ? reason.message : "Connection interrupted. Retry when connected.");
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }

  const controls = <div className="run-compute">
    <label>Compute profile
      <select value={value} disabled={pending || (!allowed && !canConnect)} onChange={event => {
        setSelected(event.target.value);
        setOverride(undefined);
        onChange();
      }}>
        <option value="" disabled={!allowed}>Local · Runtime defaults</option>
        {stale && <option disabled value={value}>{value.replace(/^!slurm:/, "")} · Unavailable</option>}
        {frozen && !locals.some(item => item.name === value) && <option value={value}>{value} · Saved snapshot</option>}
        {locals.map(item => <option key={item.name} disabled={!allowed} value={item.name}>
          Local · {item.name}{item === preferred && " (default)"}
        </option>)}
        <option disabled={!canConnect || !!state} value="!slurm">
          Slurm · {!canConnect ? "Dispatch unavailable" : state ? "Choose a profile" : "Connect…"}
        </option>
        {profiles.map(item => <option key={item.name} value={"!slurm:" + item.name}>
          Slurm · {item.name}{item.name === state?.profiles.default && " (default)"}
        </option>)}
      </select>
    </label>
    {base && <label>{scheduled ? "CPUs for this run" : "Thread hint for this run"}
      <input type="number" min={1} max={2147483647} step={1} disabled={pending}
        value={frozen?.cpus ?? override ?? base.cpus} aria-invalid={invalid} onChange={event => {
          setSelected(value);
          setOverride(event.target.value);
          onChange();
        }} />
    </label>}
    {override !== undefined && <button className="secondary-button compact-button" type="button"
      onClick={() => { setOverride(undefined); onChange(); }}>{scheduled ? "Reset CPUs" : "Reset hint"}</button>}
    {scheduled && canConnect && !state && <>
      <label>Operator key
        <input type="password" autoComplete="off" spellCheck={false} disabled={pending}
          value={key} onChange={event => setKey(event.target.value)} />
      </label>
      <button type="button" className="primary-button compact-button" disabled={pending || !/^[0-9a-f]{64}$/.test(key)}
        onClick={() => void connect()}>{pending ? "Connecting…" : "Connect"}</button>
    </>}
    {state && <button type="button" className="secondary-button compact-button" disabled={pending}
      onClick={() => {
        setSelected("!slurm");
        setState(undefined);
        setKey("");
        setOverride(undefined);
        onChange();
      }}>Disconnect</button>}
    <button type="button" className="secondary-button compact-button" disabled={choices.isFetching || pending}
      onClick={() => {
        void choices.refetch();
        if (state) void connect();
      }}>Refresh profiles</button>
    {hint?.backend === "slurm" && <SlurmResources profile={hint} />}
    {choices.isError ? <small role="alert">Compute profiles unavailable. Refresh to retry.</small> :
      !choices.isPending && !allowed && !scheduled && <small role="alert">Local execution disabled.</small>}
    {scheduled && !canConnect && <small role="alert">{editor ? "This editor requires local execution." :
      !secure ? "Use HTTPS or localhost for Slurm." : "Slurm unavailable. Select a local profile if permitted."}</small>}
    {error && <small role="alert">{error}</small>}
    {issue && <small role="alert">{issue}</small>}
    {stale && !scheduled && <small role="alert">Choose an available profile.</small>}
    {invalid && <small role="alert">Enter a positive whole number of threads.</small>}
  </div>;
  return { blocked, controls, hint, identity, scheduled, operatorKey: scheduled && state ? key : undefined };
}
