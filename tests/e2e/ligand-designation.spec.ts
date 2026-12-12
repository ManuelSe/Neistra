import { openLigandInformation } from "./support/navigation";
import { expect, test, type Page } from "@playwright/test";
import type { Project, StructureProjection } from "../../apps/web/src/api/types";
import type { observeEditPicks } from "../../apps/web/src/test/molecularEditHarness";
import type * as SelectionStoreModule from "../../apps/web/src/store/selection";
import { prepare } from "./support/interactions";
import { observe } from "./support/modeling";

declare global { interface Window { editingPicks: Awaited<ReturnType<typeof observeEditPicks>> } }

const selection = (page: Page) => page.evaluate(async () => {
  const path = "/src/store/selection.ts";
  return (await import(/* @vite-ignore */ path) as typeof SelectionStoreModule).useSelectionStore.getState().selection;
});

for (const theme of ["light", "dark"] as const) test(`chooses exact repeated ligand instances without changing selection or molecular data (${theme})`, async ({ page, request }, info) => {
  test.setTimeout(120_000);
  let project = await prepare(page, request, [{ name: "repeated.smi", mimeType: "chemical/x-daylight-smiles",
    buffer: Buffer.from("CCO.CCO repeated\n") }], "Exact ligand occurrences");
  const entry = project.entries[0];
  const path = `/api/v1/projects/${project.id}`;
  const read = async () => (await (await request.get(path)).json()) as Project;
  expect(entry.ligand_designation.status).toBe("selection_required");
  const original = await (await request.get(`${path}/entries/${entry.id}/original`)).body();
  const structure = (await (await request.get(`${path}/entries/${entry.id}/structure`)).json() as StructureProjection).structure;
  const themeButton = page.getByRole("button", { name: `Use ${theme} theme`, exact: true });
  if (await themeButton.count()) await themeButton.click();
  await observe(page);
  const camera = await page.evaluate(() => window.editingPicks.camera());
  const initialSelection = await selection(page);
  await openLigandInformation(page);
  const controls = page.getByRole("region", { name: "Ligand of interest", exact: true });
  await controls.getByRole("combobox", { name: "Entry", exact: true }).selectOption(entry.id);
  await expect(controls).toContainText("Choose a ligand");
  const initial = await read();
  await controls.getByRole("button", { name: "Choose", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Choose ligand of interest", exact: true });
  const radios = dialog.getByRole("radio");
  await expect(radios).toHaveCount(2);
  await expect(dialog.getByText("2 matching representations in this entry", { exact: true })).toHaveCount(2);
  expect(await radios.nth(0).getAttribute("aria-label")).not.toBe(await radios.nth(1).getAttribute("aria-label"));
  await expect(dialog.getByRole("button", { name: "Use ligand", exact: true })).toBeDisabled();
  await radios.nth(0).focus();
  await page.keyboard.press("Space");
  await expect(radios.nth(0)).toBeChecked();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await read()).toEqual(initial);
  expect(await selection(page)).toEqual(initialSelection);

  await controls.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(radios).toHaveCount(2);
  await expect(dialog.locator(".ligand-candidate-depiction img")).toHaveCount(2);
  await expect.poll(() => dialog.locator(".ligand-candidate-depiction img").evaluateAll(images =>
    images.every(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await radios.nth(1).check();
  await dialog.getByRole("button", { name: "Use ligand", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await read()).entries[0].ligand_designation.status).toBe("resolved");
  project = await read();
  const chosen = project.entries[0].ligand_designation;
  expect(chosen.origin).toBe("manual");
  expect(chosen.atom_ids.length).toBeGreaterThan(1);
  expect(chosen.atom_ids.length).toBeLessThan(entry.atom_count);
  expect(chosen.source_artifact_id).toBe(entry.current_artifact_id);
  await controls.getByRole("button", { name: "Clear", exact: true }).click();
  await expect.poll(async () => (await read()).entries[0].ligand_designation.status).toBe("cleared");
  if (info.project.name === "mobile-chromium") await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Undo:/ }).click();
  await expect.poll(async () => (await read()).entries[0].ligand_designation).toEqual(chosen);
  await page.getByRole("button", { name: /^Redo:/ }).click();
  await expect.poll(async () => (await read()).entries[0].ligand_designation.status).toBe("cleared");
  expect(await selection(page)).toEqual(initialSelection);
  expect(await page.evaluate(() => window.editingPicks.camera())).toEqual(camera);
  expect((await read()).entries[0].visible).toBe(entry.visible);
  expect((await read()).entries[0].current_artifact_id).toBe(entry.current_artifact_id);
  expect(await (await request.get(`${path}/entries/${entry.id}/original`)).body()).toEqual(original);
  expect((await (await request.get(`${path}/entries/${entry.id}/structure`)).json() as StructureProjection).structure).toEqual(structure);
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded", { timeout: 30_000 });
  await expect.poll(async () => (await read()).entries[0].ligand_designation.status).toBe("cleared");
  expect((await read()).revision).toBe(project.revision + 3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath(`ligand-designation-${theme}.png`) });
});

test("chooses prepared 3TDA ligands with a source-backed reference drawing and Show all", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const project = await prepare(page, request, ["tests/fixtures/hydrogens/3tda-prepared.pdb"], "Prepared 3TDA");
  const entry = project.entries[0];
  const root = `/api/v1/projects/${project.id}`;
  const url = `${root}/entries/${entry.id}`;
  const before = (await (await request.get(`${url}/structure`)).json() as StructureProjection).structure;
  const beforeOriginal = await (await request.get(`${url}/original`)).body();

  await openLigandInformation(page);
  const controls = page.getByRole("region", { name: "Ligand of interest", exact: true });
  await controls.getByRole("combobox", { name: "Entry", exact: true }).selectOption(entry.id);
  await controls.getByRole("button", { name: "Choose", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Choose ligand of interest" });
  const pn0 = dialog.getByRole("radio", { name: /PN0 503/ });
  const showAll = dialog.getByRole("checkbox", { name: "Show all", exact: true });
  const use = dialog.getByRole("button", { name: "Use ligand", exact: true });
  await expect(pn0).toBeEnabled();
  await expect(dialog.getByRole("radio", { name: /HEM 800/ })).toBeVisible();
  await expect(dialog.getByRole("radio", { name: /ZN 600|HOH/i })).toHaveCount(0);
  const attribution = dialog.getByText(/PN0 reference.*wwPDB CCD/i);
  await expect(attribution).toBeInViewport();
  const drawing = dialog.getByRole("img", { name: /PN0 503/ });
  await expect(drawing).toBeInViewport();
  await expect.poll(() => drawing.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await page.screenshot({ path: info.outputPath("prepared-ligand-likely.png") });

  await pn0.check();
  await use.click();
  await expect(dialog).toBeHidden();
  const saved = (await (await request.get(root)).json() as Project).entries[0].ligand_designation;
  const sourceN2 = before.atoms.find(atom => atom.source_index === 7470)!;
  const sourceFe = before.atoms.find(atom => atom.source_index === 7417)!;
  expect(saved.atom_ids).toContain(sourceN2.id);
  expect(saved.atom_ids).not.toContain(sourceFe.id);
  expect(before.bonds.some(bond => [bond.atom_1_id, bond.atom_2_id].includes(sourceN2.id)
    && [bond.atom_1_id, bond.atom_2_id].includes(sourceFe.id))).toBe(true);

  await controls.getByRole("button", { name: "Change", exact: true }).click();
  await showAll.focus();
  await page.keyboard.press("Space");
  await expect(showAll).toBeFocused();
  const water = dialog.getByRole("radio", { name: /HOH/i }).first();
  await expect(water).toBeEnabled();
  await expect(dialog.getByRole("radio", { name: /ZN 600/i })).toBeVisible();
  await page.screenshot({ path: info.outputPath("prepared-ligand-show-all.png") });
  await water.check();
  await use.click();
  await expect(dialog).toBeHidden();
  await controls.getByRole("button", { name: "Change", exact: true }).click();
  await expect(showAll).not.toBeChecked();
  const currentWater = dialog.locator(".ligand-candidate-card").filter({ hasText: /Current designation/ });
  await expect(currentWater).toContainText(/HOH/i);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(controls.getByRole("button", { name: "Change", exact: true })).toBeFocused();
  const snapshot = (await (await request.get(root)).json() as Project).entries[0].ligand_designation;
  expect(snapshot.status).toBe("resolved");
  expect(snapshot.atom_ids).not.toEqual(saved.atom_ids);
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded", { timeout: 30_000 });
  expect((await (await request.get(root)).json() as Project).entries[0].ligand_designation).toEqual(snapshot);
  expect(await (await request.get(`${url}/original`)).body()).toEqual(beforeOriginal);
  expect((await (await request.get(`${url}/structure`)).json() as StructureProjection).structure).toEqual(before);
});
