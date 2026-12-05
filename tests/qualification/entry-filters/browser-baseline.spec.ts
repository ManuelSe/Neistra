import { assertCanonicalProjectUnchanged } from "./projectCheckpoint";
import { writeFile } from "node:fs/promises";
import { cpus, loadavg, platform, release, totalmem } from "node:os";
import { expect, test } from "@playwright/test";
import type { Project } from "../../../apps/web/src/api/types";
import { performanceBudget } from "../../e2e/support/performance";
import { captureCanonicalProject, freshApplicationStore, importCohort } from "./workloads";
import { browserRoot, controls, expectedRows, geometry, groupedAndIsolated, immutableSession,
  installObservation, measured, metadata, observeTraffic, openApp, resources, selectTrusted } from "./browserBaseline";

// Run ONE exact title+runner per never-used store. The inherited full e2e suite
// remains separate. No registration gate, automatic clearing or live SQL observer.
for (const count of [100, 1000]) {
  test(`measures actual App browser baseline with ${count} distinct grouped entries`, async ({ page, request, browser }, info) => {
    test.setTimeout(900_000);
    const evidence: Record<string, unknown> = {}, operations: unknown[] = [], snapshots: unknown[] = [];
    const traffic = observeTraffic(page), mobile = info.project.name === "mobile-chromium";
    let failure: unknown;
    const saveSnapshot = async (label: string, project: Project, expectedIds: readonly string[], shown = true) => {
      const sample = await resources(page), expectedHidden = expectedIds.filter(id => !project.entries.find(entry => entry.id === id)!.visible).length;
      expect(sample.dom.entryRows).toBe(expectedIds.length); expect(sample.dom.hiddenEntryRows).toBe(expectedHidden);
      expect(sample.dom.inspectedRows).toBe(0); expect(sample.dom.hierarchyNodes).toBe(0);
      expect(sample.dom.documentOverflow.scrollWidth).toBeLessThanOrEqual(sample.dom.documentOverflow.viewportWidth);
      if (shown) {
        expect(sample.dom.browser?.height).toBeGreaterThan(0); expect(sample.dom.results?.height).toBeGreaterThan(0);
        if (expectedIds.length) expect(sample.dom.rowHeight?.minimum).toBeGreaterThan(0);
      }
      snapshots.push({ label, ...sample });
    };
    try {
      const experiment = await metadata(info); evidence.experiment = experiment;
      await freshApplicationStore(request, info);
      evidence.environment = { browser: browser.version(), node: process.version, platform: platform(), release: release(),
        cpu: cpus()[0]?.model ?? null, logicalCpus: cpus().length, totalMemoryBytes: totalmem(), loadBefore: loadavg(),
        runner: info.project.name, use: { viewport: info.project.use.viewport, deviceScaleFactor: info.project.use.deviceScaleFactor,
          isMobile: info.project.use.isMobile, hasTouch: info.project.use.hasTouch, userAgent: info.project.use.userAgent,
          colorScheme: info.project.use.colorScheme },
        limitation: "Configured emulation and host observations; not physical-device or strict-host certification. Actual affinity/cgroup/worker/process data belong to the outer retained campaign." };
      const imported = await importCohort(request, "distinct", count, info);
      const project = await groupedAndIsolated(request, imported.project, info); evidence.project = project;
      const canonicalBefore = await captureCanonicalProject(request, project, info, "post-import");
      evidence.canonicalPreservationBefore = canonicalBefore;
      // Full source geometry is retained and compared outside every interaction
      // clock. No entry is inspected and only one molecule is molecularly visible.
      const geometryBefore = await geometry(request, project, info, "before"); evidence.geometryBefore = geometryBefore;
      await openApp(page, project, mobile);
      const initialIds = expectedRows(project);
      const modifiedIds = expectedRows(project, "", "all", "modified");
      evidence.sortWorkloads = {
        actualAtomCounts: [...new Set(project.entries.map(entry => entry.atom_count))],
        modifiedOrderDiffers: modifiedIds.some((id, index) => id !== initialIds[index]),
        limitation: "Atom-count sorting may retain the same order for this frozen tie-heavy cohort. No varied-count or DOM-reorder claim is inferred from selecting a sort mode.",
      };
      await expect.poll(() => page.locator(`${browserRoot} .entry-row[data-entry-id]`).evaluateAll(nodes => nodes.map(node => node.getAttribute("data-entry-id")))).toEqual(initialIds);
      const initialSession = await immutableSession(page); evidence.initialSession = initialSession;
      expect(initialSession.projectId).toBe(project.id);
      expect(initialSession.inspectedEntryId).toBeNull(); expect(initialSession.selection.atoms).toHaveLength(0);
      let control = await controls(page, experiment.implementation);
      await expect(control.search).toHaveValue(""); await expect(control.type).toHaveValue("all"); await expect(control.sort).toHaveValue("name");
      await installObservation(page);
      await saveSnapshot("initial", project, initialIds);
      traffic.phase("observed-idle-before-predicates");
      // A finite observation window records legitimate baseline polling rather
      // than declaring the whole application quiet from one missing request.
      await page.waitForTimeout(500);
      evidence.idleObservation = { durationMs: 500, records: traffic.records.filter(record => record.phase === "observed-idle-before-predicates"),
        acquisitionProof: "Temporal request observation only. Worker trace and positively closed copied-store inventory remain necessary for internal job accounting." };
      const operate = async (label: string, trigger: string, startEvent: "input" | "change" | "click" | "keydown", ids: string[],
        action: () => Promise<void>, expectedControl?: { selector: string; value: string }, shown = true, key?: string) => {
        traffic.phase(label);
        const sample = await measured(page, { label, trigger, startEvent, expectedIds: ids, expectBrowser: shown, control: expectedControl, key }, action);
        operations.push(sample);
        // Keep the complete multi-keystroke operation duration in the sample;
        // the settled-feedback target starts at its final trusted input event.
        performanceBudget(sample.finalEventToPaintMs, 100, `Browser ${count} ${label} final trusted input to painted rows`, true);
        await saveSnapshot(label, project, ids, shown);
        expect(await immutableSession(page)).toEqual(initialSession);
      };
      const query = "capacity";
      expect(project.entries.every(entry => entry.name.toLocaleLowerCase().includes(query))).toBe(true);
      await operate("search-common-name", control.searchSelector, "input", expectedRows(project, query),
        () => control.search.pressSequentially(query), { selector: control.searchSelector, value: query });
      await operate("clear-common-name", control.searchSelector, "input", initialIds, async () => {
        await control.search.press("ControlOrMeta+A"); await control.search.press("Backspace");
      }, { selector: control.searchSelector, value: "" });
      const noMatch = "baseline-no-matching-entry";
      expect(expectedRows(project, noMatch)).toEqual([]);
      await operate("search-no-match", control.searchSelector, "input", [], () => control.search.pressSequentially(noMatch),
        { selector: control.searchSelector, value: noMatch });
      await operate("clear-no-match", control.searchSelector, "input", initialIds, async () => {
        await control.search.press("ControlOrMeta+A"); await control.search.press("Backspace");
      }, { selector: control.searchSelector, value: "" });
      const type = project.entries[0].structure_type;
      expect(type).not.toBe("protein");
      await operate("type-protein", control.typeSelector, "change", expectedRows(project, "", "protein"),
        () => selectTrusted(control.type, "protein"), { selector: control.typeSelector, value: "protein" });
      await operate("type-restore-all", control.typeSelector, "change", initialIds,
        () => selectTrusted(control.type, "all"), { selector: control.typeSelector, value: "all" });
      await operate("sort-atoms", control.sortSelector, "change", expectedRows(project, "", "all", "atoms"),
        () => selectTrusted(control.sort, "atoms"), { selector: control.sortSelector, value: "atoms" });
      await operate("sort-modified", control.sortSelector, "change", modifiedIds,
        () => selectTrusted(control.sort, "modified"), { selector: control.sortSelector, value: "modified" });
      await operate("sort-name", control.sortSelector, "change", initialIds,
        () => selectTrusted(control.sort, "name"), { selector: control.sortSelector, value: "name" });
      const group = project.groups.find(group => project.entries.some(entry => entry.group_id === group.id))!;
      const groupSelector = `${browserRoot} [data-group-id="${group.id}"] .group-toggle`;
      await operate("collapse-group", groupSelector, "click", expectedRows(project, "", "all", "name", new Set([group.id])),
        () => page.getByRole("button", { name: `Collapse ${group.name}`, exact: true }).click());
      await operate("expand-group", groupSelector, "click", initialIds,
        () => page.getByRole("button", { name: `Expand ${group.name}`, exact: true }).click());
      // A nonempty common name tests owner continuity across actual browser
      // teardown without conflating the intentional old/new name semantics.
      await operate("search-before-remounts", control.searchSelector, "input", expectedRows(project, query),
        () => control.search.pressSequentially(query), { selector: control.searchSelector, value: query });
      for (let cycle = 1; cycle <= 3; cycle++) {
        if (mobile) {
          await control.search.focus();
          await operate(`close-panel-${cycle}`, browserRoot, "keydown", [], () => page.keyboard.press("Escape"), undefined, false, "Escape");
          await operate(`reopen-panel-${cycle}`, 'button[aria-label="Project browser"]', "click", expectedRows(project, query),
            () => page.getByRole("button", { name: "Project browser", exact: true }).click(), { selector: control.searchSelector, value: query });
          await expect(page.getByRole("tab", { name: "Entries", exact: true })).toHaveAttribute("aria-selected", "true");
        } else {
          await operate(`close-panel-${cycle}`, 'button[aria-label="Collapse project browser"]', "click", [],
            () => page.getByRole("button", { name: "Collapse project browser", exact: true }).click(), undefined, false);
          await operate(`reopen-panel-${cycle}`, 'button[aria-label="Expand project browser"]', "click", expectedRows(project, query),
            () => page.getByRole("button", { name: "Expand project browser", exact: true }).click(), { selector: control.searchSelector, value: query });
        }
        control = await controls(page, experiment.implementation);
        await expect(control.search).toHaveValue(query);
      }
      await operate("final-clear", control.searchSelector, "input", initialIds, async () => {
        await control.search.press("ControlOrMeta+A"); await control.search.press("Backspace");
      }, { selector: control.searchSelector, value: "" });
      traffic.phase("outside-clock-final-proof");
      await traffic.drain();
      const predicateRecords = traffic.records.filter(record => !["startup", "observed-idle-before-predicates", "outside-clock-final-proof"].includes(record.phase));
      expect(predicateRecords.filter(record => record.category === "structure")).toEqual([]);
      // READ and lease traffic may be existing background work. Durable project
      // mutations are categorically different and forbidden for these controls.
      expect(predicateRecords.filter(record => !["GET", "HEAD", "OPTIONS"].includes(record.method)
        && !record.category.startsWith("property-") )).toEqual([]);
      evidence.requestAccounting = { predicateRecords, propertyByPhase: Object.fromEntries([...new Set(traffic.records.map(record => record.phase))].map(phase => [phase,
        traffic.records.filter(record => record.phase === phase && record.category.startsWith("property-")).map(record => record.category)])),
        causalLimit: "Phase labels are temporal association, not proof of which predicate caused background READ/renewal. Settled-acquisition comparison requires ordinary worker trace and closed copied-store inventory.",
        internalJobs: "Not certified here. The public jobs list omits internal properties and is deliberately not used as zero-chemistry proof." };
      const finalResponse = await request.get(`/api/v1/projects/${project.id}`); expect(finalResponse.ok()).toBe(true);
      const finalProject = await finalResponse.json() as Project; evidence.canonicalPreservationAfter = finalProject;
      assertCanonicalProjectUnchanged(canonicalBefore, finalProject); expect(await immutableSession(page)).toEqual(initialSession);
      const geometryAfter = await geometry(request, project, info, "after"); evidence.geometryAfter = geometryAfter;
      expect(geometryAfter).toEqual(geometryBefore);
      await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded");
      await page.screenshot({ path: info.outputPath("browser-baseline.png") });
    } catch (error) { failure = error; }
    try {
      evidence.observation = await page.evaluate(() => {
        const state = window.entryBrowserBaseline;
        state?.observer.disconnect(); state?.performanceObserver?.disconnect();
        return state ? { samples: state.samples, longTasks: state.longTasks } : null;
      });
    } catch (error) { evidence.observationFailure = String(error); }
    await traffic.drain();
    evidence.operations = operations; evidence.snapshots = snapshots; evidence.traffic = traffic.records;
    evidence.trafficCutoff = { at: performance.now(), records: traffic.records.length,
      incomplete: traffic.records.filter(record => record.responseBody === undefined && record.error === undefined),
      limitation: "A final finite capture boundary may retain genuine in-flight polling. Missing responses remain explicit; this is not complete background-work or internal-job proof." };
    evidence.failure = failure === undefined ? null : String(failure);
    evidence.scope = "Actual App entry/group browser baseline only. All rows remain; one molecule visible. No slider, acquisition-policy, cache-pressure, peak-memory or leak-absence proof.";
    evidence.retention = "Caller must positively close all owned processes/ports and preserve SHA-exact DB/WAL/SHM copies before diagnostic SQL on copies. Complete ordinary worker trace and copied-store inventory remain required.";
    try { await writeFile(info.outputPath("browser-baseline-evidence.json"), JSON.stringify(evidence, null, 2)); }
    catch (error) {
      if (failure !== undefined) throw new AggregateError([failure, error], "Browser baseline and evidence retention failed.");
      throw error;
    }
    if (failure !== undefined) throw failure;
  });
}
