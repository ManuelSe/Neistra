import type { Selection } from "../api/types";
import type { SequenceRow } from "../components/ProteinSequence";
import { canonicalSelection } from "../selection/selection";
import type { SequenceFocus } from "../store/sequenceNavigation";

interface Target extends SequenceFocus {
  entry: string;
  rank: number;
  group?: string | null;
  atoms: number[];
}

// Build once for the visible projection. Selection and camera changes do not
// require walking all atoms again, even when the selected residue is offscreen.
export function selectionIndex(rows: SequenceRow[]) {
  const entries = new Map<string, Map<number, Target>>();
  const partners = new Map<string, Target[]>();
  let rank = 0;
  for (const row of rows) {
    if (!row.current) continue;
    const atoms = entries.get(row.entryId) ?? new Map<number, Target>();
    entries.set(row.entryId, atoms);
    row.residues.forEach(({ id }, i) => {
      const target: Target = { entry: row.entryId, rowKey: row.key, residueId: id, rank: rank++,
        group: row.alignment?.groups[i], atoms: row.residueAtoms.get(id) ?? [] };
      for (const atom of target.atoms) atoms.set(atom, target);
      if (target.group) {
        const group = partners.get(target.group) ?? [];
        group.push(target);
        partners.set(target.group, group);
      }
    });
  }
  return { entries, partners };
}

export function selectedResidues(index: ReturnType<typeof selectionIndex>, selection: Selection) {
  const sources = new Set<Target>();
  let start: Target | undefined;
  for (const atom of selection.atoms) {
    const target = index.entries.get(atom.structure_id)?.get(atom.atom_id);
    if (!target) continue;
    sources.add(target);
    if (!start || target.rank < start.rank) start = target;
  }
  const first = start && { rowKey: start.rowKey, residueId: start.residueId };
  let skipped = 0;
  const groups = new Set<string>();
  for (const source of sources) {
    if (source.group) groups.add(source.group);
    else skipped++;
  }
  // A partial source pick stays partial. Extend only to other residues.
  const targets = [...groups].flatMap(key => index.partners.get(key) ?? []).filter(target => !sources.has(target));
  return { first, skipped, available: targets.length > 0,
    operand: () => canonicalSelection(targets.flatMap(target =>
      target.atoms.map(atom_id => ({ structure_id: target.entry, atom_id }))), "residue", "sequence") };
}
