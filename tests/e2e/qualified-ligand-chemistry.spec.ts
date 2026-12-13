import { expect, test } from "@playwright/test";
import type { Project, StructureProjection } from "../../apps/web/src/api/types";
import type { InteractionRecord, InteractionResult } from "../../apps/web/src/interactions/types";
import { frameFixture, native, prepare } from "./support/interactions";
import { openLigandInformation } from "./support/navigation";

test("uses mapped PN0 chemistry for native pocket hydrogen bonds and a labeled reference profile", async ({ page, request }, info) => {
  test.setTimeout(150_000);
  const project = await prepare(page, request, ["tests/fixtures/hydrogens/3tda-prepared.pdb"], "Qualified PN0 chemistry");
  const entry = project.entries[0];
  const root = `/api/v1/projects/${project.id}`;
  const information = await openLigandInformation(page);
  const designation = information.getByRole("region", { name: "Ligand of interest", exact: true });
  await designation.getByRole("combobox", { name: "Entry", exact: true }).selectOption(entry.id);
  await designation.getByRole("button", { name: /^(Choose|Change)$/ }).click();
  const chooser = page.getByRole("dialog", { name: "Choose ligand of interest", exact: true });
  await chooser.getByRole("radio", { name: /PN0 503/ }).check();
  await chooser.getByRole("button", { name: "Use ligand", exact: true }).click();
  await expect(chooser).toBeHidden();

  const header = designation.getByRole("group", { name: "Designated ligand information" });
  await expect(header).toContainText("Observed composition");
  await expect(header).toContainText("C18H21N3O5S2");
  const properties = information.getByRole("region", { name: "Properties", exact: true });
  await expect(properties.getByText("Reference formal charge", { exact: true })).toBeVisible({ timeout: 30_000 });
  await properties.getByRole("combobox", { name: "Profile", exact: true }).selectOption("ro5");
  await expect(properties.getByRole("status")).toContainText("CCD reference · PN0 · Within profile criteria.");
  const plot = properties.getByRole("img", { name: "CCD reference · PN0 profile comparison" });
  await expect(plot.locator(".comparison-point")).toHaveCount(4);
  await properties.getByText("Values and criteria", { exact: true }).click();
  await expect(properties.getByRole("row", { name: /Molecular weight/ })).toContainText("423.516");
  await page.screenshot({ path: info.outputPath("ccd-reference-profile.png") });

  const drawer = page.getByRole("dialog", { name: "Ligand information panel", exact: true });
  if (await drawer.isVisible()) {
    await drawer.locator(".information-header").getByRole("heading", { name: "Ligand information", exact: true }).focus();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
  }
  await frameFixture(page);
  const before = await (await request.get(root)).json() as Project;
  const endpoint = `${root}/entries/${entry.id}`;
  const projection = await (await request.get(`${endpoint}/structure`)).json() as StructureProjection;
  const sourceSerials = new Map(projection.structure.atoms.map(atom => [atom.id, atom.source_index + 1]));
  const contactKey = (record: InteractionRecord) => record.participants.map(group =>
    group.map(atom => sourceSerials.get(atom.atom_id)).join(",")).join("→");
  const ligand = new Set(before.entries[0].ligand_designation.atom_ids);
  const isLigandHydrogenBond = (record: InteractionRecord) => record.kind === "hydrogen_bond"
    && record.scope === "inter" && record.participants.some(group => group.some(atom => ligand.has(atom.atom_id)));
  const expected = ["7498,7452→4315", "7499,7476→4262"].sort();
  const response = page.waitForResponse(reply => new URL(reply.url()).pathname === `${root}/interactions`
    && reply.request().method() === "POST");
  await page.getByRole("button", { name: "Interactions", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Interactions", exact: true });
  await panel.getByRole("combobox", { name: "Interaction target", exact: true }).selectOption("binding-site");
  await panel.getByRole("button", { name: "H bonds", exact: true }).click();
  const reply = await response;
  expect(reply.ok()).toBe(true);
  const result = await reply.json() as InteractionResult;
  expect(result.records.filter(isLigandHydrogenBond).map(contactKey).sort()).toEqual(expected);
  await expect(panel.getByRole("status")).toContainText("2 shown · 2 detected");
  await expect.poll(async () => {
    const current = await native(page);
    return current.display.status === "ready" && current.display.countsByKind.hydrogen_bond === 2
      ? current.records.filter(isLigandHydrogenBond).map(contactKey).sort() : null;
  }).toEqual(expected);
  await page.screenshot({ path: info.outputPath("ccd-pocket-hydrogen-bonds.png") });
  const after = await (await request.get(root)).json() as Project;
  expect(after.revision).toBe(before.revision);
  expect(after.entries[0].current_artifact_id).toBe(entry.current_artifact_id);
  expect(after.entries[0].ligand_designation).toEqual(before.entries[0].ligand_designation);
});
