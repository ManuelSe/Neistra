import { closeSelectionTools, openMoreEditingTools, openSelectionTools } from "./support/navigation";
import { resolve } from "node:path";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from "@playwright/test";

const ETHANOL = resolve("tests/fixtures/formats/ethanol.mol");

interface AtomRead {
  id: number;
  element: string;
  formal_charge: number | null;
  coordinates: [number, number, number];
}

interface ProjectRead {
  id: string;
  name: string;
  revision: number;
  entries: {
    id: string;
    name: string;
    atom_count: number;
    atom_ids: number[];
    bond_count: number;
    current_artifact_id: string;
    original_artifact_id: string;
    locked: boolean;
  }[];
}

async function project(
  request: APIRequestContext,
  projectId: string,
): Promise<ProjectRead> {
  const response = await request.get(`/api/v1/projects/${projectId}`);
  expect(response.status()).toBe(200);
  return (await response.json()) as ProjectRead;
}

async function atoms(
  request: APIRequestContext,
  projectId: string,
  entryId: string,
): Promise<AtomRead[]> {
  const response = await request.get(
    `/api/v1/projects/${projectId}/entries/${entryId}/structure`,
  );
  expect(response.status()).toBe(200);
  return ((await response.json()) as { structure: { atoms: AtomRead[] } })
    .structure.atoms;
}

async function openImportedLigand(
  page: Page,
  request: APIRequestContext,
  testInfo: TestInfo,
): Promise<{ state: ProjectRead; entryId: string }> {
  const created = await request.post("/api/v1/projects", {
    data: { name: `Ligand editing ${testInfo.project.name} ${Date.now()}` },
  });
  expect(created.status()).toBe(201);
  const initial = (await created.json()) as ProjectRead;
  await page.goto("/");
  await page.getByRole("button", { name: "Projects" }).click();
  await page
    .getByRole("dialog", { name: "Projects" })
    .getByRole("button", { name: new RegExp(`^${initial.name}`) })
    .click();
  await page.getByRole("button", { name: "Import structures" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Import structures" });
  await dialog.locator('input[type="file"]').setInputFiles(ETHANOL);
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  const state = await project(request, initial.id);
  await expect(page.locator(".viewer-status")).toContainText(
    "1 visible / 1 loaded",
    { timeout: 30_000 },
  );
  return { state, entryId: state.entries[0].id };
}

async function selectAtoms(
  page: Page,
  entryId: string,
  atomIds: number[],
): Promise<void> {
  const editor = page.getByRole("dialog", { name: "Edit molecule", exact: true });
  if (await editor.isVisible()) await editor.getByRole("button", { name: "Close molecular editor" }).click();
  await openSelectionTools(page);
  const tools = page.getByRole("dialog", { name: "Selection tools", exact: true });
  const mode = tools.getByRole("group", { name: "Selection operation mode" });
  await mode.getByRole("button", { name: "Replace", exact: true }).click();
  await tools.getByLabel("Select by").selectOption("atom_reference");
  for (let index = 0; index < atomIds.length; index += 1) {
    if (index === 1) await mode.getByRole("button", { name: "Add", exact: true }).click();
    await tools.getByLabel("Value").fill(`${entryId}:${atomIds[index]}`);
    await tools.getByRole("button", { name: "Apply query" }).click();
    await expect(tools.getByRole("status")).toHaveText(`Selected ${index + 1} ${index === 0 ? "atom" : "atoms"}.`);
  }
  await expect(tools.getByLabel("Current selection summary")).toContainText(
    `Atoms${atomIds.length}`,
  );
  await closeSelectionTools(page);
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

test("edits draft chemistry with warnings, retains helper refusals, and round-trips history", async ({
  page,
  request,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium",
    "The complete ligand editor uses the desktop three-panel workspace.",
  );
  test.setTimeout(180_000);
  page.setDefaultTimeout(10_000);
  const opened = await openImportedLigand(page, request, testInfo);
  let state = opened.state;
  const entryId = opened.entryId;
  const original = await atoms(request, state.id, entryId);
  await expectNonblankCanvas(page);

  await openMoreEditingTools(page, "Molecule");
  await expect(page.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
  await page.getByRole("combobox", { name: "Ligand", exact: true }).selectOption(entryId);
  await page
    .getByRole("combobox", { name: "Existing bond" })
    .selectOption("2");
  await page
    .getByRole("combobox", { name: "Order", exact: true })
    .selectOption("3");
  await page.getByRole("button", { name: "Apply order" }).click();
  await expect.poll(async () => (await project(request, state.id)).revision).toBe(state.revision + 1);
  await expect(page.locator(".notice[role='status']")).toContainText("scientific warnings");
  const draft = (await (await request.get(`/api/v1/projects/${state.id}/entries/${entryId}/structure`)).json()).structure;
  expect(draft.bonds.find((bond: { id: number }) => bond.id === 2).order).toBe(3);
  expect(draft.warnings.some((warning: { code: string }) => warning.code === "model_unusual_valence")).toBe(true);
  expect((await atoms(request, state.id, entryId)).filter(a => a.element !== "H")).toEqual(original);
  state = await project(request, state.id);
  await page.getByRole("button", { name: /^Undo: Assign bond order/ }).click();
  await expect.poll(async () => (await project(request, state.id)).entries[0].current_artifact_id).toBe(opened.state.entries[0].current_artifact_id);
  state = await project(request, state.id);
  expect(await atoms(request, state.id, entryId)).toEqual(original);

  await page
    .getByRole("combobox", { name: "Element", exact: true })
    .selectOption("C");
  await page.getByRole("spinbutton", { name: "X", exact: true }).fill("3.2");
  await page.getByRole("spinbutton", { name: "Y", exact: true }).fill("1");
  await page.getByRole("spinbutton", { name: "Z", exact: true }).fill("0");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect
    .poll(async () => (await atoms(request, state.id, entryId)).filter(a => a.element !== "H").length)
    .toBe(4);
  state = await project(request, state.id);
  await expect(page.locator(".viewer-error")).toBeHidden();
  await expectNonblankCanvas(page);

  const addedHeavy = (await atoms(request, state.id, entryId)).find(a => a.element === "C" && !original.some(old => old.id === a.id))!;
  await page.getByRole("spinbutton", { name: "Atom A" }).fill("3");
  await page.getByRole("spinbutton", { name: "Atom B" }).fill(String(addedHeavy.id));
  await page
    .getByRole("combobox", { name: "Order", exact: true })
    .selectOption("1");
  await page.getByRole("button", { name: "Add bond" }).click();
  await expect
    .poll(async () => { const response = await request.get(`/api/v1/projects/${state.id}/entries/${entryId}/structure`); return response.json().then(p => p.structure.bonds.some((b: { atom_1_id: number; atom_2_id: number }) => [b.atom_1_id,b.atom_2_id].includes(3) && [b.atom_1_id,b.atom_2_id].includes(addedHeavy.id))); })
    .toBe(true);
  state = await project(request, state.id);

  const connected = (await (await request.get(`/api/v1/projects/${state.id}/entries/${entryId}/structure`)).json()).structure;
  const sideIds = [3, addedHeavy.id, ...connected.atoms.filter((a: AtomRead) => a.element === "H" && connected.bonds.some((b: { atom_1_id: number; atom_2_id: number }) => [b.atom_1_id,b.atom_2_id].includes(a.id) && [b.atom_1_id,b.atom_2_id].includes(addedHeavy.id))).map((a: AtomRead) => a.id)];
  await selectAtoms(page, entryId, sideIds);
  await openMoreEditingTools(page, "Molecule");
  await page
    .getByRole("combobox", { name: "Rotatable bond" })
    .selectOption("2");
  const beforeRotation = await atoms(request, state.id, entryId);
  await page.getByRole("button", { name: "Rotate selected side" }).click();
  await expect
    .poll(async () => (await project(request, state.id)).revision)
    .toBe(state.revision + 1);
  const rotated = await atoms(request, state.id, entryId);
  expect(rotated.find(a => a.id === addedHeavy.id)!.coordinates).not.toEqual(beforeRotation.find(a => a.id === addedHeavy.id)!.coordinates);
  state = await project(request, state.id);
  await page.getByRole("button", { name: /Undo: Rotate bond/ }).click();
  await expect
    .poll(async () => atoms(request, state.id, entryId))
    .toEqual(beforeRotation);
  await page.getByRole("button", { name: /Redo: Rotate bond/ }).click();
  await expect.poll(async () => atoms(request, state.id, entryId)).toEqual(rotated);
  state = await project(request, state.id);

  await selectAtoms(page, entryId, [1]);
  await openMoreEditingTools(page, "Molecule");
  await page
    .getByRole("combobox", { name: "Rotatable bond" })
    .selectOption("1");
  await page.getByRole("button", { name: "Rotate selected side" }).click();
  const capturedStatus = page.getByRole("region", { name: "Captured edit status" });
  await expect(capturedStatus.getByRole("alert")).toContainText(
    "Terminal bond rotation is ambiguous",
  );
  expect((await project(request, state.id)).revision).toBe(state.revision);
  await expect(capturedStatus.getByRole("status")).toContainText("Status unknown");
  await capturedStatus.getByRole("button", { name: "Review captured project/history", exact: true }).click();
  const review = capturedStatus.getByRole("region", { name: "Reviewed current project and history" });
  await expect(review).toContainText(`Reviewed revision ${state.revision}`);
  await expect(review).toContainText(state.entries[0].current_artifact_id);
  await review.getByRole("button", { name: "Continue from reviewed state", exact: true }).click();
  await expect(review).toBeHidden();
  await expect(capturedStatus.getByRole("status")).toContainText("Earlier outcome remains unknown");

  await page.getByRole("group", { name: "Hydrogen removal scope" }).getByRole("button", { name: "Entire entry", exact: true }).click();
  await expect(page.getByRole("button", { name: "Build H…" })).toHaveCount(0);
  await expect.poll(async () => (await project(request, state.id)).entries[0].atom_count).toBeGreaterThan(4);
  state = await project(request, state.id);
  await page.getByRole("button", { name: "Remove H" }).click();
  await expect
    .poll(async () => (await project(request, state.id)).entries[0].atom_count)
    .toBe(4);
  state = await project(request, state.id);

  await page.getByRole("combobox", { name: "Force field" }).selectOption("auto");
  await expect(page.getByRole("combobox", { name: "Force field" }).locator("option")).toHaveText(["Auto (MMFF, then UFF)", "MMFF only", "UFF only"]);
  await page.getByRole("spinbutton", { name: "Max iterations" }).fill("200");
  await page.getByRole("button", { name: "Minimize coordinates" }).click();
  const cleanup = page.getByRole("region", { name: "Confirmed captured edit result" });
  await expect(cleanup).toContainText("coordinates.cleanup");
  await expect(cleanup).toContainText(/Method(MMFF|UFF)/);
  await expect(cleanup).toContainText(/Convergence(Converged|Not converged)/);
  state = await project(request, state.id);

  await selectAtoms(page, entryId, [addedHeavy.id]);
  const beforeMoveAtoms = await atoms(request, state.id, entryId);
  const beforeMove = beforeMoveAtoms.find(a => a.id === addedHeavy.id)!.coordinates;
  // Standalone numerical widgets are retired; retain their existing exact command/history contract.
  const moved = await request.post(`/api/v1/projects/${state.id}/entries/${entryId}/transform`, { data: {
    expected_revision: state.revision, entry_id: entryId, scope: "selection",
    selection: { schema_version: 1, atoms: [{ structure_id: entryId, atom_id: addedHeavy.id }], granularity: "atom", source: "inspector" },
    translation: [1, 0, 0], rotation_degrees: [0, 0, 0], pivot_mode: "selection_centroid", pivot: null,
  } });
  expect(moved.status()).toBe(200);
  const movedProject = await moved.json() as ProjectRead;
  expect(movedProject.revision).toBe(state.revision + 1);
  expect(movedProject.entries[0].original_artifact_id).toBe(opened.state.entries[0].original_artifact_id);
  await expect
    .poll(async () => (await atoms(request, state.id, entryId)).find(a => a.id === addedHeavy.id)!.coordinates[0])
    .toBeCloseTo(beforeMove[0] + 1, 8);
  const movedAtoms = await atoms(request, state.id, entryId);
  expect(movedAtoms.filter(atom => atom.id !== addedHeavy.id)).toEqual(beforeMoveAtoms.filter(atom => atom.id !== addedHeavy.id));
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded", { timeout: 30_000 });
  await page.getByRole("button", { name: /Undo: Translate 1 selected atoms/ }).click();
  await expect.poll(async () => atoms(request, state.id, entryId)).toEqual(beforeMoveAtoms);
  await page.getByRole("button", { name: /Redo: Translate 1 selected atoms/ }).click();
  await expect.poll(async () => atoms(request, state.id, entryId)).toEqual(movedAtoms);
  state = await project(request, state.id);

  const locked = await request.post(
    `/api/v1/projects/${state.id}/entries/${entryId}/lock`,
    { data: { expected_revision: state.revision, value: true } },
  );
  expect(locked.status()).toBe(200);
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText(
    "1 visible / 1 loaded",
    { timeout: 30_000 },
  );
  await openMoreEditingTools(page, "Molecule");
  await page.getByRole("combobox", { name: "Ligand", exact: true }).selectOption(entryId);
  await expect(page.getByText("Locked", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Delete selected" })).toBeDisabled();
  await expect(page.locator(".viewer-error")).toBeHidden();
  await expectNonblankCanvas(page);
});

test("keeps ligand editing functional in the mobile inspector", async ({
  page,
  request,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "mobile-chromium",
    "Responsive ligand-editor coverage uses the mobile project.",
  );
  page.setDefaultTimeout(10_000);
  const opened = await openImportedLigand(page, request, testInfo);
  const { entryId } = opened;
  let state = opened.state;
  const original = await atoms(request, state.id, entryId);

  await openMoreEditingTools(page, "Molecule");
  const inspector = page.getByRole("dialog", { name: "Edit molecule", exact: true });
  await expect(inspector.getByLabel("Ligand editor")).toBeVisible();
  await expect(inspector.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
  await inspector.getByRole("combobox", { name: "Ligand", exact: true }).selectOption(entryId);

  await inspector
    .getByRole("combobox", { name: "Existing bond" })
    .selectOption("2");
  await inspector
    .getByRole("combobox", { name: "Order", exact: true })
    .selectOption("3");
  await inspector.getByRole("button", { name: "Apply order" }).click();
  await expect.poll(async () => (await project(request, state.id)).revision).toBe(state.revision + 1);
  const draft = (await (await request.get(`/api/v1/projects/${state.id}/entries/${entryId}/structure`)).json()).structure;
  expect(draft.bonds.find((bond: { id: number }) => bond.id === 2).order).toBe(3);
  expect(draft.warnings.some((warning: { code: string }) => warning.code === "model_unusual_valence")).toBe(true);
  expect((await atoms(request, state.id, entryId)).filter(a => a.element !== "H")).toEqual(original);
  await page.getByRole("button", { name: /^Undo: Assign bond order/ }).click();
  await expect.poll(async () => (await project(request, state.id)).entries[0].current_artifact_id).toBe(opened.state.entries[0].current_artifact_id);
  state = await project(request, state.id);
  const beforeAddition = state.revision;

  await inspector
    .getByRole("spinbutton", { name: "X", exact: true })
    .fill("3.2");
  await inspector
    .getByRole("spinbutton", { name: "Y", exact: true })
    .fill("1");
  await inspector.getByRole("button", { name: "Add", exact: true }).click();
  await expect
    .poll(async () => (await atoms(request, state.id, entryId)).filter(a => a.element !== "H").length)
    .toBe(4);
  state = await project(request, state.id);
  expect(state.revision).toBe(beforeAddition + 1);
  await expect(inspector.locator(".ligand-status")).toContainText("8 atoms / 6 bonds");

  expect(
    await inspector.evaluate(
      (panel) => panel.scrollWidth <= panel.clientWidth,
    ),
  ).toBe(true);
});
