import { describe, expect, it } from "vitest";
import metadata from "../../../../tests/fixtures/profiles/registry.json";
import { parseProfileRegistry } from "../ligandProfiles/validate";
import { addFilterRange, applyFilterPreset, browseFilterPreset, createFilterCriteria, editRangeDraft,
  removeFilterDomain, setFilterName, setRangeEnabled } from "../entryFilters/criteria";
import { entryComparator, projectFilterEntries } from "../entryFilters/project";
import type { FilterCell, FilterCriteria, FilterEntryMetadata, GuardedEntryFacts, UnreadyFilterCell } from "../entryFilters/types";

const registry = parseProfileRegistry(metadata);
const entry = (id: string, name = id): FilterEntryMetadata => ({ id, name, structure_type: "ligand", atom_count: 4, modified_at: "2026-11-25T12:00:00Z" });
function facts(values: Record<string, number> = {}, patch: Partial<Extract<GuardedEntryFacts, { state: "current" }>> = {}): GuardedEntryFacts {
  const cells = new Map<string, FilterCell>(Object.entries(values).map(([id, value]) => [id, { state: "ready", value }]));
  return { state: "current", modelStatus: "qualified", containsFormallyChargedAtoms: false, missing: "pending", reason: null, cells, ...patch };
}
function range(descriptorId = "molecular_weight", maximum = "400", inclusive = false): FilterCriteria {
  let state = addFilterRange(createFilterCriteria(), descriptorId, registry).state;
  state = editRangeDraft(state, descriptorId, { maximum, maximumInclusive: inclusive }).state;
  return setRangeEnabled(state, descriptorId, true).state;
}
function preset(profileId = "teague-lead-range") {
  return applyFilterPreset(browseFilterPreset(createFilterCriteria(), profileId, registry).state, registry).state;
}

describe("exact committed filter projection", () => {
  it.each([
    ["399.99999999999994", false, "matching"], ["400", false, "excluded"], ["400.00000000000006", false, "excluded"],
    ["399.99999999999994", true, "matching"], ["400", true, "matching"], ["400.00000000000006", true, "excluded"],
  ] as const)("uses exact MW %s, inclusive=%s without display rounding", (value, inclusive, bucket) => {
    const result = projectFilterEntries([{ entry: entry("a"), facts: facts({ molecular_weight: Number(value) }) }], range("molecular_weight", "400", inclusive));
    expect(result.rows[0].bucket).toBe(bucket);
  });
  it("keeps true zero and negative qualified signed values numeric", () => {
    const criteria = range("formal_charge", "0", true);
    const result = projectFilterEntries([
      { entry: entry("negative"), facts: facts({ formal_charge: -2 }, { containsFormallyChargedAtoms: true }) },
      { entry: entry("zero"), facts: facts({ formal_charge: 0 }) },
      { entry: entry("missing"), facts: { state: "unavailable", reason: "Charge unknown" } },
    ], criteria);
    expect(result.counts).toEqual({ matching: 2, excluded: 0, pending: 0, unavailable: 1, total: 3 });
  });
  it("partitions every entry with numeric violation before unavailability before pending", () => {
    let criteria = range();
    criteria = addFilterRange(criteria, "hbd", registry).state;
    criteria = editRangeDraft(criteria, "hbd", { maximum: "5" }).state;
    criteria = setRangeEnabled(criteria, "hbd", true).state;
    const result = projectFilterEntries([
      { entry: entry("match"), facts: facts({ molecular_weight: 200, hbd: 2 }) },
      { entry: entry("exclude"), facts: facts({ molecular_weight: 400 }) },
      { entry: entry("pending"), facts: facts({ molecular_weight: 200 }) },
      { entry: entry("unavailable"), facts: facts({}, { cells: new Map([["hbd", { state: "unavailable", reason: "Unsupported model" }]]) }) },
    ], criteria);
    expect(result.rows.map(item => [item.entry.id, item.bucket])).toEqual([
      ["match", "matching"], ["exclude", "excluded"], ["pending", "pending"], ["unavailable", "unavailable"],
    ]);
    expect(result.counts).toEqual({ matching: 1, excluded: 1, pending: 1, unavailable: 1, total: 4 });
  });
  it("does not let unrelated pending or terminal outcomes change active ready conditions", () => {
    const current = facts({ molecular_weight: 200 }, { cells: new Map([
      ["molecular_weight", { state: "ready", value: 200 }], ["hbd", { state: "unavailable", reason: "Not requested" }],
    ]), missing: "unavailable" });
    expect(projectFilterEntries([{ entry: entry("a"), facts: current }], range()).counts.matching).toBe(1);
  });
  it("keeps unverified descriptor failures local while new required work remains pending", () => {
    const unverified: GuardedEntryFacts = { state: "unverified", cells: new Map([
      ["molecular_weight", { state: "unavailable", reason: "MW request failed." }],
    ]) };
    const input = [{ entry: entry("a"), facts: unverified }];
    expect(projectFilterEntries(input, range()).rows[0].bucket).toBe("unavailable");
    expect(projectFilterEntries(input, range("tpsa", "100")).rows[0].bucket).toBe("pending");
    expect(projectFilterEntries(input, createFilterCriteria()).rows[0].bucket).toBe("matching");
  });
  it.each([
    [[], "pending"],
    [[["molecular_weight", { state: "unavailable", reason: "MW failed." }]], "pending"],
    [[["calculated_logp", { state: "unavailable", reason: "LogP failed." }]], "pending"],
    [[["molecular_weight", { state: "pending", reason: "MW pending." }],
      ["calculated_logp", { state: "unavailable", reason: "LogP failed." }]], "pending"],
    [[["molecular_weight", { state: "unavailable", reason: "MW failed." }],
      ["calculated_logp", { state: "unavailable", reason: "LogP failed." }]], "unavailable"],
  ] as const)("uses alternative unverified header carriers: %j", (outcomes, bucket) => {
    let criteria = preset();
    for (const item of criteria.ranges) criteria = setRangeEnabled(criteria, item.descriptorId, false).state;
    const cells = new Map<string, UnreadyFilterCell>(outcomes);
    expect(projectFilterEntries([{ entry: entry("a"), facts: { state: "unverified", cells } }], criteria).rows[0].bucket).toBe(bucket);
  });
  it("does not turn an empty unverified carrier list into a vacuous domain success", () => {
    let criteria = preset();
    for (const item of criteria.ranges) criteria = setRangeEnabled(criteria, item.descriptorId, false).state;
    criteria = { ...criteria, domain: { ...criteria.domain!, descriptorIds: [] } };
    expect(projectFilterEntries([{ entry: entry("a"), facts: { state: "unverified", cells: new Map() } }], criteria).rows[0].bucket)
      .toBe("pending");
  });
  it("cannot grant numbers from an internally malformed unverified cell", () => {
    const invalid = { state: "unverified", cells: new Map([["molecular_weight", { state: "ready", value: 200 }]]) };
    const result = projectFilterEntries([{ entry: entry("a"), facts: invalid as unknown as GuardedEntryFacts }], range());
    expect(result.rows[0].bucket).toBe("unavailable");
    expect(result.rows[0].reasons[0].detail).toBe("Required value unavailable.");
  });
  it("matches unresolved entries when there are no active property or domain conditions", () => {
    const source = Object.freeze({ ...entry("a", "Current pose"), original_filename: "ethanol.mol" });
    const row = { entry: source, facts: { state: "unavailable" as const, reason: "Choose a ligand" } };
    expect(projectFilterEntries([row], createFilterCriteria()).counts.matching).toBe(1);
    expect(projectFilterEntries([row], setFilterName(createFilterCriteria(), "ethanol")).counts.excluded).toBe(1);
    const named = setFilterName(createFilterCriteria(), "current, absent");
    expect(projectFilterEntries([row], named).counts.matching).toBe(1);
    const renamed = { ...row, entry: { ...source, name: "Renamed pose" } };
    expect(projectFilterEntries([renamed], named).counts.excluded).toBe(1);
    expect(source.name).toBe("Current pose");
  });
  it("keeps independent name/type failures Excluded even when facts are unavailable", () => {
    const criteria = { ...setFilterName(range(), "other"), type: "protein" as const };
    const result = projectFilterEntries([{ entry: entry("a"), facts: { state: "unavailable", reason: "No ligand" } }], criteria);
    expect(result.rows[0].bucket).toBe("excluded");
    expect(result.rows[0].reasons.map(reason => reason.code)).toEqual(["name", "type"]);
  });
  it.each([true, null] as const)("does not infer Teague absence of charge from net zero/presence=%s", charged => {
    const criteria = preset();
    const current = facts({ molecular_weight: 200, calculated_logp: 2, formal_charge: 0 }, { containsFormallyChargedAtoms: charged });
    expect(projectFilterEntries([{ entry: entry("a"), facts: current }], criteria).rows[0].bucket).toBe("unavailable");
    const fail = facts({ molecular_weight: 400, calculated_logp: 2, formal_charge: 0 }, { containsFormallyChargedAtoms: charged });
    expect(projectFilterEntries([{ entry: entry("a"), facts: fail }], criteria).rows[0].bucket).toBe("excluded");
  });
  it("uses domain-only charge evidence without treating unavailable carrier values as hidden predicates", () => {
    let criteria = preset();
    for (const item of criteria.ranges) criteria = setRangeEnabled(criteria, item.descriptorId, false).state;
    const current = facts({}, { modelStatus: "unavailable", containsFormallyChargedAtoms: false,
      cells: new Map([["molecular_weight", { state: "unavailable", reason: "Graph unavailable" }],
        ["calculated_logp", { state: "unavailable", reason: "Graph unavailable" }]]) });
    expect(projectFilterEntries([{ entry: entry("a"), facts: current }], criteria).rows[0].bucket).toBe("matching");
  });
  it("makes an explicit graph-domain extra removable without dropping mandatory value qualification", () => {
    let criteria = preset("ro5");
    for (const item of criteria.ranges) criteria = setRangeEnabled(criteria, item.descriptorId, false).state;
    const current = facts({ heavy_atom_count: 8 }, { modelStatus: "unavailable" });
    expect(projectFilterEntries([{ entry: entry("a"), facts: current }], criteria).rows[0].bucket).toBe("unavailable");
    criteria = removeFilterDomain(criteria);
    criteria = addFilterRange(criteria, "heavy_atom_count", registry).state;
    criteria = editRangeDraft(criteria, "heavy_atom_count", { maximum: "10" }).state;
    criteria = setRangeEnabled(criteria, "heavy_atom_count", true).state;
    expect(projectFilterEntries([{ entry: entry("a"), facts: current }], criteria).rows[0].bucket).toBe("matching");
  });
  it("distinguishes missing current domain evidence from terminal unknown charge", () => {
    const criteria = preset();
    const pending = projectFilterEntries([{ entry: entry("a"), facts: { state: "pending", reason: "Updating" } }], criteria);
    expect(pending.rows[0].bucket).toBe("pending");
    const terminal = projectFilterEntries([{ entry: entry("a"), facts: { state: "unavailable", reason: "Update stopped" } }], criteria);
    expect(terminal.rows[0].bucket).toBe("unavailable");
  });
  it("fails closed for an internal nonfinite ready cell rather than treating it as zero", () => {
    const result = projectFilterEntries([{ entry: entry("a"), facts: facts({ molecular_weight: NaN }) }], range());
    expect(result.rows[0].bucket).toBe("unavailable");
  });
  it("preserves every legacy sort mode and ID ties without mutating entry order", () => {
    const items = [entry("b", "Same"), entry("a", "Same")];
    for (const sort of ["name", "type", "atoms", "modified"] as const) {
      expect([...items].sort(entryComparator(sort)).map(item => item.id)).toEqual(["a", "b"]);
    }
    const varied = [entry("a", "Alpha"), { ...entry("z", "Zulu"), structure_type: "protein" as const, atom_count: 9, modified_at: "2026-11-26T12:00:00Z" }];
    expect([...varied].sort(entryComparator("atoms")).map(item => item.id)).toEqual(["z", "a"]);
    expect([...varied].sort(entryComparator("modified")).map(item => item.id)).toEqual(["z", "a"]);
    expect([...varied].sort(entryComparator("type")).map(item => item.id)).toEqual(["a", "z"]);
    expect(items.map(item => item.id)).toEqual(["b", "a"]);
  });
  it("provides one empty exhaustive result and rejects duplicate row identity", () => {
    expect(projectFilterEntries([], createFilterCriteria()).counts).toEqual({ matching: 0, excluded: 0, pending: 0, unavailable: 0, total: 0 });
    const row = { entry: entry("a"), facts: facts() };
    expect(() => projectFilterEntries([row, row], createFilterCriteria())).toThrow("Duplicate");
  });
});
