import { closeSelectionTools, openSelectionTools } from "./support/navigation";
import { resolve } from "node:path";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from "@playwright/test";

const PROTEIN = resolve("tests/fixtures/formats/protein_models_altloc.pdb");

interface Atom {
  id: number;
  coordinates: [number, number, number];
}

interface ProjectRead {
  id: string;
  name: string;
  revision: number;
  history: { undo_description: string | null; redo_description: string | null };
  entries: {
    id: string;
    name: string;
    current_artifact_id: string;
    original_artifact_id: string;
    locked: boolean;
  }[];
}

async function currentProject(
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
): Promise<Atom[]> {
  const response = await request.get(
    `/api/v1/projects/${projectId}/entries/${entryId}/structure`,
  );
  expect(response.status()).toBe(200);
  return ((await response.json()) as { structure: { atoms: Atom[] } }).structure
    .atoms;
}

async function openProject(
  page: Page,
  request: APIRequestContext,
  testInfo: TestInfo,
): Promise<ProjectRead> {
  const created = await request.post("/api/v1/projects", {
    data: { name: `Coordinate editing ${testInfo.project.name} ${Date.now()}` },
  });
  const project = (await created.json()) as ProjectRead;
  await page.goto("/");
  await page.getByRole("button", { name: "Projects" }).click();
  await page
    .getByRole("dialog", { name: "Projects" })
    .getByRole("button", { name: new RegExp(`^${project.name}`) })
    .click();
  await page.getByRole("button", { name: "Import structures" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Import structures" });
  await dialog.locator('input[type="file"]').setInputFiles(PROTEIN);
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  let state = await currentProject(request, project.id);
  const duplicated = await request.post(
    `/api/v1/projects/${project.id}/entries/${state.entries[0].id}/duplicate`,
    { data: { expected_revision: state.revision } },
  );
  expect(duplicated.status()).toBe(200);
  state = (await duplicated.json()) as ProjectRead;
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText(
    "2 visible / 2 loaded",
    { timeout: 30_000 },
  );
  await expect(page.locator(".viewer-error")).toBeHidden();
  return state;
}

async function selectAtomReferences(
  page: Page,
  references: { entryId: string; atomId: number }[],
): Promise<void> {
  await openSelectionTools(page);
  const tools = page.getByRole("dialog", { name: "Selection tools", exact: true });
  const mode = tools.getByRole("group", { name: "Selection operation mode" });
  await mode.getByRole("button", { name: "Replace", exact: true }).click();
  await tools.getByLabel("Select by").selectOption("atom_reference");
  for (let index = 0; index < references.length; index += 1) {
    if (index === 1) await mode.getByRole("button", { name: "Add", exact: true }).click();
    await tools
      .getByLabel("Value")
      .fill(`${references[index].entryId}:${references[index].atomId}`);
    await tools.getByRole("button", { name: "Apply query" }).click();
    await expect(tools.getByRole("status")).toHaveText(`Selected ${index + 1} ${index === 0 ? "atom" : "atoms"}.`);
  }
  await expect(tools.getByLabel("Current selection summary")).toContainText(
    `Atoms${references.length}`,
  );
  await closeSelectionTools(page);
}

async function expectNonblankCanvas(page: Page): Promise<void> {
  const canvas = page.locator(".molstar-host canvas").first();
  await expect(canvas).toBeVisible();
  const pixelSum = await canvas.evaluate((element: HTMLCanvasElement) => {
    const context = element.getContext("webgl2") ?? element.getContext("webgl");
    if (!context) return 0;
    const pixel = new Uint8Array(4);
    let sum = 0;
    for (let x = 1; x < 10; x += 1) {
      for (let y = 1; y < 10; y += 1) {
        context.readPixels(
          Math.floor((element.width * x) / 10),
          Math.floor((element.height * y) / 10),
          1,
          1,
          context.RGBA,
          context.UNSIGNED_BYTE,
          pixel,
        );
        sum += pixel[0] + pixel[1] + pixel[2] + pixel[3];
      }
    }
    return sum;
  });
  expect(pixelSum).toBeGreaterThan(0);
}

test("edits coordinates, reverses gestures, and validates protein superposition", async ({
  page,
  request,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium",
    "The complete coordinate editor uses the desktop three-panel workspace.",
  );
  test.setTimeout(150_000);
  let project = await openProject(page, request, testInfo);
  const [moving, reference] = project.entries;
  const before = await atoms(request, project.id, moving.id);
  const referenceBefore = await atoms(request, project.id, reference.id);
  const referenceArtifact = reference.current_artifact_id;

  const canvas = page.locator(".molstar-host canvas").first();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  await canvas.dragTo(canvas, {
    sourcePosition: { x: box!.width * 0.4, y: box!.height * 0.5 },
    targetPosition: { x: box!.width * 0.6, y: box!.height * 0.55 },
  });
  expect(await atoms(request, project.id, moving.id)).toEqual(before);

  // Generic numerical and superposition UI is retired; retain the existing service/history contract.
  const transformResponse = await request.post(`/api/v1/projects/${project.id}/entries/${moving.id}/transform`, { data: {
    expected_revision: project.revision, entry_id: moving.id, scope: "structure",
    selection: { schema_version: 1, atoms: [], granularity: "atom", source: "inspector" },
    translation: [4, 0, 0], rotation_degrees: [0, 0, 37], pivot_mode: "structure_centroid", pivot: null,
  } });
  expect(transformResponse.status()).toBe(200);
  project = await currentProject(request, project.id);
  expect(project.revision).toBe(3);
  expect(project.history.undo_description).toBe(`Transform structure in ${moving.name}`);
  expect(project.entries.find(entry => entry.id === moving.id)?.original_artifact_id).toBe(moving.original_artifact_id);
  expect(
    project.entries.find((entry) => entry.id === reference.id)
      ?.current_artifact_id,
  ).toBe(referenceArtifact);
  const transformed = await atoms(request, project.id, moving.id);
  expect(transformed).not.toEqual(before);
  const center = [0, 1, 2].map(axis => before.reduce((sum, atom) => sum + atom.coordinates[axis], 0) / before.length);
  const radians = 37 * Math.PI / 180;
  transformed.forEach((atom, index) => {
    expect(atom.id).toBe(before[index].id);
    const [x, y, z] = before[index].coordinates;
    expect(atom.coordinates[0]).toBeCloseTo(center[0] + Math.cos(radians) * (x - center[0]) - Math.sin(radians) * (y - center[1]) + 4, 9);
    expect(atom.coordinates[1]).toBeCloseTo(center[1] + Math.sin(radians) * (x - center[0]) + Math.cos(radians) * (y - center[1]), 9);
    expect(atom.coordinates[2]).toBeCloseTo(z, 9);
  });
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("2 visible / 2 loaded", { timeout: 30_000 });
  await expect(page.locator(".viewer-error")).toBeHidden();
  await expectNonblankCanvas(page);

  await page.getByRole("button", { name: /Undo: Transform structure/ }).click();
  await expect
    .poll(async () => atoms(request, project.id, moving.id))
    .toEqual(before);
  await page.getByRole("button", { name: /Redo: Transform structure/ }).click();
  await expect
    .poll(async () => atoms(request, project.id, moving.id))
    .toEqual(transformed);

  await selectAtomReferences(page, [{ entryId: moving.id, atomId: 1 }]);
  const revisionBeforeGesture = (await currentProject(request, project.id))
    .revision;
  const gestureResponse = await request.post(`/api/v1/projects/${project.id}/entries/${moving.id}/transform`, { data: {
    expected_revision: revisionBeforeGesture, entry_id: moving.id, scope: "selection",
    selection: { schema_version: 1, atoms: [{ structure_id: moving.id, atom_id: 1 }], granularity: "atom", source: "inspector" },
    translation: [1.5, 0, 0], rotation_degrees: [0, 0, 0], pivot_mode: "structure_centroid", pivot: null,
  } });
  expect(gestureResponse.status()).toBe(200);
  await expect
    .poll(async () => (await currentProject(request, project.id)).revision)
    .toBe(revisionBeforeGesture + 1);
  const afterGesture = await atoms(request, project.id, moving.id);
  expect(afterGesture[0].coordinates[0]).toBeCloseTo(
    transformed[0].coordinates[0] + 1.5,
    9,
  );
  expect(afterGesture[1]).toEqual(transformed[1]);
  expect((await currentProject(request, project.id)).history.undo_description).toBe(`Translate 1 selected atoms in ${moving.name}`);
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("2 visible / 2 loaded", { timeout: 30_000 });
  await page
    .getByRole("button", { name: /Undo: Translate 1 selected atoms/ })
    .click();
  await expect
    .poll(async () => atoms(request, project.id, moving.id))
    .toEqual(transformed);

  project = await currentProject(request, project.id);
  const fit = await request.post(`/api/v1/projects/${project.id}/superpositions`, { data: {
    expected_revision: project.revision, moving_entry_id: moving.id, reference_entry_id: reference.id, mode: "backbone",
    selection: { schema_version: 1, atoms: [], granularity: "atom", source: "inspector" },
  } });
  expect(fit.status()).toBe(200);
  const report = (await fit.json()).report as { atom_count: number; rmsd: number };
  expect(report.atom_count).toBe(5);
  expect(report.rmsd).toBeLessThan(1e-9);
  expect(report.rmsd.toFixed(4)).toBe("0.0000");
  expect((await currentProject(request, project.id)).entries.find(entry => entry.id === reference.id)?.current_artifact_id).toBe(referenceArtifact);
  const aligned = await atoms(request, project.id, moving.id);
  aligned.forEach((atom, index) => {
    atom.coordinates.forEach((value, axis) => {
      expect(value).toBeCloseTo(referenceBefore[index].coordinates[axis], 9);
    });
  });
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("2 visible / 2 loaded", { timeout: 30_000 });

  await selectAtomReferences(page, [
    ...[1, 2, 3].map((atomId) => ({ entryId: moving.id, atomId })),
    ...[1, 2, 4].map((atomId) => ({ entryId: reference.id, atomId })),
  ]);
  project = await currentProject(request, project.id);
  const beforeRefusal = project;
  const refused = await request.post(`/api/v1/projects/${project.id}/superpositions`, { data: {
    expected_revision: project.revision, moving_entry_id: moving.id, reference_entry_id: reference.id, mode: "selection",
    selection: { schema_version: 1, atoms: [...[1, 2, 3].map(atom_id => ({ structure_id: moving.id, atom_id })),
      ...[1, 2, 4].map(atom_id => ({ structure_id: reference.id, atom_id }))], granularity: "atom", source: "inspector" },
  } });
  expect(refused.status()).toBe(422);
  expect((await refused.json()).detail.message).toContain("equal protein identities");
  expect(await currentProject(request, project.id)).toEqual(beforeRefusal);

  project = await currentProject(request, project.id);
  const locked = await request.post(
    `/api/v1/projects/${project.id}/entries/${moving.id}/lock`,
    { data: { expected_revision: project.revision, value: true } },
  );
  expect(locked.status()).toBe(200);
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText(
    "2 visible / 2 loaded",
    { timeout: 30_000 },
  );
  const lockedState = await currentProject(request, project.id);
  const lockedRefusal = await request.post(`/api/v1/projects/${project.id}/entries/${moving.id}/transform`, { data: {
    expected_revision: lockedState.revision, entry_id: moving.id, scope: "structure", translation: [1, 0, 0],
    rotation_degrees: [0, 0, 0], pivot_mode: "structure_centroid", pivot: null,
  } });
  expect(lockedRefusal.status()).toBe(422);
  expect((await lockedRefusal.json()).detail.message).toContain("Unlock");
  expect(await currentProject(request, project.id)).toEqual(lockedState);
  expect(await atoms(request, project.id, moving.id)).toEqual(aligned);
  expect(lockedState.entries.find(entry => entry.id === moving.id)?.original_artifact_id).toBe(moving.original_artifact_id);
});
