import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test, type Response } from "@playwright/test";
import type * as SelectionModule from "../../../apps/web/src/store/selection";
import { armSelectionMeasurement, installCacheProbe, MEASUREMENT_PROTOCOL, measurementIdentity, releaseSelectionMeasurement, required } from "../ligand-workflow/cache-probe";
import { prepareWorkload, verifyWorkload } from "../ligand-workflow/workload";

const measuredSource = measurementIdentity();
const fixturePredecessorRuntime = measuredSource.predecessor.commit;
const modules = ["/src/App.tsx", "/src/components/LowerPanel.tsx", "/src/components/StructureViewer.tsx",
  ...(measuredSource.kind === "candidate-source" ? ["/src/components/selectedAtomRows.ts"] : [])] as const;
const sha = (body: string | Uint8Array) => createHash("sha256").update(body).digest("hex");
declare global {
  interface Window {
    __navigationDiagnosticTasks?: {
      finish(): { entries: { start: number; duration: number }[]; overflow: boolean; supported: boolean };
    };
  }
}

test(`navigation30000: ${measuredSource.kind} cold carbon renderer CPU attribution diagnostic`, async ({ page, request }, info) => {
  const prepared = await prepareWorkload(request, "navigation30000", info);
  expect(prepared.expectedCarbon).toHaveLength(20000);
  expect(prepared.project.entries.every(entry => !entry.visible)).toBe(true);
  const probe = await installCacheProbe(page, prepared.expectedKeys);
  const sourceRoot = required("NEISTRA_BASELINE_SOURCE_ROOT");
  const origin = required("NEISTRA_BASELINE_BASE_URL");
  const errors: string[] = [];
  const physical = await Promise.all(modules.map(async path => {
    const body = await readFile(resolve(sourceRoot, "apps/web", path.slice(1)));
    return { path, bytes: body.byteLength, sha256: sha(body) };
  }));
  const retained: { path: string; url: string; bytes: number; sha256: string;
    sourceMapBytes: number; sourceMapSha256: string }[] = [];
  const captures: Promise<void>[] = [];
  const capture = async (response: Response) => {
    const url = new URL(response.url());
    if (!(modules as readonly string[]).includes(url.pathname)) return;
    if (url.origin !== origin || response.status() !== 200) throw new Error("Unexpected source response origin/status");
    const body = await response.body();
    if (body.byteLength > 16 * 1024 * 1024) throw new Error("Source response exceeds diagnostic evidence bound");
    const maps = [...body.toString("utf8").matchAll(/\/\/# sourceMappingURL=(\S+)/g)];
    if (maps.length !== 1 || !/^data:application\/json(?:;charset=[^;,]+)?;base64,/.test(maps[0][1])) {
      throw new Error("One literal inline source map required before profiling");
    }
    const map = Buffer.from(maps[0][1].slice(maps[0][1].indexOf(",") + 1), "base64");
    if (!map.byteLength || map.byteLength > 16 * 1024 * 1024) throw new Error("Invalid source map evidence size");
    const decoded: unknown = JSON.parse(map.toString("utf8"));
    if (!decoded || typeof decoded !== "object" || !("version" in decoded) || decoded.version !== 3) throw new Error("Source map v3 required");
    const stem = url.pathname.replaceAll("/", "_");
    await info.attach(`${stem}.served.js`, { contentType: "text/javascript", body });
    await info.attach(`${stem}.map.json`, { contentType: "application/json", body: map });
    retained.push({ path: url.pathname, url: response.url(), bytes: body.byteLength, sha256: sha(body),
      sourceMapBytes: map.byteLength, sourceMapSha256: sha(map) });
  };
  page.on("response", response => {
    captures.push(capture(response).catch(error => { errors.push(`Source capture: ${String(error)}`); }));
  });
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    const entries: { start: number; duration: number }[] = [];
    let overflow = false;
    const supported = PerformanceObserver.supportedEntryTypes.includes("longtask");
    const observer = new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        if (entries.length === 10000) overflow = true;
        else entries.push({ start: entry.startTime, duration: entry.duration });
      }
    });
    if (supported) observer.observe({ type: "longtask", buffered: false });
    window.__navigationDiagnosticTasks = { finish: () => { observer.disconnect(); return { entries, overflow, supported }; } };
  });
  const cdp = await page.context().newCDPSession(page);
  const scripts: { scriptId: string; url: string; hash: string | null; sourceMapURL: string | null }[] = [];
  cdp.on("Debugger.scriptParsed", (raw: unknown) => {
    if (!raw || typeof raw !== "object" || !("url" in raw) || typeof raw.url !== "string") return;
    let url: URL;
    try { url = new URL(raw.url); } catch { return; }
    if (!(modules as readonly string[]).includes(url.pathname)) return;
    if (url.origin !== origin || !("scriptId" in raw) || typeof raw.scriptId !== "string") {
      errors.push("Unexpected parsed source identity"); return;
    }
    scripts.push({ scriptId: raw.scriptId, url: raw.url,
      hash: "hash" in raw && typeof raw.hash === "string" ? raw.hash : null,
      sourceMapURL: "sourceMapURL" in raw && typeof raw.sourceMapURL === "string" ? raw.sourceMapURL : null });
  });
  let profiling = false;
  let debuggerEnabled = false;
  let profilerEnabled = false;
  let rawProfile: unknown;
  let cache: unknown;
  let tasks: unknown;
  let timing: unknown;
  let measurement: Awaited<ReturnType<typeof armSelectionMeasurement>> | undefined;
  const measurementCleanups: Awaited<ReturnType<typeof releaseSelectionMeasurement>>[] = [];
  let measurementStarted = false;
  const cdpEvents: { method: string; requestedDriverWallMs: number; completedDriverWallMs?: number; error?: string }[] = [];
  const command = async (method: "Debugger.enable" | "Debugger.disable" | "Profiler.enable" | "Profiler.disable" | "Profiler.start" | "Profiler.stop") => {
    const row = { method, requestedDriverWallMs: Date.now() } as typeof cdpEvents[number];
    cdpEvents.push(row);
    try {
      const result: unknown = await cdp.send(method);
      row.completedDriverWallMs = Date.now(); return result;
    } catch (error) { row.error = String(error); throw error; }
  };
  try {
    await command("Debugger.enable"); debuggerEnabled = true;
    await command("Profiler.enable"); profilerEnabled = true;
    await page.goto("/");
    await page.getByRole("button", { name: "Projects", exact: true }).click();
    const projectButton = page.getByRole("dialog", { name: "Projects", exact: true }).getByRole("button")
      .filter({ has: page.getByText(prepared.project.name, { exact: true }) });
    await expect(projectButton).toHaveCount(1); await projectButton.click();
    const search = page.getByRole("searchbox", { name: "Search entry names", exact: true });
    expect(prepared.project.entries.every(entry => !entry.name.toLowerCase().includes("__baseline_no_matching_entry__"))).toBe(true);
    await search.fill("__baseline_no_matching_entry__");
    await expect(search).toHaveValue("__baseline_no_matching_entry__");
    await Promise.all(captures);
    expect(errors).toEqual([]);
    expect(retained.map(row => row.path).sort()).toEqual([...modules].sort());
    expect(scripts.map(row => new URL(row.url).pathname).sort()).toEqual([...modules].sort());
    // Retain sources before opening Tools so attachment IO cannot warm that phase.
    await info.attach("source-identities-before-profile.json", { contentType: "application/json",
      body: JSON.stringify({ fixturePredecessorRuntime, measurementIdentity: measuredSource, physical, retained, scripts }, null, 2) });
    const before = await probe.snapshot("diagnostic-cold-prelauncher");
    expect(before.rows.every(row => !row.complete)).toBe(true);
    const panel = page.getByRole("region", { name: "Project inspector", exact: true });
    if (!await panel.isVisible()) await page.getByRole("button", { name: "Expand inspector", exact: true }).click();
    const views = panel.getByRole("tablist", { name: "Inspector views", exact: true });
    if (!await views.isVisible()) await panel.getByRole("button", { name: "Inspector tools", exact: true }).click();
    await panel.getByRole("tab", { name: "selection", exact: true }).click();
    await panel.getByRole("group", { name: "Operation mode" }).getByRole("button", { name: "replace", exact: true }).click();
    const properties = page.getByRole("region", { name: "Selected atom properties", exact: true });
    await expect(properties).toBeVisible();
    await page.evaluate(async () => {
      const path = "/src/store/selection.ts";
      const { useSelectionStore } = await import(/* @vite-ignore */ path) as typeof SelectionModule;
      useSelectionStore.getState().replace({ schema_version: 1, atoms: [], granularity: "atom", source: "inspector" });
    });
    const preApply = await probe.snapshot("diagnostic-carbon-preApply");
    await panel.getByRole("combobox", { name: "Select by", exact: true }).selectOption("element");
    await panel.getByRole("textbox", { name: "Value", exact: true }).fill("C");
    const button = panel.getByRole("button", { name: "Apply query", exact: true });
    measurement = await armSelectionMeasurement(page, button,
      panel.locator(".selection-summary > div:first-child dd"), prepared.expectedCarbon.length, "diagnostic-carbon");
    await command("Profiler.start"); profiling = true; measurementStarted = true;
    await measurement.click();
    await expect.poll(async () => (await measurement!.status()).publicationAt).not.toBeNull();
    await expect.poll(async () => (await measurement!.status()).readyAt).not.toBeNull();
    await measurement.waitForPaint();
    rawProfile = await command("Profiler.stop"); profiling = false;
    await info.attach("renderer-stop-response.json", { contentType: "application/json", body: JSON.stringify(rawProfile) });
    if (!rawProfile || typeof rawProfile !== "object" || !("profile" in rawProfile)) throw new Error("CPU profile reply missing");
    const profile = rawProfile.profile;
    if (!profile || typeof profile !== "object" || !("nodes" in profile) || !Array.isArray(profile.nodes)
      || !("samples" in profile) || !Array.isArray(profile.samples) || !profile.samples.length
      || !("timeDeltas" in profile) || !Array.isArray(profile.timeDeltas)
      || profile.timeDeltas.length !== profile.samples.length
      || !("startTime" in profile) || typeof profile.startTime !== "number" || !Number.isFinite(profile.startTime)
      || !("endTime" in profile) || typeof profile.endTime !== "number" || !Number.isFinite(profile.endTime)
      || profile.endTime <= profile.startTime) throw new Error("Incomplete CPU sampling evidence");
    await info.attach("renderer.cpuprofile", { contentType: "application/json", body: JSON.stringify(profile) });
    const actual = await measurement.read();
    // All complete-result and preservation oracles are outside the CPU/timing window.
    expect(actual.atoms).toEqual(prepared.expectedCarbon);
    expect(actual.atoms).toHaveLength(20000);
    expect(actual.projectId).toBe(prepared.project.id);
    expect(actual.currentOwner).toEqual({ projectId: actual.projectId, projectEpoch: actual.projectEpoch });
    expect(actual.publications).toBe(1);
    expect(actual.refusal).toBeNull();
    expect(actual.trustedAt).not.toBeNull();
    expect(actual.gestureCoverage).not.toBeNull();
    expect(actual.publicationAt!).toBeGreaterThanOrEqual(actual.trustedAt!);
    await expect(properties).toBeVisible();
    await expect(properties.locator("tbody tr")).toHaveCount(20000);
    const after = await probe.snapshot("diagnostic-carbon-complete");
    expect(after.rows.every(row => row.complete)).toBe(true);
    timing = { measurementProtocol: MEASUREMENT_PROTOCOL, before, preApply,
      preApplyScope: "BEFORE_FORM_SETUP_NOT_GESTURE", gestureCoverage: actual.gestureCoverage,
      gestureObservationFinishedAt: actual.gestureObservationFinishedAt, after, armedAt: actual.armedAt, trustedAt: actual.trustedAt,
      publicationAt: actual.publicationAt, readyAt: actual.readyAt, firstRafAt: actual.firstRafAt,
      paintedAt: actual.paintedAt, resultCount: actual.atoms.length };
    measurementCleanups.push(await measurement.dispose()); measurement = undefined;
    await verifyWorkload(request, prepared, info);
    const afterPhysical = await Promise.all(physical.map(async row => {
      const body = await readFile(resolve(sourceRoot, "apps/web", row.path.slice(1)));
      return { path: row.path, bytes: body.byteLength, sha256: sha(body) };
    }));
    expect(afterPhysical).toEqual(physical);
  } finally {
    if (profiling) {
      try { rawProfile = await command("Profiler.stop"); profiling = false;
        await info.attach("renderer-partial-stop-response.json", { contentType: "application/json", body: JSON.stringify(rawProfile) });
      } catch (error) { errors.push(`Profiler stop unconfirmed: ${String(error)}`); }
    }
    if (measurement) measurementCleanups.push(await measurement.dispose());
    measurementCleanups.push(await releaseSelectionMeasurement(page));
    tasks = await page.evaluate(() => {
      try {
        return window.__navigationDiagnosticTasks?.finish() ?? null;
      } finally {
        delete window.__navigationDiagnosticTasks;
      }
    }).catch(error => ({ cleanupUnconfirmed: String(error) }));
    try { cache = await probe.finish(); } catch (error) { cache = { status: "REFUSED", cleanupUnconfirmed: String(error) }; }
    if (profilerEnabled) await command("Profiler.disable").catch(error => { errors.push(`Profiler disable: ${String(error)}`); });
    if (debuggerEnabled) await command("Debugger.disable").catch(error => { errors.push(`Debugger disable: ${String(error)}`); });
    await cdp.detach().catch(error => { errors.push(`CDP detach: ${String(error)}`); });
    await info.attach("navigation-renderer-diagnostic.json", { contentType: "application/json", body: JSON.stringify({
      measurementProtocol: MEASUREMENT_PROTOCOL, fixturePredecessorRuntime, measurementIdentity: measuredSource,
      runtimeScope: "Released fixture/predecessor identity; measured served sources are separately bound by physical/response/script pins",
      measurementSourceRoot: sourceRoot, sourceManifest: prepared.sourceManifest, measurementStarted,
      timing, tasks, cache, measurementCleanups, physical, retained, scripts, cdpEvents, errors,
      scope: "Separate sampling diagnostic prefix only; not a complete baseline chain or24/72 acceptance. Sampling overhead is present.",
      clocks: { browser: "performance.now", CDPProfile: "Protocol-native timestamps; no assumed alignment", commandReceipts: "driver Date.now" },
      limits: "No isolated component/layout/kernel/clone cost, speedup, peak memory or strict-host claim. Full Properties pane and exact selection retained." }, null, 2) });
  }
  expect(errors).toEqual([]);
  expect(cache).toMatchObject({ status: "OBSERVED", cleanup: { status: "CONFIRMED" } });
  expect(tasks).toMatchObject({ overflow: false, supported: true });
  expect(measurementCleanups.every(row => row.status === "CONFIRMED" && row.observationRefusal === null)).toBe(true);
});
