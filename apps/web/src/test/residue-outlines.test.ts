import { expect, it } from "vitest";
import type { Canvas3D } from "molstar/lib/mol-canvas3d/canvas3d";
import type { GraphicsRenderObject } from "molstar/lib/mol-gl/render-object";
import { gestureIndex } from "../selection/gestures";
import { residueInspectionLabel } from "../selection/inspection";
import type { ViewerStructure } from "../viewer/MolecularViewer";
import { appendOutline, outlineResidues, type OutlineBond, ResidueOutline, residueOutlineGrid, selectedOutlineResidues } from "../viewer/residueOutlines";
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
  const outlines = outlineResidues(structure, new Set([1, 2]), new Set([1, 3]), new Set(), new Set());
  const { residueByAtom } = gestureIndex(structure);
  expect(outlines.get(1)).toEqual({ atomIds: [1, 2], visibleAtomIds: [1], bonds: [] });
  expect(selectedOutlineResidues(outlines, new Set([1, 3]), residueByAtom).map(([id]) => id)).toEqual([2]);
  expect(selectedOutlineResidues(outlines, new Set([1, 2, 3]), residueByAtom).map(([id]) => id)).toEqual([1, 2]);
  expect(outlineResidues(structure, new Set([1]), new Set([1, 2, 3]), new Set([2]), new Set()).size).toBe(0);
});

it.each(["source fact", "warning"])("withholds finite placeholder positions flagged by a %s", evidence => {
  const structure = source();
  const traces = new Set([1]);
  const visible = new Set([1, 2]);
  const detail = new Set<number>();
  expect(structure.normalized.atoms[0].coordinates).toEqual([0, 0, 0]);
  expect(outlineResidues(structure, traces, visible, detail, new Set()).get(1)?.visibleAtomIds).toEqual([1, 2]);
  if (evidence === "source fact") {
    Object.assign(structure.normalized, { source: { facts: { missing_coordinates: true } } });
  } else {
    structure.normalized.warnings.push({
      code: "missing_coordinates", message: "Coordinates are missing.",
      severity: "warning", operation: "import", field: "coordinates", blocking: false,
    });
  }
  expect(outlineResidues(structure, traces, visible, detail, new Set()).size).toBe(0);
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

it.each(["line", "cartoon"])("includes only internal %s edges with both endpoints eligible", style => {
  const structure = source();
  const bond = { id: 1, atom_1_id: 1, atom_2_id: 2, order: 1, aromatic: false, stereo: null, inferred: false };
  structure.normalized.bonds.push(bond, { ...bond, id: 2, atom_2_id: 3 });
  const visible = new Set([1, 2, 3]);
  const layers = () => outlineResidues(structure, new Set([1, 2]),
    style === "cartoon" ? visible : new Set(), new Set(), style === "line" ? visible : new Set());
  const outlines = layers();
  expect(outlines.get(1)?.bonds).toEqual([[1, 2]]);
  expect(outlines.get(2)).toEqual({ atomIds: [3], visibleAtomIds: [3], bonds: [] });
  const points: [number, number, number][] = [], bonds: OutlineBond[] = [];
  appendOutline(outlines.get(1)!, new Map([[1, [4, 5, 6]], [2, [2, 1, 0]]]), points, bonds);
  expect(points).toEqual([[4, 5, 6], [2, 1, 0]]);
  expect(bonds).toEqual([points]);
  appendOutline(outlines.get(1)!, new Map([[1, [0, 0, 0]], [2, [2, NaN, 0]]]), points, bonds);
  expect(bonds).toHaveLength(1);
  structure.settings.selection_hidden_atoms.push(2);
  expect(layers().get(1)).toEqual({ atomIds: [1, 2], visibleAtomIds: [1], bonds: [] });
  structure.settings.selection_hidden_atoms = [];
  structure.settings.selection_channel_opacities = [{ channel: "atomic", target_ids: [2], opacity: 0 }];
  expect(layers().get(1)).toEqual({ atomIds: [1, 2], visibleAtomIds: [1], bonds: [] });
  structure.settings.selection_channel_opacities[0].opacity = 0.5;
  expect(layers().get(1)?.bonds).toEqual([[1, 2]]);
  visible.delete(1);
  expect(layers().get(1)).toEqual({ atomIds: [1, 2], visibleAtomIds: [2], bonds: [] });
});

it("retains non-polymer singleton and solvent residues on Lines", () => {
  const structure = source();
  structure.normalized.residues[0].component_type = "water";
  structure.normalized.residues[1].component_type = "ion";
  structure.hierarchy = componentHierarchy(structure.normalized);
  const outlines = outlineResidues(structure, new Set(), new Set(), new Set(), new Set([1, 2, 3]));
  expect([...outlines.values()].map(residue => residue.visibleAtomIds)).toEqual([[1, 2], [3]]);
});

it("installs a passive bond batch beside atom instances and retires both on replacement", async () => {
  const retained = new Set<GraphicsRenderObject>();
  const canvas = {
    add: ({ renderObjects }: { renderObjects: GraphicsRenderObject[] }) => renderObjects.forEach(object => retained.add(object)),
    remove: ({ renderObjects }: { renderObjects: GraphicsRenderObject[] }) => renderObjects.forEach(object => retained.delete(object)),
  } as unknown as Canvas3D;
  const outline = new ResidueOutline("Test outline");
  const pair: OutlineBond = [[0, 0, 0], [1, 2, 3]];
  outline.show(canvas, pair, "#ffffff", true, [pair]);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(retained.size).toBe(2);
  expect([...retained].every(object => outline.owns(object) && !object.state.pickable)).toBe(true);
  const segment = [...retained].find(object => outline.ownsBond(object))!;
  expect(segment.values.drawCount.ref.value).toBe(6);
  outline.show(canvas, [pair[1]], "#ffffff", true);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(retained.size).toBe(1);
  expect(retained.has(segment)).toBe(false);
  expect(outline.owns(segment)).toBe(true);
  outline.show(canvas, pair, "#ffffff", true, [pair]);
  outline.clear();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(retained.size).toBe(0);
  outline.dispose();
});

it("batches 10,000 complete residue outlines without connecting successive residues", async () => {
  const structure = source();
  const normalized = structure.normalized;
  normalized.residues = Array.from({ length: 10000 }, (_, id) => ({ ...normalized.residues[0], id: id + 1 }));
  normalized.atoms = Array.from({ length: 30000 }, (_, i) => ({
    ...normalized.atoms[i % 3], id: i + 1, residue_id: Math.floor(i / 3) + 1, source_index: i,
    coordinates: [i % 100, Math.floor(i / 100) % 100, Math.floor(i / 10000)],
  }));
  normalized.bonds = Array.from({ length: normalized.atoms.length - 1 }, (_, i) => ({
    id: i + 1, atom_1_id: i + 1, atom_2_id: i + 2, order: 1, aromatic: false, stereo: null, inferred: false,
  }));
  structure.hierarchy = componentHierarchy(normalized);
  structure.atomIds = normalized.atoms.map(atom => atom.id);
  const ids = new Set(structure.atomIds);
  const coordinates = new Map(normalized.atoms.map(atom => [atom.id, atom.coordinates]));
  const outlines = outlineResidues(structure, new Set(), new Set(), new Set(), ids);
  const complete = selectedOutlineResidues(outlines, ids, gestureIndex(structure).residueByAtom);
  expect(complete).toHaveLength(10000);
  const points: [number, number, number][] = [], bonds: OutlineBond[] = [];
  for (const [, residue] of complete) appendOutline(residue, coordinates, points, bonds);
  expect(points).toHaveLength(30000);
  expect(bonds).toHaveLength(20000);
  const published: GraphicsRenderObject[] = [];
  const canvas = {
    add: ({ renderObjects }: { renderObjects: GraphicsRenderObject[] }) => published.push(...renderObjects),
    remove: () => {},
  } as unknown as Canvas3D;
  const outline = new ResidueOutline("Selected residues");
  outline.show(canvas, points, "#ffffff", false, bonds);
  await new Promise(resolve => setTimeout(resolve, 0));
  outline.show(canvas, points, "#ffffff", false, bonds);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(published).toHaveLength(2);
  expect(published.find(object => outline.ownsBond(object))?.values.drawCount.ref.value).toBe(20000 * 6);
  expect(published.find(object => !outline.ownsBond(object))?.values.instanceCount.ref.value).toBe(30000);
  outline.dispose();
});
