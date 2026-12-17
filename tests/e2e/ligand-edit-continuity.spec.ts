import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import type { Project, StructureProjection } from "../../apps/web/src/api/types";
import type { PropertySource } from "../../apps/web/src/ligandProperties/types";
import { prepare } from "./support/interactions";
import { selectPair } from "./support/modeling";
import { openLigandInformation, openMoreEditingTools } from "./support/navigation";

async function archiveCopy(page: Page) {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await dialog.getByRole("tab", { name: "Project archive" }).click();
  await dialog.getByRole("button", { name: "Generate", exact: true }).click();
  const download = page.waitForEvent("download");
  await dialog.getByRole("link", { name: "Download" }).click();
  const file = await download;
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("button", { name: "Import project archive" }).click();
  const upload = page.getByRole("dialog", { name: "Import project archive" });
  await upload.locator('input[type="file"]').setInputFiles({
    name: file.suggestedFilename(), mimeType: "application/zip", buffer: await readFile(await file.path()),
  });
  const imported = page.waitForResponse("**/api/v1/projects/import-archive");
  await upload.getByRole("button", { name: "Import project" }).click();
  await expect(upload).toBeHidden();
  return (await (await imported).json() as { project: Project }).project;
}

test("keeps active ethanol and current property inputs through detached fluorine, bonding, history and archive", async ({ page, request }, info) => {
  // Observe the live session input even when history can reuse cached descriptors.
  await page.route("**/src/ligandProperties/session.ts*", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${await response.text()}
      const connect = LigandPropertySession.prototype.connect;
      LigandPropertySession.prototype.connect = function(target) {
        window.currentPropertyInput = structuredClone(target.source);
        return connect.call(this, target);
      };` });
  });
  const fixture = "tests/fixtures/interactions/aligned_ethanol.mol";
  const initial = await prepare(page, request, [fixture], "Edit continuity");
  const id = initial.entries[0].id;
  const path = `/api/v1/projects/${initial.id}`;
  const read = async () => await (await request.get(path)).json() as Project;
  const structure = async () => (await (await request.get(`${path}/entries/${id}/structure`)).json() as StructureProjection).structure;
  const inspect = async (entryId: string) => {
    const panel = await openLigandInformation(page);
    const controls = panel.getByRole("region", { name: "Ligand of interest", exact: true });
    await controls.getByRole("combobox", { name: "Entry", exact: true }).selectOption(entryId);
    return controls;
  };
  const controls = await inspect(id);
  await controls.getByRole("button", { name: "Clear", exact: true }).click();
  await controls.getByRole("button", { name: "Choose", exact: true }).click();
  const chooser = page.getByRole("dialog", { name: "Choose ligand of interest", exact: true });
  await chooser.getByRole("radio").check();
  await chooser.getByRole("button", { name: "Use ligand" }).click();
  await expect(chooser).toBeHidden();
  const designated = await read();
  const instance = designated.entries[0].ligand_designation.instance_id;
  expect(instance).toBeTruthy();
  let revision = designated.revision;
  async function committed() {
    await expect.poll(async () => (await read()).revision).toBe(++revision);
    return read();
  }
  async function check(project: Project, members: number[], expectedInstance = instance) {
    const entry = project.entries[0];
    const source = { instance_id: expectedInstance, atom_ids: members, source_artifact_id: entry.current_artifact_id };
    expect(entry.ligand_designation).toMatchObject({ ...source, status: "resolved", origin: "manual" });
    expect(entry.ligand_assignments).toEqual([entry.ligand_designation]);
    await expect.poll(() => page.evaluate(() =>
      (window as Window & { currentPropertyInput?: PropertySource }).currentPropertyInput,
    )).toEqual({ ...source, entry_id: entry.id });
  }

  const remaining = [1, 2, 3, 5, 6, 7, 8, 9];
  await check(designated, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const ethanol = await structure();
  expect(ethanol.atoms.find(atom => atom.id === 4)?.element).toBe("H");
  expect(ethanol.bonds).toContainEqual(expect.objectContaining({ atom_1_id: 1, atom_2_id: 4 }));
  await selectPair(page, id, [4], info.project.name === "mobile-chromium");
  const tools = await openMoreEditingTools(page, "Molecule");
  await tools.getByRole("combobox", { name: "Ligand", exact: true }).selectOption(id);
  await tools.getByRole("button", { name: "Delete selected", exact: true }).click();
  await check(await committed(), remaining);

  await tools.getByRole("combobox", { name: "Element", exact: true }).selectOption("F");
  for (const [name, value] of Object.entries({ Charge: "0", X: "9.46", Y: "0.39", Z: "-10.7546" })) {
    await tools.getByRole("spinbutton", { name, exact: true }).fill(value);
  }
  await tools.getByRole("button", { name: "Add", exact: true }).click();
  const free = await committed();
  await check(free, remaining);
  const detached = await structure();
  const fluorine = detached.atoms.find(atom => atom.element === "F")!.id;
  const grown = [...remaining, fluorine];
  // Automatic hydrogen completion caps the detached fluorine until the C–F bond commits.
  expect(detached.atoms.map(atom => atom.id)).toEqual([...grown, 11]);
  expect(detached.atoms.find(atom => atom.id === 11)?.element).toBe("H");
  expect(detached.bonds.filter(bond => [bond.atom_1_id, bond.atom_2_id].includes(fluorine)))
    .toMatchObject([{ atom_1_id: fluorine, atom_2_id: 11 }]);
  await tools.getByRole("spinbutton", { name: "Atom A" }).fill("1");
  await tools.getByRole("spinbutton", { name: "Atom B" }).fill(String(fluorine));
  await tools.getByRole("combobox", { name: "Order", exact: true }).selectOption("1");
  await tools.getByRole("button", { name: "Add bond" }).click();
  const bonded = await committed();
  await check(bonded, grown);
  const product = await structure();
  expect(product.atoms.map(atom => atom.id)).toEqual(grown);
  expect(product.bonds).toContainEqual(expect.objectContaining({ atom_1_id: 1, atom_2_id: fluorine, order: 1 }));
  await page.getByRole("button", { name: "Close molecular editor" }).click();
  await page.getByRole("button", { name: /^Undo:/ }).click();
  await check(await committed(), remaining);
  expect(await structure()).toEqual(detached);
  await page.getByRole("button", { name: /^Redo:/ }).click();
  await check(await committed(), grown);
  expect(await structure()).toEqual(product);
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded");
  await inspect(id);
  await check(await read(), grown);
  if (info.project.name === "mobile-chromium") await page.keyboard.press("Escape");
  const copy = await archiveCopy(page);
  const restored = copy.entries[0];
  expect(restored.id).not.toBe(id);
  expect(restored.ligand_designation.instance_id).not.toBe(instance);
  await inspect(restored.id);
  await check(copy, grown, restored.ligand_designation.instance_id);
  for (const project of [initial, copy]) {
    const bytes = await request.get(`/api/v1/projects/${project.id}/entries/${project.entries[0].id}/original`);
    expect(await bytes.body()).toEqual(await readFile(fixture));
  }
});
