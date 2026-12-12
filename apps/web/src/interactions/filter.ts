import type { AtomReference } from "../api/types";
import type { ViewerVisibilitySource } from "../viewer/componentVisibility";
import { visibleRepresentationAtomIds } from "../viewer/representationProjection";
import { atomicRepresentationStyles } from "../viewer/settings";
import type { InteractionChoices, InteractionRecord } from "./types";

export function interactionVisibleAtomIds(structure: ViewerVisibilitySource, isolation: AtomReference[] | null, nativeNonpolar?: ReadonlySet<number>): Set<number> {
  const isolated = isolation === null ? null : new Set(isolation.filter(ref => ref.structure_id === structure.entryId).map(ref => ref.atom_id));
  const atoms = new Map(structure.normalized.atoms.map(atom => [atom.id, atom]));
  const nonpolar = nativeNonpolar ?? new Set(structure.normalized.bonds.flatMap(bond => {
    const a = atoms.get(bond.atom_1_id), b = atoms.get(bond.atom_2_id);
    return a?.element === "H" && b?.element === "C" ? [a.id] : b?.element === "H" && a?.element === "C" ? [b.id] : [];
  }));
  const ids = visibleRepresentationAtomIds(structure, isolated, nonpolar);
  // Atom-detail masks apply where an atomic representation is responsible.
  for (const id of structure.settings.selection_hidden_atoms) {
    if (structure.settings.representations.some(rep => atomicRepresentationStyles.some(style => style === rep.style)) || structure.settings.selection_representations.some(rep => atomicRepresentationStyles.includes(rep.style) && rep.atom_ids.includes(id))) ids.delete(id);
  }
  return ids;
}

export function filterInteractions(records: InteractionRecord[], choices: InteractionChoices, structures: readonly ViewerVisibilitySource[], isolation: AtomReference[] | null, nativeNonpolar?: ReadonlyMap<string, ReadonlySet<number>>): InteractionRecord[] {
  const visible = new Map(structures.map(structure => [
    structure.entryId, interactionVisibleAtomIds(structure, isolation, nativeNonpolar?.get(structure.entryId)),
  ]));
  return records.filter(record => choices.types.includes(record.kind) && choices[record.scope] && record.participants.every(group => group.every(ref => visible.get(ref.structure_id)?.has(ref.atom_id))));
}
