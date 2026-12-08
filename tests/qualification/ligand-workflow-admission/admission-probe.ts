import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Page, Route } from "@playwright/test";
import type { StructureProjection } from "../../../apps/web/src/api/types";
import type * as QueryModule from "../../../apps/web/src/structures/query";
import type * as WorkspaceModule from "../../../apps/web/src/store/workspace";
import type { ProjectionKey } from "../ligand-workflow/types";
import { measurementIdentity, required } from "../ligand-workflow/cache-probe";

export const ADMISSION_PROTOCOL = "qualification-admission-v1" as const;
const sha = (body: string | Uint8Array) => createHash("sha256").update(body).digest("hex");
export interface AdmissionInput {
  projectId: string;
  keys: readonly ProjectionKey[];
  entries: { id: string; artifactId: string; atomIds: number[] }[];
  bound: 1 | 4;
}
interface CoverageRow {
  key: ProjectionKey;
  category: "complete" | "seed" | "pending" | "absent" | "unqualified";
  present: boolean;
  pending: boolean;
  fetchStatus: string | null;
}
interface Progress {
  at: number; queued: number; active: number; completed: number; failed: number;
  cancelledWaiters: number; cacheHits: number; started: number; joined: number; pendingShared: number;
}
export interface AdmissionRun {
  index: number; bound: number; trustedAt: number; coverageFinishedAt: number;
  coverage: CoverageRow[]; doneAt: number | null; status: string; failure: string | null;
  peakSlots: number; peakOwnedListeners: number; listenersRemaining: number; cancelled: boolean;
  completionOrder: string[]; outputEntryOrder: string[]; progress: Progress[];
  validated: boolean; validation?: { entries: number; atoms: number; canonicalReferencesSha256: string; carbonReferencesSha256: string };
}
interface BrowserAdmission {
  mount(): Promise<void>;
  state(): { records: AdmissionRun[]; pendingShared: number; retainedResultRefs: number; refusal: string | null };
  validate(): Promise<NonNullable<AdmissionRun["validation"]>>;
  finish(): Promise<{ records: AdmissionRun[]; pendingShared: number; localListeners: number;
    initialAbsent: number; installedAt: number | null; refusal: string | null; longTasks: { start: number; duration: number }[];
    taskOverflow: boolean; longTaskSupported: boolean; heap: unknown; ownedClientReferenceReleased: boolean; cleanupFailures: string[] }>;
}
declare global { interface Window {
  __neistraAdmissionInstall?: (client: unknown) => void;
  __neistraAdmission?: BrowserAdmission;
} }

// Qualification code only: actual shared client/options; no QueryObservers or cache mutation.
function browserAdmission(input: AdmissionInput) {
  interface State { data?: StructureProjection; fetchStatus: string }
  interface Client {
    getQueryState(key: ProjectionKey): State | undefined;
    fetchQuery(options: ReturnType<typeof QueryModule.structureQueryOptions>): Promise<StructureProjection>;
  }
  if (window.__neistraAdmissionInstall || window.__neistraAdmission) throw new Error("Duplicate admission probe");
  if (input.keys.length !== 1000 || input.entries.length !== input.keys.length
    || (input.bound !== 1 && input.bound !== 4)
    || new Set(input.keys.map(key => JSON.stringify(key))).size !== input.keys.length
    || new Set(input.entries.map(entry => entry.id)).size !== input.entries.length
    || input.keys.some((key, index) => key[0] !== "structure" || key[1] !== input.projectId
      || key[2] !== input.entries[index].id || key[3] !== input.entries[index].artifactId)) throw new Error("Exact1000 unique captured inputs required");
  let client: Client | undefined;
  let api: typeof QueryModule | undefined;
  let workspace: typeof WorkspaceModule | undefined;
  let unsubscribeWorkspace: (() => void) | undefined;
  let overlay: HTMLElement | undefined;
  let startButton: HTMLButtonElement | undefined;
  let cancelButton: HTMLButtonElement | undefined;
  let status: HTMLElement | undefined;
  let progressFrame: number | null = null;
  let pendingShared = 0;
  let localListeners = 0;
  let initialAbsent = 0;
  let installedAt: number | null = null;
  let refusal: string | null = null;
  let active: { controller: AbortController; done: Promise<void>; run: AdmissionRun } | undefined;
  let results: (StructureProjection | undefined)[] | undefined;
  let stopped = false;
  const records: AdmissionRun[] = [];
  const longTasks: { start: number; duration: number }[] = [];
  let taskOverflow = false;
  const observer = new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      if (longTasks.length >= 10000) taskOverflow = true;
      else longTasks.push({ start: entry.startTime, duration: entry.duration });
    }
  });
  const longTaskSupported = PerformanceObserver.supportedEntryTypes.includes("longtask");
  if (longTaskSupported) observer.observe({ type: "longtask", buffered: false });
  const coverage = (): CoverageRow[] => input.keys.map(key => {
    const state = client?.getQueryState(key);
    const complete = api?.isCompleteProjection(state?.data, key[2], key[3]) ?? false;
    const pending = state?.fetchStatus === "fetching" || state?.fetchStatus === "paused";
    return { key, present: Boolean(state), pending, fetchStatus: state?.fetchStatus ?? null,
      category: complete ? "complete" : state?.data?.projection_state === "coordinate-seed" ? "seed"
        : pending ? "pending" : !state ? "absent" : "unqualified" };
  });
  const renderProgress = () => {
    progressFrame = null;
    if (!status || stopped) return;
    const run = records.at(-1);
    const last = run?.progress.at(-1);
    status.textContent = run ? `Qualification only · bound${input.bound} · ${run.status} · ${last?.completed ?? 0}/${input.keys.length} qualified`
      : `Qualification only · bound${input.bound} · ready`;
    if (startButton) startButton.disabled = Boolean(active) || records.length >= 4 || Boolean(results);
    if (cancelButton) cancelButton.disabled = !active;
  };
  const scheduleProgress = () => { if (!stopped && progressFrame === null) progressFrame = requestAnimationFrame(renderProgress); };
  const localWait = (promise: Promise<StructureProjection>, signal: AbortSignal, run: AdmissionRun) =>
    new Promise<StructureProjection>((resolve, reject) => {
      let settled = false;
      const finish = (callback: () => void) => {
        if (settled) return;
        settled = true; signal.removeEventListener("abort", abort); localListeners--; run.listenersRemaining--;
        callback();
      };
      const abort = () => finish(() => reject(new DOMException("Local admission wait cancelled", "AbortError")));
      localListeners++; run.listenersRemaining++;
      run.peakOwnedListeners = Math.max(run.peakOwnedListeners, run.listenersRemaining);
      // Both handlers remain attached after local abort; shared rejections stay handled.
      void promise.then(value => finish(() => resolve(value)), (error: unknown) =>
        finish(() => reject(error instanceof Error ? error : new Error(`Shared query rejected: ${String(error)}`))));
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    });
  const beginRun = (event: MouseEvent) => {
    if (!event.isTrusted || !client || !api || !workspace || stopped || active || results || records.length >= 4) {
      refusal = "Invalid admission gesture/ownership"; scheduleProgress(); return;
    }
    if (workspace.useWorkspaceStore.getState().activeProjectId !== input.projectId) {
      refusal = "Captured project is not current"; scheduleProgress(); return;
    }
    const trustedAt = performance.now();
    const rows = coverage();
    if ((records.length === 0 && rows.some(row => row.category !== "absent"))
      || (records.length > 0 && rows.some(row => row.category !== "complete"))) {
      refusal = "Cold requires1000 absent keys; warm requires1000 complete keys"; scheduleProgress(); return;
    }
    const run: AdmissionRun = { index: records.length, bound: input.bound, trustedAt, coverageFinishedAt: performance.now(),
      coverage: rows, doneAt: null, status: "running", failure: null, peakSlots: 0, peakOwnedListeners: 0,
      listenersRemaining: 0, cancelled: false, completionOrder: [], outputEntryOrder: [], progress: [], validated: false };
    records.push(run);
    const controller = new AbortController();
    let cursor = 0, slots = 0, completed = 0, failed = 0, cancelledWaiters = 0, cacheHits = 0, started = 0, joined = 0;
    results = new Array<StructureProjection | undefined>(input.keys.length);
    const progress = () => {
      if (run.progress.length >= input.keys.length * 4 + 16) throw new Error("Scalar progress evidence overflow");
      run.progress.push({ at: performance.now(), queued: input.keys.length - cursor, active: slots, completed, failed,
        cancelledWaiters, cacheHits, started, joined, pendingShared }); scheduleProgress();
    };
    const lane = async () => {
      while (!controller.signal.aborted && cursor < input.keys.length) {
        const index = cursor++, key = input.keys[index];
        let occupied = false;
        try {
          if (!client || !api) throw new Error("Client retired");
          const current = client.getQueryState(key);
          let value: StructureProjection;
          if (api.isCompleteProjection(current?.data, key[2], key[3])) { value = current.data; cacheHits++; }
          else {
            occupied = true; slots++; run.peakSlots = Math.max(run.peakSlots, slots);
            if (current?.fetchStatus === "fetching" || current?.fetchStatus === "paused") joined++; else started++;
            progress();
            const promise = client.fetchQuery(api.structureQueryOptions(key[1], key[2], key[3]));
            pendingShared++;
            void promise.then(() => { pendingShared--; }, () => { pendingShared--; });
            value = await localWait(promise, controller.signal, run);
          }
          if (controller.signal.aborted) throw new DOMException("Local operation retired", "AbortError");
          if (!api?.isCompleteProjection(value, key[2], key[3])) throw new Error("Incomplete or foreign projection");
          results![index] = value; completed++; run.completionOrder.push(key[2]);
        } catch (error) {
          if (controller.signal.aborted) cancelledWaiters++;
          else { failed++; run.failure ??= String(error); controller.abort(); }
        } finally { if (occupied) slots--; progress(); }
      }
    };
    progress();
    const done = Promise.allSettled(Array.from({ length: input.bound }, () => lane())).then(outcomes => {
      for (const outcome of outcomes) if (outcome.status === "rejected") run.failure ??= String(outcome.reason);
      run.doneAt = performance.now();
      run.status = run.failure ? "failed" : controller.signal.aborted ? "cancelled" : "acquired-pending-oracle";
      run.outputEntryOrder = run.status === "acquired-pending-oracle" ? input.keys.map(key => key[2]) : [];
      if (run.status !== "acquired-pending-oracle") results = undefined;
      active = undefined; progress();
    }).catch((error: unknown) => {
      run.failure ??= String(error); run.status = "failed"; run.doneAt ??= performance.now();
      controller.abort(); active = undefined; results = undefined; scheduleProgress();
    });
    active = { controller, done, run };
  };
  const begin = (event: MouseEvent) => {
    try { beginRun(event); } catch (error) { refusal = String(error); active?.controller.abort(); scheduleProgress(); }
  };
  const cancel = (event: MouseEvent) => {
    if (!event.isTrusted) { refusal = "Trusted local cancellation required"; return; }
    if (active) { active.run.cancelled = true; active.controller.abort(); }
  };
  const digest = async (value: unknown) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value))))]
    .map(byte => byte.toString(16).padStart(2, "0")).join("");
  window.__neistraAdmissionInstall = (actual: unknown) => {
    if (client || stopped) throw new Error("Multiple actual QueryClients");
    client = actual as Client;
    installedAt = performance.now();
    initialAbsent = input.keys.filter(key => !client!.getQueryState(key)).length;
    if (initialAbsent !== input.keys.length) throw new Error("Keys present before App consumers mount");
  };
  window.__neistraAdmission = {
    mount: async () => {
      if (!client || overlay || stopped) throw new Error("Invalid overlay mount");
      const path = "/src/structures/query.ts", workspacePath = "/src/store/workspace.ts";
      api = await import(/* @vite-ignore */ path) as typeof QueryModule;
      workspace = await import(/* @vite-ignore */ workspacePath) as typeof WorkspaceModule;
      unsubscribeWorkspace = workspace.useWorkspaceStore.subscribe((next, previous) => {
        if (next.activeProjectId !== previous.activeProjectId && active) {
          active.run.cancelled = true; active.controller.abort();
        }
      });
      overlay = document.createElement("section"); overlay.setAttribute("aria-label", "Qualification admission prototype");
      Object.assign(overlay.style, { position: "fixed", top: "80px", left: "16px", zIndex: "5000",
        maxWidth: "calc(100vw - 32px)", padding: "12px", background: "Canvas", color: "CanvasText", border: "1px solid" });
      status = document.createElement("p"); status.setAttribute("role", "status");
      startButton = document.createElement("button"); startButton.type = "button"; startButton.textContent = "Start admission prototype";
      cancelButton = document.createElement("button"); cancelButton.type = "button"; cancelButton.textContent = "Cancel admission prototype";
      startButton.addEventListener("click", begin); cancelButton.addEventListener("click", cancel);
      overlay.append(status, startButton, cancelButton); document.body.append(overlay); renderProgress();
    },
    state: () => ({ records, pendingShared, retainedResultRefs: results?.filter(Boolean).length ?? 0, refusal }),
    validate: async () => {
      const run = records.at(-1);
      if (!run || run.status !== "acquired-pending-oracle" || active || !results || !api) throw new Error("No complete acquisition to validate");
      const canonical: string[] = [], carbon: string[] = [];
      for (let index = 0; index < input.entries.length; index++) {
        const expected = input.entries[index], projection = results[index], key = input.keys[index];
        if (expected.id !== key[2] || expected.artifactId !== key[3]
          || !api.isCompleteProjection(projection, expected.id, expected.artifactId)) throw new Error("Projection entry/artifact mismatch");
        const actualIds = projection.structure.atoms.map(atom => atom.id).sort((a, b) => a - b);
        const expectedIds = [...expected.atomIds].sort((a, b) => a - b);
        if (new Set(actualIds).size !== actualIds.length || JSON.stringify(actualIds) !== JSON.stringify(expectedIds)) throw new Error("Full atom ID oracle mismatch");
        for (const atom of projection.structure.atoms) {
          const reference = `${expected.id}\u0000${String(atom.id).padStart(12, "0")}`;
          canonical.push(reference); if (atom.element.toLocaleLowerCase() === "c") carbon.push(reference);
        }
      }
      canonical.sort((a, b) => a.localeCompare(b)); carbon.sort((a, b) => a.localeCompare(b));
      const validation = { entries: input.entries.length, atoms: canonical.length,
        canonicalReferencesSha256: await digest(canonical), carbonReferencesSha256: await digest(carbon) };
      run.validation = validation; run.validated = true; run.status = "validated"; results = undefined; renderProgress();
      return validation;
    },
    finish: async () => {
      const cleanupFailures: string[] = [];
      try {
        if (active) { active.run.cancelled = true; active.controller.abort(); await active.done; }
      } finally {
        stopped = true;
        try { if (progressFrame !== null) cancelAnimationFrame(progressFrame); }
        catch (error) { cleanupFailures.push(`Progress frame: ${String(error)}`); }
        progressFrame = null;
        try { observer.disconnect(); } catch (error) { cleanupFailures.push(`Long-task observer: ${String(error)}`); }
        try { unsubscribeWorkspace?.(); } catch (error) { cleanupFailures.push(`Workspace subscription: ${String(error)}`); }
        try {
          startButton?.removeEventListener("click", begin); cancelButton?.removeEventListener("click", cancel); overlay?.remove();
        } catch (error) { cleanupFailures.push(`Overlay cleanup: ${String(error)}`); }
        finally {
          unsubscribeWorkspace = undefined; overlay = undefined; startButton = undefined; cancelButton = undefined; status = undefined;
          results = undefined; api = undefined; workspace = undefined; client = undefined;
          delete window.__neistraAdmissionInstall; delete window.__neistraAdmission;
        }
      }
      const memory = (performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
      return { records, pendingShared, localListeners, initialAbsent, installedAt, refusal, longTasks, taskOverflow, longTaskSupported, cleanupFailures,
        heap: memory ? { usedJSHeapSize: memory.usedJSHeapSize, totalJSHeapSize: memory.totalJSHeapSize,
          jsHeapSizeLimit: memory.jsHeapSizeLimit, scope: "One nonstandard heap sample, not process/GPU peak" } : null,
        ownedClientReferenceReleased: true };
    },
  };
}

export async function installAdmissionProbe(page: Page, input: AdmissionInput) {
  const identity = measurementIdentity();
  const physical = await readFile(resolve(required("NEISTRA_BASELINE_SOURCE_ROOT"), "apps/web/src/workspace.tsx"));
  if (sha(physical) !== required("NEISTRA_BASELINE_WORKSPACE_SHA256")) throw new Error("Physical workspace pin mismatch");
  const expectedServed = required("NEISTRA_BASELINE_SERVED_WORKSPACE_SHA256");
  await page.addInitScript(browserAdmission, input);
  let violation: string | null = null;
  const bodies: { url: string; originalSha256: string; transformedSha256: string; insertionCount: number; atDriverWallMs: number }[] = [];
  const pattern = "**/src/workspace.tsx*";
  const intercept = async (route: Route) => {
    if (bodies.length || new URL(route.request().url()).pathname !== "/src/workspace.tsx" || route.request().resourceType() !== "script") {
      violation = "Multiple/unexpected workspace module"; await route.abort(); return;
    }
    const response = await route.fetch(), body = await response.text();
    if (response.status() !== 200 || sha(body) !== expectedServed
      || (body.match(/const queryClient = new QueryClient\(/g) ?? []).length !== 1 || (body.match(/\ncreateRoot\(/g) ?? []).length !== 1) {
      violation = "Workspace served pin/seam mismatch"; await route.abort(); return;
    }
    const transformed = body.replace(/\ncreateRoot\(/, "\nwindow.__neistraAdmissionInstall(queryClient);\ncreateRoot(");
    bodies.push({ url: route.request().url(), originalSha256: sha(body), transformedSha256: sha(transformed), insertionCount: 1, atDriverWallMs: Date.now() });
    await route.fulfill({ response, body: transformed });
  };
  await page.route(pattern, intercept);
  return {
    mount: () => page.evaluate(async () => {
      if (!window.__neistraAdmission) throw new Error("Admission probe missing");
      await window.__neistraAdmission.mount();
    }),
    state: () => page.evaluate(() => {
      if (!window.__neistraAdmission) throw new Error("Admission probe missing");
      return window.__neistraAdmission.state();
    }),
    validate: () => page.evaluate(async () => {
      if (!window.__neistraAdmission) throw new Error("Admission probe missing");
      return window.__neistraAdmission.validate();
    }),
    finish: async () => {
      let browser: Awaited<ReturnType<BrowserAdmission["finish"]>> | undefined;
      const failures: string[] = [];
      try { browser = await page.evaluate(async () => {
        if (!window.__neistraAdmission) throw new Error("Admission cleanup unconfirmed");
        return window.__neistraAdmission.finish();
      }); } catch (error) { failures.push(String(error)); }
      if (browser?.cleanupFailures.length) failures.push(...browser.cleanupFailures);
      try { await page.unroute(pattern, intercept); } catch (error) { failures.push(`Route removal: ${String(error)}`); }
      try { await page.mouse.up(); } catch (error) { failures.push(`Pointer release: ${String(error)}`); }
      return { observationProtocol: ADMISSION_PROTOCOL, sourceBindingIdentity: identity, bound: input.bound,
        physicalWorkspaceSha256: sha(physical), probeSourceSha256: sha(browserAdmission.toString()), bodies, browser,
        status: violation || bodies.length !== 1 || failures.length || browser?.refusal || browser?.initialAbsent !== input.keys.length ? "REFUSED" : "OBSERVED",
        violation, cleanup: { status: failures.length ? "UNCONFIRMED" : "CONFIRMED", failures },
        scope: "Qualification-only actual-client admission prototype. Reused source-binding envelope is not a selection-publication measurement. No production-loader or native-workflow acceptance." };
    },
  };
}
