import { expect, test, type Page, type Request } from "@playwright/test";
import { cpus, loadavg, platform, release, totalmem } from "node:os";
import type { AtomReference } from "../../../apps/web/src/api/types";
import type * as SelectionModule from "../../../apps/web/src/store/selection";
import { armSelectionMeasurement, installCacheProbe, MEASUREMENT_PROTOCOL, measurementIdentity, releaseSelectionMeasurement } from "./cache-probe";
import type { Workload } from "./types";
import { prepareWorkload, verifyWorkload } from "./workload";

const paint = (page: Page) => page.evaluate(() => new Promise<number>(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));

async function seed(page: Page, atoms: AtomReference[]) {
  await page.evaluate(async atoms => {
    const path = "/src/store/selection.ts";
    const { useSelectionStore } = await import(/* @vite-ignore */ path) as typeof SelectionModule;
    useSelectionStore.getState().replace({ schema_version: 1, atoms, granularity: "atom", source: "inspector" });
  }, atoms);
}

const measuredSource = measurementIdentity();

for (const workload of ["real1STP", "navigation30000", "sdf1000"] satisfies Workload[]) {
  test(`${workload}: ${measuredSource.kind} cold chain and three warm chains`, async ({ page, request, browser }, info) => {
    // Reuse released whole-case budgets: navigation240s,1000-entry900s,small60s.
    if (workload === "navigation30000") test.setTimeout(240_000);
    if (workload === "sdf1000") test.setTimeout(900_000);
    const environment = { browser: browser.version(), node: process.version, platform: platform(), release: release(),
      cpu: cpus()[0]?.model ?? null, logicalCpus: cpus().length, totalMemoryBytes: totalmem(), loadBefore: loadavg(),
      runner: info.project.name, viewport: info.project.use.viewport, deviceScaleFactor: info.project.use.deviceScaleFactor,
      isMobile: info.project.use.isMobile, hasTouch: info.project.use.hasTouch,
      scope: "Host observations and configured emulation; no strict-host or physical-device certification" };
    const prepared = await prepareWorkload(request, workload, info);
    const probe = await installCacheProbe(page, prepared.expectedKeys);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    const network: { url: string; method: string; phase: string; start: number; end?: number; failed?: string;
      bytes?: number; status?: number; sizeUnavailable?: string }[] = [];
    const pending = new Map<Request, number>();
    const sizeReads: Promise<void>[] = [];
    let inFlight = 0, highWater = 0, networkOverflow = false;
    let phase = "project-navigation";
    page.on("request", req => {
      if (!new URL(req.url()).pathname.startsWith("/api/")) return;
      if (network.length >= 20000) { networkOverflow = true; return; }
      pending.set(req, network.length); network.push({ url: req.url(), method: req.method(), phase, start: Date.now() });
      highWater = Math.max(highWater, ++inFlight);
    });
    page.on("requestfinished", req => {
      const index = pending.get(req); if (index === undefined) return;
      pending.delete(req); inFlight--; network[index].end = Date.now();
      sizeReads.push(Promise.all([req.sizes(), req.response()]).then(([sizes, response]) => {
        network[index].bytes = sizes.responseBodySize; network[index].status = response?.status();
      }, error => { network[index].sizeUnavailable = String(error); }));
    });
    page.on("requestfailed", req => {
      const index = pending.get(req); if (index === undefined) return;
      pending.delete(req); inFlight--; network[index].end = Date.now(); network[index].failed = req.failure()?.errorText;
    });
    const workers: { url: string; start: number; end?: number }[] = [];
    page.on("worker", worker => {
      const row = { url: worker.url(), start: Date.now() } as typeof workers[number];
      workers.push(row); worker.on("close", () => { row.end = Date.now(); });
    });
    await page.addInitScript(() => {
      const entries: { start: number; duration: number }[] = [];
      let overflow = false;
      const observer = new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (entries.length >= 10000) overflow = true;
          else entries.push({ start: entry.startTime, duration: entry.duration });
        }
      });
      observer.observe({ type: "longtask", buffered: false });
      Object.assign(window, { __baselineTasks: { finish: () => {
        observer.disconnect();
        const heap = (performance as Performance & {
          memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number };
        }).memory;
        return { entries, overflow, clock: "browser performance", heap: heap ? {
          usedJSHeapSize: heap.usedJSHeapSize, totalJSHeapSize: heap.totalJSHeapSize, jsHeapSizeLimit: heap.jsHeapSizeLimit,
          scope: "One nonstandard browser heap sample; not a process/GPU peak" } : null };
      } } });
    });
    const samples: unknown[] = [];
    const measurementCleanups: Awaited<ReturnType<typeof releaseSelectionMeasurement>>[] = [];
    let preparation: unknown;
    let cache: unknown;
    try {
      await page.goto("/");
      await page.getByRole("button", { name: "Projects", exact: true }).click();
      await page.getByRole("dialog", { name: "Projects", exact: true })
        .getByRole("button", { name: prepared.project.name, exact: false }).click();
      const preparationStart = await page.evaluate(() => performance.now());
      const compactPreparation = await page.evaluate(() => matchMedia("(max-width:840px)").matches);
      if (compactPreparation) {
        await page.getByRole("button", { name: "Project browser", exact: true }).click();
        await page.getByRole("tab", { name: "Entries", exact: true }).click();
      }
      const search = page.getByRole("searchbox", { name: "Search entry names", exact: true });
      expect(prepared.project.entries.every(entry => !entry.name.toLowerCase().includes("__baseline_no_matching_entry__"))).toBe(true);
      await search.fill("__baseline_no_matching_entry__");
      await expect(search).toHaveValue("__baseline_no_matching_entry__");
      if (compactPreparation) {
        await search.focus();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog", { name: "Project browser panel", exact: true })).toBeHidden();
      }
      preparation = { startedAt: preparationStart, finishedAt: await page.evaluate(() => performance.now()),
        compact: compactPreparation, projectBrowserOpened: compactPreparation,
        entriesTabSelected: compactPreparation, filter: "__baseline_no_matching_entry__",
        mobilePanelDismissal: compactPreparation ? "native Escape from focused search" : null,
        scope: "Untimed native preparation; App-owned filter persists after presentation dismissal" };
      await expect.poll(() => inFlight).toBe(0);
      for (let chain = 0; chain < 4; chain++) {
        phase = `chain${chain}-launcher`;
        const before = await probe.snapshot(`chain${chain}-prelauncher`);
        const armedAt = await page.evaluate(() => {
          const row = { trustedAt: null as number | null };
          document.addEventListener("click", event => {
            if (event.isTrusted) row.trustedAt = performance.now();
          }, { once: true, capture: true });
          Object.assign(window, { __baselineLauncher: row });
          return performance.now();
        });
        const compact = await page.evaluate(() => matchMedia("(max-width:840px)").matches);
        const panel = page.getByRole("region", { name: "Project inspector", exact: true });
        if (!await panel.isVisible()) {
          await page.getByRole("button", { name: compact ? "Inspector" : "Expand inspector", exact: true }).click();
        }
        const views = panel.getByRole("tablist", { name: "Inspector views", exact: true });
        if (!await views.isVisible()) await panel.getByRole("button", { name: "Inspector tools", exact: true }).click();
        await panel.getByRole("tab", { name: "selection", exact: true }).click();
        await expect(panel.getByRole("button", { name: "Apply query", exact: true })).toBeVisible();
        const usablePaint = await paint(page);
        await panel.getByRole("group", { name: "Operation mode" }).getByRole("button", { name: "replace", exact: true }).click();
        const operations = [];
        for (const kind of ["carbon", "small", "large"] as const) {
          phase = `chain${chain}-${kind}`;
          if (kind !== "carbon") await seed(page, kind === "small" ? prepared.smallSeed : prepared.largeSeed);
          else await seed(page, []);
          const coverage = await probe.snapshot(`chain${chain}-${kind}-preApply`);
          if (kind === "carbon") {
            await panel.getByRole("combobox", { name: "Select by", exact: true }).selectOption("element");
            await panel.getByRole("textbox", { name: "Value", exact: true }).fill("C");
          } else {
            await panel.getByRole("spinbutton", { name: "Within (angstrom)", exact: true }).fill("4");
            await panel.getByRole("combobox", { name: "Result", exact: true }).selectOption("atom");
          }
          const expected = kind === "carbon" ? prepared.expectedCarbon
            : kind === "small" ? prepared.expectedSmallWithin : prepared.expectedLargeWithin;
          const button = panel.getByRole("button", { name: kind === "carbon" ? "Apply query" : "Run distance selection", exact: true });
          const measurement = await armSelectionMeasurement(page, button,
            panel.locator(".selection-summary > div:first-child dd"), expected.length, `chain${chain}-${kind}`);
          try {
            await measurement.click();
            await expect.poll(async () => (await measurement.status()).publicationAt).not.toBeNull();
            await expect.poll(async () => (await measurement.status()).readyAt).not.toBeNull();
            await measurement.waitForPaint();
            const actual = await measurement.read();
            // Exact full oracle evaluation remains outside the measured interval.
            expect(actual.atoms).toEqual(expected);
            expect(actual.projectId).toBe(prepared.project.id);
            expect(actual.currentOwner).toEqual({ projectId: actual.projectId, projectEpoch: actual.projectEpoch });
            expect(actual.publications).toBe(1);
            expect(actual.refusal).toBeNull();
            expect(actual.trustedAt).not.toBeNull();
            expect(actual.gestureCoverage).not.toBeNull();
            expect(actual.publicationAt!).toBeGreaterThanOrEqual(actual.trustedAt!);
            const completed = await probe.snapshot(`chain${chain}-${kind}-qualified`);
            expect(completed.rows.every(row => row.complete)).toBe(true);
            operations.push({ kind, coverage, coverageScope: "BEFORE_FORM_SETUP_NOT_GESTURE", completed,
              measurementProtocol: MEASUREMENT_PROTOCOL, armed: actual.armedAt, trustedAt: actual.trustedAt,
              gestureCoverage: actual.gestureCoverage, gestureObservationFinishedAt: actual.gestureObservationFinishedAt,
              publicationAt: actual.publicationAt, readyAt: actual.readyAt, firstRafAt: actual.firstRafAt, paintedAt: actual.paintedAt,
              count: actual.atoms.length, seedCount: kind === "carbon" ? 0 : (kind === "small" ? prepared.smallSeed.length : prepared.largeSeed.length) });
          } finally { measurementCleanups.push(await measurement.dispose()); }
        }
        const launcher = await page.evaluate(() => (window as unknown as { __baselineLauncher: { trustedAt: number | null } }).__baselineLauncher);
        expect(launcher.trustedAt).not.toBeNull();
        await panel.getByRole("button", { name: "Ligand information", exact: true }).click();
        samples.push({ chain, cacheClass: chain === 0 ? "initial-cold-chain" : "warm-chain", before,
          launcher: { armedAt, trustedAt: launcher.trustedAt, usablePaint }, operations, afterClose: await probe.snapshot(`chain${chain}-postclose`) });
      }
      phase = "post-timing-preservation";
      await verifyWorkload(request, prepared, info);
    } finally {
      measurementCleanups.push(await releaseSelectionMeasurement(page));
      try {
        const finished = await probe.finish();
        cache = finished;
        if (finished.status === "REFUSED") errors.push(JSON.stringify({ refusal: finished.refusal, cleanup: finished.cleanup }));
      } catch (error) {
        cache = { refusal: String(error), cleanup: { status: "UNCONFIRMED" } }; errors.push(String(error));
      }
      const tasks = await page.evaluate(() => {
        const observed = window as unknown as { __baselineTasks?: { finish(): unknown } };
        return observed.__baselineTasks?.finish() ?? null;
      }).catch(error => ({ unavailable: String(error) }));
      if (tasks && typeof tasks === "object" && "overflow" in tasks && tasks.overflow === true) errors.push("Long-task evidence bound exceeded");
      await Promise.all(sizeReads);
      await info.attach(`${measuredSource.kind === "released-source" ? "released" : "candidate"}-loading-baseline.json`, { contentType: "application/json", body: JSON.stringify({
        measurementProtocol: MEASUREMENT_PROTOCOL, measurementIdentity: measuredSource, workload, runner: info.project.name, environment,
        sourceManifest: prepared.sourceManifest, preparation, samples, cache, measurementCleanups,
        network, highWater, networkOverflow, pending: pending.size, workers, errors, tasks,
        clocks: { networkAndWorker: "driver Date.now; not subtracted from browser time", queryAndPaint: "browser performance.now" },
        unavailable: { materializationMs: "No materialization-stage instrumentation",
          cloneEnqueueMs: "No postMessage enqueue instrumentation", isolatedCloneMs: "No isolated clone instrumentation",
          workerComputeMs: "No worker computation instrumentation or calibrated worker clock",
          memory: "No process/GPU peak sampler; optional final browser heap sample only", generalCancel: "Released general query has no Cancel contract" },
        scope: `Instrumented ${measuredSource.kind} observations; no isolated performance or strict-host qualification` }, null, 2) });
    }
    expect(errors).toEqual([]);
    expect(networkOverflow).toBe(false);
    expect(measurementCleanups.every(row => row.status === "CONFIRMED" && row.observationRefusal === null)).toBe(true);
  });
}
