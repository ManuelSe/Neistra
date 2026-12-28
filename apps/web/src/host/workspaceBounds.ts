import type { Entry, StructureProjection } from "../api/types";
import { snapshot } from "./roleBindings";

export function bounds(entry: Entry, projection: StructureProjection, padding: number) {
  const source = snapshot(entry);
  const { atoms, warnings } = projection.structure;
  if (!source || projection.projection_state || source.entry_id !== projection.entry_id
    || source.artifact_id !== projection.artifact_id || !atoms.length || atoms.length !== entry.atom_count
    || warnings.some(w => w.code === "missing_coordinates" || w.blocking)
    || !Number.isFinite(padding) || padding < 0) return null;
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  let alternate = false;
  for (const atom of atoms) {
    if (atom.alternate_location) alternate = true;
    for (let i = 0; i < 3; i++) {
      const value = atom.coordinates[i];
      if (!Number.isFinite(value)) return null;
      low[i] = Math.min(low[i], value);
      high[i] = Math.max(high[i], value);
    }
  }
  const center = low.map((v, i) => (high[i] + v) / 2);
  const lengths = low.map((v, i) => high[i] - v + 2 * padding);
  if (!center.every(Number.isFinite) || lengths.some(v => !Number.isFinite(v) || v <= 0)) return null;
  return { center, lengths, alternate };
}
