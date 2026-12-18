import { expect, test } from "@playwright/test";
import type { Project, StructureProjection } from "../../apps/web/src/api/types";
import { prepare } from "./support/interactions";
import { browseComponents, openLigandInformation } from "./support/navigation";

test("shares ordered ligand assignments and one active instance across Components and Ligand", async ({ page, request }) => {
  const project = await prepare(page, request, [{
    name: "pair.smi", mimeType: "chemical/x-daylight-smiles", buffer: Buffer.from("CCO.CN pair\n"),
  }], "Multiple ligand roles");
  const entry = project.entries[0];
  const read = async () => ((await (await request.get(`/api/v1/projects/${project.id}`)).json()) as Project).entries[0];
  const components = page.getByRole("region", { name: "Component browser", exact: true });
  const controls = page.getByRole("region", { name: "Ligand of interest", exact: true });
  const chooser = page.getByRole("dialog", { name: "Choose ligand of interest" });
  async function showComponents() {
    const panel = page.locator("aside.mobile-panel[role=dialog]:visible");
    if (await panel.isVisible()) {
      await panel.focus();
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
    }
    const trigger = page.getByRole("button", { name: "Project browser", exact: true });
    if (await trigger.isVisible()) await trigger.click();
    await browseComponents(page, entry.name);
  }
  async function choose(index: number) {
    await chooser.getByRole("radio").nth(index).check();
    await chooser.getByRole("button", { name: "Use ligand", exact: true }).click();
    await expect(chooser).toBeHidden();
  }

  await showComponents();
  await components.getByRole("button", { name: "Choose ligand", exact: true }).click();
  await choose(0);
  const first = (await read()).ligand_designation;
  expect(first.status).toBe("resolved");
  await openLigandInformation(page);
  await controls.getByRole("combobox", { name: "Entry", exact: true }).selectOption(entry.id);
  await controls.getByRole("button", { name: "Assign ligand", exact: true }).click();
  await expect(chooser.getByRole("radio").first()).toBeDisabled();
  await choose(1);
  const second = (await read()).ligand_designation;
  expect(second.status).toBe("resolved");
  expect(second.instance_id).not.toBe(first.instance_id);
  expect(second.atom_ids.some(id => first.atom_ids.includes(id))).toBe(false);
  const group = controls.getByRole("group", { name: "Assigned ligands" });
  await group.getByRole("button", { name: /^Activate / }).click();
  await expect.poll(async () => (await read()).ligand_designation).toEqual(first);

  await showComponents();
  const rows = components.getByRole("group", { name: "Assigned ligands" });
  await rows.getByRole("button", { name: /^Activate / }).press("Enter");
  await expect.poll(async () => (await read()).ligand_designation).toEqual(second);
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded");
  await showComponents();
  await expect(rows.getByRole("button", { name: /^Active / })).toHaveAttribute("aria-pressed", "true");
  expect((await read()).ligand_assignments).toEqual([first, second]);
  await rows.getByRole("button", { name: /^Remove / }).last().click();
  await expect.poll(async () => (await read()).ligand_assignments).toEqual([first]);
  expect((await read()).ligand_designation).toEqual(first);
  expect((await read()).current_artifact_id).toBe(entry.current_artifact_id);
});

test("restricts the component assignment dialog to the chosen complete ligand", async ({ page, request, isMobile }) => {
  const project = await prepare(page, request, ["tests/fixtures/hydrogens/3tda-prepared.pdb"], "Component assignment");
  const entry = project.entries[0];
  if (isMobile) await page.getByRole("button", { name: "Project browser", exact: true }).click();
  await browseComponents(page, entry.name);
  const components = page.getByRole("region", { name: "Component browser", exact: true });
  await components.getByRole("button", { name: /^Expand Ligands .*cofactors in/ }).click();
  await components.getByRole("button", { name: /^Assign ligand from PN0 503/ }).click();
  const chooser = page.getByRole("dialog", { name: "Choose ligand of interest" });
  await expect(chooser.getByRole("checkbox", { name: "Show all" })).toBeDisabled();
  await expect(chooser.getByRole("radio")).toHaveCount(1);
  await chooser.getByRole("radio", { name: /PN0 503/ }).check();
  await chooser.getByRole("button", { name: "Use ligand" }).click();
  await expect(chooser).toBeHidden();
  const root = `/api/v1/projects/${project.id}`;
  const current = (await (await request.get(root)).json() as Project).entries[0];
  const projection = await (await request.get(`${root}/entries/${entry.id}/structure`)).json() as StructureProjection;
  const residue = projection.structure.residues.find(item => item.name === "PN0")!;
  expect(current.ligand_assignments).toEqual([current.ligand_designation]);
  expect(current.ligand_designation.atom_ids).toEqual(projection.structure.atoms
    .filter(atom => atom.residue_id === residue.id).map(atom => atom.id));
});
