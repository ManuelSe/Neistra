import { closeSelectionTools, openSelectionTools } from "./support/navigation";
import { currentSelection, readSavedSelection, restoreSavedSelection, saveCurrentSelection } from "./support/saved-selection-model";
import type { Project } from "../../apps/web/src/api/types";
import { resolve } from "node:path";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from "@playwright/test";

const FIXTURES = resolve("tests/fixtures/formats");

interface ProjectSummary {
  id: string;
  name: string;
}

interface ProjectEntry {
  id: string;
  name: string;
  source_format: string;
  atom_count: number;
}

interface ProjectRead extends ProjectSummary {
  entries: ProjectEntry[];
}

function uniqueName(testInfo: TestInfo): string {
  return `Synchronized selection ${testInfo.project.name} ${Date.now()}`;
}

async function createProject(
  request: APIRequestContext,
  name: string,
): Promise<ProjectSummary> {
  const response = await request.post("/api/v1/projects", { data: { name } });
  expect(response.status()).toBe(201);
  return (await response.json()) as ProjectSummary;
}

async function openProject(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "Projects" }).click();
  const dialog = page.getByRole("dialog", { name: "Projects" });
  await dialog
    .getByRole("button", {
      name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
    })
    .click();
}

async function importStructures(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Import structures" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Import structures" });
  await dialog.locator('input[type="file"]').setInputFiles([
    resolve(FIXTURES, "protein_models_altloc.pdb"),
    resolve(FIXTURES, "ethanol.mol"),
  ]);
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(page.locator(".viewer-status")).toContainText("2 visible / 2 loaded", {
    timeout: 20_000,
  });
}

async function expectSummary(
  page: Page,
  expected: { atoms: number; residues: number; chains: number; structures: number },
): Promise<void> {
  const tools = await openSelectionTools(page), summary = tools.getByLabel("Current selection summary");
  await expect(summary).toContainText(`Atoms${expected.atoms}`);
  await expect(summary).toContainText(`Residues${expected.residues}`);
  await expect(summary).toContainText(`Chains${expected.chains}`);
  await expect(summary).toContainText(`Structures${expected.structures}`);
  await closeSelectionTools(page);
}

async function pickVisibleStructure(page: Page): Promise<number> {
  const canvas = page.locator(".molstar-host canvas").first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  const offsets = [
    [0.5, 0.5],
    [0.45, 0.5],
    [0.55, 0.5],
    [0.5, 0.45],
    [0.5, 0.55],
    [0.4, 0.5],
    [0.6, 0.5],
    [0.5, 0.4],
    [0.5, 0.6],
  ];
  for (const [x, y] of offsets) {
    await canvas.click({
      position: { x: box!.width * x, y: box!.height * y },
    });
    const status = (await page.locator(".viewer-status").textContent()) ?? "";
    const match = status.match(/\/ (\d+) selected/);
    if (match && Number(match[1]) > 0) return Number(match[1]);
  }
  return 0;
}

test("keeps browser, sequence, inspector, viewer, and saved selection synchronized", async ({
  page,
  request,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium",
    "The full three-panel synchronized-selection workflow runs on desktop.",
  );

  const project = await createProject(request, uniqueName(testInfo));
  await page.goto("/");
  await openProject(page, project.name);
  await importStructures(page);
  // The installation view may point elsewhere; this picking fixture owns its framing.
  await page.getByRole("button", { name: "Fit all visible", exact: true }).click();

  const state = (await (
    await request.get(`/api/v1/projects/${project.id}`)
  ).json()) as ProjectRead;
  const protein = state.entries.find((entry) => entry.source_format === "pdb");
  const ligand = state.entries.find((entry) => entry.source_format === "mol");
  expect(protein).toBeDefined();
  expect(ligand).toBeDefined();
  const proteinRow = page.locator(`.entry-row[data-entry-id="${protein!.id}"]`);
  const ligandRow = page.locator(`.entry-row[data-entry-id="${ligand!.id}"]`);

  await proteinRow.locator(".entry-select").click();
  await expect(proteinRow.locator(".entry-select")).toHaveAttribute("aria-pressed", "true");
  await expectSummary(page, {
    atoms: protein!.atom_count,
    residues: 1,
    chains: 1,
    structures: 1,
  });
  await expect(page.locator(".viewer-status")).toContainText(
    `/ ${protein!.atom_count} selected`,
  );

  await ligandRow.locator(".entry-select").click({ modifiers: ["Control"] });
  await expect(ligandRow.locator(".entry-select")).toHaveAttribute("aria-pressed", "true");
  await expectSummary(page, {
    atoms: protein!.atom_count + ligand!.atom_count,
    residues: 2,
    chains: 2,
    structures: 2,
  });
  await page.waitForTimeout(500);
  await expectSummary(page, {
    atoms: protein!.atom_count + ligand!.atom_count,
    residues: 2,
    chains: 2,
    structures: 2,
  });
  await ligandRow.locator(".entry-select").click({ modifiers: ["Meta"] });
  await expect(ligandRow.locator(".entry-select")).toHaveAttribute("aria-pressed", "false");
  await expectSummary(page, {
    atoms: protein!.atom_count,
    residues: 1,
    chains: 1,
    structures: 1,
  });

  await expect(page.getByRole("region", { name: "Protein sequence viewer", exact: true })).toBeVisible();
  const residue = page.getByRole("button", { name: /GLY 10/ });
  await residue.click();
  await expect(residue).toHaveAttribute("aria-pressed", "true");
  await expect(proteinRow.locator(".entry-select")).toHaveAttribute("aria-pressed", "true");
  expect((await currentSelection(page, project.id)).source).toBe("sequence");

  const queryTools = await openSelectionTools(page);
  await queryTools.getByRole("group", { name: "Selection operation mode", exact: true }).getByRole("button", { name: "Replace", exact: true }).click();
  await queryTools.getByLabel("Select by").selectOption("element");
  await queryTools.getByLabel("Value").fill("O");
  await queryTools.getByRole("button", { name: "Apply query", exact: true }).click();
  await expect(queryTools.getByRole("status")).toHaveText("Selected 2 atoms.");
  await expectSummary(page, { atoms: 2, residues: 2, chains: 2, structures: 2 });
  const distanceTools = await openSelectionTools(page);
  await distanceTools.getByLabel("Within (Å)").fill("0");
  await distanceTools.getByRole("button", { name: "Run distance selection", exact: true }).click();
  await expect(distanceTools.getByRole("status")).toHaveText("Selected 2 atoms.");
  await expectSummary(page, { atoms: 2, residues: 2, chains: 2, structures: 2 });

  const pickTools = await openSelectionTools(page);
  await pickTools
    .getByRole("group", { name: "Viewer picking granularity", exact: true })
    .getByRole("button", { name: "Structure", exact: true })
    .click();
  await closeSelectionTools(page);
  const pickedAtoms = await pickVisibleStructure(page);
  expect(pickedAtoms).toBeGreaterThan(0);
  expect((await currentSelection(page, project.id)).source).toBe("viewer");
  const stableViewerStatus = await page.locator(".viewer-status").textContent();
  await page.waitForTimeout(400);
  await expect(page.locator(".viewer-status")).toHaveText(stableViewerStatus ?? "");

  const beforeRow = await currentSelection(page, project.id);
  await proteinRow.locator(".entry-name").click();
  expect(await currentSelection(page, project.id)).toEqual(beforeRow);
  await proteinRow.locator(".entry-select").click();
  const savedProject = await saveCurrentSelection(page, request, project.id, "Glycine site");
  expect((await readSavedSelection(request, project.id, "Glycine site")).atom_references).toHaveLength(protein!.atom_count);
  const duplicate = await request.post(`/api/v1/projects/${project.id}/selections`, { data: {
    expected_revision: savedProject.revision, name: "Glycine site", selection: await currentSelection(page, project.id),
  } });
  expect(duplicate.status()).toBe(422);
  expect(await duplicate.json()).toMatchObject({ detail: { code: "invalid_project_operation", message: 'A saved selection named "Glycine site" already exists' } });
  const afterDuplicate = await (await request.get(`/api/v1/projects/${project.id}`)).json() as Project;
  expect(afterDuplicate.saved_selections).toHaveLength(1); expect(afterDuplicate.revision).toBe(savedProject.revision);

  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("/ 0 selected", {
    timeout: 20_000,
  });
  const persisted = await readSavedSelection(request, project.id, "Glycine site");
  expect(persisted.atom_references).toHaveLength(protein!.atom_count);
  await restoreSavedSelection(page, project.id, persisted);
  await expect(page.locator(".viewer-status")).toContainText(
    `/ ${protein!.atom_count} selected`,
  );
  await expect(proteinRow.locator(".entry-select")).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("searchbox", { name: "Search entry names", exact: true }).fill("does-not-exist");
  await expect(page.getByText("No matching structures")).toBeVisible();
  await page.getByRole("searchbox", { name: "Search entry names", exact: true }).clear();

  await proteinRow.getByRole("button", { name: `Actions for ${protein!.name}` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const deleteDialog = page.getByRole("dialog", { name: "Delete structure" });
  await deleteDialog.getByRole("button", { name: "Delete" }).click();
  await expect(proteinRow).toBeHidden();
  await expect(page.locator(".viewer-status")).toContainText("/ 0 selected");
  const pruned = await readSavedSelection(request, project.id, "Glycine site");
  expect(pruned.atom_references).toHaveLength(0); expect(pruned.warnings).toHaveLength(1);
  expect(pruned.warnings[0].message).toMatch(/atom references were removed/i);
});
