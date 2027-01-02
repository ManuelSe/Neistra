import { expect, test } from "@playwright/test";
import { prepare } from "./support/interactions";
import { openSelectionTools, closeSelectionTools } from "./support/navigation";

test("move two workspace tools independently and keep the selection draft", async ({ page, request }) => {
  await prepare(page, request, ["tests/fixtures/editing/ethanol-3d.mol"], "Tool placement");
  await page.setViewportSize({ width: 1200, height: 800 });
  const tools = await openSelectionTools(page);
  const value = tools.getByRole("textbox", { name: "Value", exact: true });
  await value.fill("C");
  const grip = tools.getByRole("button", { name: "Move Selection tools", exact: true });
  const start = (await tools.boundingBox())!;
  await grip.press("ArrowRight");
  await expect(grip).toBeFocused();
  expect((await tools.boundingBox())!.x).toBe(start.x + 16);
  await grip.press("Shift+ArrowRight");
  expect((await tools.boundingBox())!.width).toBe(start.width + 16);
  const large = (await tools.boundingBox())!;
  await tools.getByRole("button", { name: "Collapse selection tools" }).click();
  expect((await tools.boundingBox())!.height).toBeLessThan(large.height / 2);
  await grip.press("ArrowRight");
  await tools.getByRole("button", { name: "Expand selection tools" }).click();
  expect((await tools.boundingBox())!.height).toBeCloseTo(large.height, 0);
  await grip.press("ArrowLeft");
  await expect(value).toHaveValue("C");
  await page.getByRole("button", { name: "Measurements", exact: true }).click();
  const measurements = page.getByRole("dialog", { name: "Measurements", exact: true });
  const move = measurements.getByRole("button", { name: "Move Measurements", exact: true });
  const before = (await measurements.boundingBox())!;
  await move.hover();
  await page.mouse.down();
  const anchor = (await move.boundingBox())!;
  await page.mouse.move(anchor.x - 75, anchor.y + 40, { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(measurements).toBeVisible();
  expect((await measurements.boundingBox())!.x).toBeCloseTo(before.x, 0);
  await move.hover();
  await page.mouse.down();
  const pos = (await move.boundingBox())!;
  await page.mouse.move(pos.x + pos.width / 2 - 90, pos.y + pos.height / 2 + 30, { steps: 5 });
  await page.mouse.up();
  await expect(move).toBeFocused();
  expect((await measurements.boundingBox())!.x).toBeCloseTo(before.x - 90, 0);
  await measurements.getByRole("button", { name: "Collapse Measurements" }).click();
  await expect(measurements.getByLabel("Measurement name")).toBeHidden();
  await measurements.getByRole("button", { name: "Expand Measurements" }).click();
  await expect(measurements.getByLabel("Measurement name")).toBeVisible();
  await expect(value).toHaveValue("C");
  await measurements.getByRole("button", { name: "Close measurements", exact: true }).click();
  await closeSelectionTools(page);
  await openSelectionTools(page);
  expect((await tools.boundingBox())!.x).toBe(start.x + 16);
  await grip.press("Home");
  expect((await tools.boundingBox())!.x).toBe(start.x);
  await page.setViewportSize({ width: 320, height: 600 });
  await expect.poll(async () => (await tools.boundingBox())!.width).toBeLessThanOrEqual(304);
});

test("recover wrapped placement controls after minimum sizing and reopening", async ({ page, request }, info) => {
  await prepare(page, request, ["tests/fixtures/editing/ethanol-3d.mol"], "Minimum placement");
  await page.setViewportSize({ width: 320, height: 700 });
  const dismiss = page.getByRole("button", { name: "Dismiss message" });
  if (await dismiss.isVisible()) await dismiss.click();
  const mobile = info.project.name === "mobile-chromium";
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const activate = (name: string) => mobile ? button(name).tap() : button(name).click();
  const reachable = async (name: string) => {
    await expect(button(name)).toBeInViewport({ ratio: 1 });
    await expect.poll(() => button(name).evaluate(node => {
      const b = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
    })).toBe(true);
  };
  for (const [name, body] of [["Selection tools", ".selection-tools-body"], ["Edit molecule", ".edit-tool-body"]]) {
    if (name === "Selection tools") await openSelectionTools(page);
    else await activate(name);
    const grip = button("Move " + name);
    for (let i = 0; i < 35; i++) await grip.press("Shift+ArrowUp");
    for (let i = 0; i < 3; i++) await grip.press("Shift+ArrowLeft");
    await expect.poll(() => page.locator(body).evaluate(node => node.clientHeight)).toBeGreaterThanOrEqual(44);
    await activate("Move " + name);
    await reachable("Reset position");
    await activate("Reset position");
    if (name === "Selection tools") await closeSelectionTools(page);
    else await activate("Close molecular editor");
  }
  await activate("Jobs");
  const steps = page.getByLabel("Steps", { exact: true });
  await steps.fill("17");
  await page.setViewportSize({ width: 320, height: 320 });
  await activate("Move Run job");
  await activate("Resize");
  for (let i = 0; i < 12; i++) await activate("Resize up");
  await reachable("Reset position");
  await reachable("Close dialog");
  await activate("Move Run job");
  await expect(steps).toHaveValue("17");
  await activate("Close dialog");
  await activate("Jobs");
  await activate("Collapse Run job");
  await activate("Move Run job");
  await reachable("Reset position");
  await activate("Reset position");
  await expect(page.getByRole("dialog", { name: "Run job" })).not.toHaveAttribute("data-placed");
});

test("View arranges live tools, protects drafts and resets closed preferences", async ({ page, request }) => {
  const project = await prepare(page, request, ["tests/fixtures/editing/ethanol-3d.mol"], "Personal windows");
  await page.setViewportSize({ width: 1200, height: 800 });
  const tools = await openSelectionTools(page);
  const value = tools.getByRole("textbox", { name: "Value", exact: true });
  await value.fill("C");
  const view = page.getByRole("button", { name: "View windows", exact: true });
  async function command(name: string) {
    await view.click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  }
  await page.getByRole("button", { name: "Measurements", exact: true }).click();
  const measurements = page.getByRole("dialog", { name: "Measurements", exact: true });
  const draft = measurements.getByLabel("Measurement name", { exact: true });
  await draft.fill("First distance");
  const pick = async (id: number) => {
    await measurements.getByRole("button", { name: `Choose atom for target ${id}` }).click();
    const chooser = measurements.getByRole("region", { name: "Choose measurement atom" });
    await chooser.getByRole("button", { name: project.entries[0].name, exact: true }).click();
    await chooser.getByRole("button", { name: new RegExp(`atom ${id}$`) }).click();
  };
  await pick(1);
  // Crossing the compact breakpoint replaces the renderer. The draft and the
  // next target belong to the workspace, independently of the native lease.
  for (const width of [390, 1200]) {
    const mounts = await page.evaluate(() => window.interactionEngines.length);
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(() => page.evaluate(() => window.interactionEngines.length)).toBeGreaterThan(mounts);
    await expect(page.locator(".viewer-loading")).toBeHidden();
    await expect(measurements.getByRole("button", { name: "Pick target 2", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(measurements.getByRole("button", { name: "Stop picking" })).toBeVisible();
    await expect(measurements).not.toContainText("Atom picking stopped");
    await expect(draft).toHaveValue("First distance");
    await expect(value).toHaveValue("C");
  }
  const scene = () => page.evaluate(() => ({
    camera: window.interactionEngines.at(-1)?.getCamera(), mounts: window.interactionEngines.length,
  }));
  const initialScene = await scene();
  expect(initialScene.camera).toBeTruthy();
  await measurements.getByRole("button", { name: "Maximize Measurements" }).click();
  await measurements.getByRole("button", { name: "Restore Measurements" }).click();
  await command("Arrange windows");
  const a = (await tools.boundingBox())!, b = (await measurements.boundingBox())!;
  expect(a.x + a.width <= b.x || b.x + b.width <= a.x).toBe(true);
  await command("Collapse windows");
  await expect(value).toBeHidden();
  await expect(draft).toBeHidden();
  await command("Show Selection tools");
  await expect(value).toHaveValue("C");
  await expect(tools).toHaveAttribute("data-raised", "");
  await command("Show Measurements");
  await expect(draft).toHaveValue("First distance");
  await expect(measurements).toHaveAttribute("data-raised", "");
  await tools.getByRole("button", { name: "Collapse selection tools" }).click();
  await closeSelectionTools(page);
  await openSelectionTools(page);
  await expect(tools.getByRole("button", { name: "Expand selection tools" })).toBeVisible();
  await closeSelectionTools(page);
  await page.evaluate(() => localStorage.setItem("other.preference", "preserved"));
  await command("Reset window layout");
  await expect(draft).toHaveValue("First distance");
  await openSelectionTools(page);
  await expect(value).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("other.preference"))).toBe("preserved");
  expect(await (await request.get(`/api/v1/projects/${project.id}`)).json()).toEqual(project);
  expect(await scene()).toEqual(initialScene);
  await expect(measurements.getByRole("button", { name: "Pick target 1", exact: true }))
    .toHaveAttribute("aria-description", /atom 1$/);
  await pick(2);
  await measurements.getByRole("button", { name: "Save measurement" }).click();
  await expect(draft).toHaveValue("");
  const read = async () => (await request.get(`/api/v1/projects/${project.id}`)).json();
  expect((await read()).measurements).toEqual([expect.objectContaining({
    name: "First distance",
    atom_references: [1, 2].map(atom_id => ({ structure_id: project.entries[0].id, atom_id })),
  })]);
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded");
  await page.getByRole("button", { name: "Measurements", exact: true }).click();
  await measurements.getByRole("button", { name: /^Saved measurements/ }).click();
  await expect(measurements.getByRole("list", { name: "Saved measurements" })).toContainText("1.51 Å");
  await page.getByRole("button", { name: /^Undo:/ }).click();
  await expect.poll(async () => (await read()).measurements).toEqual([]);
});
