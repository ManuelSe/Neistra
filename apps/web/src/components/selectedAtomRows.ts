import type {
  AtomReference, Entry, MolecularAtom, MolecularChain, MolecularResidue,
  NormalizedStructure, Selection,
} from "../api/types";
import { structureHasMissingCoordinates } from "../structures/inspectionIndex";

function firstById<T extends { id: string | number }>(records: readonly T[]): Map<T["id"], T> {
  const index = new Map<T["id"], T>();
  for (const record of records) if (!index.has(record.id)) index.set(record.id, record);
  return index;
}

export const currentEntryIndex = (entries: readonly Entry[]): ReadonlyMap<string, Entry> => firstById(entries);

interface MolecularIndex {
  atoms: ReadonlyMap<number, MolecularAtom>;
  residues: ReadonlyMap<number, MolecularResidue>;
  chains: ReadonlyMap<number, MolecularChain>;
  missingCoordinates: boolean;
}

export interface SelectedAtomRow {
  reference: AtomReference;
  entry: Entry;
  atom: MolecularAtom;
  residue: MolecularResidue | undefined;
  chain: MolecularChain | undefined;
  missingCoordinates: boolean;
}

/** Sources are the caller's complete, current-artifact qualified projections. */
export function selectedAtomRows(
  selection: Selection,
  entries: ReadonlyMap<string, Entry>,
  structures: ReadonlyMap<string, NormalizedStructure>,
): SelectedAtomRow[] {
  // One synchronous derivation only: no cross-render molecular cache lifetime.
  const indexes = new Map<NormalizedStructure, MolecularIndex>();
  const rows: SelectedAtomRow[] = [];
  for (const reference of selection.atoms) {
    const entry = entries.get(reference.structure_id);
    const structure = structures.get(reference.structure_id);
    if (!entry || !structure) continue;
    let index = indexes.get(structure);
    if (!index) {
      index = { atoms: firstById(structure.atoms), residues: firstById(structure.residues),
        chains: firstById(structure.chains), missingCoordinates: structureHasMissingCoordinates(structure) };
      indexes.set(structure, index);
    }
    const atom = index.atoms.get(reference.atom_id);
    if (!atom) continue;
    const residue = atom.residue_id === null ? undefined : index.residues.get(atom.residue_id);
    const chain = residue ? index.chains.get(residue.chain_id) : undefined;
    rows.push({ reference, entry, atom, residue, chain, missingCoordinates: index.missingCoordinates });
  }
  return rows;
}
