import { closeSelectionTools, openMoreEditingTools, openSelectionTools } from "./support/navigation";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from "@playwright/test";

const PROTEIN = resolve("tests/fixtures/formats/protein_editing.pdb");
const AMBIGUOUS = resolve(
  "tests/fixtures/formats/protein_models_altloc.pdb",
);

interface AtomRead {
  id: number;
  name: string;
  residue_id: number | null;
  element: string;
  coordinates: [number, number, number];
}

interface ResidueRead {
  id: number;
  chain_id: number;
  name: string;
  author_number: number | null;
  component_type: "polymer" | "ligand" | "water" | "ion" | "unknown";
}

interface StructureRead {
  chains: { id: number; name: string }[];
  residues: ResidueRead[];
  atoms: AtomRead[];
}

interface ProjectRead {
  id: string;
  name: string;
  revision: number;
  entries: {
    id: string;
    name: string;
    original_filename: string;
    atom_count: number;
    atom_ids: number[];
    residue_count: number;
    conformer_count: number;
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

async function openImportedProtein(
  page: Page,
  request: APIRequestContext,
  testInfo: TestInfo,
  input: string | { name: string; mimeType: string; buffer: Buffer } = PROTEIN,
): Promise<{ state: ProjectRead; entryId: string }> {
  const created = await request.post("/api/v1/projects", {
    data: { name: `Protein editing ${testInfo.project.name} ${Date.now()}` },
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
  await dialog.locator('input[type="file"]').setInputFiles(input);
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
    if (index === 1) {
      await mode.getByRole("button", { name: "Add", exact: true }).click();
    }
    await tools.getByLabel("Value").fill(`${entryId}:${atomIds[index]}`);
    await tools.getByRole("button", { name: "Apply query" }).click();
    await expect(tools.getByRole("status")).toHaveText(`Selected ${index + 1} ${index === 0 ? "atom" : "atoms"}.`);
  }
  await expect(tools.getByLabel("Current selection summary")).toContainText(
    `Atoms${atomIds.length}`,
  );
  await closeSelectionTools(page);
}

async function openResidues(page: Page) {
  const editor = page.getByRole("dialog", { name: "Edit molecule", exact: true });
  if (!await editor.isVisible()) await page.getByRole("button", { name: "Edit molecule", exact: true }).click();
  const back = editor.getByRole("button", { name: "Back to Edit", exact: true });
  if (await back.isVisible()) await back.click();
  await editor.getByRole("button", { name: "Residues", exact: true }).click();
  return editor;
}

async function expectNonblankCanvas(page: Page): Promise<void> {
  const canvas = page.locator(".molstar-host canvas").first();
  await expect(canvas).toBeVisible();
  // Topology publication can precede the disposable viewer's asynchronous redraw.
  await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) => {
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
  })).toBeGreaterThan(0);
}

test("edits protein hierarchy and chemistry with exact history and validation", async ({
  page,
  request,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium",
    "The complete protein editor uses the desktop three-panel workspace.",
  );
  test.setTimeout(240_000);
  page.setDefaultTimeout(12_000);

  const opened = await openImportedProtein(page, request, testInfo);
  let state = opened.state;
  const entryId = opened.entryId;
  const original = await structure(request, state.id, entryId);
  const originalBackbone = original.atoms
    .filter(
      (atom) =>
        atom.residue_id === 1 && ["N", "CA", "C", "O"].includes(atom.name),
    )
    .map((atom) => ({
      id: atom.id,
      name: atom.name,
      coordinates: atom.coordinates,
    }));
  await expectNonblankCanvas(page);

  await selectAtoms(page, entryId, original.atoms.filter(atom => atom.residue_id === 1).map(atom => atom.id));
  const editor = await openResidues(page);
  await expect(editor).toContainText("No rotamer search or automatic protein protonation");
  await editor.getByText("Limits and chemistry", { exact: true }).click();
  await expect(editor).toContainText("not complete protein preparation");
  await editor.getByRole("button", { name: "Mutate residue to VAL", exact: true }).click();
  const mutationWarnings = editor.locator("details.edit-scientific-note").filter({ hasText: "chemistry warnings" });
  await mutationWarnings.locator("summary").click();
  await expect(mutationWarnings).toContainText(
    "side chain was not searched across rotamers",
  );
  await expect
    .poll(async () => (await project(request, state.id)).entries[0].atom_ids)
    .toEqual([...original.atoms.map((atom) => atom.id), 23, 24]);
  let changed = await structure(request, state.id, entryId);
  expect(changed.residues.find((residue) => residue.id === 1)?.name).toBe("VAL");
  expect(
    changed.atoms
      .filter(
        (atom) =>
          atom.residue_id === 1 && ["N", "CA", "C", "O"].includes(atom.name),
      )
      .map((atom) => ({
        id: atom.id,
        name: atom.name,
        coordinates: atom.coordinates,
      })),
  ).toEqual(originalBackbone);
  state = await project(request, state.id);
  await expect(page.locator(".viewer-error")).toBeHidden();
  await expectNonblankCanvas(page);

  await page.getByRole("button", { name: `Undo: Mutate selected residue to VAL in ${state.entries.find(entry => entry.id === entryId)!.name}`, exact: true }).click();
  await expect
    .poll(
      async () =>
        (await structure(request, state.id, entryId)).residues.find(
          (residue) => residue.id === 1,
        )?.name,
    )
    .toBe("ALA");
  await page.getByRole("button", { name: `Redo: Mutate selected residue to VAL in ${state.entries.find(entry => entry.id === entryId)!.name}`, exact: true }).click();
  await expect
    .poll(
      async () =>
        (await structure(request, state.id, entryId)).residues.find(
          (residue) => residue.id === 1,
        )?.name,
    )
    .toBe("VAL");
  state = await project(request, state.id);

  await openMoreEditingTools(page, "Protein");
  await editor.getByRole("combobox", { name: "Protein", exact: true }).selectOption(entryId);
  await editor.getByRole("group", { name: "Protein hydrogen scope" }).getByRole("button", { name: "Entire entry", exact: true }).click();
  await editor.getByRole("spinbutton", { name: "Placement pH" }).fill("7");
  await expect(page.getByRole("button", { name: "Add H" })).toHaveAccessibleDescription(/Add H targets 4 polymer residues/);
  await page.getByRole("button", { name: "Add H" }).click();
  const hydrogenResult = editor.getByRole("region", { name: "Confirmed captured edit result" });
  await hydrogenResult.locator("summary").filter({ hasText: /^Warnings/ }).click();
  await expect(hydrogenResult).toContainText(
    "not a complete protonation-state calculation",
  );
  await expect
    .poll(async () => (await project(request, state.id)).entries[0].atom_count)
    .toBeGreaterThan(24);
  state = await project(request, state.id);
  await page.getByRole("button", { name: "Remove H" }).click();
  await expect
    .poll(async () => (await project(request, state.id)).entries[0].atom_count)
    .toBe(24);
  await expect(page.getByRole("button", { name: "Remove H" })).toHaveAccessibleDescription("This scope has no explicit H to remove.");
  state = await project(request, state.id);

  await page.getByRole("button", { name: /Remove water/ }).click();
  await expect
    .poll(
      async () =>
        (await structure(request, state.id, entryId)).residues.some(
          (residue) => residue.component_type === "water",
        ),
    )
    .toBe(false);
  state = await project(request, state.id);
  await page.getByRole("button", { name: /Remove ions/ }).click();
  await expect
    .poll(
      async () =>
        (await structure(request, state.id, entryId)).residues.some(
          (residue) => residue.component_type === "ion",
        ),
    )
    .toBe(false);
  state = await project(request, state.id);

  await editor.getByRole("combobox", { name: "Chain", exact: true }).selectOption("1");
  await page.getByLabel("New chain name").fill("X");
  await page.getByRole("button", { name: "Apply name" }).click();
  await expect
    .poll(
      async () =>
        (await structure(request, state.id, entryId)).chains.find(
          (chain) => chain.id === 1,
        )?.name,
    )
    .toBe("X");
  state = await project(request, state.id);
  await page.getByLabel("Start").fill("100");
  await page.getByLabel("Step").fill("10");
  await page.getByRole("button", { name: /Renumber/ }).click();
  await expect
    .poll(async () =>
      (await structure(request, state.id, entryId)).residues
        .filter((residue) => residue.chain_id === 1)
        .map((residue) => residue.author_number),
    )
    .toEqual([100, 110, 120]);
  state = await project(request, state.id);

  await selectAtoms(page, entryId, [15]);
  const beforeAtomStructure = await structure(request, state.id, entryId);
  const beforeAtomMove = beforeAtomStructure.atoms.find(
    (atom) => atom.id === 15,
  )!.coordinates;
  // Generic numerical controls are retired; their captured command remains supported.
  const atomMove = await request.post(`/api/v1/projects/${state.id}/entries/${entryId}/transform`, { data: {
    expected_revision: state.revision, entry_id: entryId, scope: "selection",
    selection: { schema_version: 1, atoms: [{ structure_id: entryId, atom_id: 15 }], granularity: "atom", source: "inspector" },
    translation: [1, 0, 0], rotation_degrees: [0, 0, 0], pivot_mode: "selection_centroid", pivot: null,
  } });
  expect(atomMove.status()).toBe(200);
  const atomMoveProject = await atomMove.json() as ProjectRead;
  expect(atomMoveProject.revision).toBe(state.revision + 1);
  expect(atomMoveProject.entries[0].original_artifact_id).toBe(opened.state.entries[0].original_artifact_id);
  await expect
    .poll(
      async () =>
        (await structure(request, state.id, entryId)).atoms.find(
          (atom) => atom.id === 15,
        )!.coordinates[0],
    )
    .toBeCloseTo(beforeAtomMove[0] + 1, 8);
  state = await project(request, state.id);
  expect((await structure(request, state.id, entryId)).atoms.filter(atom => atom.id !== 15)).toEqual(beforeAtomStructure.atoms.filter(atom => atom.id !== 15));

  const beforeResidueMove = await structure(request, state.id, entryId);
  const movedResidueId = beforeResidueMove.atoms.find(atom => atom.id === 15)!.residue_id;
  expect(movedResidueId).not.toBeNull();
  const residueAtomIds = beforeResidueMove.atoms.filter(atom => atom.residue_id === movedResidueId).map(atom => atom.id);
  const residueMove = await request.post(`/api/v1/projects/${state.id}/entries/${entryId}/transform`, { data: {
    expected_revision: state.revision, entry_id: entryId, scope: "selection",
    selection: { schema_version: 1, atoms: residueAtomIds.map(atom_id => ({ structure_id: entryId, atom_id })), granularity: "residue", source: "inspector" },
    translation: [0.5, 0, 0], rotation_degrees: [0, 0, 0], pivot_mode: "selection_centroid", pivot: null,
  } });
  expect(residueMove.status()).toBe(200);
  expect((await residueMove.json() as ProjectRead).revision).toBe(state.revision + 1);
  await expect
    .poll(
      async () =>
        (await structure(request, state.id, entryId)).atoms.find(
          (atom) => atom.id === 10,
        )!.coordinates[0],
    )
    .toBeCloseTo(
      beforeResidueMove.atoms.find((atom) => atom.id === 10)!.coordinates[0] +
        0.5,
      8,
    );
  state = await project(request, state.id);
  const afterResidueMove = await structure(request, state.id, entryId);
  expect(afterResidueMove.atoms.filter(atom => !residueAtomIds.includes(atom.id))).toEqual(beforeResidueMove.atoms.filter(atom => !residueAtomIds.includes(atom.id)));
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded", { timeout: 30_000 });
  await page.getByRole("button", { name: new RegExp(`Undo: Translate ${residueAtomIds.length} selected atoms`) }).click();
  await expect.poll(async () => structure(request, state.id, entryId)).toEqual(beforeResidueMove);
  await page.getByRole("button", { name: /Undo: Translate 1 selected atoms/ }).click();
  await expect.poll(async () => structure(request, state.id, entryId)).toEqual(beforeAtomStructure);
  await page.getByRole("button", { name: /Redo: Translate 1 selected atoms/ }).click();
  await expect.poll(async () => structure(request, state.id, entryId)).toEqual(beforeResidueMove);
  await page.getByRole("button", { name: new RegExp(`Redo: Translate ${residueAtomIds.length} selected atoms`) }).click();
  await expect.poll(async () => structure(request, state.id, entryId)).toEqual(afterResidueMove);
  state = await project(request, state.id);
  await selectAtoms(page, entryId, [15]);
  await openMoreEditingTools(page, "Protein");

  await page.getByRole("button", { name: "Delete selected atoms" }).click();
  await expect
    .poll(async () => (await project(request, state.id)).entries[0].atom_ids)
    .not.toContain(15);
  await page.getByRole("button", { name: /Undo: Delete 1 atoms/ }).click();
  await expect
    .poll(async () => (await project(request, state.id)).entries[0].atom_ids)
    .toContain(15);
  state = await project(request, state.id);

  await selectAtoms(page, entryId, [7]);
  await openMoreEditingTools(page, "Protein");
  await page.getByRole("button", { name: "Delete selected residues" }).click();
  await expect
    .poll(
      async () =>
        (await structure(request, state.id, entryId)).residues.some(
          (residue) => residue.id === 2,
        ),
    )
    .toBe(false);
  await page.getByRole("button", { name: /Undo: Delete 1 residues/ }).click();
  await expect
    .poll(
      async () =>
        (await structure(request, state.id, entryId)).residues.some(
          (residue) => residue.id === 2,
        ),
    )
    .toBe(true);
  state = await project(request, state.id);

  await page
    .getByRole("combobox", { name: "Chain", exact: true })
    .selectOption("2");
  await page.getByRole("button", { name: "Delete chain" }).click();
  await expect
    .poll(
      async () =>
        (await structure(request, state.id, entryId)).chains.some(
          (chain) => chain.id === 2,
        ),
    )
    .toBe(false);
  await page.getByRole("button", { name: /Undo: Delete 1 chains/ }).click();
  await expect
    .poll(
      async () =>
        (await structure(request, state.id, entryId)).chains.some(
          (chain) => chain.id === 2,
        ),
    )
    .toBe(true);
  state = await project(request, state.id);
  await expect(page.locator(".viewer-error")).toBeHidden();
  await expectNonblankCanvas(page);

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
  const lockedStructure = await structure(request, state.id, entryId);
  await selectAtoms(page, entryId, lockedStructure.atoms.filter(atom => atom.residue_id === 1).map(atom => atom.id));
  await openResidues(page);
  await expect(editor.getByText("Unlock the entry before editing.", { exact: true })).toBeVisible();
  await expect(
    editor.getByRole("button", { name: "Mutate residue to ALA", exact: true }),
  ).toBeDisabled();

  await editor.getByRole("button", { name: "Close molecular editor" }).click();
  await page.getByRole("button", { name: "Import structures" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Import structures" });
  await dialog.locator('input[type="file"]').setInputFiles(AMBIGUOUS);
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(page.locator(".viewer-status")).toContainText(
    "2 visible / 2 loaded",
    { timeout: 30_000 },
  );
  state = await project(request, state.id);
  const ambiguous = state.entries.find(
    (entry) => entry.original_filename === "protein_models_altloc.pdb",
  );
  expect(ambiguous).toBeDefined();
  const ambiguousStructure = await structure(request, state.id, ambiguous!.id);
  const ambiguousResidue = ambiguousStructure.residues.find(residue => residue.component_type === "polymer")!;
  await selectAtoms(page, ambiguous!.id, ambiguousStructure.atoms.filter(atom => atom.residue_id === ambiguousResidue.id).map(atom => atom.id));
  await openResidues(page);
  await expect(editor.getByRole("button", { name: "Mutate residue to VAL", exact: true })).toBeDisabled();
  await expect(editor).toContainText("Mutation requires an unambiguous single-conformer residue");
  const revisionBeforeFailure = state.revision;
  // The duplicate legacy mutation form is retired; retain its exact API refusal too.
  const refused = await request.post(`/api/v1/projects/${state.id}/entries/${ambiguous!.id}/protein-edits`, { data: {
    expected_revision: revisionBeforeFailure, operation: "protein.residue.mutate", residue_id: ambiguousResidue.id, target_name: "VAL",
  } });
  expect(refused.status()).toBe(422);
  expect((await refused.json()).detail.message).toContain("exactly one conformer");
  expect((await project(request, state.id)).revision).toBe(
    revisionBeforeFailure,
  );
});

test("keeps protein editing usable in the mobile inspector", async ({
  page,
  request,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "mobile-chromium",
    "Responsive protein-editor coverage uses the mobile project.",
  );
  page.setDefaultTimeout(12_000);
  const complex = Buffer.from((await readFile(PROTEIN, "utf8")).replace(/^END\r?$/m, [
    "HETATM   23  C1  LIG L 301      30.000   0.000   0.000  1.00 10.00           C",
    "HETATM   24  O1  LIG L 301      31.400   0.000   0.000  1.00 10.00           O",
    "HETATM   25  H1  LIG L 301      29.000   0.000   0.000  1.00 10.00           H",
    "CONECT   23   24   25",
    "END",
  ].join("\n")));
  const opened = await openImportedProtein(page, request, testInfo, { name: "protein-hydrogen-complex.pdb", mimeType: "chemical/x-pdb", buffer: complex });
  const { entryId } = opened;

  const original = await structure(request, opened.state.id, entryId);
  await selectAtoms(page, entryId, original.atoms.filter(atom => atom.residue_id === 1).map(atom => atom.id));
  const inspector = await openResidues(page);
  await expect(inspector).toContainText("No rotamer search or automatic protein protonation");
  await inspector.getByText("Limits and chemistry", { exact: true }).click();
  await expect(inspector).toContainText("not complete protein preparation");
  await openMoreEditingTools(page, "Protein");
  await expect(inspector.getByLabel("Protein editor")).toBeVisible();
  await inspector.getByRole("combobox", { name: "Protein", exact: true }).selectOption(entryId);
  await inspector.getByRole("combobox", { name: "Chain", exact: true }).selectOption("1");
  await inspector.getByLabel("New chain name").fill("M");
  await inspector.getByRole("button", { name: "Apply name" }).click();
  await expect
    .poll(
      async () =>
        (await structure(request, opened.state.id, entryId)).chains.find(
          (chain) => chain.id === 1,
        )?.name,
    )
    .toBe("M");
  await expect(inspector.getByRole("region", { name: "Confirmed captured edit result" })).toContainText("protein.chain.rename");
  expect(
    await inspector.evaluate(
      (panel) => panel.scrollWidth <= panel.clientWidth,
    ),
  ).toBe(true);

  await test.step("Show the distinct hydrogen scopes on a complex and remove exactly its ligand H", async () => {
    const before = await structure(request, opened.state.id, entryId);
    const protein = before.residues.find(residue => residue.component_type === "polymer")!;
    const ligand = before.residues.find(residue => residue.component_type === "ligand")!;
    const ligandHydrogen = before.atoms.find(atom => atom.residue_id === ligand.id && atom.element === "H")!;
    const selected = [before.atoms.find(atom => atom.residue_id === protein.id)!.id,
      before.atoms.find(atom => atom.residue_id === ligand.id && atom.element === "C")!.id];
    await selectAtoms(page, entryId, selected);
    const tools = await openMoreEditingTools(page, "Protein");
    await tools.getByRole("combobox", { name: "Protein", exact: true }).selectOption(entryId);
    const add = tools.getByRole("button", { name: "Add H", exact: true });
    const remove = tools.getByRole("button", { name: "Remove H", exact: true });
    const scopes = tools.getByRole("group", { name: "Protein hydrogen scope" });
    await scopes.getByRole("button", { name: "Entire entry", exact: true }).click();
    await expect(add).toHaveAccessibleDescription(/Add H targets 4 polymer residues/);
    await expect(remove).toHaveAccessibleDescription("Remove 1 explicit H from 1 residue, including 1 H on nonpolymer residues.");

    await scopes.getByRole("button", { name: "Selected residues (2)", exact: true }).click();
    await expect(add).toBeDisabled();
    await expect(tools.getByText("To add H, select only polymer residues.")).toBeVisible();
    await expect(remove).toBeEnabled();
    const baseline = await project(request, opened.state.id);
    const captured = page.waitForRequest(input => input.method() === "POST" && input.url().endsWith(`/entries/${entryId}/protein-edits`));
    await remove.click();
    expect((await captured).postDataJSON()).toEqual({ operation: "protein.hydrogen.remove", expected_revision: baseline.revision,
      residue_ids: [protein.id, ligand.id].sort((a, b) => a - b) });
    await expect(inspector.getByRole("region", { name: "Confirmed captured edit result" })).toContainText("protein.hydrogen.remove");
    expect((await structure(request, opened.state.id, entryId)).atoms).toEqual(before.atoms.filter(atom => atom.id !== ligandHydrogen.id));
    await expect(remove).toHaveAccessibleDescription("This scope has no explicit H to remove.");
    await expect(remove).toBeDisabled();
    const source = await request.get(`/api/v1/artifacts/${baseline.entries[0].original_artifact_id}`);
    expect(source.ok()).toBe(true);
    expect(await source.body()).toEqual(complex);
  });
});
