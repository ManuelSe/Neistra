import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { assertCacheSample, assertNoPhysicalOrByteFailure, assertPendingReport, assertPressureConstruction,
  assertPressureOriginal, assertPressureUpload, assertReportCells, assertRetainedReport, assertSelectedReportBatch,
  assertTraceRecordSequence, requireFullReport, requireQualifiedCurrentRow, requireResolvedDesignation,
  type PressureFixtureRow } from "../../../../tests/qualification/entry-filters/scientificOracle";
import { source } from "../../../../tests/qualification/entry-filters/workloads";
import type { Entry } from "../api/types";
import { capturePropertyBasis, qualifyPropertyAggregate, type PropertyRowQualification } from "../ligandProperties/qualification";
import type { DescriptorReport, PropertyCurrent } from "../ligandProperties/types";
import type { EntryFilterHarnessInspection } from "./entryFilterAcquisitionHarness";
import { fullCoverageTarget, propertyEntry, propertyResult } from "./ligand-properties-fixtures";

type SelectedRow = EntryFilterHarnessInspection["selected"][number];
type MutableSelectedRow = { entryId: string; state: string; reason: string | null;
  values: { descriptorId: string; state: string; value: number | null }[] };

// Independent references retain the former predicates and order with unit-runner
// assertions. They do not import/register native tests or request scientific work.
function legacyFullReport(row: PropertyCurrent, descriptorIds: readonly string[]): DescriptorReport {
  expect(row.status).toBe("ready"); expect(row.report).not.toBeNull();
  const report = row.report!;
  expect(report.model_status).toBe("qualified"); expect(report.input_hash).toMatch(/^[0-9a-f]{64}$/);
  expect(report.coverage).toEqual(expect.arrayContaining([...descriptorIds]));
  for (const id of descriptorIds) {
    const value = report.values.find(value => value.descriptor_id === id);
    expect(value, `Requested ${id} requires an actual outcome`).toBeTruthy();
    expect(value!.status, `Supported operational graph failed ${id}; retain and investigate it.`).toBe("ready");
    expect(typeof value!.value).toBe("number"); expect(Number.isFinite(value!.value)).toBe(true);
  }
  return report;
}
function legacyCells(row: SelectedRow, report: DescriptorReport, ids: readonly string[]) {
  expect(row.state).toBe("current"); expect(row.values).toHaveLength(ids.length);
  for (const id of ids) {
    const actual = row.values.find(value => value.descriptorId === id)!;
    const expected = report.values.find(value => value.descriptor_id === id)!;
    expect(expected.status).toBe("ready"); expect(actual.state).toBe("ready"); expect(actual.value).toBe(expected.value);
  }
}
function legacyQualified(row: PropertyRowQualification) {
  expect(row.ok).toBe(true);
  if (!row.ok) throw new Error(row.reason);
  expect(row.physicalFailure).toBeNull(); expect(row.current.read_constraint ?? null).toBeNull();
  return row.current;
}
function legacyPending(row: PropertyCurrent) { expect(row.status).toBe("pending"); expect(row.report).toBeNull(); }
function legacyNoFailure(row: PropertyCurrent) {
  expect(row.source_failure ?? null).toBeNull(); expect(row.read_constraint ?? null).toBeNull(); return row;
}
function legacySource(entry: Entry) {
  const designation = entry.ligand_designation;
  expect(designation.status).toBe("resolved"); expect(designation.instance_id).toBeTruthy();
  expect(designation.source_artifact_id).toBe(entry.current_artifact_id);
  return { entry_id: entry.id, source_artifact_id: entry.current_artifact_id!,
    instance_id: designation.instance_id!, atom_ids: [...designation.atom_ids] };
}
function legacyPressureConstruction(row: PressureFixtureRow) {
  expect(row.base_index).toBe(row.index % 1000); expect(row.extra_carbons).toBe(Math.floor(row.index / 1000));
}
function legacyPressureUpload(row: PressureFixtureRow, hash: string, bytes: number) {
  expect(hash).toBe(row.upload_sha256); expect(bytes).toBe(row.upload_bytes);
}
function legacyPressureOriginal(entry: Entry, raw: Buffer, row: PressureFixtureRow | undefined, assigned: ReadonlyMap<number, Entry>) {
  expect(row, "Actual originals must bind through bytes, not DTO order.").toBeTruthy();
  expect(raw.equals(Buffer.from(row!.upload_utf8))).toBe(true); expect(entry.atom_count).toBe(row!.heavy_atoms);
  expect(assigned.has(row!.index)).toBe(false);
}
function passes(operation: () => unknown): boolean { try { operation(); return true; } catch { return false; } }
function equivalent(legacy: () => unknown, candidate: () => unknown, expected: boolean) {
  expect(passes(legacy)).toBe(expected); expect(passes(candidate)).toBe(expected);
}
function fixture(count = 1) {
  const target = fullCoverageTarget(), ids = [...target.descriptorIds];
  const entries = Array.from({ length: count }, (_, index) => ({ ...propertyEntry(`artifact-${index}`), id: `entry-${index}` }));
  const currents = entries.map((entry, index) => {
    const row = propertyResult({ ...target, source: { ...target.source, entry_id: entry.id,
      source_artifact_id: entry.current_artifact_id!, instance_id: entry.ligand_designation.instance_id! } }).entries[0];
    row.report!.input_hash = index.toString(16).padStart(64, "0"); return row;
  });
  const reports = new Map(currents.map(row => [row.source.entry_id, row.report!]));
  const selected: MutableSelectedRow[] = currents.map(row => ({ entryId: row.source.entry_id, state: "current", reason: null,
    values: row.report!.values.map(value => ({ descriptorId: value.descriptor_id, state: "ready", value: value.value })) }));
  return { entries, currents, reports, selected, ids, target };
}
type Fixture = ReturnType<typeof fixture>;

describe("full scientific report assertion equivalence", () => {
  it("returns the original complete report without mutation", () => {
    const f = fixture(), row = f.currents[0], before = structuredClone(row);
    equivalent(() => legacyFullReport(row, f.ids), () => requireFullReport(row, f.ids), true);
    expect(requireFullReport(row, f.ids)).toBe(row.report); expect(row).toEqual(before);
  });
  it.each(["superset", "reordered", "repeated request"])("preserves %s coverage semantics", variant => {
    const f = fixture(), row = f.currents[0]; let ids = f.ids;
    if (variant === "superset") row.report!.coverage.push("unused_extra_descriptor");
    if (variant === "reordered") row.report!.coverage.reverse();
    if (variant === "repeated request") ids = [...ids, ids[0]];
    equivalent(() => legacyFullReport(row, ids), () => requireFullReport(row, ids), true);
  });
  it("preserves first-find semantics rather than inventing a duplicate-outcome validator", () => {
    const f = fixture(), row = f.currents[0];
    row.report!.values.push({ ...row.report!.values[0], value: null, status: "unavailable" });
    equivalent(() => legacyFullReport(row, f.ids), () => requireFullReport(row, f.ids), true);
    row.report!.values.unshift({ ...row.report!.values[0], value: null, status: "unavailable" });
    equivalent(() => legacyFullReport(row, f.ids), () => requireFullReport(row, f.ids), false);
  });
  it("preserves the empty-request boundary of the former coverage matcher", () => {
    const row = fixture().currents[0]; (row.report as unknown as { coverage: unknown }).coverage = undefined;
    equivalent(() => legacyFullReport(row, []), () => requireFullReport(row, []), true);
  });
  const corruptions: [string, (f: Fixture) => void][] = [
    ["pending row", f => { f.currents[0].status = "pending"; }],
    ["failed row", f => { f.currents[0].status = "failed"; }],
    ["absent report", f => { f.currents[0].report = null; }],
    ["undefined report", f => { (f.currents[0] as { report: unknown }).report = undefined; }],
    ["unqualified model", f => { f.currents[0].report!.model_status = "unavailable"; }],
    ["uppercase hash", f => { f.currents[0].report!.input_hash = "A".repeat(64); }],
    ["short hash", f => { f.currents[0].report!.input_hash = "a".repeat(63); }],
    ["foreign coverage", f => { f.currents[0].report!.coverage[0] = "foreign"; }],
    ["missing requested coverage", f => { f.currents[0].report!.coverage.pop(); }],
    ["string coverage", f => { (f.currents[0].report as unknown as { coverage: unknown }).coverage = f.ids.join(","); }],
    ["undefined coverage", f => { (f.currents[0].report as unknown as { coverage: unknown }).coverage = undefined; }],
    ["null coverage", f => { (f.currents[0].report as unknown as { coverage: unknown }).coverage = null; }],
    ["missing requested outcome", f => { f.currents[0].report!.values.pop(); }],
    ["non-array outcomes", f => { (f.currents[0].report as unknown as { values: unknown }).values = null; }],
    ["foreign descriptor outcome", f => { f.currents[0].report!.values[0].descriptor_id = "foreign"; }],
    ["unavailable outcome", f => { f.currents[0].report!.values[0].status = "unavailable"; }],
    ["null value", f => { f.currents[0].report!.values[0].value = null; }],
    ["numeric string", f => { (f.currents[0].report!.values[0] as { value: unknown }).value = "1"; }],
    ["undefined value", f => { (f.currents[0].report!.values[0] as { value: unknown }).value = undefined; }],
    ["NaN", f => { f.currents[0].report!.values[0].value = Number.NaN; }],
    ["infinity", f => { f.currents[0].report!.values[0].value = Number.POSITIVE_INFINITY; }],
    ["negative infinity", f => { f.currents[0].report!.values[0].value = Number.NEGATIVE_INFINITY; }],
  ];
  it.each(corruptions)("retains rejection of %s", (_name, corrupt) => {
    const f = fixture(); corrupt(f);
    equivalent(() => legacyFullReport(f.currents[0], f.ids), () => requireFullReport(f.currents[0], f.ids), false);
  });
  it("rejects the same first predicate before later independent corruption", () => {
    const f = fixture(); f.currents[0].status = "pending"; f.currents[0].report!.model_status = "unavailable";
    expect(() => legacyFullReport(f.currents[0], f.ids)).toThrow(/ready/);
    expect(() => requireFullReport(f.currents[0], f.ids)).toThrow(/report.status/);
    f.currents[0].status = "ready";
    expect(() => legacyFullReport(f.currents[0], f.ids)).toThrow(/qualified/);
    expect(() => requireFullReport(f.currents[0], f.ids)).toThrow(/report.model_status/);
  });
});

describe("observed complete cell and batch equivalence", () => {
  it("accepts reordered gathered rows, preserving lookup by actual entry ID", () => {
    const f = fixture(4); f.selected.reverse(); const before = structuredClone(f.selected);
    assertSelectedReportBatch(f.entries, f.selected, f.reports, f.ids); expect(f.selected).toEqual(before);
  });
  const corruptions: [string, (f: Fixture) => void][] = [
    ["unverified row", f => { f.selected[0].state = "unverified"; }],
    ["missing observed cell", f => { f.selected[0].values.pop(); }],
    ["extra observed cell", f => { f.selected[0].values.push({ ...f.selected[0].values[0] }); }],
    ["foreign observed descriptor", f => { f.selected[0].values[0].descriptorId = "foreign"; }],
    ["missing expected descriptor", f => { f.currents[0].report!.values.pop(); }],
    ["unready expected cell", f => { f.currents[0].report!.values[0].status = "unavailable"; }],
    ["unready observed cell", f => { f.selected[0].values[0].state = "pending"; }],
    ["unequal value", f => { f.selected[0].values[0].value = -1234; }],
    ["numeric string", f => { (f.selected[0].values[0] as { value: unknown }).value = String(f.selected[0].values[0].value); }],
    ["null observed value", f => { f.selected[0].values[0].value = null; }],
    ["opposite signed zero", f => { f.currents[0].report!.values[0].value = 0; f.selected[0].values[0].value = -0; }],
  ];
  it.each(corruptions)("retains rejection of %s", (_name, corrupt) => {
    const f = fixture(); corrupt(f);
    equivalent(() => legacyCells(f.selected[0], f.currents[0].report!, f.ids),
      () => assertReportCells(f.selected[0], f.currents[0].report!, f.ids), false);
  });
  it("checks expected status before observed status or value", () => {
    const f = fixture(); f.currents[0].report!.values[0].status = "unavailable"; f.selected[0].values[0].state = "pending";
    expect(() => legacyCells(f.selected[0], f.currents[0].report!, f.ids)).toThrow(/unavailable/);
    expect(() => assertReportCells(f.selected[0], f.currents[0].report!, f.ids)).toThrow(/expected.status/);
  });
  it.each(["missing", "foreign", "duplicate"])("rejects a %s gathered entry", kind => {
    const f = fixture(4);
    if (kind === "missing") f.selected.pop();
    if (kind === "foreign") f.selected[3].entryId = "foreign";
    if (kind === "duplicate") f.selected[3] = structuredClone(f.selected[0]);
    expect(() => assertSelectedReportBatch(f.entries, f.selected, f.reports, f.ids)).toThrow();
  });
  it("does not silently accept a missing report mapping", () => {
    const f = fixture(4); f.reports.delete(f.entries[3].id);
    expect(() => assertSelectedReportBatch(f.entries, f.selected, f.reports, f.ids)).toThrow();
  });
  it.each([1000, 2049])("checks every report and the last of all %s rows and14cells", count => {
    const f = fixture(count);
    for (const row of f.currents) requireFullReport(row, f.ids);
    for (let offset = 0; offset < count; offset += 16) assertSelectedReportBatch(f.entries.slice(offset, offset + 16),
      f.selected.slice(offset, offset + 16), f.reports, f.ids);
    f.selected[count - 1].values[13].value = -1234;
    expect(() => assertSelectedReportBatch(f.entries, f.selected, f.reports, f.ids)).toThrow(/exact value/);
    f.currents[count - 1].report!.values[13].value = Number.POSITIVE_INFINITY;
    expect(() => { for (const row of f.currents) requireFullReport(row, f.ids); }).toThrow(/finite/);
  });
});

describe("qualified/current row and report retention predicates", () => {
  it("returns the actual qualified current object without replacing qualification", () => {
    const f = fixture(), row = f.currents[0], basis = capturePropertyBasis(f.target.projectId, row.source,
      f.target.originalArtifactId, f.ids, f.target.registry);
    const qualified = qualifyPropertyAggregate({ project_id: f.target.projectId, entries: [row] }, [basis]);
    expect(qualified.ok).toBe(true); if (!qualified.ok) throw new Error(qualified.reason);
    const actual = qualified.rows[0]; expect(requireQualifiedCurrentRow(actual, "unit")).toBe(legacyQualified(actual));
  });
  it("leaves duplicate source/descriptor rejection in the unchanged shared qualifier", () => {
    const f = fixture(), row = f.currents[0], basis = capturePropertyBasis(f.target.projectId, row.source,
      f.target.originalArtifactId, f.ids, f.target.registry);
    expect(qualifyPropertyAggregate({ project_id: f.target.projectId, entries: [row, structuredClone(row)] }, [basis]).ok).toBe(false);
    row.report!.values.push(structuredClone(row.report!.values[0]));
    const duplicate = qualifyPropertyAggregate({ project_id: f.target.projectId, entries: [row] }, [basis]);
    expect(duplicate.ok).toBe(true); if (!duplicate.ok) throw new Error(duplicate.reason);
    expect(duplicate.rows[0].ok).toBe(false);
    equivalent(() => legacyQualified(duplicate.rows[0]), () => requireQualifiedCurrentRow(duplicate.rows[0], "duplicate descriptor"), false);
  });
  it.each(["qualification", "physical", "byte"])("retains %s failure rejection", kind => {
    const f = fixture(), actual: PropertyRowQualification = kind === "qualification" ? { ok: false, reason: "Wrong source" }
      : { ok: true, current: f.currents[0], physicalFailure: null };
    if (kind === "physical" && actual.ok) (actual as { physicalFailure: unknown }).physicalFailure = { actual: "failure" };
    if (kind === "byte" && actual.ok) (actual.current as { read_constraint: unknown }).read_constraint = { actual: "byte limit" };
    equivalent(() => legacyQualified(actual), () => requireQualifiedCurrentRow(actual, "unit"), false);
  });
  it.each([undefined, null])("preserves nullish byte-constraint acceptance for %s", value => {
    const f = fixture(), row = { ok: true as const, current: f.currents[0], physicalFailure: null };
    row.current.read_constraint = value;
    equivalent(() => legacyQualified(row), () => requireQualifiedCurrentRow(row, "unit"), true);
    expect(requireQualifiedCurrentRow(row, "unit")).toBe(row.current);
  });
  it.each([false, 0, ""])("does not coerce falsey constraint %s to null", value => {
    const row = fixture().currents[0]; (row as { read_constraint: unknown }).read_constraint = value;
    equivalent(() => legacyNoFailure(row), () => assertNoPhysicalOrByteFailure(row), false);
  });
  it.each(["source_failure", "read_constraint"] as const)("retains %s rejection and exact returned identity", field => {
    const row = fixture().currents[0], before = structuredClone(row);
    expect(assertNoPhysicalOrByteFailure(row)).toBe(row); expect(row).toEqual(before);
    (row as unknown as Record<string, unknown>)[field] = { actual: "failure" };
    equivalent(() => legacyNoFailure(row), () => assertNoPhysicalOrByteFailure(row), false);
  });
  it("accepts only pending/null while a report is unfinished", () => {
    const row = fixture().currents[0]; row.status = "pending"; row.report = null;
    equivalent(() => legacyPending(row), () => assertPendingReport(row, "unit"), true);
    for (const status of ["ready", "failed", "unavailable"] as const) {
      row.status = status; equivalent(() => legacyPending(row), () => assertPendingReport(row, "unit"), false);
    }
    row.status = "pending"; row.report = fixture().currents[0].report;
    equivalent(() => legacyPending(row), () => assertPendingReport(row, "unit"), false);
  });
  it.each(["nested value", "timestamp", "unknown field", "signed zero"])("compares the complete retained JSON report: %s", kind => {
    const report = fixture().currents[0].report!, altered = structuredClone(report);
    if (kind === "nested value") altered.values[13].value = -1234;
    if (kind === "timestamp") altered.created_at = altered.created_at.replace(/Z$/, "");
    if (kind === "unknown field") Object.assign(altered, { future_metadata: { property: 1 } });
    if (kind === "signed zero") { report.values[0].value = 0; altered.values[0].value = -0; }
    equivalent(() => expect(altered).toEqual(report), () => assertRetainedReport(altered, report), false);
  });
  it("accepts identical unknown JSON fields and preserves the reports", () => {
    const report = Object.assign(fixture().currents[0].report!, { future_metadata: { values: [1, null, "x"] } });
    const actual = structuredClone(report), before = structuredClone(actual);
    equivalent(() => expect(actual).toEqual(report), () => assertRetainedReport(actual, report), true);
    expect(actual).toEqual(before); expect(() => assertRetainedReport(undefined, undefined)).not.toThrow();
  });
  it("documents the non-JSON undefined-property boundary without normalizing fields", () => {
    const report = fixture().currents[0].report!, synthetic = { ...report, extra: undefined };
    expect(synthetic).toEqual(report); expect(() => assertRetainedReport(synthetic, report)).toThrow();
    // An explicit undefined object member has no representation in an actual JSON report.
    expect(JSON.stringify(synthetic)).toBe(JSON.stringify(report));
  });
});

describe("source identity predicates and unchanged source construction", () => {
  it("preserves original designation identity, source shape and atom ordering without aliasing", () => {
    const entry = propertyEntry(); entry.ligand_designation.atom_ids = [3, 1, 2];
    const before = structuredClone(entry), expected = legacySource(entry), actual = source(entry);
    expect(requireResolvedDesignation(entry)).toBe(entry.ligand_designation);
    expect(actual).toEqual(expected); expect(actual.atom_ids).toEqual([3, 1, 2]);
    expect(actual.atom_ids).not.toBe(entry.ligand_designation.atom_ids); expect(entry).toEqual(before);
    entry.ligand_designation.atom_ids.push(4); expect(actual.atom_ids).toEqual([3, 1, 2]);
  });
  const corruptions: [string, (entry: Entry) => void][] = [
    ["unresolved designation", entry => { entry.ligand_designation.status = "unresolved"; }],
    ["absent instance", entry => { entry.ligand_designation.instance_id = null; }],
    ["empty instance", entry => { entry.ligand_designation.instance_id = ""; }],
    ["foreign source artifact", entry => { entry.ligand_designation.source_artifact_id = "foreign"; }],
    ["absent source artifact", entry => { entry.ligand_designation.source_artifact_id = null; }],
    ["different current artifact", entry => { entry.current_artifact_id = "new-current"; }],
  ];
  it.each(corruptions)("retains rejection of %s", (_name, corrupt) => {
    const entry = propertyEntry(); corrupt(entry);
    equivalent(() => legacySource(entry), () => source(entry), false);
  });
  it("checks designation before instance and instance before source artifact", () => {
    const entry = propertyEntry(); entry.ligand_designation.status = "unresolved";
    entry.ligand_designation.instance_id = null; entry.ligand_designation.source_artifact_id = "foreign";
    expect(() => legacySource(entry)).toThrow(/resolved/); expect(() => source(entry)).toThrow(/source.designation.status/);
    entry.ligand_designation.status = "resolved";
    expect(() => legacySource(entry)).toThrow(); expect(() => source(entry)).toThrow(/source.designation.instance_id/);
  });
});

function pressureFixture(index = 0) {
  const body = Buffer.from(`CCO fixture-${index}\n`), entry = propertyEntry(); entry.atom_count = 3;
  const row: PressureFixtureRow = { index, base_index: index % 1000, extra_carbons: Math.floor(index / 1000),
    smiles: "CCO", canonical: "CCO", heavy_atoms: 3, hydrogen_count: 6, formal_charge: 0,
    upload_utf8: body.toString("utf8"), upload_sha256: createHash("sha256").update(body).digest("hex"), upload_bytes: body.byteLength };
  return { row, body, entry, assigned: new Map<number, Entry>() };
}
describe("pressure fixture and trace predicate equivalence", () => {
  it("preserves construction, actual upload bytes/hash and original identity without mutation", () => {
    const f = pressureFixture(2048), before = structuredClone(f.row);
    equivalent(() => legacyPressureConstruction(f.row), () => assertPressureConstruction(f.row), true);
    equivalent(() => legacyPressureUpload(f.row, f.row.upload_sha256, f.body.byteLength),
      () => assertPressureUpload(f.row, f.row.upload_sha256, f.body.byteLength), true);
    equivalent(() => legacyPressureOriginal(f.entry, f.body, f.row, f.assigned),
      () => assertPressureOriginal(f.entry, f.body, f.row, f.assigned), true);
    expect(f.row).toEqual(before); expect(f.assigned.size).toBe(0);
  });
  it.each(["base", "extra", "hash", "bytes", "missing original", "changed original", "atom count", "duplicate index"])("retains %s fixture rejection", kind => {
    const f = pressureFixture(2048);
    if (kind === "base" || kind === "extra") {
      if (kind === "base") (f.row as { base_index: number }).base_index++;
      else (f.row as { extra_carbons: number }).extra_carbons++;
      equivalent(() => legacyPressureConstruction(f.row), () => assertPressureConstruction(f.row), false);
    } else if (kind === "hash" || kind === "bytes") {
      const hash = kind === "hash" ? "foreign" : f.row.upload_sha256, bytes = f.body.byteLength + (kind === "bytes" ? 1 : 0);
      equivalent(() => legacyPressureUpload(f.row, hash, bytes), () => assertPressureUpload(f.row, hash, bytes), false);
    } else {
      const row = kind === "missing original" ? undefined : f.row;
      if (kind === "changed original") f.body[0] = 78;
      if (kind === "atom count") f.entry.atom_count++;
      if (kind === "duplicate index") f.assigned.set(f.row.index, f.entry);
      equivalent(() => legacyPressureOriginal(f.entry, f.body, row, f.assigned),
        () => assertPressureOriginal(f.entry, f.body, row, f.assigned), false);
    }
  });
  it("checks all2049 fixture indices and the last index without sampling", () => {
    const rows = Array.from({ length: 2049 }, (_, index) => pressureFixture(index).row);
    for (const row of rows) assertPressureConstruction(row);
    (rows[2048] as { base_index: number }).base_index = 0;
    expect(() => { for (const row of rows) assertPressureConstruction(row); }).toThrow(/fixture.base_index/);
  });
  it("retains complete trace sequence checking including the last record", () => {
    const records = Array.from({ length: 2049 }, (_, index) => ({ record: index + 1 }));
    records.forEach(assertTraceRecordSequence);
    records[2048].record = 1;
    equivalent(() => records.forEach((record, index) => expect(record.record).toBe(index + 1)),
      () => records.forEach(assertTraceRecordSequence), false);
  });
  it.each(["complete", "partial_exception"])("accepts only the original %s sample schema", schema => {
    const sample = { scope: "worker_process_sample_precommit", schema };
    equivalent(() => { expect(sample.scope).toBe("worker_process_sample_precommit"); expect(["complete", "partial_exception"]).toContain(sample.schema); },
      () => assertCacheSample(sample), true);
  });
  it.each(["scope", "schema"])("rejects changed cache sample %s", field => {
    const sample = { scope: "worker_process_sample_precommit", schema: "complete", [field]: "foreign" };
    equivalent(() => { expect(sample.scope).toBe("worker_process_sample_precommit"); expect(["complete", "partial_exception"]).toContain(sample.schema); },
      () => assertCacheSample(sample), false);
  });
});
