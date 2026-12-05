import { describe, expect, it, vi } from "vitest";
import metadata from "../../../../tests/fixtures/profiles/registry.json";
import { parseProfileRegistry } from "../ligandProfiles/validate";
import { addFilterRange, applyFilterPreset, browseFilterPreset, clearNameAndPropertyCriteria, clearPropertyCriteria,
  createFilterCriteria, editRangeDraft, filterDependencies, filterPlotDomain, matchesEntryName, normalizeNameTerms,
  parseNumericDraft, removeFilterDomain, removeFilterRange, resetFilterPreset, resetFilterRange, setFilterName,
  setRangeEnabled } from "../entryFilters/criteria";
import type { CriteriaTransition, FilterCriteria } from "../entryFilters/types";

const registry = parseProfileRegistry(metadata);
function accepted(result: CriteriaTransition): FilterCriteria {
  expect(result.error).toBeNull(); expect(result.ok).toBe(true); return result.state;
}
function applied(profileId = "teague-lead-range") {
  return accepted(applyFilterPreset(accepted(browseFilterPreset(createFilterCriteria(), profileId, registry)), registry));
}

describe("filter name intent", () => {
  it("preserves raw text while deriving trimmed, deduplicated case-insensitive OR terms", () => {
    const raw = "  ALPHA, , beta ,alpha,, ";
    const state = setFilterName(createFilterCriteria(), raw);
    expect(state.name).toBe(raw); expect(normalizeNameTerms(raw)).toEqual(["alpha", "beta"]);
    expect(matchesEntryName("Beta pose", normalizeNameTerms(raw))).toBe(true);
    expect(matchesEntryName("Gamma pose", normalizeNameTerms(raw))).toBe(false);
    expect(normalizeNameTerms(" ,  ,")).toEqual([]); expect(matchesEntryName("anything", [])).toBe(true);
  });
});

describe("complete numeric drafts and reversible ranges", () => {
  it.each(["", "   "])("never converts blank %j to zero", text => {
    expect(parseNumericDraft(text)).toEqual({ value: null, error: null });
  });
  it.each(["-", "+", ".", "1e", "1e-", "3g", "0x10", "NaN", "Infinity", "1e999"])("rejects incomplete/nonfinite %s", text => {
    expect(parseNumericDraft(text).error).toBeTruthy(); expect(parseNumericDraft(text).value).toBeNull();
  });
  it.each([[" -2 ", -2], [".5", 0.5], ["1.25e2", 125], ["+0", 0]] as const)("parses complete %s without rounding", (text, value) => {
    expect(parseNumericDraft(text)).toEqual({ value, error: null });
  });
  it("adds a disabled empty row without using its display domain as limits", () => {
    const state = accepted(addFilterRange(createFilterCriteria(), "molecular_weight", registry));
    expect(state.ranges).toEqual([{ descriptorId: "molecular_weight", enabled: false, minimum: null, maximum: null }]);
    expect(state.drafts.molecular_weight.minimum).toBe("");
    const enabled = setRangeEnabled(state, "molecular_weight", true);
    expect(enabled.ok).toBe(false); expect(enabled.state.ranges).toBe(state.ranges);
    expect(filterDependencies(enabled.state, registry)).toEqual([]);
  });
  it("retains the last applied predicate for invalid edits and clearing its last bound", () => {
    let state = accepted(addFilterRange(createFilterCriteria(), "molecular_weight", registry));
    state = accepted(editRangeDraft(state, "molecular_weight", { maximum: "400" }));
    state = accepted(setRangeEnabled(state, "molecular_weight", true));
    const ranges = state.ranges;
    for (const text of ["-", "", "1e", "Infinity"]) {
      const next = editRangeDraft(state, "molecular_weight", { maximum: text });
      expect(next.ok).toBe(false); expect(next.state.ranges).toBe(ranges);
      expect(next.state.ranges[0].enabled).toBe(true); expect(next.state.drafts.molecular_weight.maximum).toBe(text);
      expect(next.state.drafts.molecular_weight.error).toBeTruthy();
      expect(filterDependencies(next.state, registry)).toEqual(["molecular_weight"]);
    }
    const disabled = accepted(setRangeEnabled(state, "molecular_weight", false));
    expect(disabled.ranges[0].maximum?.value).toBe(400); expect(filterDependencies(disabled, registry)).toEqual([]);
    expect(removeFilterRange(disabled, "molecular_weight").ranges).toEqual([]);
  });
  it("rejects reversed or strictly empty intervals while allowing equal inclusive endpoints", () => {
    let state = accepted(addFilterRange(createFilterCriteria(), "molecular_weight", registry));
    state = accepted(editRangeDraft(state, "molecular_weight", { minimum: "400", maximum: "400" }));
    state = accepted(setRangeEnabled(state, "molecular_weight", true));
    for (const patch of [{ minimum: "401" }, { minimumInclusive: false }, { maximumInclusive: false }]) {
      const next = editRangeDraft(state, "molecular_weight", patch);
      expect(next.ok).toBe(false); expect(next.state.ranges).toBe(state.ranges);
    }
    expect(state.ranges[0].minimum).toEqual({ value: 400, inclusive: true });
    expect(state.ranges[0].maximum).toEqual({ value: 400, inclusive: true });
  });
  it("preserves the applied profile when only numeric formatting changes", () => {
    const state = applied("ro5");
    const next = accepted(editRangeDraft(state, "molecular_weight", { maximum: "500.000" }));
    expect(next.ranges).toBe(state.ranges); expect(next.appliedProfileId).toBe("ro5");
    expect(next.drafts.molecular_weight.maximum).toBe("500.000");
  });
  it("expands the display scale for valid limits without adding implicit constraints", () => {
    let state = accepted(addFilterRange(createFilterCriteria(), "molecular_weight", registry));
    state = accepted(editRangeDraft(state, "molecular_weight", { minimum: "-10", maximum: "2000" }));
    const definition = registry.descriptors.find(item => item.id === "molecular_weight")!;
    expect(filterPlotDomain(definition, state.ranges[0])).toEqual([-10, 2000]);
    expect(definition.plot_domain).toEqual([0, 1000]); expect(state.ranges[0].enabled).toBe(false);
  });
  it.each([
    [{ minimum: "2000" }, [0, 2000]],
    [{ maximum: "-10" }, [-10, 1000]],
  ])("includes a one-sided limit outside either metadata endpoint: %j", (draft, expected) => {
    let state = accepted(addFilterRange(createFilterCriteria(), "molecular_weight", registry));
    state = accepted(editRangeDraft(state, "molecular_weight", draft));
    const definition = registry.descriptors.find(item => item.id === "molecular_weight")!;
    expect(filterPlotDomain(definition, state.ranges[0])).toEqual(expected);
    expect(state.ranges[0].enabled).toBe(false);
    expect(definition.plot_domain).toEqual([0, 1000]);
  });
});

describe("browsing, applied criteria and retained reset definitions", () => {
  it("browses dependencies without changing manual applied bounds", () => {
    let state = accepted(addFilterRange(createFilterCriteria(), "formal_charge", registry));
    state = accepted(editRangeDraft(state, "formal_charge", { minimum: "-2", maximum: "2" }));
    state = accepted(setRangeEnabled(state, "formal_charge", true));
    const next = accepted(browseFilterPreset(state, "veber", registry));
    expect(next.ranges).toBe(state.ranges); expect(next.domain).toBeNull(); expect(next.resetPreset).toBeNull();
    expect(filterDependencies(next, registry)).toEqual(["formal_charge", "tpsa", "rotatable_bond_count"]);
  });
  it("applies exact preset limits and preserves domain-only carrier demand", () => {
    let state = applied();
    expect(state.appliedProfileId).toBe("teague-lead-range");
    expect(state.ranges.find(item => item.descriptorId === "molecular_weight")).toMatchObject({
      enabled: true, maximum: { value: 350, inclusive: true },
    });
    expect(state.domain?.condition).toBe("no_formally_charged_atoms");
    for (const range of state.ranges) state = accepted(setRangeEnabled(state, range.descriptorId, false));
    state = accepted(browseFilterPreset(state, null, registry));
    expect(state.appliedProfileId).toBeNull();
    expect(filterDependencies(state, registry)).toEqual(["molecular_weight", "calculated_logp"]);
    const removed = removeFilterDomain(state);
    expect(removed.ranges).toBe(state.ranges); expect(filterDependencies(removed, registry)).toEqual([]);
    const reset = accepted(resetFilterPreset(removed, registry));
    expect(reset.appliedProfileId).toBe("teague-lead-range");
    expect(reset.domain?.condition).toBe("no_formally_charged_atoms"); expect(reset.ranges.every(item => item.enabled)).toBe(true);
  });
  it("keeps Reset tied to the applied definition while another preset is browsed", () => {
    let state = applied("ro5");
    state = accepted(editRangeDraft(state, "molecular_weight", { maximum: "450" }));
    state = accepted(browseFilterPreset(state, "veber", registry));
    expect(state.appliedProfileId).toBeNull(); expect(state.resetPreset?.profileId).toBe("ro5");
    const reset = accepted(resetFilterPreset(state, registry));
    expect(reset.browsedProfileId).toBe("veber"); expect(reset.appliedProfileId).toBe("ro5");
    expect(reset.ranges.find(item => item.descriptorId === "molecular_weight")?.maximum?.value).toBe(500);
  });
  it("resets one range without reinstating a removed extra domain or profile claim", () => {
    let state = removeFilterDomain(applied("ro5"));
    state = accepted(editRangeDraft(state, "molecular_weight", { maximum: "450" }));
    state = accepted(resetFilterRange(state, "molecular_weight"));
    expect(state.ranges.find(item => item.descriptorId === "molecular_weight")?.maximum?.value).toBe(500);
    expect(state.domain).toBeNull(); expect(state.appliedProfileId).toBeNull();
    const custom = accepted(addFilterRange(createFilterCriteria(), "formal_charge", registry));
    expect(accepted(resetFilterRange(custom, "formal_charge")).ranges[0]).toEqual({
      descriptorId: "formal_charge", enabled: false, minimum: null, maximum: null,
    });
  });
  it("preserves independent type/sort and raw name on scoped property clear", () => {
    const state = { ...setFilterName(applied(), "  custom, text "), type: "protein" as const, sort: "modified" as const };
    const propertyClear = clearPropertyCriteria(state);
    expect(propertyClear).toMatchObject({ name: state.name, type: "protein", sort: "modified", domain: null, ranges: [] });
    expect(propertyClear.resetPreset).toBe(state.resetPreset);
    const fullScopedClear = clearNameAndPropertyCriteria(state);
    expect(fullScopedClear).toMatchObject({ name: "", type: "protein", sort: "modified", domain: null, ranges: [] });
  });
  it("does not resume or acquire work during pure intent transitions", () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const original = applied();
      const edited = accepted(editRangeDraft(original, "molecular_weight", { maximum: "340" }));
      clearNameAndPropertyCriteria(accepted(resetFilterPreset(edited, registry)));
      expect(fetch).not.toHaveBeenCalled(); expect(original.ranges.find(item => item.descriptorId === "molecular_weight")?.maximum?.value).toBe(350);
    } finally { fetch.mockRestore(); }
  });
  it("keeps parsed preset Apply and Reset independent of later caller-input mutations", () => {
    const input = structuredClone(metadata), parsed = parseProfileRegistry(input);
    let current = accepted(applyFilterPreset(accepted(browseFilterPreset(createFilterCriteria(), "teague-lead-range", parsed)), parsed));
    const caller = input.profiles.find(item => item.id === "teague-lead-range")!.default_filter_ranges
      .find(item => item.descriptor_id === "molecular_weight")!;
    if (!caller.minimum || !caller.maximum) throw new Error("The fixture requires both molecular-weight bounds.");
    caller.minimum.value = 123; caller.minimum.inclusive = false;
    caller.maximum.value = 999; caller.maximum.inclusive = false;
    const applied = current.ranges.find(item => item.descriptorId === "molecular_weight")!;
    expect(applied.minimum).toEqual({ value: 100, inclusive: true });
    expect(applied.maximum).toEqual({ value: 350, inclusive: true });
    expect(Object.isFrozen(applied.minimum)).toBe(true); expect(Object.isFrozen(applied.maximum)).toBe(true);
    expect(Reflect.set(applied.minimum!, "value", 50)).toBe(false);
    current = accepted(editRangeDraft(current, "molecular_weight", { minimum: "150", maximum: "300" }));
    current = accepted(resetFilterPreset(current, parsed));
    expect(current.ranges.find(item => item.descriptorId === "molecular_weight")).toMatchObject({
      minimum: { value: 100, inclusive: true }, maximum: { value: 350, inclusive: true },
    });
  });
  it("retains parsed strict bound precision through Apply, editing and Reset", () => {
    const input = structuredClone(metadata), exact = 100.12345678901234;
    const constraint = input.constraints.find(item => item.id === "mw-ge-100")!;
    constraint.limit = exact; constraint.operator = "gt";
    for (const profile of input.profiles) if (profile.constraint_ids.some(id => id === constraint.id)) {
      const range = profile.default_filter_ranges.find(item => item.descriptor_id === "molecular_weight")!;
      range.minimum = { value: exact, inclusive: false };
    }
    const parsed = parseProfileRegistry(input);
    let current = accepted(applyFilterPreset(accepted(browseFilterPreset(createFilterCriteria(), "teague-lead-range", parsed)), parsed));
    expect(current.ranges.find(item => item.descriptorId === "molecular_weight")!.minimum).toEqual({ value: exact, inclusive: false });
    expect(current.drafts.molecular_weight.minimum).toBe("100.12345678901234");
    expect(current.drafts.molecular_weight.minimumInclusive).toBe(false);
    current = accepted(editRangeDraft(current, "molecular_weight", { minimum: "101", minimumInclusive: true }));
    current = accepted(resetFilterPreset(current, parsed));
    expect(current.ranges.find(item => item.descriptorId === "molecular_weight")!.minimum).toEqual({ value: exact, inclusive: false });
    expect(current.drafts.molecular_weight.minimum).toBe("100.12345678901234");
    expect(current.drafts.molecular_weight.minimumInclusive).toBe(false);
  });
});
