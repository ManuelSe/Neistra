import { describe, expect, it, vi } from "vitest";
import type { AtomReference, Entry, Point3D, StructureProjection } from "../api/types";
import { bindingSiteDistances, bindingSiteEnvironment, BindingSiteWorkLimitError, captureSelectionTarget, filterTargetInteractions,
  resolveBindingSiteTarget, validateSelectionTarget } from "../interactions/target";
import type { InteractionRecord } from "../interactions/types";
import { componentHierarchy, molecularEntry, proteinStructure } from "./molecular-fixtures";

const ref = (atom_id: number, structure_id = "a"): AtomReference => ({ structure_id, atom_id });
function fixture(id = "a") {
  const structure = proteinStructure();
  structure.residues[0].name = "PN0";
  structure.atoms[1].element = "D";
  structure.active_conformer_id = 5;
  structure.conformers = [
    { id: 1, name: "Reference", coordinates: [[150, 0, 0], [10, 0, 0], [30, 0, 0]] },
    { id: 5, name: "Current", coordinates: [[0, 0, 0], [10, 0, 0], [5, 0, 0]] },
  ];
  const entry: Entry = { ...molecularEntry(id, "Same", "complex"), atom_count: structure.atoms.length, atom_ids: structure.atoms.map(atom => atom.id) };
  entry.ligand_designation = { ...entry.ligand_designation, status: "resolved", source_artifact_id: entry.current_artifact_id,
    instance_id: `designation-${id}`, atom_ids: [1, 2] };
  const projection: StructureProjection = { entry_id: entry.id, artifact_id: entry.current_artifact_id!, structure,
    hierarchy: componentHierarchy(structure), viewer: { format: "mmcif", data: "original projection" } };
  return { entry, projection, projections: new Map([[entry.id, projection]]) };
}

function record(first: AtomReference[], second: AtomReference[]): InteractionRecord {
  return { kind: "hydrogen_bond", scope: "inter", participants: [first, second], endpoints: [[0, 0, 0], [3, 0, 0]], geometry: { distance: 3 } };
}

describe("exact binding-site designation", () => {
  it("uses persisted membership and active heavy-atom positions regardless of hierarchy", () => {
    const { entry, projection, projections } = fixture();
    projection.hierarchy.components = [];
    expect(resolveBindingSiteTarget([entry], projections, "a")).toEqual({ status: "ready", label: "Same · PN0 10 · chain A", message: null,
      target: { kind: "binding-site", entryId: "a", artifactId: entry.current_artifact_id, instanceId: "designation-a",
        atoms: [ref(1), ref(2)], heavyPoints: [[0, 0, 0]] } });
  });

  it("reuses only a sole current visible designation when no entry is inspected", () => {
    const a = fixture(), b = fixture("b"), projections = new Map([...a.projections, ...b.projections]);
    expect(resolveBindingSiteTarget([a.entry], projections, null).target?.entryId).toBe("a");
    expect(resolveBindingSiteTarget([a.entry, b.entry], projections, null)).toMatchObject({ target: null });
    expect(resolveBindingSiteTarget([a.entry, b.entry], projections, null).message).toMatch(/Inspect an entry/);
    expect(resolveBindingSiteTarget([a.entry, b.entry], projections, "b").target?.atoms).toEqual([ref(1, "b"), ref(2, "b")]);
    b.entry.visible = false;
    expect(resolveBindingSiteTarget([a.entry, b.entry], projections, null).target?.entryId).toBe("a");
    expect(resolveBindingSiteTarget([a.entry, b.entry], projections, "b").target?.entryId).toBe("a");
    expect(resolveBindingSiteTarget([b.entry], projections, "b").message).toMatch(/Include an entry/);
    expect(resolveBindingSiteTarget([a.entry], projections, "b")).toMatchObject({ target: null });
    expect(resolveBindingSiteTarget([a.entry], projections, "b").message).toMatch(/inspected entry is unavailable/);
    b.entry.visible = true;
    b.entry.ligand_designation.status = "stale";
    expect(resolveBindingSiteTarget([a.entry, b.entry], projections, "b")).toMatchObject({ target: null });
    expect(resolveBindingSiteTarget([a.entry, b.entry], projections, "b").message).toMatch(/Update the ligand designation/);
  });

  it.each(["missing", "stale", "seed", "wrong-entry"] as const)("waits for %s target projections", state => {
    const { entry, projection, projections } = fixture();
    if (state === "missing") projections.clear();
    if (state === "stale") projection.artifact_id = "old";
    if (state === "seed") projection.projection_state = "coordinate-seed";
    if (state === "wrong-entry") projection.entry_id = "b";
    expect(resolveBindingSiteTarget([entry], projections, entry.id)).toMatchObject({ status: "validating", target: null });
  });

  it.each(["unsorted", "missing atom", "duplicate atom", "source mismatch", "unlocated", "hydrogen-only"] as const)("rejects %s designation evidence without partial membership", change => {
    const { entry, projection, projections } = fixture();
    if (change === "unsorted") entry.ligand_designation.atom_ids = [2, 1];
    if (change === "missing atom") entry.atom_ids = [1, 3];
    if (change === "duplicate atom") projection.structure.atoms[2].id = 1;
    if (change === "source mismatch") entry.ligand_designation.source_artifact_id = "old";
    if (change === "unlocated") projection.structure.conformers[1].coordinates[0] = [Infinity, 0, 0];
    if (change === "hydrogen-only") entry.ligand_designation.atom_ids = [2];
    expect(resolveBindingSiteTarget([entry], projections, entry.id)).toMatchObject({ status: "needs-update", target: null });
  });
});

describe("whole-group target filtering", () => {
  it("keeps captured IDs across source and selection changes but rejects excluded entries", () => {
    const { entry } = fixture();
    const atoms = [ref(3), ref(1), ref(1)];
    const target = captureSelectionTarget(atoms);
    atoms[1].atom_id = 99;
    expect(target).toEqual({ kind: "selection", atoms: [ref(1), ref(3)] });
    entry.atom_ids.push(99);
    entry.current_artifact_id = "changed";
    expect(validateSelectionTarget(target, [entry])).toMatchObject({ ready: true });
    entry.visible = false;
    expect(validateSelectionTarget(target, [entry]).ready).toBe(false);
    expect(validateSelectionTarget(target, [entry]).message).toMatch(/excluded/);
    entry.visible = true;
    entry.atom_ids = [1, 2];
    expect(validateSelectionTarget(target, [entry])).toMatchObject({ ready: false });
    expect(validateSelectionTarget(target, [entry]).message).toMatch(/Captured atoms are no longer available/);
    expect(captureSelectionTarget([])).toBeNull();
  });

  it.each([
    [[], false], [[1], true], [[3], true], [[1, 3], false], [[2], true], [[4], true], [[1, 2, 3, 4], false],
  ] as [number[], boolean][])("applies XOR for Selection with atoms %j", (ids, expected) => {
    const contact = record([ref(1), ref(2)], [ref(3), ref(4)]);
    const filtered = filterTargetInteractions([contact], { kind: "selection", atoms: ids.map(id => ref(id)) });
    expect(filtered).toHaveLength(expected ? 1 : 0);
    if (expected) expect(filtered[0]).toBe(contact);
    expect(filterTargetInteractions([contact], { kind: "all" })[0]).toBe(contact);
  });

  it("includes the exact radius boundary and preserves the whole target and environment groups", () => {
    const a = fixture(), b = fixture("b");
    b.projection.structure.conformers[1].coordinates = [[9, 0, 0], [5, 0, 0], [10, 0, 0]];
    const projections = new Map([...a.projections, ...b.projections]), entries = [a.entry, b.entry];
    const target = resolveBindingSiteTarget(entries, projections, "a").target!;
    const distance = bindingSiteDistances(target.heavyPoints, bindingSiteEnvironment(entries, projections));
    const atBoundary = record([ref(1), ref(2)], [ref(1, "b"), ref(2, "b")]);
    const sameEntry = record([ref(1), ref(2)], [ref(3)]);
    const atDeuterium = record([ref(2)], [ref(3, "b")]);
    const splitTarget = record([ref(1), ref(3)], [ref(2, "b")]);
    const insideTarget = record([ref(1)], [ref(2)]);
    const contacts = [atBoundary, sameEntry, atDeuterium, splitTarget, insideTarget];
    expect(filterTargetInteractions(contacts, target, { radius: 4.999, distance })).toEqual([]);
    const filtered = filterTargetInteractions(contacts, target, { radius: 5, distance });
    expect(filtered).toEqual([atBoundary, sameEntry]);
    expect(filtered[0]).toBe(atBoundary);
    expect(filtered[0].participants).toBe(atBoundary.participants);
    expect(filtered[1].geometry).toBe(sameEntry.geometry);
  });

  it("reuses exact nearest distances on a dense 4,096-point target across large and tiny radii", () => {
    const { entry, projections } = fixture(), target = resolveBindingSiteTarget([entry], projections, entry.id).target!;
    const dense = Array.from({ length: 4096 }, (_, i): Point3D => [2 * (i % 16), 2 * (Math.floor(i / 16) % 16), 2 * Math.floor(i / 256)]);
    const point = vi.fn((atom: AtomReference): Point3D => atom.atom_id === 8 ? [32, 4, 6] : [2 ** -45, 0, 0]);
    const distance = bindingSiteDistances(dense, point);
    const far = record([ref(1)], [ref(8, "b")]), near = record([ref(2)], [ref(9, "b")]);
    expect(filterTargetInteractions([far, near], target, { radius: 2 ** -46, distance })).toEqual([]);
    expect(filterTargetInteractions([far, near], target, { radius: 2 ** -45, distance })).toEqual([near]);
    expect(filterTargetInteractions([far, near], target, { radius: 2, distance })).toEqual([far, near]);
    expect(filterTargetInteractions([far, near], target, { radius: 1e300, distance })).toEqual([far, near]);
    expect(point).toHaveBeenCalledTimes(2);
  });

  it("refuses an oversized heavy-atom target before distance indexing", () => {
    const { entry, projections } = fixture(), target = resolveBindingSiteTarget([entry], projections, entry.id).target!;
    const dense = Array.from({ length: 8193 }, (_, i): Point3D => [i, 0, 0]);
    const distance = bindingSiteDistances(dense, () => [0, 0, 0]);
    expect(() => filterTargetInteractions([record([ref(1)], [ref(8, "b")])], target, { radius: 5, distance }))
      .toThrow(BindingSiteWorkLimitError);
  });

  it("reuses nearest distances only after a successful filter pass publishes them", () => {
    const point = vi.fn((): Point3D => [2, 0, 0]);
    const distance = bindingSiteDistances([[0, 0, 0]], point);
    const atom = ref(8, "b"), retired = vi.fn(), current = vi.fn();
    expect(distance(atom, retired)).toBe(2);
    expect(distance(atom, current)).toBe(2);
    expect(point).toHaveBeenCalledTimes(2);
    distance.commit?.(current);
    expect(distance(atom, vi.fn())).toBe(2);
    expect(point).toHaveBeenCalledTimes(2);
  });

  it("refuses the full filter pass when its comparison limit is reached", () => {
    const { entry, projections } = fixture(), target = resolveBindingSiteTarget([entry], projections, entry.id).target!;
    expect(() => filterTargetInteractions([record([ref(1)], [ref(8, "b")])], target, { radius: 5,
      distance: (_atom, count) => { for (let i = 0; i < 500_001; i++) count(); return 0; } })).toThrow(BindingSiteWorkLimitError);
  });
});
