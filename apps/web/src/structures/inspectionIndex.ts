import type { MolecularAtom, MolecularResidue, NormalizedStructure } from "../api/types";

interface StructureInspectionIndex {
  atoms: ReadonlyMap<number, MolecularAtom>;
  residues: ReadonlyMap<number, MolecularResidue>;
  chains: ReadonlyMap<number, NormalizedStructure["chains"][number]>;
  missingCoordinates: boolean;
  residueCountsAvailable: boolean;
  chainCountsAvailable: boolean;
  residueAtomCounts: ReadonlyMap<number, number>;
  chainResidueCounts: ReadonlyMap<number, number>;
  chainAtomCounts: ReadonlyMap<number, number>;
}

const indexes = new WeakMap<NormalizedStructure, StructureInspectionIndex>();

export function structureHasMissingCoordinates(structure: NormalizedStructure): boolean {
  const source = (structure as NormalizedStructure & {
    source?: { facts?: Readonly<Record<string, unknown>> };
  }).source;
  return source?.facts?.missing_coordinates === true
    || structure.warnings.some(warning => warning.code === "missing_coordinates");
}

/** Immutable normalized payloads share one cold index across inspection and measurements. */
export function structureInspectionIndex(structure: NormalizedStructure): StructureInspectionIndex {
  const cached = indexes.get(structure);
  if (cached) return cached;
  const atomRecords = structure.atoms, residueRecords = structure.residues, chainRecords = structure.chains;
  const atoms = new Map(atomRecords.map(atom => [atom.id, atom]));
  const residues = new Map(residueRecords.map(residue => [residue.id, residue]));
  const chains = new Map(chainRecords.map(chain => [chain.id, chain]));
  const residueCountsAvailable = atoms.size === atomRecords.length && residues.size === residueRecords.length;
  const chainCountsAvailable = residueCountsAvailable && chains.size === chainRecords.length
    && atomRecords.every(atom => atom.residue_id === null || residues.has(atom.residue_id))
    && residueRecords.every(residue => chains.has(residue.chain_id));
  const residueAtomCounts = new Map<number, number>();
  const chainResidueCounts = new Map<number, number>();
  const chainAtomCounts = new Map<number, number>();
  for (const residue of residues.values()) {
    chainResidueCounts.set(residue.chain_id, (chainResidueCounts.get(residue.chain_id) ?? 0) + 1);
  }
  for (const atom of atoms.values()) {
    if (atom.residue_id === null) continue;
    const residue = residues.get(atom.residue_id);
    if (!residue) continue;
    residueAtomCounts.set(residue.id, (residueAtomCounts.get(residue.id) ?? 0) + 1);
    chainAtomCounts.set(residue.chain_id, (chainAtomCounts.get(residue.chain_id) ?? 0) + 1);
  }
  const index: StructureInspectionIndex = {
    atoms, residues, chains, residueCountsAvailable, chainCountsAvailable,
    residueAtomCounts, chainResidueCounts, chainAtomCounts,
    missingCoordinates: structureHasMissingCoordinates(structure),
  };
  indexes.set(structure, index);
  return index;
}
