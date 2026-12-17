import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import type { Project, StructureProjection } from "../../apps/web/src/api/types";
import type { SurfaceGeometry } from "../../apps/web/src/viewer/surface/protocol";
import { prepare } from "./support/interactions";
import { selectPair } from "./support/modeling";
import { closeSelectionTools, openLigandInformation, openSelectionTools, showEntries } from "./support/navigation";

interface NativeWall {
  surfaceId: string;
  representationRef?: string;
  installedGeometry?: SurfaceGeometry;
}

// Use the mesh installed by the production viewer. Recover geometric normals
// from triangle winding and compare against the fixture's own seed positions.
async function inspectWall(page: Page, surfaceId: string, seeds: number[][], radius: number) {
  return page.evaluate(({ surfaceId, seeds, radius }) => {
    const engine = window.interactionEngines.at(-1) as unknown as { surfaceBindings: Map<string, NativeWall> };
    const binding = [...engine.surfaceBindings.values()].find(item => item.surfaceId === surfaceId);
    if (!binding?.representationRef || !binding.installedGeometry) throw new Error("Wall has no installed representation");
    const { vertices, indices, evidence } = binding.installedGeometry;
    const point = (i: number) => Array.from(vertices.subarray(indices[i] * 3, indices[i] * 3 + 3));
    let invalid = 0, farthest = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const a = point(i), b = point(i + 1), c = point(i + 2);
      const center = a.map((x, k) => (x + b[k] + c[k]) / 3);
      const u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k]);
      const normal = u.map((_, k) => u[(k + 1) % 3] * v[(k + 2) % 3] - u[(k + 2) % 3] * v[(k + 1) % 3]);
      const distances = seeds.map(seed => {
        const delta = seed.map((x, k) => x - center[k]);
        return delta.reduce((sum, x, k) => sum + x * normal[k], 0) > 0 ? Math.hypot(...delta) : Infinity;
      });
      const nearest = Math.min(...distances);
      if (!(nearest <= radius)) invalid++;
      farthest = Math.max(farthest, nearest);
    }
    return { invalid, farthest, profile: evidence.pocketProfile, triangles: indices.length / 3 };
  }, { surfaceId, seeds, radius });
}

test("captures ligand-facing walls across entries and keeps independent sites through recapture and coordinate changes", async ({ page, request }, info) => {
  const initial = await prepare(page, request, [
    "tests/fixtures/complex/1stp.pdb", "tests/fixtures/interactions/aligned_ethanol.mol",
    "tests/fixtures/hydrogens/polar_hydrogens_protein.pdb",
  ], "Ligand-facing walls");
  const receptor = initial.entries.find(entry => entry.original_filename === "1stp.pdb")!;
  const ethanol = initial.entries.find(entry => entry.original_filename === "aligned_ethanol.mol")!;
  const path = `/api/v1/projects/${initial.id}`;
  const read = async () => await (await request.get(path)).json() as Project;
  const saved = async () => (await read()).entries.find(item => item.id === receptor.id)!.viewer_settings.surface_objects;
  const coordinates = async (entry: string, ids: number[]) => {
    const projection = await (await request.get(`${path}/entries/${entry}/structure`)).json() as StructureProjection;
    return ids.map(id => projection.structure.atoms.find(atom => atom.id === id)!.coordinates);
  };
  const biotin = Array.from({ length: 16 }, (_, i) => 902 + i);
  const ethanolPoints = await coordinates(ethanol.id, ethanol.atom_ids);
  const biotinPoints = await coordinates(receptor.id, biotin);
  const source = (structure_id: string, ids: number[], radius: number) => ({
    kind: "pocket", profile: "pocket-v2", radius, seed_atom_references: ids.map(atom_id => ({ structure_id, atom_id })),
  });
  const manager = page.getByRole("dialog", { name: "Surfaces", exact: true });
  const close = () => manager.getByRole("button", { name: "Close surfaces" }).click();
  const row = (id: string) => manager.locator(`.surface-object[data-surface-key='${JSON.stringify([receptor.id, id])}']`);
  const status = (id: string) => row(id).locator(".surface-object-status");
  const ready = (id: string) => expect(status(id)).toHaveAttribute("data-state", "ready");
  const seed = manager.getByRole("combobox", { name: "Ligand seed" });
  const owner = manager.getByRole("combobox", { name: "Surface receptor" });
  const create = manager.getByRole("button", { name: "Create pocket" });
  async function open(creating = false) {
    await page.getByRole("button", { name: "Style selection", exact: true }).click();
    await page.getByRole("dialog", { name: "Style selection", exact: true })
      .getByRole("button", { name: creating ? /^Create surface$/ : /^Manage surfaces/ }).click();
    if (creating) {
      await manager.getByRole("button", { name: "Around selection" }).click();
      await expect(manager.getByRole("combobox", { name: "Pocket mode" })).toHaveValue("pocket-v2");
      await expect(owner).toHaveValue("");
      await expect(create).toBeDisabled();
      await owner.selectOption(receptor.id);
    }
  }
  async function closeSheet() {
    const sheet = page.locator("aside.mobile-panel[role=dialog]:visible");
    if (await sheet.isVisible()) {
      await sheet.focus();
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
    }
  }
  async function visibility(show: boolean) {
    const browser = page.getByRole("region", { name: "Project browser", exact: true });
    if (!await browser.isVisible()) await page.getByRole("button", { name: /^(Expand project browser|Project browser)$/ }).click();
    await showEntries(page);
    await browser.getByRole("button", { name: `${show ? "Show" : "Hide"} ${ethanol.name}`, exact: true }).click();
    await expect(page.locator(".viewer-status")).toContainText(show ? "3 visible / 3 loaded" : "2 visible / 2 loaded");
    await closeSheet();
  }

  // An active ligand is sufficient to start without selecting any atoms.
  await expect(page.getByRole("button", { name: "Style selection", exact: true })).toBeEnabled();
  // A partial protein selection does not override the only active ligand.
  await selectPair(page, receptor.id, [1], info.project.name === "mobile-chromium");
  await open(true);
  await expect(seed.locator("option:checked")).toContainText(ethanol.name);
  await expect(seed.locator("option:checked")).toContainText("Active");
  await expect(manager.getByRole("button", { name: "Use current selection" })).toBeDisabled();
  await expect(manager.getByLabel("Surface creation radius")).toHaveValue("5");
  await create.click();
  await expect(manager.locator(".surface-object")).toHaveCount(1);
  const [first] = await saved();
  expect(first.source).toEqual(source(ethanol.id, ethanol.atom_ids, 5));
  await ready(first.id);
  const wall = await inspectWall(page, first.id, ethanolPoints, 5);
  expect(wall).toMatchObject({ invalid: 0, profile: "pocket-v2" });
  expect(wall.triangles).toBeGreaterThan(0);
  const visibleCount = () => page.evaluate(() => window.interactionEngines.at(-1)!.getRenderedAtomReferences().length);
  const before = await visibleCount();
  await row(first.id).getByRole("button", { name: "Inspect lining" }).click();
  const exit = page.getByRole("button", { name: "Exit inspection" });
  await expect(exit).toBeVisible();
  await expect.poll(visibleCount).toBeLessThan(before);
  await expect.poll(() => page.evaluate(id => {
    const engine = window.interactionEngines.at(-1) as unknown as {
      surfaceBindings: Map<string, NativeWall & { displayGeometry?: SurfaceGeometry }>;
    };
    const binding = [...engine.surfaceBindings.values()].find(item => item.surfaceId === id);
    return binding?.representationRef && binding.displayGeometry ? binding.displayGeometry.indices.length / 3 : 0;
  }, first.id)).toBe(wall.triangles);
  await page.locator(".viewer-tools-toggle").click();
  await expect(exit).toBeInViewport();
  await exit.press("Enter");
  await expect(exit).toBeHidden();
  await page.locator(".viewer-tools-toggle").click();
  await expect.poll(visibleCount).toBe(before);
  await expect(page.locator(".viewer-status")).toContainText("1 selected");
  expect(await saved()).toEqual([first]);

  const tools = await openSelectionTools(page);
  await tools.getByRole("button", { name: "Replace", exact: true }).click();
  await tools.getByRole("combobox", { name: "Select by", exact: true }).selectOption("residue_name");
  await tools.getByRole("textbox", { name: "Value", exact: true }).fill("BTN");
  await tools.getByRole("button", { name: "Apply query" }).click();
  await expect(tools.getByRole("status")).toHaveText("Selected 16 atoms.");
  await closeSelectionTools(page);
  await open(true);
  await expect(seed.locator("option:checked")).toContainText("Selection");
  await expect(seed.locator("option:checked")).toContainText(receptor.name);
  await expect(manager).toContainText("Other surfaces switched on");
  await manager.getByLabel("Surface creation radius").fill("3.5");
  await create.click();
  await expect(manager.locator(".surface-object")).toHaveCount(2);
  const second = (await saved()).find(item => item.id !== first.id)!;
  expect(second.source).toEqual(source(receptor.id, biotin, 3.5));
  await ready(first.id);
  await ready(second.id);
  const inner = await inspectWall(page, second.id, biotinPoints, 3.5);
  expect(inner).toMatchObject({ invalid: 0, profile: "pocket-v2" });
  expect(inner.triangles).toBeGreaterThan(0);
  await manager.locator(".surface-source-details > summary").click();
  await manager.getByLabel("Surface pocket radius").fill("6");
  await manager.getByRole("button", { name: "Apply source" }).click();
  await expect.poll(saved).toEqual([first, { ...second, source: source(receptor.id, biotin, 6) }]);
  await ready(second.id);
  const outer = await inspectWall(page, second.id, biotinPoints, 6);
  expect(outer.invalid).toBe(0);
  expect(outer.farthest).toBeGreaterThan(3.5);
  await close();

  const images: Buffer[] = [];
  // Navigation is installation-wide. Do not leave the next workspace
  // looking edge-on at its own fixture after these two inspection views.
  const initialCamera = await page.evaluate(() => window.interactionEngines.at(-1)!.getSessionCamera());
  expect(initialCamera).not.toBeNull();
  try {
    for (const [label, position] of [["front", [11, 2, 20]], ["side", [41, 2, -11]]] as const) {
      await page.evaluate(async position => {
        window.interactionEngines.at(-1)!.setSessionCamera({ mode: "orthographic", fov: Math.PI / 4,
          position: [...position], target: [11, 2, -11], up: [0, 1, 0], radius: 12 });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }, position);
      images.push(await page.locator(".molstar-host canvas").first().screenshot({ path: info.outputPath(`walls-${label}.png`) }));
    }
  } finally {
    await page.evaluate(camera => window.interactionEngines.at(-1)!.setSessionCamera(camera), initialCamera!);
  }
  expect(images[0].equals(images[1])).toBe(false);

  const panel = await openLigandInformation(page);
  await panel.getByRole("combobox", { name: "Entry", exact: true }).selectOption(receptor.id);
  await panel.getByRole("button", { name: "Choose", exact: true }).click();
  const chooser = page.getByRole("dialog", { name: "Choose ligand of interest" });
  await chooser.getByRole("radio", { name: /BTN 300 · chain A/ }).check();
  await chooser.getByRole("button", { name: "Use ligand" }).click();
  await expect(chooser).toBeHidden();
  await closeSheet();
  const assigned = await read();
  expect(assigned.entries.find(item => item.id === receptor.id)!.ligand_designation.atom_ids).toEqual(biotin);
  expect(assigned.entries.find(item => item.id === ethanol.id)!.ligand_designation).toEqual(ethanol.ligand_designation);
  const definitions = [first, { ...second, source: source(receptor.id, biotin, 6) }];
  expect(await saved()).toEqual(definitions);
  await visibility(false);
  await open();
  await expect(status(first.id)).toContainText(`Include ${ethanol.name}`);
  await ready(second.id);
  await close();
  await visibility(true);
  await open();
  await ready(first.id);
  await ready(second.id);
  await close();

  // The numerical transform is a service operation. Reload the real workspace
  // to ensure the stored references follow the new seed coordinates.
  const moved = await request.post(`${path}/entries/${ethanol.id}/transform`, { data: {
    expected_revision: (await read()).revision, entry_id: ethanol.id, scope: "structure",
    selection: { schema_version: 1, atoms: [], granularity: "atom", source: "inspector" },
    translation: [100, 0, 0], rotation_degrees: [0, 0, 0], pivot_mode: "structure_centroid", pivot: null,
  } });
  expect(moved.ok()).toBe(true);
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("3 visible / 3 loaded");
  await open();
  await expect(status(first.id)).toContainText("No ligand-facing wall within this radius");
  await ready(second.id);
  expect(await saved()).toEqual(definitions);
  await row(first.id).locator(".surface-object-label").click();
  await manager.locator(".surface-source-details > summary").click();
  await seed.selectOption({ label: await seed.locator("option").filter({ hasText: "BTN 300" }).innerText() });
  expect(await saved()).toEqual(definitions);
  await manager.getByRole("button", { name: "Apply source" }).click();
  await expect.poll(saved).toEqual([{ ...first, source: source(receptor.id, biotin, 5) }, definitions[1]]);
  await ready(first.id);
  await ready(second.id);
});

test("prefers the selected complete molecule within a shared display component over another active molecule", async ({ page, request, isMobile }) => {
  const project = await prepare(page, request, [
    { name: "pair.smi", mimeType: "chemical/x-daylight-smiles", buffer: Buffer.from("CC.CO pair\n") },
    { name: "receptor.pdb", mimeType: "chemical/x-pdb", buffer: readFileSync("tests/fixtures/formats/protein_editing.pdb") },
  ], "Pocket molecule boundary");
  const pair = project.entries.find(entry => entry.source_format !== "pdb")!;
  const receptor = project.entries.find(entry => entry.source_format === "pdb")!;
  const path = `/api/v1/projects/${project.id}`;
  const entryUrl = `${path}/entries/${pair.id}`;
  const candidates = await (await request.get(`${entryUrl}/pocket-seeds`, {
    params: { expected_artifact_id: pair.current_artifact_id! },
  })).json() as { candidates: { atom_ids: number[] }[] };
  const [first, second] = candidates.candidates;
  expect(candidates.candidates).toHaveLength(2);
  const panel = await openLigandInformation(page);
  await panel.getByRole("combobox", { name: "Entry", exact: true }).selectOption(pair.id);
  await panel.getByRole("button", { name: "Choose", exact: true }).click();
  const chooser = page.getByRole("dialog", { name: "Choose ligand of interest" });
  await chooser.getByRole("radio").first().check();
  await chooser.getByRole("button", { name: "Use ligand" }).click();
  await expect(chooser).toBeHidden();
  if (isMobile) await page.keyboard.press("Escape");
  await selectPair(page, pair.id, second.atom_ids, isMobile);
  await page.getByRole("button", { name: "Style selection", exact: true }).click();
  await page.getByRole("dialog", { name: "Style selection", exact: true })
    .getByRole("button", { name: "Create surface", exact: true }).click();
  const manager = page.getByRole("dialog", { name: "Surfaces", exact: true });
  await manager.getByRole("button", { name: "Around selection" }).click();
  await expect(manager.getByLabel("Ligand seed").locator("option:checked")).toContainText("Selection");
  await manager.getByRole("button", { name: "Create pocket", exact: true }).click();
  await expect(manager.locator(".surface-object")).toHaveCount(1);
  const saved = await (await request.get(path)).json() as Project;
  expect(saved.entries.find(item => item.id === pair.id)!.ligand_designation.atom_ids).toEqual(first.atom_ids);
  expect(saved.entries.find(item => item.id === receptor.id)!.viewer_settings.surface_objects[0].source).toEqual({
    kind: "pocket", profile: "pocket-v2", radius: 5,
    seed_atom_references: second.atom_ids.map(atom_id => ({ structure_id: pair.id, atom_id })),
  });
});
