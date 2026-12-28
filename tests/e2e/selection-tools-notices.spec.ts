import { chromium, expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Project } from "../../apps/web/src/api/types";
import { closeSelectionTools, openSelectionTools } from "./support/navigation";

const notice = (page: Page) => page.locator("[data-application-notice]");
const message = (page: Page) => notice(page).locator(".notice-message");
const readProject = async (request: APIRequestContext, id: string) => {
  const response = await request.get(`/api/v1/projects/${id}`);
  expect(response.ok()).toBe(true); return await response.json() as Project;
};
async function frames(page: Page) {
  await page.evaluate(() => new Promise<void>(resolveFrames => requestAnimationFrame(() => requestAnimationFrame(() => resolveFrames()))));
}
async function importedWarning(page: Page, request: APIRequestContext, label: string, resize = true) {
  if (resize) await page.setViewportSize({ width: 320, height: 700 });
  const created = await request.post("/api/v1/projects", { data: { name: `${label} ${Date.now()}` } });
  expect(created.ok()).toBe(true); const project = await created.json() as Project;
  await page.goto("/"); await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("dialog", { name: "Projects", exact: true }).getByRole("button", { name: new RegExp(`^${project.name}`) }).click();
  await page.getByRole("button", { name: "Import structures", exact: true }).first().click();
  const importer = page.getByRole("dialog", { name: "Import structures", exact: true });
  await importer.locator('input[type="file"]').setInputFiles(resolve("tests/fixtures/formats/protein_editing.pdb"));
  await importer.getByRole("button", { name: "Import", exact: true }).click();
  await expect(importer).toBeHidden();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded");
  await expect(message(page)).toHaveText(/^1 structure imported with [1-9]\d* warnings\.$/);
  // Persisted GETs establish comparison boundaries; mutation acknowledgements can
  // use a different timestamp representation and are not rewritten into baselines.
  return await readProject(request, project.id);
}
async function theme(page: Page, value: "light" | "dark") {
  const toggle = page.getByRole("button", { name: `Use ${value} theme`, exact: true });
  if (await toggle.isVisible()) await toggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", value);
}
async function hitTarget(control: Locator) {
  const measure = () => control.evaluate(element => {
    const box = element.getBoundingClientRect(), viewport = window.visualViewport;
    const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height,
      viewportLeft: left, viewportTop: top, viewportRight: left + (viewport?.width ?? innerWidth),
      viewportBottom: top + (viewport?.height ?? innerHeight), hit: hit === element || element.contains(hit) };
  });
  await expect.poll(async () => {
    const value = await measure();
    return value.width >= 44 && value.height >= 44 && value.left >= value.viewportLeft - 1
      && value.right <= value.viewportRight + 1 && value.top >= value.viewportTop - 1
      && value.bottom <= value.viewportBottom + 1 && value.hit ? null : value;
  }).toBeNull();
  const geometry = await measure();
  expect(geometry.width).toBeGreaterThanOrEqual(44); expect(geometry.height).toBeGreaterThanOrEqual(44);
  expect(geometry.left).toBeGreaterThanOrEqual(geometry.viewportLeft - 1);
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewportRight + 1);
  expect(geometry.top).toBeGreaterThanOrEqual(geometry.viewportTop - 1);
  expect(geometry.bottom).toBeLessThanOrEqual(geometry.viewportBottom + 1);
  expect(geometry.hit).toBe(true); return geometry;
}
async function coexistence(page: Page, tools: Locator) {
  await frames(page);
  const measure = () => tools.evaluate(element => {
    const warning = document.querySelector<HTMLElement>("[data-application-notice]");
    if (!warning) throw new Error("The undismissed notice must remain mounted.");
    const box = element.getBoundingClientRect(), warningBox = warning.getBoundingClientRect();
    return { toolTop: box.top, noticeBottom: warningBox.bottom,
      intersectsX: warningBox.right > box.left && warningBox.left < box.right,
      noticeZ: Number(getComputedStyle(warning).zIndex), toolZ: Number(getComputedStyle(element).zIndex),
      finiteAnimations: element.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity
        && animation.playState !== "finished" && animation.playState !== "idle").length };
  });
  // A visible dialog may still have its finite entrance transform. Require the
  // actual settled clearance and native hit regions within the ordinary deadline.
  await expect.poll(async () => {
    const value = await measure();
    return value.finiteAnimations === 0 && value.noticeZ > value.toolZ
      && (!value.intersectsX || value.toolTop >= value.noticeBottom + 7) ? null : value;
  }).toBeNull();
  const regions = await measure();
  expect(regions.noticeZ).toBeGreaterThan(regions.toolZ);
  if (regions.intersectsX) expect(regions.toolTop).toBeGreaterThanOrEqual(regions.noticeBottom + 7);
  return { regions, close: await hitTarget(tools.getByRole("button", { name: "Close selection tools", exact: true })),
    dismiss: await hitTarget(notice(page).getByRole("button", { name: "Dismiss message", exact: true })) };
}

for (const value of ["light", "dark"] as const) for (const height of [320, 360]) {
  test(`keeps a real import warning and Selection Close independently reachable at320x${height} (${value})`, async ({ page, request }, info) => {
    const baseline = await importedWarning(page, request, `Selection warning ${value} ${height}`);
    const importedMessage = await message(page).textContent(); expect(importedMessage).toBeTruthy();
    await theme(page, value); await page.setViewportSize({ width: 320, height });
    const tools = await openSelectionTools(page), input = tools.getByRole("textbox", { name: "Value", exact: true });
    await tools.getByRole("button", { name: "Move Selection tools", exact: true }).press("ArrowUp");
    await input.fill("retained query");
    const first = await coexistence(page, tools);
    await info.attach(`undismissed-warning-selection-${value}-${height}`, { body: await page.screenshot(), contentType: "image/png" });
    await closeSelectionTools(page); await expect(message(page)).toHaveText(importedMessage!);
    await openSelectionTools(page); await input.fill("retained query"); await input.focus();
    const reopened = await coexistence(page, tools), beforeDismiss = await tools.boundingBox();
    await notice(page).getByRole("button", { name: "Dismiss message", exact: true }).click();
    await expect(notice(page)).toHaveCount(0); await expect(tools).toBeVisible();
    await expect(input).toHaveValue("retained query"); await expect(input).toBeFocused();
    expect(Math.abs((await tools.boundingBox())!.y - beforeDismiss!.y)).toBeLessThanOrEqual(1);
    expect(await readProject(request, baseline.id)).toEqual(baseline);
    await info.attach("warning-selection-native-hit-regions", { body: JSON.stringify({ value, height, first, reopened,
      noticeDisposition: "Retained through native tool Close/reopen; dismissed only by the final deliberate Dismiss click" }), contentType: "application/json" });
  });
}

for (const value of ["light", "dark"] as const) {
  test(`keeps one Selection draft through growing Save errors and genuine transient expiry (${value})`, async ({ page, request }, info) => {
    const baseline = await importedWarning(page, request, `Selection error ${value}`); await theme(page, value);
    const tools = await openSelectionTools(page), input = tools.getByRole("textbox", { name: "Value", exact: true });
    await tools.getByRole("button", { name: "Move Selection tools", exact: true }).press("ArrowUp");
    await input.fill("same open draft");
    const inputNode = await input.elementHandle(), toolNode = await tools.elementHandle();
    const savePath = `/api/v1/projects/${baseline.id}/save`, matchesSave = (url: URL) => url.pathname === savePath;
    let reason = "Controlled Save transport failure.", failures = 0;
    const failureReasons = [reason, `Controlled Save transport failure.\n${"Diagnostic text remains readable without obscuring task controls.\n".repeat(32)}End of complete diagnostic.`];
    await page.route(matchesSave, async route => {
      if (route.request().method() !== "POST") { await route.continue(); return; }
      failures++;
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: { code: "controlled_save_transport_failure", message: reason } }) });
    });
    const records: object[] = [];
    try {
      for (const failure of failureReasons) {
        reason = failure; await page.setViewportSize({ width: 320, height: 700 });
        const beforeFailure = await readProject(request, baseline.id);
        const response = page.waitForResponse(candidate => candidate.request().method() === "POST"
          && new URL(candidate.url()).pathname === savePath && candidate.status() === 503);
        await page.getByRole("button", { name: "Save checkpoint", exact: true }).click(); await response;
        await expect(message(page)).toHaveText(failure);
        await page.setViewportSize({ width: 320, height: 360 }); await input.focus();
        await expect(input).toHaveValue("same open draft");
        expect(await input.evaluate((node, original) => node === original, inputNode)).toBe(true);
        expect(await tools.evaluate((node, original) => node === original, toolNode)).toBe(true);
        const controls = await coexistence(page, tools);
        let scrolling: object | null = null;
        if (failure.length > 100) {
          const details = notice(page).getByRole("region", { name: "Message details", exact: true });
          await expect(details).toHaveText(failure); await expect(details).toHaveAttribute("tabindex", "0");
          await details.hover(); await page.mouse.wheel(0, await details.evaluate(node => node.scrollHeight));
          await expect.poll(() => details.evaluate(node => node.scrollTop + node.clientHeight >= node.scrollHeight - 1)).toBe(true);
          scrolling = await details.evaluate(node => ({ top: node.scrollTop, height: node.clientHeight, extent: node.scrollHeight }));
          await hitTarget(notice(page).getByRole("button", { name: "Dismiss message", exact: true }));
          await hitTarget(tools.getByRole("button", { name: "Close selection tools", exact: true }));
          await info.attach(`complete-error-and-selection-${value}`, { body: await page.screenshot(), contentType: "image/png" });
        }
        expect(await readProject(request, baseline.id)).toEqual(beforeFailure);
        records.push({ controls, scrolling, completeMessageLength: failure.length });
      }
    } finally { await page.unroute(matchesSave); }
    expect(failures).toBe(2);
    await page.setViewportSize({ width: 320, height: 700 });
    const savedResponse = page.waitForResponse(candidate => candidate.request().method() === "POST" && new URL(candidate.url()).pathname === savePath);
    await page.getByRole("button", { name: "Save checkpoint", exact: true }).click(); expect((await savedResponse).ok()).toBe(true);
    await expect(message(page)).toHaveText("Checkpoint saved.");
    const savedBaseline = await readProject(request, baseline.id);
    expect(savedBaseline.entries.map(entry => [entry.id, entry.current_artifact_id, entry.original_artifact_id, entry.atom_ids]))
      .toEqual(baseline.entries.map(entry => [entry.id, entry.current_artifact_id, entry.original_artifact_id, entry.atom_ids]));
    await page.setViewportSize({ width: 320, height: 360 }); await input.focus(); await frames(page);
    const beforeExpiry = await tools.boundingBox();
    await expect(notice(page)).toHaveCount(0);
    await expect(input).toHaveValue("same open draft"); await expect(input).toBeFocused();
    expect(await input.evaluate((node, original) => node === original, inputNode)).toBe(true);
    expect(await tools.evaluate((node, original) => node === original, toolNode)).toBe(true);
    expect(Math.abs((await tools.boundingBox())!.y - beforeExpiry!.y)).toBeLessThanOrEqual(1);
    expect(await readProject(request, baseline.id)).toEqual(savedBaseline);
    await info.attach("growing-errors-and-real-expiry", { body: JSON.stringify({ value, records, beforeExpiry, savedBaseline,
      injection: "Scoped503 Save transport failures only; no fabricated project, projection or chemistry response", expiry: "Actual successful Save notice and its native ten-second lifetime; no clock override or dismissal" }), contentType: "application/json" });
  });
}

interface ZoomAPI { tabs: { query(query: object): Promise<{ id: number; url?: string }[]>;
  setZoom(id: number, factor: number): Promise<void>; getZoom(id: number): Promise<number> } }
for (const value of ["light", "dark"] as const) {
  test(`keeps undismissed warning and Selection controls usable at actual100/200percent browser zoom (${value})`, async ({ request, baseURL }, info) => {
    const extension = resolve("tests/e2e/support/zoom-extension"), directory = await mkdtemp(join(tmpdir(), "neistra-selection-notice-zoom-"));
    const context = await chromium.launchPersistentContext(directory, { channel: "chromium", headless: true, viewport: null,
      deviceScaleFactor: undefined, isMobile: false, hasTouch: false, baseURL,
      args: ["--window-size=640,720", `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
        "--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
    try {
      const page = context.pages()[0], worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
      const baseline = await importedWarning(page, request, `Selection zoom ${value}`, false); await theme(page, value);
      const unzoomed = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
      const warning = await message(page).textContent(), records: object[] = [];
      for (const factor of [1, 2]) {
        const actual = await worker.evaluate(async ({ url, factor }) => {
          const chrome = (globalThis as unknown as { chrome: ZoomAPI }).chrome;
          const tab = (await chrome.tabs.query({})).find(candidate => candidate.url === url);
          if (!tab) throw new Error("Selection notice tab missing for actual browser zoom.");
          await chrome.tabs.setZoom(tab.id, factor); return chrome.tabs.getZoom(tab.id);
        }, { url: page.url(), factor });
        expect(actual).toBe(factor); await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBe(factor);
        await expect.poll(() => page.evaluate(() => innerWidth)).toBeCloseTo(unzoomed.width / factor, 0);
        expect(await page.evaluate(() => navigator.maxTouchPoints)).toBe(0);
        const tools = await openSelectionTools(page);
        await tools.getByRole("textbox", { name: "Value", exact: true }).fill("zoom draft");
        const controls = await coexistence(page, tools);
        await info.attach(`notice-browser-zoom-${value}-${factor}`, { body: await page.screenshot(), contentType: "image/png" });
        await closeSelectionTools(page); await expect(message(page)).toHaveText(warning!);
        records.push({ factor, actual, controls, viewport: await page.evaluate(() => ({ width: innerWidth, height: innerHeight,
          dpr: devicePixelRatio, visualScale: visualViewport?.scale, touch: navigator.maxTouchPoints })) });
      }
      expect(await readProject(request, baseline.id)).toEqual(baseline);
      await info.attach("actual-browser-zoom-not-pinch", { body: JSON.stringify({ value, records,
        method: "Chromium extension tabs.setZoom/getZoom; not CDP page scaling or pinch emulation" }), contentType: "application/json" });
    } finally { await context.close(); await rm(directory, { recursive: true, force: true }); }
  });
}

test("dismiss a long warning and resume a placed Run job draft", async ({ page, request }) => {
  await importedWarning(page, request, "Placed job", false);
  await page.getByRole("button", { name: "Jobs", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Run job", exact: true });
  const steps = dialog.getByLabel("Steps");
  await steps.fill("17");
  await dialog.getByRole("button", { name: "Move Run job", exact: true }).press("ArrowLeft");
  await message(page).evaluate(element => { element.textContent = element.textContent!.repeat(60); });
  await page.setViewportSize({ width: 320, height: 320 });
  await frames(page);
  await notice(page).getByRole("button", { name: "Dismiss message", exact: true }).click();
  await expect(steps).toHaveValue("17");
  await steps.fill("18");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
});

test("keep reading and placement controls usable below a long warning", async ({ page, request }) => {
  await page.setViewportSize({ width: 900, height: 365 });
  const project = await importedWarning(page, request, "Short details", false);
  await message(page).evaluate(element => { element.textContent = element.textContent!.repeat(60); });
  await page.getByRole("button", { name: `Actions for ${project.entries[0].name}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "Details", exact: true }).click();
  const details = page.getByRole("dialog", { name: "Entry details" });
  const body = details.getByRole("region", { name: "Entry information" });
  const grip = details.getByRole("button", { name: "Move Entry details" });
  const collapse = details.getByRole("button", { name: "Collapse Entry details" });
  const dismiss = notice(page).getByRole("button", { name: "Dismiss message" });
  const clear = async () => {
    await expect.poll(async () => (await details.boundingBox())!.y - await notice(page).evaluate(node =>
      node.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(7);
    await expect.poll(async () => (await body.boundingBox())!.height).toBeGreaterThan(35);
    await expect(collapse).toBeInViewport({ ratio: 1 });
  };
  await clear();
  await grip.press("ArrowRight");
  await page.setViewportSize({ width: 900, height: 320 });
  await clear();
  await collapse.click();
  await details.getByRole("button", { name: "Expand Entry details" }).click();
  await clear();
  await body.press("End");
  await expect.poll(() => body.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  const placed = await details.boundingBox();
  await dismiss.click();
  await expect(notice(page)).toBeHidden();
  await expect(grip).toBeVisible();
  await expect.poll(async () => (await details.boundingBox())!.x).toBeCloseTo(placed!.x, 0);
  await grip.press("Home");
  await expect(details).not.toHaveAttribute("data-placed");
});
