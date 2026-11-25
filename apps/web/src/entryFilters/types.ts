import type { Entry, StructureType } from "../api/types";
import type { ProfileDefinition, ProfileFilterBound } from "../ligandProfiles/types";

export type EntrySort = "name" | "type" | "atoms" | "modified";
export interface FilterRange {
  readonly descriptorId: string;
  readonly enabled: boolean;
  readonly minimum: ProfileFilterBound | null;
  readonly maximum: ProfileFilterBound | null;
}
export interface RangeDraft {
  readonly minimum: string;
  readonly maximum: string;
  readonly minimumInclusive: boolean;
  readonly maximumInclusive: boolean;
  readonly error: string | null;
}
export interface FilterDomain {
  readonly profileId: string;
  readonly registryVersion: string;
  readonly definitionVersion: string;
  readonly condition: ProfileDefinition["source_domain"];
  /** Nonempty report-carrier demand, independent of the remaining numeric predicates. */
  readonly descriptorIds: readonly string[];
}
export interface FilterPreset {
  readonly profileId: string;
  readonly registryVersion: string;
  readonly definitionVersion: string;
  readonly ranges: readonly FilterRange[];
  readonly domain: FilterDomain;
}
/** View intent only. No report, molecular source or acquisition ownership belongs here. */
export interface FilterCriteria {
  readonly name: string;
  readonly type: StructureType | "all";
  readonly sort: EntrySort;
  readonly ranges: readonly FilterRange[];
  readonly drafts: Readonly<Record<string, RangeDraft>>;
  readonly browsedProfileId: string | null;
  readonly resetPreset: FilterPreset | null;
  readonly appliedProfileId: string | null;
  readonly domain: FilterDomain | null;
}
export interface CriteriaTransition {
  readonly ok: boolean;
  readonly state: FilterCriteria;
  readonly error: string | null;
}

export type FilterCell = { readonly state: "ready"; readonly value: number }
  | { readonly state: "pending" | "unavailable"; readonly reason: string };
export type UnreadyFilterCell = Exclude<FilterCell, { state: "ready" }>;
/** Already qualified and current under the matrix owner's visit/row/READ fences.
 * These compact inputs are not raw reports or a replacement source validator.
 */
export type GuardedEntryFacts = {
  readonly state: "current";
  readonly modelStatus: "qualified" | "unavailable";
  readonly containsFormallyChargedAtoms: boolean | null;
  readonly cells: ReadonlyMap<string, FilterCell>;
  readonly missing: "pending" | "unavailable";
  readonly reason: string | null;
} | {
  /** Descriptor-local acquisition outcomes without qualified scientific headers. */
  readonly state: "unverified";
  readonly cells: ReadonlyMap<string, UnreadyFilterCell>;
} | { readonly state: "pending"; readonly reason: string }
  | { readonly state: "unavailable"; readonly reason: string };
export type FilterEntryMetadata = Pick<Entry, "id" | "name" | "structure_type" | "atom_count" | "modified_at">;
export interface FilterProjectionEntry {
  readonly entry: FilterEntryMetadata;
  readonly facts: GuardedEntryFacts;
}
export type FilterBucket = "matching" | "excluded" | "pending" | "unavailable";
export interface FilterReason {
  readonly code: "name" | "type" | "numeric" | "required_value" | "source_domain";
  readonly descriptorId?: string;
  readonly detail: string;
}
export interface FilterProjectionRow {
  readonly entry: FilterEntryMetadata;
  readonly bucket: FilterBucket;
  readonly reasons: readonly FilterReason[];
}
export interface FilterProjection {
  readonly rows: readonly FilterProjectionRow[];
  readonly matchingIds: readonly string[];
  readonly counts: Readonly<Record<FilterBucket, number> & { total: number }>;
}
