import { expect, it } from "vitest";
import { availability, inspectTopology } from "../trajectory/availability";
import type { RecordedFrame } from "../trajectory/frameStream";
import { proteinStructure } from "./molecular-fixtures";

const frame: RecordedFrame = { index: 0, topology: "top", segment: "segment", time_ps: null,
  step: null, box: [10, 0, 0, 0, 10, 0, 0, 0, 10], warnings: [], access: "warm", xyz: new Float32Array(9) };

function protein() {
  const structure = proteinStructure();
  structure.metadata = { trajectory_groups: { protein: [1, 2], water: [], ion: [], ligand: [], lipid: [], nucleic: [] } };
  structure.bonds = [1, 2].map(id => ({ id, atom_1_id: id, atom_2_id: id + 1, order: null,
    aromatic: false, stereo: null, inferred: true }));
  return structure;
}

it("separates cell, reconstruction, solvent and alignment prerequisites", () => {
  const structure = protein();
  const facts = inspectTopology(structure, true);
  const limits = availability(facts, frame);
  expect(limits.periodic).toBeFalsy();
  expect(limits.solvent).toContain("water");
  expect(limits.fit).toEqual({ ca: 2, heavy: 3, backbone: 3 });
  expect(limits.oneMolecule?.([1, 3])).toBe(true);
  const nonperiodic = availability(facts, { ...frame, box: null });
  expect(nonperiodic.periodic).toContain("cell");
  expect(nonperiodic.average).toBeFalsy();
  expect(availability(facts, { ...frame, box: null, warnings: ["invalid cell"] }).average).toContain("cell");
});

it("gates automatic periodic averaging for disconnected or uncertain groups", () => {
  for (const extra of [{ trajectory_annotation_gaps: 1 }, { trajectory_connectivity: { unresolved: 1 } }, {}]) {
    const structure = protein();
    structure.metadata = { ...structure.metadata, ...extra };
    if (!Object.keys(extra).length) structure.bonds.pop();
    const facts = inspectTopology(structure, true);
    const limits = availability(facts, frame);
    expect(limits.periodic).toContain("connectivity");
    expect(limits.average).toContain("connectivity");
    expect(limits.cell).toBeFalsy();
    expect(limits.protein).toBe(3);
    expect(availability(facts, { ...frame, box: null }).average).toBeFalsy();
  }
});
