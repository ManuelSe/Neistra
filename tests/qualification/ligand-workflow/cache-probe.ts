import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Locator, Page } from "@playwright/test";
import type { CacheProbe, CacheRow, CacheSnapshot, ProjectionKey } from "./types";
import type * as SelectionModule from "../../../apps/web/src/store/selection";

export const MEASUREMENT_PROTOCOL = "selection-browser-boundary-v2" as const;

const digest = (body: string | Uint8Array) => createHash("sha256").update(body).digest("hex");
export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Explicit ${name} required`);
  return value;
}

/** Explicit coordinator identity; fixture provenance is not measured-source identity. */
export function measurementIdentity() {
  const decoded: unknown = JSON.parse(required("NEISTRA_BASELINE_MEASUREMENT_IDENTITY"));
  if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) throw new Error("Measured source identity required");
  const value = decoded as Record<string, unknown>;
  const keys = ["kind", "protocol", "source_root", "source_manifest", "source_map_sha256", "source_count", "base_commit", "working_delta_sha256", "predecessor"];
  if (Object.keys(value).sort().join() !== keys.sort().join()
    || (value.kind !== "released-source" && value.kind !== "candidate-source")
    || value.protocol !== MEASUREMENT_PROTOCOL || value.source_root !== required("NEISTRA_BASELINE_SOURCE_ROOT")
    || typeof value.source_map_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(value.source_map_sha256)
    || typeof value.source_count !== "number" || !Number.isInteger(value.source_count) || value.source_count <= 0
    || typeof value.base_commit !== "string" || !/^[a-f0-9]{40}$/.test(value.base_commit)) {
    throw new Error("Invalid measured source identity");
  }
  if (!value.source_manifest || typeof value.source_manifest !== "object" || Array.isArray(value.source_manifest)
    || !value.predecessor || typeof value.predecessor !== "object" || Array.isArray(value.predecessor)) {
    throw new Error("Manifest and predecessor pins required");
  }
  const manifest = value.source_manifest as Record<string, unknown>;
  const predecessor = value.predecessor as Record<string, unknown>;
  const runtime = "9c1dfb1f9ea268d084b74fe5216f93afea72f5b9";
  const catalogue = "fff4e5aa0066e8bc3db5ebf8b3d31b9acae9649341ba5d83661726249d655a31";
  if (Object.keys(manifest).sort().join() !== "bytes,path,sha256"
    || typeof manifest.path !== "string" || !manifest.path.startsWith("/")
    || typeof manifest.bytes !== "number" || !Number.isInteger(manifest.bytes) || manifest.bytes <= 0
    || typeof manifest.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(manifest.sha256)
    || Object.keys(predecessor).sort().join() !== "catalogue_sha256,commit"
    || predecessor.commit !== runtime || predecessor.catalogue_sha256 !== catalogue
    || (value.kind === "released-source" && (value.source_count !== 1339 || value.source_map_sha256 !== catalogue
      || value.base_commit !== runtime || value.working_delta_sha256 !== null))
    || (value.kind === "candidate-source" && (typeof value.working_delta_sha256 !== "string"
      || !/^[a-f0-9]{64}$/.test(value.working_delta_sha256)))) {
    throw new Error("Measured source provenance differs");
  }
  return { kind: value.kind, protocol: MEASUREMENT_PROTOCOL, sourceRoot: value.source_root,
    sourceManifest: { path: manifest.path, bytes: manifest.bytes, sha256: manifest.sha256 },
    sourceMapSha256: value.source_map_sha256, sourceCount: value.source_count, baseCommit: value.base_commit,
    workingDeltaSha256: value.working_delta_sha256, predecessor: { commit: runtime, catalogueSha256: catalogue } };
}

// Runs only in the qualification browser. It reads scalar metadata, never data bodies.
function browserProbe(keys: readonly ProjectionKey[]) {
  if (window.__neistra163Install || window.__neistra163Cache) throw new Error("Duplicate cache probe");
  interface Query {
    queryKey: readonly unknown[];
    state: { status: string; fetchStatus: string; data?: { entry_id?: string; artifact_id?: string; projection_state?: string } };
    getObserversCount(): number;
  }
  interface Client { getQueryCache(): { getAll(): Query[]; subscribe(callback: () => void): () => void } }
  let client: Client | undefined;
  let unsubscribe: (() => void) | undefined;
  let events = 0;
  let installedAt = 0;
  const snapshots: CacheSnapshot[] = [];
  const expected = new Set(keys.map(key => JSON.stringify(key)));
  if (expected.size !== keys.length || !keys.length) throw new Error("Unique nonempty expected keys required");
  window.__neistra163Install = (actual: unknown) => {
    if (client || window.__neistra163Cache) throw new Error("Multiple QueryClients or reload");
    client = actual as Client;
    installedAt = performance.now();
    const snapshot = (label: string): CacheSnapshot => {
      if (!client || snapshots.length >= 64) throw new Error("Closed probe or snapshot bound exceeded");
      const start = performance.now();
      const cached = new Map(client.getQueryCache().getAll()
        .filter(query => expected.has(JSON.stringify(query.queryKey)))
        .map(query => [JSON.stringify(query.queryKey), query]));
      const rows: CacheRow[] = keys.map(key => {
        const query = cached.get(JSON.stringify(key));
        const data = query?.state.data;
        return { key, present: Boolean(query), status: query?.state.status ?? null,
          fetchStatus: query?.state.fetchStatus ?? null, observers: query?.getObserversCount() ?? 0,
          coordinateSeed: data?.projection_state === "coordinate-seed",
          complete: Boolean(data && data.entry_id === key[2] && data.artifact_id === key[3]
            && data.projection_state !== "coordinate-seed") };
      });
      const result = { label, at: start, rows, overheadMs: performance.now() - start };
      snapshots.push(result);
      return result;
    };
    window.__neistra163Cache = { snapshot, finish: () => {
      if (!client) throw new Error("Probe already released");
      try { unsubscribe?.(); } finally {
        unsubscribe = undefined; client = undefined;
        delete window.__neistra163Install;
        delete window.__neistra163Cache;
      }
      return { snapshots, events, installedAt, finishedAt: performance.now() };
    } };
    const initial = snapshot("before-consumer-mount");
    if (initial.rows.some(row => row.present)) throw new Error("Cold keys already present before mount");
    unsubscribe = client.getQueryCache().subscribe(() => { events++; });
  };
}

export async function installCacheProbe(page: Page, keys: readonly ProjectionKey[]) {
  const identity = measurementIdentity();
  const sourceRoot = identity.sourceRoot;
  const original = await readFile(resolve(sourceRoot, "apps/web/src/workspace.tsx"));
  const sourceSha256 = digest(original);
  if (sourceSha256 !== required("NEISTRA_BASELINE_WORKSPACE_SHA256")) throw new Error("Measured workspace source pin mismatch");
  const expectedServed = required("NEISTRA_BASELINE_SERVED_WORKSPACE_SHA256");
  if (!/^[a-f0-9]{64}$/.test(expectedServed)) throw new Error("Exact served workspace pin required");
  await page.addInitScript(browserProbe, keys);
  const bodies: { url: string; originalSha256: string; transformedSha256: string; insertions: number }[] = [];
  let violation: string | undefined;
  await page.route("**/src/workspace.tsx*", async route => {
    if (bodies.length || route.request().resourceType() !== "script"
      || new URL(route.request().url()).pathname !== "/src/workspace.tsx") {
      violation = "Reload/multiple/unexpected workspace module";
      await route.abort(); return;
    }
    const response = await route.fetch();
    const body = await response.text();
    if (response.status() !== 200 || digest(body) !== expectedServed
      || (body.match(/\ncreateRoot\(/g) ?? []).length !== 1
      || (body.match(/const queryClient = new QueryClient\(/g) ?? []).length !== 1) {
      violation = "Served workspace pin or constructor/mount seam mismatch";
      await route.abort(); return;
    }
    const transformed = body.replace(/\ncreateRoot\(/, "\nwindow.__neistra163Install(queryClient);\ncreateRoot(");
    bodies.push({ url: route.request().url(), originalSha256: digest(body), transformedSha256: digest(transformed), insertions: 1 });
    await route.fulfill({ response, body: transformed });
  });
  return {
    snapshot: (label: string) => page.evaluate(label => {
      if (!window.__neistra163Cache) throw new Error("Cache probe not installed");
      return window.__neistra163Cache.snapshot(label);
    }, label),
    finish: async () => {
      const refusal = violation ?? (bodies.length !== 1 ? "Missing workspace interception" : null);
      let result: ReturnType<CacheProbe["finish"]> | undefined;
      let cleanupFailure: string | null = null;
      try {
        result = await page.evaluate(() => {
          try {
            if (!window.__neistra163Cache) throw new Error("Cache probe missing; cleanup unconfirmed");
            return window.__neistra163Cache.finish();
          } finally {
            delete window.__neistra163Cache;
            delete window.__neistra163Install;
          }
        });
      } catch (error) { cleanupFailure = String(error); }
      return { measurementProtocol: MEASUREMENT_PROTOCOL, measurementIdentity: identity, sourceSha256, probeSourceSha256: digest(browserProbe.toString()), bodies, ...result,
        status: refusal || cleanupFailure ? "REFUSED" as const : "OBSERVED" as const,
        refusal, cleanup: { status: cleanupFailure ? "UNCONFIRMED" as const : "CONFIRMED" as const, failure: cleanupFailure },
        scope: `Instrumented ${identity.kind} observation; scalar read-only cache metadata, not uninstrumented latency` };
    },
  };
}

/** Bound DOM and passive browser clocks avoid role queries in the timed readiness path. */
export async function armSelectionMeasurement(page: Page, button: Locator, marker: Locator,
  expectedCount: number, label: string) {
  let nativeButton: Awaited<ReturnType<Locator["elementHandle"]>> = null;
  let countMarker: Awaited<ReturnType<Locator["elementHandle"]>> = null;
  try {
    nativeButton = await button.elementHandle();
    countMarker = await marker.elementHandle();
    if (!nativeButton || !countMarker) throw new Error("Exact button and count marker must be bound before arming");
    await page.evaluate(async ({ button, marker, expectedCount, label, protocol }) => {
      if (!(button instanceof HTMLButtonElement) || !(marker instanceof HTMLElement)
        || !button.isConnected || !marker.isConnected || window.__neistra163Measurement) {
        throw new Error("Unexpected or duplicate bound measurement DOM");
      }
      const path = "/src/store/selection.ts";
      const { useSelectionStore } = await import(/* @vite-ignore */ path) as typeof SelectionModule;
      const initial = useSelectionStore.getState();
      const row = { protocol, armedAt: performance.now(), trustedAt: null as number | null,
        gestureCoverage: null as CacheSnapshot | null, gestureObservationFinishedAt: null as number | null,
        publicationAt: null as number | null, publications: 0, projectId: initial.projectId,
        projectEpoch: initial.projectEpoch, readyAt: null as number | null,
        firstRafAt: null as number | null, paintedAt: null as number | null, refusal: null as string | null };
      let frame: number | null = null;
      let stopped = false;
      const current = () => {
        const state = useSelectionStore.getState();
        return state.projectId === row.projectId && state.projectEpoch === row.projectEpoch;
      };
      const connected = () => button.isConnected && marker.isConnected;
      const ready = () => !button.disabled && button.getClientRects().length > 0
        && marker.getClientRects().length > 0 && getComputedStyle(marker).visibility === "visible"
        && marker.textContent?.trim() === String(expectedCount);
      const refuse = (message: string) => { row.refusal ??= message; if (frame !== null) cancelAnimationFrame(frame); frame = null; };
      const check = () => {
        if (!connected()) { refuse("Bound measurement DOM retired"); return false; }
        if (!current()) { refuse("Captured selection owner retired"); return false; }
        return true;
      };
      const schedule = () => { if (!stopped && !row.refusal && frame === null) frame = requestAnimationFrame(observe); };
      const observe = () => {
        frame = null;
        if (stopped || row.refusal || !check()) return;
        if (row.publicationAt === null || !ready()) { row.readyAt = null; row.firstRafAt = null; schedule(); return; }
        if (row.readyAt === null) row.readyAt = performance.now();
        else if (row.firstRafAt === null) row.firstRafAt = performance.now();
        else { row.paintedAt = performance.now(); return; }
        schedule();
      };
      const capture = (event: MouseEvent) => {
        if (stopped || row.trustedAt !== null) return;
        if (!event.isTrusted) { refuse("Trusted native Apply required"); return; }
        row.trustedAt = performance.now();
        try {
          if (!check() || !window.__neistra163Cache) { refuse("Gesture cache probe unavailable"); return; }
          row.gestureCoverage = window.__neistra163Cache.snapshot(`${label}-trusted-gesture-before-app-handler`);
          row.gestureObservationFinishedAt = performance.now();
        } catch (error) { refuse(`Gesture cache observation refused: ${String(error)}`); }
      };
      button.addEventListener("click", capture, { capture: true, once: true });
      const unsubscribe = useSelectionStore.subscribe((next, previous) => {
        if (next.selection === previous.selection) return;
        if (row.trustedAt === null) { refuse("Selection changed before trusted gesture"); return; }
        row.publicationAt ??= performance.now(); row.publications++;
        if (row.publications !== 1) { refuse("Multiple selection publications"); return; }
        schedule();
      });
      window.__neistra163Measurement = {
        row,
        read: () => ({ ...row, atoms: useSelectionStore.getState().selection.atoms,
          currentOwner: { projectId: useSelectionStore.getState().projectId, projectEpoch: useSelectionStore.getState().projectEpoch } }),
        stop: () => {
          const frameCancelled = frame !== null;
          try { if (frame !== null) cancelAnimationFrame(frame); unsubscribe(); } finally {
            frame = null; stopped = true; button.removeEventListener("click", capture);
            delete window.__neistra163Measurement;
          }
          return { row, frameCancelled, subscriptionReleased: true };
        },
      };
    }, { button: nativeButton, marker: countMarker, expectedCount, label, protocol: MEASUREMENT_PROTOCOL });
  } catch (error) {
    const cleanup = await releaseSelectionMeasurement(page);
    await Promise.allSettled([nativeButton?.dispose(), countMarker?.dispose()]);
    throw new Error(`${String(error)}; arming cleanup: ${JSON.stringify(cleanup)}`);
  }
  const boundButton = nativeButton;
  const boundMarker = countMarker;
  return {
    click: () => boundButton.click(),
    status: () => page.evaluate(() => {
      const measurement = window.__neistra163Measurement;
      if (!measurement) throw new Error("Missing browser measurement");
      if (measurement.row.refusal) throw new Error(measurement.row.refusal);
      return { publicationAt: measurement.row.publicationAt, readyAt: measurement.row.readyAt, paintedAt: measurement.row.paintedAt };
    }),
    waitForPaint: async () => {
      // Original paint wait had no separate operation timeout; whole-case cap applies.
      const handle = await page.waitForFunction(() => {
        const measurement = window.__neistra163Measurement;
        if (!measurement) throw new Error("Missing browser measurement");
        if (measurement.row.refusal) throw new Error(measurement.row.refusal);
        return measurement.row.paintedAt !== null;
      }, undefined, { timeout: 0 });
      await handle.dispose();
    },
    read: () => page.evaluate(() => {
      if (!window.__neistra163Measurement) throw new Error("Missing browser measurement");
      return window.__neistra163Measurement.read();
    }),
    dispose: async () => {
      const cleanup = await releaseSelectionMeasurement(page);
      const handles = await Promise.allSettled([boundButton.dispose(), boundMarker.dispose()]);
      return { ...cleanup, status: handles.every(result => result.status === "fulfilled") ? cleanup.status : "UNCONFIRMED" as const,
        handles: handles.map(result => result.status) };
    },
  };
}

export async function releaseSelectionMeasurement(page: Page) {
  let browser: unknown;
  let observationRefusal: string | null = null;
  let browserConfirmed = false;
  let pointer: "RELEASED" | "UNCONFIRMED" = "UNCONFIRMED";
  try {
    const result = await page.evaluate(() => window.__neistra163Measurement?.stop() ?? { noActiveMeasurement: true });
    browser = result; browserConfirmed = true;
    if ("row" in result) observationRefusal = result.row.refusal;
  }
  catch (error) { browser = { cleanupUnconfirmed: String(error) }; }
  try { await page.mouse.up(); pointer = "RELEASED"; } catch { /* Closed context is explicitly unconfirmed. */ }
  return { browser, pointer, observationRefusal,
    status: browserConfirmed && pointer === "RELEASED" ? "CONFIRMED" as const : "UNCONFIRMED" as const };
}
