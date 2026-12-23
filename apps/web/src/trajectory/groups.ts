import type { NormalizedStructure } from "../api/types";

export const groups = [
  ["protein", "protein", "Protein"], ["ligand", "ligands", "Ligands"],
  ["nucleic", "nucleic", "Nucleic acids"], ["lipid", "lipids", "Lipids"],
  ["water", "solvent", "Water"], ["ion", "ions", "Ions"],
] as const;

type Group = typeof groups[number][1];
type Membership = Map<Group, number[]>;
const cache = new WeakMap<NormalizedStructure, Membership | null>();

// Only trust a complete, disjoint partition. Fall back to ordinary hierarchy
// controls for unrecognized metadata in restored documents.
export function groupAtoms(structure: NormalizedStructure): Membership | null {
  if (cache.has(structure)) return cache.get(structure)!;
  cache.set(structure, null);
  const value = structure.metadata?.trajectory_groups;
  if (!value || typeof value !== "object") return null;
  const members: Membership = new Map();
  const residues = new Map<number, number[]>();
  for (const [name, key] of groups) {
    const ids = (value as Record<string, unknown>)[name];
    if (!Array.isArray(ids)) return null;
    const atoms: number[] = [];
    members.set(key, atoms);
    for (const id of ids as unknown[]) {
      if (typeof id !== "number" || !Number.isSafeInteger(id) || residues.has(id)) return null;
      residues.set(id, atoms);
    }
  }
  for (const atom of structure.atoms) {
    const atoms = atom.residue_id === null ? undefined : residues.get(atom.residue_id);
    if (!atoms) return null;
    atoms.push(atom.id);
  }
  cache.set(structure, members);
  return members;
}
