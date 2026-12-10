import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { Project } from "../../apps/web/src/api/types";

const panel = (page: Page) => page.locator('[data-panel-id="information-panel"]');
const information = (page: Page) => page.getByRole("region", { name: "Ligand information panel", exact: true });
const separator = (page: Page) => page.getByRole("separator", { name: "Resize ligand information", exact: true });
const expand = (page: Page) => page.getByRole("button", { name: "Expand ligand information", exact: true });
const collapse = (page: Page) => information(page).getByRole("button", { name: "Collapse ligand information", exact: true });

async function openEmptyProject(page: Page, request: APIRequestContext, name: string) {
  const response = await request.post("/api/v1/projects", { data: { name: `${name} ${Date.now()}` } });
  expect(response.status()).toBe(201);
  const project = await response.json() as Project;
  await page.goto("/");
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  const projects = page.getByRole("dialog", { name: "Projects", exact: true });
  await projects.getByRole("button", { name: new RegExp(`^${project.name}`) }).click();
  await expect(projects).toBeHidden(); await expect(information(page)).toBeVisible();
  // An empty real project isolates panel ownership from molecular processing.
  expect(project.entries).toEqual([]);
  await expect(panel(page)).toHaveAttribute("data-panel-size", "22.0");
  await separator(page).focus(); await page.keyboard.press("ArrowRight");
  await expect(panel(page)).toHaveAttribute("data-panel-size", "17.0");
  return project;
}

async function geometry(control: Locator) {
  return control.evaluate(node => {
    const box = node.getBoundingClientRect();
    const points = [
      { name: "center", x: box.left + box.width / 2, y: box.top + box.height / 2 },
      { name: "top-left", x: box.left + 2, y: box.top + 2 },
      { name: "top-right", x: box.right - 2, y: box.top + 2 },
      { name: "bottom-left", x: box.left + 2, y: box.bottom - 2 },
      { name: "bottom-right", x: box.right - 2, y: box.bottom - 2 },
    ].map(point => { const hit = document.elementFromPoint(point.x, point.y);
      return { ...point, hit: hit === node || node.contains(hit) }; });
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom,
      width: box.width, height: box.height, viewportWidth: innerWidth, viewportHeight: innerHeight, points };
  });
}

async function recordPointer(control: Locator, captureBeforeDivider = false) {
  return control.evaluateHandle((node, captureBeforeDivider) => {
    const events: { trusted: boolean; pointerType: string }[] = [];
    const target = captureBeforeDivider ? node.ownerDocument : node;
    target.addEventListener("pointerdown", event => {
      if (event instanceof PointerEvent && event.target instanceof Node && node.contains(event.target)) {
        events.push({ trusted: event.isTrusted, pointerType: event.pointerType });
      }
    }, { once: true, capture: captureBeforeDivider });
    return events;
  }, captureBeforeDivider);
}

async function unchanged(request: APIRequestContext, project: Project) {
  const response = await request.get(`/api/v1/projects/${project.id}`);
  expect(response.ok()).toBe(true);
  const current = await response.json() as Project;
  expect(current.revision).toBe(project.revision); expect(current.entries).toEqual([]);
}

test("keeps the collapsed information trigger reachable by actual coarse desktop touch and removes it in compact layout", async ({ browser, request, baseURL }, info) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1, isMobile: false, hasTouch: true });
  const page = await context.newPage(), records = [];
  try {
    const project = await openEmptyProject(page, request, "Touch information rail");
    expect(await page.evaluate(() => ({ coarse: matchMedia("(any-pointer: coarse)").matches,
      touch: navigator.maxTouchPoints > 0, compact: matchMedia("(max-width: 840px)").matches })))
      .toEqual({ coarse: true, touch: true, compact: false });
    for (const width of [841, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const theme of ["light", "dark"] as const) {
        const toggle = page.getByRole("button", { name: `Use ${theme} theme`, exact: true });
        if (await toggle.isVisible()) await toggle.tap();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        for (const name of ["center", "top-left", "top-right", "bottom-left", "bottom-right"]) {
          await collapse(page).tap(); await expect(panel(page)).toHaveAttribute("data-panel-size", "3.0");
          const bounds = await geometry(expand(page));
          expect(bounds.width).toBeGreaterThanOrEqual(44); expect(bounds.height).toBeGreaterThanOrEqual(44);
          expect(bounds.left).toBeGreaterThanOrEqual(0); expect(bounds.right).toBeLessThanOrEqual(bounds.viewportWidth);
          expect(bounds.top).toBeGreaterThanOrEqual(0); expect(bounds.bottom).toBeLessThanOrEqual(bounds.viewportHeight);
          for (const point of bounds.points) expect(point.hit, point.name).toBe(true);
          const point = bounds.points.find(candidate => candidate.name === name)!;
          const events = await recordPointer(expand(page));
          try {
            await page.touchscreen.tap(point.x, point.y);
            await expect(panel(page)).toHaveAttribute("data-panel-size", "17.0");
            await expect(information(page)).toBeVisible();
            expect(await events.jsonValue()).toEqual([{ trusted: true, pointerType: "touch" }]);
          } finally { await events.dispose(); }
          records.push({ width, theme, point, bounds });
        }
      }
    }
    await collapse(page).tap(); await expect(panel(page)).toHaveAttribute("data-panel-size", "3.0");
    await page.setViewportSize({ width: 840, height: 900 });
    await expect(expand(page)).toHaveCount(0); await expect(separator(page)).toHaveCount(0);
    const launcher = page.getByRole("button", { name: "Ligand information", exact: true });
    await expect(launcher).toBeVisible(); await launcher.tap();
    const dialog = page.getByRole("dialog", { name: "Ligand information panel", exact: true });
    await expect(dialog).toBeVisible();
    await page.getByRole("button", { name: "Close panel", exact: true }).tap();
    await expect(dialog).toBeHidden();
    await page.setViewportSize({ width: 841, height: 900 });
    await expect(launcher).toHaveCount(0); await expect(expand(page)).toBeVisible();
    await expect(panel(page)).toHaveAttribute("data-panel-size", "3.0");
    await expand(page).tap(); await expect(panel(page)).toHaveAttribute("data-panel-size", "17.0");
    await unchanged(request, project);
    expect(records).toHaveLength(20);
    await info.attach("coarse-desktop-information-rail", { contentType: "application/json", body: JSON.stringify(records) });
  } finally { await context.close(); }
});

test("keeps the actual information separator draggable outside the collapsed rail trigger", async ({ browser, request, baseURL }, info) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1, isMobile: false, hasTouch: false });
  const page = await context.newPage();
  try {
    const project = await openEmptyProject(page, request, "Draggable information rail");
    expect(await page.evaluate(() => matchMedia("(any-pointer: coarse)").matches)).toBe(false);
    await collapse(page).click(); await expect(panel(page)).toHaveAttribute("data-panel-size", "3.0");
    const trigger = await geometry(expand(page)), handle = separator(page);
    const box = await handle.boundingBox(); expect(box).not.toBeNull();
    const start = { x: box!.x + box!.width / 2, y: box!.y + box!.height * 0.6 };
    expect(start.y).toBeGreaterThan(trigger.bottom + 20);
    expect(await handle.evaluate((node, point) => {
      const hit = document.elementFromPoint(point.x, point.y); return hit === node || node.contains(hit);
    }, start)).toBe(true);
    // The resize library handles this event before it reaches the divider node.
    const events = await recordPointer(handle, true);
    try {
      await page.mouse.move(start.x, start.y); await page.mouse.down();
      try { await page.mouse.move(start.x - 250, start.y, { steps: 12 }); }
      finally { await page.mouse.up(); }
      await expect.poll(async () => Number(await panel(page).getAttribute("data-panel-size"))).toBeGreaterThan(17);
      expect(Number(await panel(page).getAttribute("data-panel-size"))).toBeLessThanOrEqual(34);
      await expect(information(page)).toBeVisible(); await expect(expand(page)).toHaveCount(0);
      expect(await events.jsonValue()).toEqual([{ trusted: true, pointerType: "mouse" }]);
      await info.attach("native-information-separator-drag", { contentType: "application/json", body: JSON.stringify({
        trigger, handle: box, start, end: { x: start.x - 250, y: start.y },
        initialSize: 3, finalSize: Number(await panel(page).getAttribute("data-panel-size")), events: await events.jsonValue(),
      }) });
    } finally { await events.dispose(); }
    await unchanged(request, project);
  } finally { await context.close(); }
});
