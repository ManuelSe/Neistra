import type { AtomReference, Entry, StructureProjection, SurfaceObject, SurfaceSource } from "../api/types";
import { componentAtomIds } from "./components";

/** Equal numeric IDs in a separate seed entry must never trim the receptor. */
export function receptorIds(entryId: string, source: SurfaceSource, proteinIds: number[]): number[] {
  const ids = new Set(proteinIds);
  if (source.kind === "pocket" && source.profile === "pocket-v2") {
    for (const seed of source.seed_atom_references) {
      if (seed.structure_id === entryId) ids.delete(seed.atom_id);
    }
  }
  return [...ids].sort((a, b) => a - b);
}

/** Canonical scientific source, independent of disposable viewer visibility. */
export function surfaceSourceAtoms(entry: Entry, surface: SurfaceObject, projection?: StructureProjection): AtomReference[] | null {
  const ids = surface.source.kind === "entry" ? entry.atom_ids
    : surface.source.kind === "fragment" ? surface.source.atom_ids
      : projection ? projection.hierarchy.components.filter(component => component.category === "protein")
        .flatMap(component => componentAtomIds(projection.structure, component)) : null;
  return ids && receptorIds(entry.id, surface.source, ids).map(atom_id => ({ structure_id: entry.id, atom_id }));
}

export function capturedFragmentSource(entry: Entry, atoms: AtomReference[]): SurfaceSource {
  if (!atoms.length || atoms.some(atom => atom.structure_id !== entry.id)) {
    throw new Error("Select a nonempty fragment belonging only to this entry.");
  }
  const valid = new Set(entry.atom_ids);
  if (atoms.some(atom => !valid.has(atom.atom_id))) throw new Error("The selected source contains unavailable atoms.");
  return { kind: "fragment", profile: "molecular-v1", atom_ids: [...new Set(atoms.map(atom => atom.atom_id))].sort((a, b) => a - b) };
}
