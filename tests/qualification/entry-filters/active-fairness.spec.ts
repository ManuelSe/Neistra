import { assertCanonicalProjectUnchanged } from "./projectCheckpoint";
import { writeFile } from "node:fs/promises";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { Project } from "../../../apps/web/src/api/types";
import type { PropertyPreferences } from "../../../apps/web/src/ligandProperties/types";
import { performanceBudget } from "../../e2e/support/performance";
import { activeFixture, actualActiveEdit, experimentalPolicy, observedNaturalWorkOrder, openActiveApp, retireActiveApp } from "./activeFairness";
import { metadata } from "./browserBaseline";
import { observeNaturalControls, type NaturalFairnessInputs, type NaturalTrigger } from "./naturalFairness";
import { requireFullReport } from "./scientificOracle";
import { assertProtocolBounds, captureCanonicalProject, freshApplicationStore, importCohort, inspect, mount, observe, registry, retirement, sample, source, verifyRows } from "./workloads";

// Both selectors are mandatory fresh campaigns. Trace instrumentation and timing
// are separate experiments. Neither sets production admission/polling defaults.
for (const traced of [true, false]) {
  test(traced
    ? "qualifies actual active App priority and ordinary fairness during naturally advancing distinct 1000-entry filter work"
    : "measures untraced actual active App edit during naturally advancing distinct 1000-entry filter work",
  async ({ browser, page, request }, info) => {
    test.setTimeout(1_200_000);
    const experimental = experimentalPolicy(), probeTraffic = observe(page), controls = observeNaturalControls(page);
    expect(experimental.maxEntries).toBe(32); expect(experimental.maxAtoms).toBe(16_384);
    const evidence: Record<string, unknown> = { experimental, traced,
      scope: "Independent real App active project and standalone filter-controller 1000-entry project compete on the ordinary global worker. Integrated App-only same-project acceptance is separate.",
      qualification: "Native component evidence only. Final closure/copy/full-trace/source/job/resource replay remains mandatory.",
      policy: "Natural bounded waves progress without intercepted acknowledgements. No production defaults, speedup, strict-host or physical-device claim." };
    let activeContext: BrowserContext | undefined;
    let activePage: Page | undefined;
    let appTraffic: ReturnType<typeof observe> | undefined;
    let measurement: ReturnType<typeof sample> | undefined;
    let originalPreferences: PropertyPreferences | undefined;
    const failures: unknown[] = [];
    try {
      evidence.prerequisite = await metadata(info); // Current038 deliberately cannot qualify released161 behavior.
      expect(process.env.NEISTRA_ENTRY_FILTER_CACHE_TRACE).toBeUndefined();
      if (traced) expect(process.env.NEISTRA_PROPERTY_WORKER_TRACE).toBeTruthy();
      else expect(process.env.NEISTRA_PROPERTY_WORKER_TRACE).toBeUndefined();
      await freshApplicationStore(request, info);
      const preferencesPath = "/api/v1/workspace/ligand-property-preferences";
      const preferences = await request.get(preferencesPath); expect(preferences.ok()).toBe(true);
      originalPreferences = await preferences.json() as PropertyPreferences;
      const enabled = await request.put(preferencesPath, { data: { expected_revision: originalPreferences.revision,
        enabled_categories: ["composition", "polarity", "lipophilicity", "flexibility"] } });
      expect(enabled.ok(), await enabled.text()).toBe(true);
      const definitions = await registry(request), descriptorIds = definitions.definitions.map(item => item.id);
      evidence.registry = definitions;
      // Actual scientific content for the active edit is independent of every
      // distinct cold bulk graph. Fixture/original verification occurs before demand.
      const active = await activeFixture(request, info);
      const cohort = await importCohort(request, "distinct", 1000, info), project: Project = cohort.project;
      expect(project.entries.every(entry => source(entry).atom_ids.length === 21), "Unchanged distinct 21-atom cohort.").toBe(true);
      const canonicalBefore = await captureCanonicalProject(request, project, info, "post-import");
      evidence.bulkCanonicalPreservationBefore = canonicalBefore;
      expect(project.id).not.toBe(active.project.id); evidence.activeFixture = active.proof;
      activeContext = await browser.newContext({ viewport: info.project.use.viewport, isMobile: info.project.use.isMobile,
        hasTouch: info.project.use.hasTouch, userAgent: info.project.use.userAgent, deviceScaleFactor: info.project.use.deviceScaleFactor,
        baseURL: String(info.project.use.baseURL ?? `http://127.0.0.1:${process.env.NEISTRA_E2E_WEB_PORT ?? "5173"}`) });
      const appPage = await activeContext.newPage(); activePage = appPage; appTraffic = observe(appPage);
      const prepared = await openActiveApp(appPage, active.project, active.carbonCount);
      evidence.initialAutomaticReady = prepared.initial;
      await mount(page, { experimental, descriptorIds });
      measurement = sample(page, project, "open"); void measurement.catch(() => undefined);
      const acknowledgement = await Promise.race([controls.firstPendingAck(), measurement.then(() => {
        throw new Error("Bulk settled before the first genuine pending ACK and one-shot trigger.");
      })]);
      evidence.firstCompletePendingAck = acknowledgement;
      const before = await inspect(page), inspectedAtNodeMs = performance.now();
      expect(before.projectId).toBe(project.id); expect(before.unsettledRows).toBeGreaterThan(0);
      evidence.beforeActiveEdit = { observedNodeMs: inspectedAtNodeMs, probe: before };
      const ordinarySubmittedAtNodeMs = performance.now();
      const ordinaryResponse = await request.post(`/api/v1/projects/${active.project.id}/jobs`, { data: {
        job_type: "molweave.demo.structure_statistics", parameters: { step_count: 1, delay_ms: 0 },
        inputs: [{ role: "structure", entry_id: active.entry.id }],
      } });
      expect(ordinaryResponse.ok(), await ordinaryResponse.text()).toBe(true);
      const ordinary = await ordinaryResponse.json() as { id: string; created_at: string };
      evidence.ordinary = ordinary;
      const editInvokedAtNodeMs = performance.now();
      const trigger: NaturalTrigger = { firstPendingAckId: acknowledgement.id, inspectedAtNodeMs, unsettledRows: before.unsettledRows,
        ordinarySubmittedAtNodeMs, editInvokedAtNodeMs, ordinarySubmissions: 1, editInvocations: 1 };
      evidence.naturalTrigger = trigger;
      const changed = await actualActiveEdit(appPage, active.project, prepared.button, active.carbonCount, prepared.initial.report.input_hash);
      evidence.actualActiveEdit = changed;
      await expect.poll(async () => {
        const response = await request.get(`/api/v1/jobs/${ordinary.id}`); expect(response.ok()).toBe(true);
        const state = await response.json() as { status: string };
        expect(["queued", "running", "completed"]).toContain(state.status); return state.status;
      }, { timeout: 120_000 }).toBe("completed");
      // No manual property READ is issued until exact-source automatic App READY
      // and the changed numeric publication above have both been established.
      const orderInputs: NaturalFairnessInputs = { bulkProjectId: project.id, bulkSources: project.entries.map(source), descriptorIds, activeProjectId: active.project.id, activeSource: source(changed.entry),
        activeInputHash: changed.ready.report.input_hash, appRequests: changed.requests, ordinary };
      evidence.workOrderInputs = orderInputs;
      if (traced) {
        const order = await observedNaturalWorkOrder(info, orderInputs, page, controls, trigger);
        evidence.workOrder = order;
        // Freeze complete control history and literal producer prefix. Later
        // generations cannot repair a missing witness in post-closure replay.
        await writeFile(info.outputPath("active-fairness-natural-work-order.json"), JSON.stringify({ inputs: orderInputs,
          fence: order.fence, proof: order.proof, prefix: order.prefix,
          finalQualification: order.finalQualification }, null, 2));
      } else {
        performanceBudget(changed.timing.feedbackMs, 100, "untraced active edit feedback during natural filter bulk", true);
        performanceBudget(changed.timing.automaticNetworkReadyMs, 5000, "untraced automatic active current READY during natural filter bulk", true);
        evidence.targets = { feedbackMs: 100, activeNetworkReadyMs: 5000,
          feedbackWithinTarget: changed.timing.feedbackMs <= 100, activeWithinTarget: changed.timing.automaticNetworkReadyMs <= 5000 };
        evidence.workOrder = { qualification: "NOT_APPLICABLE to untraced timing: actual productive-order proof belongs to the separate traced case. No order inferred from elapsed time, pending counts or child starts." };
      }
      evidence.bulkSettlement = await measurement; measurement = undefined;
      evidence.bulkVerification = await verifyRows(page, request, project, descriptorIds);
      const verification = evidence.bulkVerification as Awaited<ReturnType<typeof verifyRows>>;
      expect(descriptorIds).toHaveLength(14);
      const hashes = verification.reports.flatMap(aggregate => aggregate.entries.map(row => requireFullReport(row, descriptorIds).input_hash));
      expect(hashes).toHaveLength(1000); expect(new Set(hashes).size).toBe(1000);
      await probeTraffic.drain(); await appTraffic.drain();
      assertProtocolBounds(probeTraffic.records);
      const canonical = await request.get(`/api/v1/projects/${project.id}`); expect(canonical.ok()).toBe(true);
      const finalProject = await canonical.json() as Project; evidence.bulkCanonicalPreservationAfter = finalProject;
      assertCanonicalProjectUnchanged(canonicalBefore, finalProject);
      evidence.completedNativeWorkflow = true;
      evidence.certificationState = { nativeWorkflow: "COMPLETED_IF_CASE_EXITS_SUCCESSFULLY",
        productiveOrder: traced ? "PRELIMINARY_OBSERVED_PREFIX_ONLY_PENDING_CLOSED_REPLAY" : "SEPARATE_TRACED_CASE_REQUIRED",
        finalWholeTraceAndStoreJoins: "PENDING_OUTER_POSITIVE_CLOSURE_AND_EXACT_COPIES",
        finalFeatureAndRelease: "NOT_QUALIFIED_BY_THIS_COMPONENT_CASE" };
    } catch (error) { failures.push(error); }
    finally {
      // Preserve the original observation before any retirement or sample wait.
      // Cancellation retains these raw browser-clock fields without backfilling.
      if (activePage) {
        try {
          evidence.activeAppObservationBeforeCleanup = await activePage.evaluate(() => window.entryFilterActiveFairness ?? null);
          await writeFile(info.outputPath("active-fairness-app-observation-before-cleanup.json"),
            JSON.stringify(evidence.activeAppObservationBeforeCleanup, null, 2));
        } catch (error) { failures.push(error); }
        try { await activePage.evaluate(() => window.entryFilterActiveFairnessSampler?.cancel("cancelled")); }
        catch (error) { failures.push(error); }
      }
      // Retire the probe before the independent App owner. Preserve uncertainty
      // and every original/cleanup failure; this flow never holds an ACK.
      try { evidence.probeRetirement = await retirement(page, info, "active-fairness"); }
      catch (error) { failures.push(error); }
      if (measurement) {
        // retirement invalidates the sample's RAF; await a settled rejection or
        // retain the bounded original timeout rather than abandoning a promise.
        try { evidence.lateBulkSettlement = await measurement; } catch (error) { failures.push(error); }
      }
      try { await probeTraffic.drain(); if (appTraffic) await appTraffic.drain(); }
      catch (error) { failures.push(error); }
      if (activePage && appTraffic) {
        try { evidence.activeAppRetirement = await retireActiveApp(activePage, request, appTraffic); }
        catch (error) { failures.push(error); }
      }
      if (activeContext) { try { await activeContext.close(); } catch (error) { failures.push(error); } }
      if (originalPreferences) {
        try {
          const path = "/api/v1/workspace/ligand-property-preferences", current = await request.get(path);
          expect(current.ok()).toBe(true); const latest = await current.json() as PropertyPreferences;
          const restored = await request.put(path, { data: { expected_revision: latest.revision, enabled_categories: originalPreferences.enabled_categories } });
          expect(restored.ok(), await restored.text()).toBe(true); evidence.restoredPreferences = await restored.json();
        } catch (error) { failures.push(error); }
      }
      try { await controls.drain(); evidence.completeNaturalControlHistory = controls.snapshot(); }
      catch (error) { failures.push(error); }
      evidence.probeTraffic = probeTraffic.records; evidence.appTraffic = appTraffic?.records ?? [];
      evidence.failures = failures.map(error => error instanceof Error ? `${error.name}: ${error.message}` : String(error));
      try { await writeFile(info.outputPath("active-fairness-evidence.json"), JSON.stringify(evidence, null, 2)); }
      catch (error) { failures.push(error); }
    }
    if (failures.length > 1) throw new AggregateError(failures, "Active fairness workflow, retirement or evidence retention failed.");
    if (failures.length === 1) throw failures[0];
  });
}
