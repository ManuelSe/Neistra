import { assertCanonicalProjectUnchanged } from "./projectCheckpoint";
import { writeFile } from "node:fs/promises";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { Project } from "../../../apps/web/src/api/types";
import type { PropertyPreferences } from "../../../apps/web/src/ligandProperties/types";
import { performanceBudget } from "../../e2e/support/performance";
import { activeFixture, actualActiveEdit, experimentalPolicy, holdFirstDemand, observedWorkOrder, openActiveApp, retireActiveApp, type FairnessInputs } from "./activeFairness";
import { metadata } from "./browserBaseline";
import { assertProtocolBounds, captureCanonicalProject, freshApplicationStore, importCohort, inspect, mount, observe, registry, retirement, sample, source, verifyRows } from "./workloads";

// Both selectors are mandatory fresh campaigns. Trace instrumentation and timing
// are separate experiments. Neither sets production admission/polling defaults.
for (const traced of [true, false]) {
  test(traced
    ? "qualifies actual active App priority and ordinary fairness during an accepted held distinct 1000-entry filter wave"
    : "measures untraced actual active App edit during an accepted held distinct 1000-entry filter wave",
  async ({ browser, page, request }, info) => {
    test.setTimeout(1_200_000);
    const experimental = experimentalPolicy(), probeTraffic = observe(page);
    const evidence: Record<string, unknown> = { experimental, traced,
      scope: "Independent real App active project and standalone filter-controller 1000-entry project compete on the ordinary global worker. Integrated App-only same-project acceptance is separate.",
      qualification: "Native component evidence only. Final closure/copy/full-trace/source/job/resource replay remains mandatory.",
      policy: "Held acknowledgement is an adversity workload, not ordinary bulk latency. No production defaults, speedup, strict-host or physical-device claim." };
    let activeContext: BrowserContext | undefined;
    let activePage: Page | undefined;
    let appTraffic: ReturnType<typeof observe> | undefined;
    let held: Awaited<ReturnType<typeof holdFirstDemand>> | undefined;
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
      const canonicalBefore = await captureCanonicalProject(request, project, info, "post-import");
      evidence.bulkCanonicalPreservationBefore = canonicalBefore;
      expect(project.id).not.toBe(active.project.id); evidence.activeFixture = active.proof;
      activeContext = await browser.newContext({ viewport: info.project.use.viewport, isMobile: info.project.use.isMobile,
        hasTouch: info.project.use.hasTouch, userAgent: info.project.use.userAgent, deviceScaleFactor: info.project.use.deviceScaleFactor,
        baseURL: String(info.project.use.baseURL ?? `http://127.0.0.1:${process.env.NEISTRA_E2E_WEB_PORT ?? "5173"}`) });
      const appPage = await activeContext.newPage(); activePage = appPage; appTraffic = observe(appPage);
      const prepared = await openActiveApp(appPage, active.project, active.carbonCount);
      evidence.initialAutomaticReady = prepared.initial;
      held = await holdFirstDemand(page, project);
      await mount(page, { experimental, descriptorIds });
      measurement = sample(page, project, "open"); void measurement.catch(() => undefined);
      const acceptance = await Promise.race([held.accepted, measurement.then(() => {
        throw new Error("Bulk settled without the required genuine accepted held demand.");
      })]);
      evidence.acceptedHeldWave = acceptance;
      const before = await inspect(page, acceptance.request.entries.slice(0, 16).map(item => item.entry_id));
      expect(before.lease.mutation).toBe("demand");
      evidence.beforeActiveEdit = { observedNodeMs: performance.now(), probe: before };
      const ordinaryResponse = await request.post(`/api/v1/projects/${active.project.id}/jobs`, { data: {
        job_type: "molweave.demo.structure_statistics", parameters: { step_count: 1, delay_ms: 0 },
        inputs: [{ role: "structure", entry_id: active.entry.id }],
      } });
      expect(ordinaryResponse.ok(), await ordinaryResponse.text()).toBe(true);
      const ordinary = await ordinaryResponse.json() as { id: string; created_at: string };
      evidence.ordinary = ordinary;
      const changed = await actualActiveEdit(appPage, active.project, prepared.button, active.carbonCount, prepared.initial.report.input_hash);
      evidence.actualActiveEdit = changed;
      expect((await inspect(page)).lease.mutation, "Actual edit/automatic publication occurred while the original PUT acknowledgement was still held.").toBe("demand");
      await expect.poll(async () => {
        const response = await request.get(`/api/v1/jobs/${ordinary.id}`); expect(response.ok()).toBe(true);
        const state = await response.json() as { status: string };
        expect(["queued", "running", "completed"]).toContain(state.status); return state.status;
      }, { timeout: 120_000 }).toBe("completed");
      // No manual property READ is issued until exact-source automatic App READY
      // and the changed numeric publication above have both been established.
      const orderInputs: FairnessInputs = { activeProjectId: active.project.id, activeSource: source(changed.entry),
        activeInputHash: changed.ready.report.input_hash, appRequests: changed.requests, accepted: acceptance, ordinary };
      evidence.workOrderInputs = orderInputs;
      if (traced) {
        const originalHeldOwner = held;
        const order = await observedWorkOrder(info, orderInputs, page, probeTraffic, originalHeldOwner.isHeld);
        evidence.workOrder = order;
        // Retain exact bytes/fence/producer-generation authority before allowing
        // ACK delivery or any replacement PUT. Final replay must preserve it.
        await writeFile(info.outputPath("active-fairness-held-work-order.json"), JSON.stringify({ inputs: orderInputs,
          fence: order.fence, proof: order.proof, prefix: order.prefix,
          syntheticNegativeControls: order.syntheticNegativeControls,
          finalQualification: order.finalQualification }, null, 2));
      } else {
        performanceBudget(changed.timing.feedbackMs, 100, "untraced active edit feedback during held filter bulk", true);
        performanceBudget(changed.timing.automaticNetworkReadyMs, 5000, "untraced automatic active current READY during held filter bulk", true);
        evidence.targets = { feedbackMs: 100, activeNetworkReadyMs: 5000,
          feedbackWithinTarget: changed.timing.feedbackMs <= 100, activeWithinTarget: changed.timing.automaticNetworkReadyMs <= 5000 };
        evidence.workOrder = { qualification: "NOT_APPLICABLE to untraced timing: actual productive-order proof belongs to the separate traced case. No order inferred from elapsed time, pending counts or child starts." };
      }
      evidence.acknowledgementReleaseNodeMs = performance.now(); held.release(); await held.finish(); held = undefined;
      evidence.bulkSettlement = await measurement; measurement = undefined;
      evidence.bulkVerification = await verifyRows(page, request, project, descriptorIds);
      const verification = evidence.bulkVerification as Awaited<ReturnType<typeof verifyRows>>;
      const hashes = verification.reports.flatMap(aggregate => aggregate.entries.flatMap(row => row.report ? [row.report.input_hash] : []));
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
      // Release held callbacks first, then retire the probe before the independent
      // App owner. Preserve uncertainty and every original/cleanup failure.
      if (held) { try { await held.finish(); } catch (error) { failures.push(error); } }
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
      evidence.probeTraffic = probeTraffic.records; evidence.appTraffic = appTraffic?.records ?? [];
      evidence.failures = failures.map(error => error instanceof Error ? `${error.name}: ${error.message}` : String(error));
      try { await writeFile(info.outputPath("active-fairness-evidence.json"), JSON.stringify(evidence, null, 2)); }
      catch (error) { failures.push(error); }
    }
    if (failures.length > 1) throw new AggregateError(failures, "Active fairness workflow, retirement or evidence retention failed.");
    if (failures.length === 1) throw failures[0];
  });
}
