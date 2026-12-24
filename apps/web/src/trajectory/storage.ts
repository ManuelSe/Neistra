import { request, type Mode } from "./pairing";

interface Folder {
  id: string;
  name: string;
  path: string | null;
  available: boolean;
}

interface Defaults {
  topology: Mode;
  segments: Mode;
  infer: boolean;
}

export interface StorageSettings extends Defaults {
  revision: string;
  editable: boolean;
  managed: boolean;
  proof_required: boolean;
  reason: string | null;
  folders: Folder[];
}

interface StorageUpdate extends Defaults {
  revision: string;
  keep: string[];
  add: string[];
  proof?: string;
}

export interface FolderLocation {
  root: string;
  relative: string;
}

interface Listing {
  entries: { name: string; directory: boolean; size: number }[];
  next: number | null;
}

const url = "/api/v1/settings/trajectories";
export const loadStorage = (signal: AbortSignal) =>
  request<StorageSettings>(url, { cache: "no-store", signal });

export const saveStorage = (data: StorageUpdate) =>
  request<StorageSettings>(url, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });

export function browse(location: FolderLocation, kind: "topology" | "segment", offset: number, signal: AbortSignal) {
  const query = new URLSearchParams({ ...location, kind, offset: String(offset) });
  return request<Listing>(url + "/browse?" + query.toString(), { cache: "no-store", signal });
}

export function size(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  const power = Math.min(4, Math.floor(Math.log2(bytes) / 10));
  const value = (bytes / 1024 ** power).toLocaleString(undefined, { maximumFractionDigits: 1 });
  return value + " " + ["B", "KiB", "MiB", "GiB", "TiB"][power];
}
