export interface LockedPackage {
  package_id: string;
  kind: "core" | "plugin" | "engine" | "gui" | "dependency";
  version: string;
  size: number;
  python_min: string;
  python_max: string;
  qualification: "tested" | "unknown";
  requires: string[];
  conflicts: string[];
}

export interface EnvironmentProfile {
  id: string;
  title: string;
  package_ids: string[];
  tested_python: string[];
}

export interface EnvironmentVersion {
  digest: string;
  external: boolean;
  platform?: string;
  python?: string;
  engines?: Pick<LockedPackage, "package_id" | "version" | "qualification">[];
  package_ids: string[];
}

export interface Operation {
  stage: "idle" | "installing" | "repairing" | "restoring" | "removing" | "completed" | "failed";
  error: string | null;
}

export interface EnvironmentState {
  catalog: { catalog_sha256: string; platform: string; packages: LockedPackage[]; profiles?: EnvironmentProfile[] };
  platform: string;
  python: string;
  active: string | null;
  versions: EnvironmentVersion[];
  operation: Operation;
}

export interface PackageSelection {
  catalog_sha256: string;
  package_ids: string[];
}

export type Change =
  | { action: "install"; selection: PackageSelection; packages: LockedPackage[] }
  | { action: "repair" | "rollback" | "remove"; version: EnvironmentVersion };

export class ManagementError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

// Keep management credentials out of project requests, caches and redirect chains.
async function post<T>(key: string, action: Change["action"] | "preview" | "state",
  body: PackageSelection | { digest: string } | Record<string, never>, signal: AbortSignal): Promise<T> {
  if (window.isSecureContext === false) {
    throw new ManagementError("Use HTTPS or open Neistra on localhost to manage plugins.", 403);
  }
  const response = await fetch(`/api/v1/environments/${action}`, {
    method: "POST", mode: "same-origin", redirect: "error", cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Neistra-Management": key },
    body: JSON.stringify(body), signal,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { detail?: { message?: string } } | null;
    const message = error?.detail?.message;
    throw new ManagementError(typeof message === "string" ? message.replaceAll(key, "••••")
      : "Management unavailable. Check the instance policy with your operator.", response.status);
  }
  return await response.json() as T;
}

export const environmentApi = {
  state: (key: string, signal: AbortSignal) =>
    post<EnvironmentState>(key, "state", {}, signal),
  preview: (key: string, selection: PackageSelection, signal: AbortSignal) =>
    post<{ packages: LockedPackage[] }>(key, "preview", selection, signal),
  apply: (key: string, change: Change, signal: AbortSignal) =>
    post<Operation>(key, change.action, change.action === "install" ? change.selection :
      { digest: change.version.digest }, signal),
};
