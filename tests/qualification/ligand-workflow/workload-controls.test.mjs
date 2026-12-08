import assert from "node:assert/strict";
import test from "node:test";
import { proteinMembership } from "./workload.ts";

test("protein seeds include residue-owned atoms when direct component lists are empty", () => {
  const actual = proteinMembership({
    hierarchy: { components: [
      { category: "protein", atom_ids: [], residue_ids: [0, 12] },
      { category: "ligand", atom_ids: [22], residue_ids: [20] },
    ] },
    structure: { atoms: [
      { id: 5, residue_id: 0 }, { id: 17, residue_id: 12 },
      { id: 22, residue_id: 20 }, { id: 41, residue_id: null },
    ] },
  });
  assert.deepEqual([...actual], [5, 17]);
});

test("protein membership unions explicit and residue ownership without inventing absent atoms", () => {
  const actual = proteinMembership({
    hierarchy: { components: [
      { category: "protein", atom_ids: [41, 9999, 5], residue_ids: [0] },
      { category: "water", atom_ids: [], residue_ids: [4] },
    ] },
    structure: { atoms: [
      { id: 5, residue_id: 0 }, { id: 17, residue_id: 4 }, { id: 41, residue_id: null },
    ] },
  });
  assert.deepEqual([...actual], [5, 41]);
});
