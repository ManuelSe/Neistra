import { describe, expect, it } from "vitest";
import { resolvePocketInputs } from "../selection/pocketInputs";
import { molecularEntry, proteinProjection, surfaceObject } from "./molecular-fixtures";

describe("application pocket inputs", () => {
  const receptor = molecularEntry("receptor", "Protein", "protein");
  const seed = molecularEntry("seed", "Ligand", "ligand");
  receptor.viewer_settings.surface_objects = [surfaceObject("pocket", {
    kind: "pocket", profile: "pocket-v1", radius: 5, seed_atom_references: [{ structure_id: seed.id, atom_id: 1 }],
  })];
  const inputs = () => new Map([receptor, seed].map((entry) => [entry.id, { current: true, data: proteinProjection() }]));
  it("resolves included seed coordinates without mutating molecular state", () => {
    const source = inputs(), before = JSON.stringify(source.get(seed.id));
    const value = resolvePocketInputs([receptor, seed], source).get(`pocket:${receptor.id}`)!;
    expect(value.unavailable).toBeUndefined();
    expect(value.seeds[0].coordinates).toEqual(source.get(seed.id)!.data.structure.atoms[0].coordinates);
    value.seeds[0].coordinates[0] = 100;
    expect(JSON.stringify(source.get(seed.id))).toBe(before);
    const excluded = { ...seed, visible: false };
    const suspended = resolvePocketInputs([receptor, excluded], source).get(`pocket:${receptor.id}`)!;
    expect(suspended.seeds).toEqual([]);
    expect(suspended.unavailable).toMatch(/Include Ligand/);
    expect(suspended.dependencyKey).not.toBe(value.dependencyKey);
    expect(resolvePocketInputs([receptor, seed], source).get(`pocket:${receptor.id}`)!.unavailable).toBeUndefined();
  });
  it("rejects obsolete placeholders and missing seeds and changes key with artifact readiness", () => {
    const source = inputs();
    const current = resolvePocketInputs([receptor, seed], source).get(`pocket:${receptor.id}`)!;
    source.get(seed.id)!.current = false;
    const pending = resolvePocketInputs([receptor, seed], source).get(`pocket:${receptor.id}`)!;
    expect(pending.unavailable).toMatch(/Loading/); expect(pending.seeds).toEqual([]);
    expect(pending.dependencyKey).not.toBe(current.dependencyKey);
    expect(resolvePocketInputs([receptor], source).get(`pocket:${receptor.id}`)!.unavailable).toMatch(/unavailable/);
    const changed = { ...seed, current_artifact_id: "new-artifact" };
    source.get(seed.id)!.current = true;
    expect(resolvePocketInputs([receptor, changed], source).get(`pocket:${receptor.id}`)!.dependencyKey).not.toBe(current.dependencyKey);
  });
  it("keeps keys stable for visibility and appearance changes", () => {
    const source = inputs();
    const before = resolvePocketInputs([receptor, seed], source).get(`pocket:${receptor.id}`)!;
    const changed = structuredClone(receptor);
    changed.viewer_settings.selection_hidden_atoms = [1, 2];
    changed.viewer_settings.selection_colors = [{ atom_ids: [1], color: "#ff0000" }];
    changed.viewer_settings.components.hydrogens = false;
    expect(resolvePocketInputs([changed, { ...seed, visible: true }], source).get(`pocket:${receptor.id}`)).toEqual(before);
  });
});


it("does not resolve an invisible owner's unrelated pocket dependencies", () => {
  const owner = molecularEntry("hidden", "Hidden receptor", "protein");
  owner.visible = false;
  owner.viewer_settings.surface_objects = [surfaceObject("pocket", { kind: "pocket", profile: "pocket-v1", radius: 5,
    seed_atom_references: [{ structure_id: "unloaded", atom_id: 1 }] })];
  expect(resolvePocketInputs([owner], new Map()).size).toBe(0);
});

it("subtracts captured ligand IDs from only their own lining receptor before meshing", async () => {
  const { receptorIds } = await import("../selection/surfaceSources");
  const source = { kind: "pocket" as const, profile: "pocket-v2" as const, radius: 5,
    seed_atom_references: [{ structure_id: "A", atom_id: 1 }, { structure_id: "A", atom_id: 3 }] };
  const ids = [3, 1, 2, 2];
  expect(receptorIds("A", source, ids)).toEqual([2]);
  expect(receptorIds("B", source, ids)).toEqual([1, 2, 3]);
  expect(receptorIds("A", { ...source, profile: "pocket-v1" }, ids)).toEqual([1, 2, 3]);
  expect(ids).toEqual([3, 1, 2, 2]);
});
