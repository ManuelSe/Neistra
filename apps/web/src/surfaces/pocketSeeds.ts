import type { AtomReference, Entry, StructureProjection, SurfaceObject } from "../api/types";

export interface PocketSeed {
  label: string;
  atoms: AtomReference[];
  active: boolean;
}

export function sameSeed(left: readonly AtomReference[], right: readonly AtomReference[]) {
  if (!left.length || left.length !== right.length) return false;
  const ids = new Set(left.map(atom => atom.atom_id));
  return ids.size === left.length && left.every(atom => atom.structure_id === left[0].structure_id)
    && right.every(atom => atom.structure_id === left[0].structure_id && ids.delete(atom.atom_id));
}

export function entryLabel(entry: Entry, entries: readonly Entry[]) {
  return entries.some(other => other.name === entry.name && other.id !== entry.id)
    ? `${entry.name} (#${entries.indexOf(entry) + 1})` : entry.name;
}

export function assignedSeeds(entries: readonly Entry[], projections?: ReadonlyMap<string, StructureProjection> | null) {
  const choices: PocketSeed[] = [];
  for (const entry of entries) {
    if (!entry.visible || !entry.current_artifact_id) continue;
    const assignments = (entry.ligand_assignments ?? [entry.ligand_designation]).filter(item =>
      item.status === "resolved" && item.instance_id && item.source_artifact_id === entry.current_artifact_id && item.atom_ids.length);
    if (!assignments.length) continue;
    const name = entryLabel(entry, entries);
    const available = new Set(entry.atom_ids);
    const structure = projections?.get(entry.id)?.structure;
    const residues = new Map(structure?.residues.map(residue => [residue.id, residue]));
    const atoms = new Map(structure?.atoms.map(atom => [atom.id, atom.residue_id]));
    for (const assignment of assignments) {
      if (!assignment.atom_ids.every(id => available.has(id))) continue;
      const active = assignment.instance_id === entry.ligand_designation.instance_id;
      const first = assignment.atom_ids[0], residue = residues.get(atoms.get(first) ?? -1);
      const location = residue ? `${residue.name} ${residue.author_number ?? residue.id}${residue.insertion_code ?? ""}` : "Ligand";
      choices.push({ label: `${active ? "Active" : "Assigned"} · ${location} · ${name} · atom #${first}`,
        active, atoms: assignment.atom_ids.map(atom_id => ({ structure_id: entry.id, atom_id })) });
    }
  }
  return choices;
}

export function otherSurfaces(entries: readonly Entry[], except?: SurfaceObject) {
  const names = entries.flatMap(entry => entry.visible ? entry.viewer_settings.surface_objects.filter(item =>
    item.id !== except?.id && item.visible && item.appearance.opacity > 0).map(item => item.name) : []);
  return names.length ? `Other surfaces switched on: ${names.slice(0, 2).join(", ")}${names.length > 2 ? ` +${names.length - 2}` : ""}.` : null;
}
