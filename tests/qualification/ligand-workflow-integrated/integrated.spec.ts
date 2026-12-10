import { expect, test, type Request, type Worker } from "@playwright/test";
import { cpus, loadavg, platform, release, totalmem } from "node:os";
import { armSelectionMeasurement, installCacheProbe, MEASUREMENT_PROTOCOL, releaseSelectionMeasurement } from "../ligand-workflow/cache-probe";
import type { Workload } from "../ligand-workflow/types";
import { prepareWorkload, verifyWorkload } from "./workload-observation";
import { armLauncher, candidateIdentity, OBSERVATION_PROTOCOL, readQualifiedSelection, releaseLauncher, seed, verifyPropertyRows, verifySharedSources, waitForSelectionPaint } from "./adapter";

const measuredSource = candidateIdentity();

for (const workload of ["real1STP", "navigation30000", "sdf1000"] satisfies Workload[]) {
  test(`${workload}: integrated Selection tools cold chain and three warm chains`, async ({ page, request, browser }, info) => {
    if (workload === "navigation30000") test.setTimeout(240_000);
    if (workload === "sdf1000") test.setTimeout(900_000);
    const sharedSources = await verifySharedSources();
    const environment = { browser: browser.version(), node: process.version, platform: platform(), release: release(),
      cpu: cpus()[0]?.model ?? null, logicalCpus: cpus().length, totalMemoryBytes: totalmem(), loadBefore: loadavg(),
      runner: info.project.name, viewport: info.project.use.viewport, deviceScaleFactor: info.project.use.deviceScaleFactor,
      isMobile: info.project.use.isMobile, hasTouch: info.project.use.hasTouch,
      scope: "Host observations and configured emulation; no strict-host or physical-device certification" };
    const prepared = await prepareWorkload(request, workload, info);
    expect(prepared.project.entries.every(entry => !entry.visible)).toBe(true);
    expect(prepared.project.entries.at(-1)?.locked).toBe(true);
    const probe = await installCacheProbe(page, prepared.expectedKeys);
    const errors: string[] = [];
    const onError = (error: Error) => errors.push(error.message);
    page.on("pageerror", onError);
    const network: { url: string; method: string; phase: string; start: number; end?: number;
      failed?: string; bytes?: number; status?: number; sizeUnavailable?: string }[] = [];
    const pending = new Map<Request, number>();
    const sizeReads: Promise<void>[] = [];
    let inFlight = 0, highWater = 0, networkOverflow = false;
    let phase = "project-navigation";
    const onRequest = (req: Request) => {
      if (!new URL(req.url()).pathname.startsWith("/api/")) return;
      if (network.length >= 20000) { networkOverflow = true; return; }
      pending.set(req, network.length); network.push({ url: req.url(), method: req.method(), phase, start: Date.now() });
      highWater = Math.max(highWater, ++inFlight);
    };
    const onFinished = (req: Request) => {
      const index = pending.get(req); if (index === undefined) return;
      pending.delete(req); inFlight--; network[index].end = Date.now();
      sizeReads.push(Promise.all([req.sizes(), req.response()]).then(([sizes, response]) => {
        network[index].bytes = sizes.responseBodySize; network[index].status = response?.status();
      }, error => { network[index].sizeUnavailable = String(error); }));
    };
    const onFailed = (req: Request) => {
      const index = pending.get(req); if (index === undefined) return;
      pending.delete(req); inFlight--; network[index].end = Date.now(); network[index].failed = req.failure()?.errorText;
    };
    page.on("request", onRequest); page.on("requestfinished", onFinished); page.on("requestfailed", onFailed);
    const workers: { url: string; start: number; end?: number }[] = [];
    const workerListeners: (() => void)[] = [];
    const onWorker = (worker: Worker) => {
      const row = { url: worker.url(), start: Date.now() } as typeof workers[number];
      const closed = () => { row.end = Date.now(); };
      workers.push(row); worker.on("close", closed); workerListeners.push(() => worker.off("close", closed));
    };
    page.on("worker", onWorker);
    const installTasks = () => page.addInitScript(() => {
      const entries: { start: number; duration: number }[] = [];
      let overflow = false;
      const supported = PerformanceObserver.supportedEntryTypes.includes("longtask");
      const observer = new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (entries.length >= 10000) overflow = true;
          else entries.push({ start: entry.startTime, duration: entry.duration });
        }
      });
      if (supported) observer.observe({ type: "longtask", buffered: false });
      Object.assign(window, { __integratedTasks: { finish: () => {
        observer.disconnect();
        const heap = (performance as Performance & {
          memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number };
        }).memory;
        delete (window as Window & { __integratedTasks?: unknown }).__integratedTasks;
        return { entries, overflow, supported, clock: "browser performance.now", heap: heap ? {
          usedJSHeapSize: heap.usedJSHeapSize, totalJSHeapSize: heap.totalJSHeapSize, jsHeapSizeLimit: heap.jsHeapSizeLimit,
          scope: "One nonstandard browser heap sample; not a process/GPU peak" } : null };
      } } });
    });
    const samples: unknown[] = [];
    const measurementCleanups: Awaited<ReturnType<typeof releaseSelectionMeasurement>>[] = [];
    const launcherCleanups: Awaited<ReturnType<typeof releaseLauncher>>[] = [];
    let preparation: unknown;
    let cache: unknown;
    let compact = false;
    try {
      await installTasks();
      await page.goto("/");
      await page.getByRole("button", { name: "Projects", exact: true }).click();
      await page.getByRole("dialog", { name: "Projects", exact: true })
        .getByRole("button", { name: prepared.project.name, exact: false }).click();
      const preparationStart = await page.evaluate(() => performance.now());
      compact = await page.evaluate(() => matchMedia("(max-width:840px)").matches);
      if (compact) {
        await page.getByRole("button", { name: "Project browser", exact: true }).click();
        await page.getByRole("tab", { name: "Entries", exact: true }).click();
      }
      const search = page.getByRole("searchbox", { name: "Search entry names", exact: true });
      expect(prepared.project.entries.every(entry => !entry.name.toLowerCase().includes("__baseline_no_matching_entry__"))).toBe(true);
      await search.fill("__baseline_no_matching_entry__");
      await expect(search).toHaveValue("__baseline_no_matching_entry__");
      if (compact) {
        await search.focus(); await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog", { name: "Project browser panel", exact: true })).toBeHidden();
      } else {
        await expect(page.getByRole("region", { name: "Selected atom properties", exact: true })).toBeVisible();
      }
      preparation = { startedAt: preparationStart, finishedAt: await page.evaluate(() => performance.now()), compact,
        projectBrowserOpened: compact, entriesTabSelected: compact, filter: "__baseline_no_matching_entry__",
        mobilePanelDismissal: compact ? "native Escape from focused search" : null,
        propertiesDuringMeasurement: compact ? "Naturally unmounted compact LowerPanel" : "Mounted full native Properties table",
        scope: "Untimed native preparation; App-owned filter and hidden/locked scope retained" };
      await expect.poll(() => inFlight).toBe(0);
      for (let chain = 0; chain < 4; chain++) {
        phase = `chain${chain}-launcher`;
        const before = await probe.snapshot(`chain${chain}-prelauncher`);
        if (chain > 0) expect(before.rows.every(row => row.complete)).toBe(true);
        const launch = await armLauncher(page);
        let launcher: Awaited<ReturnType<typeof launch.read>>;
        try { await launch.click(); launcher = await launch.read(); }
        finally { launcherCleanups.push(await launch.dispose()); }
        const task = page.locator('.selection-tools[role="dialog"]');
        await expect(task).toBeVisible();
        await expect(task).toHaveAccessibleName("Selection tools");
        const afterLauncher = await probe.snapshot(`chain${chain}-launcher-usable`);
        // An empty selection task reads cached facts; opening alone must not acquire project inputs.
        expect(afterLauncher.rows).toEqual(before.rows);
        const launcherReads = network.filter(row => row.phase === phase && row.method === "GET"
          && /\/entries\/[^/]+\/structure$/.test(new URL(row.url).pathname));
        expect(launcherReads).toEqual([]);
        const replace = task.getByRole("group", { name: "Selection operation mode", exact: true })
          .getByRole("button", { name: "Replace", exact: true });
        if (await replace.getAttribute("aria-pressed") !== "true") {
          await replace.click();
          await expect(replace).toHaveAttribute("aria-pressed", "true");
        }
        const operations = [];
        for (const kind of ["carbon", "small", "large"] as const) {
          phase = `chain${chain}-${kind}`;
          await seed(page, kind === "carbon" ? [] : kind === "small" ? prepared.smallSeed : prepared.largeSeed);
          const coverage = await probe.snapshot(`chain${chain}-${kind}-before-form-setup`);
          if (kind === "carbon") {
            await task.getByRole("combobox", { name: "Select by", exact: true }).selectOption("element");
            await task.getByRole("textbox", { name: "Value", exact: true }).fill("C");
          } else {
            await task.getByRole("spinbutton", { name: "Within (Å)", exact: true }).fill("4");
            await task.getByRole("combobox", { name: "Result", exact: true }).selectOption("atom");
          }
          const expected = kind === "carbon" ? prepared.expectedCarbon
            : kind === "small" ? prepared.expectedSmallWithin : prepared.expectedLargeWithin;
          const button = task.getByRole("button", { name: kind === "carbon" ? "Apply query" : "Run distance selection", exact: true });
          const measurement = await armSelectionMeasurement(page, button,
            task.locator(".selection-tools-counts > div:first-child dd"), expected.length, `integrated-chain${chain}-${kind}`);
          try {
            await measurement.click();
            await waitForSelectionPaint(measurement);
            const { actual, completed, properties: capturedRows } = await readQualifiedSelection(
              page, `chain${chain}-${kind}-qualified`, compact ? null : expected.length,
            );
            // Scientific and complete DOM oracles run after the browser records completion.
            expect(actual.atoms).toEqual(expected);
            expect(actual.projectId).toBe(prepared.project.id);
            expect(actual.currentOwner).toEqual({ projectId: actual.projectId, projectEpoch: actual.projectEpoch });
            expect(actual.publications).toBe(1); expect(actual.refusal).toBeNull();
            expect(actual.trustedAt).not.toBeNull(); expect(actual.gestureCoverage).not.toBeNull();
            if (chain === 0 && kind === "carbon") {
              // Client projection-cold only: prepared backend and OS caches are not flushed.
              expect(actual.gestureCoverage!.rows.every(row => !row.complete && !row.coordinateSeed
                && row.fetchStatus !== "fetching")).toBe(true);
            } else expect(actual.gestureCoverage!.rows.every(row => row.complete)).toBe(true);
            expect(actual.publicationAt!).toBeGreaterThanOrEqual(actual.trustedAt!);
            expect(completed.rows.every(row => row.complete)).toBe(true);
            const properties = compact ? { mounted: false, reason: "Native compact presentation; full final rows checked after task Close" }
              : { mounted: true, ...await verifyPropertyRows(page, prepared, expected, capturedRows) };
            operations.push({ kind, coverage, coverageScope: "BEFORE_FORM_SETUP_NOT_GESTURE", completed, properties,
              observationProtocol: OBSERVATION_PROTOCOL, measurementProtocol: MEASUREMENT_PROTOCOL,
              armed: actual.armedAt, trustedAt: actual.trustedAt, gestureCoverage: actual.gestureCoverage,
              gestureObservationFinishedAt: actual.gestureObservationFinishedAt, publicationAt: actual.publicationAt,
              readyAt: actual.readyAt, firstRafAt: actual.firstRafAt, paintedAt: actual.paintedAt, count: actual.atoms.length,
              seedCount: kind === "carbon" ? 0 : (kind === "small" ? prepared.smallSeed.length : prepared.largeSeed.length) });
          } finally { measurementCleanups.push(await measurement.dispose()); }
        }
        phase = `chain${chain}-untimed-close-and-row-oracle`;
        await task.getByRole("button", { name: "Close selection tools", exact: true }).click();
        await expect(task).toBeHidden();
        let compactRows: Awaited<ReturnType<typeof verifyPropertyRows>> | null = null;
        if (compact) {
          await page.getByRole("button", { name: "History", exact: true }).click();
          const history = page.getByRole("dialog", { name: "History and jobs panel", exact: true });
          await history.getByRole("tab", { name: "Properties", exact: true }).click();
          compactRows = await verifyPropertyRows(page, prepared, prepared.expectedLargeWithin);
          await history.getByRole("region", { name: "Selected atom properties", exact: true }).focus();
          await page.keyboard.press("Escape"); await expect(history).toBeHidden();
        }
        const afterClose = await probe.snapshot(`chain${chain}-postclose`);
        expect(afterClose.rows.every(row => row.complete)).toBe(true);
        samples.push({ chain, cacheClass: chain === 0 ? "initial-client-projection-cold-carbon-then-warm" : "warm-complete-key-chain",
          before, afterLauncher, launcher, taskVisit: chain + 1, closed: true, operations, compactRows, afterClose });
      }
      phase = "post-timing-preservation";
      await verifyWorkload(request, prepared, info);
      await expect.poll(() => inFlight).toBe(0);
      const spatialWorkers = workers.filter(row => new URL(row.url).pathname === "/src/selection/spatial.worker.ts");
      // Four chains times two distance operations; lifetime proof, not worker compute time.
      expect(spatialWorkers).toHaveLength(8);
      await expect.poll(() => spatialWorkers.every(row => row.end !== undefined)).toBe(true);
    } finally {
      measurementCleanups.push(await releaseSelectionMeasurement(page));
      launcherCleanups.push(await releaseLauncher(page));
      try {
        const finished = await probe.finish(); cache = finished;
        if (finished.status === "REFUSED") errors.push(JSON.stringify({ refusal: finished.refusal, cleanup: finished.cleanup }));
      } catch (error) { cache = { refusal: String(error), cleanup: { status: "UNCONFIRMED" } }; errors.push(String(error)); }
      const tasks = await page.evaluate(() => {
        const observed = window as Window & { __integratedTasks?: { finish(): unknown } };
        return observed.__integratedTasks?.finish() ?? null;
      }).catch(error => ({ unavailable: String(error) }));
      if (tasks && typeof tasks === "object" && "overflow" in tasks && tasks.overflow === true) errors.push("Long-task evidence bound exceeded");
      if (!tasks || (typeof tasks === "object" && "unavailable" in tasks)) errors.push("Long-task observer cleanup unconfirmed");
      await Promise.all(sizeReads);
      page.off("pageerror", onError); page.off("request", onRequest); page.off("requestfinished", onFinished);
      page.off("requestfailed", onFailed); page.off("worker", onWorker); workerListeners.forEach(stop => stop());
      await info.attach("integrated-selection-matrix.json", { contentType: "application/json", body: JSON.stringify({
        observationProtocol: OBSERVATION_PROTOCOL, sourceBindingProtocol: MEASUREMENT_PROTOCOL, measurementIdentity: measuredSource,
        sharedSources, workload, runner: info.project.name, environment, sourceManifest: prepared.sourceManifest,
        preparation, samples, cache, measurementCleanups, launcherCleanups, network, highWater,
        highWaterScope: "Queued page requests; not transport connections", networkOverflow, pending: pending.size, workers, errors, tasks,
        clocks: { networkAndWorker: "driver Date.now; no cross-domain subtraction", launcherQueryAndPaint: "browser performance.now" },
        unavailable: { materializationMs: "No materialization-stage instrumentation", cloneEnqueueMs: "No enqueue instrumentation",
          isolatedCloneMs: "No isolated clone instrumentation", workerComputeMs: "No calibrated worker computation instrumentation",
          memory: "No process/GPU peak sampler; optional final browser heap sample only",
          cancel: "Successful query matrix does not qualify cancellation; separate held native controls required" },
        scope: "Current integrated UI observations. Predecessor and censored failures stay distinct; no speedup, isolated cost or strict-host claim" }, null, 2) });
    }
    expect(samples).toHaveLength(4); expect(errors).toEqual([]); expect(networkOverflow).toBe(false); expect(pending.size).toBe(0);
    expect(measurementCleanups.every(row => row.status === "CONFIRMED" && row.observationRefusal === null)).toBe(true);
    expect(launcherCleanups.every(row => row.status === "CONFIRMED")).toBe(true);
  });
}
