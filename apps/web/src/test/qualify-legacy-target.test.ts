import { describe, expect, it } from "vitest";
import type { Entry, LigandEdit, MolecularAtom, MolecularResidue, Project, ProteinEdit, StructureProjection } from "../api/types";
import { assertLegacyTarget } from "../editing/qualifyLegacyTarget";

// Declared synthetic identities and parameters only; no chemistry or geometry qualification.
function fixture(protein = false): { project: Project; projection: StructureProjection } {
  const residue = (id: number, chain_id: number, component_type: MolecularResidue["component_type"]): MolecularResidue => ({
    id, chain_id, component_type, name: component_type === "polymer" ? "ALA" : "SYN",
    author_number: 0, label_number: 17, insertion_code: null,
  });
  const atom = (id: number, residue_id: number | null): MolecularAtom => ({ id, residue_id,
    name: `Declared ${id}`, element: "C", formal_charge: 0, coordinates: [0, 0, 0], source_index: id,
    alternate_location: null, occupancy: null, b_factor: null, inferred_fields: [],
  });
  const entry: Entry = {
    id: "chosen", name: "Same name", description: null, group_id: null,
    structure_type: protein ? "complex" : "ligand", original_filename: null, source_format: null,
    atom_count: 4, atom_ids: [0, 7, 42, 90], bond_count: 1, residue_count: 4, conformer_count: 0,
    warnings: [], original_artifact_id: "original", current_artifact_id: "current", visible: false, locked: false,
    user_metadata: {}, dirty: false, job_links: [], generated_results: [], created_at: "synthetic", modified_at: "synthetic",
    ligand_designation: { schema_version: 1, status: "cleared", source_artifact_id: null, instance_id: null,
      atom_ids: [], origin: null, selected_at: null, reason_code: null, resolver_version: null, assessed_at: null, assessed_revision: null },
    viewer_settings: { schema_version: 2, surface_objects: [], selection_hidden_atoms: [], representations: [],
      selection_representations: [], selection_colors: [], selection_nonpolar_hydrogens: [],
      components: { hydrogens: true, nonpolar_hydrogens: true, solvent: true, ions: true, ligands: true, protein: true },
      labels: { atoms: false, residues: false, chains: false, structure: false } },
  };
  return {
    project: { schema_version: 3, id: "project", name: "Synthetic", description: null, revision: 4, checkpoint_revision: 3,
      has_uncheckpointed_changes: true, created_at: "synthetic", modified_at: "synthetic", entries: [entry],
      groups: [], saved_selections: [], measurements: [], scenes: [], structure_patches: [], topology_patches: [],
      history: { can_undo: false, can_redo: false, undo_description: null, redo_description: null, retained_commands: 0, limit: 100 } },
    projection: { entry_id: "chosen", artifact_id: "current", hierarchy: { schema_version: 1, components: [], warnings: [] },
      viewer: { format: "sdf", data: "synthetic placeholder" },
      structure: { schema_version: 1, title: "Declared source", structure_type: protein ? "complex" : "ligand",
        chains: [{ id: 0, name: "A", entity_type: "polymer" }, { id: 9, name: "A", entity_type: "other" }],
        residues: [residue(0, 0, "polymer"), residue(27, 0, "polymer"), residue(50, 9, "water"), residue(60, 9, "ion")],
        atoms: [atom(0, 0), atom(7, 27), { ...atom(42, 50), element: "H" }, atom(90, 60)],
        bonds: [{ id: 77, atom_1_id: 0, atom_2_id: 7, order: 1, aromatic: false, stereo: null, inferred: false }],
        conformers: [], warnings: [] } },
  };
}
const ligandEdits: LigandEdit[] = [
  { operation: "atom.add", element: "C", formal_charge: 0, coordinates: [0, -2.5, 3.25] },
  { operation: "atom.element", atom_id: 0, element: "N" },
  { operation: "atom.charge", atom_id: 7, formal_charge: 0 },
  { operation: "atom.delete", atom_ids: [90, 0] },
  { operation: "bond.add", atom_1_id: 90, atom_2_id: 0, order: 1.5 },
  { operation: "bond.order", bond_id: 77, order: 3 },
  { operation: "bond.delete", bond_id: 77 },
  { operation: "hydrogen.add", atom_ids: null },
  { operation: "hydrogen.remove", atom_ids: [42, 7] },
  { operation: "hydrogen.remove", atom_ids: null },
  { operation: "bond.rotate", bond_id: 77, movable_atom_ids: [7, 90], angle_degrees: -90.5 },
  { operation: "bond.rotate", bond_id: 77, movable_atom_ids: [7], angle_degrees: 0 },
  { operation: "coordinates.cleanup", force_field: "auto", max_iterations: 1, atom_ids: null },
  { operation: "coordinates.cleanup", force_field: "mmff", max_iterations: 10000, atom_ids: [90, 0] },
  { operation: "coordinates.cleanup", force_field: "uff", max_iterations: 200, atom_ids: null },
];
const proteinEdits: ProteinEdit[] = [
  { operation: "protein.atom.delete", atom_ids: [7, 0] },
  { operation: "protein.residue.delete", residue_ids: [27, 0] },
  { operation: "protein.chain.delete", chain_ids: [9, 0] },
  { operation: "protein.water.delete" },
  { operation: "protein.ion.delete" },
  { operation: "protein.chain.rename", chain_id: 0, name: "Long chain" },
  { operation: "protein.residue.renumber", chain_id: 0, start: 0, step: -2 },
  { operation: "protein.residue.mutate", residue_id: 0, target_name: "VAL" },
  { operation: "protein.hydrogen.add", residue_ids: [27, 0], ph: 0 },
  { operation: "protein.hydrogen.add", residue_ids: null, ph: 14 },
  { operation: "protein.hydrogen.remove", residue_ids: [27] },
  { operation: "protein.hydrogen.remove", residue_ids: null },
];
function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") { for (const child of Object.values(value)) deepFreeze(child); Object.freeze(value); }
  return value;
}

describe("exact current legacy-form target qualification", () => {
  it.each(ligandEdits)("qualifies exact ligand $operation without changing any input", edit => {
    const { project, projection } = fixture();
    const before = structuredClone({ project, projection, edit }); deepFreeze(project); deepFreeze(projection); deepFreeze(edit);
    expect(() => assertLegacyTarget(project, "chosen", projection, edit)).not.toThrow();
    expect({ project, projection, edit }).toEqual(before);
  });
  it("refuses hydrogen removal when the chosen scope contains no explicit H", () => {
    const { project, projection } = fixture();
    expect(() => assertLegacyTarget(project, "chosen", projection, {
      operation: "hydrogen.remove", atom_ids: [0, 7],
    })).toThrow("This scope has no explicit H to remove.");
    projection.structure.atoms[2].element = "C";
    expect(() => assertLegacyTarget(project, "chosen", projection, {
      operation: "hydrogen.remove", atom_ids: null,
    })).toThrow("This scope has no explicit H to remove.");
  });
  it.each(proteinEdits)("qualifies exact protein $operation without changing any input", edit => {
    const { project, projection } = fixture(true);
    const before = structuredClone({ project, projection, edit }); deepFreeze(project); deepFreeze(projection); deepFreeze(edit);
    expect(() => assertLegacyTarget(project, "chosen", projection, edit)).not.toThrow();
    expect({ project, projection, edit }).toEqual(before);
  });
  it.each(["missing-entry", "duplicate-entry", "locked", "missing-artifact", "missing-source", "foreign-entry", "stale-artifact", "coordinate-seed"])("refuses %s without a fallback", kind => {
    const f = fixture(); let projection: StructureProjection | undefined = f.projection;
    if (kind === "missing-entry") f.project.entries = [];
    if (kind === "duplicate-entry") f.project.entries.push({ ...f.project.entries[0] });
    if (kind === "locked") f.project.entries[0].locked = true;
    if (kind === "missing-artifact") f.project.entries[0].current_artifact_id = null;
    if (kind === "missing-source") projection = undefined;
    if (kind === "foreign-entry") f.projection.entry_id = "other";
    if (kind === "stale-artifact") f.projection.artifact_id = "old";
    if (kind === "coordinate-seed") f.projection.projection_state = "coordinate-seed";
    expect(() => assertLegacyTarget(f.project, "chosen", projection, ligandEdits[0])).toThrow();
  });
  it.each(["canonical-missing", "projection-missing", "canonical-duplicate", "atom-duplicate", "residue-duplicate", "chain-duplicate", "bond-duplicate"])("refuses ambiguous or incomplete source identity: %s", kind => {
    const { project, projection } = fixture();
    if (kind === "canonical-missing") project.entries[0].atom_ids = [0, 7, 42];
    if (kind === "projection-missing") projection.structure.atoms.pop();
    if (kind === "canonical-duplicate") project.entries[0].atom_ids.push(0);
    if (kind === "atom-duplicate") projection.structure.atoms.push({ ...projection.structure.atoms[0] });
    if (kind === "residue-duplicate") projection.structure.residues.push({ ...projection.structure.residues[0] });
    if (kind === "chain-duplicate") projection.structure.chains.push({ ...projection.structure.chains[0] });
    if (kind === "bond-duplicate") projection.structure.bonds.push({ ...projection.structure.bonds[0] });
    expect(() => assertLegacyTarget(project, "chosen", projection, { operation: "hydrogen.remove", atom_ids: null })).toThrow();
  });
  it("does not borrow matching local IDs or sources from another entry", () => {
    const { project, projection } = fixture();
    project.entries.push({ ...project.entries[0], id: "other", current_artifact_id: "other-artifact", atom_ids: [999] });
    expect(() => assertLegacyTarget(project, "chosen", projection, { operation: "atom.delete", atom_ids: [0, 999] })).toThrow();
    expect(() => assertLegacyTarget(project, "other", projection, { operation: "atom.charge", atom_id: 0, formal_charge: 0 })).toThrow();
  });
  it("preserves current signed integer identities rather than imposing a positive-only ID scheme", () => {
    const { project, projection } = fixture(); project.entries[0].atom_ids[0] = -7; projection.structure.atoms[0].id = -7;
    projection.structure.bonds[0].atom_1_id = -7;
    expect(() => assertLegacyTarget(project, "chosen", projection, { operation: "atom.charge", atom_id: -7, formal_charge: -1 })).not.toThrow();
  });
  it("permits exact absolute addition to a qualified empty molecule", () => {
    const { project, projection } = fixture(); project.entries[0].atom_ids = []; projection.structure.atoms = [];
    Object.assign(project.entries[0], { atom_count: 0, bond_count: 0, residue_count: 0 });
    projection.structure.bonds = []; projection.structure.residues = []; projection.structure.chains = [];
    expect(() => assertLegacyTarget(project, "chosen", projection, ligandEdits[0])).not.toThrow();
  });
  it.each([{ coordinates: [0, 0] }, { coordinates: Array<number>(3) }])("refuses incomplete coordinate tuples %#", ({ coordinates }) => {
    const { project, projection } = fixture();
    const edit: LigandEdit = { operation: "atom.add", element: "C", formal_charge: 0,
      coordinates: coordinates as [number, number, number] };
    expect(() => assertLegacyTarget(project, "chosen", projection, edit)).toThrow();
  });
  it("refuses a sparse canonical atom list even for explicit whole-entry scope", () => {
    const { project, projection } = fixture(); project.entries[0].atom_ids = Array<number>(4);
    expect(() => assertLegacyTarget(project, "chosen", projection, { operation: "hydrogen.remove", atom_ids: null })).toThrow();
  });
  it.each([
    { kind: "unknown charge", atom: { formal_charge: null }, message: "Assign formal charges" },
    { kind: "unknown bond order", bond: { order: null }, message: "Assign supported bond orders" },
    { kind: "unsupported bond order", bond: { order: 4 }, message: "Assign supported bond orders" },
    { kind: "inconsistent aromaticity", bond: { order: 1.5 }, message: "Assign supported bond orders" },
    { kind: "alternate location", atom: { alternate_location: "B" }, message: "without alternate atom locations" },
  ])("requires assigned chemistry for cleanup and H addition when the source has $kind", ({ atom, bond, message }) => {
    const { project, projection } = fixture();
    Object.assign(projection.structure.atoms[0], atom);
    Object.assign(projection.structure.bonds[0], bond);
    for (const edit of [
      { operation: "coordinates.cleanup", force_field: "auto", max_iterations: 200, atom_ids: [7] },
      { operation: "hydrogen.add", atom_ids: [7] },
    ] satisfies LigandEdit[]) {
      expect(() => assertLegacyTarget(project, "chosen", projection, edit)).toThrow(message);
    }
    expect(() => assertLegacyTarget(project, "chosen", projection, { operation: "hydrogen.remove", atom_ids: null })).not.toThrow();
  });
  it.each([
    { order: null, aromatic: false }, { order: 2, aromatic: false }, { order: 3, aromatic: false },
    { order: 1.5, aromatic: true }, { order: 1, aromatic: true },
  ])("refuses a torsion axis with order $order and aromatic flag $aromatic", axis => {
    const { project, projection } = fixture();
    Object.assign(projection.structure.bonds[0], axis);
    expect(() => assertLegacyTarget(project, "chosen", projection, {
      operation: "bond.rotate", bond_id: 77, movable_atom_ids: [7], angle_degrees: 30,
    })).toThrow("Choose a nonaromatic single bond with known order.");
  });
  it.each(["source facts", "warnings"])("refuses unavailable coordinates marked by %s", marker => {
    const { project, projection } = fixture();
    if (marker === "source facts") Object.assign(projection.structure, { source: { facts: { missing_coordinates: true } } });
    else projection.structure.warnings.push({ code: "missing_coordinates", message: "No coordinates", severity: "warning", operation: "import", field: "coordinates", blocking: false });
    for (const edit of [
      { operation: "coordinates.cleanup", force_field: "auto", max_iterations: 200, atom_ids: null },
      { operation: "bond.rotate", bond_id: 77, movable_atom_ids: [7], angle_degrees: 30 },
    ] satisfies LigandEdit[]) {
      expect(() => assertLegacyTarget(project, "chosen", projection, edit)).toThrow("Use a structure with observed coordinates.");
    }
    expect(() => assertLegacyTarget(project, "chosen", projection, { operation: "hydrogen.add", atom_ids: null })).not.toThrow();
  });
  it.each([
    { operation: "atom.delete", atom_ids: [] }, { operation: "atom.delete", atom_ids: [7, 999] },
    { operation: "atom.delete", atom_ids: [7, 7] }, { operation: "atom.charge", atom_id: 1.5, formal_charge: 0 },
    { operation: "hydrogen.add", atom_ids: [] }, { operation: "hydrogen.remove", atom_ids: [] },
    { operation: "coordinates.cleanup", force_field: "auto", max_iterations: 200, atom_ids: [] },
    { operation: "bond.add", atom_1_id: 7, atom_2_id: 7, order: 1 },
    { operation: "bond.add", atom_1_id: 7, atom_2_id: 999, order: 1 },
    { operation: "bond.delete", bond_id: 1 },
    { operation: "bond.rotate", bond_id: 77, movable_atom_ids: [], angle_degrees: 30 },
    { operation: "bond.rotate", bond_id: 77, movable_atom_ids: [7, 999], angle_degrees: 30 },
  ] satisfies LigandEdit[])("refuses the entire invalid ligand operand %#", edit => {
    const { project, projection } = fixture(); expect(() => assertLegacyTarget(project, "chosen", projection, edit)).toThrow();
  });
  it.each([
    { operation: "protein.atom.delete", atom_ids: [] }, { operation: "protein.residue.delete", residue_ids: [] },
    { operation: "protein.residue.delete", residue_ids: [0, 999] }, { operation: "protein.chain.delete", chain_ids: [] },
    { operation: "protein.chain.delete", chain_ids: [0, 999] },
    { operation: "protein.hydrogen.add", residue_ids: [], ph: 7 },
    { operation: "protein.hydrogen.remove", residue_ids: [] },
    { operation: "protein.hydrogen.remove", residue_ids: [27, 999] },
    { operation: "protein.residue.mutate", residue_id: 999, target_name: "ALA" },
    { operation: "protein.residue.renumber", chain_id: 999, start: 0, step: 1 },
  ] satisfies ProteinEdit[])("refuses the entire invalid protein operand %#", edit => {
    const { project, projection } = fixture(true); expect(() => assertLegacyTarget(project, "chosen", projection, edit)).toThrow();
  });
  it.each(["missing", "same"])("refuses a requested bond with %s endpoints", kind => {
    const { project, projection } = fixture(); projection.structure.bonds[0].atom_2_id = kind === "missing" ? 999 : 0;
    expect(() => assertLegacyTarget(project, "chosen", projection, { operation: "bond.delete", bond_id: 77 })).toThrow();
  });
  it("refuses a residue whose chain cannot be qualified", () => {
    const { project, projection } = fixture(true); projection.structure.residues[1].chain_id = 999;
    expect(() => assertLegacyTarget(project, "chosen", projection, { operation: "protein.hydrogen.remove", residue_ids: [0, 27] })).toThrow();
  });
  it.each(["protein.water.delete", "protein.ion.delete"] as const)("requires the current classified operands for $operation", operation => {
    const { project, projection } = fixture(true); projection.structure.residues = projection.structure.residues.filter(residue => residue.component_type === "polymer");
    expect(() => assertLegacyTarget(project, "chosen", projection, { operation })).toThrow();
  });
  it.each([
    { operation: "atom.add", element: "Xx", formal_charge: 0, coordinates: [0, 0, 0] },
    { operation: "atom.add", element: "C", formal_charge: 0.5, coordinates: [0, 0, 0] },
    { operation: "atom.add", element: "C", formal_charge: 0, coordinates: [0, NaN, 0] },
    { operation: "atom.charge", atom_id: 0, formal_charge: Number.MAX_SAFE_INTEGER + 1 },
    { operation: "atom.element", atom_id: 0, element: "" },
    { operation: "bond.add", atom_1_id: 0, atom_2_id: 7, order: Infinity },
    { operation: "bond.order", bond_id: 77, order: 0 },
    { operation: "bond.rotate", bond_id: 77, movable_atom_ids: [7], angle_degrees: Infinity },
    ...[0, 10001, 1.5, Number.MAX_SAFE_INTEGER + 1].map(max_iterations => ({ operation: "coordinates.cleanup" as const, force_field: "auto" as const, max_iterations, atom_ids: null })),
  ] satisfies LigandEdit[])("refuses invalid literal ligand parameters %#", edit => {
    const { project, projection } = fixture(); expect(() => assertLegacyTarget(project, "chosen", projection, edit)).toThrow();
  });
  it.each([
    { operation: "protein.chain.rename", chain_id: 0, name: " " },
    { operation: "protein.chain.rename", chain_id: 0, name: "A".repeat(161) },
    { operation: "protein.residue.renumber", chain_id: 0, start: 0, step: 0 },
    { operation: "protein.residue.renumber", chain_id: 0, start: 0.5, step: 1 },
    { operation: "protein.residue.renumber", chain_id: 0, start: 0, step: Number.MAX_SAFE_INTEGER + 1 },
    ...[-0.01, 14.01, NaN, Infinity].map(ph => ({ operation: "protein.hydrogen.add" as const, residue_ids: null, ph })),
  ] satisfies ProteinEdit[])("refuses invalid literal protein parameters %#", edit => {
    const { project, projection } = fixture(true); expect(() => assertLegacyTarget(project, "chosen", projection, edit)).toThrow();
  });
  it("keeps protein and ligand form families on their eligible current entries", () => {
    const molecule = fixture(), protein = fixture(true);
    expect(() => assertLegacyTarget(molecule.project, "chosen", molecule.projection, proteinEdits[0])).toThrow();
    expect(() => assertLegacyTarget(protein.project, "chosen", protein.projection, ligandEdits[0])).toThrow();
  });
});
