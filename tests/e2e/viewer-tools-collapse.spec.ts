import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { prepare } from "./support/interactions";
import { current, select } from "./support/minimization";
import { warningDialog, warningTrigger } from "./support/warning-details";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const collapse = (page: Page) => button(page, "Collapse viewer tools");
const restore = (page: Page) => button(page, "Restore viewer tools");

async function checkControls(page: Page) {
  // Responsive workspace remounts can briefly change the hit target during a resize.
  await expect.poll(() => page.locator(".viewer-header button:visible, .viewer-header select:visible").evaluateAll(nodes =>
    nodes.flatMap(node => {
      const r = node.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return node.contains(hit) && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
        ? [] : [node.getAttribute("aria-label") ?? node.textContent];
    }))).toEqual([]);
}

test("viewer groups restore with keyboard, touch and pointer, retaining the active scene draft and warnings", async ({ page, request }, info) => {
  test.setTimeout(120000);
  const mobile = info.project.name === "mobile-chromium";
  const p = await prepare(page, request, ["tests/fixtures/formats/protein_models_altloc.pdb"], "Viewer tools");
  await button(page, "Dismiss message").click();
  await expect.poll(() => page.evaluate(() => window.interactionEngines.at(-1)?.getRenderedAtomReferences().length ?? 0)).toBeGreaterThan(0);
  const toolbar = page.getByRole("toolbar", { name: "Viewer quick actions" });
  await expect(toolbar.getByRole("group", { name: "View", exact: true })).toContainText("View");
  await expect(toolbar.getByRole("group", { name: "Selection", exact: true })).toContainText("Selection");
  const modeling = page.locator(".viewer-header").getByRole("group", { name: "Modeling", exact: true });
  for (const action of ["Edit molecule", "Measurements", "Interactions", "Surfaces"]) {
    await expect(modeling.getByRole("button", { name: action, exact: true })).toBeVisible();
  }
  const viewport = page.viewportSize()!;
  for (const theme of ["light", "dark"]) {
    if (theme === "dark") await button(page, "Use dark theme").click();
    for (const width of [viewport.width, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await checkControls(page);
      await page.screenshot({ path: info.outputPath(`${theme}-${width}-expanded.png`) });
      if (mobile) await collapse(page).tap();
      else await collapse(page).click();
      await expect(restore(page)).toBeFocused();
      await expect(toolbar).toBeHidden();
      await expect(button(page, "Edit molecule")).toBeHidden();
      await expect(warningTrigger(page)).toBeVisible();
      await checkControls(page);
      await page.screenshot({ path: info.outputPath(`${theme}-${width}-collapsed.png`) });
      if (mobile) await restore(page).tap();
      else await restore(page).click();
      await expect(collapse(page)).toBeFocused();
    }
    await page.setViewportSize(viewport);
    expect((await new AxeBuilder({ page }).include(".viewer-header").analyze()).violations).toEqual([]);
  }
  // Exercise the short workspace produced by zoom independently of device scale.
  await page.setViewportSize({ width: 720, height: 430 });
  await checkControls(page);
  await button(page, "Open viewer controls").click();
  const controls = page.getByRole("dialog", { name: "Viewer controls" });
  await expect(controls).toBeVisible();
  await expect.poll(() => controls.evaluate(node => {
    const rect = node.getBoundingClientRect();
    return rect.height >= 128 && rect.bottom <= innerHeight;
  })).toBe(true);
  await page.screenshot({ path: info.outputPath("short-display.png") });
  const draft = page.getByPlaceholder("Scene name");
  await draft.fill("Active scene");
  await page.keyboard.press("Alt+Shift+v");
  await expect(draft).toBeVisible();
  await collapse(page).click();
  await expect(draft).toBeHidden();
  await warningTrigger(page).click();
  await expect(warningDialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(warningTrigger(page)).toBeFocused();
  await page.keyboard.press("Alt+Shift+v");
  await expect(draft).toHaveValue("Active scene");
  await button(page, "Close viewer controls").click();
  await page.setViewportSize(viewport);
  // The desktop workspace replaces the compact toolbar after the viewport changes.
  await expect(button(page, "Project browser")).toHaveCount(mobile ? 1 : 0);
  await checkControls(page);
  await button(page, "Fit all visible").focus();
  await expect(button(page, "Fit all visible")).toBeFocused();
  await page.keyboard.press("Alt+Shift+v");
  await expect(restore(page)).toBeFocused();
  await page.keyboard.press("Alt+Shift+v");
  await expect(button(page, "Fit all visible")).toBeFocused();
  await collapse(page).click();
  await page.reload();
  await expect(restore(page)).toBeVisible();
  await expect(toolbar).toBeHidden();
  await restore(page).click();
  await expect(toolbar).toBeVisible();
  expect((await current(request, p.id)).revision).toBe(p.revision);
});

test("collapse retains movement and camera, allows cancellation and releases toolbar pixels to the viewer", async ({ page, request }, info) => {
  test.setTimeout(90000);
  const mobile = info.project.name === "mobile-chromium";
  const p = await prepare(page, request, ["tests/fixtures/quick-minimization/New_molecule.sdf"], "Viewer movement");
  await button(page, "Dismiss message").click();
  const atom = { structure_id: p.entries[0].id, atom_id: 1 };
  await select(page, [atom], mobile);
  await button(page, "Style selection").click();
  const palette = page.getByRole("dialog", { name: "Style selection", exact: true });
  await expect(palette).toBeVisible();
  if (!mobile) {
    await checkControls(page);
    await collapse(page).click();
    await restore(page).click();
    await checkControls(page);
  }
  await collapse(page).click();
  await expect(palette).toBeVisible();
  await checkControls(page);
  await palette.getByRole("button", { name: "Close dialog" }).click();
  await expect(restore(page)).toBeFocused();
  await restore(page).click();
  for (const [tool, close] of [["Edit molecule", "Close molecular editor"], ["Minimize selection", "Close minimization"]]) {
    await button(page, tool).click();
    const dismiss = button(page, close);
    await expect(dismiss).toBeVisible();
    await page.keyboard.press("Alt+Shift+v");
    await expect(restore(page)).toBeVisible();
    await dismiss.focus();
    await page.keyboard.press("Escape");
    await expect(dismiss).toBeHidden();
    await expect(restore(page)).toBeFocused();
    await restore(page).click();
  }
  const fit = await button(page, "Fit all visible").boundingBox();
  const point = { x: fit!.x + 4, y: fit!.y + 4 };
  await button(page, "Transform selection").click();
  const cancel = button(page, "Cancel movement");
  await expect(cancel).toBeVisible();
  const camera = () => page.evaluate(() => window.interactionEngines.at(-1)!.getCamera());
  const before = await camera();
  expect(before).not.toBeNull();
  await collapse(page).click();
  await expect(cancel).toBeVisible();
  await checkControls(page);
  await page.screenshot({ path: info.outputPath("collapsed-movement.png") });
  await cancel.click();
  await expect(cancel).toBeHidden();
  await expect(restore(page)).toBeFocused();
  expect(await camera()).toEqual(before);
  await restore(page).click();
  await expect(page.locator(".viewer-status")).toContainText("/ 1 selected");
  await collapse(page).click();
  expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest(".molstar-host"), point)).toBe(true);
  if (mobile) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  await restore(page).click();
  await expect(page.locator(".viewer-status")).toContainText("/ 0 selected");
  expect((await current(request, p.id)).revision).toBe(p.revision);
});
