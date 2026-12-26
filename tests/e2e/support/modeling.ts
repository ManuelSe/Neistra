import { closeSelectionTools, openSelectionTools } from "./navigation";
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { Project } from "../../../apps/web/src/api/types";

/** One visible readiness row followed by one 44px action row, including warnings. */
export async function expectCompactInspection(panel: Locator) {
  await expect(panel.getByRole("status")).toContainText(/^Ready/);
  const bounds = await panel.evaluate(node => {
    const strip = node.querySelector(".edit-placement-inspection")!;
    const status = strip.querySelector<HTMLElement>('[role="status"]')!, style = getComputedStyle(node), statusStyle = getComputedStyle(status);
    const actions = [...strip.querySelectorAll("button")];
    const maximum = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth)
      + status.getBoundingClientRect().height + parseFloat(statusStyle.marginTop) + parseFloat(statusStyle.marginBottom)
      + parseFloat(getComputedStyle(strip).rowGap) + Math.max(...actions.map(action => action.getBoundingClientRect().height));
    return { actual: node.getBoundingClientRect().height, maximum };
  });
  expect(bounds.actual).toBeLessThanOrEqual(bounds.maximum + 1);
}

export async function selectPair(page: Page, entry: string, ids: number[], _mobile: boolean) {
  const tools = await openSelectionTools(page);
  await tools.getByRole("combobox", { name: "Select by", exact: true }).selectOption("atom_reference");
  const mode = tools.getByRole("group", { name: "Selection operation mode", exact: true });
  await mode.getByRole("button", { name: "Replace", exact: true }).click();
  for (const [index, id] of ids.entries()) {
    if (index) await mode.getByRole("button", { name: "Add", exact: true }).click();
    await tools.getByRole("textbox", { name: "Value", exact: true }).fill(`${entry}:${id}`);
    await tools.getByRole("button", { name: "Apply query", exact: true }).click();
    await expect(tools.getByRole("status")).toHaveText(`Selected ${index + 1} ${index === 0 ? "atom" : "atoms"}.`);
    await expect(page.locator(".viewer-status")).toContainText(`/ ${index + 1} selected`);
  }
  await closeSelectionTools(page);
}

export async function bonds(page: Page, entry: string) {
  return page.evaluate(async id => {
    const path = "/src/test/modelingHarness.ts";
    const { displayedBonds } = await import(/* @vite-ignore */ path);
    return displayedBonds(window.interactionEngines.at(-1)!, id);
  }, entry);
}

export async function observe(page: Page) {
  await expect.poll(() => page.evaluate(() => window.interactionEngines?.length ?? 0)).toBeGreaterThan(0);
  await page.evaluate(async () => {
    const path = "/src/test/molecularEditHarness.ts";
    const { observeEditPicks } = await import(/* @vite-ignore */ path);
    window.editingPicks = await observeEditPicks(window.interactionEngines.at(-1)!);
    await window.editingPicks.settled();
  });
}


// Fit preserves installation orientation. Use a known face-on view for the
// authored planar fixtures before recording camera and selection invariants.
export async function framePlanarResidues(page: Page, minimumWidth = 0) {
  await page.evaluate(width => {
    // Orthographic horizontal span scales with the actual docked canvas aspect.
    const canvas = document.querySelector<HTMLCanvasElement>(".molstar-host canvas")!;
    const distance = Math.max(48, width * canvas.clientHeight / (2 * Math.tan(Math.PI / 8) * canvas.clientWidth));
    window.interactionEngines.at(-1)!.setSessionCamera({ mode: "orthographic", fov: Math.PI / 4,
      position: [0, 0, distance], target: [0, 0, 0], up: [0, 1, 0], radius: 20 });
  }, minimumWidth);
  await page.evaluate(() => window.editingPicks.settled());
}

export async function previewState(page: Page) {
  return page.evaluate(async () => {
    const path = "/src/test/modelingHarness.ts";
    const { inspectModelPreview } = await import(/* @vite-ignore */ path);
    return inspectModelPreview(window.interactionEngines.at(-1)!);
  });
}

export async function newEmptyProject(page: Page, request: APIRequestContext) {
  const project = await (await request.post("/api/v1/projects", { data: { name: `Molecule from scratch ${Date.now()}` } })).json() as Project;
  await page.route("**/src/viewer/MolstarEngine.ts*", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${await response.text()}\nconst buildingMount = MolstarEngine.prototype.mount;\nMolstarEngine.prototype.mount = async function(target) { await buildingMount.call(this,target); (window.interactionEngines ??= []).push(this); };` });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp(`^${project.name}`) }).click();
  return project;
}

