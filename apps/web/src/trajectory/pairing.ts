import type { Evidence, mappedReferences } from "./connectivityOptions";
import type { Project, TrajectoryDescriptor, TrajectorySource } from "../api/types";

export const roles = ["topology", "segment"] as const;
export type SegmentRole = "segment" | `segment${number}`;
export type Role = "topology" | SegmentRole;
export const maxSegments = 1024;
export function segmentRole(index: number): SegmentRole {
  return index === 0 ? "segment" : `segment${index + 1}`;
}
export const titles = { topology: "Topology", segment: "Trajectory" };
export const formats = { topology: ".pdb,.prmtop", segment: ".xtc,.dcd" };
export type Mode = "copy" | "link";
export interface FolderFile {
  root: string;
  relative: string;
  size: number;
  mode: Mode;
}
export type Input = { mode: "copy"; file?: File } | FolderFile;
export type Choices = Partial<Record<Role, Input>>;

export function pairFiles(files: File[]) {
  const segments: SegmentRole[] = [];
  const inputs: Choices = {};
  const errors = [];
  let matches = 0;
  for (const role of roles) {
    const found = files.filter(file => formats[role].split(",").some(ext => file.name.toLowerCase().endsWith(ext)));
    matches += found.length;
    if (role === "segment" && found.length <= maxSegments) {
      found.forEach((file, index) => {
        const key = segmentRole(index);
        segments.push(key);
        inputs[key] = { mode: "copy", file };
      });
      continue;
    }
    if (found.length === 1) inputs[role] = { mode: "copy", file: found[0] };
    if (found.length > 1) {
      inputs[role] = { mode: "copy" };
      errors.push(role === "segment" ? `Choose up to ${maxSegments} segments.` : `Choose one ${titles[role].toLowerCase()} file.`);
    }
  }
  if (matches < files.length) errors.push("Only PDB, PRMTOP, XTC and DCD files can be paired.");
  return { segments, inputs, error: errors.join(" ") };
}

export interface Draft {
  id: string;
  link_available: boolean;
  sources: Partial<Record<Role, TrajectorySource>>;
  preview: TrajectoryDescriptor | null;
  connectivity?: Evidence | null;
  done: number;
  total: number;
}

export async function request<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { detail?: { message?: string } } | null;
    throw new Error(error?.detail?.message ?? "File operation failed. Check the connection and retry.");
  }
  return await response.json() as T;
}

const post = (data?: unknown): RequestInit => ({
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
});

/** The initial request must finish so even a late-created draft can be discarded. */
export class Pairing {
  private url = "";
  private readonly controller = new AbortController();
  private committing = false;
  private published = false;
  get closed() { return this.controller.signal.aborted; }

  async start(projectId: string, revision: number, entryId?: string) {
    const root = `/api/v1/projects/${projectId}/trajectories/drafts`;
    const draft = await request<Draft>(root, post({ expected_revision: revision, entry_id: entryId }));
    this.url = root + "/" + draft.id;
    if (this.closed) this.close();
    return draft;
  }

  close() {
    this.controller.abort();
    if (this.url && !this.committing && !this.published) {
      void fetch(this.url, { method: "DELETE", keepalive: true }).catch(() => undefined);
      this.url = "";
    }
  }

  private run(path: string, options: RequestInit) {
    return request<Draft>(this.url + path, { ...options, signal: this.controller.signal });
  }

  status() { return this.run("", { cache: "no-store" }); }
  validate(segments: SegmentRole[], connectivity?: { infer: boolean; references: ReturnType<typeof mappedReferences> }) {
    return this.run("/validate", post({ segments, connectivity }));
  }
  replace(role: Role, input: Input) {
    if ("root" in input) {
      const { root, relative, mode } = input;
      return this.run("/link/" + role, post({ root, relative, mode }));
    }
    if (!input.file) throw Error("Choose a file.");
    return this.run(`/copy/${role}?name=${encodeURIComponent(input.file.name)}`, { method: "PUT", body: input.file });
  }

  async commit(confirmed: boolean) {
    this.committing = true;
    try {
      const project = await request<Project>(this.url + "/commit", post({ confirm_order: confirmed }));
      this.published = true;
      return project;
    } finally {
      this.committing = false;
      if (this.closed) this.close();
    }
  }
}
