import { describe, expect, it } from "vitest";
import metadata from "../../../../tests/fixtures/profiles/registry.json";
import boundaries from "../../../../tests/fixtures/profiles/boundaries.json";
import { compareNumber, type NumericOperator } from "../ligandProperties/comparison";
import { mergeCompactPropertyCoverage } from "../ligandProperties/coverage";
import { capturePropertyBasis, decodePropertySourceFailure, mergeDescriptorReports, qualifyDescriptorReport,
  qualifyPropertyAggregate, qualifyPropertyRow, sameDescriptorReportCohort, validPropertySource } from "../ligandProperties/qualification";
import type { DescriptorRegistry, DescriptorReport, PropertyCurrent, PropertySourceFailure } from "../ligandProperties/types";
import { parseProfileRegistry } from "../ligandProfiles/validate";
import { propertyResult, propertyTarget } from "./ligand-properties-fixtures";

const profiles = parseProfileRegistry(metadata);
const registry: DescriptorRegistry = { ...profiles.descriptor_method, definitions: [...profiles.descriptors] };
function report(): DescriptorReport {
  return { schema_version: 1, ...profiles.descriptor_method, input_hash: "a".repeat(64), created_at: "2026-11-25T00:00:00Z",
    model_status: "qualified", model_reason: null, contains_formally_charged_atoms: false, provenance: ["independent_boundary_fixture"],
    coverage: registry.definitions.map(definition => definition.id), values: registry.definitions.map(definition => ({
      descriptor_id: definition.id, status: "ready", reason: null,
      value: boundaries.base_values[definition.id as keyof typeof boundaries.base_values],
    })) };
}
function subset(ids: string[], value = report()): DescriptorReport {
  value.values = value.values.filter(outcome => ids.includes(outcome.descriptor_id));
  value.coverage = value.values.map(outcome => outcome.descriptor_id);
  return value;
}
function referenceOnly(): DescriptorReport {
  const raw = subset(["molecular_weight"]);
  raw.model_status = "unavailable";
  raw.model_reason = "candidate_has_external_bond";
  raw.contains_formally_charged_atoms = null;
  raw.values = [{ descriptor_id: "molecular_weight", status: "unavailable", value: null, reason: raw.model_reason }];
  raw.ccd_reference = { component_id: "PN0", revision: "2021-03-13", dictionary_sha256: "b".repeat(64),
    formula: "C18H21N3O5S2", contains_formally_charged_atoms: false, values: report().values };
  return raw;
}
function basis(entry = "entry-a") {
  const target = propertyTarget();
  return capturePropertyBasis(target.projectId, { ...target.source, entry_id: entry }, target.originalArtifactId,
    target.descriptorIds, target.registry);
}
function row(entry = "entry-a"): PropertyCurrent {
  const result = propertyResult().entries[0]; result.source = { ...result.source, entry_id: entry }; return result;
}
function physical(entry = "entry-a"): PropertyCurrent {
  const current = row(entry); current.status = "failed"; current.report = null; current.reason = "source_artifact_unavailable";
  current.source_failure = { reason: "artifact_unavailable", source_verification: "current", source_identity: {
    project_id: "project-1", entry_id: entry, current_artifact_id: "artifact-a", original_artifact_id: "original-a",
  } };
  return current;
}

describe("exact shared scientific comparisons", () => {
  // Frozen independent IEEE754-adjacent and exact endpoint oracles from the accepted limits.
  for (const control of boundaries.operator_controls) it(`${control.operator} ${control.value}`, () => {
    expect(compareNumber(control.value, control.operator as NumericOperator, control.limit)).toBe(control.expected === "pass");
  });
  it("does not round, apply epsilon or convert units", () => {
    expect(compareNumber(500.00000000000006, "le", 500)).toBe(false);
    expect(compareNumber(-3, "ge", -3)).toBe(true); expect(compareNumber(0, "gt", 0)).toBe(false);
  });
});

describe("one report qualification boundary", () => {
  it("copies qualified outcomes while leaving source ownership to its caller", () => {
    const raw = report(), result = qualifyDescriptorReport(raw, registry); expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.reason);
    raw.values[0].value = 999; raw.provenance.push("later mutation");
    expect(result.report.values[0].value).toBe(250); expect(result.report.provenance).toEqual(["independent_boundary_fixture"]);
    expect(Object.isFrozen(result.report.values)).toBe(true); expect(Object.isFrozen(result.report.values[0])).toBe(true);
    expect(result).not.toHaveProperty("isCurrent"); expect(result).not.toHaveProperty("ownerEpoch");
  });
  for (const invalid of [null, [], 0, "ready", {}, { coverage: [], values: [] }]) it(`rejects unknown report shape ${JSON.stringify(invalid)}`, () => {
    expect(qualifyDescriptorReport(invalid, registry).ok).toBe(false);
  });
  for (const control of ["schema", "hash", "method", "library", "policy", "time", "provenance", "sparse provenance", "model", "model reason", "charge fact",
    "missing charge fact", "coverage length", "duplicate", "reordered", "unknown descriptor", "missing value", "status", "numeric string", "reason", "failure value"] as const) {
    it(`rejects a whole report for malformed ${control}`, () => {
      const raw = report();
      if (control === "schema") Object.assign(raw, { schema_version: 2 });
      if (control === "hash") raw.input_hash = "not-a-digest";
      if (control === "method") raw.implementation_version = "other";
      if (control === "library") raw.library_version = "other";
      if (control === "policy") raw.policy_version = "other";
      if (control === "time") raw.created_at = "not-a-date";
      if (control === "provenance") Object.assign(raw, { provenance: [1] });
      if (control === "sparse provenance") raw.provenance = new Array<string>(2);
      if (control === "model") Object.assign(raw, { model_status: "unknown" });
      if (control === "model reason") raw.model_reason = "contradictory";
      if (control === "charge fact") Object.assign(raw, { contains_formally_charged_atoms: 0 });
      if (control === "missing charge fact") delete (raw as Partial<DescriptorReport>).contains_formally_charged_atoms;
      if (control === "coverage length") raw.coverage.pop();
      if (control === "duplicate") { raw.values[1] = { ...raw.values[0] }; raw.coverage[1] = raw.coverage[0]; }
      if (control === "reordered") { raw.values.reverse(); raw.coverage.reverse(); }
      if (control === "unknown descriptor") { raw.values[0].descriptor_id = "unsupported"; raw.coverage[0] = "unsupported"; }
      if (control === "missing value") Object.assign(raw, { values: [null, ...raw.values.slice(1)] });
      if (control === "status") Object.assign(raw.values[0], { status: { toString: () => "ready" } });
      if (control === "numeric string") Object.assign(raw.values[0], { value: "1" });
      if (control === "reason") raw.values[0].reason = "contradictory";
      if (control === "failure value") Object.assign(raw.values[0], { status: "unavailable", reason: "unavailable" });
      expect(qualifyDescriptorReport(raw, registry).ok).toBe(false);
    });
  }
  for (const id of registry.definitions.filter(definition => !["formal_charge", "calculated_logp"].includes(definition.id)).map(definition => definition.id)) {
    it(`rejects negative ready ${id} according to the backend domain`, () => {
      const raw = report(); raw.values.find(value => value.descriptor_id === id)!.value = -1;
      expect(qualifyDescriptorReport(raw, registry)).toEqual({ ok: false, reason: "descriptor_value_invalid" });
    });
  }
  for (const [id, invalid] of [["molecular_weight", NaN], ["molar_refractivity", Infinity], ["tpsa", -Infinity],
    ["hbd", 0.5], ["heavy_atom_count", Number.MAX_SAFE_INTEGER + 1], ["formal_charge", Number.MAX_SAFE_INTEGER + 1],
    ["fraction_sp3", 1 + Number.EPSILON]] as const) it(`rejects ${id}=${invalid}`, () => {
    const raw = report(); raw.values.find(value => value.descriptor_id === id)!.value = invalid;
    expect(qualifyDescriptorReport(raw, registry).ok).toBe(false);
  });
  it("retains true zero, signed charge/logP and finite nonnegative values beyond plot scales", () => {
    const raw = report(); raw.contains_formally_charged_atoms = true;
    for (const [id, value] of [["formal_charge", -2], ["calculated_logp", -20], ["hbd", 0], ["molar_refractivity", 300], ["fraction_sp3", 1]] as const)
      raw.values.find(outcome => outcome.descriptor_id === id)!.value = value;
    const result = qualifyDescriptorReport(raw, registry); expect(result.ok).toBe(true);
    if (result.ok) expect(result.values.get("formal_charge")?.value).toBe(-2);
  });
  it("rejects contradictory charge facts even when no profile requires charge", () => {
    const raw = report(); raw.values.find(value => value.descriptor_id === "formal_charge")!.value = -1;
    expect(qualifyDescriptorReport(raw, registry)).toEqual({ ok: false, reason: "charge_fact_contradiction" });
  });
  it("qualifies a complete reference separately from current filter values", () => {
    const raw = referenceOnly(), qualified = qualifyDescriptorReport(raw, registry);
    expect(qualified.ok).toBe(true);
    if (!qualified.ok) throw new Error(qualified.reason);
    expect(qualified.values.get("molecular_weight")).toMatchObject({ status: "unavailable", value: null });
    expect(qualified.report.ccd_reference?.values.find(value => value.descriptor_id === "molecular_weight")).toMatchObject({ status: "ready", value: 250 });
    const filter = mergeCompactPropertyCoverage(null, raw, registry);
    expect(filter.ok).toBe(true);
    if (!filter.ok) throw new Error(filter.reason);
    expect(filter.coverage.values).toEqual(raw.values);
    expect(filter.coverage.cohort.contains_formally_charged_atoms).toBeNull();
    expect(filter.coverage.cohort).not.toHaveProperty("ccd_reference");
    expect(Object.isFrozen(qualified.report.ccd_reference?.values)).toBe(true);
  });
  for (const control of ["missing", "order", "nonfinite", "charge"] as const) it(`rejects ${control} reference coverage`, () => {
    const raw = referenceOnly(), reference = raw.ccd_reference!, values = [...reference.values];
    if (control === "missing") values.pop();
    if (control === "order") values.reverse();
    if (control === "nonfinite") values[0] = { ...values[0], value: Infinity };
    if (control === "charge") {
      const chargeIndex = values.findIndex(value => value.descriptor_id === "formal_charge");
      values[chargeIndex] = { ...values[chargeIndex], value: 1 };
    }
    expect(qualifyDescriptorReport({ ...raw, ccd_reference: { ...reference, values } }, registry))
      .toEqual({ ok: false, reason: "ccd_reference_qualification_failed" });
  });
  it("permits observed elements and qualified atomic charge under an unavailable graph", () => {
    const raw = report(); raw.model_status = "unavailable"; raw.model_reason = "source_bond_orders_unknown";
    raw.values = raw.values.map(value => registry.definitions.find(definition => definition.id === value.descriptor_id)!.depends_on === "qualified_graph"
      ? { ...value, value: null, status: "unavailable", reason: raw.model_reason } : value);
    const result = qualifyDescriptorReport(raw, registry); expect(result.ok).toBe(true);
    if (result.ok) { expect(result.values.get("carbon_count")?.value).toBe(14); expect(result.values.get("formal_charge")?.value).toBe(0); }
    raw.values.find(value => value.descriptor_id === "molecular_weight")!.value = 250;
    Object.assign(raw.values.find(value => value.descriptor_id === "molecular_weight")!, { status: "ready", reason: null });
    expect(qualifyDescriptorReport(raw, registry)).toEqual({ ok: false, reason: "model_dependency_contradiction" });
  });
});

describe("captured sources, strict envelopes and independent rows", () => {
  it("copies canonical source membership and requested descriptor identity", () => {
    const target = propertyTarget(), captured = capturePropertyBasis(target.projectId, target.source, target.originalArtifactId, target.descriptorIds, target.registry);
    target.source.atom_ids[0] = 99; target.descriptorIds.pop();
    expect(captured.source.atom_ids).toEqual([1, 2, 3]); expect(captured.descriptorIds).toHaveLength(3);
    expect(Object.isFrozen(captured.source.atom_ids)).toBe(true);
  });
  it("captures scientific metadata independently of later registry mutation", () => {
    const target = propertyTarget(), original = structuredClone(target.registry);
    const captured = capturePropertyBasis(target.projectId, target.source, target.originalArtifactId, target.descriptorIds, original);
    original.policy_version = "changed"; original.definitions[0].depends_on = "qualified_graph"; original.definitions[0].plot_domain[0] = -100;
    expect(captured.registry.policy_version).toBe("policy-v1");
    expect(captured.registry.definitions[0].depends_on).toBe("observed_elements");
    expect(captured.registry.definitions[0].plot_domain).toEqual([0, 1000]);
  });
  it("refuses duplicate, unknown or sparse requested descriptor identities", () => {
    const target = propertyTarget();
    for (const requested of [["heavy_atom_count", "heavy_atom_count"], ["unknown"], new Array<string>(2)]) {
      expect(() => capturePropertyBasis(target.projectId, target.source, target.originalArtifactId, requested, target.registry)).toThrow();
    }
  });
  for (const ids of [[], [0], [1, 1], [2, 1], [1, 1.5], [Number.MAX_SAFE_INTEGER + 1], new Array<number>(3)]) it(`refuses noncanonical membership ${JSON.stringify(ids)}`, () => {
    const target = propertyTarget(); target.source.atom_ids = ids;
    expect(validPropertySource(target.source)).toBe(false);
    expect(() => capturePropertyBasis(target.projectId, target.source, target.originalArtifactId, target.descriptorIds, target.registry)).toThrow();
  });
  it("joins reordered aggregate rows by exact source rather than array position", () => {
    const result = qualifyPropertyAggregate({ project_id: "project-1", entries: [row("entry-b"), row()] }, [basis(), basis("entry-b")]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.rows.map(row => row.ok ? row.current.source.entry_id : row.reason)).toEqual(["entry-a", "entry-b"]);
  });
  for (const control of ["project", "missing", "extra", "duplicate", "unexpected", "membership", "artifact", "instance", "unidentifiable", "duplicate request"] as const) {
    it(`refuses ambiguous aggregate ${control}`, () => {
      const incoming = { project_id: "project-1", entries: [row(), row("entry-b")] }, requested = [basis(), basis("entry-b")];
      if (control === "project") incoming.project_id = "other";
      if (control === "missing") incoming.entries.pop();
      if (control === "extra") incoming.entries.push(row("entry-c"));
      if (control === "duplicate") incoming.entries[1] = row();
      if (control === "unexpected") incoming.entries[1] = row("entry-c");
      if (control === "membership") incoming.entries[0].source.atom_ids = [1, 2];
      if (control === "artifact") incoming.entries[0].source.source_artifact_id = "other";
      if (control === "instance") incoming.entries[0].source.instance_id = "other";
      if (control === "unidentifiable") Object.assign(incoming.entries[0], { source: null });
      if (control === "duplicate request") requested[1] = basis();
      expect(qualifyPropertyAggregate(incoming, requested).ok).toBe(false);
    });
  }
  it("rejects malformed A whole while retaining independently identified healthy B", () => {
    const a = row(), b = row("entry-b"); a.report!.values[0].value = -1;
    const result = qualifyPropertyAggregate({ project_id: "project-1", entries: [b, a] }, [basis(), basis("entry-b")]);
    expect(result.ok).toBe(true);
    if (result.ok) { expect(result.rows[0]).toEqual({ ok: false, reason: "descriptor_value_invalid" }); expect(result.rows[1].ok).toBe(true); }
  });
  for (const control of ["binding", "progress", "status", "ready coverage"] as const) it(`rejects malformed row ${control}`, () => {
    const incoming = row();
    if (control === "binding") incoming.binding_key = "not-a-digest";
    if (control === "progress") incoming.progress = 101;
    if (control === "status") Object.assign(incoming, { status: "unknown" });
    if (control === "ready coverage") incoming.report = { ...incoming.report!, coverage: [], values: [] };
    expect(qualifyPropertyRow(incoming, basis()).ok).toBe(false);
  });
  it("accepts matching pending partial coverage without inventing the missing requested values", () => {
    const incoming = row(); incoming.status = "pending"; incoming.report!.coverage.pop(); incoming.report!.values.pop();
    const result = qualifyPropertyRow(incoming, basis()); expect(result.ok).toBe(true);
    if (result.ok) { expect(result.current.report?.values).toHaveLength(2); expect(result.current.status).toBe("pending"); }
  });
});

describe("canonical physical facts only", () => {
  it("decodes matching current and original physical verification without numeric values", () => {
    for (const role of ["current", "original"] as const) {
      const incoming = physical(); incoming.source_failure!.source_verification = role;
      expect(decodePropertySourceFailure(incoming, basis())).toEqual({ source: { projectId: "project-1", entryId: "entry-a",
        currentArtifactId: "artifact-a", originalArtifactId: "original-a" }, reason: "artifact_unavailable" });
    }
  });
  for (const reason of ["503", "verification_batch_bytes", "chemistry_failed", "structure_artifact_conflict", "busy"]) it(`does not infer physical damage from ${reason}`, () => {
    const incoming = physical(); delete incoming.source_failure; incoming.reason = reason;
    expect(decodePropertySourceFailure(incoming, basis())).toBeNull();
  });
  for (const control of ["project", "entry", "current", "original", "role", "reason", "report", "binding", "progress", "source"] as const) {
    it(`withholds all physical authority from a row with invalid ${control}`, () => {
      const incoming = physical(), fact = incoming.source_failure!;
      if (control === "project") fact.source_identity.project_id = "other";
      if (control === "entry") fact.source_identity.entry_id = "other";
      if (control === "current") fact.source_identity.current_artifact_id = "other";
      if (control === "original") fact.source_identity.original_artifact_id = "other";
      if (control === "role") Object.assign(fact, { source_verification: "derived" });
      if (control === "reason") Object.assign(fact, { reason: "verification_batch_bytes" });
      if (control === "report") incoming.report = row().report;
      if (control === "binding") incoming.binding_key = "invalid";
      if (control === "progress") incoming.progress = NaN;
      if (control === "source") incoming.source.atom_ids = [1, 1];
      expect(qualifyPropertyRow(incoming, basis()).ok).toBe(false); expect(() => decodePropertySourceFailure(incoming, basis())).toThrow();
    });
  }
  it("rejects original verification when no original artifact exists", () => {
    const incoming = physical(); Object.assign(incoming.source_failure!, { source_verification: "original",
      source_identity: { ...incoming.source_failure!.source_identity, original_artifact_id: null } } satisfies Partial<PropertySourceFailure>);
    const target = propertyTarget();
    expect(qualifyPropertyRow(incoming, capturePropertyBasis(target.projectId, target.source, null, target.descriptorIds, target.registry)).ok).toBe(false);
  });
});

describe("optional read scheduling constraints", () => {
  const deferred = (entry = "entry-a") => ({ ...row(entry), status: "unavailable" as const, report: null,
    reason: "Aggregate property source verification byte budget reached; read fewer entries.", progress: 0,
    source_failure: null, read_constraint: { code: "verification_batch_bytes" as const } });
  it("preserves the exact optional hint without granting report, physical or owner authority", () => {
    const incoming = deferred(), result = qualifyPropertyRow(incoming, basis()); expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.reason);
    expect(result.current.read_constraint).toEqual({ code: "verification_batch_bytes" });
    expect(Object.isFrozen(result.current.read_constraint)).toBe(true);
    expect(result.current.reason).toBe(incoming.reason); expect(result.current.status).toBe("unavailable");
    expect(result.current.progress).toBe(0); expect(result.current.report).toBeNull(); expect(result.physicalFailure).toBeNull();
    expect(result.current).not.toHaveProperty("isCurrent");
    expect(decodePropertySourceFailure(incoming, basis())).toBeNull();
  });
  it("keeps absent and null hints backwards compatible without interpreting prose", () => {
    for (const constraint of [undefined, null]) {
      const incoming = { ...deferred(), read_constraint: constraint }, result = qualifyPropertyRow(incoming, basis());
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.reason);
      expect(result.current.read_constraint).toBe(constraint); expect(result.physicalFailure).toBeNull();
      if (constraint === undefined) expect(result.current).not.toHaveProperty("read_constraint");
    }
  });
  for (const hint of [{}, { code: "503" }, { code: "verification_batch_bytes", bytes: 1 }, "verification_batch_bytes", true, []]) {
    it(`rejects an unknown hint shape ${JSON.stringify(hint)} as a whole row`, () => {
      const incoming = { ...deferred(), read_constraint: hint };
      expect(qualifyPropertyRow(incoming, basis())).toEqual({ ok: false, reason: "property_read_constraint_invalid" });
      expect(() => decodePropertySourceFailure(incoming, basis())).toThrow();
    });
  }
  for (const status of ["ready", "pending", "failed", "cancelled"] as const) it(`rejects a hint on ${status} rows`, () => {
    const incoming = { ...deferred(), status, report: status === "ready" ? row().report : null };
    expect(qualifyPropertyRow(incoming, basis()).ok).toBe(false);
  });
  it("rejects a hint paired with any numeric report or physical failure fact", () => {
    const report = { ...deferred(), report: row().report };
    const physicalFact = { ...deferred(), source_failure: physical().source_failure };
    for (const incoming of [report, physicalFact]) {
      expect(qualifyPropertyRow(incoming, basis()).ok).toBe(false);
      expect(() => decodePropertySourceFailure(incoming, basis())).toThrow();
    }
  });
  for (const malformed of [false, true]) it(`retains the healthy prefix beside a ${malformed ? "malformed" : "deferred"} hint row`, () => {
    const healthy = row(), postponed = { ...deferred("entry-b"), read_constraint: { code: malformed ? "other" : "verification_batch_bytes" } };
    const result = qualifyPropertyAggregate({ project_id: "project-1", entries: [postponed, healthy] }, [basis(), basis("entry-b")]);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.reason);
    const first = result.rows[0]; expect(first.ok).toBe(true);
    if (first.ok) expect(first.current.report?.values.map(outcome => outcome.value)).toEqual([3, 46.069, 20.23]);
    expect(result.rows[1].ok).toBe(!malformed);
    if (result.rows[1].ok) { expect(result.rows[1].physicalFailure).toBeNull(); expect(result.rows[1].current.report).toBeNull(); }
  });
});

describe("compatible scientific coverage cohorts", () => {
  for (const [field, replacement] of [["input_hash", "b".repeat(64)], ["implementation_version", "different"], ["policy_version", "different"],
    ["library_version", "different"], ["model_status", "unavailable"], ["model_reason", "unknown_bonds"], ["contains_formally_charged_atoms", true]] as const) {
    it(`requires identical ${field} in the shared compatibility predicate`, () => {
      const left = report(), right = report(); Object.assign(right, { [field]: replacement });
      expect(sameDescriptorReportCohort(left, right)).toBe(false);
    });
  }
  it("shares a cohort across coverage, timestamp and provenance changes without establishing currentness", () => {
    const left = report(), right = subset(["heavy_atom_count"]);
    right.created_at = "2026-11-26T00:00:00Z"; right.provenance = [];
    expect(sameDescriptorReportCohort(left, right)).toBe(true);
  });
  it("merges independent compatible coverage in registry order and preserves provenance", () => {
    const a = subset(["molecular_weight"]), b = subset(["hbd"]); b.provenance = ["other_qualified_fact"];
    const result = mergeDescriptorReports(a, b, registry); expect(result.ok).toBe(true);
    if (result.ok) { expect(result.report.coverage).toEqual(["molecular_weight", "hbd"]);
      expect(result.report.provenance).toEqual(["independent_boundary_fixture", "other_qualified_fact"]); }
    expect(a.coverage).toEqual(["molecular_weight"]); expect(b.coverage).toEqual(["hbd"]);
  });
  it("retains a complete reference across current subsets and clears it for a new cohort", () => {
    const raw = referenceOnly(), incoming = referenceOnly();
    delete incoming.ccd_reference;
    const merged = mergeDescriptorReports(raw, incoming, registry);
    expect(merged.ok && merged.report.ccd_reference).toEqual(raw.ccd_reference);
    const changed = mergeDescriptorReports(raw, { ...incoming, input_hash: "c".repeat(64),
      ccd_reference: null, ccd_reference_reason: "ccd_current_bond_removed" }, registry);
    expect(changed.ok && changed.report.ccd_reference).toBeNull();
    expect(changed.ok && changed.report.ccd_reference_reason).toBe("ccd_current_bond_removed");
  });
  for (const control of ["hash", "method", "model", "charge", "unknown charge", "model reason"] as const) it(`replaces incompatible ${control} cohorts`, () => {
    const a = subset(["heavy_atom_count"]), b = subset(["formal_charge"]);
    if (control === "hash") b.input_hash = "b".repeat(64);
    if (control === "method") a.policy_version = "other";
    if (control === "model" || control === "model reason") { a.model_status = "unavailable"; a.model_reason = "unknown_bonds"; }
    if (control === "model reason") { b.model_status = "unavailable"; b.model_reason = "unknown_hydrogens"; }
    if (control === "charge") b.contains_formally_charged_atoms = true;
    if (control === "unknown charge") b.contains_formally_charged_atoms = null;
    const result = mergeDescriptorReports(a, b, registry); expect(result.ok).toBe(true);
    if (result.ok) expect(result.report.coverage).toEqual(["formal_charge"]);
  });
  it("rejects a malformed incoming cohort rather than retaining a misleading merged success", () => {
    const next = subset(["molecular_weight"]); next.values[0].value = -1;
    expect(mergeDescriptorReports(subset(["heavy_atom_count"]), next, registry)).toEqual({ ok: false, reason: "descriptor_value_invalid" });
  });
});
