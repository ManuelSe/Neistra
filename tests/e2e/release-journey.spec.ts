import { observeEngine } from "./support/interactions";
import { observe } from "./support/modeling";
import { openSelectionTools, closeSelectionTools, openMoreEditingTools } from "./support/navigation";
import { currentSelection } from "./support/saved-selection-model";
import { previewTransform, patchStructureProjection } from "../../apps/web/src/coordinates/transforms";
import type { CoordinateTransform, StructureProjection, Entry } from "../../apps/web/src/api/types";
import { resolve } from "node:path";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

const FIXTURES = resolve("tests/fixtures/formats");

interface ProjectEntry {
  id: string;
  name: string;
  original_filename: string;
  atom_count: number;
  viewer_settings: Entry["viewer_settings"];
}

interface ProjectRead {
  id: string;
  name: string;
  revision: number;
  checkpoint_revision: number;
  entries: ProjectEntry[];
  measurements: { name: string; kind: string; atom_references: { structure_id: string; atom_id: number }[] }[];
}

interface StructureRead {
  atoms: { id: number; element: string; coordinates: [number, number, number]; residue_id: number | null }[];
  bonds: { atom_1_id: number; atom_2_id: number; order: number | null }[];
  residues: { id: number; name: string }[];
}

async function currentProject(
  request: APIRequestContext,
  projectId: string,
): Promise<ProjectRead> {
  const response = await request.get(`/api/v1/projects/${projectId}`);
  expect(response.status()).toBe(200);
  return (await response.json()) as ProjectRead;
}

async function structure(
  request: APIRequestContext,
  projectId: string,
  entryId: string,
): Promise<StructureRead> {
  const response = await request.get(
    `/api/v1/projects/${projectId}/entries/${entryId}/structure`,
  );
  expect(response.status()).toBe(200);
  return ((await response.json()) as { structure: StructureRead }).structure;
}

async function selectAtomReferences(
  page: Page,
  references: { entryId: string; atomId: number }[],
): Promise<void> {
  await openSelectionTools(page);
  const mode = page.getByRole("group", { name: "Selection operation mode" });
  await mode.getByRole("button", { name: "Replace" }).click();
  await page.getByLabel("Select by").selectOption("atom_reference");
  for (let index = 0; index < references.length; index += 1) {
    if (index === 1) await mode.getByRole("button", { name: "Add" }).click();
    await page
      .getByLabel("Value")
      .fill(`${references[index].entryId}:${references[index].atomId}`);
    await page.getByRole("button", { name: "Apply query" }).click();
    await expect(page.getByRole("dialog", { name: "Selection tools", exact: true }).getByRole("status")).toHaveText(`Selected ${index + 1} ${index ? "atoms" : "atom"}.`);
    await expect(page.locator(".viewer-status")).toContainText(`/ ${index + 1} selected`);
  }
  await expect(page.getByLabel("Current selection summary")).toContainText(
    `Atoms${references.length}`,
  );
  await closeSelectionTools(page);
}

async function createMeasurement(
  page: Page,
  request: APIRequestContext,
  projectId: string,
  entryId: string,
  atomIds: number[],
  kind: "distance" | "angle" | "dihedral",
): Promise<void> {
  await selectAtomReferences(
    page,
    atomIds.map((atomId) => ({ entryId, atomId })),
  );
  await page.getByRole("button", { name: "Measurements", exact: true }).click();
  const tool = page.getByRole("dialog", { name: "Measurements", exact: true });
  await expect(tool).toBeVisible();
  await tool.getByRole("button", { name: kind === "dihedral" ? "Torsion" : kind === "angle" ? "Angle" : "Distance", exact: true }).click();
  await tool.getByRole("button", { name: "Use selection", exact: true }).click();
  if (atomIds.length > 2) {
    const order = tool.getByRole("region", { name: "Confirm measurement order", exact: true });
    await expect(order).toBeVisible();
    for (const [index, atomId] of atomIds.entries()) await order.getByLabel(new RegExp(`^Ordered target ${index + 1}`))
      .selectOption(JSON.stringify([entryId, atomId]));
    await order.getByRole("button", { name: "Use target order", exact: true }).click();
  }
  await tool.getByLabel("Measurement name", { exact: true }).fill(`Release ${kind}`);
  await expect(tool.getByRole("button", { name: "Save measurement", exact: true })).toBeEnabled();
  await tool.getByRole("button", { name: "Save measurement", exact: true }).click();
  await expect(tool.getByLabel("Measurement name", { exact: true })).toHaveValue("");
  await tool.getByRole("button", { name: /^Saved measurements/ }).click();
  await expect(tool.getByRole("button", { name: `Inspect measurement Release ${kind}`, exact: true })).toBeVisible();
  const stored = (await currentProject(request, projectId)).measurements.find(measurement => measurement.name === `Release ${kind}`);
  expect(stored?.atom_references).toEqual(atomIds.map(atom_id => ({ structure_id: entryId, atom_id })));
  await tool.getByRole("button", { name: "Close measurements", exact: true }).click();
  await expect(tool).toBeHidden();
}

async function expectNonblankCanvas(page: Page): Promise<void> {
  const canvas = page.locator(".molstar-host canvas").first();
  await expect(canvas).toBeVisible();
  const sum = await canvas.evaluate((element: HTMLCanvasElement) => {
    const context = element.getContext("webgl2") ?? element.getContext("webgl");
    if (!context) return 0;
    const pixel = new Uint8Array(4);
    let total = 0;
    for (let x = 2; x < 9; x += 2) {
      for (let y = 2; y < 9; y += 2) {
        context.readPixels(
          Math.floor((element.width * x) / 10),
          Math.floor((element.height * y) / 10),
          1,
          1,
          context.RGBA,
          context.UNSIGNED_BYTE,
          pixel,
        );
        total += pixel[0] + pixel[1] + pixel[2] + pixel[3];
      }
    }
    return total;
  });
  expect(sum).toBeGreaterThan(0);
}

async function dismissNotice(page: Page): Promise<void> {
  const dismiss = page.getByRole("button", { name: "Dismiss message" });
  if (await dismiss.isVisible()) await dismiss.click();
}

async function pickVisibleStructure(page: Page, projectId: string, ligand: StructureRead): Promise<void> {
  // The dock changes canvas height and Fit preserves the installation orientation.
  // Aim real Shift-clicks at projected atom centers, leaving the camera untouched.
  const canvas = page.locator(".molstar-host canvas").first();
  await observe(page);
  const positions = await page.evaluate(atoms => {
    const points = atoms.map(atom => window.editingPicks.point(atom.coordinates));
    window.editingPicks.dispose();
    return points;
  }, ligand.atoms);
  for (const position of positions) {
    await canvas.click({ modifiers: ["Shift"], position });
    await page.waitForTimeout(100);
    if ((await currentSelection(page, projectId)).source === "viewer") return;
  }
  throw new Error("The rendered molecular structure could not be picked.");
}

test("completes the MolWeave v0.1 definition-of-done journey", async ({
  page,
  request,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "The complete release journey is desktop-only.");
  test.setTimeout(240_000);
  page.setDefaultTimeout(12_000);
  const projectName = `MolWeave v0.1 release ${Date.now()}`;

  await observeEngine(page);
  await page.goto("/");
  await page.getByRole("main").getByRole("button", { name: "Create project" }).click();
  const createDialog = page.getByRole("dialog", { name: "Create project" });
  await createDialog.getByLabel("Name").fill(projectName);
  await createDialog.getByLabel("Description").fill("Definition-of-done project");
  await createDialog.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("main").getByRole("heading", { name: projectName })).toBeVisible();

  const projectsResponse = await request.get("/api/v1/projects");
  const project = ((await projectsResponse.json()) as ProjectRead[]).find(
    (item) => item.name === projectName,
  );
  expect(project).toBeDefined();

  await page.getByRole("button", { name: "Import structures" }).first().click();
  const importDialog = page.getByRole("dialog", { name: "Import structures" });
  await importDialog.locator('input[type="file"]').setInputFiles([
    resolve(FIXTURES, "protein_editing.pdb"),
    resolve(FIXTURES, "ethanol.mol"),
  ]);
  await importDialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(importDialog).toBeHidden({ timeout: 30_000 });
  await expect(page.locator(".viewer-status")).toContainText("2 visible / 2 loaded", {
    timeout: 45_000,
  });
  await page.getByRole("button", { name: "Fit all visible", exact: true }).click();
  await expectNonblankCanvas(page);

  let state = await currentProject(request, project!.id);
  const protein = state.entries.find((entry) => entry.original_filename === "protein_editing.pdb");
  const ligand = state.entries.find((entry) => entry.original_filename === "ethanol.mol");
  expect(protein).toBeDefined();
  expect(ligand).toBeDefined();

  await page.getByRole("button", { name: "Open viewer controls" }).click();
  await page.getByLabel("Controlled structure").selectOption(protein!.id);
  await page.getByLabel("Add representation").selectOption("surface");
  await expect(page.getByRole("dialog", { name: "Surfaces", exact: true })).toBeVisible();
  await page.getByRole("dialog", { name: "Surfaces", exact: true }).getByRole("button", { name: "Create entry surface", exact: true }).click();
  await expect(page.locator(".surface-object-row")).toHaveCount(1);
  await page.getByRole("button", { name: "Close surfaces" }).click();
  await expect(page.getByLabel(`Representation style for ${protein!.name}`)).toHaveCount(1);
  await page.getByLabel("Controlled structure").selectOption(ligand!.id);
  await page.getByLabel("Add representation").selectOption("space-filling");
  await expect(page.getByLabel(`Representation style for ${ligand!.name}`)).toHaveCount(2);
  await expectNonblankCanvas(page);
  state = await currentProject(request, project!.id);
  expect(state.entries.find((entry) => entry.id === protein!.id)?.viewer_settings.surface_objects)
    .toEqual(expect.arrayContaining([expect.objectContaining({ source: { kind: "entry" } })]));
  expect(state.entries.find((entry) => entry.id === ligand!.id)?.viewer_settings.representations)
    .toEqual(expect.arrayContaining([expect.objectContaining({ style: "space-filling" })]));
  await dismissNotice(page);
  await page.getByRole("button", { name: "Close viewer controls" }).click();

  const ligandRow = page.locator(`.entry-row[data-entry-id="${ligand!.id}"]`);
  await ligandRow.locator(".entry-select").click();
  await expect(ligandRow.locator(".entry-select")).toHaveAttribute("aria-pressed", "true");
  await selectAtomReferences(page, [{ entryId: protein!.id, atomId: 1 }]);
  await openSelectionTools(page);
  await page.getByRole("button", { name: "To residue", exact: true }).click();
  await expect(page.getByRole("button", { name: "To residue", exact: true })).toBeEnabled();
  await expect(page.getByRole("dialog", { name: "Selection tools", exact: true }).getByRole("status")).toHaveText(/^Selected [0-9]+ atoms?\.$/);
  await expect(page.getByLabel("Current selection summary")).toContainText("Residues1");
  await page.getByRole("button", { name: "To chain", exact: true }).click();
  await expect(page.getByRole("button", { name: "To chain", exact: true })).toBeEnabled();
  await expect(page.getByRole("dialog", { name: "Selection tools", exact: true }).getByRole("status")).toHaveText(/^Selected [0-9]+ atoms?\.$/);
  await expect(page.getByLabel("Current selection summary")).toContainText("Chains1");
  await page.getByRole("button", { name: "To structure", exact: true }).click();
  await expect(page.getByRole("button", { name: "To structure", exact: true })).toBeEnabled();
  await expect(page.getByRole("dialog", { name: "Selection tools", exact: true }).getByRole("status")).toHaveText(/^Selected [0-9]+ atoms?\.$/);
  await expect(page.getByLabel("Current selection summary")).toContainText("Structures1");
  await closeSelectionTools(page);

  await expect(page.getByRole("region", { name: "Protein sequence viewer", exact: true })).toBeVisible();
  await page.getByRole("button", { name: `ALA 1 · chain A in ${protein!.name}`, exact: true }).click();
  await openSelectionTools(page);
  expect((await currentSelection(page, project!.id)).source).toBe("sequence");
  await page
    .getByRole("group", { name: "Viewer picking granularity", exact: true })
    .getByRole("button", { name: "Structure", exact: true })
    .click();
  await closeSelectionTools(page);
  await page.getByRole("button", { name: "Collapse viewer tools", exact: true }).click();
  await pickVisibleStructure(page, project!.id, await structure(request, project!.id, ligand!.id));
  await page.getByRole("button", { name: "Restore viewer tools", exact: true }).click();
  expect((await currentSelection(page, project!.id)).source).toBe("viewer");

  await createMeasurement(page, request, project!.id, protein!.id, [1, 2], "distance");
  await createMeasurement(page, request, project!.id, protein!.id, [1, 2, 3], "angle");
  await createMeasurement(page, request, project!.id, protein!.id, [1, 2, 3, 4], "dihedral");
  state = await currentProject(request, project!.id);
  expect(state.measurements.map((measurement) => measurement.kind).sort()).toEqual([
    "angle",
    "dihedral",
    "distance",
  ]);

  const ligandBefore = await structure(request, project!.id, ligand!.id);
  // Retired numeric widgets retain their pure proposal and existing command boundary.
  const applyNumerical = async (scope: CoordinateTransform["scope"], x: number, z: number) => {
    const endpoint = `/api/v1/projects/${project!.id}/entries/${ligand!.id}`;
    const original = await (await request.get(`${endpoint}/structure`)).json() as StructureProjection;
    const retained = structuredClone(original);
    const before = await currentProject(request, project!.id);
    const originalBytes = await (await request.get(`${endpoint}/original`)).body();
    const command: CoordinateTransform = { entry_id: ligand!.id, scope, selection: await currentSelection(page, project!.id),
      translation: [x, 0, 0], rotation_degrees: [0, 0, z], pivot_mode: "structure_centroid", pivot: null };
    const patch = previewTransform(original.structure, command);
    let proposal: StructureProjection | null = patchStructureProjection(original, patch);
    const expected = structuredClone(proposal.structure);
    expect(original).toEqual(retained);
    expect(await (await request.get(`${endpoint}/structure`)).json()).toEqual(retained);
    proposal = null; expect(proposal).toBeNull();
    expect(await (await request.get(`${endpoint}/original`)).body()).toEqual(originalBytes);
    expect(await currentProject(request, project!.id)).toEqual(before);
    const response = await request.post(`${endpoint}/transform`, { data: { expected_revision: before.revision, ...command } });
    expect(response.status()).toBe(200);
    expect((await response.json() as ProjectRead).revision).toBe(before.revision + 1);
    expect(await (await request.get(`${endpoint}/original`)).body()).toEqual(originalBytes);
    const after = await structure(request, project!.id, ligand!.id);
    expect(after.atoms.map(atom => atom.id)).toEqual(expected.atoms.map(atom => atom.id));
    for (const [index, atom] of after.atoms.entries()) for (const axis of [0, 1, 2])
      expect(atom.coordinates[axis]).toBeCloseTo(expected.atoms[index].coordinates[axis], 8);
    await page.reload();
    await expect(page.locator(".viewer-status")).toContainText("2 visible / 2 loaded", { timeout: 45_000 });
  };
  await applyNumerical("structure", 1, 10);
  await expect.poll(async () => (await structure(request, project!.id, ligand!.id)).atoms[0].coordinates)
    .not.toEqual(ligandBefore.atoms[0].coordinates);
  await page.getByRole("button", { name: /Undo: Transform structure/ }).click();
  await expect.poll(async () => (await structure(request, project!.id, ligand!.id)).atoms[0].coordinates)
    .toEqual(ligandBefore.atoms[0].coordinates);
  await page.getByRole("button", { name: /Redo: Transform structure/ }).click();
  await selectAtomReferences(page, [{ entryId: ligand!.id, atomId: 1 }]);
  await applyNumerical("selection", 0.5, 15);

  await openMoreEditingTools(page, "Molecule");
  await page.getByRole("combobox", { name: "Ligand", exact: true }).selectOption(ligand!.id);
  await page.getByRole("spinbutton", { name: "X", exact: true }).fill("4");
  await page.getByRole("spinbutton", { name: "Y", exact: true }).fill("1");
  await page.getByRole("spinbutton", { name: "Z", exact: true }).fill("0");
  await page.getByRole("spinbutton", { name: "Charge", exact: true }).fill("0");
  const beforeAddition = await structure(request, project!.id, ligand!.id);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect.poll(async () => (await currentProject(request, project!.id)).entries.find((entry) => entry.id === ligand!.id)?.atom_count)
    .toBe(beforeAddition.atoms.length + 5);
  const afterAddition = await structure(request, project!.id, ligand!.id);
  const previousIds = new Set(beforeAddition.atoms.map(atom => atom.id));
  expect(afterAddition.atoms.filter(atom => previousIds.has(atom.id))).toEqual(beforeAddition.atoms);
  const createdAtoms = afterAddition.atoms.filter(atom => !previousIds.has(atom.id));
  expect(createdAtoms.map(atom => atom.element).sort()).toEqual(["C", "H", "H", "H", "H"]);
  const addedCarbon = createdAtoms.find(atom => atom.element === "C")!;
  expect(addedCarbon.coordinates).toEqual([4, 1, 0]);
  const addedHydrogens = createdAtoms.filter(atom => atom.element === "H").map(atom => atom.id).sort();
  const addedBonds = afterAddition.bonds.filter(bond =>
    [bond.atom_1_id, bond.atom_2_id].includes(addedCarbon.id));
  expect(addedBonds.map(bond => bond.atom_1_id === addedCarbon.id ? bond.atom_2_id : bond.atom_1_id).sort())
    .toEqual(addedHydrogens);
  expect(addedBonds.every(bond => bond.order === 1)).toBe(true);
  await expect(page.locator(".viewer-error")).toBeHidden({ timeout: 30_000 });

  const editor = page.getByRole("dialog", { name: "Edit molecule", exact: true });
  await editor.getByRole("button", { name: "Close molecular editor", exact: true }).click();
  const proteinBeforeMutation = await structure(request, project!.id, protein!.id);
  expect(proteinBeforeMutation.residues.find((residue) => residue.id === 1)?.name).toBe("ALA");
  const residueAtoms = proteinBeforeMutation.atoms.filter((atom) => atom.residue_id === 1);
  expect(residueAtoms.length).toBeGreaterThan(0);
  await selectAtomReferences(page, residueAtoms.map((atom) => ({ entryId: protein!.id, atomId: atom.id })));
  await page.getByRole("button", { name: "Edit molecule", exact: true }).click();
  await editor.getByRole("button", { name: "Residues", exact: true }).click();
  await editor.getByRole("button", { name: "Mutate residue to ARG", exact: true }).click();
  await expect.poll(async () => (await structure(request, project!.id, protein!.id)).residues.find((residue) => residue.id === 1)?.name)
    .toBe("ARG");
  const mutationWarnings = editor.locator("details.edit-scientific-note").filter({ hasText: "chemistry warnings" });
  await mutationWarnings.locator("summary").click();
  await expect(mutationWarnings).toContainText("not searched across rotamers");
  await expect(page.locator(".viewer-error")).toBeHidden({ timeout: 30_000 });
  await page.getByRole("button", { name: /Undo: Mutate selected residue to ARG/ }).click();
  await expect.poll(async () => (await structure(request, project!.id, protein!.id)).residues.find((residue) => residue.id === 1)?.name)
    .toBe("ALA");
  await page.getByRole("button", { name: /Redo: Mutate selected residue to ARG/ }).click();
  await expect.poll(async () => (await structure(request, project!.id, protein!.id)).residues.find((residue) => residue.id === 1)?.name)
    .toBe("ARG");

  await dismissNotice(page);
  await page.getByRole("button", { name: "Save checkpoint" }).click();
  await expect(page.locator(".notice[role='status']")).toContainText("Checkpoint saved");
  await page.reload();
  await expect(page.getByRole("button", { name: projectName, exact: true })).toBeVisible();
  await expect(page.locator(".viewer-status")).toContainText("2 visible / 2 loaded", { timeout: 45_000 });

  await page.locator(`.entry-row[data-entry-id="${ligand!.id}"] .entry-select`).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const exportDialog = page.getByRole("dialog", { name: "Export" });
  await exportDialog.getByRole("button", { name: "Selected 1" }).click();
  await exportDialog.getByLabel("Format").selectOption("sdf");
  await exportDialog.getByRole("button", { name: "Generate" }).click();
  const acknowledgement = exportDialog.getByText(/I understand that this format/);
  const download = exportDialog.getByRole("link", { name: "Download" });
  await expect(acknowledgement.or(download)).toBeVisible({ timeout: 20_000 });
  if (await acknowledgement.isVisible()) {
    await acknowledgement.click();
    await exportDialog.getByRole("button", { name: "Generate anyway" }).click();
  }
  await expect(download).toBeVisible({ timeout: 20_000 });
  const downloadPromise = page.waitForEvent("download");
  await download.click();
  expect((await downloadPromise).suggestedFilename()).toMatch(/\.sdf$/);
  await exportDialog.getByRole("button", { name: "Close", exact: true }).click();

  await dismissNotice(page);
  await page.getByRole("button", { name: "Jobs", exact: true }).click();
  let jobDialog = page.getByRole("dialog", { name: "Run job" });
  await jobDialog.getByLabel(new RegExp(`^${ligand!.name}`)).first().check();
  await jobDialog.getByLabel("Steps").fill("2");
  await jobDialog.getByLabel("Delay per step (ms)").fill("20");
  await jobDialog.getByRole("button", { name: "Queue job" }).click();
  const jobDetails = page.locator(".job-detail-pane");
  await expect(jobDetails.locator(".job-status.completed")).toBeVisible({ timeout: 20_000 });
  await jobDetails.getByRole("tab", { name: /Results/ }).click();
  await jobDetails.getByRole("button", { name: "Import" }).click();
  await expect(page.locator(".notice[role='status']")).toContainText("Job result imported");
  await expect(page.locator(".viewer-status")).toContainText("3 visible / 3 loaded", { timeout: 30_000 });

  await page.locator(".jobs-toolbar").getByRole("button", { name: "New" }).click();
  jobDialog = page.getByRole("dialog", { name: "Run job" });
  await jobDialog.getByLabel(new RegExp(`^${ligand!.name}`)).first().check();
  await jobDialog.getByLabel("Steps").fill("100");
  await jobDialog.getByLabel("Delay per step (ms)").fill("5000");
  await jobDialog.getByRole("button", { name: "Queue job" }).click();
  await jobDetails.getByRole("tab", { name: "Overview" }).click();
  await expect(jobDetails.locator(".job-status.running")).toBeVisible({ timeout: 10_000 });
  await jobDetails.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("dialog", { name: "Cancel job" }).getByRole("button", { name: "Cancel job" }).click();
  await expect(jobDetails.locator(".job-status.cancelled")).toBeVisible({ timeout: 15_000 });

  await dismissNotice(page);
  await page.getByRole("button", { name: "Save checkpoint" }).click();
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp(`^${projectName}`) }).click();
  await expect(page.getByRole("button", { name: projectName, exact: true })).toBeVisible();
  state = await currentProject(request, project!.id);
  expect(state.checkpoint_revision).toBe(state.revision);
  await expect(page.getByRole("button", { name: /docking|PDBQT|rotamer/i })).toHaveCount(0);
});
