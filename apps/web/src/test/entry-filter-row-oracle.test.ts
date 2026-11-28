import { describe, expect, it } from "vitest";
import { assertAcquisitionRows, assertStoppedCurrentRows } from "../../../../tests/qualification/entry-filters/rowOracle";
import { assertCanonicalProjectUnchanged, makeCanonicalProjectCheckpoint } from "../../../../tests/qualification/entry-filters/projectCheckpoint";
import type { PropertyAggregate } from "../ligandProperties/types";
import { fullCoverageTarget, propertyEntry, propertyResult } from "./ligand-properties-fixtures";
import { molecularEntry, molecularProject } from "./molecular-fixtures";

function fixture(count = 4) {
  const target = fullCoverageTarget();
  const entries = Array.from({ length: count }, (_, index) => ({ ...propertyEntry(`artifact-${index}`), id: `entry-${index}` }));
  if (count === 4) entries[2] = molecularEntry("entry-2", "Unresolved", "ligand");
  const reports: PropertyAggregate[] = [{ project_id: "project-1", entries: entries
    .filter(entry => entry.ligand_designation.status === "resolved")
    .map(entry => propertyResult({ ...target, source: { ...target.source, entry_id: entry.id,
      source_artifact_id: entry.current_artifact_id!, instance_id: entry.ligand_designation.instance_id!,
      atom_ids: [...entry.ligand_designation.atom_ids] } }).entries[0]) }];
  if (count === 4) {
    const unavailable = reports[0].entries.find(row => row.source.entry_id === "entry-1")!;
    unavailable.report!.values[0] = { ...unavailable.report!.values[0], status: "unavailable", value: null, reason: "unsupported" };
    const reportless = reports[0].entries.find(row => row.source.entry_id === "entry-3")!;
    reportless.status = "unavailable"; reportless.report = null; reportless.progress = 0;
  }
  const rows = entries.map(entry => {
    const report = reports[0].entries.find(row => row.source.entry_id === entry.id)?.report;
    return { entryId: entry.id, state: entry.ligand_designation.status !== "resolved" ? "unavailable"
      : report ? "current" : "unverified", reason: null,
    values: target.descriptorIds.map(descriptorId => {
      const value = report?.values.find(item => item.descriptor_id === descriptorId);
      return { descriptorId, state: value?.status === "ready" ? "ready" : "unavailable",
        value: value?.status === "ready" ? value.value : null };
    }) };
  });
  return { entries, reports, rows, descriptorIds: [...target.descriptorIds] };
}
type Fixture = ReturnType<typeof fixture>;
function check(input: Fixture, descriptorIds = input.descriptorIds) {
  assertAcquisitionRows({ entries: input.entries }, descriptorIds, input.rows, input.reports);
}

describe("complete native acquisition row oracle", () => {
  it("accepts ready, unavailable, unresolved and reportless rows without mutating evidence", () => {
    const input = fixture(), before = JSON.stringify(input);
    expect(() => check(input)).not.toThrow();
    expect(JSON.stringify(input)).toBe(before);
  });

  it("accepts the original unavailable alternative for a resolved reportless row", () => {
    const input = fixture(); input.rows[3].state = "unavailable";
    expect(() => check(input)).not.toThrow();
  });

  it("checks the requested subset without requiring other descriptors", () => {
    const input = fixture(), requested = [input.descriptorIds[0]];
    for (const row of input.rows) row.values = row.values.filter(cell => requested.includes(cell.descriptorId));
    for (const row of input.reports[0].entries) {
      if (row.report) row.report.values = row.report.values.filter(cell => requested.includes(cell.descriptor_id));
    }
    expect(() => check(input, requested)).not.toThrow();
  });

  const corruptions: [string, (input: Fixture) => void][] = [
    ["swapped canonical rows", input => { [input.rows[0], input.rows[1]] = [input.rows[1], input.rows[0]]; }],
    ["missing observed row", input => { input.rows.pop(); }],
    ["wrong entry identity", input => { input.rows[0].entryId = "foreign-entry"; }],
    ["missing API result", input => { input.reports[0].entries.shift(); }],
    ["foreign API result identity", input => { input.reports[0].entries[0].source.entry_id = "foreign-entry"; }],
    ["pending API result", input => { input.reports[0].entries[0].status = "pending"; }],
    ["malformed hash", input => { input.reports[0].entries[0].report!.input_hash = "A".repeat(64); }],
    ["missing hash", input => { delete (input.reports[0].entries[0].report! as { input_hash?: string }).input_hash; }],
    ["missing requested report descriptor", input => { input.reports[0].entries[0].report!.values.shift(); }],
    ["missing observed cell", input => { input.rows[0].values.shift(); }],
    ["wrong qualified row state", input => { input.rows[0].state = "unverified"; }],
    ["wrong ready cell state", input => { input.rows[0].values[0].state = "pending"; }],
    ["unequal ready value", input => { input.rows[0].values[0].value = 999; }],
    ["coerced numeric string", input => { (input.rows[0].values[0] as { value: unknown }).value = String(input.rows[0].values[0].value); }],
    ["wrong unavailable cell state", input => { input.rows[1].values[0].state = "ready"; }],
    ["non-null unavailable value", input => { input.rows[1].values[0].value = 0; }],
    ["wrong unresolved state", input => { input.rows[2].state = "current"; }],
    ["non-null unresolved value", input => { input.rows[2].values[0].value = 0; }],
    ["wrong reportless state", input => { input.rows[3].state = "current"; }],
    ["non-null reportless value", input => { input.rows[3].values[0].value = 0; }],
  ];
  it.each(corruptions)("rejects %s", (_name, corrupt) => {
    const input = fixture(); corrupt(input);
    expect(() => check(input)).toThrow();
  });

  it("preserves Object.is distinction between opposite signed zero values", () => {
    const input = fixture();
    input.reports[0].entries[0].report!.values[0].value = 0;
    input.rows[0].values[0].value = -0;
    expect(() => check(input)).toThrow(/exact ready value/);
    input.reports[0].entries[0].report!.values[0].value = -0;
    expect(() => check(input)).not.toThrow();
  });

  it("checks all 1000 rows and the last requested cell without sampling", () => {
    const input = fixture(1000);
    expect(input.descriptorIds).toHaveLength(14);
    expect(() => check(input)).not.toThrow();
    input.rows[999].values[13].value = -1234;
    expect(() => check(input)).toThrow(/Entry entry-999.*descriptor/);
  });

  it("keeps the original empty-project boundary", () => {
    expect(() => check(fixture(0))).not.toThrow();
  });
});

function stoppedFixture() {
  const input = fixture(100), descriptors = ["heavy_atom_count", "molecular_weight", "tpsa"];
  const before = input.rows.map(row => ({ ...row, reason: row.reason as string | null,
    values: row.values.filter(cell => descriptors.includes(cell.descriptorId)) }));
  const after = structuredClone(before).map(row => ({ ...row, reason: "Update stopped" as string | null }));
  return { entries: input.entries.map(entry => entry.id), descriptors, before, after };
}
type Stopped = ReturnType<typeof stoppedFixture>;
function stopped(input: Stopped) {
  assertStoppedCurrentRows(input.entries, input.descriptors, input.before, input.after);
}

describe("complete qualified Stop preservation", () => {
  it("retains every field across all 100 rows and changes only the explicit fallback", () => {
    const input = stoppedFixture(), original = JSON.stringify(input);
    expect(() => stopped(input)).not.toThrow();
    expect(JSON.stringify(input)).toBe(original);
  });
  const corruptions: [string, (input: Stopped) => void][] = [
    ["changed value", input => { input.after[0].values[0].value = 999; }],
    ["row state loss", input => { input.after[0].state = "unverified"; }],
    ["cell state loss", input => { input.after[0].values[0].state = "unavailable"; }],
    ["foreign entry", input => { input.after[0].entryId = "foreign"; }],
    ["row order", input => { [input.after[0], input.after[1]] = [input.after[1], input.after[0]]; }],
    ["missing row", input => { input.after.pop(); }],
    ["extra row", input => { input.after.push(structuredClone(input.after[0])); }],
    ["foreign descriptor", input => { input.after[0].values[0].descriptorId = "foreign"; }],
    ["descriptor order", input => { input.after[0].values.reverse(); }],
    ["missing cell", input => { input.after[0].values.pop(); }],
    ["extra cell", input => { input.after[0].values.push(structuredClone(input.after[0].values[0])); }],
    ["unchanged null reason", input => { input.after[0].reason = null; }],
    ["arbitrary stop reason", input => { input.after[0].reason = "Unknown"; }],
    ["wrong pre-Stop state", input => { input.before[0].state = "unavailable"; }],
    ["already paused pre-Stop fallback", input => { input.before[0].reason = "Update stopped"; }],
    ["incomplete pre-Stop cells", input => { input.before[0].values.pop(); }],
    ["unready pre-Stop cell", input => { input.before[0].values[0].state = "pending"; }],
    ["null pre-Stop value", input => { input.before[0].values[0].value = null; }],
    ["nonfinite pre-Stop value", input => { input.before[0].values[0].value = Number.NaN; }],
    ["duplicate requested descriptor", input => { input.descriptors.push(input.descriptors[0]); }],
    ["duplicate canonical identity", input => {
      input.entries[99] = input.entries[0]; input.before[99].entryId = input.entries[0]; input.after[99].entryId = input.entries[0];
    }],
    ["100th-row corruption", input => { input.after[99].values[2].value = -1234; }],
  ];
  it.each(corruptions)("rejects %s", (_name, corrupt) => {
    const input = stoppedFixture(); corrupt(input);
    expect(() => stopped(input)).toThrow();
  });
  it("preserves signed zero exactly", () => {
    const input = stoppedFixture(); input.before[0].values[0].value = 0; input.after[0].values[0].value = -0;
    expect(() => stopped(input)).toThrow();
  });
});

function canonicalFixture() {
  const raw = molecularProject([propertyEntry()]), canonical = structuredClone(raw);
  canonical.modified_at = raw.modified_at.replace(/Z$/, "");
  return { raw, canonical };
}

describe("explicit canonical project preservation checkpoints", () => {
  it("retains the complete canonical serializer without mutating the raw import response", () => {
    const { raw, canonical } = canonicalFixture(), before = JSON.stringify(raw);
    const checkpoint = makeCanonicalProjectCheckpoint(raw, canonical, "post-import");
    expect(checkpoint.project.modified_at).toBe(canonical.modified_at);
    expect(() => assertCanonicalProjectUnchanged(checkpoint, canonical)).not.toThrow();
    expect(JSON.stringify(raw)).toBe(before);
    expect(() => assertCanonicalProjectUnchanged(checkpoint, raw)).toThrow();
  });
  it("retains a snapshot rather than a mutable alias", () => {
    const { raw, canonical } = canonicalFixture(), checkpoint = makeCanonicalProjectCheckpoint(raw, canonical, "post-import");
    canonical.description = "Unexpected edit";
    expect(() => assertCanonicalProjectUnchanged(checkpoint, canonical)).toThrow();
  });
  it("keeps unknown canonical fields in the full comparison", () => {
    const { raw, canonical } = canonicalFixture(), extended = { ...canonical, future_metadata: { value: 1 } };
    const checkpoint = makeCanonicalProjectCheckpoint(raw, extended, "post-import");
    expect(() => assertCanonicalProjectUnchanged(checkpoint, canonical)).toThrow();
  });
  it("does not normalize same-instant canonical timestamp differences", () => {
    const { raw, canonical } = canonicalFixture(), checkpoint = makeCanonicalProjectCheckpoint(raw, canonical, "post-import");
    expect(() => assertCanonicalProjectUnchanged(checkpoint, { ...canonical, modified_at: canonical.modified_at + "Z" })).toThrow();
  });
  it("requires a checkpoint captured at the explicit successful edit boundary", () => {
    const { raw, canonical } = canonicalFixture(), initial = makeCanonicalProjectCheckpoint(raw, canonical, "post-import");
    const edited = structuredClone(raw); edited.revision++; edited.entries[0].current_artifact_id = "edited-artifact";
    edited.entries[0].ligand_designation.source_artifact_id = "edited-artifact";
    const editedCanonical = structuredClone(edited); editedCanonical.modified_at = canonical.modified_at;
    expect(() => assertCanonicalProjectUnchanged(initial, editedCanonical)).toThrow();
    expect(() => assertCanonicalProjectUnchanged(undefined, editedCanonical)).toThrow(/missing/);
    const checkpoint = makeCanonicalProjectCheckpoint(edited, editedCanonical, "post-edit");
    expect(() => assertCanonicalProjectUnchanged(checkpoint, editedCanonical)).not.toThrow();
  });
  const invalid: [string, (project: ReturnType<typeof canonicalFixture>["canonical"]) => void][] = [
    ["project identity", project => { project.id = "foreign"; }],
    ["revision", project => { project.revision++; }],
    ["schema", project => { project.schema_version++; }],
    ["current artifact", project => { project.entries[0].current_artifact_id = "foreign"; }],
    ["original artifact", project => { project.entries[0].original_artifact_id = "foreign"; }],
    ["instance identity", project => { project.entries[0].ligand_designation.instance_id = "foreign"; }],
    ["designation source", project => { project.entries[0].ligand_designation.source_artifact_id = "foreign"; }],
    ["atom identity", project => { project.entries[0].ligand_designation.atom_ids = [99]; }],
    ["missing source", project => { project.entries.pop(); }],
    ["duplicate source", project => { project.entries.push(structuredClone(project.entries[0])); }],
  ];
  it.each(invalid)("rejects an unrelated %s at the checkpoint boundary", (_name, corrupt) => {
    const { raw, canonical } = canonicalFixture(); corrupt(canonical);
    expect(() => makeCanonicalProjectCheckpoint(raw, canonical, "post-import")).toThrow();
  });
  it("rejects cleanup as a substitute baseline phase", () => {
    const { raw, canonical } = canonicalFixture();
    expect(() => makeCanonicalProjectCheckpoint(raw, canonical, "final" as "post-import")).toThrow();
  });
});
