import type { DescriptorDefinition } from "../ligandProperties/types";
import { profileDescriptorDependencies } from "../ligandProfiles/evaluate";
import type { ProfileFilterBound, ProfileRegistry } from "../ligandProfiles/types";
import type { CriteriaTransition, FilterCriteria, FilterPreset, FilterRange, RangeDraft } from "./types";

const emptyDraft = (): RangeDraft => Object.freeze({ minimum: "", maximum: "", minimumInclusive: true,
  maximumInclusive: true, error: null });
const result = (state: FilterCriteria, error: string | null = null): CriteriaTransition => ({ ok: error === null, state, error });
const bound = (value: number, inclusive: boolean): ProfileFilterBound => Object.freeze({ value, inclusive });
const sameBound = (left: ProfileFilterBound | null, right: ProfileFilterBound | null) => left === null || right === null
  ? left === right : left.value === right.value && left.inclusive === right.inclusive;

export function createFilterCriteria(): FilterCriteria {
  return Object.freeze({ name: "", type: "all", sort: "name", ranges: Object.freeze([]), drafts: Object.freeze({}),
    browsedProfileId: null, resetPreset: null, appliedProfileId: null, domain: null });
}
export function normalizeNameTerms(raw: string): readonly string[] {
  return Object.freeze([...new Set(raw.split(",").map(term => term.trim().toLocaleLowerCase()).filter(Boolean))]);
}
export function matchesEntryName(name: string, terms: readonly string[]): boolean {
  const current = name.toLocaleLowerCase();
  return !terms.length || terms.some(term => current.includes(term));
}
export function setFilterName(state: FilterCriteria, name: string): FilterCriteria {
  return state.name === name ? state : Object.freeze({ ...state, name });
}

type ParsedNumber = { readonly value: number | null; readonly error: string | null };
export function parseNumericDraft(raw: string): ParsedNumber {
  const text = raw.trim();
  if (!text) return { value: null, error: null };
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
    return { value: null, error: "Enter a complete finite number." };
  }
  const value = Number(text);
  return Number.isFinite(value) ? { value, error: null } : { value: null, error: "Enter a finite number." };
}
function readDraft(draft: RangeDraft): { minimum: ProfileFilterBound | null; maximum: ProfileFilterBound | null; error: string | null } {
  const minimum = parseNumericDraft(draft.minimum), maximum = parseNumericDraft(draft.maximum);
  const lower = minimum.value === null ? null : bound(minimum.value, draft.minimumInclusive);
  const upper = maximum.value === null ? null : bound(maximum.value, draft.maximumInclusive);
  const error = minimum.error ?? maximum.error ?? (!lower && !upper ? "Set a limit to enable."
    : lower && upper && (lower.value > upper.value
      || (lower.value === upper.value && (!lower.inclusive || !upper.inclusive)))
      ? "Minimum and maximum must define a nonempty interval." : null);
  return { minimum: lower, maximum: upper, error };
}
function draftFor(range: FilterRange): RangeDraft {
  return Object.freeze({ minimum: range.minimum === null ? "" : String(range.minimum.value),
    maximum: range.maximum === null ? "" : String(range.maximum.value),
    minimumInclusive: range.minimum?.inclusive ?? true, maximumInclusive: range.maximum?.inclusive ?? true, error: null });
}
export function addFilterRange(state: FilterCriteria, descriptorId: string, registry: ProfileRegistry): CriteriaTransition {
  if (!registry.descriptors.some(item => item.id === descriptorId)) return result(state, "Unknown property.");
  if (state.ranges.some(item => item.descriptorId === descriptorId)) return result(state);
  const order = new Map(registry.descriptors.map((item, index) => [item.id, index]));
  const ranges = [...state.ranges, Object.freeze({ descriptorId, enabled: false, minimum: null, maximum: null })]
    .sort((left, right) => order.get(left.descriptorId)! - order.get(right.descriptorId)!);
  return result(Object.freeze({ ...state, ranges: Object.freeze(ranges),
    drafts: Object.freeze({ ...state.drafts, [descriptorId]: emptyDraft() }) }));
}
export function editRangeDraft(state: FilterCriteria, descriptorId: string,
  patch: Partial<Omit<RangeDraft, "error">>): CriteriaTransition {
  const previous = state.ranges.find(item => item.descriptorId === descriptorId);
  if (!previous) return result(state, "Choose a property first.");
  const input = { ...state.drafts[descriptorId], ...patch }, parsed = readDraft(input);
  const draft = Object.freeze({ ...input, error: parsed.error });
  const drafts = Object.freeze({ ...state.drafts, [descriptorId]: draft });
  if (parsed.error) return result(Object.freeze({ ...state, drafts }), parsed.error);
  const changed = !sameBound(previous.minimum, parsed.minimum) || !sameBound(previous.maximum, parsed.maximum);
  if (!changed) return result(Object.freeze({ ...state, drafts }));
  const next = Object.freeze({ ...previous, minimum: parsed.minimum, maximum: parsed.maximum });
  return result(Object.freeze({ ...state, drafts, appliedProfileId: null,
    ranges: Object.freeze(state.ranges.map(item => item.descriptorId === descriptorId ? next : item)) }));
}
export function setRangeEnabled(state: FilterCriteria, descriptorId: string, enabled: boolean): CriteriaTransition {
  const previous = state.ranges.find(item => item.descriptorId === descriptorId);
  if (!previous) return result(state, "Choose a property first.");
  if (enabled) {
    const draft = state.drafts[descriptorId], parsed = readDraft(draft);
    if (parsed.error) return result(Object.freeze({ ...state,
      drafts: Object.freeze({ ...state.drafts, [descriptorId]: Object.freeze({ ...draft, error: parsed.error }) }) }), parsed.error);
  }
  if (previous.enabled === enabled) return result(state);
  return result(Object.freeze({ ...state, appliedProfileId: null,
    ranges: Object.freeze(state.ranges.map(item => item.descriptorId === descriptorId ? Object.freeze({ ...item, enabled }) : item)) }));
}
export function removeFilterRange(state: FilterCriteria, descriptorId: string): FilterCriteria {
  const drafts = Object.fromEntries(Object.entries(state.drafts).filter(([key]) => key !== descriptorId));
  return Object.freeze({ ...state, appliedProfileId: null, drafts: Object.freeze(drafts),
    ranges: Object.freeze(state.ranges.filter(item => item.descriptorId !== descriptorId)) });
}
export function resetFilterRange(state: FilterCriteria, descriptorId: string): CriteriaTransition {
  if (!state.ranges.some(item => item.descriptorId === descriptorId)) return result(state, "Choose a property first.");
  const original = state.resetPreset?.ranges.find(item => item.descriptorId === descriptorId);
  const restored = original ?? Object.freeze({ descriptorId, enabled: false, minimum: null, maximum: null });
  return result(Object.freeze({ ...state, appliedProfileId: null,
    ranges: Object.freeze(state.ranges.map(item => item.descriptorId === descriptorId ? restored : item)),
    drafts: Object.freeze({ ...state.drafts, [descriptorId]: draftFor(restored) }) }));
}

function preset(registry: ProfileRegistry, profileId: string): FilterPreset | null {
  const definition = registry.profiles.find(item => item.id === profileId);
  if (!definition || definition.availability !== "available") return null;
  const descriptorIds = profileDescriptorDependencies(registry, [profileId]);
  if (!descriptorIds.length) return null;
  const domain = Object.freeze({ profileId, registryVersion: registry.registry_version,
    definitionVersion: definition.definition_version, condition: definition.source_domain,
    descriptorIds: Object.freeze(descriptorIds) });
  return Object.freeze({ profileId, registryVersion: registry.registry_version, definitionVersion: definition.definition_version,
    ranges: Object.freeze(definition.default_filter_ranges.map(item => Object.freeze({ descriptorId: item.descriptor_id,
      enabled: true, minimum: item.minimum === null ? null : bound(item.minimum.value, item.minimum.inclusive),
      maximum: item.maximum === null ? null : bound(item.maximum.value, item.maximum.inclusive) }))), domain });
}
export function browseFilterPreset(state: FilterCriteria, profileId: string | null, registry: ProfileRegistry): CriteriaTransition {
  if (profileId !== null && !preset(registry, profileId)) return result(state, "Preset unavailable.");
  return result(state.browsedProfileId === profileId ? state : Object.freeze({ ...state, browsedProfileId: profileId }));
}
function installPreset(state: FilterCriteria, selected: FilterPreset): FilterCriteria {
  const drafts = Object.fromEntries(selected.ranges.map(range => [range.descriptorId, draftFor(range)]));
  return Object.freeze({ ...state, ranges: selected.ranges, drafts: Object.freeze(drafts), domain: selected.domain,
    resetPreset: selected, appliedProfileId: selected.profileId });
}
export function applyFilterPreset(state: FilterCriteria, registry: ProfileRegistry): CriteriaTransition {
  const selected = state.browsedProfileId === null ? null : preset(registry, state.browsedProfileId);
  return selected ? result(installPreset(state, selected)) : result(state, "Choose an available preset.");
}
export function resetFilterPreset(state: FilterCriteria, registry: ProfileRegistry): CriteriaTransition {
  const retained = state.resetPreset;
  if (!retained) return result(state, "No applied preset to reset.");
  const current = preset(registry, retained.profileId);
  if (!current || current.registryVersion !== retained.registryVersion || current.definitionVersion !== retained.definitionVersion) {
    return result(state, "Preset definition changed. Apply it again.");
  }
  return result(installPreset(state, retained));
}
export function removeFilterDomain(state: FilterCriteria): FilterCriteria {
  return state.domain === null ? state : Object.freeze({ ...state, domain: null, appliedProfileId: null });
}
export function clearPropertyCriteria(state: FilterCriteria): FilterCriteria {
  return Object.freeze({ ...state, ranges: Object.freeze([]), drafts: Object.freeze({}), domain: null, appliedProfileId: null });
}
export function clearNameAndPropertyCriteria(state: FilterCriteria): FilterCriteria {
  return Object.freeze({ ...clearPropertyCriteria(state), name: "" });
}
/** Only descriptor dependencies matter to acquisition; bounds, raw names and sort do not. */
export function filterDependencies(state: FilterCriteria, registry: ProfileRegistry): readonly string[] {
  const numeric = state.ranges.filter(item => item.enabled).map(item => item.descriptorId);
  const existing = [...numeric, ...(state.domain?.descriptorIds ?? [])];
  return Object.freeze(profileDescriptorDependencies(registry, state.browsedProfileId === null ? [] : [state.browsedProfileId], existing));
}
/** Metadata is a presentation scale. A valid user limit expands it without becoming an implicit predicate. */
export function filterPlotDomain(definition: DescriptorDefinition, range: FilterRange): readonly [number, number] {
  const limits = [range.minimum?.value, range.maximum?.value].filter((value): value is number => value !== undefined);
  return Object.freeze([Math.min(definition.plot_domain[0], ...limits),
    Math.max(definition.plot_domain[1], ...limits)]);
}
