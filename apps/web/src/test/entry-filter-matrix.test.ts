import { describe, expect, it } from "vitest";
import type { Entry } from "../api/types";
import { ProjectPropertyMatrix, type MatrixCapture, type MatrixContext, type MatrixSnapshot } from "../entryFilters/matrix";
import type { GuardedEntryFacts } from "../entryFilters/types";
import { createFilterCriteria } from "../entryFilters/criteria";
import { projectFilterEntries } from "../entryFilters/project";
import type { FilterCriteria } from "../entryFilters/types";
import type { PropertyAggregate, PropertyCurrent } from "../ligandProperties/types";
import type { PropertyTarget } from "../ligandProperties/session";
import { fullCoverageTarget, propertyEntry, propertyRegistry, propertyResult } from "./ligand-properties-fixtures";

function entry(id: string, artifact = `artifact-${id}`): Entry {
  return { ...propertyEntry(artifact), id, original_artifact_id: `original-${id}` };
}
function setup(entries = [entry("a"), entry("b")]) {
  let context: MatrixContext = { activeProjectId: "project-1", project: { id: "project-1", entries },
    registry: propertyRegistry, descriptorIds: ["molecular_weight"] };
  const physical: string[] = [], beforePhysical: (() => void)[] = [];
  const matrix = new ProjectPropertyMatrix(() => context, proof => {
    physical.push(proof.source.entryId);
    for (const observe of beforePhysical) observe();
    matrix.invalidateSource({ ...proof, token: Object.freeze({}) });
  });
  matrix.reconcile();
  return { matrix, physical, beforePhysical, context: () => context,
    set: (next: Partial<MatrixContext>) => { context = { ...context, ...next }; },
    replace: (id: string, artifact: string) => {
      context = { ...context, project: { ...context.project!, entries: context.project!.entries.map(item => item.id === id
        ? { ...item, current_artifact_id: artifact,
          ligand_designation: { ...item.ligand_designation, source_artifact_id: artifact } } : item) } };
    } };
}
type Harness = ReturnType<typeof setup>;
function capture(h: Harness, ids = ["a", "b"], kind: MatrixCapture["kind"] = "read"): MatrixCapture {
  const result = h.matrix.capture(kind, ids);
  if (!result) throw new Error("Expected an admissible current capture.");
  return result;
}
function response(h: Harness, ticket: MatrixCapture, status: PropertyCurrent["status"] = "ready"): PropertyAggregate {
  return { project_id: ticket.projectId, entries: ticket.entries.map(source => {
    const current = h.context().project!.entries.find(item => item.id === source.entry_id)!;
    const target: PropertyTarget = { projectId: ticket.projectId, source,
      originalArtifactId: current.original_artifact_id, registry: h.context().registry!, descriptorIds: [...ticket.descriptorIds] };
    return propertyResult(target, status).entries[0];
  }) };
}
function facts(h: Harness, id = "a"): GuardedEntryFacts {
  const result = h.matrix.getSnapshot().facts.get(id);
  if (!result) throw new Error(`Missing current entry ${id}`);
  return result;
}
function number(h: Harness, id = "a", descriptor = "molecular_weight"): number | undefined {
  const current = facts(h, id), cell = current.state === "current" ? current.cells.get(descriptor) : undefined;
  return cell?.state === "ready" ? cell.value : undefined;
}
function ready(h: Harness, ids = ["a", "b"]) {
  const ticket = capture(h, ids); h.matrix.apply(ticket, response(h, ticket));
}
function filteredBucket(h: Harness, criteria: FilterCriteria, id = "a") {
  const current = h.context().project!.entries.find(item => item.id === id)!;
  return projectFilterEntries([{ entry: current, facts: facts(h, id) }], criteria).rows[0].bucket;
}
function numericCriteria(descriptorId: string): FilterCriteria {
  return { ...createFilterCriteria(), ranges: [{ descriptorId, enabled: true, minimum: null,
    maximum: { value: 1000, inclusive: true } }] };
}
function domainCriteria(): FilterCriteria {
  return { ...createFilterCriteria(), domain: { profileId: "teague-lead-range", registryVersion: "registry-v1",
    definitionVersion: "teague-v1", condition: "no_formally_charged_atoms",
    descriptorIds: ["molecular_weight", "calculated_logp"] } };
}
function physicalFailure(h: Harness, ticket: MatrixCapture, id = "a"): PropertyAggregate {
  const result = response(h, ticket);
  const row = result.entries.find(item => item.source.entry_id === id)!;
  row.status = "failed"; row.report = null; row.reason = "artifact_unavailable";
  row.source_failure = { source_verification: "current", reason: "artifact_unavailable", source_identity: {
    project_id: ticket.projectId, entry_id: id, current_artifact_id: row.source.source_artifact_id,
    original_artifact_id: h.context().project!.entries.find(item => item.id === id)!.original_artifact_id,
  } };
  return result;
}

describe("project property matrix authority", () => {
  it("joins reordered READ rows to exact entry identities", () => {
    const h = setup(), ticket = capture(h), result = response(h, ticket);
    result.entries[0].report!.values[0].value = 123;
    result.entries[1].report!.values[0].value = 456;
    result.entries.reverse();
    expect(h.matrix.apply(ticket, result).accepted).toEqual(["a", "b"]);
    expect(number(h, "a")).toBe(123); expect(number(h, "b")).toBe(456);
  });
  it("consumer readiness cannot publish numbers or replace a READ-qualified cohort", () => {
    const h = setup(), ticket = capture(h, ["a"], "consumer");
    expect(h.matrix.apply(ticket, response(h, ticket)).accepted).toEqual(["a"]);
    expect(number(h)).toBeUndefined(); expect(facts(h).state).toBe("unverified");
    expect(filteredBucket(h, numericCriteria("molecular_weight"))).toBe("pending");
    ready(h, ["a"]);
    const next = capture(h, ["a"], "consumer"), result = response(h, next);
    result.entries[0].report!.input_hash = "c".repeat(64); result.entries[0].report!.values[0].value = 999;
    h.matrix.apply(next, result); expect(number(h)).toBe(46.069);
  });
  it("rejects only the changed row while accepting an independently current B", () => {
    const h = setup(), ticket = capture(h), result = response(h, ticket);
    h.replace("a", "artifact-a-new");
    const applied = h.matrix.apply(ticket, result);
    expect(applied.stale).toEqual(["a"]); expect(applied.accepted).toEqual(["b"]);
    expect(number(h)).toBeUndefined(); expect(number(h, "b")).toBe(46.069);
  });
  it("masks old cells synchronously before asynchronous source reconciliation", () => {
    const h = setup(); ready(h);
    h.replace("a", "artifact-a-new");
    expect(number(h)).toBeUndefined(); expect(number(h, "b")).toBe(46.069);
  });
  it("does not recover a first A visit after actual batched A B A transitions", () => {
    const h = setup(), ticket = capture(h), result = response(h, ticket);
    h.matrix.observeProjectTransition("project-b"); h.matrix.observeProjectTransition("project-1");
    const applied = h.matrix.apply(ticket, result);
    expect(applied.accepted).toEqual([]); expect(applied.stale).toEqual(["a", "b"]);
    expect(number(h)).toBeUndefined();
  });
  it("rejects source ABA work after observed replacement and Undo", () => {
    const h = setup(), ticket = capture(h), result = response(h, ticket);
    h.replace("a", "artifact-a-new"); h.matrix.reconcile();
    h.replace("a", "artifact-a"); h.matrix.reconcile();
    expect(h.matrix.apply(ticket, result).stale).toEqual(["a"]);
    expect(number(h)).toBeUndefined(); expect(number(h, "b")).toBe(46.069);
  });
  it("retains independent cells on generic transport failure", () => {
    const h = setup(); ready(h);
    h.set({ descriptorIds: ["molecular_weight", "tpsa"] });
    const ticket = capture(h); h.matrix.fail(ticket, "Connection interrupted.");
    expect(number(h)).toBe(46.069); expect(number(h, "b")).toBe(46.069);
    const current = facts(h);
    expect(current.state).toBe("current");
    if (current.state === "current") expect(current.cells.get("tpsa")).toEqual({ state: "unavailable", reason: "Connection interrupted." });
  });
  it("rejects a whole malformed row while preserving old A and accepting healthy B", () => {
    const h = setup(); ready(h);
    const ticket = capture(h), result = response(h, ticket);
    result.entries[0].report!.values[0].value = Number.NaN;
    result.entries[1].report!.values[0].value = 123;
    const applied = h.matrix.apply(ticket, result);
    expect(applied.malformed).toEqual(["a"]); expect(applied.accepted).toEqual(["b"]);
    expect(number(h)).toBe(46.069); expect(number(h, "b")).toBe(123); expect(h.physical).toEqual([]);
  });
  it.each(["duplicate", "missing", "extra", "project"])("rejects an ambiguous %s envelope without physical authority", kind => {
    const h = setup(); ready(h);
    const ticket = capture(h), result = physicalFailure(h, ticket);
    if (kind === "duplicate") result.entries[1] = result.entries[0];
    if (kind === "missing") result.entries.pop();
    if (kind === "extra") result.entries.push(result.entries[0]);
    if (kind === "project") result.project_id = "different-project";
    expect(h.matrix.apply(ticket, result).envelopeRejected).toBe(true);
    expect(h.physical).toEqual([]); expect(number(h)).toBe(46.069); expect(number(h, "b")).toBe(46.069);
  });
  it("publishes canonical retirement before accepting healthy B and requires a post-failure READ", () => {
    const h = setup(); ready(h);
    const old = capture(h, ["a"]), oldResult = response(h, old);
    const ticket = capture(h), result = physicalFailure(h, ticket);
    result.entries[1].report!.values[0].value = 321;
    h.beforePhysical.push(() => { expect(number(h, "b")).toBe(46.069); });
    const applied = h.matrix.apply(ticket, result);
    expect(h.physical).toEqual(["a"]); expect(applied.retired).toEqual(["a"]);
    expect(number(h)).toBeUndefined(); expect(number(h, "b")).toBe(321);
    expect(h.matrix.apply(old, oldResult).stale).toEqual(["a"]); expect(number(h)).toBeUndefined();
    const consumer = capture(h, ["a"], "consumer");
    h.matrix.apply(consumer, response(h, consumer)); expect(number(h)).toBeUndefined();
    const fresh = capture(h, ["a"]); h.matrix.apply(fresh, response(h, fresh)); expect(number(h)).toBe(46.069);
  });
  it("retires known-bad own cells even if canonical acknowledgement is missing", () => {
    const h = setup();
    const matrix = new ProjectPropertyMatrix(h.context, () => undefined);
    const first = matrix.capture("read", ["a"])!; matrix.apply(first, response(h, first));
    const bad = matrix.capture("read", ["a"])!; matrix.apply(bad, physicalFailure(h, bad));
    expect(matrix.getSnapshot().facts.get("a")).toMatchObject({ state: "unavailable", reason: "artifact_unavailable" });
  });
  it("does not emit old-source physical facts after a real source change", () => {
    const h = setup(), ticket = capture(h), result = physicalFailure(h, ticket);
    h.replace("a", "artifact-new"); h.matrix.apply(ticket, result);
    expect(h.physical).toEqual([]); expect(number(h, "b")).toBe(46.069);
  });
  it("rejects forged or replayed captures", () => {
    const h = setup(), ticket = capture(h), result = response(h, ticket);
    expect(h.matrix.apply({ ...ticket }, result).envelopeRejected).toBe(true);
    h.matrix.apply(ticket, result); result.entries[0].report!.values[0].value = 999;
    expect(h.matrix.apply(ticket, result).envelopeRejected).toBe(true); expect(number(h)).toBe(46.069);
  });
});

describe("project matrix retention and acquisition intent", () => {
  it.each([false, true])("keeps a new TPSA dependency pending after an unrelated MW failure (cohort=%s)", retainCohort => {
    const h = setup();
    if (retainCohort) { h.set({ descriptorIds: ["heavy_atom_count"] }); ready(h); }
    h.set({ descriptorIds: ["molecular_weight"] });
    h.matrix.fail(capture(h), "MW request interrupted.");
    expect(filteredBucket(h, numericCriteria("molecular_weight"))).toBe("unavailable");
    h.set({ descriptorIds: ["molecular_weight", "tpsa"] }); h.matrix.reconcile();
    expect(filteredBucket(h, numericCriteria("tpsa"))).toBe("pending");
    if (retainCohort) expect(filteredBucket(h, numericCriteria("heavy_atom_count"))).toBe("matching");
    expect(filteredBucket(h, createFilterCriteria())).toBe("matching");
  });
  it("keeps a header opportunity pending until all domain carriers are terminal", () => {
    const h = setup(); h.set({ registry: fullCoverageTarget().registry, descriptorIds: ["molecular_weight"] });
    h.matrix.fail(capture(h), "MW request interrupted.");
    h.set({ descriptorIds: ["molecular_weight", "calculated_logp"] }); h.matrix.reconcile();
    expect(filteredBucket(h, domainCriteria())).toBe("pending");
    h.set({ descriptorIds: ["calculated_logp"] }); h.matrix.fail(capture(h), "LogP request interrupted.");
    h.set({ descriptorIds: ["molecular_weight", "calculated_logp"] }); h.matrix.reconcile();
    expect(filteredBucket(h, domainCriteria())).toBe("unavailable");
    expect(filteredBucket(h, createFilterCriteria())).toBe("matching");
  });
  it("retains qualified charge-presence facts independently of unavailable carrier numbers", () => {
    const h = setup(); h.set({ registry: fullCoverageTarget().registry, descriptorIds: ["heavy_atom_count"] }); ready(h);
    h.set({ descriptorIds: ["molecular_weight", "calculated_logp"] });
    h.matrix.fail(capture(h), "Carrier requests interrupted.");
    expect(filteredBucket(h, domainCriteria())).toBe("matching");
  });
  it.each(["hint", "consumer", "pending", "transport", "malformed"])("preserves a physical block through %s until qualified READ recovery", kind => {
    const h = setup(); ready(h);
    const bad = capture(h, ["a"]); h.matrix.apply(bad, physicalFailure(h, bad));
    const next = capture(h, ["a"], kind === "consumer" ? "consumer" : "read");
    const result = response(h, next, kind === "hint" ? "unavailable" : kind === "pending" ? "pending" : "ready");
    if (kind === "hint") result.entries[0].read_constraint = { code: "verification_batch_bytes" };
    if (kind === "malformed") result.entries[0].report!.values[0].value = Number.NaN;
    if (kind === "transport") h.matrix.fail(next, "Connection interrupted."); else h.matrix.apply(next, result);
    expect(facts(h)).toMatchObject({ state: "unavailable", reason: "artifact_unavailable" });
    expect(filteredBucket(h, numericCriteria("molecular_weight"))).toBe("unavailable");
    expect(number(h)).toBeUndefined(); expect(number(h, "b")).toBe(46.069);
    expect(filteredBucket(h, createFilterCriteria())).toBe("matching");
    const fresh = capture(h, ["a"]); h.matrix.apply(fresh, response(h, fresh)); expect(number(h)).toBe(46.069);
  });
  it.each(["method", "designation", "unresolved"])("preserves physical artifact aliases across %s changes", kind => {
    const h = setup(); ready(h);
    const bad = capture(h, ["a"]); h.matrix.apply(bad, physicalFailure(h, bad));
    if (kind === "method") h.set({ registry: { ...propertyRegistry, policy_version: "policy-new",
      definitions: propertyRegistry.definitions.map(item => ({ ...item, policy_version: "policy-new" })) } });
    else h.set({ project: { ...h.context().project!, entries: h.context().project!.entries.map(item => item.id === "a"
      ? { ...item, ligand_designation: { ...item.ligand_designation,
        ...(kind === "designation" ? { instance_id: "00000000-0000-4000-8000-000000000009", atom_ids: [1, 2] }
          : { status: "unresolved" as const, instance_id: null, atom_ids: [] }) } } : item) } });
    h.matrix.reconcile();
    expect(facts(h)).toMatchObject({ state: "unavailable", reason: "artifact_unavailable" });
    if (kind === "unresolved") {
      h.set({ project: { ...h.context().project!, entries: h.context().project!.entries.map(item => item.id === "a"
        ? { ...item, ligand_designation: { ...entry("a").ligand_designation } } : item) } });
      h.matrix.reconcile(); expect(facts(h)).toMatchObject({ state: "unavailable", reason: "artifact_unavailable" });
    }
    const fresh = capture(h, ["a"]); h.matrix.apply(fresh, response(h, fresh)); expect(number(h)).toBe(46.069);
  });
  it("preserves current cells through backend cache eviction and pending READs", () => {
    const h = setup(); ready(h);
    const ticket = capture(h), result = response(h, ticket, "pending");
    h.matrix.apply(ticket, result); expect(number(h)).toBe(46.069); expect(number(h, "b")).toBe(46.069);
  });
  it("supersedes the affected scientific cells on coherent terminal outcomes", () => {
    const h = setup(); h.set({ descriptorIds: ["molecular_weight", "tpsa"] }); ready(h);
    h.set({ descriptorIds: ["molecular_weight"] });
    const ticket = capture(h), result = response(h, ticket, "failed");
    for (const row of result.entries) row.reason = "Current calculation failed.";
    h.matrix.apply(ticket, result);
    expect(number(h)).toBeUndefined(); expect(number(h, "a", "tpsa")).toBe(20.23);
    const current = facts(h);
    if (current.state === "current") expect(current.cells.get("molecular_weight")).toEqual({
      state: "unavailable", reason: "Current calculation failed." });
  });
  it("keeps partial READ coverage while unrelated required descriptors are pending", () => {
    const h = setup(); h.set({ descriptorIds: ["molecular_weight", "tpsa"] });
    const ticket = capture(h), result = response(h, ticket);
    for (const row of result.entries) {
      row.status = "pending"; row.report!.coverage = ["molecular_weight"];
      row.report!.values = row.report!.values.filter(value => value.descriptor_id === "molecular_weight");
    }
    h.matrix.apply(ticket, result); expect(number(h)).toBe(46.069);
    const current = facts(h);
    if (current.state === "current") expect(current.cells.get("tpsa")).toMatchObject({ state: "pending" });
    h.matrix.stop();
    const stopped = facts(h);
    if (stopped.state === "current") expect(stopped.cells.get("tpsa")).toEqual({ state: "unavailable", reason: "Update stopped" });
  });
  it("Stop rejects late work, keeps ready cells and pauses even currently complete rows", () => {
    const h = setup(); ready(h, ["a"]);
    const held = capture(h), result = response(h, held); h.matrix.stop();
    expect(h.matrix.apply(held, result).accepted).toEqual([]);
    expect(number(h)).toBe(46.069); expect(number(h, "b")).toBeUndefined();
    h.set({ descriptorIds: ["molecular_weight", "tpsa"] });
    expect(h.matrix.acquisitionCandidates()).toEqual([]); expect(h.matrix.capture("read", ["a"])).toBeNull();
    expect(facts(h, "b")).toEqual({ state: "unavailable", reason: "Update stopped" });
  });
  it("a changed molecular source reopens only that row while stopped", () => {
    const h = setup(); ready(h); h.matrix.stop(); h.replace("a", "new-a");
    expect(h.matrix.acquisitionCandidates().map(row => row.entryId)).toEqual(["a"]);
    expect(number(h)).toBeUndefined(); expect(number(h, "b")).toBe(46.069);
    expect(h.matrix.getSnapshot().pausedRows).toBe(1);
    const ticket = capture(h, ["a"]); h.matrix.apply(ticket, response(h, ticket));
    expect(number(h)).toBe(46.069); expect(h.matrix.capture("read", ["b"])).toBeNull();
  });
  it("method metadata changes cannot resume stopped acquisition", () => {
    const h = setup(); ready(h); h.matrix.stop();
    h.set({ registry: { ...propertyRegistry, policy_version: "different-policy" } });
    expect(h.matrix.acquisitionCandidates()).toEqual([]); expect(number(h)).toBeUndefined();
    expect(h.matrix.getSnapshot().pausedRows).toBe(2);
  });
  it("Retry reopens paused work without erasing independently qualified cells", () => {
    const h = setup(); ready(h, ["a"]); h.matrix.stop(); h.matrix.retry();
    expect(number(h)).toBe(46.069); expect(h.matrix.acquisitionCandidates()).toHaveLength(2);
    const ticket = capture(h, ["b"]); h.matrix.apply(ticket, response(h, ticket)); expect(number(h, "b")).toBe(46.069);
  });
  it("canonical physical failure still retires qualified cells while stopped", () => {
    const h = setup(); ready(h); h.matrix.stop();
    h.matrix.invalidateSource({ token: Object.freeze({}), reason: "artifact_unavailable", source: {
      projectId: "project-1", entryId: "a", currentArtifactId: "artifact-a", originalArtifactId: "original-a" } });
    expect(number(h)).toBeUndefined(); expect(number(h, "b")).toBe(46.069);
    expect(h.matrix.acquisitionCandidates()).toEqual([]);
  });
  it("descriptor contents, rename and nonmolecular changes preserve acquisition identity", () => {
    const h = setup(); ready(h); const before = h.matrix.getSnapshot();
    h.set({ descriptorIds: ["molecular_weight"], project: { ...h.context().project!,
      entries: h.context().project!.entries.map(item => ({ ...item, name: `renamed ${item.id}`, visible: false })) } });
    const after = h.matrix.getSnapshot();
    expect(after.acquisitionRevision).toBe(before.acquisitionRevision); expect(after).toBe(before);
    expect(number(h)).toBe(46.069);
    h.set({ descriptorIds: [] }); expect(h.matrix.capture("read", ["a"])).toBeNull();
    expect(h.matrix.acquisitionCandidates()).toEqual([]); expect(number(h)).toBe(46.069);
  });
  it("never keeps deleted rows or a former visit's records", () => {
    const h = setup(); ready(h);
    h.set({ project: { id: "project-1", entries: [h.context().project!.entries[1]] } });
    expect([...h.matrix.getSnapshot().facts.keys()]).toEqual(["b"]);
    h.matrix.observeProjectTransition("project-b"); h.set({ activeProjectId: "project-b", project: { id: "project-b", entries: [] } });
    expect(h.matrix.getSnapshot().facts.size).toBe(0);
  });
  it("owns immutable source copies and notices in-place membership changes", () => {
    const h = setup(); ready(h);
    h.context().project!.entries[0].ligand_designation.atom_ids.push(4);
    expect(number(h)).toBeUndefined(); expect(number(h, "b")).toBe(46.069);
  });
  it("masks records while the active project or method is unknown", () => {
    const h = setup(); ready(h); h.set({ registry: undefined });
    expect(h.matrix.getSnapshot().facts.size).toBe(0);
    h.set({ registry: propertyRegistry }); expect(number(h)).toBe(46.069);
    h.set({ activeProjectId: "project-b" }); expect(h.matrix.getSnapshot().facts.size).toBe(0);
  });
  it.each(["registry", "project", "mismatch"])("notifies availability transitions for %s without losing retained cells", kind => {
    const h = setup(); ready(h);
    const original = h.context(), before = h.matrix.getSnapshot(), seen: MatrixSnapshot[] = [];
    const unsubscribe = h.matrix.subscribe(() => { seen.push(h.matrix.getSnapshot()); });
    h.set(kind === "registry" ? { registry: undefined } : kind === "project" ? { project: undefined }
      : { project: { ...original.project!, id: "other-project" } });
    h.matrix.reconcile();
    expect(seen).toHaveLength(1); expect(seen[0].facts.size).toBe(0);
    expect(seen[0].revision).toBeGreaterThan(before.revision);
    expect(seen[0].acquisitionRevision).toBeGreaterThan(before.acquisitionRevision);
    const unknown = h.matrix.getSnapshot();
    expect(h.matrix.getSnapshot()).toBe(unknown);
    h.matrix.reconcile(); expect(seen).toHaveLength(1);
    h.set(original); h.matrix.reconcile();
    expect(seen).toHaveLength(2); expect(number(h)).toBe(46.069);
    expect(seen[1].acquisitionRevision).toBeGreaterThan(unknown.acquisitionRevision);
    h.matrix.reconcile(); expect(seen).toHaveLength(2);
    unsubscribe();
  });
  it("cannot revive captures across deactivate and reactivate", () => {
    const h = setup(), ticket = capture(h), result = response(h, ticket);
    h.matrix.deactivate(); h.matrix.activate();
    expect(h.matrix.apply(ticket, result).accepted).toEqual([]); expect(number(h)).toBeUndefined();
  });
  it("preserves old cells on exact capacity deferral without granting new currentness", () => {
    const h = setup(); ready(h, ["a"]);
    const ticket = capture(h), result = response(h, ticket);
    result.entries[0] = { ...result.entries[0], status: "unavailable", report: null, reason: "Capacity.",
      read_constraint: { code: "verification_batch_bytes" } };
    const applied = h.matrix.apply(ticket, result);
    expect(applied.deferred).toEqual(["a"]); expect(applied.accepted).toEqual(["b"]);
    expect(number(h)).toBe(46.069); expect(number(h, "b")).toBe(46.069);
  });
  it("a post-failure capacity hint cannot recover physically retired values", () => {
    const h = setup(); ready(h);
    const old = capture(h, ["a"]), oldResult = response(h, old);
    const bad = capture(h, ["a"]); h.matrix.apply(bad, physicalFailure(h, bad));
    const deferred = capture(h, ["a"]), result = response(h, deferred, "unavailable");
    result.entries[0].read_constraint = { code: "verification_batch_bytes" };
    expect(h.matrix.apply(deferred, result).deferred).toEqual(["a"]);
    expect(number(h)).toBeUndefined(); expect(number(h, "b")).toBe(46.069);
    expect(h.matrix.apply(old, oldResult).stale).toEqual(["a"]);
    const consumer = capture(h, ["a"], "consumer");
    h.matrix.apply(consumer, response(h, consumer)); expect(number(h)).toBeUndefined();
    const fresh = capture(h, ["a"]); h.matrix.apply(fresh, response(h, fresh)); expect(number(h)).toBe(46.069);
  });
  it("enforces production entry and atom ceilings without choosing a wave size", () => {
    const many = Array.from({ length: 201 }, (_, index) => entry(`entry-${index}`));
    const h = setup(many);
    expect(h.matrix.capture("read", many.map(item => item.id))).toBeNull();
    expect(h.matrix.capture("read", many.slice(0, 200).map(item => item.id))).not.toBeNull();
    const large = Array.from({ length: 5 }, (_, index) => ({ ...entry(`large-${index}`), ligand_designation: {
      ...entry(`large-${index}`).ligand_designation, atom_ids: Array.from({ length: 16_384 }, (_, i) => i + 1) } }));
    const big = setup(large);
    expect(big.matrix.capture("read", large.slice(0, 4).map(item => item.id))).not.toBeNull();
    expect(big.matrix.capture("read", large.map(item => item.id))).toBeNull();
  });
});
