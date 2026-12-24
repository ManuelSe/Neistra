import type { NormalizedStructure } from "../api/types";
import type { RecordedFrame } from "./frameStream";
import { groupAtoms } from "./groups";

const incomplete = "Molecular connectivity is incomplete. Reimport with connectivity recovery or a bonded topology.";
const missingCell = "This frame has no verified periodic cell.";
const noSolvent = "Reimage solvent needs both solute and water or ions.";

function inspect(structure: NormalizedStructure, pdb: boolean) {
  const members = groupAtoms(structure);
  if (!members) return;
  const { atoms, bonds, residues } = structure;
  // Simulation atom and residue IDs are contiguous and one-based. Mirror the
  // component checks in Periodic for legacy recordings as well as new imports.
  const parent = new Int32Array(atoms.length + 1).fill(-1);
  function find(i: number) {
    while (parent[i] > 0) {
      if (parent[parent[i]] > 0) parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (const bond of bonds) {
    let a = find(bond.atom_1_id), b = find(bond.atom_2_id);
    if (a === b) continue;
    if (parent[a] > parent[b]) [a, b] = [b, a];
    parent[a] += parent[b];
    parent[b] = a;
  }
  const evidence = structure.metadata?.trajectory_connectivity;
  const unresolved = evidence && typeof evidence === "object" && "unresolved" in evidence && evidence.unresolved;
  let graph = structure.metadata?.trajectory_annotation_gaps || unresolved ? incomplete : "";
  const byResidue = new Int32Array(residues.length + 1);
  const byChain = new Map<number, number>();
  const kind = new Uint8Array(parent.length);
  let solvent = 0;
  for (const atom of atoms) {
    const residue = atom.residue_id && residues[atom.residue_id - 1];
    if (!residue || residue.id !== atom.residue_id) return;
    const root = find(atom.id);
    const type = residue.component_type;
    const group = type === "ion" || type === "water" ? 1 : 2;
    if (group === 1) solvent++;
    if ((type !== "ion" && parent[root] === -1) || (kind[root] && kind[root] !== group) ||
      (byResidue[residue.id] && byResidue[residue.id] !== root)) graph = incomplete;
    kind[root] = group;
    byResidue[residue.id] = root;
    if (pdb && type === "polymer") {
      if (byChain.has(residue.chain_id) && byChain.get(residue.chain_id) !== root) graph = incomplete;
      byChain.set(residue.chain_id, root);
    }
  }
  const protein = members.get("protein")!;
  const fit = { ca: 0, backbone: 0, heavy: 0 };
  for (const id of protein) {
    const atom = atoms[id - 1];
    if (atom.name.toUpperCase() === "CA") fit.ca++;
    if (/^(N|CA|C|O)$/i.test(atom.name)) fit.backbone++;
    if (!/^[HDT]$/i.test(atom.element)) fit.heavy++;
  }
  return { graph, fit, protein: protein.length, ligand: members.get("ligands")!.length,
    solvent: solvent && solvent < atoms.length ? "" : noSolvent,
    oneMolecule: (ids: number[]) => ids.every(id => find(id) === find(ids[0])) };
}

export type Availability = ReturnType<typeof availability>;

export function availability(facts: ReturnType<typeof inspect>, frame: RecordedFrame | null) {
  const cell = frame && !frame.box ? missingCell : "";
  return { ...facts, cell, periodic: cell || facts?.graph,
    average: cell ? (frame?.warnings.length ? missingCell : "") : facts?.graph };
}

export { inspect as inspectTopology };
