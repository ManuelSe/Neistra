// Use the project created by tests.support.trajectory_qualification large.
import { chromium, expect } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

const baseURL = process.env.TRAJECTORY_URL ?? "http://127.0.0.1:18742";
const extension = resolve("tests/e2e/support/zoom-extension");
const profile = await mkdtemp(resolve(tmpdir(), "recording-layout-"));
const evidence = [];
const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium", headless: true, viewport: null, baseURL,
  args: ["--window-size=1440,1000", "--disable-extensions-except=" + extension, "--load-extension=" + extension,
    "--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const page = context.pages()[0];
  const button = (name, root = page) => root.getByRole("button", { name, exact: true });
  const dock = page.getByRole("region", { name: "Trajectory player" });
  await page.goto("/");
  await button("Projects").click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", {
    name: /large.pdb \+ large.dcd/,
  }).first().click();
  for (const [width, height, factor] of [[1440, 1000, 1], [1440, 1000, 2], [841, 768, 1], [320, 720, 1]]) {
    const zoom = await worker.evaluate(async ({ url, factor }) => {
      const tab = (await chrome.tabs.query({})).find(item => item.url === url);
      await chrome.tabs.setZoom(tab.id, factor);
      return chrome.tabs.getZoom(tab.id);
    }, {url:page.url(),factor});
    expect(zoom).toBe(factor);
    if (width < 1440) await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width / factor);
    for (const theme of ["light", "dark"]) {
      const change = button("Use " + theme + " theme");
      if (await change.isVisible()) await change.click();
      await expect(button("Play", dock)).toBeEnabled({timeout:60000});
      const layout = await dock.evaluate(node => {
        const bounds = node.getBoundingClientRect();
        const seq = document.querySelector(".sequence-viewer")?.getBoundingClientRect();
        return { width: innerWidth, height: innerHeight, top: bounds.y, bottom: bounds.bottom,
          overflow: node.scrollWidth - node.clientWidth, sequence: seq?.y,
          clipped: Array.from(node.querySelectorAll("button, input")).filter(control => {
            const b = control.getBoundingClientRect();
            return b.x < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1;
          }).map(c => c.getAttribute("aria-label")) };
      });
      console.error(theme, zoom, layout);
      expect(layout.clipped).toEqual([]);
      expect(layout.overflow).toBeLessThanOrEqual(1);
      if (layout.sequence !== undefined) expect(layout.bottom).toBeLessThanOrEqual(layout.sequence + 1);
      const settings = button("Playback settings", dock);
      await settings.press("Enter");
      const panel = page.getByRole("dialog", { name: "Playback settings" });
      await expect(panel).toBeVisible();
      const bounds = await panel.boundingBox();
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(layout.width + 1);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(layout.height + 1);
      await page.keyboard.press("Escape");
      await expect(settings).toBeFocused();
      if (await button("Measurements").isVisible()) {
        await button("Measurements").click();
        await button("Close measurements").click();
      }
      if (process.env.TRAJECTORY_IMAGES) {
        await page.screenshot({path:resolve(process.env.TRAJECTORY_IMAGES, theme + layout.width + ".png")});
      }
      evidence.push({theme,zoom,...layout});
    }
  }
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
