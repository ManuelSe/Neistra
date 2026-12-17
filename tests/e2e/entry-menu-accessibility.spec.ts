import AxeBuilder from "@axe-core/playwright";
import { chromium, expect, test, type APIRequestContext, type Locator, type Page, type Request, type Route, type TestInfo, type Worker } from "@playwright/test";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Project } from "../../apps/web/src/api/types";
import type * as SelectionStoreModule from "../../apps/web/src/store/selection";
import type * as NavigationStoreModule from "../../apps/web/src/store/navigation";
import type * as WorkspaceStoreModule from "../../apps/web/src/store/workspace";
import { showEntries } from "./support/navigation";

interface ZoomAPI {
  tabs: {
    query(query: object): Promise<{ id: number; url?: string }[]>;
    setZoom(id: number, factor: number): Promise<void>;
    getZoom(id: number): Promise<number>;
  };
}

const browser = (page: Page) => page.getByRole("region", { name: "Project browser", exact: true });
const menu = (page: Page) => page.getByRole("menu");
const actions = ["Components", "Details", "Rename", "Duplicate", "Isolate", "Move to group…",
  "Add to new group", "Export", "Download original", "Delete"];
const fixtures = ["tests/fixtures/complex/component_hierarchy.pdb", "tests/fixtures/formats/ethanol.mol"];

interface PointerEvidence {
  type: string;
  pointerType: string | null;
  isTrusted: boolean;
  x: number;
  y: number;
  target: string | null;
  insideMenu: boolean;
  insideTrigger: boolean;
}

async function trustedInput(page: Page, touch: boolean, action: () => Promise<void>, info: TestInfo, label: string) {
  await page.evaluate(() => {
    const state = window as typeof window & { entryMenuInput?: PointerEvidence[]; entryMenuInputListener?: EventListener };
    if (state.entryMenuInputListener) {
      for (const type of ["pointerdown", "pointerup", "click"]) document.removeEventListener(type, state.entryMenuInputListener, true);
    }
    state.entryMenuInput = [];
    const listener: EventListener = event => {
      const content = document.querySelector('[role="menu"]');
      const trigger = document.getElementById(content?.getAttribute("aria-labelledby") ?? "");
      const target = event.target instanceof Node ? event.target : null;
      const pointer = event as PointerEvent;
      state.entryMenuInput?.push({ type: event.type, pointerType: pointer.pointerType || null,
        isTrusted: event.isTrusted, x: pointer.clientX, y: pointer.clientY,
        target: target instanceof Element ? target.tagName : null,
        insideMenu: !!target && !!content?.contains(target), insideTrigger: !!target && !!trigger?.contains(target) });
    };
    state.entryMenuInputListener = listener;
    for (const type of ["pointerdown", "pointerup", "click"]) document.addEventListener(type, listener, { capture: true, passive: true });
  });
  let events: PointerEvidence[] = [];
  try {
    await action();
  } finally {
    events = await page.evaluate(() => (window as typeof window & { entryMenuInput?: PointerEvidence[] }).entryMenuInput ?? []);
    await info.attach(label, { body: JSON.stringify(events), contentType: "application/json" });
  }
  const down = events.find(event => event.type === "pointerdown");
  expect(down?.isTrusted).toBe(true);
  expect(down?.pointerType).toBe(touch ? "touch" : "mouse");
  expect(events.some(event => event.type === "click" && event.isTrusted)).toBe(true);
  return events;
}

async function outsidePoint(page: Page, content: Locator) {
  const sheet = await browser(page).boundingBox();
  expect(sheet).not.toBeNull();
  if (!sheet) throw new Error("Visible browser sheet has no geometry");
  return content.evaluate((node, sheet) => {
    const box = node.getBoundingClientRect();
    const trigger = document.getElementById(node.getAttribute("aria-labelledby") ?? "");
    const triggerBox = trigger?.getBoundingClientRect();
    const left = Math.max(2, sheet.x + 2), right = Math.min(innerWidth - 2, sheet.x + sheet.width - 2);
    const top = Math.max(2, sheet.y + 2), bottom = Math.min(innerHeight - 2, sheet.y + sheet.height - 2);
    const inside = (x: number, y: number, rect: DOMRect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    const candidates = [];
    for (let column = 0; column <= 8; column++) for (let row = 0; row <= 8; row++) {
      const x = Math.round(left + (right - left) * column / 8), y = Math.round(top + (bottom - top) * row / 8);
      const hit = document.elementFromPoint(x, y);
      if (!hit || inside(x, y, box) || (triggerBox && inside(x, y, triggerBox)) || node.contains(hit) || trigger?.contains(hit)) continue;
      if (hit.closest('button, a[href], input, select, textarea, label, [role="button"], [role="menuitem"], [role="tab"], [role="option"], [role="treeitem"], [role="checkbox"], [role="slider"], [contenteditable="true"]')) continue;
      candidates.push({ x, y, clearance: Math.max(box.left - x, x - box.right, box.top - y, y - box.bottom),
        hit: { tag: hit.tagName, role: hit.getAttribute("role"), id: hit.id },
        menu: { left: box.left, right: box.right, top: box.top, bottom: box.bottom, side: node.getAttribute("data-side") },
        browser: sheet });
    }
    candidates.sort((a, b) => b.clearance - a.clearance);
    if (!candidates[0]) throw new Error("No verified noninteractive point outside the menu within the visible browser sheet");
    return candidates[0];
  }, sheet);
}

async function observeRenameFocus(page: Page) {
  await page.evaluate(() => {
    const state = window as typeof window & { renameFocusEvents?: unknown[]; renameFocusListener?: EventListener };
    if (state.renameFocusListener) {
      document.removeEventListener("focusin", state.renameFocusListener, true);
      document.removeEventListener("focusout", state.renameFocusListener, true);
    }
    state.renameFocusEvents = [];
    const describe = (value: EventTarget | null) => {
      if (!(value instanceof HTMLElement)) return null;
      const box = value.getBoundingClientRect(), style = getComputedStyle(value);
      return { tag: value.tagName, id: value.id, label: value.getAttribute("aria-label"), role: value.getAttribute("role"),
        entryId: value.closest("[data-entry-id]")?.getAttribute("data-entry-id") ?? null,
        connected: value.isConnected, visible: box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none",
        inDialog: !!value.closest('[role="dialog"]'), text: value.textContent?.slice(0, 80) ?? "" };
    };
    const listener: EventListener = event => {
      state.renameFocusEvents?.push({ event: event.type, time: performance.now(), target: describe(event.target), active: describe(document.activeElement) });
      if ((state.renameFocusEvents?.length ?? 0) > 64) state.renameFocusEvents?.shift();
    };
    state.renameFocusListener = listener;
    document.addEventListener("focusin", listener, { capture: true, passive: true });
    document.addEventListener("focusout", listener, { capture: true, passive: true });
  });
}

async function attachRenameFocus(page: Page, info: TestInfo, label: string) {
  const observation = await page.evaluate(() => {
    const active = document.activeElement;
    const element = active instanceof HTMLElement ? active : null;
    const box = element?.getBoundingClientRect();
    return { time: performance.now(), active: element ? { tag: element.tagName, id: element.id,
      label: element.getAttribute("aria-label"), role: element.getAttribute("role"), connected: element.isConnected,
      entryId: element.closest("[data-entry-id]")?.getAttribute("data-entry-id") ?? null,
      visible: !!box && box.width > 0 && box.height > 0, inDialog: !!element.closest('[role="dialog"]'),
      text: element.textContent?.slice(0, 80) ?? "" } : null,
    events: (window as typeof window & { renameFocusEvents?: unknown[] }).renameFocusEvents ?? [] };
  });
  await info.attach(label, { body: JSON.stringify(observation), contentType: "application/json" });
}

async function getProject(request: APIRequestContext, id: string) {
  const response = await request.get(`/api/v1/projects/${id}`);
  expect(response.ok()).toBe(true);
  return await response.json() as Project;
}

async function expectPersistedProject(request: APIRequestContext, expected: Project) {
  // Immediate command replies retain UTC's Z; SQLite-backed GETs omit it.
  // Compare every field and the exact timestamp digits without discarding times.
  const timestamp = (value: string) => {
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z?$/);
    return value.replace(/Z$/, "");
  };
  const persisted = (project: Project) => ({ ...project,
    modified_at: timestamp(project.modified_at),
    entries: project.entries.map(entry => ({ ...entry, modified_at: timestamp(entry.modified_at) })),
  });
  const actual = await getProject(request, expected.id);
  expect(persisted(actual)).toEqual(persisted(expected));
}

async function openEntries(page: Page) {
  const compact = await page.evaluate(() => matchMedia("(max-width: 840px)").matches);
  const launcher = page.getByRole("button", { name: "Project browser", exact: true });
  await expect(launcher).toHaveCount(compact ? 1 : 0);
  if (!await browser(page).isVisible()) {
    if (compact) await launcher.click();
    else await page.getByRole("button", { name: "Expand project browser", exact: true }).click();
  }
  await expect(browser(page)).toBeVisible();
  await showEntries(page);
}

async function canonical(page: Page) {
  return page.evaluate(async () => {
    const selectionPath = "/src/store/selection.ts", navigationPath = "/src/store/navigation.ts", workspacePath = "/src/store/workspace.ts";
    const selection = (await import(/* @vite-ignore */ selectionPath) as typeof SelectionStoreModule).useSelectionStore.getState();
    const navigation = (await import(/* @vite-ignore */ navigationPath) as typeof NavigationStoreModule).useNavigationStore.getState();
    const workspace = (await import(/* @vite-ignore */ workspacePath) as typeof WorkspaceStoreModule).useWorkspaceStore.getState();
    return { activeProjectId: workspace.activeProjectId, selectionProjectId: selection.projectId,
      selection: selection.selection, inspectionOrder: selection.inspectionOrder,
      navigationProjectId: navigation.projectId, inspectedEntryId: navigation.inspectedEntryId };
  });
}

async function setup(page: Page, request: APIRequestContext, theme: "light" | "dark", info: TestInfo) {
  const created = await request.post("/api/v1/projects", { data: { name: `Entry menu ${theme} ${info.project.name} ${Date.now()}` } });
  expect(created.status()).toBe(201);
  const project = await created.json() as Project;
  await page.goto("/");
  const themeToggle = page.getByRole("button", { name: /^Use (light|dark) theme$/ });
  await expect(themeToggle).toBeVisible();
  if (await themeToggle.getAttribute("aria-label") === `Use ${theme} theme`) await themeToggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp(`^${project.name}`) }).click();
  await page.getByRole("button", { name: "Import structures" }).first().click();
  const importer = page.getByRole("dialog", { name: "Import structures" });
  await importer.locator('input[type="file"]').setInputFiles(fixtures.map(file => resolve(file)));
  await importer.getByRole("button", { name: "Import", exact: true }).click();
  await expect(importer).toBeHidden({ timeout: 30_000 });
  await expect(page.locator(".viewer-status")).toContainText("2 visible / 2 loaded", { timeout: 45_000 });
  const notice = page.getByRole("button", { name: "Dismiss message" });
  if (await notice.isVisible()) await notice.click();
  await openEntries(page);
  const loaded = await getProject(request, project.id);
  const ethanol = loaded.entries.find(entry => entry.original_filename === "ethanol.mol");
  expect(ethanol).toBeDefined();
  await browser(page).locator(`[data-entry-id="${ethanol!.id}"] .entry-select`).click();
  const state = await canonical(page);
  expect(state.activeProjectId).toBe(project.id);
  expect(state.selectionProjectId).toBe(project.id);
  expect(state.selection.atoms.length).toBeGreaterThan(0);
  expect([...new Set(state.selection.atoms.map(atom => atom.structure_id))]).toEqual([ethanol!.id]);
  expect(state.inspectedEntryId).toBe(ethanol!.id);
  return { project: loaded, state, entry: ethanol! };
}

async function clipBounds(content: Locator) {
  return content.evaluate(node => {
    const last = node.querySelector<HTMLElement>('[role="menuitem"]:last-child');
    if (!last) throw new Error("Final entry action missing");
    const box = node.getBoundingClientRect(), item = last.getBoundingClientRect();
    return { clientHeight: node.clientHeight, scrollHeight: node.scrollHeight, scrollTop: node.scrollTop,
      clipTop: box.top + node.clientTop, clipBottom: box.top + node.clientTop + node.clientHeight,
      lastTop: item.top, lastBottom: item.bottom, left: box.left, right: box.right,
      top: box.top, bottom: box.bottom, width: innerWidth, height: innerHeight };
  });
}

async function expectRevealed(content: Locator, item: Locator) {
  await expect(item).toBeFocused();
  await expect.poll(() => content.evaluate(node => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !node.contains(active)) return false;
    const box = node.getBoundingClientRect(), bounds = active.getBoundingClientRect();
    const top = box.top + node.clientTop, bottom = top + node.clientHeight;
    return bounds.top >= top - 1 && bounds.bottom <= bottom + 1
      && bounds.left >= 0 && bounds.right <= innerWidth
      && active.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2));
  })).toBe(true);
}

async function exerciseMenu(page: Page, theme: string, layout: string, requireOverflow: boolean, info: TestInfo) {
  await openEntries(page);
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
  const launcher = browser(page).getByRole("button", { name: "Actions for Ethanol", exact: true });
  // The audit follows a real pointer opening. Do not focus an item or send a key
  // before checking the same scope/tags as the retained broad surface audit.
  await trustedInput(page, touch, () => touch ? launcher.tap() : launcher.click(), info, `${theme}-${layout}-pointer-open`);
  const content = menu(page);
  await expect(content).toBeVisible();
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations().filter(animation =>
      animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})));
  });
  await expect(content.getByRole("menuitem")).toHaveText(actions);
  const initial = await clipBounds(content);
  if (requireOverflow) {
    expect(initial.scrollHeight).toBeGreaterThan(initial.clientHeight);
    expect(initial.lastBottom).toBeGreaterThan(initial.clipBottom + 1);
  }
  const audit = await new AxeBuilder({ page }).include('[role="menu"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(audit.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => ({ target: node.target, summary: node.failureSummary })) }))).toEqual([]);
  await expect(content).toHaveAttribute("tabindex", "0");
  expect(initial.left).toBeGreaterThanOrEqual(0);
  expect(initial.right).toBeLessThanOrEqual(initial.width);
  expect(initial.top).toBeGreaterThanOrEqual(0);
  expect(initial.bottom).toBeLessThanOrEqual(initial.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const session = await page.context().newCDPSession(page);
  try {
    const capture = await session.send("Page.captureScreenshot", { format: "png", fromSurface: true });
    await info.attach(`${theme}-${layout}-pointer-menu`, { body: Buffer.from(capture.data, "base64"), contentType: "image/png" });
  } finally {
    await session.detach();
  }
  await page.keyboard.press("Escape");
  await expect(content).toBeHidden();
  await expect(launcher).toBeFocused();

  await launcher.press("ArrowDown");
  await expect(content.getByRole("menuitem", { name: "Components", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(content.getByRole("menuitem", { name: "Details", exact: true })).toBeFocused();
  await page.keyboard.press("End");
  const last = content.getByRole("menuitem", { name: "Delete", exact: true });
  await expectRevealed(content, last);
  const end = await clipBounds(content);
  if (requireOverflow) expect(end.scrollTop).toBeGreaterThan(initial.scrollTop);
  await page.keyboard.press("Home");
  await expectRevealed(content, content.getByRole("menuitem", { name: "Components", exact: true }));
  const home = await clipBounds(content);
  if (requireOverflow) expect(home.scrollTop).toBeLessThan(end.scrollTop);
  await page.keyboard.press("Escape");
  await expect(content).toBeHidden();
  await expect(launcher).toBeFocused();

  await trustedInput(page, touch, () => touch ? launcher.tap() : launcher.click(), info, `${theme}-${layout}-pointer-reopen`);
  await expect(content).toBeVisible();
  const outside = await outsidePoint(page, content);
  await info.attach(`${theme}-${layout}-outside-target`, { body: JSON.stringify(outside), contentType: "application/json" });
  const outsideEvents = await trustedInput(page, touch, async () => {
    if (touch) await page.touchscreen.tap(outside.x, outside.y);
    else { await page.mouse.move(outside.x, outside.y); await page.mouse.click(outside.x, outside.y); }
  }, info, `${theme}-${layout}-outside-input`);
  const outsideDown = outsideEvents.find(event => event.type === "pointerdown");
  expect(outsideDown?.insideMenu).toBe(false);
  expect(outsideDown?.insideTrigger).toBe(false);
  expect(outsideDown?.x).toBeCloseTo(outside.x, 0);
  expect(outsideDown?.y).toBeCloseTo(outside.y, 0);
  await expect(content).toBeHidden();
  await expect(launcher).toBeFocused();
  await expect(browser(page)).toBeVisible();

  for (const dismissal of ["Cancel", "Escape", "Close dialog"] as const) {
    const label = `${theme}-${layout}-${dismissal}`;
    await observeRenameFocus(page);
    await attachRenameFocus(page, info, `${label}-before-rename`);
    await launcher.press("Enter");
    const renameAction = content.getByRole("menuitem", { name: "Rename", exact: true });
    await trustedInput(page, touch, () => touch ? renameAction.tap() : renameAction.click(), info, `${label}-rename-input`);
    const rename = page.getByRole("dialog", { name: "Rename structure", exact: true });
    await expect(content).toBeHidden();
    await expect(rename).toBeVisible();
    await expect(rename.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
    await attachRenameFocus(page, info, `${label}-rename-open`);
    await rename.getByRole("textbox", { name: "Name", exact: true }).fill("Cancelled menu rename");
    if (dismissal === "Escape") await page.keyboard.press("Escape");
    else {
      const dismiss = rename.getByRole("button", { name: dismissal, exact: true });
      await trustedInput(page, touch, () => touch ? dismiss.tap() : dismiss.click(), info, `${label}-dismiss-input`);
    }
    await expect(rename).toBeHidden();
    try {
      await expect(launcher).toBeFocused();
    } finally {
      await attachRenameFocus(page, info, `${label}-rename-closed`);
    }
    await launcher.press("ArrowDown");
    await expect(content.getByRole("menuitem", { name: "Components", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(content).toBeHidden();
    await expect(launcher).toBeFocused();
  }
  await expect(browser(page).getByRole("button", { name: "Select atoms in Ethanol", exact: true })).toHaveAttribute("aria-pressed", "true");
  await info.attach(`${theme}-${layout}-menu-bounds`, { body: JSON.stringify({ initial, end, home }), contentType: "application/json" });
}

async function actualZoom(page: Page, worker: Worker, factor: number) {
  const actual = await worker.evaluate(async ({ url, factor }) => {
    const chrome = (globalThis as unknown as { chrome: ZoomAPI }).chrome;
    const tab = (await chrome.tabs.query({})).find(item => item.url === url);
    if (!tab) throw new Error("Current application tab missing for actual entry-menu browser zoom");
    await chrome.tabs.setZoom(tab.id, factor);
    return chrome.tabs.getZoom(tab.id);
  }, { url: page.url(), factor });
  expect(actual).toBe(factor);
  await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBe(factor);
  const dimensions = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
    coarse: matchMedia("(any-pointer: coarse)").matches, touch: navigator.maxTouchPoints,
    htmlZoom: document.documentElement.style.zoom, bodyZoom: document.body.style.zoom }));
  expect(dimensions.coarse).toBe(false);
  expect(dimensions.touch).toBe(0);
  expect(dimensions.htmlZoom).toBe("");
  expect(dimensions.bodyZoom).toBe("");
  return { factor, actual, ...dimensions };
}

for (const theme of ["light", "dark"] as const) {
  test(`keeps overflowing entry menus accessible with pointer, keyboard and contextual recovery (${theme})`, async ({ page, request, baseURL }, info) => {
    test.setTimeout(180_000);
    const run = async (target: Page, worker?: Worker) => {
      const before = await setup(target, request, theme, info);
      if (worker) {
        const at100 = await actualZoom(target, worker, 1);
        await exerciseMenu(target, theme, "actual100", false, info);
        expect(await canonical(target)).toEqual(before.state);
        const at200 = await actualZoom(target, worker, 2);
        expect(at200.width).toBeLessThan(at100.width);
        expect(at200.height).toBeLessThan(at100.height);
        await exerciseMenu(target, theme, "actual200", true, info);
        const restored = await actualZoom(target, worker, 1);
        expect(restored.width).toBe(at100.width);
        await info.attach(`${theme}-actual-browser-zoom`, { body: JSON.stringify({ at100, at200, restored }), contentType: "application/json" });
      } else {
        await target.setViewportSize({ width: 320, height: 360 });
        const narrow = await target.evaluate(() => ({ width: innerWidth, coarse: matchMedia("(any-pointer: coarse)").matches, touch: navigator.maxTouchPoints }));
        expect(narrow.width).toBe(320);
        expect(narrow.coarse).toBe(true);
        expect(narrow.touch).toBeGreaterThan(0);
        await exerciseMenu(target, theme, "narrow320-touch", true, info);
        await info.attach(`${theme}-narrow-touch`, { body: JSON.stringify(narrow), contentType: "application/json" });
      }
      expect(await canonical(target)).toEqual(before.state);
      expect(await getProject(request, before.project.id)).toEqual(before.project);
      for (const entry of before.project.entries) {
        const source = fixtures.find(file => file.endsWith(`/${entry.original_filename}`));
        expect(source).toBeDefined();
        const original = await request.get(`/api/v1/projects/${before.project.id}/entries/${entry.id}/original`);
        expect(original.ok()).toBe(true);
        expect(await original.body()).toEqual(readFileSync(resolve(source!)));
      }
    };
    if (info.project.name === "chromium") {
      const directory = await mkdtemp(join(tmpdir(), "neistra-entry-menu-zoom-"));
      const extension = resolve("tests/e2e/support/zoom-extension");
      const context = await chromium.launchPersistentContext(directory, {
        channel: "chromium", headless: true, viewport: null, deviceScaleFactor: undefined,
        isMobile: false, hasTouch: false, baseURL,
        args: ["--window-size=900,700", `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
          "--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
      });
      try {
        const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
        await run(context.pages()[0], worker);
      } finally {
        await context.close();
        await rm(directory, { recursive: true, force: true });
      }
    } else {
      expect(info.project.name).toBe("mobile-chromium");
      await run(page);
    }
  });
}

function barrier<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function expectAcceptedRename(previous: Project, next: Project, entryId: string, name: string) {
  const before = previous.entries.find(entry => entry.id === entryId)!;
  const after = next.entries.find(entry => entry.id === entryId)!;
  expect(next.id).toBe(previous.id);
  expect(next.revision).toBe(previous.revision + 1);
  expect(next.history.retained_commands).toBe(previous.history.retained_commands + 1);
  expect(next.history.undo_description).toBe(`Rename ${before.name} to ${name}`);
  expect(next.history.can_undo).toBe(true);
  expect(next.history.can_redo).toBe(false);
  expect(after.name).toBe(name);
  // Metadata commands preserve every molecular/source field and the other entry.
  expect({ ...after, name: before.name, dirty: before.dirty, modified_at: before.modified_at }).toEqual(before);
  expect(next.entries.filter(entry => entry.id !== entryId)).toEqual(previous.entries.filter(entry => entry.id !== entryId));
  for (const field of ["groups", "saved_selections", "measurements", "scenes", "structure_patches", "topology_patches"] as const) {
    expect(next[field]).toEqual(previous[field]);
  }
}

test("keeps entry-dialog recovery bound to accepted commands and the latest dialog instance", async ({ page, request }, info) => {
  test.setTimeout(180_000);
  const initial = await setup(page, request, "light", info);
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
  expect(touch).toBe(info.project.name === "mobile-chromium");
  const path = `/api/v1/projects/${initial.project.id}/entries/${initial.entry.id}`;
  const matchesEntry = (url: URL) => url.pathname === path;
  const launcher = browser(page).locator(`.entry-row[data-entry-id="${initial.entry.id}"] .entry-menu-trigger`);
  const rename = page.getByRole("dialog", { name: "Rename structure", exact: true });
  const name = rename.getByRole("textbox", { name: "Name", exact: true });
  const search = browser(page).getByRole("searchbox", { name: "Search entry names", exact: true });
  const commands: { method: string; body: string | null }[] = [];
  const observeCommand = (command: Request) => {
    if (new URL(command.url()).pathname === path && ["PATCH", "DELETE"].includes(command.method())) {
      commands.push({ method: command.method(), body: command.postData() });
    }
  };
  page.on("request", observeCommand);
  let interaction = 0;
  const activate = async (target: Locator, label: string) => {
    await trustedInput(page, touch, () => touch ? target.tap() : target.click(), info, `${++interaction}-${label}`);
  };
  const openCommand = async (command: "Rename" | "Delete") => {
    await openEntries(page);
    await activate(launcher, `${command}-launcher`);
    const item = menu(page).getByRole("menuitem", { name: command, exact: true });
    await expect(item).toBeEnabled();
    await activate(item, `${command}-action`);
  };
  const patchReply = () => page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === "PATCH");
  const committed = barrier<Project>(), release = barrier<void>(), delivered = barrier<void>();
  let mode: "ordinary" | "refuse" | "hold" = "ordinary", heldStarted = false;
  const refusal = "Controlled entry metadata refusal; keep the draft open.";
  const intercept = async (route: Route) => {
    if (route.request().method() !== "PATCH" || mode === "ordinary") { await route.continue(); return; }
    if (mode === "refuse") {
      await route.fulfill({ status: 503, json: { detail: { code: "test_metadata_refusal", message: refusal } } });
      return;
    }
    heldStarted = true;
    try {
      // Forward the actual PATCH and hold only its genuine completed response.
      // No fabricated acceptance, project revision or molecular response body.
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      committed.resolve(await response.json() as Project);
      await release.promise;
      await route.fulfill({ response });
    } catch (error) {
      committed.reject(error);
      throw error;
    } finally {
      delivered.resolve();
    }
  };
  await page.route(matchesEntry, intercept);
  const originals = await Promise.all(initial.project.entries.map(async entry => {
    expect(entry.original_artifact_id).not.toBeNull();
    const response = await request.get(`/api/v1/artifacts/${entry.original_artifact_id!}`);
    expect(response.ok()).toBe(true);
    const source = fixtures.find(file => file.endsWith(`/${entry.original_filename}`));
    expect(source).toBeDefined();
    const bytes = await response.body();
    expect(bytes).toEqual(readFileSync(resolve(source!)));
    return { artifactId: entry.original_artifact_id!, bytes };
  }));
  try {
    const acceptedName = "Menu accepted entry";
    await openCommand("Rename");
    await expect(name).toBeFocused();
    await name.fill(acceptedName);
    const firstReply = patchReply();
    await activate(rename.getByRole("button", { name: "Apply", exact: true }), "accepted-rename-apply");
    const first = await firstReply;
    expect(first.status()).toBe(200);
    let current = await first.json() as Project;
    expectAcceptedRename(initial.project, current, initial.entry.id, acceptedName);
    await expect(rename).toBeHidden();
    await expect(launcher).toHaveAccessibleName(`Actions for ${acceptedName}`);
    await expect(launcher).toBeFocused();
    await expectPersistedProject(request, current);
    expect(await canonical(page)).toEqual(initial.state);

    mode = "refuse";
    await openCommand("Rename");
    const rejectedDraft = "Rejected metadata draft";
    await name.fill(rejectedDraft);
    const failedReply = patchReply();
    await activate(rename.getByRole("button", { name: "Apply", exact: true }), "refused-rename-apply");
    expect((await failedReply).status()).toBe(503);
    await expect(page.locator(".notice")).toContainText(refusal);
    await expect(rename).toBeVisible();
    await expect(name).toHaveValue(rejectedDraft);
    await expect(rename.getByRole("button", { name: "Apply", exact: true })).toBeEnabled();
    await expect(launcher).not.toBeFocused();
    await expectPersistedProject(request, current);
    expect(await canonical(page)).toEqual(initial.state);
    mode = "ordinary";
    await activate(rename.getByRole("button", { name: "Cancel", exact: true }), "refused-rename-cancel");
    await expect(rename).toBeHidden();
    await expect(launcher).toBeFocused();

    mode = "hold";
    await openCommand("Rename");
    const oldDialogId = await rename.getAttribute("id");
    expect(oldDialogId).toBeTruthy();
    const lateName = "Late accepted entry";
    await name.fill(lateName);
    const lateReply = patchReply();
    await activate(rename.getByRole("button", { name: "Apply", exact: true }), "held-rename-apply");
    const actualCommitted = await committed.promise;
    expectAcceptedRename(current, actualCommitted, initial.entry.id, lateName);
    await expectPersistedProject(request, actualCommitted);
    await expect(rename.getByRole("button", { name: "Apply", exact: true })).toBeDisabled();
    await activate(rename.getByRole("button", { name: "Cancel", exact: true }), "held-rename-cancel");
    await expect(rename).toBeHidden();
    await expect(launcher).toBeFocused();
    // Opening Rename is an existing enabled presentation action during pending
    // mutation. Its newer ticket/draft must survive the older real onSuccess.
    await openCommand("Rename");
    await expect(rename).toBeVisible();
    expect(await rename.getAttribute("id")).not.toBe(oldDialogId);
    const newerDraft = "Newer dialog draft must survive";
    await name.fill(newerDraft);
    await expect(name).toBeFocused();
    expect(commands.filter(command => command.method === "PATCH")).toHaveLength(3);
    release.resolve();
    const released = await lateReply;
    expect(released.status()).toBe(200);
    expect(await released.finished()).toBeNull();
    expect(await released.json()).toEqual(actualCommitted);
    await delivered.promise;
    await expect(rename.getByRole("button", { name: "Apply", exact: true })).toBeEnabled();
    await expect(rename).toBeVisible();
    await expect(name).toHaveValue(newerDraft);
    await expect(name).toBeFocused();
    expect(commands.filter(command => command.method === "PATCH")).toHaveLength(3);
    await expectPersistedProject(request, actualCommitted);
    expect(await canonical(page)).toEqual(initial.state);
    current = actualCommitted;
    mode = "ordinary";
    await activate(rename.getByRole("button", { name: "Cancel", exact: true }), "newer-rename-cancel");
    await expect(rename).toBeHidden();
    await expect(launcher).toHaveAccessibleName(`Actions for ${lateName}`);
    await expect(launcher).toBeFocused();

    await search.fill(lateName);
    await expect(launcher).toBeVisible();
    await openCommand("Rename");
    const filteredName = "Filtered away entry";
    await name.fill(filteredName);
    const filteredReply = patchReply();
    await activate(rename.getByRole("button", { name: "Apply", exact: true }), "filtered-rename-apply");
    const filtered = await filteredReply;
    expect(filtered.status()).toBe(200);
    const filteredProject = await filtered.json() as Project;
    expectAcceptedRename(current, filteredProject, initial.entry.id, filteredName);
    await expect(rename).toBeHidden();
    await expect(launcher).toHaveCount(0);
    await expect(search).toHaveValue(lateName);
    await expect(search).toBeFocused();
    expect(await canonical(page)).toEqual(initial.state);
    current = filteredProject;
    await search.fill("");
    await expect(launcher).toHaveAccessibleName(`Actions for ${filteredName}`);

    await openCommand("Delete");
    const deletion = page.getByRole("dialog", { name: "Delete structure", exact: true });
    await expect(deletion).toBeVisible();
    await expect(deletion).toContainText(filteredName);
    await activate(deletion.getByRole("button", { name: "Cancel", exact: true }), "delete-cancel");
    await expect(deletion).toBeHidden();
    await expect(launcher).toBeFocused();
    await expectPersistedProject(request, current);
    expect(await canonical(page)).toEqual(initial.state);
    expect(commands.filter(command => command.method === "DELETE")).toHaveLength(0);

    await openCommand("Delete");
    const deleteReply = page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === "DELETE");
    await activate(deletion.getByRole("button", { name: "Delete", exact: true }), "delete-accepted");
    const deleted = await deleteReply;
    expect(deleted.status()).toBe(200);
    const final = await deleted.json() as Project;
    expect(final.revision).toBe(current.revision + 1);
    expect(final.history.retained_commands).toBe(current.history.retained_commands + 1);
    expect(final.history.undo_description).toBe(`Delete ${filteredName}`);
    expect(final.history.can_undo).toBe(true);
    expect(final.history.can_redo).toBe(false);
    expect(final.entries).toEqual(current.entries.filter(entry => entry.id !== initial.entry.id));
    expect(final.revision).toBe(initial.project.revision + 4);
    expect(final.history.retained_commands).toBe(initial.project.history.retained_commands + 4);
    await expect(deletion).toBeHidden();
    await expect(launcher).toHaveCount(0);
    await expect(search).toBeFocused();
    await expect.poll(() => canonical(page)).toEqual({ ...initial.state,
      selection: { ...initial.state.selection, atoms: [] }, inspectedEntryId: null });
    await expectPersistedProject(request, final);
    expect(commands.filter(command => command.method === "DELETE")).toHaveLength(1);
    expect(commands.filter(command => command.method === "PATCH").map(command =>
      (JSON.parse(command.body ?? "{}") as { name?: string }).name)).toEqual([acceptedName, rejectedDraft, lateName, filteredName]);
    for (const original of originals) {
      const response = await request.get(`/api/v1/artifacts/${original.artifactId}`);
      expect(response.ok()).toBe(true);
      expect(await response.body()).toEqual(original.bytes);
    }
    await info.attach("entry-dialog-command-boundaries", { body: JSON.stringify({ commands,
      initial: initial.project, actualHeldCommit: actualCommitted, final,
      scope: "Real accepted metadata/deletion responses; only the explicit failed PATCH is simulated. No molecular response or canonical state injection." }), contentType: "application/json" });
  } finally {
    release.resolve();
    if (heldStarted) await delivered.promise;
    await page.unroute(matchesEntry, intercept);
    page.off("request", observeCommand);
  }
});
