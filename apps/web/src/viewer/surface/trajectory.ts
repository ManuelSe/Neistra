import type { SurfaceObject } from "../../api/types";
import { structureInspectionIndex } from "../../structures/inspectionIndex";
import type { ResolvedPocket, ViewerStructure } from "../MolecularViewer";

export interface SurfaceFrame {
  artifactId: string;
  xyz: Float32Array;
}

export function movingSurfaceSources(structures: readonly ViewerStructure[], entryId: string, surface: SurfaceObject) {
  const ids = new Set([entryId]);
  if (surface.source.kind === "pocket") {
    for (const ref of surface.source.seed_atom_references) ids.add(ref.structure_id);
  }
  return structures.filter(source => source.trajectory && ids.has(source.entryId));
}

/** Copy seed points from the same installed samples as the rendered receptor. */
export function displayedPocket(pocket: ResolvedPocket, sources: readonly ViewerStructure[],
  frames: ReadonlyMap<string, SurfaceFrame>): ResolvedPocket {
  const byEntry = new Map(sources.map(source => [source.entryId, source]));
  const seeds: ResolvedPocket["seeds"] = [];
  for (const seed of pocket.seeds) {
    const reference = seed.reference;
    const source = byEntry.get(reference.structure_id);
    if (!source) {
      seeds.push(seed);
      continue;
    }
    const frame = frames.get(source.entryId);
    const atom = structureInspectionIndex(source.normalized).atoms.get(reference.atom_id);
    const i = atom && atom.source_index * 3;
    if (!frame || frame.artifactId !== source.artifactId || i === undefined ||
      !Number.isSafeInteger(i) || i < 0 || i + 2 >= frame.xyz.length) {
      return { ...pocket, seeds: [], unavailable: "Pocket seed coordinates are unavailable for this frame." };
    }
    const { xyz } = frame;
    seeds.push({ reference, coordinates: [xyz[i], xyz[i + 1], xyz[i + 2]] });
  }
  return { ...pocket, seeds };
}
