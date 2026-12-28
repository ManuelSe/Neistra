import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ProfileState } from "./compute";
import "./runCompute.css";

interface Choices {
  profiles: ProfileState;
  allow_local: boolean;
  allow_slurm: false;
  unavailable_default?: boolean;
}

export type LocalHint = { name: string; backend: "local"; cpus: number };

export function useRunCompute(onChange: () => void, frozen?: LocalHint | null) {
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
  const registry = choices.data?.profiles;
  const profiles = registry?.profiles.filter(profile => profile.backend === "local") ?? [];
  const preferred = profiles.find(profile => profile.name === registry?.default);
  const unavailable = frozen === undefined && selected === undefined && choices.data?.unavailable_default;
  const name = frozen !== undefined ? frozen?.name ?? "" : unavailable ? "!slurm" : selected ?? preferred?.name ?? "";
  const profile = frozen ?? profiles.find(item => item.name === name);
  const cpus = Number(frozen?.cpus ?? override ?? profile?.cpus);
  const invalid = !!profile && (!Number.isSafeInteger(cpus) || cpus < 1 || cpus > 2147483647);
  const hint: LocalHint | undefined = profile && !invalid ? { name, backend: "local", cpus } : undefined;
  const allowed = choices.data?.allow_local === true;
  const stale = !!name && !profile;
  const blocked = choices.isFetching || choices.isError || !allowed || stale || invalid;
  const identity = JSON.stringify([registry?.revision, hint]);
  const controls = <div className="run-compute">
    <label>Compute profile
      <select value={name} disabled={!allowed} onChange={event => {
        setSelected(event.target.value);
        setOverride(undefined);
        onChange();
      }}>
        <option value="">Local · Runtime defaults</option>
        {stale && !unavailable && <option disabled value={name}>{name} · Unavailable</option>}
        {frozen && !profiles.some(item => item.name === name) && <option value={name}>{name} · Saved snapshot</option>}
        {profiles.map(item => <option key={item.name} value={item.name}>
          {item.name}{item === preferred && " (default)"}
        </option>)}
        <option disabled value="!slurm">Slurm · Dispatch unavailable</option>
      </select>
    </label>
    {profile && <label>Thread hint for this run
      <input type="number" min={1} max={2147483647} step={1} disabled={!allowed}
        value={frozen?.cpus ?? override ?? profile.cpus} aria-invalid={invalid} onChange={event => {
          setSelected(profile.name);
          setOverride(event.target.value);
          onChange();
        }} />
    </label>}
    {override !== undefined && <button className="secondary-button compact-button" type="button"
      onClick={() => { setOverride(undefined); onChange(); }}>Reset hint</button>}
    <button type="button" className="secondary-button compact-button" disabled={choices.isFetching}
      onClick={() => void choices.refetch()}>Refresh profiles</button>
    {choices.isError ? <small role="alert">Compute profiles unavailable. Refresh to retry.</small> :
      !choices.isPending && !allowed && <small role="alert">Local execution disabled. Slurm dispatch unavailable.</small>}
    {stale && <small role="alert">Choose an available local profile or runtime defaults.</small>}
    {invalid && <small role="alert">Enter a positive whole number of threads.</small>}
  </div>;
  return { blocked, controls, hint, identity };
}
