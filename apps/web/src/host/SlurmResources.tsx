import type { Profile } from "./compute";

export type SlurmProfile = Extract<Profile, { backend: "slurm" }>;

export function SlurmResources({ profile }: { profile: SlurmProfile }) {
  return <div className="slurm-resources">
    <strong>Slurm · {profile.name}</strong>
    <div>{profile.partition} · {profile.account} · {profile.cpus} CPU · {profile.gpus} GPU · {profile.memory_mb} MB · {profile.time_minutes} min</div>
    <details>
      <summary>Environment pack · Cache {profile.cache ? "on" : "off"}</summary>
      <div>SHA-256 · {profile.pack_digest}</div>
    </details>
  </div>;
}
