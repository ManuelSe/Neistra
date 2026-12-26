interface Base {
  name: string;
  cpus: number;
}

export type Profile = Base & ({ backend: "local" } | {
  backend: "slurm";
  partition: string;
  account: string;
  pack_digest: string;
  nodes: number;
  tasks: number;
  gpus: number;
  memory_mb: number;
  time_minutes: number;
  distribution: "block" | "cyclic";
  qos: string | null;
  constraint: string | null;
  cache: boolean;
});

export interface ProfileState {
  revision: number;
  profiles: Profile[];
  default: string | null;
}

interface Pack {
  digest: string;
  environment_digest: string;
  size_bytes: number;
  source: "managed" | "administrator";
  pins: number;
  issue: string | null;
}

export interface ComputeState {
  profiles: ProfileState;
  site: {
    partitions: string[];
    accounts: string[];
    qos: string[];
    constraints: string[];
    allow_builds: boolean;
    allow_local: boolean;
    sources: string[];
    issue: string | null;
  } | null;
  environment_digest: string | null;
  packs: Pack[];
  progress: string | null;
  error: string | null;
}

export type Command =
  | { path: "state" }
  | { path: "profiles"; body: ProfileState }
  | { path: "packs/create"; body: { environment_digest: string } }
  | { path: "packs/register"; body: { environment_digest: string; source: string } }
  | { path: "packs/retire"; body: { digest: string } };

export class ComputeError extends Error {}

// Keep management credentials in the open dialog, outside the shared request cache.
export async function send(key: string, command: Command, signal: AbortSignal) {
  if (window.isSecureContext === false)
    throw new ComputeError("Use HTTPS or localhost to manage compute profiles.");
  const response = await fetch("/api/v1/compute/" + command.path, {
    method: "POST", mode: "same-origin", cache: "no-store", redirect: "error", signal,
    headers: { "Content-Type": "application/json", "X-Neistra-Management": key },
    body: JSON.stringify(command.path === "state" ? {} : command.body),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { detail?: { message?: string } } | null;
    const message = error?.detail?.message;
    throw new ComputeError(typeof message === "string" ? message.replaceAll(key, "••••") :
      response.status === 403 ? "Check that your key has schedule permission." :
        "Request rejected. Check your settings and refresh.");
  }
  if (command.path === "state") return { state: await response.json() as ComputeState };
  if (command.path === "profiles") return { profiles: await response.json() as ProfileState };
  return {};
}

export function profileFromForm(form: HTMLFormElement): Profile {
  const data = new FormData(form);
  const text = (key: string) => {
    const value = data.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const base = { name: text("name"), cpus: Number(text("cpus")) };
  if (text("backend") === "local") return { ...base, backend: "local" };
  return {
    ...base, backend: "slurm", partition: text("partition"), account: text("account"),
    pack_digest: text("pack_digest"), nodes: Number(text("nodes")), tasks: Number(text("tasks")),
    gpus: Number(text("gpus")), memory_mb: Number(text("memory_mb")), time_minutes: Number(text("time_minutes")),
    distribution: text("distribution") === "cyclic" ? "cyclic" : "block",
    qos: text("qos") || null, constraint: text("constraint") || null, cache: data.has("cache"),
  };
}
