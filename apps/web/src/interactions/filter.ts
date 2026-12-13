import type { AtomReference } from "../api/types";
import type { ViewerVisibilitySource } from "../viewer/componentVisibility";
import { representationChannel, representationLayers, visibleRepresentationAtomIds } from "../viewer/representationProjection";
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
  if (structure.settings.schema_version !== 3) return ids;
  const hiddenResidues = new Set(structure.settings.selection_hidden_polymer_residues);
  const zeroAtoms = new Set<number>();
  for (const assignment of structure.settings.selection_channel_opacities) {
    if (assignment.opacity !== 0) continue;
    const targets = assignment.channel === "atomic" ? zeroAtoms : hiddenResidues;
    for (const target of assignment.target_ids) targets.add(target);
  }
  if (hiddenResidues.size || zeroAtoms.size) {
    const polymerResidues = new Set(structure.normalized.residues.filter(residue => residue.component_type === "polymer").map(residue => residue.id));
    const residueByAtom = new Map(structure.normalized.atoms.map(atom => [atom.id, atom.residue_id]));
    const shown = new Set<number>();
    for (const layer of representationLayers(structure, isolated, nonpolar)) {
      const channel = representationChannel(layer.style);
      if (channel === "independent" || layer.opacity === 0) continue;
      for (const id of layer.atomIds) {
        if (channel === "atomic" || polymerResidues.has(residueByAtom.get(id) ?? -1)) shown.add(id);
      }
    }
    for (const atom of structure.normalized.atoms) {
      if ((zeroAtoms.has(atom.id) || hiddenResidues.has(atom.residue_id ?? -1)) && !shown.has(atom.id)) ids.delete(atom.id);
    }
  }
  return ids;
}

export function filterInteractions(records: InteractionRecord[], choices: InteractionChoices, structures: readonly ViewerVisibilitySource[], isolation: AtomReference[] | null, nativeNonpolar?: ReadonlyMap<string, ReadonlySet<number>>): InteractionRecord[] {
  const visible = new Map(structures.map(structure => [
    structure.entryId, interactionVisibleAtomIds(structure, isolation, nativeNonpolar?.get(structure.entryId)),
  ]));
  return records.filter(record => choices.types.includes(record.kind) && choices[record.scope] && record.participants.every(group => group.every(ref => visible.get(ref.structure_id)?.has(ref.atom_id))));
}
