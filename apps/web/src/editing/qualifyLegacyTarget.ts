import type { LigandEdit, Project, ProteinEdit, StructureProjection } from "../api/types";
import { structureInspectionIndex } from "../structures/inspectionIndex";
import { isCompleteProjection } from "../structures/query";
import { ELEMENTS } from "./elements";
import { AMINO_ACIDS } from "./residues";

function requireTarget(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function indexById<T extends { id: number }>(records: readonly T[], label: string): ReadonlyMap<number, T> {
  const index = new Map<number, T>();
  for (const record of records) {
    requireTarget(Number.isSafeInteger(record.id) && !index.has(record.id), `The current ${label} identities are invalid or ambiguous.`);
    index.set(record.id, record);
  }
  return index;
}

/** Qualifies exact form operands and available source facts before service validation. */
export function assertLegacyTarget(
  project: Project,
  entryId: string,
  projection: StructureProjection | undefined,
  edit: LigandEdit | ProteinEdit,
): void {
  const matches = project.entries.filter(entry => entry.id === entryId);
  requireTarget(matches.length === 1, "Choose one current molecular entry before editing.");
  const entry = matches[0];
  requireTarget(!entry.locked, "Unlock the target before editing it.");
  requireTarget(isCompleteProjection(projection, entryId, entry.current_artifact_id), "Load the complete current target before editing.");
  const protein = edit.operation.startsWith("protein.");
  requireTarget(protein ? entry.structure_type === "protein" || entry.structure_type === "complex" : entry.structure_type === "ligand",
    "The entry does not support this editing tool.");

  const structure = projection.structure;
  const atoms = indexById(structure.atoms, "atom");
  const residues = indexById(structure.residues, "residue");
  const chains = indexById(structure.chains, "chain");
  const bonds = indexById(structure.bonds, "bond");
  const canonicalAtoms = new Set(entry.atom_ids);
  requireTarget(canonicalAtoms.size === entry.atom_ids.length && canonicalAtoms.size === atoms.size
    && [...canonicalAtoms].every(id => Number.isSafeInteger(id) && atoms.has(id)),
  "The complete target does not match the current entry atom identities.");

  const atom = (id: number) => {
    requireTarget(Number.isSafeInteger(id) && canonicalAtoms.has(id) && atoms.has(id), "A requested atom is no longer current.");
    return atoms.get(id)!;
  };
  const residue = (id: number) => {
    requireTarget(Number.isSafeInteger(id) && residues.has(id), "A requested residue is no longer current.");
    const value = residues.get(id)!;
    requireTarget(Number.isSafeInteger(value.chain_id) && chains.has(value.chain_id), "The requested residue chain is unavailable.");
    return value;
  };
  const chain = (id: number) => {
    requireTarget(Number.isSafeInteger(id) && chains.has(id), "A requested chain is no longer current.");
  };
  const bond = (id: number) => {
    requireTarget(Number.isSafeInteger(id) && bonds.has(id), "The requested bond is no longer current.");
    const value = bonds.get(id)!;
    requireTarget(value.atom_1_id !== value.atom_2_id, "Bond endpoints must be distinct current atoms.");
    atom(value.atom_1_id); atom(value.atom_2_id);
    return value;
  };
  const selected = (ids: readonly number[], qualify: (id: number) => unknown) => {
    const requested: readonly number[] = ids;
    requireTarget(Array.isArray(ids) && ids.length > 0 && new Set(ids).size === ids.length,
      "Choose a nonempty, unambiguous selected scope before editing.");
    for (const id of requested) qualify(id);
  };
  const atomScope = (ids: number[] | null) => { if (ids !== null) selected(ids, atom); };
  const residueScope = (ids: number[] | null) => { if (ids !== null) selected(ids, residue); };
  const order = (value: number) => requireTarget([1, 1.5, 2, 3].includes(value), "Choose a supported explicit bond order.");
  const element = (value: string) => requireTarget(ELEMENTS.includes(value), "Choose a supported element.");
  const observedCoordinates = () => requireTarget(!structureInspectionIndex(structure).missingCoordinates,
    "Use a structure with observed coordinates.");
  const assignedChemistry = () => {
    requireTarget(structure.atoms.every(atom => Number.isSafeInteger(atom.formal_charge)), "Assign formal charges before this edit.");
    requireTarget(structure.bonds.every(bond => [1, 1.5, 2, 3].includes(bond.order ?? 0) && (bond.order === 1.5) === bond.aromatic),
      "Assign supported bond orders before this edit.");
    requireTarget(!structure.atoms.some(atom => atom.alternate_location), "Use a structure without alternate atom locations.");
  };

  switch (edit.operation) {
    case "atom.add":
      element(edit.element);
      requireTarget(Number.isSafeInteger(edit.formal_charge), "Formal charge must be a safe integer.");
      requireTarget(Array.isArray(edit.coordinates) && edit.coordinates.length === 3
        && [0, 1, 2].every(index => Number.isFinite(edit.coordinates[index])),
        "Enter three finite Cartesian coordinates in angstroms.");
      return;
    case "atom.element": atom(edit.atom_id); element(edit.element); return;
    case "atom.charge":
      atom(edit.atom_id); requireTarget(Number.isSafeInteger(edit.formal_charge), "Formal charge must be a safe integer."); return;
    case "atom.delete": selected(edit.atom_ids, atom); return;
    case "bond.add":
      atom(edit.atom_1_id); atom(edit.atom_2_id);
      requireTarget(edit.atom_1_id !== edit.atom_2_id, "Bond endpoints must be distinct current atoms.");
      requireTarget(!structure.bonds.some(bond =>
        (bond.atom_1_id === edit.atom_1_id && bond.atom_2_id === edit.atom_2_id)
        || (bond.atom_1_id === edit.atom_2_id && bond.atom_2_id === edit.atom_1_id)),
      "These atoms are already bonded. Use Apply order to change the existing bond.");
      order(edit.order); return;
    case "bond.order": bond(edit.bond_id); order(edit.order); return;
    case "bond.delete": bond(edit.bond_id); return;
    case "hydrogen.add": atomScope(edit.atom_ids); assignedChemistry(); return;
    case "hydrogen.remove": {
      atomScope(edit.atom_ids);
      const scoped = edit.atom_ids === null ? null : new Set(edit.atom_ids);
      requireTarget(structure.atoms.some(value => value.element === "H" && (scoped === null || scoped.has(value.id))),
        "This scope has no explicit H to remove.");
      return;
    }
    case "bond.rotate": {
      const axis = bond(edit.bond_id);
      selected(edit.movable_atom_ids, atom);
      requireTarget(Number.isFinite(edit.angle_degrees), "Enter a finite signed rotation in degrees.");
      requireTarget(axis.order === 1 && !axis.aromatic, "Choose a nonaromatic single bond with known order.");
      observedCoordinates();
      return;
    }
    case "coordinates.cleanup":
      atomScope(edit.atom_ids);
      requireTarget(["auto", "mmff", "uff"].includes(edit.force_field), "Choose Auto, MMFF or UFF cleanup.");
      requireTarget(Number.isSafeInteger(edit.max_iterations) && edit.max_iterations >= 1 && edit.max_iterations <= 10_000,
        "Cleanup iterations must be an integer from 1 to 10000.");
      assignedChemistry();
      observedCoordinates();
      return;
    case "protein.atom.delete": selected(edit.atom_ids, atom); return;
    case "protein.residue.delete": selected(edit.residue_ids, residue); return;
    case "protein.chain.delete": selected(edit.chain_ids, chain); return;
    case "protein.water.delete": case "protein.ion.delete":
      requireTarget(structure.residues.some(value => value.component_type === (edit.operation === "protein.water.delete" ? "water" : "ion")),
        "The target has no matching water or ion residues."); return;
    case "protein.chain.rename":
      chain(edit.chain_id);
      requireTarget(Boolean(edit.name.trim()) && edit.name.trim().length <= 160, "Enter a nonblank chain name of at most 160 characters."); return;
    case "protein.residue.renumber":
      chain(edit.chain_id);
      requireTarget(Number.isSafeInteger(edit.start) && Number.isSafeInteger(edit.step) && edit.step !== 0,
        "Residue numbering requires safe integer start and nonzero step."); return;
    case "protein.residue.mutate":
      requireTarget(residue(edit.residue_id).component_type === "polymer" && AMINO_ACIDS.includes(edit.target_name),
        "Choose a current polymer residue and standard amino acid."); return;
    case "protein.hydrogen.add":
      residueScope(edit.residue_ids);
      requireTarget(Number.isFinite(edit.ph) && edit.ph >= 0 && edit.ph <= 14, "Placement pH must be finite and between 0 and 14."); return;
    case "protein.hydrogen.remove": residueScope(edit.residue_ids); return;
    default: throw new Error("This molecular editing operation is unavailable.");
  }
}
