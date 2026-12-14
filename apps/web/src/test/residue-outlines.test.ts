import { expect, it } from "vitest";
import type { Canvas3D } from "molstar/lib/mol-canvas3d/canvas3d";
import type { GraphicsRenderObject } from "molstar/lib/mol-gl/render-object";
import { gestureIndex } from "../selection/gestures";
import { residueInspectionLabel } from "../selection/inspection";
import type { ViewerStructure } from "../viewer/MolecularViewer";
import { cartoonOnlyResidues, ResidueOutline, residueOutlineGrid, selectedCartoonOnlyResidues } from "../viewer/residueOutlines";
import { componentHierarchy, proteinStructure, viewerSettings } from "./molecular-fixtures";

function source(): ViewerStructure {
  const normalized = proteinStructure();
  normalized.chains.push({ id: 2, name: "B", entity_type: "polymer" });
  normalized.residues[0].insertion_code = "A";
  normalized.residues[1] = { ...normalized.residues[1], chain_id: 2, author_number: 10, insertion_code: "A" };
  return { entryId: "complex", label: "Complex", normalized, hierarchy: componentHierarchy(normalized),
    projection: { format: "mmcif", data: "" }, atomIds: [1, 2, 3], settings: viewerSettings("cartoon") };
}

it("keeps visible outline points separate from complete canonical residue selection", () => {
  const structure = source();
  const outlines = cartoonOnlyResidues(structure, new Set([1, 2]), new Set([1, 3]), new Set());
  const { residueByAtom } = gestureIndex(structure);
  expect(outlines.get(1)).toEqual({ atomIds: [1, 2], visibleAtomIds: [1] });
  expect(selectedCartoonOnlyResidues(outlines, new Set([1, 3]), residueByAtom).map(([id]) => id)).toEqual([2]);
  expect(selectedCartoonOnlyResidues(outlines, new Set([1, 2, 3]), residueByAtom).map(([id]) => id)).toEqual([1, 2]);
  expect(cartoonOnlyResidues(structure, new Set([1]), new Set([1, 2, 3]), new Set([2])).size).toBe(0);
});

it.each(["source fact", "warning"])("withholds finite placeholder positions flagged by a %s", evidence => {
  const structure = source();
  const traces = new Set([1]);
  const visible = new Set([1, 2]);
  const detail = new Set<number>();
  expect(structure.normalized.atoms[0].coordinates).toEqual([0, 0, 0]);
  expect(cartoonOnlyResidues(structure, traces, visible, detail).get(1)?.visibleAtomIds).toEqual([1, 2]);
  if (evidence === "source fact") {
    Object.assign(structure.normalized, { source: { facts: { missing_coordinates: true } } });
  } else {
    structure.normalized.warnings.push({
      code: "missing_coordinates", message: "Coordinates are missing.",
      severity: "warning", operation: "import", field: "coordinates", blocking: false,
    });
  }
  expect(cartoonOnlyResidues(structure, traces, visible, detail).size).toBe(0);
});

it("labels repeated author numbers using the exact canonical residue, chain and insertion code", () => {
  const entry = source();
  const structures = new Map([[entry.entryId, entry.normalized]]);
  const names = new Map([[entry.entryId, entry.label]]);
  expect(residueInspectionLabel({ structure_id: entry.entryId, residue_id: 1 }, structures, names)).toBe("GLY 10A · chain A · Complex");
  expect(residueInspectionLabel({ structure_id: entry.entryId, residue_id: 2 }, structures, names)).toBe("ALA 10A · chain B · Complex");
  expect(residueInspectionLabel({ structure_id: entry.entryId, residue_id: 10 }, structures, names)).toBeNull();
});

it("bounds each native outline grid axis even when selected entries are far apart", () => {
  const near = residueOutlineGrid([[0, 0, 0], [10, 2, 3]]);
  expect(near).toEqual({ cellSize: 200, batchSize: 2000 });
  const distant = residueOutlineGrid([[0, 0, 0], [50000, 50000, 50000]]);
  expect(Math.ceil(50002 / distant.cellSize)).toBeLessThanOrEqual(8);
  expect(Math.ceil((50002 + 2 * distant.cellSize) / distant.batchSize)).toBeLessThanOrEqual(4);
});

it("still excludes retired outline objects from camera bounds before native removal commits", async () => {
  const retained: GraphicsRenderObject[] = [];
  const canvas = {
    add: (representation: { renderObjects: GraphicsRenderObject[] }) => retained.push(...representation.renderObjects),
    remove: () => {},
  } as unknown as Canvas3D;
  const outline = new ResidueOutline("Test outline");
  outline.show(canvas, [[0, 0, 0]], "#ffffff", false);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(retained.length).toBe(1);
  outline.clear();
  expect(retained.every(object => outline.owns(object))).toBe(true);
  outline.dispose();
});
