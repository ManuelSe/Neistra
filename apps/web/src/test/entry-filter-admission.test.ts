import { describe, expect, it } from "vitest";
import { createPropertyAdmission } from "../entryFilters/admission";

const candidates = (...atoms: number[]) => atoms.map((atomCount, index) => ({
  entryId: `entry-${index}`, atomCount, attempt: Object.freeze({}),
}));

describe("ordered property admission", () => {
  it.each([1, 8_192, 8_193, 16_384])("admits a legal %i-atom first source", count => {
    expect(createPropertyAdmission(32, 16_384)(candidates(count))).toEqual(["entry-0"]);
  });
  it("handles empty input and exact entry and atom boundaries without reordering", () => {
    const admit = createPropertyAdmission(2, 16_384);
    expect(admit([])).toEqual([]);
    expect(admit(candidates(8_192, 8_192, 1))).toEqual(["entry-0", "entry-1"]);
    expect(admit(candidates(1, 1, 1))).toEqual(["entry-0", "entry-1"]);
  });
  it("defers a large source as a stable prefix and eventually covers all candidates", () => {
    const original = candidates(1, 16_384, 1, 8_192, 8_193, 1);
    const before = structuredClone(original), admit = createPropertyAdmission(32, 16_384);
    let remaining = [...original];
    const waves: (readonly string[])[] = [];
    while (remaining.length) {
      const ids = admit(remaining);
      expect(ids.length).toBeGreaterThan(0);
      expect(ids).toEqual(remaining.slice(0, ids.length).map(row => row.entryId));
      waves.push(ids); remaining = remaining.slice(ids.length);
    }
    expect(waves.flat()).toEqual(original.map(row => row.entryId));
    expect(waves[0]).toEqual(["entry-0"]);
    expect(waves[1]).toEqual(["entry-1"]);
    expect(original).toEqual(before);
  });
  it.each([[0, 16_384], [201, 16_384], [1.5, 16_384], [32, 8_192], [32, 65_537], [32, NaN]])(
    "rejects unsupported limits %s/%s", (entries, atoms) => {
      expect(() => createPropertyAdmission(entries, atoms)).toThrow();
    });
  it.each([0, -1, 1.5, 16_385, NaN])("refuses an ineligible %s-atom source", count => {
    expect(() => createPropertyAdmission(32, 16_384)(candidates(count))).toThrow();
  });
});
