import { closeSelectionTools, openMoreEditingTools, openSelectionTools } from "./support/navigation";
import { resolve } from "node:path";
import type { LigandEditResult, NormalizedStructure } from "../../apps/web/src/api/types";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from "@playwright/test";

const ETHANOL = resolve("tests/fixtures/formats/ethanol.mol");
const UNKNOWN_CHEMISTRY_XYZ = {
  name: "unknown-chemistry.xyz",
  mimeType: "chemical/x-xyz",
  buffer: Buffer.from(`4
Explicit H with no assigned formal charges or bond orders
C 0 0 0
C 1.5 0 0
O 2.85 0 0
H 3.78 0 0
`),
};
const TORSION_MOL = {
  name: "signed-torsion.mol",
  mimeType: "chemical/x-mdl-molfile",
  buffer: Buffer.from(`Butane torsion
     Neistra          3D

  4  3  0  0  0  0  0  0  0  0999 V2000
    0.0000    1.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.5000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.5000   -1.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0
  2  3  1  0
  3  4  1  0
M  END
`),
};
// RDKit 2026.03.4: AddHs(MolFromSmiles("B(O)O")), EmbedMolecule(randomSeed=2026).
const BORANEDIOL_SDF = {
  name: "boranediol.sdf",
  mimeType: "chemical/x-mdl-sdfile",
  buffer: Buffer.from(`Boranediol
     RDKit          3D

  6  5  0  0  0  0  0  0  0  0999 V2000
    0.0043    0.5909   -0.2203 B   0  0  0  0  0  0  0  0  0  0  0  0
   -1.2543   -0.0840   -0.5022 O   0  0  0  0  0  0  0  0  0  0  0  0
    1.2300   -0.1944   -0.4138 O   0  0  0  0  0  0  0  0  0  0  0  0
    0.0598    1.3648    0.6765 H   0  0  0  0  0  0  0  0  0  0  0  0
   -1.3743   -0.7586    0.2244 H   0  0  0  0  0  0  0  0  0  0  0  0
    1.3344   -0.9186    0.2354 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0
  1  3  1  0
  1  4  1  0
  2  5  1  0
  3  6  1  0
M  END
$$$$
`),
};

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
  return (await structure(request, projectId, entryId)).atoms;
}

async function structure(
  request: APIRequestContext,
  projectId: string,
  entryId: string,
): Promise<NormalizedStructure> {
  const response = await request.get(
    `/api/v1/projects/${projectId}/entries/${entryId}/structure`,
  );
  expect(response.status()).toBe(200);
  return ((await response.json()) as { structure: NormalizedStructure }).structure;
}

async function openImportedLigand(
  page: Page,
  request: APIRequestContext,
  testInfo: TestInfo,
  fixture: string | { name: string; mimeType: string; buffer: Buffer } = ETHANOL,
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
  await dialog.locator('input[type="file"]').setInputFiles(fixture);
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  const state = await project(request, initial.id);
  await expect(page.locator(".viewer-status")).toContainText(
    "1 visible / 1 loaded",
    { timeout: 30_000 },
  );
  return { state, entryId: state.entries[0].id };
}

async function expectOriginalBytes(request: APIRequestContext, artifactId: string, bytes: Buffer) {
  const original = await request.get(`/api/v1/artifacts/${artifactId}`);
  expect(original.status()).toBe(200);
  expect(await original.body()).toEqual(bytes);
}

function ligandEditPath(projectId: string, entryId: string) {
  return `/api/v1/projects/${projectId}/entries/${entryId}/ligand-edits`;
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

  const launcher = page.getByRole("button", { name: "Edit molecule", exact: true });
  const editor = page.getByRole("dialog", { name: "Edit molecule", exact: true });
  const more = editor.getByRole("button", { name: "More editing tools", exact: true });
  const back = editor.getByRole("button", { name: "Back to Edit", exact: true });
  await launcher.focus();
  await page.keyboard.press("Enter");
  await expect(editor).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(editor.getByRole("button", { name: "Move Edit molecule", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(editor.getByRole("button", { name: "Collapse Edit molecule", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(editor.getByRole("button", { name: "Maximize Edit molecule", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(editor.getByRole("button", { name: "Close molecular editor" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(more).toBeFocused();
  await page.keyboard.press("Space");
  await expect(back).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(editor.getByRole("button", { name: "Molecule", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(back).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(more).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await expect(launcher).toBeFocused();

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

test("preserves unknown source chemistry and qualifies selected force-field cleanup", async ({
  page,
  request,
}, testInfo) => {
  page.setDefaultTimeout(10_000);

  await test.step("Delete explicit XYZ hydrogen without assigning absent chemistry", async () => {
    const { state: initial, entryId } = await openImportedLigand(page, request, testInfo, UNKNOWN_CHEMISTRY_XYZ);
    const before = await structure(request, initial.id, entryId);
    const hydrogens = before.atoms.filter(atom => atom.element === "H");
    expect(hydrogens).toHaveLength(1);
    const hydrogenId = hydrogens[0].id;
    expect(before.atoms.every(atom => atom.formal_charge === null)).toBe(true);
    expect(before.bonds).toHaveLength(3);
    expect(before.bonds.every(bond => bond.order === null && bond.inferred)).toBe(true);

    let requests = 0;
    const editPath = ligandEditPath(initial.id, entryId);
    page.on("request", observed => {
      if (observed.method() === "POST" && new URL(observed.url()).pathname === editPath) requests += 1;
    });
    const carbonId = before.atoms.find(atom => atom.element === "C")!.id;
    await selectAtoms(page, entryId, [carbonId]);
    const emptyScope = await openMoreEditingTools(page, "Molecule");
    await emptyScope.getByRole("group", { name: "Hydrogen removal scope" })
      .getByRole("button", { name: "Selected atoms (1)", exact: true }).click();
    await expect(emptyScope.getByText("This scope has no explicit H to remove.", { exact: true })).toBeVisible();
    await expect(emptyScope.getByRole("button", { name: "Remove H", exact: true })).toBeDisabled();
    expect(requests).toBe(0);

    const removalScope = [carbonId, hydrogenId];
    await selectAtoms(page, entryId, removalScope);
    const tools = await openMoreEditingTools(page, "Molecule");
    await expect(tools.getByRole("combobox", { name: "Ligand", exact: true })).toHaveValue(entryId);
    await tools.getByRole("group", { name: "Hydrogen removal scope" })
      .getByRole("button", { name: "Selected atoms (2)", exact: true }).click();
    await expect(tools.getByText("Remove 1 explicit H.", { exact: true })).toBeVisible();
    const [deletion] = await Promise.all([
      page.waitForRequest(observed => observed.method() === "POST" && new URL(observed.url()).pathname === editPath),
      tools.getByRole("button", { name: "Remove H", exact: true }).click(),
    ]);
    expect(deletion.postDataJSON()).toMatchObject({ operation: "hydrogen.remove", atom_ids: removalScope });
    await expect.poll(async () => (await project(request, initial.id)).revision).toBe(initial.revision + 1);
    const after = await structure(request, initial.id, entryId);
    expect(after.atoms).toEqual(before.atoms.filter(atom => atom.id !== hydrogenId));
    expect(after.bonds).toEqual(before.bonds.filter(bond => bond.atom_1_id !== hydrogenId && bond.atom_2_id !== hydrogenId));

    const edited = await project(request, initial.id);
    await tools.getByRole("button", { name: "Minimize coordinates" }).click();
    await expect(tools.getByRole("alert")).toHaveText("Assign formal charges before this edit.");
    expect(requests).toBe(1);
    expect(await project(request, initial.id)).toEqual(edited);
    expect(await structure(request, initial.id, entryId)).toEqual(after);

    await page.getByRole("button", { name: /^Undo: Remove 1 hydrogens/ }).click();
    await expect.poll(async () => (await project(request, initial.id)).entries[0].current_artifact_id)
      .toBe(initial.entries[0].current_artifact_id);
    expect(await structure(request, initial.id, entryId)).toEqual(before);
    await expectOriginalBytes(request, initial.entries[0].original_artifact_id, UNKNOWN_CHEMISTRY_XYZ.buffer);

    const existing = before.bonds.find(bond => bond.atom_1_id !== hydrogenId && bond.atom_2_id !== hydrogenId);
    expect(existing).toBeDefined();
    if (!existing) throw new Error("Expected a surviving inferred bond in the XYZ fixture.");
    await selectAtoms(page, entryId, [existing.atom_1_id, existing.atom_2_id]);
    const bondTools = await openMoreEditingTools(page, "Molecule");
    const bondPicker = bondTools.getByRole("combobox", { name: "Existing bond" });
    const order = bondTools.getByRole("combobox", { name: "Order", exact: true });
    const applyOrder = bondTools.getByRole("button", { name: "Apply order", exact: true });
    const addBond = bondTools.getByRole("button", { name: "Add bond", exact: true });
    await expect(bondPicker).toHaveValue(String(existing.id));
    await expect(bondPicker.locator("option:checked")).toContainText("Unknown order");
    await expect(order).toHaveValue("");
    await expect(applyOrder).toBeDisabled();
    await order.selectOption("2");
    await expect(applyOrder).toBeEnabled();
    await expect(addBond).toBeDisabled();
    const unbonded = before.atoms.find(atom => atom.id !== existing.atom_1_id && before.bonds.every(bond => (
      (bond.atom_1_id !== existing.atom_1_id || bond.atom_2_id !== atom.id)
      && (bond.atom_2_id !== existing.atom_1_id || bond.atom_1_id !== atom.id)
    )));
    if (!unbonded) throw new Error("Expected an available unbonded endpoint in the XYZ fixture.");
    const deleteBond = bondTools.getByRole("button", { name: "Delete bond", exact: true });
    await bondTools.getByRole("spinbutton", { name: "Atom B", exact: true }).fill(String(unbonded.id));
    await expect(bondPicker).toHaveValue("");
    await expect(order).toHaveValue("");
    await expect(applyOrder).toBeDisabled();
    await expect(deleteBond).toBeDisabled();
    await order.selectOption("1");
    await expect(addBond).toBeEnabled();
    await expect(applyOrder).toBeDisabled();
    await expect(deleteBond).toBeDisabled();
    expect(requests).toBe(1);
  });

  await test.step("Keep all unselected coordinates fixed across actual force-field choices", async () => {
    const { state: initial, entryId } = await openImportedLigand(page, request, testInfo, BORANEDIOL_SDF);
    const before = await structure(request, initial.id, entryId);
    expect(before.atoms.map(atom => atom.element)).toEqual(["B", "O", "O", "H", "H", "H"]);
    const moving = before.atoms[3];
    await selectAtoms(page, entryId, [moving.id]);
    const tools = await openMoreEditingTools(page, "Molecule");
    await expect(tools.getByRole("combobox", { name: "Ligand", exact: true })).toHaveValue(entryId);
    await tools.getByRole("group", { name: "Cleanup scope" }).getByRole("button", { name: "Selected atoms (1)", exact: true }).click();
    const forceField = tools.getByRole("combobox", { name: "Force field" });
    const minimize = tools.getByRole("button", { name: "Minimize coordinates" });
    const editPath = ligandEditPath(initial.id, entryId);
    const runCleanup = async (method: "mmff" | "auto" | "uff") => {
      await forceField.selectOption(method);
      const [response] = await Promise.all([
        page.waitForResponse(item => item.request().method() === "POST" && new URL(item.url()).pathname === editPath),
        minimize.click(),
      ]);
      expect(response.request().postDataJSON()).toMatchObject({
        operation: "coordinates.cleanup", atom_ids: [moving.id], force_field: method, max_iterations: 200,
      });
      return response;
    };

    expect((await runCleanup("mmff")).status()).toBe(422);
    const status = page.getByRole("region", { name: "Captured edit status" });
    await expect(status.getByRole("alert")).toContainText("MMFF parameters are unavailable");
    await expect(status.getByRole("status")).toContainText("Status unknown");
    expect(await project(request, initial.id)).toEqual(initial);
    expect(await structure(request, initial.id, entryId)).toEqual(before);
    await status.getByRole("button", { name: "Review captured project/history", exact: true }).click();
    const review = status.getByRole("region", { name: "Reviewed current project and history" });
    await expect(review).toContainText(`Reviewed revision ${initial.revision}`);
    await expect(review).toContainText(initial.entries[0].current_artifact_id);
    await review.getByRole("button", { name: "Continue from reviewed state", exact: true }).click();
    await expect(review).toBeHidden();

    for (const method of ["auto", "uff"] as const) {
      const starting = await project(request, initial.id);
      const response = await runCleanup(method);
      expect(response.status()).toBe(200);
      const result = await response.json() as LigandEditResult;
      expect(result.project.revision).toBe(starting.revision + 1);
      expect(result.report).toMatchObject({ force_field: "UFF", changed_atom_ids: [moving.id] });
      const fallback = result.warnings.filter(warning => warning.code === "force_field_fallback");
      expect(fallback).toEqual(method === "auto" ? [{
        code: "force_field_fallback", message: "MMFF parameters were unavailable; cleanup used UFF.",
        severity: "info", operation: "coordinates.cleanup", field: "force_field", blocking: false,
      }] : []);
      const confirmed = status.getByRole("region", { name: "Confirmed captured edit result" });
      await expect(confirmed).toContainText(`Confirmed revision ${result.project.revision}.`);
      await expect(confirmed).toContainText("MethodUFF");
      if (method === "auto") {
        await confirmed.getByText(/^Warnings \(/).click();
        await expect(confirmed.getByText("MMFF parameters were unavailable; cleanup used UFF.")).toBeVisible();
      }
      const after = await structure(request, initial.id, entryId);
      expect(after.atoms.filter(atom => atom.id !== moving.id)).toEqual(before.atoms.filter(atom => atom.id !== moving.id));
      expect(after.atoms.find(atom => atom.id === moving.id)?.coordinates).not.toEqual(moving.coordinates);
      expect(after.bonds).toEqual(before.bonds);
      expect(result.project.entries[0].original_artifact_id).toBe(initial.entries[0].original_artifact_id);
      await expectOriginalBytes(request, initial.entries[0].original_artifact_id, BORANEDIOL_SDF.buffer);
      await page.getByRole("button", { name: /^Undo: Clean coordinates with UFF/ }).click();
      await expect.poll(async () => (await project(request, initial.id)).entries[0].current_artifact_id)
        .toBe(initial.entries[0].current_artifact_id);
      expect(await structure(request, initial.id, entryId)).toEqual(before);
    }
  });

  await test.step("Use the displayed signed axis for either selected bond side", async () => {
    const { state: initial, entryId } = await openImportedLigand(page, request, testInfo, TORSION_MOL);
    const before = await structure(request, initial.id, entryId);
    expect(before.bonds[1]).toMatchObject({ id: 2, atom_1_id: 2, atom_2_id: 3, order: 1 });
    const editPath = ligandEditPath(initial.id, entryId);
    const cases = [
      { side: [1, 2], fixed: 3, moving: 2, rotated: 1, point: [0, 0, -1] },
      { side: [3, 4], fixed: 2, moving: 3, rotated: 4, point: [1.5, 0, -1] },
    ];
    for (const expected of cases) {
      await selectAtoms(page, entryId, expected.side);
      const tools = await openMoreEditingTools(page, "Molecule");
      const rotation = tools.getByRole("combobox", { name: "Rotatable bond" });
      await rotation.selectOption("2");
      await expect(rotation.locator("option:checked")).toHaveText("2: 2–3");
      await expect(tools.getByText(`Axis ${expected.fixed} → ${expected.moving} (fixed → moving). Positive angles follow the right-hand rule.`, { exact: true })).toBeVisible();
      await expect(tools.getByRole("button", { name: "Remove H", exact: true })).toBeDisabled();
      await tools.getByRole("spinbutton", { name: "Angle (degrees)", exact: true }).fill("90");
      const [response] = await Promise.all([
        page.waitForResponse(item => item.request().method() === "POST" && new URL(item.url()).pathname === editPath),
        tools.getByRole("button", { name: "Rotate selected side", exact: true }).click(),
      ]);
      expect(response.status()).toBe(200);
      expect(response.request().postDataJSON()).toMatchObject({
        operation: "bond.rotate", bond_id: 2, movable_atom_ids: expected.side, angle_degrees: 90,
      });
      const after = await structure(request, initial.id, entryId);
      expect(after.bonds).toEqual(before.bonds);
      expect(after.atoms.filter(atom => atom.id !== expected.rotated)).toEqual(before.atoms.filter(atom => atom.id !== expected.rotated));
      const moved = after.atoms.find(atom => atom.id === expected.rotated)!;
      moved.coordinates.forEach((value, index) => expect(value).toBeCloseTo(expected.point[index], 10));
      await page.getByRole("button", { name: /^Undo: Rotate bond/ }).click();
      await expect.poll(async () => (await project(request, initial.id)).entries[0].current_artifact_id)
        .toBe(initial.entries[0].current_artifact_id);
      expect(await structure(request, initial.id, entryId)).toEqual(before);
    }
    await expectOriginalBytes(request, initial.entries[0].original_artifact_id, TORSION_MOL.buffer);
  });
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
