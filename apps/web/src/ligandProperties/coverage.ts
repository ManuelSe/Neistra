import { mergeDescriptorReports, sameDescriptorReportCohort } from "./qualification";
import type { DescriptorRegistry, DescriptorReport, DescriptorValue } from "./types";

/** Scientific cells only: no raw response, provenance graph or acquisition outcome. */
export interface CompactPropertyCoverage {
  readonly cohort: Readonly<Pick<DescriptorReport, "input_hash" | "implementation_version" | "policy_version"
    | "library_version" | "created_at" | "model_status" | "model_reason" | "contains_formally_charged_atoms">>;
  readonly values: readonly Readonly<DescriptorValue>[];
}
export type CompactCoverageResult = { readonly ok: false; readonly reason: string }
  | { readonly ok: true; readonly coverage: CompactPropertyCoverage; readonly reusedCohort: boolean };

// This transient object is solely an input to the shared consistency/merge seam.
// It is never exposed as a producer report, artifact or source-currentness proof.
function previousReport(previous: CompactPropertyCoverage): DescriptorReport {
  return { schema_version: 1, ...previous.cohort, provenance: [],
    coverage: previous.values.map(value => value.descriptor_id), values: [...previous.values] };
}

export function mergeCompactPropertyCoverage(previous: CompactPropertyCoverage | null,
  incoming: unknown, registry: DescriptorRegistry): CompactCoverageResult {
  const before = previous ? previousReport(previous) : undefined;
  const merged = mergeDescriptorReports(before, incoming, registry);
  if (!merged.ok) return merged;
  const report = merged.report;
  const cohort = Object.freeze({ input_hash: report.input_hash, implementation_version: report.implementation_version,
    policy_version: report.policy_version, library_version: report.library_version, created_at: report.created_at,
    model_status: report.model_status, model_reason: report.model_reason,
    contains_formally_charged_atoms: report.contains_formally_charged_atoms });
  return { ok: true, coverage: Object.freeze({ cohort, values: Object.freeze([...report.values]) }),
    reusedCohort: !!before && sameDescriptorReportCohort(before, report) };
}

/** A coherent terminal request supersedes its cells without inventing scientific outcomes. */
export function removeCompactPropertyCells(coverage: CompactPropertyCoverage | null,
  descriptorIds: readonly string[]): CompactPropertyCoverage | null {
  if (!coverage) return null;
  const removed = new Set(descriptorIds), values = coverage.values.filter(value => !removed.has(value.descriptor_id));
  return values.length === coverage.values.length ? coverage : Object.freeze({ cohort: coverage.cohort,
    values: Object.freeze(values) });
}
