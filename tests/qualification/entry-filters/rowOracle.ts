import { deepStrictEqual, match, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import type { Project } from "../../../apps/web/src/api/types";
import type { DescriptorValue, PropertyAggregate } from "../../../apps/web/src/ligandProperties/types";
import type { EntryFilterHarnessInspection } from "../../../apps/web/src/test/entryFilterAcquisitionHarness";

/** Complete post-gather oracle, outside the measured acquisition clock.
 * Direct assertions preserve every row/cell comparison without a runner step per cell.
 * Public request bounds, HTTP/project/source checks and evidence stay in the caller.
 */
export function assertAcquisitionRows(
  project: Pick<Project, "entries">,
  descriptorIds: readonly string[],
  observed: EntryFilterHarnessInspection["selected"],
  reports: readonly PropertyAggregate[],
): void {
  strictEqual(observed.length, project.entries.length, "Every project entry must have an observed row.");
  const reportById = new Map(reports.flatMap(aggregate => aggregate.entries.map(row => [row.source.entry_id, row] as const)));
  for (const [index, entry] of project.entries.entries()) {
    const label = `Entry ${entry.id} at row ${index}`;
    const row = observed[index];
    ok(row, `${label}: observed row is missing.`);
    strictEqual(row.entryId, entry.id, `${label}: canonical row order/identity differs.`);
    if (entry.ligand_designation.status !== "resolved") {
      strictEqual(row.state, "unavailable", `${label}: unresolved entry must remain unavailable.`);
      strictEqual(row.values.every(value => value.value === null), true, `${label}: unresolved values must be null.`);
      continue;
    }
    const actual = reportById.get(entry.id);
    ok(actual, `${label}: source-bound API result is missing.`);
    notStrictEqual(actual.status, "pending", `${label}: API result is still pending.`);
    if (actual.report) {
      match(actual.report.input_hash, /^[a-f0-9]{64}$/, `${label}: input hash is invalid.`);
      strictEqual(row.state, "current", `${label}: qualified report must have a current row.`);
      for (const id of descriptorIds) {
        const detail = `${label}, descriptor ${id}`;
        const cell = row.values.find(value => value.descriptorId === id);
        ok(cell, `${detail}: observed cell is missing.`);
        const value: DescriptorValue | undefined = actual.report.values.find(descriptor => descriptor.descriptor_id === id);
        ok(value, `${detail}: requested descriptor must have an explicit terminal outcome.`);
        if (value.status === "ready") {
          strictEqual(cell.state, "ready", `${detail}: ready state differs.`);
          strictEqual(cell.value, value.value, `${detail}: exact ready value differs.`);
        } else {
          strictEqual(cell.state, "unavailable", `${detail}: unavailable state differs.`);
          strictEqual(cell.value, null, `${detail}: unavailable value must be null.`);
        }
      }
    } else {
      ok(["unavailable", "unverified"].includes(row.state), `${label}: reportless row state differs.`);
      strictEqual(row.values.every(value => value.value === null), true, `${label}: reportless values must be null.`);
    }
  }
}

/** This fixture stops only after every requested cell is independently current.
 * Keep all row/cell fields and explicitly require the paused missing-work fallback.
 * Unfinished/producer-terminal outcomes have separate lifecycle acceptance.
 */
export function assertStoppedCurrentRows(
  entryIds: readonly string[],
  descriptorIds: readonly string[],
  before: EntryFilterHarnessInspection["selected"],
  after: EntryFilterHarnessInspection["selected"],
): void {
  strictEqual(new Set(entryIds).size, entryIds.length, "Canonical cohort entry identities must be unique.");
  deepStrictEqual(before.map(row => row.entryId), entryIds, "Pre-Stop rows must cover the complete canonical cohort in order.");
  strictEqual(new Set(descriptorIds).size, descriptorIds.length, "Requested descriptors must be unique.");
  for (const row of before) {
    strictEqual(row.state, "current", `Entry ${row.entryId}: pre-Stop row must be current.`);
    strictEqual(row.reason, null, `Entry ${row.entryId}: pre-Stop fallback must be clear.`);
    deepStrictEqual(row.values.map(cell => cell.descriptorId).sort(), [...descriptorIds].sort(),
      `Entry ${row.entryId}: pre-Stop requested cells must be complete.`);
    for (const cell of row.values) {
      strictEqual(cell.state, "ready", `Entry ${row.entryId}, descriptor ${cell.descriptorId}: pre-Stop cell must be ready.`);
      ok(typeof cell.value === "number" && Number.isFinite(cell.value),
        `Entry ${row.entryId}, descriptor ${cell.descriptorId}: pre-Stop value must be finite.`);
    }
  }
  const expected = before.map(row => ({ ...row, reason: "Update stopped" }));
  deepStrictEqual(after, expected, "Stop must preserve every complete row/cell field and set only the paused fallback reason.");
}
