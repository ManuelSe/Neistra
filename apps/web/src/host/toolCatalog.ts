import { replaceEqualDeep, useQuery } from "@tanstack/react-query";
import type { RoleInput } from "./roleBindings";
import { object, type Data } from "./settingsSchema";

export interface Tool {
  editor?: { id: string; title: string; version: number; sha256: string; fields: string[]; sandbox: string };
  id: string;
  title: string;
  description: string;
  descriptor_fingerprint: string;
  operation: string;
  provider: { distribution: string; version: string };
  workbench_provider?: { status: string; distribution: string | null; version: string | null } | null;
  schema: Data;
  defaults: Data;
  inputs: RoleInput[];
  outputs: RoleInput[];
  groups: Data[];
  settings: Data[];
  input_choices: { id: string; title: string; alternatives: { title: string; fields: string[] }[] }[];
  blockers: { setup: string[]; execution: string[]; results: string[] };
}

export interface Catalog {
  catalog_digest: string | null;
  environment_digest: string | null;
  tools: Tool[];
  diagnostics: string[];
}

export type Target = "local" | "planning" | "allocated";
interface Readiness {
  target: Target;
  status: "ready" | "blocked" | "unknown";
  reason: string | null;
  checks: {
    name: string;
    kind: string;
    versions: string;
    required: boolean;
    required_without_input?: string;
    administrator: boolean;
    remedy: string;
    observed: string | null;
    status: "ready" | "missing" | "incompatible" | "failed" | "timeout" | "unknown";
  }[];
}

export function useCatalog() {
  return useQuery({
    queryKey: ["host-tools"],
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/v1/host/tools", { signal, cache: "no-store" });
      if (!response.ok) throw new Error("Could not discover installed tools. Refresh to retry.");
      return await response.json() as Catalog;
    },
    retry: false,
  });
}

export function useReadiness(tool: Tool | undefined, catalog: Catalog | undefined, target: Target) {
  const digest = catalog?.catalog_digest;
  return useQuery({
    queryKey: ["host-tools", "readiness", catalog?.environment_digest, digest, tool?.id, tool?.descriptor_fingerprint, target],
    enabled: Boolean(tool && digest),
    queryFn: async ({ signal }) => {
      if (!tool || !digest) throw new Error("Choose an installed tool.");
      const response = await fetch("/api/v1/host/readiness", {
        method: "POST", signal, cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tool_id: tool.id, descriptor_fingerprint: tool.descriptor_fingerprint, catalog_digest: digest, target,
        }),
      });
      if (response.status === 409) throw new Error("Installed tools changed. Refresh and review again.");
      if (!response.ok) throw new Error("Target check failed. Retry or ask your administrator.");
      return await response.json() as Readiness;
    },
    retry: false,
  });
}

// Retain only explicitly edited values. Let the selected runtime validate the
// retained overrides against the new contract before any renewed review.
export function compareDraft(previous: Pick<Tool, "schema" | "defaults">, current: Tool, overrides: Data) {
  const properties = object(current.schema.properties);
  const known = new Set([...Object.keys(object(previous.schema.properties)), ...Object.keys(overrides)]);
  const removed = [...known].filter(name => !Object.hasOwn(properties, name));
  const changedDefaults = Object.keys(properties).filter(name => {
    if (!known.has(name)) return false;
    const before = previous.defaults[name];
    return Object.hasOwn(previous.defaults, name) !== Object.hasOwn(current.defaults, name)
      || replaceEqualDeep(before, current.defaults[name]) !== before;
  });
  const retained = Object.fromEntries(Object.entries(overrides).filter(([key]) => Object.hasOwn(properties, key)));
  return { removed, changedDefaults, retained };
}
