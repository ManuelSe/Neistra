import { compareNumber } from "../ligandProperties/comparison";
import { matchesEntryName, normalizeNameTerms } from "./criteria";
import type { EntrySort, FilterCriteria, FilterEntryMetadata, FilterProjection, FilterProjectionEntry,
  FilterProjectionRow, FilterReason, GuardedEntryFacts } from "./types";

/** Preserve the existing browser comparisons, including its stable ID tie-break. */
export function entryComparator(sortBy: EntrySort): (left: FilterEntryMetadata, right: FilterEntryMetadata) => number {
  return (left, right) => (sortBy === "atoms"
    ? right.atom_count - left.atom_count || left.name.localeCompare(right.name)
    : sortBy === "modified" ? right.modified_at.localeCompare(left.modified_at)
      : sortBy === "type" ? left.structure_type.localeCompare(right.structure_type) || left.name.localeCompare(right.name)
        : left.name.localeCompare(right.name)) || left.id.localeCompare(right.id);
}
function domainResult(facts: GuardedEntryFacts, criteria: FilterCriteria): { pending: boolean; unavailable: FilterReason | null } {
  const domain = criteria.domain;
  if (!domain) return { pending: false, unavailable: null };
  if (facts.state === "pending") return { pending: true, unavailable: null };
  if (facts.state === "unverified") {
    // Any unresolved carrier may still deliver the independently qualified header.
    // Carrier numeric outcomes are not additional source-domain predicates.
    const outcomes = domain.descriptorIds.map(id => facts.cells.get(id));
    if (!outcomes.length || outcomes.some(cell => cell?.state !== "unavailable")) return { pending: true, unavailable: null };
    return { pending: false, unavailable: { code: "source_domain", detail: outcomes[0]!.reason } };
  }
  let reason: string | null;
  if (facts.state === "unavailable") reason = facts.reason;
  else if (domain.condition === "qualified_representation") {
    reason = facts.modelStatus === "qualified" ? null : "A qualified representation is required.";
  } else {
    reason = facts.containsFormallyChargedAtoms === false ? null : facts.containsFormallyChargedAtoms === true
      ? "The source domain excludes formally charged atoms." : "Absence of formally charged atoms is unknown.";
  }
  return { pending: false, unavailable: reason === null ? null : { code: "source_domain", detail: reason } };
}

/** Pure projection of current guarded facts. This function never acquires or qualifies reports. */
export function projectFilterEntries(input: readonly FilterProjectionEntry[], criteria: FilterCriteria): FilterProjection {
  const terms = normalizeNameTerms(criteria.name), ranges = criteria.ranges.filter(item => item.enabled);
  const counts = { matching: 0, excluded: 0, pending: 0, unavailable: 0, total: input.length };
  const ids = new Set<string>();
  const rows = input.map(({ entry, facts }): FilterProjectionRow => {
    if (ids.has(entry.id)) throw new Error("Duplicate filter projection entry.");
    ids.add(entry.id);
    const numeric: FilterReason[] = [], unavailable: FilterReason[] = [], pending: FilterReason[] = [];
    if (!matchesEntryName(entry.name, terms)) numeric.push({ code: "name", detail: "Name does not match." });
    if (criteria.type !== "all" && entry.structure_type !== criteria.type) numeric.push({ code: "type", detail: "Type does not match." });
    for (const range of ranges) {
      const cell = facts.state === "current" || facts.state === "unverified" ? facts.cells.get(range.descriptorId) : undefined;
      if (facts.state === "current" && cell?.state === "ready" && Number.isFinite(cell.value)) {
        if ((range.minimum && !compareNumber(cell.value, range.minimum.inclusive ? "ge" : "gt", range.minimum.value))
          || (range.maximum && !compareNumber(cell.value, range.maximum.inclusive ? "le" : "lt", range.maximum.value))) {
          numeric.push({ code: "numeric", descriptorId: range.descriptorId, detail: "Outside the applied range." });
        }
      } else {
        const terminal = cell?.state === "unavailable" || cell?.state === "ready" || facts.state === "unavailable"
          || (facts.state === "current" && !cell && facts.missing === "unavailable");
        const detail = cell && cell.state !== "ready" ? cell.reason : facts.state === "current"
          ? facts.reason ?? (terminal ? "Required value unavailable." : "Required value pending.")
            : facts.state === "unverified" ? terminal ? "Required value unavailable." : "Required value pending." : facts.reason;
        (terminal ? unavailable : pending).push({ code: "required_value", descriptorId: range.descriptorId, detail });
      }
    }
    const domain = domainResult(facts, criteria);
    if (domain.unavailable) unavailable.push(domain.unavailable);
    if (domain.pending) pending.push({ code: "source_domain", detail: "Source-domain evidence pending." });
    const bucket = numeric.length ? "excluded" : unavailable.length ? "unavailable" : pending.length ? "pending" : "matching";
    counts[bucket]++;
    return Object.freeze({ entry, bucket, reasons: Object.freeze(numeric.length ? numeric : [...unavailable, ...pending]) });
  });
  const matchingIds = rows.filter(row => row.bucket === "matching").map(row => row.entry)
    .sort(entryComparator(criteria.sort)).map(entry => entry.id);
  return Object.freeze({ rows: Object.freeze(rows), matchingIds: Object.freeze(matchingIds), counts: Object.freeze(counts) });
}
