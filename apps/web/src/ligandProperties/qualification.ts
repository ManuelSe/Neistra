import { sameVerifiedArtifactSource, type VerifiedArtifactSource, type VerifiedSourceFailure } from "../ligands/inventoryQualification";
import type { CcdReferenceProperties, DescriptorDefinition, DescriptorRegistry, DescriptorReport, DescriptorValue, PropertyCurrent, PropertySource } from "./types";

const digest = /^[0-9a-f]{64}$/;
const array = (value: unknown): value is readonly unknown[] => Array.isArray(value);
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const identifier = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 160;
type Failure = { readonly ok: false; readonly reason: string };
const failure = (reason: string): Failure => ({ ok: false, reason });

export interface PropertyQualificationBasis {
  readonly projectId: string;
  readonly source: PropertySource;
  readonly originalArtifactId: string | null;
  readonly descriptorIds: readonly string[];
  readonly registry: DescriptorRegistry;
}
export type ReportQualification = Failure | {
  readonly ok: true; readonly report: DescriptorReport; readonly values: ReadonlyMap<string, DescriptorValue>;
};
export type PropertyRowQualification = Failure | {
  readonly ok: true; readonly current: PropertyCurrent; readonly physicalFailure: VerifiedSourceFailure | null;
};
export type PropertyAggregateQualification = Failure | {
  /** Rows follow captured request order, independently of response order. */
  readonly ok: true; readonly rows: readonly PropertyRowQualification[];
};

function canonicalAtomIds(value: unknown): value is number[] {
  if (!array(value) || value.length === 0 || value.length > 16_384) return false;
  let previous = 0;
  for (const id of value) {
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= previous) return false;
    previous = id;
  }
  return true;
}
export function validPropertySource(value: unknown): value is PropertySource {
  return record(value) && [value.entry_id, value.source_artifact_id, value.instance_id].every(identifier)
    && canonicalAtomIds(value.atom_ids);
}
export function samePropertySource(left: unknown, right: unknown): boolean {
  return validPropertySource(left) && validPropertySource(right) && left.entry_id === right.entry_id
    && left.source_artifact_id === right.source_artifact_id && left.instance_id === right.instance_id
    && left.atom_ids.length === right.atom_ids.length && left.atom_ids.every((id, index) => id === right.atom_ids[index]);
}
export function propertySourceIdentity(basis: Pick<PropertyQualificationBasis, "projectId" | "source" | "originalArtifactId">): VerifiedArtifactSource {
  return { projectId: basis.projectId, entryId: basis.source.entry_id,
    currentArtifactId: basis.source.source_artifact_id, originalArtifactId: basis.originalArtifactId };
}
export function capturePropertyBasis(projectId: string, source: PropertySource, originalArtifactId: string | null,
  descriptorIds: readonly string[], registry: DescriptorRegistry): PropertyQualificationBasis {
  if (!identifier(projectId) || !validPropertySource(source) || (originalArtifactId !== null && !identifier(originalArtifactId))
    || !array(descriptorIds) || new Set(descriptorIds).size !== descriptorIds.length
    || Array.from(descriptorIds).some(id => !registry.definitions.some(definition => definition.id === id))) {
    throw new Error("Property request identity could not be captured.");
  }
  const captured = { ...source, atom_ids: [...source.atom_ids] };
  Object.freeze(captured.atom_ids); Object.freeze(captured);
  const definitions = registry.definitions.map(definition => {
    const copied = { ...definition, plot_domain: [...definition.plot_domain] as [number, number] };
    Object.freeze(copied.plot_domain); return Object.freeze(copied);
  });
  Object.freeze(definitions);
  const capturedRegistry = Object.freeze({ implementation_version: registry.implementation_version,
    policy_version: registry.policy_version, library_version: registry.library_version, definitions });
  return Object.freeze({ projectId, source: captured, originalArtifactId, descriptorIds: Object.freeze([...descriptorIds]), registry: capturedRegistry });
}

function validNumber(value: unknown, definition: DescriptorDefinition): value is number {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  // Safe integers are the frontend's exact-representation guard.
  if (definition.value_type === "integer" && !Number.isSafeInteger(value)) return false;
  if (definition.id !== "formal_charge" && definition.id !== "calculated_logp" && value < 0) return false;
  return definition.id !== "fraction_sp3" || value <= 1;
}

function qualifiedDescriptorValue(outcome: unknown, definition: DescriptorDefinition): DescriptorValue | null {
  if (!record(outcome) || outcome.descriptor_id !== definition.id) return null;
  if (outcome.status === "ready" && outcome.reason === null && validNumber(outcome.value, definition)) {
    return Object.freeze({ descriptor_id: definition.id, status: outcome.status, value: outcome.value, reason: null });
  }
  if ((outcome.status === "unavailable" || outcome.status === "error") && outcome.value === null
    && typeof outcome.reason === "string" && outcome.reason.trim()) {
    return Object.freeze({ descriptor_id: definition.id, status: outcome.status, value: null, reason: outcome.reason });
  }
  return null;
}

function qualifyCcdReference(value: unknown, registry: DescriptorRegistry): CcdReferenceProperties | null {
  if (!record(value) || !identifier(value.component_id) || !/^[A-Z0-9]{1,5}$/.test(value.component_id)
    || !identifier(value.revision) || !identifier(value.formula) || typeof value.dictionary_sha256 !== "string"
    || !digest.test(value.dictionary_sha256) || typeof value.contains_formally_charged_atoms !== "boolean"
    || !array(value.values) || value.values.length !== registry.definitions.length) return null;
  const definitions = [...registry.definitions].sort((left, right) => left.order - right.order);
  const values: DescriptorValue[] = [];
  for (const [index, definition] of definitions.entries()) {
    const outcome = qualifiedDescriptorValue(value.values[index], definition);
    if (!outcome || (definition.id === "formal_charge" && outcome.status === "ready"
      && !value.contains_formally_charged_atoms && outcome.value !== 0)) return null;
    values.push(outcome);
  }
  return Object.freeze({ component_id: value.component_id, revision: value.revision, formula: value.formula,
    dictionary_sha256: value.dictionary_sha256, contains_formally_charged_atoms: value.contains_formally_charged_atoms,
    values: Object.freeze(values) });
}

/** Self-consistency only. A valid report never establishes source ownership/currentness. */
export function qualifyDescriptorReport(value: unknown, registry: DescriptorRegistry): ReportQualification {
  if (!record(value) || value.schema_version !== 1 || typeof value.input_hash !== "string" || !digest.test(value.input_hash)
    || value.implementation_version !== registry.implementation_version || value.policy_version !== registry.policy_version
    || value.library_version !== registry.library_version || typeof value.created_at !== "string" || !Number.isFinite(Date.parse(value.created_at))
    || !Array.isArray(value.provenance) || !Array.from(value.provenance).every((item: unknown) => typeof item === "string")
    || (value.model_status !== "qualified" && value.model_status !== "unavailable")
    || (value.model_status === "qualified" ? value.model_reason !== null : typeof value.model_reason !== "string" || !value.model_reason.trim())
    || (value.contains_formally_charged_atoms !== null && typeof value.contains_formally_charged_atoms !== "boolean")
    || !Array.isArray(value.coverage) || !Array.isArray(value.values) || value.coverage.length !== value.values.length
    || value.coverage.length > registry.definitions.length || new Set(value.coverage).size !== value.coverage.length) {
    return failure("report_qualification_failed");
  }
  const values = new Map<string, DescriptorValue>();
  let previousOrder = -1;
  for (const [index, outcome] of value.values.entries()) {
    const definition = registry.definitions.find(item => item.id === (record(outcome) ? outcome.descriptor_id : undefined));
    const cell = definition ? qualifiedDescriptorValue(outcome, definition) : null;
    if (!cell || !definition || cell.descriptor_id !== value.coverage[index] || definition.order <= previousOrder) {
      return failure("descriptor_value_invalid");
    }
    const topologyOnly = definition.id === "ring_count" && value.provenance.includes("current_topology_ring_count");
    if (value.model_status === "unavailable" && definition.depends_on === "qualified_graph" && cell.status === "ready" && !topologyOnly) {
      return failure("model_dependency_contradiction");
    }
    previousOrder = definition.order;
    values.set(definition.id, cell);
  }
  const charge = values.get("formal_charge");
  if (value.contains_formally_charged_atoms === false && charge?.status === "ready" && charge.value !== 0) {
    return failure("charge_fact_contradiction");
  }
  const reference = value.ccd_reference == null ? value.ccd_reference : qualifyCcdReference(value.ccd_reference, registry);
  const referenceReason = value.ccd_reference_reason;
  if ((value.ccd_reference != null && !reference) || (referenceReason != null && !identifier(referenceReason))
    || (value.model_status === "qualified" && (reference || referenceReason)) || (reference && referenceReason)) {
    return failure("ccd_reference_qualification_failed");
  }
  const report: DescriptorReport = { schema_version: 1, input_hash: value.input_hash,
    implementation_version: registry.implementation_version, policy_version: registry.policy_version, library_version: registry.library_version,
    created_at: value.created_at, model_status: value.model_status, model_reason: value.model_reason as string | null,
    contains_formally_charged_atoms: value.contains_formally_charged_atoms,
    provenance: [...value.provenance as string[]], coverage: [...values.keys()], values: [...values.values()],
    ...(reference !== undefined ? { ccd_reference: reference } : {}),
    ...(referenceReason !== undefined ? { ccd_reference_reason: referenceReason } : {}) };
  Object.freeze(report.provenance); Object.freeze(report.coverage); Object.freeze(report.values); Object.freeze(report);
  return { ok: true, report, values };
}

/** Only canonical typed molecular-input facts carry physical retirement authority. */
function physicalFailureFact(value: unknown, basis: PropertyQualificationBasis): VerifiedSourceFailure | null {
  if (!record(value)) throw new Error("Property row could not be qualified.");
  const fact = value.source_failure;
  if (fact === undefined || fact === null) return null;
  const identity = record(fact) ? fact.source_identity : null;
  if (!record(fact) || !record(identity) || value.status !== "failed" || value.report !== null || fact.reason !== "artifact_unavailable"
    || (fact.source_verification !== "current" && fact.source_verification !== "original")
    || !identifier(identity.project_id) || !identifier(identity.entry_id) || !identifier(identity.current_artifact_id)
    || (identity.original_artifact_id !== null && !identifier(identity.original_artifact_id))
    || (fact.source_verification === "original" && identity.original_artifact_id === null)) {
    throw new Error("Property physical-source provenance could not be qualified.");
  }
  const source = { projectId: identity.project_id, entryId: identity.entry_id,
    currentArtifactId: identity.current_artifact_id, originalArtifactId: identity.original_artifact_id };
  if (!sameVerifiedArtifactSource(source, propertySourceIdentity(basis))) throw new Error("Property physical-source identity does not match this request.");
  return { source, reason: "artifact_unavailable" };
}

export function qualifyPropertyRow(value: unknown, basis: PropertyQualificationBasis): PropertyRowQualification {
  if (!record(value) || !samePropertySource(value.source, basis.source) || typeof value.binding_key !== "string" || !digest.test(value.binding_key)
    || typeof value.status !== "string" || !["pending", "ready", "unavailable", "cancelled", "failed"].includes(value.status)
    || typeof value.progress !== "number" || !Number.isFinite(value.progress) || value.progress < 0 || value.progress > 100
    || (value.reason !== null && typeof value.reason !== "string") || (value.status === "ready" && !value.report)) {
    return failure("property_row_qualification_failed");
  }
  const qualified = value.report === null ? null : qualifyDescriptorReport(value.report, basis.registry);
  if (qualified && !qualified.ok) return qualified;
  const constraint = value.read_constraint;
  if (constraint !== undefined && constraint !== null && (!record(constraint) || Object.keys(constraint).length !== 1
    || constraint.code !== "verification_batch_bytes" || value.status !== "unavailable" || value.report !== null
    || (value.source_failure !== undefined && value.source_failure !== null))) {
    return failure("property_read_constraint_invalid");
  }
  if (value.status === "ready" && basis.descriptorIds.some(id => !qualified?.ok || !qualified.report.coverage.includes(id))) {
    return failure("property_ready_coverage_missing");
  }
  let physicalFailure: VerifiedSourceFailure | null;
  try { physicalFailure = physicalFailureFact(value, basis); }
  catch { return failure("property_physical_source_qualification_failed"); }
  const current: PropertyCurrent = { source: basis.source, binding_key: value.binding_key, status: value.status as PropertyCurrent["status"],
    report: qualified?.ok ? qualified.report : null, reason: value.reason, progress: value.progress,
    ...(constraint === null ? { read_constraint: null } : constraint === undefined ? {}
      : { read_constraint: Object.freeze({ code: "verification_batch_bytes" as const }) }) };
  return { ok: true, current: Object.freeze(current), physicalFailure };
}

/** A physical fact is exposed only after qualification of its entire row. */
export function decodePropertySourceFailure(value: unknown, basis: PropertyQualificationBasis): VerifiedSourceFailure | null {
  const row = qualifyPropertyRow(value, basis);
  if (!row.ok) throw new Error(`Property physical-source qualification failed: ${row.reason}`);
  return row.physicalFailure;
}

/** Reject ambiguous envelopes, then isolate malformed rows without trusting array position. */
export function qualifyPropertyAggregate(value: unknown, bases: readonly PropertyQualificationBasis[]): PropertyAggregateQualification {
  if (!bases.length || !record(value) || value.project_id !== bases[0].projectId || !Array.isArray(value.entries)
    || value.entries.length !== bases.length || bases.some(basis => basis.projectId !== bases[0].projectId)) {
    return failure("property_aggregate_identity_invalid");
  }
  const requested = new Map(bases.map((basis, index) => [basis.source.entry_id, { basis, index }]));
  if (requested.size !== bases.length) {
    return failure("property_aggregate_identity_invalid");
  }
  const joined = new Map<number, unknown>();
  for (const row of value.entries) {
    if (!record(row)) return failure("property_aggregate_identity_invalid");
    if (!validPropertySource(row.source)) return failure("property_aggregate_identity_invalid");
    const match = requested.get(row.source.entry_id);
    if (!match || !samePropertySource(row.source, match.basis.source) || joined.has(match.index)) return failure("property_aggregate_identity_invalid");
    joined.set(match.index, row);
  }
  return { ok: true, rows: Object.freeze(bases.map((basis, index) => qualifyPropertyRow(joined.get(index), basis))) };
}

/** Compatibility of already qualified reports, independent of current ownership. */
export function sameDescriptorReportCohort(left: DescriptorReport, right: DescriptorReport): boolean {
  return left.input_hash === right.input_hash && left.implementation_version === right.implementation_version
    && left.policy_version === right.policy_version && left.library_version === right.library_version
    && left.model_status === right.model_status && left.model_reason === right.model_reason
    && left.contains_formally_charged_atoms === right.contains_formally_charged_atoms;
}

/** Coverage from distinct physical/model cohorts must never be assembled. */
export function mergeDescriptorReports(previous: unknown, next: unknown, registry: DescriptorRegistry): ReportQualification {
  const incoming = qualifyDescriptorReport(next, registry);
  if (!incoming.ok) return incoming;
  const before = qualifyDescriptorReport(previous, registry);
  if (!before.ok || !sameDescriptorReportCohort(before.report, incoming.report)) return incoming;
  const latest = new Map(before.values);
  for (const [id, value] of incoming.values) latest.set(id, value);
  const values = [...registry.definitions].sort((left, right) => left.order - right.order)
    .flatMap(definition => { const value = latest.get(definition.id); return value ? [value] : []; });
  const referenceReport = incoming.report.ccd_reference === undefined && incoming.report.ccd_reference_reason === undefined
    ? before.report : incoming.report;
  return qualifyDescriptorReport({ ...incoming.report, coverage: values.map(value => value.descriptor_id), values,
    ccd_reference: referenceReport.ccd_reference, ccd_reference_reason: referenceReport.ccd_reference_reason,
    provenance: [...new Set([...before.report.provenance, ...incoming.report.provenance])] }, registry);
}
