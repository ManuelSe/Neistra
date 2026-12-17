import type { AtomReference, Entry, Project, Selection } from "../api/types";
import { canonicalSelection } from "./selection";

function unavailable(): never { throw new Error("Current entry membership is unavailable, ambiguous or changed. Reload the project and select the entries again."); }
const validIdentity = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

/** Whole-entry operands use canonical membership; coordinates and display state are irrelevant. */
export function canonicalEntrySelection(
  project: Project,
  requested: readonly Pick<Entry, "id" | "current_artifact_id">[],
): Selection {
  const entries = new Map<string, Entry>();
  for (const entry of project.entries) {
    if (!validIdentity(entry.id) || entries.has(entry.id)) unavailable();
    entries.set(entry.id, entry);
  }
  const selected = new Set<string>(), atoms: AtomReference[] = [];
  for (const row of requested) {
    if (!validIdentity(row.id) || selected.has(row.id)) unavailable();
    selected.add(row.id);
    const entry = entries.get(row.id);
    if (!entry?.visible || entry.current_artifact_id !== row.current_artifact_id
      || (entry.current_artifact_id !== null && !validIdentity(entry.current_artifact_id))
      || !Array.isArray(entry.atom_ids) || !Number.isSafeInteger(entry.atom_count)
      || entry.atom_count !== entry.atom_ids.length
      || (entry.atom_ids.length > 0 && entry.current_artifact_id === null)) unavailable();
    const membership = new Set<number>();
    for (const atomId of entry.atom_ids) {
      if (!Number.isSafeInteger(atomId) || membership.has(atomId)) unavailable();
      membership.add(atomId); atoms.push({ structure_id: entry.id, atom_id: atomId });
    }
  }
  return canonicalSelection(atoms, "structure", "project");
}
