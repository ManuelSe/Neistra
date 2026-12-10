import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, type Page } from "@playwright/test";
import type { AtomReference } from "../../../apps/web/src/api/types";
import type * as SelectionModule from "../../../apps/web/src/store/selection";
import { measurementIdentity, required } from "../ligand-workflow/cache-probe";
import type { PreparedWorkload } from "../ligand-workflow/types";

export const OBSERVATION_PROTOCOL = "integrated-selection-batched-observation-v4" as const;
export const sharedSourcePins = {
  "baseline.spec.ts": "0f7411265ed08c283dbdf76aa48b0155fd1e47bc120170f7b2000d3cf59dd6fe",
  "cache-probe.ts": "0dfd8b5d835f919aad83b764a1e3c3e5cf715b8d2128813e43d4a976c60efe45",
  "types.ts": "7fe62575647e15b0cff9da3bdb26e38c561dc5d0a6a0c2e0b22f7a7174bb7865",
  "workload.ts": "e8e5b8ec0dbf78226542396fe19ddb232f4e7578b8205ecb26f3b89ca9627fb0",
  "playwright.config.ts": "535e59a727949044c2500b6756116a8624927b5731c558e9c5caa85e1ca60b75",
} as const;

export function candidateIdentity() {
  const identity = measurementIdentity();
  if (identity.kind !== "candidate-source") throw new Error("Integrated UI requires an explicit full candidate source identity");
  return identity;
}

/** These are qualification source files, distinct from the measured application's manifest. */
export async function verifySharedSources() {
  const harnessRoot = required("NEISTRA_INTEGRATED_HARNESS_ROOT");
  if (!harnessRoot.startsWith("/")) throw new Error("Explicit absolute integrated harness root required");
  return Promise.all(Object.entries(sharedSourcePins).map(async ([name, expected]) => {
    const path = resolve(harnessRoot, "../ligand-workflow", name);
    const body = await readFile(path);
    const sha256 = createHash("sha256").update(body).digest("hex");
    if (sha256 !== expected) throw new Error(`Shared qualification source changed: ${name}`);
    return { path, bytes: body.byteLength, sha256 };
  }));
}

export async function seed(page: Page, atoms: AtomReference[]) {
  await page.evaluate(async atoms => {
    const path = "/src/store/selection.ts";
    const { useSelectionStore } = await import(/* @vite-ignore */ path) as typeof SelectionModule;
    // Preserve the preceding harness's central selection operand and provenance value.
    useSelectionStore.getState().replace({ schema_version: 1, atoms, granularity: "atom", source: "inspector" });
  }, atoms);
}

interface LauncherRow {
  armedAt: number;
  trustedAt: number | null;
  readyAt: number | null;
  firstRafAt: number | null;
  paintedAt: number | null;
  refusal: string | null;
}
export interface LauncherCleanup {
  status: "CONFIRMED" | "UNCONFIRMED";
  browser?: unknown;
  failure?: string;
  handleFailure?: string;
}
declare global {
  interface Window {
    __integratedLauncher?: { row: LauncherRow; stop(): { row: LauncherRow; listenerReleased: true; frameCancelled: boolean } };
  }
}

/** Native launcher; one passive RAF at a time, without driver role walks inside the interval. */
export async function armLauncher(page: Page) {
  // Bind the actual named button without traversing the full Properties table.
  const launcher = page.locator('button[aria-label="Selection tools"]');
  await expect(launcher).toHaveAccessibleName("Selection tools");
  const handle = await launcher.elementHandle();
  if (!handle) throw new Error("Native Selection tools launcher required");
  try {
    await page.evaluate(button => {
      if (!(button instanceof HTMLButtonElement) || !button.isConnected || window.__integratedLauncher
        || document.querySelector('.selection-tools[data-state="open"]')) throw new Error("Unexpected launcher/task lifecycle");
      const row: LauncherRow = { armedAt: performance.now(), trustedAt: null, readyAt: null,
        firstRafAt: null, paintedAt: null, refusal: null };
      let frame: number | null = null;
      let stopped = false;
      const observe = () => {
        frame = null;
        if (stopped) return;
        const task = document.querySelector<HTMLElement>('.selection-tools[data-state="open"]');
        const input = task?.querySelector<HTMLInputElement>('form[aria-label="Selection predicate"] input');
        const marker = task?.querySelector<HTMLElement>(".selection-tools-counts > div:first-child dd");
        const ready = task?.isConnected && task.getClientRects().length > 0
          && input?.isConnected && !input.disabled && input.getClientRects().length > 0
          && marker?.isConnected && marker.getClientRects().length > 0;
        if (!ready) { row.readyAt = null; row.firstRafAt = null; }
        else if (row.readyAt === null) row.readyAt = performance.now();
        else if (row.firstRafAt === null) row.firstRafAt = performance.now();
        else { row.paintedAt = performance.now(); return; }
        frame = requestAnimationFrame(observe);
      };
      const capture = (event: MouseEvent) => {
        if (!event.isTrusted || !button.isConnected) { row.refusal = "Trusted connected launcher required"; return; }
        row.trustedAt = performance.now(); frame = requestAnimationFrame(observe);
      };
      button.addEventListener("click", capture, { once: true, capture: true });
      window.__integratedLauncher = { row, stop: () => {
        const frameCancelled = frame !== null;
        try { if (frame !== null) cancelAnimationFrame(frame); }
        finally { stopped = true; frame = null; button.removeEventListener("click", capture); delete window.__integratedLauncher; }
        return { row, listenerReleased: true, frameCancelled };
      } };
    }, handle);
    return { click: () => handle.click(), read: async () => {
      const completed = await page.waitForFunction(() => {
        const actual = window.__integratedLauncher;
        if (!actual) throw new Error("Missing launcher observation");
        if (actual.row.refusal) throw new Error(actual.row.refusal);
        return actual.row.paintedAt !== null;
      }, undefined, { timeout: 0 });
      await completed.dispose();
      return page.evaluate(() => {
        if (!window.__integratedLauncher) throw new Error("Missing launcher record");
        return window.__integratedLauncher.row;
      });
    }, dispose: async () => {
      const result = await releaseLauncher(page);
      try { await handle.dispose(); } catch (error) { return { ...result, status: "UNCONFIRMED" as const, handleFailure: String(error) }; }
      return result;
    } };
  } catch (error) {
    const cleanup = await releaseLauncher(page);
    await handle.dispose().catch(() => {});
    throw new Error(`${String(error)}; launcher cleanup: ${JSON.stringify(cleanup)}`);
  }
}

export async function releaseLauncher(page: Page): Promise<LauncherCleanup> {
  try {
    const browser = await page.evaluate(() => window.__integratedLauncher?.stop() ?? { noActiveLauncher: true });
    return { status: "CONFIRMED" as const, browser };
  } catch (error) { return { status: "UNCONFIRMED" as const, failure: String(error) }; }
}

export async function waitForSelectionPaint(measurement: {
  status(): Promise<{ publicationAt: number | null; readyAt: number | null; paintedAt: number | null }>;
  waitForPaint(): Promise<void>;
}) {
  const observed = { readyAt: null as number | null, paintedAt: null as number | null };
  await expect.poll(async () => {
    const status = await measurement.status();
    observed.readyAt = status.readyAt;
    observed.paintedAt = status.paintedAt;
    return status.publicationAt;
  }).not.toBeNull();
  // The same status read may have already established readiness or paint.
  // Otherwise keep the original readiness and paint waits in their original order.
  if (observed.readyAt === null) {
    await expect.poll(async () => {
      const status = await measurement.status();
      observed.paintedAt = status.paintedAt;
      return status.readyAt;
    }).not.toBeNull();
  }
  if (observed.paintedAt === null) await measurement.waitForPaint();
}

type PropertyRowSnapshot = { visible: boolean; count: number; rows: [string | null, string | null][] | null };

async function captureBrowserState(page: Page, label: string | null, propertyCount: number | null) {
  return page.evaluate(({ label, propertyCount }) => {
    const readSelection = () => {
      if (label === null) return null;
      const measurement = window.__neistra163Measurement;
      const cache = window.__neistra163Cache;
      if (!measurement || !cache || measurement.row.paintedAt === null) {
        throw new Error("Completed selection observation and cache probe required");
      }
      if (measurement.row.refusal) throw new Error(measurement.row.refusal);
      return { actual: measurement.read(), completed: cache.snapshot(label) };
    };
    const readProperties = (): PropertyRowSnapshot | null => {
      if (propertyCount === null) return null;
      const regions = document.querySelectorAll('.lower-panel .property-table-wrap[role="region"][aria-label="Selected atom properties"]');
      if (regions.length !== 1) return { visible: false, count: 0, rows: null };
      const [region] = regions;
      const bounds = region.getBoundingClientRect();
      const visible = bounds.width > 0 && bounds.height > 0 && getComputedStyle(region).visibility === "visible";
      const rows = region.querySelectorAll("tbody > tr");
      return { visible, count: rows.length, rows: visible && rows.length === propertyCount
        ? Array.from(rows, row => {
          const cells = row.querySelectorAll("td");
          return [cells[0]?.textContent ?? null, cells[1]?.textContent ?? null];
        }) : null };
    };
    return { qualified: readSelection(), properties: readProperties() };
  }, { label, propertyCount });
}

/** Read the completed observations and any mounted Properties rows after paint. */
export async function readQualifiedSelection(page: Page, label: string, propertyCount: number | null) {
  const { qualified, properties } = await captureBrowserState(page, label, propertyCount);
  if (!qualified) throw new Error("Missing completed selection snapshot");
  return { ...qualified, properties };
}

/** Full native rows and order, outside every measured interval; no windowing or truncation. */
export async function verifyPropertyRows(
  page: Page, prepared: PreparedWorkload, expected: AtomReference[], captured: PropertyRowSnapshot | null = null,
) {
  let snapshot = captured;
  if (!snapshot?.rows) {
    await expect.poll(async () => {
      const { properties } = await captureBrowserState(page, null, expected.length);
      snapshot = properties;
      return { visible: properties?.visible, count: properties?.count };
    }).toEqual({ visible: true, count: expected.length });
  }
  if (!snapshot?.visible || snapshot.count !== expected.length || !snapshot.rows) {
    throw new Error("Complete visible Properties rows required");
  }
  const names = new Map(prepared.project.entries.map(entry => [entry.id, entry.name]));
  const expectedRows = expected.map(atom => {
    const name = names.get(atom.structure_id);
    if (name === undefined) throw new Error("Unknown entry in full row oracle");
    return [name, String(atom.atom_id)];
  });
  expect(snapshot.rows).toEqual(expectedRows);
  return { count: snapshot.rows.length, orderedEntryAndAtomIds: "EXACT", fullRows: true,
    scope: "Untimed complete DOM oracle; names alone do not establish molecular identity" };
}
