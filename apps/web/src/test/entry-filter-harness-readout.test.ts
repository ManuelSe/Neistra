import { describe, expect, it } from "vitest";
import type { FilterCell, GuardedEntryFacts } from "../entryFilters/types";
import { readHarnessCell } from "./entryFilterHarnessReadout";

const descriptorId = "tpsa";
function current(missing: "pending" | "unavailable", cell?: FilterCell): GuardedEntryFacts {
  return { state: "current", modelStatus: "qualified", containsFormallyChargedAtoms: false,
    cells: new Map(cell ? [[descriptorId, cell]] : []), missing, reason: missing === "unavailable" ? "Update stopped" : null };
}

describe("effective guarded-cell test readout", () => {
  const sparse: [string, GuardedEntryFacts | undefined, "missing" | "pending" | "unavailable"][] = [
    ["current pending fallback", current("pending"), "pending"],
    ["paused current fallback", current("unavailable"), "unavailable"],
    ["unverified pending fallback", { state: "unverified", cells: new Map() }, "pending"],
    ["pending row", { state: "pending", reason: "Reading current source" }, "pending"],
    ["unavailable row", { state: "unavailable", reason: "Source is unsupported" }, "unavailable"],
    ["absent authority", undefined, "missing"],
  ];
  it.each(sparse)("reads %s without fabricating a number", (_name, facts, state) => {
    const before = structuredClone(facts);
    expect(readHarnessCell(facts, descriptorId)).toEqual({ descriptorId, state, value: null });
    expect(facts).toEqual(before);
  });
  it.each([0, -0, 20.23])("preserves the exact ready value %s ahead of a paused fallback", value => {
    const facts = current("unavailable", { state: "ready", value }), before = structuredClone(facts);
    const observed = readHarnessCell(facts, descriptorId);
    expect(observed.state).toBe("ready"); expect(Object.is(observed.value, value)).toBe(true);
    expect(facts).toEqual(before);
  });
  it.each(["pending", "unavailable"] as const)("retains explicit %s cells ahead of the opposite fallback", state => {
    const facts = current(state === "pending" ? "unavailable" : "pending", { state, reason: "Actual cell outcome" });
    expect(readHarnessCell(facts, descriptorId)).toEqual({ descriptorId, state, value: null });
  });
  it.each(["pending", "unavailable"] as const)("retains descriptor-local %s without qualified scientific headers", state => {
    const facts: GuardedEntryFacts = { state: "unverified", cells: new Map([[descriptorId, { state, reason: "Actual local outcome" }]]) };
    expect(readHarnessCell(facts, descriptorId)).toEqual({ descriptorId, state, value: null });
  });
  it("does not borrow a different descriptor's ready value", () => {
    const facts = current("pending", { state: "ready", value: 20.23 });
    expect(readHarnessCell(facts, "molecular_weight")).toEqual({ descriptorId: "molecular_weight", state: "pending", value: null });
  });
});
