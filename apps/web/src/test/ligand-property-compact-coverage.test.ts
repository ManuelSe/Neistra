import { describe, expect, it } from "vitest";
import { mergeCompactPropertyCoverage, removeCompactPropertyCells } from "../ligandProperties/coverage";
import type { DescriptorReport } from "../ligandProperties/types";
import { propertyResult, propertyTarget } from "./ligand-properties-fixtures";

const report = () => propertyResult().entries[0].report!;
const registry = propertyTarget().registry;
function compact(value: DescriptorReport) {
  const result = mergeCompactPropertyCoverage(null, value, registry);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.reason);
  return result.coverage;
}
function subset(value: DescriptorReport, ids: string[]): DescriptorReport {
  return { ...value, coverage: value.coverage.filter(id => ids.includes(id)),
    values: value.values.filter(item => ids.includes(item.descriptor_id)) };
}

describe("compact READ-qualified property coverage", () => {
  it("unions compatible partial coverage without retaining producer provenance", () => {
    const first = compact(subset(report(), ["molecular_weight"]));
    const next = mergeCompactPropertyCoverage(first, subset(report(), ["tpsa"]), registry);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.reusedCohort).toBe(true);
    expect(next.coverage.values.map(item => item.descriptor_id)).toEqual(["molecular_weight", "tpsa"]);
    expect(next.coverage).not.toHaveProperty("provenance");
    expect(next.coverage.cohort).not.toHaveProperty("provenance");
    expect(Object.isFrozen(next.coverage)).toBe(true);
    expect(Object.isFrozen(next.coverage.values)).toBe(true);
  });
  it.each(["input_hash", "model_status", "contains_formally_charged_atoms"] as const)("replaces a distinct %s cohort", key => {
    const first = compact(subset(report(), ["heavy_atom_count"]));
    const incoming = subset(report(), ["heavy_atom_count"]);
    if (key === "input_hash") incoming.input_hash = "c".repeat(64);
    if (key === "model_status") { incoming.model_status = "unavailable"; incoming.model_reason = "Graph unavailable."; }
    if (key === "contains_formally_charged_atoms") incoming.contains_formally_charged_atoms = true;
    const next = mergeCompactPropertyCoverage(first, incoming, registry);
    expect(next.ok).toBe(true);
    if (next.ok) { expect(next.reusedCohort).toBe(false); expect(next.coverage.cohort[key]).toBe(incoming[key]); }
  });
  it("drops old graph values on a coherent unavailable-model replacement", () => {
    const first = compact(report()), incoming = subset(report(), ["heavy_atom_count"]);
    incoming.model_status = "unavailable"; incoming.model_reason = "Aromatic input unavailable.";
    const next = mergeCompactPropertyCoverage(first, incoming, registry);
    expect(next.ok).toBe(true);
    if (next.ok) expect(next.coverage.values.map(item => item.descriptor_id)).toEqual(["heavy_atom_count"]);
    expect(first.values.map(item => item.descriptor_id)).toEqual(["heavy_atom_count", "molecular_weight", "tpsa"]);
  });
  it.each(["unavailable", "error"] as const)("preserves original %s status and reason", status => {
    const incoming = report();
    incoming.values[1] = { descriptor_id: "molecular_weight", status, value: null, reason: "Exact producer reason." };
    const next = compact(incoming);
    expect(next.values[1]).toEqual(incoming.values[1]);
  });
  it.each(["pending", "stopped", "transport_error"])("rejects local %s as producer coverage", status => {
    const incoming = report();
    const invalid = { ...incoming, values: incoming.values.map(item => ({ ...item, status, value: null, reason: "Update stopped" })) };
    expect(mergeCompactPropertyCoverage(compact(report()), invalid, registry)).toMatchObject({ ok: false });
  });
  it("supersedes only requested scientific cells without fabricating terminal values", () => {
    const before = compact(report()), after = removeCompactPropertyCells(before, ["molecular_weight"]);
    expect(after?.values.map(item => item.descriptor_id)).toEqual(["heavy_atom_count", "tpsa"]);
    expect(after?.cohort).toBe(before.cohort);
    expect(before.values).toHaveLength(3);
    expect(removeCompactPropertyCells(before, ["absent"])).toBe(before);
    expect(removeCompactPropertyCells(null, ["molecular_weight"])).toBeNull();
  });
});
