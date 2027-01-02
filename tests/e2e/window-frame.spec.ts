import { expect, test, type Locator } from "@playwright/test";
import { prepare } from "./support/interactions";
import { openSelectionTools, closeSelectionTools } from "./support/navigation";

async function checkControls(frame: Locator, touch: boolean) {
  const heading = frame.locator(".window-heading").first();
  await expect(heading).toBeVisible();
  await expect.poll(() => heading.evaluate((element, min) => {
    const buttons = Array.from(element.querySelectorAll("button")).filter(button => button.offsetWidth);
    return buttons.length > 0 && buttons.every(button => {
      const box = button.getBoundingClientRect();
      return box.width >= min && box.height >= min && box.left >= 0 && box.right <= innerWidth
        && button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    });
  }, touch ? 44 : 24)).toBe(true);
}

for (const theme of ["light", "dark"]) test(`shared frames preserve drafts and explicit choices in ${theme}`, async ({ page, request }, info) => {
  const touch = info.project.name === "mobile-chromium";
  await prepare(page, request, ["tests/fixtures/editing/ethanol-3d.mol"], "Window controls");
  const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
  if (await button("Dismiss message").isVisible()) await button("Dismiss message").click();
  if (await button(`Use ${theme} theme`).isVisible()) await button(`Use ${theme} theme`).click();
  if (touch) await page.setViewportSize({ width: 320, height: 700 });
  const tools = await openSelectionTools(page);
  const draft = tools.getByRole("textbox", { name: "Value", exact: true });
  await draft.fill("C");
  const maximize = button("Maximize Selection tools");
  if (touch) await maximize.tap();
  else await maximize.click();
  await checkControls(tools, touch);
  await button("Restore Selection tools").click();
  await expect(draft).toHaveValue("C");
  await maximize.focus();
  await page.keyboard.press("Tab");
  await expect(button("Close selection tools")).toBeFocused();
  await checkControls(tools, touch);
  await page.screenshot({ path: info.outputPath("selection.png") });
  await closeSelectionTools(page);

  await button("Settings").click();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await checkControls(settings, touch);
  await expect(settings).toHaveAttribute("aria-modal", "true");
  await button("Maximize window").hover();
  await page.screenshot({ path: info.outputPath("settings.png") });
  if (touch && theme === "light") {
    await page.setViewportSize({ width: 320, height: 320 });
    await button("Move window").tap();
    const header = settings.locator(".window-heading");
    const box = (await header.boundingBox())!;
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height - 14);
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let dy = 10; dy <= 110; dy += 10) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - dy }] });
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally { await cdp.detach(); }
    await expect(button("Reset position")).toBeInViewport({ ratio: 1 });
    await button("Reset position").tap();
    await page.setViewportSize({ width: 320, height: 700 });
  }
  await page.keyboard.press("Escape");
  await expect(button("Settings")).toBeFocused();

  if (touch) await button("Project browser").click();
  await button("New molecule").click();
  const prompt = page.getByRole("dialog", { name: "New molecule", exact: true });
  await checkControls(prompt, touch);
  await expect(prompt.getByRole("button", { name: /Maximize|Collapse|Resize/ })).toHaveCount(0);
  await expect(prompt.getByRole("textbox").first()).toBeFocused();
  await page.screenshot({ path: info.outputPath("input.png") });
  await page.keyboard.press("Escape");
  await expect(prompt).toBeHidden();
});

test("title gestures, edge sizing and interrupted moves leave the workflow intact", async ({ page, request }, info) => {
  const project = await prepare(page, request, ["tests/fixtures/editing/ethanol-3d.mol"], "Frame geometry");
  await page.setViewportSize({ width: 1150, height: 880 });
  const dismiss = page.getByRole("button", { name: "Dismiss message" });
  if (await dismiss.isVisible()) await dismiss.click();
  const panel = await openSelectionTools(page);
  const input = panel.getByRole("textbox", { name: "Value", exact: true });
  await input.fill("C");
  const heading = panel.getByRole("heading", { name: "Selection tools", exact: true });
  const writes = await page.evaluateHandle(() => {
    const values: string[] = [];
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && key === "neistra.panel.v1.Selection tools") values.push(value);
      original.call(this, key, value);
    };
    return values;
  });
  const before = (await panel.boundingBox())!;
  const start = (await heading.boundingBox())!;
  const x = Math.floor(start.x + start.width / 2), y = Math.floor(start.y + start.height / 2);
  if (info.project.name === "mobile-chromium") {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + 64, y }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally { await cdp.detach(); }
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 64, y, { steps: 12 });
    await expect.poll(async () => (await panel.boundingBox())!.x).toBeCloseTo(before.x + 64, 0);
    expect(await writes.jsonValue()).toHaveLength(0);
    await page.mouse.up();
  }
  await expect.poll(async () => (await panel.boundingBox())!.x).toBeCloseTo(before.x + 64, 0);
  expect(await writes.jsonValue()).toHaveLength(1);
  const edge = panel.locator('[data-resize-edge="e"]');
  await edge.hover();
  await page.mouse.down();
  const middle = (await edge.boundingBox())!;
  await page.mouse.move(middle.x + middle.width / 2 + 64, middle.y + middle.height / 2);
  await page.mouse.up();
  const resized = (await panel.boundingBox())!;
  expect(resized.width).toBeCloseTo(before.width + 64, 0);
  const preference = () => page.evaluate(() => localStorage.getItem("neistra.panel.v1.Selection tools"));
  const saved = await preference();
  await heading.hover();
  await page.mouse.down();
  await page.mouse.move(x + 160, y + 45, { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(panel).toBeVisible();
  expect(await preference()).toEqual(saved);
  expect(await writes.jsonValue()).toHaveLength(2);
  expect(await panel.boundingBox()).toEqual(resized);
  await heading.dblclick();
  await expect(panel).toHaveAttribute("data-maximized");
  await heading.dblclick();
  await expect(panel).not.toHaveAttribute("data-maximized");
  expect(await panel.boundingBox()).toEqual(resized);
  await expect(input).toHaveValue("C");
  expect(await (await request.get("/api/v1/projects/" + project.id)).json()).toEqual(project);
});

test("moving a small prompt does not submit or release modal focus", async ({ page, request }) => {
  const project = await prepare(page, request, ["tests/fixtures/editing/ethanol-3d.mol"], "Prompt movement");
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.getByRole("button", { name: "New molecule", exact: true }).first().click();
  const prompt = page.getByRole("dialog", { name: "New molecule" });
  const move = prompt.getByRole("button", { name: "Move window" });
  await expect(move).toBeVisible();
  await prompt.getByLabel("Molecule name").fill("Draft");
  const before = (await prompt.boundingBox())!;
  await move.click();
  await move.press("ArrowRight");
  expect((await prompt.boundingBox())!.x).toBeCloseTo(before.x + 16, 0);
  await page.keyboard.press("Escape");
  await expect(move).toBeFocused();
  await expect.poll(async () => (await prompt.boundingBox())!.x).toBeCloseTo(before.x, 0);
  await expect(prompt.getByLabel("Molecule name")).toHaveValue("Draft");
  await expect(prompt.locator("[data-resize-edge]")).toHaveCount(0);
  await prompt.evaluate(async node => { await Promise.all(node.getAnimations().map(animation => animation.finished)); });
  const normal = await prompt.boundingBox();
  for (const size of [{ width: 320, height: 700 }, { width: 700, height: 320 }, { width: 1100, height: 800 }]) {
    await page.setViewportSize(size);
    await expect(move).toBeFocused();
    await expect(move).toBeInViewport({ ratio: 1 });
    await expect(prompt.getByLabel("Molecule name")).toHaveValue("Draft");
  }
  await expect.poll(() => prompt.boundingBox()).toEqual(normal);
  await page.keyboard.press("Escape");
  await expect(prompt).toBeHidden();
  expect(await (await request.get("/api/v1/projects/" + project.id)).json()).toEqual(project);
});

test("moving or dismissing the cancellation prompt leaves a run active until explicit confirmation", async ({ page, request }, info) => {
  const run = {
    id: "live", tool_id: "example/live", complete: false, status: "RUNNING", revision: 1,
    created: 1798800000, updated: 1798800001, environment: "example", warnings: [], logs: [], sources: [],
    draft: { tool_id: "example/live", settings: {}, inputs: {} }, effective: {}, rows: [], cancel: false,
  };
  const commands: string[] = [];
  await page.route(/\/host\/runs/, route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/cancel")) {
      commands.push(route.request().method());
      run.cancel = true;
    }
    return route.fulfill({ json: path.endsWith("/runs") ? [run] : run });
  });
  await prepare(page, request, ["tests/fixtures/editing/ethanol-3d.mol"], "Run confirmation");
  const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
  if (await button("Dismiss message").isVisible()) await button("Dismiss message").click();
  if (info.project.name === "mobile-chromium") await button("History").click();
  await page.getByRole("tab", { name: "Jobs", exact: true }).click();
  await button("Runs").click();
  const launcher = button("Cancel");
  await launcher.click();
  const prompt = page.getByRole("dialog", { name: "Cancel run?" });
  await expect(button("Keep running")).toBeFocused();
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Tab");
    await expect(prompt.locator(":focus")).toHaveCount(1);
  }
  await button("Move window").click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(prompt).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(prompt).toBeHidden();
  await expect(launcher).toBeFocused();
  expect(commands).toEqual([]);
  await launcher.click();
  await button("Request cancellation").click();
  await expect(page.getByText(/Cancellation requested\. Waiting/)).toBeVisible();
  expect(commands).toEqual(["POST"]);
});
