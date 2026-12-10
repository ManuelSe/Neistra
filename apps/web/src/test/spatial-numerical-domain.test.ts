import { describe, expect, it } from "vitest";
import { assertSpatialNumericalDomain } from "../selection/spatialNumericalDomain";
import type { SpatialAtom } from "../selection/spatial";

const atom = (coordinates: [number, number, number], atomId = 0): SpatialAtom => ({ structureId: "declared", atomId, residueId: null, coordinates });
const pair = (x: number) => [atom([0, 0, 0]), atom([x, 0, 0], 7)];

describe("ordinary squared-distance numerical qualification", () => {
  it.each([0, 4])("accepts ordinary4angstrom and coincident positions at cutoff %s", distance => {
    expect(() => assertSpatialNumericalDomain([atom([0, 0, 0]), atom([4, 0, 0], 7), atom([0, 0, 0], 9)], distance)).not.toThrow();
  });
  it("accepts identical huge coordinates and zero axis ranges without changing inputs", () => {
    const atoms = Object.freeze([Object.freeze(atom(Object.freeze([1e308, -1e308, 1e308]) as unknown as [number, number, number]))]);
    expect(() => assertSpatialNumericalDomain(atoms, 0)).not.toThrow();
    expect(atoms[0].coordinates).toEqual([1e308, -1e308, 1e308]);
  });
  it("accepts the exact smallest-normal squared separation and cutoff", () => {
    // 2^-511 squared is exactly2^-1022, independently specified binary64 normal boundary.
    expect(() => assertSpatialNumericalDomain(pair(2 ** -511), 2 ** -511)).not.toThrow();
  });
  it("refuses the representable separation just below the normal-square boundary", () => {
    const below = 2 ** -511 * (1 - Number.EPSILON);
    expect(() => assertSpatialNumericalDomain(pair(below), 4)).toThrow(/numerical range/);
    expect(() => assertSpatialNumericalDomain(pair(4), below)).toThrow(/numerical range/);
  });
  it.each([2 ** -512, Number.MIN_VALUE])("refuses a positive cutoff with subnormal or zero square %s", distance => {
    expect(() => assertSpatialNumericalDomain([atom([0, 0, 0])], distance)).toThrow(/numerical range/);
  });
  it.each([2 ** -512, Number.MIN_VALUE])("refuses a distinct coordinate gap with subnormal or zero square %s", delta => {
    expect(() => assertSpatialNumericalDomain(pair(delta), 4)).toThrow(/numerical range/);
  });
  it("examines adjacent unique values even when the full range is ordinary", () => {
    expect(() => assertSpatialNumericalDomain([...pair(4), atom([2 ** -512, 0, 0], 9)], 4)).toThrow(/numerical range/);
  });
  it.each([Infinity, NaN, -1, 1e308])("refuses invalid or overflowing cutoff %s", distance => {
    expect(() => assertSpatialNumericalDomain(pair(4), distance)).toThrow(/numerical range/);
  });
  it("refuses an overflowing axis subtraction or square", () => {
    expect(() => assertSpatialNumericalDomain([atom([-1e308, 0, 0]), atom([1e308, 0, 0], 7)], 4)).toThrow(/numerical range/);
    expect(() => assertSpatialNumericalDomain(pair(1e155), 4)).toThrow(/numerical range/);
  });
  it("refuses a finite per-axis square whose ordinary three-axis envelope overflows", () => {
    // Each1e154 square is1e308; adding two such positive terms overflows.
    const atoms = [atom([0, 0, 0]), atom([1e154, 0, 0], 1), atom([0, 1e154, 0], 2), atom([0, 0, 1e154], 3)];
    expect(() => assertSpatialNumericalDomain(atoms, 4)).toThrow(/numerical range/);
  });
  it("retains the accepted conservative refusal when no pair realizes the full envelope", () => {
    // Every pair differs on two axes: squared separation1.28e308 remains finite.
    // Three independent squared ranges sum to1.92e308, beyond binary64 capacity.
    const x = 8e153, atoms = [atom([0, 0, 0]), atom([x, x, 0], 1), atom([x, 0, x], 2), atom([0, x, x], 3)];
    expect(Number.isFinite(2 * x * x)).toBe(true);
    expect(() => assertSpatialNumericalDomain(atoms, 4)).toThrow(/numerical range/);
  });
  it.each([{ values: [NaN, 0, 0] }, { values: [Infinity, 0, 0] }, { values: [0, 0] }, { values: Array<number>(3) }])("refuses nonfinite or incomplete coordinates %#", ({ values }) => {
    expect(() => assertSpatialNumericalDomain([atom(values as [number, number, number])], 4)).toThrow();
  });
});
