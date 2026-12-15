import type { Entry, StructureProjection } from "../api/types";
import { surfaceKey } from "../viewer/surface/protocol";
import type { ResolvedPocket } from "../viewer/MolecularViewer";

export interface PocketProjection {
  data?: StructureProjection;
  current: boolean;
  failed?: boolean;
}

/** Only included entries may supply seed coordinates, even when a projection remains cached. */
export function resolvePocketInputs(
  entries: Entry[], projections: ReadonlyMap<string, PocketProjection>,
): Map<string, ResolvedPocket> {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const atomMaps = new Map<string, Map<number, [number, number, number]>>();
  const result = new Map<string, ResolvedPocket>();
  for (const owner of entries) {
    if (!owner.visible) continue;
    for (const surface of owner.viewer_settings.surface_objects) {
      const definition = surface.source;
      if (definition.kind !== "pocket" || !surface.visible || surface.appearance.opacity <= 0) continue;
      const sources = [...new Set([owner.id, ...definition.seed_atom_references.map((seed) => seed.structure_id)])].sort();
      let unavailable: string | undefined;
      const seeds: ResolvedPocket["seeds"] = [];
      const dependencyKey = JSON.stringify([definition, sources.map(id => {
        const entry = byId.get(id);
        if (!entry?.visible) {
          unavailable = entry ? `Include ${entry.name} to restore this pocket.` : "A captured seed entry is unavailable.";
          return [id, unavailable];
        }
        const snapshot = projections.get(id);
        if (snapshot?.failed) unavailable ??= "Pocket inputs could not load. Retry loading the structure.";
        else if (!snapshot?.current || !snapshot.data) unavailable ??= "Loading current pocket inputs…";
        return [id, entry.current_artifact_id, snapshot?.current ?? false, snapshot?.failed ?? false];
      })]);
      if (!unavailable) {
        for (const reference of definition.seed_atom_references) {
          let coordinates = atomMaps.get(reference.structure_id);
          if (!coordinates) {
            coordinates = new Map(projections.get(reference.structure_id)!.data!.structure.atoms
              .map((atom) => [atom.id, atom.coordinates]));
            atomMaps.set(reference.structure_id, coordinates);
          }
          const point = coordinates.get(reference.atom_id);
          if (!point) { unavailable = "A captured seed atom is unavailable."; break; }
          seeds.push({ reference, coordinates: [...point] });
        }
      }
      result.set(surfaceKey(owner.id, "pocket", surface.id), { radius: definition.radius, seeds: unavailable ? [] : seeds, dependencyKey, unavailable });
    }
  }
  return result;
}
