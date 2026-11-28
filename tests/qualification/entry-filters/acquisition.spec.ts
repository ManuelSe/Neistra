import { writeFile } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import type { Project } from "../../../apps/web/src/api/types";
import type { PropertyAggregate, PropertyPreferences } from "../../../apps/web/src/ligandProperties/types";
import type { ExperimentalEntryFilterPolicy } from "../../../apps/web/src/test/entryFilterAcquisitionHarness";
import { performanceBudget } from "../../e2e/support/performance";
import { allocationRecords, assertProtocolBounds, captureCanonicalProject, demandRecords, freshApplicationStore, importCohort, inspect, mount,
  observe, propertyPath, readRecords, registry, retirement, sample, source, verifyRows, type TrafficRecord } from "./workloads";
import { assertStoppedCurrentRows } from "./rowOracle";
import { assertCanonicalProjectUnchanged } from "./projectCheckpoint";

async function inspectCompleteRows(page: Page, entryIds: readonly string[]) {
  const rows: Awaited<ReturnType<typeof inspect>>["selected"][number][] = [];
  for (let offset = 0; offset < entryIds.length; offset += 16) {
    rows.push(...(await inspect(page, entryIds.slice(offset, offset + 16))).selected);
  }
  // Retain the original small presentation selection for subsequent Retry observation.
  if (entryIds.length) await inspect(page, entryIds.slice(0, 16));
  return rows;
}

// These are mandatory selected campaigns, never hidden behind skip/registration
// gates. The outer coordinator starts ONE exact title+runner in a never-used
// store and retains its inventory, execution, worker trace and closed raw store.
// This core family does not qualify App rows, foreign pins, legal large pairs,
// retiring overlap, active-sidebar priority or production admission constants.
function policy(): ExperimentalEntryFilterPolicy {
  const raw = process.env.NEISTRA_ENTRY_FILTER_EXPERIMENTAL_POLICY;
  expect(raw, "Supply an explicit experimental policy; no production admission/polling defaults exist here.").toBeTruthy();
  const value = JSON.parse(raw!) as ExperimentalEntryFilterPolicy;
  expect(Object.keys(value).sort()).toEqual(["disposeTimeoutMs", "maxAtoms", "maxEntries", "pollMs", "releaseRetryMs"]);
  for (const number of Object.values(value)) { expect(Number.isSafeInteger(number)).toBe(true); expect(number).toBeGreaterThan(0); }
  expect(value.maxEntries).toBeLessThanOrEqual(200); expect(value.maxAtoms).toBeLessThanOrEqual(65_536);
  return value;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve };
}
const preferencesPath = "/api/v1/workspace/ligand-property-preferences";
async function preferences(request: APIRequestContext) {
  const response = await request.get(preferencesPath); expect(response.ok()).toBe(true); return response.json() as Promise<PropertyPreferences>;
}
function readyReports(records: readonly TrafficRecord[]) {
  return readRecords(records).flatMap(record => record.responseBody ? [(JSON.parse(record.responseBody) as PropertyAggregate)] : [])
    .flatMap(aggregate => aggregate.entries).filter(row => row.report !== null);
}
/** Keep original failure and cleanup failure together rather than silently replacing either. */
async function cleanup(page: Page, info: TestInfo, traffic: ReturnType<typeof observe>, evidence: Record<string, unknown>, failure: unknown) {
  let cleanupFailure: unknown;
  try { evidence.retirement = await retirement(page, info, "terminal"); }
  catch (error) { cleanupFailure = error; evidence.retirementFailure = String(error); }
  await traffic.drain(); evidence.traffic = traffic.records;
  evidence.failure = failure === undefined ? null : String(failure);
  evidence.scope = "Core actual-probe protocol/acquisition only. Full App integration and remaining resource families are separate required qualification.";
  evidence.hostPolicy = "Portable comparisons retain every target miss; strict opt-in alone enforces D148. Experimental policy is not qualified by selecting it.";
  let evidenceFailure: unknown;
  try { await writeFile(info.outputPath("acquisition-evidence.json"), JSON.stringify(evidence, null, 2)); }
  catch (error) { evidenceFailure = error; }
  const failures = [failure, cleanupFailure, evidenceFailure].filter(error => error !== undefined);
  if (failures.length > 1) throw new AggregateError(failures, "Acquisition, retirement or evidence retention failed.");
  if (failures.length === 1) throw failures[0];
}

for (const kind of ["repeated", "distinct", "mixed"] as const) {
  for (const count of [100, 1000]) {
    test(`acquires ${kind} ${count} entries cold and reuses warm coverage`, async ({ page, request }, info) => {
      test.setTimeout(600_000);
      const experimental = policy(), traffic = observe(page), evidence: Record<string, unknown> = { kind, count, experimental };
      let failure: unknown;
      try {
        await freshApplicationStore(request, info);
        const definitions = await registry(request), descriptorIds = definitions.definitions.map(definition => definition.id).sort();
        evidence.registry = definitions;
        const fixture = await importCohort(request, kind, count, info), project = fixture.project;
        const canonicalBeforeResponse = await request.get(`/api/v1/projects/${project.id}`); expect(canonicalBeforeResponse.ok()).toBe(true);
        const canonicalBefore = await canonicalBeforeResponse.json() as Project;
        evidence.canonicalProjectBefore = canonicalBefore;
        // Public imports and immutable-original downloads precede this dedicated
        // page. No full App, manual property READ or demand has warmed the store.
        await mount(page, { experimental, descriptorIds });
        evidence.cold = await sample(page, project, "open");
        await traffic.drain();
        const coldRecords = [...traffic.records];
        expect(readRecords(coldRecords).length).toBeGreaterThan(0);
        expect(allocationRecords(coldRecords)).toHaveLength(1);
        expect(demandRecords(coldRecords).length, "Fresh-store cold acquisition must observe genuine demand.").toBeGreaterThan(0);
        const initialRead = readRecords(coldRecords)[0];
        expect(initialRead.responseBody).toBeTruthy();
        const initial = JSON.parse(initialRead.responseBody!) as PropertyAggregate;
        expect(initial.entries.length).toBeGreaterThan(0);
        expect(initial.entries.every(row => row.report === null), "Retain unexpected warm data; never fabricate a cold result.").toBe(true);
        assertProtocolBounds(coldRecords);
        evidence.coldVerification = await verifyRows(page, request, project, descriptorIds);
        const proof = evidence.coldVerification as Awaited<ReturnType<typeof verifyRows>>;
        const hashes = proof.reports.flatMap(aggregate => aggregate.entries.flatMap(row => row.report ? [row.report.input_hash] : []));
        if (kind === "repeated") { expect(hashes).toHaveLength(count); expect(new Set(hashes).size).toBe(1); }
        if (kind === "distinct") { expect(hashes).toHaveLength(count); expect(new Set(hashes).size).toBe(count); }
        if (kind === "mixed") {
          expect(new Set(fixture.inputs.map(input => input.format)).size).toBe(4);
          expect(project.entries.some(entry => entry.ligand_designation.status !== "resolved")
            || proof.reports.some(aggregate => aggregate.entries.some(row => !row.report || row.report.values.some(value => value.status !== "ready")))).toBe(true);
          evidence.actualMixedOutcomes = project.entries.map(entry => ({ entryId: entry.id, sourceFormat: entry.source_format,
            designation: entry.ligand_designation.status, warningCodes: entry.warnings.map(warning => warning.code),
            state: proof.observed.find(row => row.entryId === entry.id)!.state }));
        }
        evidence.coldAutomaticReportRows = readyReports(coldRecords).length;
        evidence.coldLongTasks = await page.evaluate(() => window.entryFilterQualification!.longTasks);
        const cold = evidence.cold as Awaited<ReturnType<typeof sample>>;
        performanceBudget(cold.durationMs, 5000, `${kind} ${count} probe bulk acquisition`, true);
        evidence.coldTargetComparisons = { coldMs: 2000, bulkMs: 5000, actualMs: cold.durationMs,
          coldWithinTarget: cold.durationMs <= 2000, bulkWithinTarget: cold.durationMs <= 5000 };
        await retirement(page, info, "cold");
        const warmOffset = traffic.records.length;
        // New QueryClient/matrix/controller, same server store: proves backend
        // warm reuse, rather than only retaining the first matrix's cells.
        await mount(page, { experimental, descriptorIds });
        evidence.warm = await sample(page, project, "open");
        await traffic.drain(); const warmRecords = traffic.records.slice(warmOffset);
        expect(readRecords(warmRecords).length).toBeGreaterThan(0);
        expect(allocationRecords(warmRecords)).toHaveLength(0); expect(demandRecords(warmRecords)).toHaveLength(0);
        assertProtocolBounds(warmRecords);
        evidence.warmVerification = await verifyRows(page, request, project, descriptorIds);
        const warm = evidence.warm as Awaited<ReturnType<typeof sample>>;
        performanceBudget(warm.durationMs, 100, `${kind} ${count} probe shared-cache acquisition`, true);
        const beforeRemount = traffic.records.length, before = await inspect(page);
        await page.evaluate(() => window.entryFilterAcquisitionTest!.current!.remountPresenter());
        await expect.poll(async () => (await inspect(page)).presenterGeneration).toBe(before.presenterGeneration + 1);
        await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
        expect(traffic.records.length).toBe(beforeRemount);
        const canonicalResponse = await request.get(`/api/v1/projects/${project.id}`); expect(canonicalResponse.ok()).toBe(true);
        const canonicalAfter = await canonicalResponse.json() as Project;
        evidence.canonicalProjectAfter = canonicalAfter;
        expect(canonicalAfter).toEqual(canonicalBefore);
        evidence.browser = await page.evaluate(() => ({ longTasks: window.entryFilterQualification!.longTasks,
          heap: "memory" in performance ? (() => {
            const memory = (performance as Performance & { memory: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
            return { usedJSHeapSize: memory.usedJSHeapSize, totalJSHeapSize: memory.totalJSHeapSize, jsHeapSizeLimit: memory.jsHeapSizeLimit };
          })() : null,
          summary: window.entryFilterAcquisitionTest!.current!.inspect() }));
      } catch (error) { failure = error; }
      await cleanup(page, info, traffic, evidence, failure);
    });
  }
}

test("expands genuine partial descriptor coverage in a fresh store", async ({ page, request }, info) => {
  test.setTimeout(240_000);
  const experimental = policy(), traffic = observe(page), evidence: Record<string, unknown> = { experimental };
  let failure: unknown, originalPreferences: PropertyPreferences | undefined;
  try {
    await freshApplicationStore(request, info);
    originalPreferences = await preferences(request);
    const hidden = await request.put(preferencesPath, { data: { expected_revision: originalPreferences.revision, enabled_categories: [] } });
    expect(hidden.ok(), await hidden.text()).toBe(true); evidence.hiddenPreferences = await hidden.json();
    const fixture = await importCohort(request, "repeated", 100, info), project = fixture.project;
    const canonicalBefore = await captureCanonicalProject(request, project, info, "post-import");
    evidence.canonicalPreservationBefore = canonicalBefore;
    const initialIds = ["heavy_atom_count"], expandedIds = ["heavy_atom_count", "molecular_weight", "tpsa"];
    await mount(page, { experimental, descriptorIds: initialIds });
    evidence.initial = await sample(page, project, "open"); await traffic.drain();
    expect(demandRecords(traffic.records).length).toBeGreaterThan(0);
    evidence.initialVerification = await verifyRows(page, request, project, initialIds);
    const baselineResponse = await request.post(`${propertyPath(project)}/read`, {
      data: { entries: [source(project.entries[0])], descriptor_ids: expandedIds } });
    expect(baselineResponse.ok()).toBe(true); const baseline = await baselineResponse.json() as PropertyAggregate;
    evidence.partialBaseline = baseline;
    expect(baseline.entries).toHaveLength(1);
    expect(baseline.entries[0].report?.values.find(value => value.descriptor_id === "heavy_atom_count")?.status).toBe("ready");
    expect(baseline.entries[0].report?.coverage).not.toContain("molecular_weight");
    expect(baseline.entries[0].report?.coverage).not.toContain("tpsa");
    const initialRecords = [...traffic.records];
    assertProtocolBounds(initialRecords);
    const offset = traffic.records.length;
    evidence.expansion = await sample(page, project, "expand", expandedIds); await traffic.drain();
    const expansion = traffic.records.slice(offset);
    expect(readRecords(expansion).length).toBeGreaterThan(0); expect(demandRecords(expansion).length).toBeGreaterThan(0);
    expect(allocationRecords(expansion)).toHaveLength(1);
    expect(allocationRecords(traffic.records)).toHaveLength(2);
    assertProtocolBounds(expansion);
    const expandedVerification = await verifyRows(page, request, project, expandedIds);
    evidence.expandedVerification = expandedVerification;
    const initialVerification = evidence.initialVerification as Awaited<ReturnType<typeof verifyRows>>;
    expect(expandedVerification.observed.map(row => ({ id: row.entryId,
      value: row.values.find(value => value.descriptorId === "heavy_atom_count") })))
      .toEqual(initialVerification.observed.map(row => ({ id: row.entryId,
        value: row.values.find(value => value.descriptorId === "heavy_atom_count") })));
    const selectedIds = project.entries.map(entry => entry.id), beforeStop = await inspectCompleteRows(page, selectedIds);
    await page.evaluate(() => window.entryFilterAcquisitionTest!.current!.stop());
    const afterStop = await inspectCompleteRows(page, selectedIds);
    evidence.stopPreservation = { before: beforeStop, after: afterStop,
      scope: "Every current row and requested cell is retained; only the paused missing-work fallback changes. Browser inspection grants no property work." };
    assertStoppedCurrentRows(selectedIds, expandedIds, beforeStop, afterStop);
    const before = traffic.records.length;
    evidence.retry = await sample(page, project, "retry"); await traffic.drain();
    expect(readRecords(traffic.records.slice(before)).length).toBeGreaterThan(0);
    expect(demandRecords(traffic.records.slice(before))).toHaveLength(0);
    expect(allocationRecords(traffic.records.slice(before))).toHaveLength(0);
    const finalResponse = await request.get(`/api/v1/projects/${project.id}`); expect(finalResponse.ok()).toBe(true);
    const finalProject = await finalResponse.json() as Project; evidence.canonicalPreservationAfter = finalProject;
    assertCanonicalProjectUnchanged(canonicalBefore, finalProject);
  } catch (error) { failure = error; }
  if (originalPreferences) {
    try {
      const current = await preferences(request);
      const restored = await request.put(preferencesPath, { data: { expected_revision: current.revision, enabled_categories: originalPreferences.enabled_categories } });
      expect(restored.ok()).toBe(true); evidence.restoredPreferences = await restored.json();
    } catch (error) { failure = failure === undefined ? error : new AggregateError([failure, error], "Partial acquisition and preferences restore failed."); }
  }
  await cleanup(page, info, traffic, evidence, failure);
});

test("publishes genuine cold READ values before an accepted demand acknowledgement is released", async ({ page, request }, info) => {
  test.setTimeout(240_000);
  const experimental = policy(), traffic = observe(page), evidence: Record<string, unknown> = { experimental };
  const accepted = deferred<{ body: PropertyAggregate; status: number; acceptedAt: number }>(), release = deferred<void>(), completed = deferred<void>();
  let held = false, failure: unknown, measurement: Promise<Awaited<ReturnType<typeof sample>>> | undefined;
  try {
    await freshApplicationStore(request, info);
    const fixture = await importCohort(request, "repeated", 100, info), project: Project = fixture.project;
    const canonicalBefore = await captureCanonicalProject(request, project, info, "post-import");
    evidence.canonicalPreservationBefore = canonicalBefore;
    const descriptorIds = ["heavy_atom_count", "molecular_weight"];
    await page.route(url => url.pathname.startsWith(`${propertyPath(project)}/consumers/`), async route => {
      if (held || route.request().method() !== "PUT") { await route.continue(); return; }
      held = true;
      try {
        const response = await route.fetch(); expect(response.ok(), await response.text()).toBe(true);
        const body = await response.json() as PropertyAggregate;
        expect(body.project_id).toBe(project.id); expect(body.consumer_id).toBeTruthy();
        accepted.resolve({ body, status: response.status(), acceptedAt: performance.now() });
        await release.promise; await route.fulfill({ response });
      } finally { completed.resolve(); }
    });
    await mount(page, { experimental, descriptorIds });
    measurement = sample(page, project, "open");
    // Attach rejection immediately while the route is intentionally held.
    void measurement.catch(() => undefined);
    const acceptance = await Promise.race([accepted.promise,
      measurement.then(() => { throw new Error("Cold demand was never held before settlement."); })]);
    evidence.acceptance = acceptance;
    const demandedSourceIds = acceptance.body.entries.map(row => row.source.entry_id);
    expect(demandedSourceIds.length).toBeGreaterThan(0);
    const selectedIds = demandedSourceIds.slice(0, 16);
    await expect.poll(async () => {
      const state = await inspect(page, selectedIds);
      return state.selected.length === selectedIds.length && state.selected.every(row => row.state === "current"
        && row.values.every(value => value.state === "ready" && typeof value.value === "number"));
    }, { timeout: 45_000 }).toBe(true);
    const beforeRelease = await inspect(page, selectedIds);
    expect(beforeRelease.lease.mutation, "The original demand acknowledgement must still occupy its serialized mutation slot.").toBe("demand");
    await traffic.drain();
    const originalRead = readRecords(traffic.records)[0]; expect(originalRead.responseBody).toBeTruthy();
    expect((JSON.parse(originalRead.responseBody!) as PropertyAggregate).entries.every(row => row.report === null)).toBe(true);
    const readyBeforeAck = readyReports(traffic.records).filter(row => selectedIds.includes(row.source.entry_id));
    expect(new Set(readyBeforeAck.map(row => row.source.entry_id)).size).toBe(selectedIds.length);
    evidence.readyBeforeAcknowledgement = { observedAt: performance.now(), beforeRelease, readyBeforeAck };
    evidence.acknowledgementReleaseAt = performance.now(); release.resolve(); await completed.promise;
    evidence.complete = await measurement; await traffic.drain();
    evidence.verification = await verifyRows(page, request, project, descriptorIds);
    expect(allocationRecords(traffic.records)).toHaveLength(1); assertProtocolBounds(traffic.records);
    const finalResponse = await request.get(`/api/v1/projects/${project.id}`); expect(finalResponse.ok()).toBe(true);
    const finalProject = await finalResponse.json() as Project; evidence.canonicalPreservationAfter = finalProject;
    assertCanonicalProjectUnchanged(canonicalBefore, finalProject);
  } catch (error) { failure = error; }
  finally { release.resolve(); }
  if (measurement) {
    try { evidence.finalMeasurement = await measurement; }
    catch (error) { failure = failure === undefined ? error : new AggregateError([failure, error], "Held acknowledgement and final measurement failed."); }
  }
  await cleanup(page, info, traffic, evidence, failure);
});
