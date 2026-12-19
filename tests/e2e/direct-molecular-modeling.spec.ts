import { selectPair, bonds, observe, previewState, newEmptyProject } from "./support/modeling";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Project, StructureProjection } from "../../apps/web/src/api/types";
import { frameFixture, prepare } from "./support/interactions";

test("breaks an aromatic bond and keeps the incomplete draft visible and pickable", async ({ page, request }, info) => {
  test.setTimeout(120000);
  const imported = await request.post("/api/v1/projects/import-archive", { multipart: {
    operation_id: `direct-aromatic-${Date.now()}`,
    file: { name: "paracetamol.molweave.zip", mimeType: "application/vnd.molweave.project+zip", buffer: await readFile("tests/fixtures/modeling/paracetamol-orphan-h.molweave.zip") },
  } });
  expect(imported.status()).toBe(201);
  let project = (await imported.json()).project as Project;
  project = await (await request.patch(`/api/v1/projects/${project.id}`, { data: {
    expected_revision: project.revision, name: `Aromatic draft ${info.project.name} ${Date.now()}`,
  } })).json() as Project;
  await page.route("**/src/viewer/MolstarEngine.ts*", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${await response.text()}\nconst modelMount = MolstarEngine.prototype.mount;\nMolstarEngine.prototype.mount = async function(target) { await modelMount.call(this,target); (window.interactionEngines ??= []).push(this); };` });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp(`^${project.name}`) }).click();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded", { timeout: 30000 });
  const entry = project.entries[0];
  const path = `/api/v1/projects/${project.id}/entries/${entry.id}/structure`;
  const before = (await (await request.get(path)).json() as StructureProjection).structure;
  const bond = before.bonds.find(b => b.aromatic)!;
  const pair = [bond.atom_1_id, bond.atom_2_id].sort((a, b) => a - b);
  await observe(page);
  expect(await bonds(page, entry.id)).toContainEqual(pair);
  await selectPair(page, entry.id, pair, info.project.name === "mobile-chromium");
  await page.getByRole("button", { name: "Edit molecule", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Edit molecule", exact: true });
  await panel.getByRole("button", { name: "Bonds", exact: true }).click();
  await panel.getByRole("button", { name: "Break bond", exact: true }).click();
  await expect.poll(async () => (await (await request.get(path)).json() as StructureProjection).structure.bonds.some(b => b.id === bond.id)).toBe(false);
  await expect.poll(async () => await bonds(page, entry.id)).not.toContainEqual(pair);
  const after = (await (await request.get(path)).json() as StructureProjection).structure;
  expect(after.atoms).toEqual(before.atoms);
  expect(after.bonds).toEqual(before.bonds.filter(b => b.id !== bond.id));
  await panel.getByRole("button", { name: "Close molecular editor" }).click();
  await frameFixture(page);
  await observe(page);
  const atom = before.atoms.find(a => a.element === "O")!;
  const point = await page.evaluate(async ({ coordinates, reference }) => {
    const module = "/src/test/selectionGestureHarness.ts";
    const { atomPickPixel, settleSelectionScene } = await import(/* @vite-ignore */ module);
    const engine = window.interactionEngines.at(-1)!;
    await settleSelectionScene(engine, reference);
    return atomPickPixel(engine, window.editingPicks.point(coordinates), reference);
  }, { coordinates: atom.coordinates, reference: { structure_id: entry.id, atom_id: atom.id } });
  const canvas = page.locator(".molstar-host canvas").first();
  expect(await canvas.evaluate((canvas, point) => {
    const box = canvas.getBoundingClientRect();
    return document.elementFromPoint(box.left + point.x, box.top + point.y) === canvas;
  }, point)).toBe(true);
  if (info.project.name === "mobile-chromium") await canvas.tap({ position: point });
  else await canvas.click({ position: point });
  await expect.poll(() => page.evaluate(() => window.editingPicks.events.flatMap(e => e.selection?.atoms ?? []).map(a => a.atom_id))).toContain(atom.id);
  await page.screenshot({ path: info.outputPath("incomplete-aromatic-draft.png") });
});

test("deletes an imported canonical protein bond durably with exact Undo and Redo", async ({ page, request }, info) => {
  test.setTimeout(120000);
  const project = await prepare(page, request, ["tests/fixtures/formats/protein_editing.pdb"], "Inferred bond draft");
  const entry = project.entries[0];
  const path = `/api/v1/projects/${project.id}/entries/${entry.id}/structure`;
  const before = (await (await request.get(path)).json() as StructureProjection).structure;
  await observe(page);
  const bond = before.bonds.find(bond => bond.inferred)!;
  expect(bond).toBeDefined();
  const pair = [bond.atom_1_id, bond.atom_2_id].sort((a, b) => a - b);
  expect(await bonds(page, entry.id)).toContainEqual(pair);
  await selectPair(page, entry.id, pair, info.project.name === "mobile-chromium");
  await page.getByRole("button", { name: "Edit molecule", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Edit molecule", exact: true });
  await panel.getByRole("button", { name: "Bonds", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Break bond", exact: true })).toBeEnabled();
  await panel.getByRole("button", { name: "Break bond", exact: true }).click();
  await expect.poll(async () => await bonds(page, entry.id)).not.toContainEqual(pair);
  const after = (await (await request.get(path)).json() as StructureProjection).structure;
  expect(pair).toEqual([1, 2]);
  expect(after.atoms.slice(0, before.atoms.length)).toEqual(before.atoms);
  const retained = before.bonds.filter(item => item.id !== bond.id);
  expect(after.bonds.slice(0, retained.length)).toEqual(retained);
  // Cutting N–CA leaves NH3, CAH2 and the adjacent CBH3 in this ALA fixture.
  const added = after.atoms.slice(before.atoms.length);
  expect(added).toHaveLength(8);
  expect(added.every(atom => atom.element === "H" && atom.residue_id === 1)).toBe(true);
  expect(after.bonds.slice(retained.length).map(edge =>
    [edge.atom_1_id, edge.atom_2_id, edge.order])).toEqual(
    [1, 1, 1, 2, 2, 5, 5, 5].map((parent, i) => [parent, added[i].id, 1]));
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded", { timeout: 30000 });
  await observe(page);
  expect(await bonds(page, entry.id)).not.toContainEqual(pair);
  await page.getByRole("button", { name: /^Undo:/ }).click();
  await expect.poll(async () => await bonds(page, entry.id)).toContainEqual(pair);
  expect((await (await request.get(path)).json() as StructureProjection).structure).toEqual(before);
  await page.getByRole("button", { name: /^Redo:/ }).click();
  await expect.poll(async () => await bonds(page, entry.id)).not.toContainEqual(pair);
  expect((await (await request.get(path)).json() as StructureProjection).structure).toEqual(after);
  await page.screenshot({ path: info.outputPath("canonical-bond-removal-redo.png") });
});

test("creates a molecule, previews/cancels without mutation, applies and rebuilds the last atom", async ({ page, request }, info) => {
  test.setTimeout(150000);
  const initial = await newEmptyProject(page, request);
  await page.locator(".project-stage").getByRole("button", { name: "New molecule", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New molecule", exact: true });
  await expect(dialog.getByLabel("First element", { exact: true })).toHaveValue("C");
  await expect(dialog.getByLabel("First formal charge", { exact: true })).toHaveValue("0");
  await dialog.getByRole("button", { name: "Create molecule", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded / 1 selected", { timeout: 30000 });
  const panel = page.getByRole("dialog", { name: "Edit molecule", exact: true });
  await expect(panel).toBeVisible();
  await observe(page);
  const project = await (await request.get(`/api/v1/projects/${initial.id}`)).json() as Project;
  expect(project.revision).toBe(initial.revision + 1);
  const entry = project.entries[0];
  expect(entry.original_artifact_id).toBeNull();
  const path = `/api/v1/projects/${project.id}/entries/${entry.id}/structure`;
  const first = (await (await request.get(path)).json() as StructureProjection).structure;
  expect(first.atoms).toHaveLength(1);
  expect(first.atoms[0].coordinates).toEqual([0, 0, 0]);
  const baseline = await previewState(page);
  await expect(panel.getByLabel("Complete hydrogens when possible", { exact: true })).toHaveCount(0);
  await panel.getByText("Add atom", { exact: true }).click();
  await panel.getByRole("button", { name: "Preview atom", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Apply placement", exact: true })).toBeEnabled();
  let ghost = await previewState(page);
  expect(ghost.preview!.atoms).toHaveLength(7);
  await expect.poll(async () => (await previewState(page)).representations).toBeGreaterThan(baseline.representations);
  ghost = await previewState(page);
  expect(ghost.objects.length).toBeGreaterThan(0);
  expect(ghost.objects.every(object => !object.pickable && object.drawCount > 0)).toBe(true);
  expect(ghost.canonicalAtoms).toEqual(baseline.canonicalAtoms);
  const point = ghost.preview!.atoms[0].coordinates;
  await panel.getByRole("button", { name: "Next direction", exact: true }).click();
  await expect.poll(async () => (await previewState(page)).preview?.atoms[0].coordinates).not.toEqual(point);
  expect((await (await request.get(`/api/v1/projects/${project.id}`)).json()).revision).toBe(project.revision);
  expect((await (await request.get(path)).json() as StructureProjection).structure).toEqual(first);
  await panel.getByRole("button", { name: "Cancel placement", exact: true }).click();
  await expect.poll(async () => (await previewState(page)).preview).toBeNull();
  await expect.poll(async () => (await previewState(page)).representations).toBe(baseline.representations);
  await panel.getByRole("button", { name: "Preview atom", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Apply placement", exact: true })).toBeEnabled();
  ghost = await previewState(page);
  await page.screenshot({ path: info.outputPath("new-molecule-placement-preview.png") });
  await panel.getByRole("button", { name: "Apply placement", exact: true }).click();
  await expect.poll(async () => (await (await request.get(path)).json() as StructureProjection).structure.atoms.filter(a => a.element !== "H").length).toBe(2);
  const after = (await (await request.get(path)).json() as StructureProjection).structure;
  expect(after.atoms[0]).toEqual(first.atoms[0]);
  expect(after.atoms[1].coordinates).toEqual(ghost.preview!.atoms[0].coordinates);
  expect(after.atoms.filter(a => a.element === "H")).toHaveLength(6);
  await expect.poll(async () => (await previewState(page)).preview).toBeNull();
  await panel.getByRole("button", { name: "Delete selected atoms", exact: true }).click();
  await expect.poll(async () => (await (await request.get(path)).json() as StructureProjection).structure.atoms.length).toBe(5);
  await panel.getByRole("button", { name: "Close molecular editor", exact: true }).click();
  await selectPair(page, entry.id, [1], info.project.name === "mobile-chromium");
  await page.getByRole("button", { name: "Edit molecule", exact: true }).click();
  await panel.getByRole("button", { name: "Delete selected atoms", exact: true }).click();
  await expect.poll(async () => (await (await request.get(path)).json() as StructureProjection).structure.atoms.length).toBe(0);
  await expect(panel.getByRole("combobox", { name: "Target entry", exact: true })).toHaveValue(entry.id);
  const add = panel.getByText("Add atom", { exact: true });
  if (!(await add.evaluate(node => node.closest("details")!.open))) await add.click();
  await panel.getByRole("button", { name: "Preview atom", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Apply placement", exact: true })).toBeEnabled();
  await panel.getByRole("button", { name: "Apply placement", exact: true }).click();
  await expect.poll(async () => (await (await request.get(path)).json() as StructureProjection).structure.atoms.length).toBe(5);
  const rebuilt = (await (await request.get(path)).json() as StructureProjection).structure.atoms[0];
  expect(rebuilt.id).toBeGreaterThan(2);
  expect(rebuilt.coordinates).toEqual([0, 0, 0]);
  await page.screenshot({ path: info.outputPath("empty-entry-rebuilt.png") });
  await panel.getByRole("button", { name: "Fragments", exact: true }).click();
  await panel.getByRole("button", { name: "Attach Methyl", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Apply placement", exact: true })).toBeEnabled();
  await panel.getByRole("button", { name: "Apply placement", exact: true }).click();
  await expect.poll(async () => (await (await request.get(path)).json() as StructureProjection).structure.atoms.length).toBe(8);

});

test("attaches directly with unknown chemistry and saves an edit when automatic maintenance cannot run", async ({ page, request }, info) => {
  test.setTimeout(150000);
  const initial = await prepare(page, request, ["tests/fixtures/formats/water.xyz"], "Unknown chemistry building");
  const entry = initial.entries[0];
  const path = `/api/v1/projects/${initial.id}/entries/${entry.id}/structure`;
  // Unsupplied O-H orders now resolve automatically. Pin an unknown order
  // so this case still exercises the protected-H draft and both placements.
  const pin = await request.post(`/api/v1/projects/${initial.id}/entries/${entry.id}/model-edits`, { data: {
    expected_revision: initial.revision, expected_artifact_id: entry.current_artifact_id,
    selection: { schema_version: 1, atoms: [1, 2].map(atom_id => ({ structure_id: entry.id, atom_id })),
      granularity: "atom", source: "inspector" },
    action: { operation: "bond.set", order: null },
  } });
  expect(pin.ok()).toBe(true);
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded", { timeout: 30000 });
  await observe(page);
  const before = (await (await request.get(path)).json() as StructureProjection).structure;
  expect(before.atoms[0].formal_charge).toBeNull();
  await selectPair(page, entry.id, [before.atoms[0].id], info.project.name === "mobile-chromium");
  await page.getByRole("button", { name: "Edit molecule", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Edit molecule", exact: true });
  await panel.getByRole("button", { name: "Replace selected atom with N", exact: true }).click();
  await expect.poll(async () => (await (await request.get(path)).json() as StructureProjection).structure.atoms[0].element).toBe("N");
  let after = (await (await request.get(path)).json() as StructureProjection).structure;
  expect(after.atoms[0].formal_charge).toBeNull();
  expect(after.atoms[0].coordinates).toEqual(before.atoms[0].coordinates);
  expect(after.warnings.some(w => w.code === "model_hydrogen_protected_hydrogen")).toBe(true);
  // An optional zero-H report must not disable a valid authored placement.
  await panel.getByText("Add atom", { exact: true }).click();
  await panel.getByRole("combobox", { name: "Added element", exact: true }).fill("P");
  await panel.getByRole("button", { name: "Preview atom", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Apply placement", exact: true })).toBeEnabled();
  await panel.getByRole("button", { name: "Apply placement", exact: true }).click();
  await expect.poll(async () => (await (await request.get(path)).json() as StructureProjection).structure.atoms.length).toBe(before.atoms.length + 1);
  // Direct fragment attachment needs no terminal H or prepared component.
  await panel.getByRole("button", { name: "Fragments", exact: true }).click();
  await panel.getByRole("button", { name: "Attach Carboxylic acid", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Apply placement", exact: true })).toBeEnabled();
  await panel.getByRole("button", { name: "Rotate fragment", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Apply placement", exact: true })).toBeEnabled();
  await panel.getByRole("button", { name: "Apply placement", exact: true }).click();
  await expect.poll(async () => (await (await request.get(path)).json() as StructureProjection).structure.atoms.length).toBe(before.atoms.length + 5);
  after = (await (await request.get(path)).json() as StructureProjection).structure;
  expect(after.atoms.slice(1, before.atoms.length)).toEqual(before.atoms.slice(1));
  await page.screenshot({ path: info.outputPath("unknown-chemistry-direct-fragment.png") });
});

test("does not restore a late proposal or steal selection after a closed creation dialog", async ({ page, request }, info) => {
  test.setTimeout(120000);
  const initial = await newEmptyProject(page, request);
  await page.locator(".project-stage").getByRole("button", { name: "New molecule", exact: true }).click();
  const creation = page.getByRole("dialog", { name: "New molecule", exact: true });
  await creation.getByRole("button", { name: "Create molecule", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Edit molecule", exact: true });
  await expect(panel).toBeVisible();
  await observe(page);
  const project = await (await request.get(`/api/v1/projects/${initial.id}`)).json() as Project;
  const entry = project.entries[0];
  let releasePreview!: () => void;
  const heldPreview = new Promise<void>(resolve => { releasePreview = resolve; });
  let previewFetched = false;
  await page.route("**/model-edits/preview", async route => {
    const response = await route.fetch(); previewFetched = true;
    await heldPreview; await route.fulfill({ response });
  });
  await panel.getByText("Add atom", { exact: true }).click();
  await panel.getByRole("button", { name: "Preview atom", exact: true }).click();
  await expect.poll(() => previewFetched).toBe(true);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await selectPair(page, entry.id, [1], info.project.name === "mobile-chromium");
  releasePreview();
  await page.unroute("**/model-edits/preview");
  await expect.poll(async () => (await previewState(page)).preview).toBeNull();
  expect((await (await request.get(`/api/v1/projects/${initial.id}`)).json()).revision).toBe(project.revision);
  let releaseCreation!: () => void;
  const heldCreation = new Promise<void>(resolve => { releaseCreation = resolve; });
  let creationFetched = false;
  await page.route("**/molecules", async route => {
    const response = await route.fetch(); creationFetched = true;
    await heldCreation; await route.fulfill({ response });
  });
  const browser = page.getByRole("button", { name: "Project browser", exact: true });
  if (await browser.isVisible()) await browser.click();
  await page.getByRole("button", { name: "New molecule", exact: true }).click();
  await creation.getByLabel("Molecule name", { exact: true }).fill("Closed pending creation");
  await creation.getByRole("button", { name: "Create molecule", exact: true }).click();
  await expect.poll(() => creationFetched).toBe(true);
  await creation.getByRole("button", { name: "Close", exact: true }).click();
  releaseCreation();
  await expect(page.getByRole("dialog", { name: "New molecule", exact: true })).toBeHidden();
  await expect(panel).toBeHidden();
  await expect.poll(async () => (await (await request.get(`/api/v1/projects/${initial.id}`)).json()).entries.length).toBe(2);
  // The write completes, but its cancelled UI owner cannot select/focus its atom.
  await expect(page.locator(".viewer-status")).toContainText("1 selected");
  await expect.poll(() => page.evaluate(() => window.interactionEngines.at(-1)!.getRenderedAtomReferences().length)).toBe(2);
  await page.getByRole("button", { name: "Edit molecule", exact: true }).click();
  await expect(panel.locator(".edit-target")).toContainText(entry.name);
  await expect.poll(async () => (await previewState(page)).preview).toBeNull();
});

test("keeps identities above earlier allocations after undoing and redoing molecule creation", async ({ page, request }, info) => {
  test.setTimeout(120000);
  const initial = await newEmptyProject(page, request);
  await page.locator(".project-stage").getByRole("button", { name: "New molecule", exact: true }).click();
  await page.getByRole("dialog", { name: "New molecule", exact: true }).getByRole("button", { name: "Create molecule", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Edit molecule", exact: true });
  await expect(panel).toBeVisible();
  const project = await (await request.get(`/api/v1/projects/${initial.id}`)).json() as Project;
  const entry = project.entries[0];
  const path = `/api/v1/projects/${project.id}/entries/${entry.id}/structure`;
  const place = async (element: string) => {
    const add = panel.getByText("Add atom", { exact: true });
    if (!(await add.evaluate(node => node.closest("details")!.open))) await add.click();
    await panel.getByLabel("Added element", { exact: true }).fill(element);
    await panel.getByRole("button", { name: "Preview atom", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Apply placement", exact: true })).toBeEnabled();
    await panel.getByRole("button", { name: "Apply placement", exact: true }).click();
    await expect.poll(async () => (await (await request.get(path)).json() as StructureProjection).structure.atoms.filter(a => a.element !== "H").length).toBe(2);
  };
  await place("N");
  const first = (await (await request.get(path)).json() as StructureProjection).structure;
  await panel.getByRole("button", { name: "Close molecular editor", exact: true }).click();
  await page.getByRole("button", { name: /^Undo:/ }).click();
  await expect.poll(async () => (await (await request.get(path)).json() as StructureProjection).structure.atoms.length).toBe(1);
  await page.getByRole("button", { name: /^Undo:/ }).click();
  await expect.poll(async () => (await (await request.get(`/api/v1/projects/${project.id}`)).json()).entries.length).toBe(0);
  await page.getByRole("button", { name: /^Redo:/ }).click();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded", { timeout: 30000 });
  await selectPair(page, entry.id, [1], info.project.name === "mobile-chromium");
  await page.getByRole("button", { name: "Edit molecule", exact: true }).click();
  await place("O");
  const second = (await (await request.get(path)).json() as StructureProjection).structure;
  expect(second.atoms[0]).toEqual(first.atoms[0]);
  expect(second.atoms[1].id).toBeGreaterThan(first.atoms[1].id);
  expect(second.bonds[0].id).toBeGreaterThan(first.bonds[0].id);
  await panel.getByRole("button", { name: "Close molecular editor", exact: true }).click();
  await frameFixture(page);
  await observe(page);
  const point = await page.evaluate(p => window.editingPicks.point(p), second.atoms[1].coordinates);
  await page.locator(".molstar-host canvas").first().click({ position: point });
  await expect.poll(() => page.evaluate(() => window.editingPicks.events.flatMap(e => e.selection?.atoms ?? []).map(a => a.atom_id))).toContain(second.atoms[1].id);
});
