import { chromium, expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { attach, browser, carbonRange, counts, filters, fixture, openFilters,
  originalProof, project, range, reachable, settled } from "./support/entry-filters";

interface ZoomAPI { tabs: { query(query: object): Promise<{ id: number; url?: string }[]>;
  setZoom(id: number, factor: number): Promise<void>; getZoom(id: number): Promise<number> } }

// Run this file only with --project=chromium. The test launches its own ordinary fine-pointer desktop browser.
for (const theme of ["light", "dark"] as const) test(`keeps filter controls and component collapse state usable through actual100/200% browser zoom (${theme})`, async ({ request, baseURL }, info) => {
  test.setTimeout(180_000);
  const extension = resolve("tests/e2e/support/zoom-extension"), directory = await mkdtemp(join(tmpdir(), "neistra-entry-filters-zoom-"));
  const context = await chromium.launchPersistentContext(directory, {
    channel: "chromium", headless: true, viewport: null, deviceScaleFactor: undefined, isMobile: false, hasTouch: false, baseURL,
    args: ["--window-size=900,700", `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
      "--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const evidence: object[] = [];
  try {
    const page = context.pages()[0], worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const f = await fixture(page, request, theme, "Filter actual zoom"), before = await project(request, f.project.id);
    await carbonRange(page, "2", "3"); await settled(page); await counts(page, [2, 0, 0, 0]);
    const raw = `${f.ethanol.name}, ${f.secondary.name}`;
    await filters(page).getByRole("textbox", { name: "Name", exact: true }).fill(raw);
    const zoom = async (factor: number) => {
      const actual = await worker.evaluate(async ({ url, factor }) => {
        const chrome = (globalThis as unknown as { chrome: ZoomAPI }).chrome;
        const tab = (await chrome.tabs.query({})).find(item => item.url === url);
        if (!tab) throw new Error("Current application tab missing for actual filter browser zoom");
        await chrome.tabs.setZoom(tab.id, factor); return chrome.tabs.getZoom(tab.id);
      }, { url: page.url(), factor });
      expect(actual).toBe(factor); await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBe(factor);
      const layout = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
        scale: visualViewport?.scale, touch: navigator.maxTouchPoints, coarse: matchMedia("(any-pointer: coarse)").matches,
        htmlZoom: document.documentElement.style.zoom, bodyZoom: document.body.style.zoom }));
      expect(layout.touch).toBe(0); expect(layout.coarse).toBe(false); expect(layout.htmlZoom).toBe(""); expect(layout.bodyZoom).toBe("");
      return { factor, actual, layout };
    };
    for (const collapsed of [false, true]) {
      const at100 = await zoom(1); await openFilters(page);
      if (collapsed) {
        await browser(page).getByRole("button", { name: "Collapse components", exact: true }).focus();
        await page.keyboard.press("Enter"); await expect(browser(page).getByRole("button", { name: "Components", exact: true })).toBeVisible();
      } else await expect(browser(page).getByRole("region", { name: "Component browser", exact: true })).toBeVisible();
      const at200 = await zoom(2); expect(at200.layout.width).toBeLessThan(at100.layout.width); await openFilters(page);
      await expect(filters(page).getByRole("searchbox", { name: "Search entry names", exact: true })).toHaveValue(raw);
      await expect(filters(page).getByRole("textbox", { name: "Name", exact: true })).toHaveValue(raw);
      const minimum = range(page).getByRole("textbox", { name: "Carbon atoms Min", exact: true });
      const maximum = range(page).getByRole("textbox", { name: "Carbon atoms Max", exact: true });
      await expect(minimum).toHaveValue("2"); await expect(maximum).toHaveValue("3");
      const positions = [];
      for (const control of [minimum, maximum, range(page).getByRole("combobox", { name: "Carbon atoms Min operator", exact: true }),
        filters(page).getByRole("button", { name: "Clear property filters", exact: true })]) {
        await control.focus(); positions.push(await reachable(control)); await expect(control).toBeFocused();
      }
      await maximum.focus(); await maximum.press("ControlOrMeta+A"); await maximum.pressSequentially("3e");
      await expect(maximum).toHaveAttribute("aria-invalid", "true"); await counts(page, [2, 0, 0, 0]);
      await maximum.press("ControlOrMeta+A"); await maximum.pressSequentially("3"); await expect(maximum).toHaveAttribute("aria-invalid", "false");
      const operator = range(page).getByRole("combobox", { name: "Carbon atoms Min operator", exact: true });
      await operator.focus(); await operator.press("End"); await operator.press("Enter"); await expect(operator).toHaveValue("strict");
      await counts(page, [1, 1, 0, 0]); await operator.press("Home"); await operator.press("Enter"); await counts(page, [2, 0, 0, 0]);
      await browser(page).getByRole("tab", { name: "Components", exact: true }).focus(); await page.keyboard.press("Enter");
      await browser(page).getByRole("tab", { name: "Entries", exact: true }).focus(); await page.keyboard.press("Enter"); await openFilters(page);
      await expect(filters(page).getByRole("searchbox", { name: "Search entry names", exact: true })).toHaveValue(raw);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const session = await context.newCDPSession(page);
      let capture: { width: number; height: number; bytes: number };
      try {
        const screenshot = await session.send("Page.captureScreenshot", { format: "png", fromSurface: true });
        const bytes = Buffer.from(screenshot.data, "base64");
        await info.attach(`filter-actual200-${theme}-${collapsed ? "collapsed" : "expanded"}`, { body: bytes, contentType: "image/png" });
        capture = { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), bytes: bytes.length };
        expect(capture.width).toBeGreaterThanOrEqual(at200.layout.width * at200.layout.dpr - 1);
        expect(capture.height).toBeGreaterThanOrEqual(at200.layout.height * at200.layout.dpr - 1);
      } finally { await session.detach(); }
      const restored = await zoom(1); await openFilters(page);
      if (collapsed) await expect(browser(page).getByRole("button", { name: "Components", exact: true })).toBeVisible();
      else await expect(browser(page).getByRole("region", { name: "Component browser", exact: true })).toBeVisible();
      evidence.push({ collapsed, at100, at200, positions, capture, restored });
    }
    expect(await project(request, f.project.id)).toEqual(before); await originalProof(request, f.project.id, f.originals);
  } finally {
    await attach(info, "filter-actual-browser-zoom", evidence);
    await context.close(); await rm(directory, { recursive: true, force: true });
  }
});
