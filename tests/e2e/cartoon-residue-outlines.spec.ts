import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { MolecularAtom, Project, StructureProjection } from "../../apps/web/src/api/types";
import type * as OutlineHarness from "../../apps/web/src/test/residueOutlineHarness";
import type { ViewerStructure } from "../../apps/web/src/viewer/MolecularViewer";
import { frameFixture, prepare } from "./support/interactions";
import { observe, selectPair } from "./support/modeling";
import { closeSelectionTools, openSelectionTools } from "./support/navigation";

function picture(page: Page) {
  return page.evaluate(async () => {
    const path = "/src/test/residueOutlineHarness.ts";
    const { residueOutlineScene } = await import(/* @vite-ignore */ path) as typeof OutlineHarness;
    return residueOutlineScene(window.interactionEngines.at(-1)!);
  });
}

async function pickingMode(page: Page, mode: "atom" | "residue") {
  const compact = page.getByRole("combobox", { name: "Viewer picking mode", exact: true });
  if (await compact.isVisible()) await compact.selectOption(mode);
  else await page.getByRole("button", { name: mode === "atom" ? "Pick atoms" : "Pick residues", exact: true }).click();
}

const signature = (points: readonly number[][]) => points.map(point =>
  point.map(value => Math.round(value * 1000)).join(",")).sort();
const coordinates = (atoms: MolecularAtom[]) => signature(atoms.filter(atom => atom.element !== "H").map(atom => atom.coordinates));

async function configureCartoon(page: Page, request: APIRequestContext, project: Project) {
  const [entry] = project.entries;
  const path = `/api/v1/projects/${project.id}/entries/${entry.id}`;
  const response = await request.put(`${path}/viewer-settings`, { data: {
    expected_revision: project.revision,
    settings: { ...entry.viewer_settings,
      components: { ...entry.viewer_settings.components, hydrogens: false },
      representations: [{ id: "residue-ribbon", style: "cartoon", color_by: "chain", custom_color: "#3b82f6", opacity: 1 }],
    },
  } });
  expect(response.ok()).toBe(true);
  const styled = await response.json() as Project;
  const projection = await (await request.get(`${path}/structure`)).json() as StructureProjection;
  await page.reload();
  await frameFixture(page);
  return { entry, path, styled, projection };
}

test("shows passive cartoon residue outlines and exact 1FJS insertion-code feedback", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const mobile = info.project.name === "mobile-chromium";
  const project = await prepare(page, request, ["tests/fixtures/complex/1fjs.cif"], "Cartoon residue feedback");
  const { entry, path, styled, projection } = await configureCartoon(page, request, project);
  const chain = projection.structure.chains.find(value => value.name === "A")!;
  const targets = ["A", "B"].map(insertion => {
    const residue = projection.structure.residues.find(value => value.chain_id === chain.id
      && value.author_number === 131 && value.insertion_code === insertion)!;
    const atoms = projection.structure.atoms.filter(atom => atom.residue_id === residue.id);
    return { residue, atoms, trace: atoms.find(atom => atom.name === "CA")! };
  });
  expect(targets.map(value => value.residue.name)).toEqual(["LEU", "MET"]);
  if (!mobile) {
    const dark = page.getByRole("button", { name: "Use dark theme", exact: true });
    if (await dark.count()) await dark.click();
  }
  await page.evaluate(atoms => window.interactionEngines.at(-1)!.focusAtoms(atoms), targets.map(value => ({
    structure_id: entry.id, atom_id: value.trace.id,
  })));
  await observe(page);
  const coordinate = (index: number) => page.evaluate(async ({ entryId, point, atomIds }) => {
    const modulePath = "/src/test/residueOutlineHarness.ts";
    const { cartoonPickPixel } = await import(/* @vite-ignore */ modulePath) as typeof OutlineHarness;
    return cartoonPickPixel(window.interactionEngines.at(-1)!, point, entryId, atomIds);
  }, { entryId: entry.id, point: targets[index].trace.coordinates, atomIds: targets[index].atoms.map(atom => atom.id) });
  const canvas = page.locator(".molstar-host canvas").first();
  const outside = async () => { await page.mouse.move(1, 1); };
  const footer = page.getByTestId("viewer-atom-information");
  const requests: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/structure") || (path.startsWith(`/api/v1/projects/${project.id}`)
      && ["POST", "PUT", "DELETE", "PATCH"].includes(request.method()))) requests.push(path);
  });
  const camera = (await picture(page)).camera;
  const expectSelection = async (atoms: MolecularAtom[]) => {
    await expect.poll(async () => signature((await picture(page)).selected.flatMap(layer => layer.points)))
      .toEqual(coordinates(atoms));
    expect((await picture(page)).selected.every(layer => !layer.pickable)).toBe(true);
    const bonds = internalBonds(projection, atoms);
    if (atoms.length) expect(bonds.length).toBeGreaterThan(0);
    expect(bondSignature((await picture(page)).selectedBonds)).toEqual(bonds);
  };
  await pickingMode(page, "residue");
  if (!mobile) {
    for (let index = 0; index < targets.length; index++) {
      const { residue, atoms } = targets[index];
      await canvas.hover({ position: await coordinate(index) });
      await expect(footer).toContainText(`${residue.name} 131${residue.insertion_code} · chain A`);
      await expect.poll(async () => signature((await picture(page)).hovered.flatMap(layer => layer.points)))
        .toEqual(coordinates(atoms));
      expect((await picture(page)).hovered.every(layer => !layer.pickable)).toBe(true);
      expect(bondSignature((await picture(page)).hoveredBonds)).toEqual(internalBonds(projection, atoms));
    }
    const bounds = (await canvas.boundingBox())!;
    await page.mouse.move(bounds.x + 12, bounds.y + 12);
    await expect.poll(async () => (await picture(page)).hovered).toEqual([]);
    await expect.poll(async () => (await picture(page)).hover).toBeNull();
  }
  const firstPixel = await coordinate(0);
  if (mobile) await canvas.tap({ position: firstPixel });
  else await canvas.click({ position: firstPixel });
  await outside();
  await expectSelection(targets[0].atoms);

  await pickingMode(page, "atom");
  if (!mobile) {
    await selectPair(page, entry.id, targets.map(target => target.trace.id), mobile);
    const geometry = page.getByTestId("viewer-selection-geometry");
    await expect(geometry).toContainText("Distance");
    const readout = await geometry.textContent();
    await canvas.hover({ position: await coordinate(1) });
    await expect(footer).toContainText("MET 131B · chain A");
    await expect(geometry).toHaveText(readout!);
    expect((await picture(page)).hovered).toEqual([]);
    await outside();
    await expect.poll(async () => (await picture(page)).hover).toBeNull();
  }

  const sequence = page.getByRole("region", { name: "Protein sequence viewer", exact: true });
  const row = sequence.locator(".sequence-chain-row").first();
  const order = projection.structure.residues.filter(residue => residue.chain_id === chain.id && residue.component_type === "polymer");
  const index = order.findIndex(residue => residue.id === targets[0].residue.id);
  await row.locator(".sequence-residue-scroll").evaluate((element, index) => {
    const stride = element.querySelector(".sequence-residue-item")!.getBoundingClientRect().width;
    element.scrollLeft = Math.max(0, (index - 1) * stride);
  }, index);
  const first = sequence.getByRole("button", { name: /^LEU 131A · chain A/ });
  const second = sequence.getByRole("button", { name: /^MET 131B · chain A/ });
  await first.click();
  await expectSelection(targets[0].atoms);
  await second.click({ modifiers: ["Shift"] });
  await expectSelection(targets.flatMap(target => target.atoms));
  await page.screenshot({ path: info.outputPath("selected-cartoon-residue-atoms.png") });
  await first.click({ modifiers: ["Alt"] });
  await expectSelection(targets[1].atoms);
  expect((await picture(page)).camera).toEqual(camera);
  expect(requests).toEqual([]);
  if (!mobile) {
    const before = page.viewportSize()!;
    await page.setViewportSize({ width: 700, height: before.height });
    await expectSelection(targets[1].atoms);
    await page.setViewportSize(before);
    await expectSelection(targets[1].atoms);
  }
  const tools = await openSelectionTools(page);
  await tools.getByRole("button", { name: "Clear selection", exact: true }).click();
  await closeSelectionTools(page);
  await expectSelection([]);
  const current = await (await request.get(`/api/v1/projects/${project.id}`)).json() as Project;
  expect(current.revision).toBe(styled.revision);
  expect(current.entries[0].viewer_settings).toEqual(styled.entries[0].viewer_settings);

  if (!mobile) {
    const detail = targets[0].atoms.find(atom => atom.name === "CD1")!;
    const update = await request.post(`/api/v1/projects/${project.id}/selection-representations`, { data: {
      expected_revision: current.revision,
      selection: { schema_version: 1, atoms: [{ structure_id: entry.id, atom_id: detail.id }],
        granularity: "atom", source: "project" },
      action: "apply", style: "ball-and-stick",
    } });
    expect(update.ok()).toBe(true);
    const atomic = await update.json() as Project;
    await page.reload();
    await frameFixture(page);
    await page.evaluate(reference => window.interactionEngines.at(-1)!.focusAtoms([reference]), {
      structure_id: entry.id, atom_id: detail.id,
    });
    await observe(page);
    await page.evaluate(async () => {
      const harness = "/src/test/viewerHoverHarness.ts";
      const { observeHover } = await import(/* @vite-ignore */ harness);
      window.hoverObservation = observeHover(window.interactionEngines.at(-1)!);
    });
    for (const mode of ["atom", "residue"] as const) {
      await pickingMode(page, mode);
      // A mode change retires hover. Observe a new in-canvas sample before
      // re-entering the same native pixel.
      const count = await page.evaluate(() => window.hoverObservation.inspect().hoverSamples);
      const background = await page.evaluate(async () => {
        const harness = "/src/test/residueOutlineHarness.ts";
        const { emptyPickPixel } = await import(/* @vite-ignore */ harness) as typeof OutlineHarness;
        return emptyPickPixel(window.interactionEngines.at(-1)!);
      });
      await canvas.hover({ position: background });
      await expect.poll(() => page.evaluate(() => window.hoverObservation.inspect().hoverSamples))
        .toBeGreaterThan(count);
      await expect.poll(async () => (await picture(page)).hover).toBeNull();
      const directPixel = await page.evaluate(async ({ entryId, atom }) => {
        const harness = "/src/test/selectionGestureHarness.ts";
        const { atomPickPixel } = await import(/* @vite-ignore */ harness);
        const reference = { structure_id: entryId, atom_id: atom.id };
        return atomPickPixel(window.interactionEngines.at(-1)!, window.editingPicks.point(atom.coordinates), reference);
      }, { entryId: entry.id, atom: detail });
      await canvas.hover({ position: directPixel });
      try {
        await expect.poll(async () => (await picture(page)).hover).toEqual({ structure_id: entry.id, atom_id: detail.id });
        await expect(footer).toContainText("C CD1 · LEU 131A · chain A");
      } catch (error) {
        console.error("Direct native atom observation", JSON.stringify(await page.evaluate(() => window.hoverObservation.inspect())));
        throw error;
      }
      expect((await picture(page)).hovered).toEqual([]);
      if (mode === "residue") {
        // Apply persisted appearance without moving the pointer off the actual
        // atom hit. Local styling retires its representation but keeps its model.
        const reference = { structure_id: entry.id, atom_id: detail.id };
        const previous = await page.evaluate(() => window.hoverObservation.inspect());
        const hidden = await request.post(`/api/v1/projects/${project.id}/selection-channel-appearance`, { data: {
          expected_revision: atomic.revision,
          selection: { schema_version: 1, atoms: [reference], granularity: "atom", source: "project" },
          channel: "atomic", visibility: "hide",
        } });
        expect(hidden.ok()).toBe(true);
        const persisted = await hidden.json() as Project;
        const settings = persisted.entries[0].viewer_settings;
        expect(settings.selection_hidden_atoms).toContain(detail.id);
        await page.evaluate(async ({ entryId, settings }) => {
          const engine = window.interactionEngines.at(-1)!;
          const { structures } = engine as unknown as { structures: ViewerStructure[] };
          await engine.syncStructures(structures.map(source => source.entryId === entryId ? { ...source, settings } : source));
        }, { entryId: entry.id, settings });
        await expect.poll(async () => (await picture(page)).hover).toBeNull();
        const baseline = await page.evaluate(() => window.hoverObservation.inspect());
        expect(baseline.generation).toBeGreaterThan(previous.generation);
        expect(baseline.boundGeneration).toBe(baseline.generation);
        expect(baseline.busy).toBe(false);
        await page.keyboard.down("Shift");
        try {
          await expect.poll(() => page.evaluate(() => window.hoverObservation.inspect().hoverSamples))
            .toBeGreaterThan(baseline.hoverSamples);
          const replay = await page.evaluate(() => window.hoverObservation.inspect());
          expect(replay.lastHover?.atoms).toEqual([reference]);
          expect(replay.atomHoverPublications).toBe(baseline.atomHoverPublications);
          expect(replay.resolutions).toBe(baseline.resolutions);
          expect(replay.atomHover).toBeNull();
          expect(replay.target).toEqual([]);
          expect(replay.highlighted).toEqual([]);
        } finally {
          await page.keyboard.up("Shift");
        }
      }
      await outside();
    }
  }
});

test("keeps same-numbered 2REG residues distinct through selection and polymer visibility", async ({ page, request }, info) => {
  test.setTimeout(90_000);
  const project = await prepare(page, request, ["tests/fixtures/interactions/2reg-original.pdb"], "Chain-specific outlines");
  const { projection, styled } = await configureCartoon(page, request, project);
  const selectedPoints = async () => signature((await picture(page)).selected.flatMap(layer => layer.points));
  const sequence = page.getByRole("region", { name: "Protein sequence viewer", exact: true });
  const control = (chain: string) => sequence.getByRole("button", { name: new RegExp(`^GLU 29 · chain ${chain} `) });
  const members = ["A", "B"].map(name => {
    const chain = projection.structure.chains.find(chain => chain.name === name)!;
    const residue = projection.structure.residues.find(residue => residue.chain_id === chain.id && residue.author_number === 29)!;
    return projection.structure.atoms.filter(atom => atom.residue_id === residue.id);
  });
  expect(coordinates(members[0])).not.toEqual(coordinates(members[1]));
  await pickingMode(page, "atom");
  for (const [index, chain] of ["A", "B"].entries()) {
    const button = control(chain);
    if (info.project.name === "mobile-chromium") await button.tap();
    else await button.click();
    await expect.poll(selectedPoints).toEqual(coordinates(members[index]));
  }
  const revision = await (await request.get(`/api/v1/projects/${project.id}`)).json() as Project;
  expect(revision.revision).toBe(styled.revision);
  await page.getByRole("button", { name: "Open viewer controls", exact: true }).click();
  const protein = page.getByRole("checkbox", { name: "protein", exact: true });
  await protein.click();
  await expect.poll(selectedPoints).toEqual([]);
  await expect.poll(async () => (await picture(page)).hover).toBeNull();
  await protein.click();
  await expect.poll(selectedPoints).toEqual(coordinates(members[1]));
});

const bondSignature = (bonds: readonly (readonly number[][])[]) =>
  bonds.map(points => signature(points).join(" / ")).sort();

function internalBonds(projection: StructureProjection, atoms: MolecularAtom[]) {
  const positions = new Map(atoms.filter(atom => atom.element !== "H").map(atom => [atom.id, atom]));
  return bondSignature(projection.structure.bonds.flatMap(bond => {
    const a = positions.get(bond.atom_1_id), b = positions.get(bond.atom_2_id);
    return a && b && a.residue_id === b.residue_id ? [[a.coordinates, b.coordinates]] : [];
  }));
}

test("picks fresh Lines residues and single ions with exact internal bonds and no persistent styling", async ({ page, request, isMobile }) => {
  test.setTimeout(120_000);
  const sample = [
    "ATOM      1  N   ALA A  13      22.637   5.768  11.762  1.00 44.60           N",
    "ATOM      2  CA  ALA A  13      23.655   4.852  11.146  1.00 44.15           C",
    "ATOM      3  C   ALA A  13      24.276   5.552   9.942  1.00 43.61           C",
    "ATOM      4  O   ALA A  13      23.942   5.192   8.794  1.00 43.25           O",
    "ATOM      5  CB  ALA A  13      22.855   3.616  10.672  1.00 44.78           C",
    "HETATM    6 ZN    ZN A 201      27.000   3.616  10.672  1.00 10.00          ZN",
    "HETATM    7  O   HOH A 301      27.000   8.616  10.672  1.00 10.00           O",
    "CONECT    1    2", "CONECT    2    3    5", "CONECT    3    4", "END", "",
  ].join("\n");
  const project = await prepare(page, request, [{ name: "atoms.pdb", mimeType: "chemical/x-pdb", buffer: Buffer.from(sample) }], "Lines and ions");
  const [entry] = project.entries;
  expect(entry.viewer_settings.representations.map(rep => rep.style)).toEqual(["line"]);
  const path = `/api/v1/projects/${project.id}`;
  const projection = await (await request.get(`${path}/entries/${entry.id}/structure`)).json() as StructureProjection;
  expect(projection.structure.atoms).toHaveLength(7);
  await frameFixture(page);
  await pickingMode(page, "residue");
  // The expanded touch controls cover part of this fitted residue.
  if (isMobile) {
    await page.getByRole("button", { name: "Collapse viewer tools" }).tap();
    await expect(page.getByRole("button", { name: "Restore viewer tools" })).toBeVisible();
  }
  const canvas = page.locator(".molstar-host canvas").first();
  for (const [name, count] of [["ALA", 5], ["ZN", 1], ["HOH", 1]] as const) {
    const residue = projection.structure.residues.find(item => item.name === name)!;
    const atoms = projection.structure.atoms.filter(atom => atom.residue_id === residue.id);
    expect(atoms).toHaveLength(count);
    const bonds = internalBonds(projection, atoms);
    expect(bonds).toHaveLength(count - 1);
    const position = await page.evaluate(async ({ entryId, point, ids }) => {
      const path = "/src/test/residueOutlineHarness.ts";
      const { residuePickPixel } = await import(/* @vite-ignore */ path) as typeof OutlineHarness;
      return residuePickPixel(window.interactionEngines.at(-1)!, point, entryId, ids);
    }, { entryId: entry.id, point: atoms[0].coordinates, ids: atoms.map(atom => atom.id) });
    if (!isMobile) {
      await canvas.hover({ position });
      await expect.poll(async () => signature((await picture(page)).hovered.flatMap(layer => layer.points))).toEqual(coordinates(atoms));
      expect(bondSignature((await picture(page)).hoveredBonds)).toEqual(bonds);
      await canvas.click({ position });
    } else await canvas.tap({ position });
    await page.mouse.move(1, 1);
    await expect.poll(async () => signature((await picture(page)).selected.flatMap(layer => layer.points))).toEqual(coordinates(atoms));
    expect(bondSignature((await picture(page)).selectedBonds)).toEqual(bonds);
    await expect.poll(async () => (await picture(page)).hoveredBonds).toEqual([]);
  }
  expect((await (await request.get(path)).json() as Project).entries[0].viewer_settings).toEqual(entry.viewer_settings);
});
