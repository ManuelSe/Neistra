import { describe, expect, it } from "vitest";
import type { Entry, Project, SelectionMode } from "../api/types";
import { canonicalEntrySelection } from "../selection/entryOperand";
import { canonicalSelection, combineSelection, structureSelection } from "../selection/selection";
import { molecularEntry, molecularProject, proteinStructure } from "./molecular-fixtures";

function setup() {
  const atom = proteinStructure().atoms[0];
  const a = { ...proteinStructure(), atoms: [500, 0, 7].map(id => ({ ...atom, id, element: id === 7 ? "H" : "C" })) };
  const b = { ...proteinStructure(), atoms: [9, 0].map(id => ({ ...atom, id })) };
  const entry = (id: string, atomIds: number[]): Entry => ({ ...molecularEntry(id, "Duplicate display name", "protein"),
    atom_ids: [...atomIds], atom_count: atomIds.length, visible: true, locked: true });
  const project = molecularProject([entry("B", b.atoms.map(value => value.id)), entry("empty", []), entry("A", a.atoms.map(value => value.id))]);
  const request = (...ids: string[]) => ids.map(id => {
    const current = project.entries.find(value => value.id === id)!;
    return { id: current.id, current_artifact_id: current.current_artifact_id };
  });
  return { project, a, b, request };
}
const atomsA = [{ structure_id: "A", atom_id: 0 }, { structure_id: "A", atom_id: 7 }, { structure_id: "A", atom_id: 500 }];
const b9 = { structure_id: "B", atom_id: 9 };

describe("canonical complete entry selection operands", () => {
  it("refuses the entire explicit operand if canonical membership now excludes one entry", () => {
    const f = setup();
    const requested = f.request("A", "B");
    f.project.entries[0].visible = false;
    expect(() => canonicalEntrySelection(f.project, requested)).toThrow("unavailable");
    expect(canonicalEntrySelection(f.project, f.request("A")).atoms).toEqual(atomsA);
  });

  it("matches literal whole-structure membership for gapped, zero, shared-local and H atom IDs independent of request order", () => {
    const f = setup();
    const expected = { schema_version: 1, atoms: [...atomsA, { structure_id: "B", atom_id: 0 }, b9], granularity: "structure", source: "project" };
    const actual = canonicalEntrySelection(f.project, f.request("A", "B", "empty"));
    expect(actual).toEqual(expected);
    expect(canonicalEntrySelection(f.project, f.request("empty", "B", "A"))).toEqual(expected);
    expect(actual.atoms).toEqual([...structureSelection("A", f.a, "project").atoms, ...structureSelection("B", f.b, "project").atoms]);
  });

  it("reads the current canonical membership even when a browser row carries a truncated payload and different display flags", () => {
    const f = setup();
    const row = { ...f.project.entries[2], atom_ids: [999], atom_count: 1, visible: true, locked: false };
    expect(canonicalEntrySelection(f.project, [row])).toEqual({ schema_version: 1, atoms: atomsA, granularity: "structure", source: "project" });
    expect(row.atom_ids).toEqual([999]); expect(f.project.entries[2].atom_ids).toEqual([500, 0, 7]);
  });

  it.each(["replace", "add", "subtract", "toggle"] satisfies SelectionMode[])("preserves %s group semantics and operand metadata with mixed empty/nonempty entries", mode => {
    const f = setup(), seed = canonicalSelection([atomsA[0], b9], "atom", "viewer");
    const operand = canonicalEntrySelection(f.project, f.request("empty", "A"));
    const result = combineSelection(seed, operand, mode);
    const expected = mode === "replace" ? atomsA : mode === "subtract" ? [b9] : [...atomsA, b9];
    expect(result).toEqual({ schema_version: 1, atoms: expected, granularity: "structure", source: "project" });
    expect(seed).toEqual({ schema_version: 1, atoms: [atomsA[0], b9], granularity: "atom", source: "viewer" });
  });

  it.each(["subtract", "toggle"] satisfies SelectionMode[])("removes an entirely selected group through existing %s behavior", mode => {
    const f = setup(), seed = canonicalSelection([...atomsA, b9], "chain", "viewer");
    expect(combineSelection(seed, canonicalEntrySelection(f.project, f.request("A")), mode))
      .toEqual({ schema_version: 1, atoms: [b9], granularity: "structure", source: "project" });
  });

  it.each(["replace", "add", "subtract", "toggle"] satisfies SelectionMode[])("retains exact existing %s semantics for an empty requested group", mode => {
    const f = setup(), seed = canonicalSelection([b9, atomsA[0]], "atom", "viewer");
    const operand = canonicalEntrySelection(f.project, []);
    expect(operand).toEqual({ schema_version: 1, atoms: [], granularity: "structure", source: "project" });
    const result = combineSelection(seed, operand, mode);
    if (mode === "toggle") expect(result).toBe(seed);
    else expect(result).toEqual({ schema_version: 1, atoms: mode === "replace" ? [] : [atomsA[0], b9], granularity: "structure", source: "project" });
  });

  it("accepts consistent known-empty membership with a missing artifact without inventing atoms", () => {
    const f = setup(); f.project.entries[1].current_artifact_id = null;
    expect(canonicalEntrySelection(f.project, f.request("empty"))).toEqual({ schema_version: 1, atoms: [], granularity: "structure", source: "project" });
    expect(canonicalEntrySelection(f.project, f.request("empty", "A")).atoms).toEqual(atomsA);
    expect(canonicalEntrySelection(molecularProject([]), [])).toEqual({ schema_version: 1, atoms: [], granularity: "structure", source: "project" });
  });

  it("accepts safe negative and zero atom identities without a positive-only restriction", () => {
    const f = setup(); f.project.entries[2].atom_ids = [-5, 0]; f.project.entries[2].atom_count = 2;
    expect(canonicalEntrySelection(f.project, f.request("A")).atoms).toEqual([{ structure_id: "A", atom_id: -5 }, { structure_id: "A", atom_id: 0 }]);
  });

  it.each([
    "duplicate-request", "missing-entry", "stale-artifact", "duplicate-canonical-entry", "blank-canonical-id", "missing-request-artifact",
  ] as const)("refuses the whole group for %s even after an earlier valid entry", failure => {
    const f = setup(); let requested = f.request("B", "A");
    if (failure === "duplicate-request") requested = f.request("A", "B", "A");
    if (failure === "missing-entry") requested[1] = { id: "missing", current_artifact_id: "missing-artifact" };
    if (failure === "stale-artifact") requested[1].current_artifact_id = "old-A";
    if (failure === "duplicate-canonical-entry") f.project.entries.push({ ...f.project.entries[2] });
    if (failure === "blank-canonical-id") f.project.entries[1].id = " ";
    if (failure === "missing-request-artifact") requested[1] = { id: "A", current_artifact_id: undefined } as unknown as typeof requested[number];
    const before = structuredClone(f.project), rows = structuredClone(requested);
    expect(() => canonicalEntrySelection(f.project, requested)).toThrow(/Current entry membership.*Reload/);
    expect(f.project).toEqual(before); expect(requested).toEqual(rows);
  });

  it.each([
    { raw: [0, 0] }, { raw: [NaN] }, { raw: [Infinity] }, { raw: [1.25] }, { raw: [Number.MAX_SAFE_INTEGER + 1] }, { raw: ["0"] }, { raw: null },
  ])("refuses malformed or duplicate canonical membership $raw without a partial operand", ({ raw }) => {
    const f = setup(); f.project.entries[2].atom_ids = raw as unknown as number[]; f.project.entries[2].atom_count = Array.isArray(raw) ? raw.length : 0;
    expect(() => canonicalEntrySelection(f.project, f.request("B", "A"))).toThrow(/Current entry membership.*Reload/);
  });

  it.each([0, 2, -1, 1.5, NaN, Infinity])("refuses contradictory or invalid atom_count %s", count => {
    const f = setup(); f.project.entries[2].atom_count = count;
    expect(() => canonicalEntrySelection(f.project, f.request("B", "A"))).toThrow(/Current entry membership.*Reload/);
  });

  it("refuses positive count with empty membership instead of treating it as a known-empty entry", () => {
    const f = setup(); f.project.entries[1].atom_count = 1;
    expect(() => canonicalEntrySelection(f.project, f.request("B", "empty"))).toThrow(/Current entry membership.*Reload/);
  });

  it.each([null, "", undefined])("refuses unavailable or malformed current artifact %s for nonempty canonical membership", artifact => {
    const f = setup(); f.project.entries[2].current_artifact_id = artifact as Entry["current_artifact_id"];
    expect(() => canonicalEntrySelection(f.project, f.request("B", "A"))).toThrow(/Current entry membership.*Reload/);
  });

  it("does not mutate frozen canonical project/row inputs or alias molecular membership into its result", () => {
    const f = setup(), requested = f.request("B", "A", "empty"), original: Project = structuredClone(f.project);
    f.project.entries.forEach(entry => { Object.freeze(entry.atom_ids); Object.freeze(entry); }); Object.freeze(f.project.entries); Object.freeze(f.project);
    requested.forEach(Object.freeze); Object.freeze(requested);
    const result = canonicalEntrySelection(f.project, requested); result.atoms[0].atom_id = 999;
    expect(f.project).toEqual(original); expect(requested).toEqual(f.request("B", "A", "empty"));
  });
});
