import { createHash } from "node:crypto";
import { cpus, loadavg, platform, release, totalmem } from "node:os";
import { expect, test, type Request } from "@playwright/test";
import { installAdmissionProbe, ADMISSION_PROTOCOL } from "./admission-probe";
import { prepareWorkload, verifyWorkload } from "../ligand-workflow/workload";
import { measurementIdentity, required } from "../ligand-workflow/cache-probe";
import type * as SelectionModule from "../../../apps/web/src/store/selection";
import type * as NavigationModule from "../../../apps/web/src/store/navigation";
import type * as WorkspaceModule from "../../../apps/web/src/store/workspace";

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const referenceKey = (entry: string, atom: number) => `${entry}\u0000${String(atom).padStart(12, "0")}`;

test("sdf1000: qualification-only admission cold and three warm repeats", async ({ page, request, browser }, info) => {
  const boundRaw = required("NEISTRA_ADMISSION_BOUND");
  if (boundRaw !== "1" && boundRaw !== "4") throw new Error("Only preregistered bounds1/4 permitted");
  const bound = Number(boundRaw) as 1 | 4;
  const identity = measurementIdentity();
  const environment = { browser: browser.version(), node: process.version, platform: platform(), release: release(),
    cpu: cpus()[0]?.model ?? null, logicalCpus: cpus().length, totalMemoryBytes: totalmem(), loadBefore: loadavg(),
    viewport: info.project.use.viewport, deviceScaleFactor: info.project.use.deviceScaleFactor,
    scope: "Observed host/configured emulation; no strict-host or physical-device certification" };
  const prepared = await prepareWorkload(request, "sdf1000", info);
  expect(prepared.project.entries).toHaveLength(1000);
  expect(prepared.project.entries.every(entry => !entry.visible)).toBe(true);
  expect(prepared.project.entries.find(entry => entry.id === prepared.sourceManifest.lockedEntry)?.locked).toBe(true);
  const entries = prepared.project.entries.map(entry => {
    if (!entry.current_artifact_id) throw new Error("Every required artifact is mandatory");
    return { id: entry.id, artifactId: entry.current_artifact_id, atomIds: entry.atom_ids };
  });
  const canonical = entries.flatMap(entry => entry.atomIds.map(id => referenceKey(entry.id, id))).sort((a, b) => a.localeCompare(b));
  const carbon = prepared.expectedCarbon.map(ref => referenceKey(ref.structure_id, ref.atom_id)).sort((a, b) => a.localeCompare(b));
  expect(canonical).toHaveLength(32000); expect(new Set(canonical).size).toBe(32000);
  const probe = await installAdmissionProbe(page, { projectId: prepared.project.id, keys: prepared.expectedKeys, entries, bound });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const network: { url: string; method: string; phase: string; startDriverWallMs: number; endDriverWallMs?: number;
    status?: number; responseBodyBytes?: number; failure?: string }[] = [];
  const pending = new Map<Request, number>();
  const sizeReads: Promise<void>[] = [];
  let phase = "navigation", highWater = 0, overflow = false;
  page.on("request", req => {
    if (!new URL(req.url()).pathname.startsWith("/api/")) return;
    if (network.length >= 20000) { overflow = true; return; }
    pending.set(req, network.length); network.push({ url: req.url(), method: req.method(), phase, startDriverWallMs: Date.now() });
    highWater = Math.max(highWater, pending.size);
  });
  const finish = (req: Request, failed: boolean) => {
    const index = pending.get(req); if (index === undefined) return;
    pending.delete(req); network[index].endDriverWallMs = Date.now();
    if (failed) network[index].failure = req.failure()?.errorText ?? "Request failed";
    else sizeReads.push(Promise.all([req.sizes(), req.response()]).then(([sizes, response]) => {
      network[index].responseBodyBytes = sizes.responseBodySize; network[index].status = response?.status();
    }, error => { network[index].failure = `Size/status unavailable: ${String(error)}`; }));
  };
  page.on("requestfinished", req => finish(req, false)); page.on("requestfailed", req => finish(req, true));
  const observations: unknown[] = [];
  let initialSelection: unknown;
  let preparation: unknown;
  const selectionState = () => page.evaluate(async () => {
    const selectionPath = "/src/store/selection.ts", navigationPath = "/src/store/navigation.ts";
    const selection = (await import(/* @vite-ignore */ selectionPath) as typeof SelectionModule).useSelectionStore.getState();
    const navigation = (await import(/* @vite-ignore */ navigationPath) as typeof NavigationModule).useNavigationStore.getState();
    return { projectId: selection.projectId, projectEpoch: selection.projectEpoch,
      selection: selection.selection, inspectedEntryId: navigation.inspectedEntryId };
  });
  let cleanup: Awaited<ReturnType<typeof probe.finish>> | undefined;
  try {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Projects", exact: true })).toBeVisible();
    const preparationStartedAt = await page.evaluate(() => performance.now());
    const startupProject = await page.evaluate(async () => {
      const path = "/src/store/workspace.ts";
      return (await import(/* @vite-ignore */ path) as typeof WorkspaceModule).useWorkspaceStore.getState().activeProjectId;
    });
    expect(startupProject).toBeNull();
    const compact = await page.evaluate(() => matchMedia("(max-width:840px)").matches);
    // Avoid creating even disabled target-key observers; never evict an active key.
    if (!compact) {
      await page.getByRole("button", { name: "Collapse inspector", exact: true }).click();
      await expect(page.getByRole("button", { name: "Expand inspector", exact: true })).toBeVisible();
    }
    await page.getByRole("button", { name: "Projects", exact: true }).click();
    const projectButton = page.getByRole("dialog", { name: "Projects", exact: true }).getByRole("button")
      .filter({ has: page.getByText(prepared.project.name, { exact: true }) });
    await expect(projectButton).toHaveCount(1); await projectButton.click();
    if (!compact) await expect(page.getByRole("button", { name: "Expand inspector", exact: true })).toBeVisible();
    else await expect(page.getByRole("dialog", { name: "Inspector panel", exact: true })).toBeHidden();
    if (compact) {
      await page.getByRole("button", { name: "Project browser", exact: true }).click();
      await page.getByRole("tab", { name: "Entries", exact: true }).click();
    }
    const search = page.getByRole("searchbox", { name: "Search entry names", exact: true });
    expect(prepared.project.entries.every(entry => !entry.name.toLowerCase().includes("__admission_no_matching_entry__"))).toBe(true);
    await search.fill("__admission_no_matching_entry__"); await expect(search).toHaveValue("__admission_no_matching_entry__");
    if (compact) {
      await search.focus(); await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog", { name: "Project browser panel", exact: true })).toBeHidden();
    }
    await expect.poll(() => pending.size).toBe(0);
    preparation = { startedAt: preparationStartedAt, finishedAt: await page.evaluate(() => performance.now()), compact,
      startupProject, avoidedConsumer: "Old ProjectInspector disabled projection observers",
      inspectorActionBeforeTargetNavigation: compact ? "No Inspector mount; default mobilePanel null" : "Native Collapse inspector, then Expand inspector rail verified",
      toolsOpened: false, activeKeyEviction: false, filter: "__admission_no_matching_entry__",
      propertiesPaneSuppressed: false,
      scope: "Identical preregistered diagnostic presentation for bounds1/4; not full native workflow performance" };
    initialSelection = await selectionState();
    await probe.mount();
    const overlay = page.getByRole("region", { name: "Qualification admission prototype", exact: true });
    const start = await overlay.getByRole("button", { name: "Start admission prototype", exact: true }).elementHandle();
    if (!start) throw new Error("Bound native prototype button required");
    try {
      for (let index = 0; index < 4; index++) {
        phase = index === 0 ? "cold-admission" : `warm-admission-${index}`;
        await expect.poll(() => start.isEnabled()).toBe(true);
        await start.click();
        // No new per-operation window:900s original whole-case cap remains authoritative.
        const completed = await page.waitForFunction(index => {
          const state = window.__neistraAdmission?.state();
          if (!state || state.refusal) throw new Error(state?.refusal ?? "Missing admission state");
          const run = state.records[index];
          if (run?.status === "failed" || run?.status === "cancelled") throw new Error(run.failure ?? run.status);
          return run?.status === "acquired-pending-oracle";
        }, index, { timeout: 0 });
        await completed.dispose();
        const beforeValidation = await probe.state();
        const run = beforeValidation.records[index];
        expect(run.doneAt).not.toBeNull(); expect(run.peakSlots).toBeLessThanOrEqual(bound);
        expect(run.peakOwnedListeners).toBeLessThanOrEqual(bound); expect(run.listenersRemaining).toBe(0);
        expect(run.coverage.every(row => row.category === (index === 0 ? "absent" : "complete"))).toBe(true);
        expect(run.outputEntryOrder).toEqual(entries.map(entry => entry.id));
        expect(new Set(run.completionOrder).size).toBe(1000);
        expect([...run.completionOrder].sort()).toEqual(entries.map(entry => entry.id).sort());
        expect(run.progress.every(row => row.active <= bound && row.queued >= 0
          && row.queued + row.active + row.completed + row.failed + row.cancelledWaiters === 1000)).toBe(true);
        expect(run.progress.at(-1)).toMatchObject({ queued: 0, active: 0, completed: 1000, failed: 0, cancelledWaiters: 0 });
        const validation = await probe.validate(); // Full source/reference checks are outside acquisition timing.
        expect(validation).toEqual({ entries: 1000, atoms: 32000,
          canonicalReferencesSha256: digest(canonical), carbonReferencesSha256: digest(carbon) });
        observations.push({ run: (await probe.state()).records[index], validation });
        expect((await probe.state()).retainedResultRefs).toBe(0);
        expect(await selectionState()).toEqual(initialSelection);
      }
    } finally { await start.dispose(); }
    phase = "post-acquisition-preservation";
    await verifyWorkload(request, prepared, info);
  } finally {
    cleanup = await probe.finish();
    await Promise.all(sizeReads);
    await info.attach("admission-prototype.json", { contentType: "application/json", body: JSON.stringify({
      observationProtocol: ADMISSION_PROTOCOL, sourceBindingIdentity: identity, bound, preregisteredArmOrder: [1, 4],
      runner: info.project.name, environment, preparation, initialSelection, observations, cleanup,
      workload: { name: "sdf1000", entries: entries.length, atoms: canonical.length, allHidden: true,
        lockedEntry: prepared.sourceManifest.lockedEntry, input: prepared.sourceManifest.input,
        scope: "Unchanged repeated frozen SDF, overlapping coordinates, independent entry identities" },
      network, queuedPageRequestHighWater: highWater, pendingPageRequests: pending.size, networkOverflow: overflow, errors,
      clocks: { admission: "browser performance.now", network: "driver Date.now; no assumed alignment" },
      listenerScope: "Run counters cover operation-local abort waiters. One probe-wide workspace subscription and long-task observer are released at finish; no QueryObservers are owned.",
      unavailable: { transportConnections: "Page requests are not transport connections", decodedBytes: "No extra body decoding instrumentation",
        processGpuPeak: "No process/GPU peak sampler", cancellationResult: "Cancel implementation present; no cancellation experiment in this four-run case" },
      scope: "Qualification-only admission experiment. Source-binding envelope is reused; no selection-publication-v2 measurement, production loader/native workflow/scientific-method approval or speedup" }, null, 2) });
  }
  expect(errors).toEqual([]); expect(overflow).toBe(false);
  expect(cleanup).toMatchObject({ status: "OBSERVED", cleanup: { status: "CONFIRMED" },
    browser: { localListeners: 0, pendingShared: 0, initialAbsent: 1000, refusal: null,
      taskOverflow: false, cleanupFailures: [], ownedClientReferenceReleased: true } });
  expect(observations).toHaveLength(4);
});
