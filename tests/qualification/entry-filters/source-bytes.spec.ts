import { writeFile } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import type { Project } from "../../../apps/web/src/api/types";
import { assertCanonicalProjectUnchanged } from "./projectCheckpoint";
import type { ExperimentalEntryFilterPolicy, EntryFilterHarnessInspection } from "../../../apps/web/src/test/entryFilterAcquisitionHarness";
import type { DescriptorReport, PropertyAggregate, PropertyCurrent, PropertyRequest } from "../../../apps/web/src/ligandProperties/types";
import { addCapacityAnnotations, CAPACITY_DESCRIPTORS, capacityRead, entryFor, prepareCapacityReference,
  type CapacityFixtureKey, type CapacityProject, type PublicCapacityRead } from "./capacityFixtures";
import { captureCanonicalProject, demandRecords, freshApplicationStore, inspect, mount, observe,
  readRecords, retirement, sample, type TrafficRecord } from "./workloads";

import { sourceByteEpisodeBounds } from "./sourceByteEpisodes";

type SelectedRow = EntryFilterHarnessInspection["selected"][number];
interface HealthyGuard {
  active: boolean;
  observations: number;
  violationCount: number;
  violations: { entryId: string; matrixRevision: number | null; actual: SelectedRow | null }[];
}
declare global { interface Window { sourceByteHealthyGuard?: HealthyGuard } }

function experimentalPolicy(): ExperimentalEntryFilterPolicy {
  const raw = process.env.NEISTRA_ENTRY_FILTER_EXPERIMENTAL_POLICY;
  expect(raw, "Supply an explicit experimental policy; this family selects no production defaults.").toBeTruthy();
  const policy = JSON.parse(raw!) as ExperimentalEntryFilterPolicy;
  expect(Object.keys(policy).sort()).toEqual(["disposeTimeoutMs", "maxAtoms", "maxEntries", "pollMs", "releaseRetryMs"]);
  for (const value of Object.values(policy)) {
    expect(Number.isSafeInteger(value)).toBe(true); expect(value).toBeGreaterThan(0);
  }
  expect(policy.maxEntries, "The experiment must admit both large rows together to exercise genuine batch deferral.").toBeGreaterThanOrEqual(4);
  expect(policy.maxEntries).toBeLessThanOrEqual(200);
  expect(policy.maxAtoms).toBeLessThanOrEqual(65_536);
  expect(2 * policy.pollMs + 100, "The finite post-settlement observation must fit this test's bounded wait.").toBeLessThanOrEqual(30_000);
  return policy;
}

function readyReport(row: PropertyCurrent, library: string): DescriptorReport {
  expect(row.read_constraint ?? null).toBeNull(); expect(row.source_failure ?? null).toBeNull();
  expect(row.report, "Numbers must come from an actual qualified source READ.").not.toBeNull();
  const report = row.report!;
  expect(report.model_status).toBe("qualified"); expect(report.library_version).toBe(library);
  expect(report.input_hash).toMatch(/^[a-f0-9]{64}$/);
  for (const id of CAPACITY_DESCRIPTORS) {
    const value = report.values.find(item => item.descriptor_id === id);
    expect(value, `Requested ${id} needs an explicit outcome.`).toBeTruthy();
    expect(value!.status).toBe("ready"); expect(typeof value!.value).toBe("number");
    expect(Number.isFinite(value!.value)).toBe(true);
  }
  // Required coverage may be complete while unrelated installation work is pending.
  return report;
}

function byteHint(row: PropertyCurrent) {
  expect(row.status).toBe("unavailable"); expect(row.report).toBeNull();
  expect(row.read_constraint).toEqual({ code: "verification_batch_bytes" });
  expect(row.source_failure ?? null, "Verification capacity is not physical source damage.").toBeNull();
  expect(typeof row.reason).toBe("string"); expect(row.reason!.length).toBeGreaterThan(0);
}

function assertCells(row: SelectedRow, report: DescriptorReport) {
  expect(row.state).toBe("current"); expect(row.values).toHaveLength(CAPACITY_DESCRIPTORS.length);
  for (const id of CAPACITY_DESCRIPTORS) {
    const actual = row.values.find(value => value.descriptorId === id)!;
    const expected = report.values.find(value => value.descriptor_id === id)!;
    expect(actual.state).toBe("ready"); expect(actual.value).toBe(expected.value);
  }
}

async function startHealthyGuard(page: Page, expected: readonly SelectedRow[]) {
  await page.evaluate(expected => {
    const guard: HealthyGuard = { active: true, observations: 0, violationCount: 0, violations: [] };
    window.sourceByteHealthyGuard = guard;
    const frame = () => {
      if (!guard.active) return;
      const snapshot = window.entryFilterAcquisitionTest!.current!.inspect(expected.map(row => row.entryId));
      guard.observations++;
      for (const previous of expected) {
        const actual = snapshot.selected.find(row => row.entryId === previous.entryId);
        const valid = actual?.state === "current" && actual.values.length === previous.values.length
          && previous.values.every(value => actual.values.some(cell => cell.descriptorId === value.descriptorId
            && cell.state === "ready" && cell.value === value.value));
        if (!valid) {
          guard.violationCount++;
          if (guard.violations.length < 16) guard.violations.push({ entryId: previous.entryId,
            matrixRevision: snapshot.matrixRevision, actual: actual ?? null });
        }
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, expected);
}

async function stopHealthyGuard(page: Page) {
  const guard = await page.evaluate(() => {
    const guard = window.sourceByteHealthyGuard;
    if (!guard) return null;
    guard.active = false; return guard;
  });
  if (guard) { expect(guard.observations).toBeGreaterThan(0); expect(guard.violationCount).toBe(0); }
  return guard;
}

function hintedReads(records: readonly TrafficRecord[]) {
  return readRecords(records).flatMap(record => {
    if (!record.responseBody) return [];
    expect(record.status).toBe(200);
    const response = JSON.parse(record.responseBody) as PropertyAggregate;
    const request = JSON.parse(record.requestBody!) as PropertyRequest;
    expect(response.entries.map(row => row.source)).toEqual(request.entries);
    return response.entries.filter(row => row.read_constraint?.code === "verification_batch_bytes")
      .map(row => { byteHint(row); return { record, request, row }; });
  });
}

async function qualifiedSingleton(request: APIRequestContext, page: Page, prepared: CapacityProject,
  key: CapacityFixtureKey, reference: DescriptorReport, trace: PublicCapacityRead[]) {
  // Deliberately one source: batching the two large fitting pairs here would
  // legitimately hit the same byte limit again and is not a verification oracle.
  const aggregate = await capacityRead(request, prepared, [key], trace, `${key}-individual-verification`);
  const report = readyReport(aggregate.entries[0], prepared.libraryVersion);
  expect(report.input_hash).toBe(reference.input_hash);
  expect(report.model_status).toBe(reference.model_status);
  for (const id of CAPACITY_DESCRIPTORS) {
    expect(report.values.find(value => value.descriptor_id === id)).toEqual(reference.values.find(value => value.descriptor_id === id));
  }
  const observed = await inspect(page, [entryFor(prepared, key).id]);
  expect(observed.selected).toHaveLength(1); assertCells(observed.selected[0], report);
  return { aggregate, observed };
}

async function finish(page: Page, info: TestInfo, traffic: ReturnType<typeof observe>, evidence: Record<string, unknown>, failure: unknown) {
  const failures: unknown[] = failure === undefined ? [] : [failure];
  try { evidence.healthyGuard = await stopHealthyGuard(page); }
  catch (error) { failures.push(error); evidence.healthyGuardFailure = String(error); }
  try { evidence.retirement = await retirement(page, info, "terminal"); }
  catch (error) { failures.push(error); evidence.retirementFailure = String(error); }
  try { await traffic.drain(); }
  catch (error) { failures.push(error); }
  evidence.traffic = traffic.records; evidence.failures = failures.map(String);
  evidence.scope = "Real public source-verification byte capacity only. Annotation variants do not qualify distinct report content, cache pressure or latency.";
  evidence.diagnosticPolicy = "No SQL in this family. Diagnostic store accounting requires the outer positive closure and fresh raw DB/WAL/SHM retention first.";
  try { await writeFile(info.outputPath("source-byte-evidence.json"), JSON.stringify(evidence, null, 2)); }
  catch (error) { failures.push(error); }
  if (failures.length > 1) throw new AggregateError(failures, "Source-byte acquisition, retirement or evidence retention failed.");
  if (failures.length === 1) throw failures[0];
}

for (const scenario of ["joint", "singleton"] as const) {
  test(scenario === "joint"
    ? "subdivides genuinely deferred fitting artifact pairs while preserving qualified healthy aliases"
    : "settles an individually legal but unfittable artifact pair without physical failure or automatic retry", async ({ page, request }, info) => {
    test.setTimeout(600_000);
    const experimental = experimentalPolicy(), traffic = observe(page);
    const publicReads: PublicCapacityRead[] = [];
    const evidence: Record<string, unknown> = { scenario, experimental, publicReads };
    let failure: unknown;
    try {
      await freshApplicationStore(request, info);
      const referenceProject = await prepareCapacityReference(request, info);
      const referenceBefore = await captureCanonicalProject(request, referenceProject.project, info, "post-import",
        undefined, "reference-post-import");
      evidence.referenceCanonicalBefore = referenceBefore;
      const healthyIds = ["prefix", "suffix"].map(key => entryFor(referenceProject, key as CapacityFixtureKey).id);
      await mount(page, { experimental, descriptorIds: CAPACITY_DESCRIPTORS, selectedIds: healthyIds });
      evidence.referenceAcquisition = await sample(page, referenceProject.project, "open");
      const baseline = await capacityRead(request, referenceProject, ["prefix", "suffix"], publicReads, "qualified-reference");
      const reference = readyReport(baseline.entries[0], referenceProject.libraryVersion);
      expect(readyReport(baseline.entries[1], referenceProject.libraryVersion).input_hash).toBe(reference.input_hash);
      const qualifiedHealthy = await inspect(page, healthyIds);
      expect(qualifiedHealthy.selected).toHaveLength(2);
      for (const row of qualifiedHealthy.selected) assertCells(row, reference);
      evidence.reference = { baseline, qualifiedHealthy };
      await startHealthyGuard(page, qualifiedHealthy.selected);

      const referenceResponse = await request.get(`/api/v1/projects/${referenceProject.project.id}`); expect(referenceResponse.ok()).toBe(true);
      const referenceAfter = await referenceResponse.json() as Project; evidence.referenceCanonicalAfter = referenceAfter;
      assertCanonicalProjectUnchanged(referenceBefore, referenceAfter);
      const prepared = await addCapacityAnnotations(request, referenceProject, scenario, info);
      const canonicalBefore = await captureCanonicalProject(request, prepared.project, info, "post-import",
        undefined, "capacity-post-import");
      evidence.capacityCanonicalBefore = canonicalBefore;
      expect(experimental.maxAtoms, "The explicit experiment must admit this actual molecular membership.")
        .toBeGreaterThanOrEqual(prepared.project.entries.reduce((sum, entry) => sum + entry.ligand_designation.atom_ids.length, 0));
      const order: CapacityFixtureKey[] = scenario === "joint" ? ["prefix", "a", "b", "suffix"] : ["prefix", "oversized", "suffix"];
      // This explicit public preflight is intentional capacity evidence, never a cold-start claim.
      const ordered = await capacityRead(request, prepared, order, publicReads, "explicit-ordered-capacity-preflight");
      evidence.orderedPreflight = { actualOrder: ordered.entries.map(row => row.source.entry_id), response: ordered };
      expect(readyReport(ordered.entries[0], prepared.libraryVersion).input_hash).toBe(reference.input_hash);
      expect(readyReport(ordered.entries[ordered.entries.length - 1], prepared.libraryVersion).input_hash).toBe(reference.input_hash);
      byteHint(ordered.entries[scenario === "joint" ? 2 : 1]);
      if (scenario === "joint") expect(ordered.entries[1].read_constraint ?? null).toBeNull();

      await traffic.drain();
      const referenceIdle = await inspect(page);
      expect(referenceIdle.projectId).toBe(referenceProject.project.id);
      expect(referenceIdle.reading).toBe(false); expect(referenceIdle.unsettledRows).toBe(0);
      expect(referenceIdle.lease).toMatchObject({ state: "idle", mutation: null, consumerId: null, sequence: null, waveEntries: 0 });
      await traffic.drain();
      const referenceBoundary = { automaticOffset: traffic.records.length, nodeFence: performance.now(), referenceIdle };
      const automaticOffset = referenceBoundary.automaticOffset;
      evidence.referenceEpisodeBoundary = referenceBoundary;
      // Same owner, same project, actual newer public DTO: prior qualified healthy cells must remain current.
      evidence.capacityAcquisition = await sample(page, prepared.project, "open");
      await traffic.drain();
      const automatic = traffic.records.slice(automaticOffset), hints = hintedReads(automatic);
      expect(hints.length, "The real controller must receive the capacity hint; a setup-only probe is insufficient.").toBeGreaterThan(0);
      evidence.episodeBounds = sourceByteEpisodeBounds(traffic.records, referenceBoundary);
      evidence.automaticHintBodies = hints.map(({ request, row }) => ({ request, source: row.source, reason: row.reason }));
      if (scenario === "joint") {
        const a = entryFor(prepared, "a").id, b = entryFor(prepared, "b").id;
        expect(readRecords(automatic).some(record => {
          const body = JSON.parse(record.requestBody!) as PropertyRequest;
          return body.entries.some(row => row.entry_id === a) && body.entries.some(row => row.entry_id === b);
        })).toBe(true);
        expect(hints.length, "Deferred-only subdivision must not restart an unchanged full batch indefinitely.").toBeLessThanOrEqual(2 * prepared.project.entries.length - 1);
        for (const hint of hints) {
          expect(readRecords(automatic).some(record => record.requestAt >= hint.record.requestAt
            && (JSON.parse(record.requestBody!) as PropertyRequest).entries.length === 1
            && (JSON.parse(record.requestBody!) as PropertyRequest).entries[0].entry_id === hint.row.source.entry_id)).toBe(true);
        }
        const verified: { key: CapacityFixtureKey; result: Awaited<ReturnType<typeof qualifiedSingleton>> }[] = [];
        evidence.fittingVerification = verified;
        for (const key of order) verified.push({ key, result: await qualifiedSingleton(request, page, prepared, key, reference, publicReads) });
      } else {
        const oversized = entryFor(prepared, "oversized").id;
        expect(hints.every(hint => hint.row.source.entry_id === oversized)).toBe(true);
        expect(hints.length).toBeLessThanOrEqual(2);
        expect(hints.some(hint => hint.request.entries.length === 1)).toBe(true);
        expect(demandRecords(automatic).every(record => !(JSON.parse(record.requestBody!) as PropertyRequest)
          .entries.some(row => row.entry_id === oversized))).toBe(true);
        const actual = await capacityRead(request, prepared, ["oversized"], publicReads, "terminal-singleton-verification");
        byteHint(actual.entries[0]);
        const observed = await inspect(page, [oversized]);
        expect(observed.selected).toHaveLength(1);
        expect(["unavailable", "unverified"]).toContain(observed.selected[0].state);
        expect(observed.selected[0].values.every(value => value.value === null && value.state === "unavailable"),
          "Terminal capacity must not leave requested cells pending.").toBe(true);
        evidence.singleton = { actual, observed,
          limitation: "No READY report/input_hash is required from the intentionally unverifiable singleton; molecular invariance is checked on downloaded imported structures." };
        const healthy: Awaited<ReturnType<typeof qualifiedSingleton>>[] = [];
        evidence.healthyVerification = healthy;
        for (const key of ["prefix", "suffix"] as const) healthy.push(await qualifiedSingleton(request, page, prepared, key, reference, publicReads));
      }
      await traffic.drain();
      const settledCount = traffic.records.length, settled = await inspect(page);
      expect(settled.unsettledRows).toBe(0); expect(settled.reading).toBe(false);
      expect(settled.lease.state).toBe("idle"); expect(settled.lease.mutation).toBeNull();
      const observationMs = 2 * experimental.pollMs + 100;
      await page.waitForTimeout(observationMs);
      await traffic.drain();
      expect(traffic.records.length, "An unchanged settled attempt must not automatically reacquire the unfittable or completed rows.").toBe(settledCount);
      evidence.postSettlement = { observationMs, before: settled, after: await inspect(page),
        limitation: "Finite observation supports no automatic retry after settlement; it is not a lease-expiry proof or latency qualification." };
      const unchanged = await request.get(`/api/v1/projects/${prepared.project.id}`); expect(unchanged.ok()).toBe(true);
      const finalProject = await unchanged.json() as Project; evidence.capacityCanonicalAfter = finalProject;
      assertCanonicalProjectUnchanged(canonicalBefore, finalProject);
    } catch (error) { failure = error; }
    await finish(page, info, traffic, evidence, failure);
  });
}
