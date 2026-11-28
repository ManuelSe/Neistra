import { deepStrictEqual, match, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import type { Entry } from "../../../apps/web/src/api/types";
import type { PropertyRowQualification } from "../../../apps/web/src/ligandProperties/qualification";
import type { DescriptorReport, PropertyCurrent } from "../../../apps/web/src/ligandProperties/types";
import type { EntryFilterHarnessInspection } from "../../../apps/web/src/test/entryFilterAcquisitionHarness";

type SelectedRow = EntryFilterHarnessInspection["selected"][number];

/** Synchronous post-observation checks only. Requests and scientific authority stay in callers. */
export function requireFullReport(row: PropertyCurrent, descriptorIds: readonly string[]): DescriptorReport {
  strictEqual(row.status, "ready", "report.status");
  notStrictEqual(row.report, null, "report.presence");
  const report = row.report!;
  strictEqual(report.model_status, "qualified", "report.model_status");
  match(report.input_hash, /^[0-9a-f]{64}$/, "report.input_hash");
  // Retain subset/superset and first-outcome lookup semantics, including requested ordering.
  strictEqual(descriptorIds.length === 0 || (Array.isArray(report.coverage)
    && descriptorIds.every(id => report.coverage.includes(id))), true, "report.coverage");
  for (const id of descriptorIds) {
    const value = report.values.find(value => value.descriptor_id === id);
    ok(value, `Requested ${id} requires an actual outcome`);
    strictEqual(value.status, "ready", `Supported operational graph failed ${id}; retain and investigate it.`);
    strictEqual(typeof value.value, "number", `${id}: value.type`);
    strictEqual(Number.isFinite(value.value), true, `${id}: value.finite`);
  }
  return report;
}

export function assertReportCells(row: SelectedRow, report: DescriptorReport, ids: readonly string[]): void {
  strictEqual(row.state, "current", "row.state");
  strictEqual(row.values.length, ids.length, "row.cell_count");
  for (const id of ids) {
    const actual = row.values.find(value => value.descriptorId === id)!;
    const expected = report.values.find(value => value.descriptor_id === id)!;
    strictEqual(expected.status, "ready", `${id}: expected.status`);
    strictEqual(actual.state, "ready", `${id}: actual.state`);
    strictEqual(actual.value, expected.value, `${id}: exact value`);
  }
}

export function assertSelectedReportBatch(entries: readonly Pick<Entry, "id">[], selected: EntryFilterHarnessInspection["selected"],
  reports: ReadonlyMap<string, DescriptorReport>, ids: readonly string[]): void {
  strictEqual(selected.length, entries.length, "batch.selected_count");
  for (const entry of entries) assertReportCells(selected.find(row => row.entryId === entry.id)!, reports.get(entry.id)!, ids);
}

export function requireQualifiedCurrentRow(row: PropertyRowQualification, phase: string): PropertyCurrent {
  strictEqual(row.ok, true, `READ row qualification failed in ${phase}`);
  strictEqual(row.physicalFailure, null, "Content-cache pressure must not become physical source damage.");
  strictEqual(row.current.read_constraint ?? null, null, "This is not source-verification byte pressure.");
  return row.current;
}

export function assertPendingReport(row: PropertyCurrent, phase: string): void {
  strictEqual(row.status, "pending", `${phase}: a real foreign fixture failed before qualification`);
  strictEqual(row.report, null, "pending.report");
}

export function assertNoPhysicalOrByteFailure(row: PropertyCurrent): PropertyCurrent {
  strictEqual(row.source_failure ?? null, null, "row.source_failure");
  strictEqual(row.read_constraint ?? null, null, "row.read_constraint");
  return row;
}

/** Actual retained reports are complete JSON DTOs; compare every nested/unknown field. */
export function assertRetainedReport(actual: DescriptorReport | undefined, expected: DescriptorReport | undefined): void {
  deepStrictEqual(actual, expected, "Retained complete report changed.");
}

export function requireResolvedDesignation(entry: Entry): Entry["ligand_designation"] {
  const designation = entry.ligand_designation;
  strictEqual(designation.status, "resolved", "source.designation.status");
  ok(designation.instance_id, "source.designation.instance_id");
  strictEqual(designation.source_artifact_id, entry.current_artifact_id, "source.current_artifact_id");
  return designation;
}

export interface PressureFixtureRow {
  readonly index: number; readonly base_index: number; readonly extra_carbons: number;
  readonly smiles: string; readonly canonical: string; readonly heavy_atoms: number;
  readonly hydrogen_count: number; readonly formal_charge: number;
  readonly upload_utf8: string; readonly upload_sha256: string; readonly upload_bytes: number;
}

export function assertPressureConstruction(row: PressureFixtureRow): void {
  strictEqual(row.base_index, row.index % 1000, "fixture.base_index");
  strictEqual(row.extra_carbons, Math.floor(row.index / 1000), "fixture.extra_carbons");
}

export function assertPressureUpload(row: PressureFixtureRow, sha256: string, bytes: number): void {
  strictEqual(sha256, row.upload_sha256, "fixture.upload_sha256");
  strictEqual(bytes, row.upload_bytes, "fixture.upload_bytes");
}

export function assertPressureOriginal(entry: Entry, raw: Buffer, row: PressureFixtureRow | undefined,
  assigned: ReadonlyMap<number, Entry>): void {
  ok(row, "Actual originals must bind through bytes, not DTO order.");
  strictEqual(raw.equals(Buffer.from(row.upload_utf8)), true, "fixture.original_bytes");
  strictEqual(entry.atom_count, row.heavy_atoms, "fixture.heavy_atoms");
  strictEqual(assigned.has(row.index), false, "fixture.duplicate_index");
}

export function assertTraceRecordSequence(record: { readonly record: number }, index: number): void {
  strictEqual(record.record, index + 1, "trace.record_sequence");
}

export function assertCacheSample(sample: { readonly scope: string; readonly schema: string }): void {
  strictEqual(sample.scope, "worker_process_sample_precommit", "cache_sample.scope");
  strictEqual(["complete", "partial_exception"].includes(sample.schema), true, "cache_sample.schema");
}
