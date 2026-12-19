import { expect, test } from "@playwright/test";
import type { Project, StructureProjection } from "../../apps/web/src/api/types";
import { prepare } from "./support/interactions";
import { selectPair } from "./support/modeling";
import { openLigandInformation } from "./support/navigation";

test("keeps the active ligand and refreshes its drawing and rows through oxygen charge and bond edits", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const mobile = info.project.name === "mobile-chromium";
  const traffic: string[] = [];
  page.on("request", outgoing => {
    const path = new URL(outgoing.url()).pathname;
    if (path.endsWith("/depiction") || path.includes("/ligand-properties/")) traffic.push(path);
  });
  const initial = await prepare(page, request, [{ name: "ethanol.smi", mimeType: "chemical/x-daylight-smiles",
    buffer: Buffer.from("CCO ethanol\n") }], "Committed information");
  const entry = initial.entries[0], path = `/api/v1/projects/${initial.id}`;
  const read = async () => await (await request.get(path)).json() as Project;
  const structure = async () => (await (await request.get(`${path}/entries/${entry.id}/structure`)).json() as StructureProjection).structure;
  const panel = await openLigandInformation(page);
  const choice = panel.getByRole("combobox", { name: "Entry", exact: true });
  await choice.selectOption(entry.id);
  const header = panel.getByRole("group", { name: "Designated ligand information" });
  const editor = page.getByRole("dialog", { name: "Edit molecule" });
  const edit = page.getByRole("button", { name: "Edit molecule", exact: true });
  const closeEditor = editor.getByRole("button", { name: "Close molecular editor" });
  const closePanel = async () => {
    if (!mobile) return;
    await choice.focus();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  };
  const instance = entry.ligand_designation.instance_id;
  expect(instance).toBeTruthy();
  let revision = initial.revision;
  async function committed() {
    await expect.poll(async () => (await read()).revision).toBe(++revision);
  }
  const drawings = new Map<string, string>();
  const states = {
    ethanol: { formula: "C2H6O", charge: "0", weight: "46.069", donors: "1", area: "20.23", logP: "-0.001", mr: "12.76", sp3: "1" },
    ethoxide: { formula: "C2H5O", charge: "-1", weight: "45.061", donors: "0", area: "23.06", logP: "-0.633", mr: "10.541", sp3: "1" },
    acetaldehyde: { formula: "C2H4O", charge: "0", weight: "44.053", donors: "0", area: "17.07", logP: "0.205", mr: "11.738", sp3: "0.5" },
  };
  async function check(state: keyof typeof states) {
    const { formula, charge, weight, donors, area, logP, mr, sp3 } = states[state];
    await openLigandInformation(page);
    await expect(choice).toHaveValue(entry.id);
    await expect(header).toContainText(formula);
    await expect(header).toContainText(instance!);
    const rows = panel.locator(".ligand-properties-groups dl > div");
    await expect(rows).toHaveCount(14, { timeout: 30_000 });
    for (const [label, expected] of Object.entries({
      "Molecular weight": weight + " g/mol", "Formal charge": charge + " e", "Carbon atoms": "2",
      "Heavy atoms": "3", "Heteroatoms": "1", "Rotatable bonds": "0", "Rings": "0", "Aromatic rings": "0",
      "Calculated logP": logP, "Molar refractivity": mr + " cm³/mol", "Fraction sp³ carbon": sp3,
      "Hydrogen bond donors": donors, "Hydrogen bond acceptors": "1", "Topological polar surface area": area + " Å²",
    })) {
      await expect(rows.filter({ has: page.getByText(label, { exact: true }) }).locator("dd")).toHaveText(expected, { timeout: 30_000 });
    }
    const image = header.locator("img");
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    const drawing = await request.get(await image.evaluate((img: HTMLImageElement) => img.currentSrc));
    expect(drawing.ok()).toBe(true);
    const svg = await drawing.text();
    // Each C–O line is split at the element colour change. Only ethanol has an O–H bond.
    expect(svg.match(/class=['"]bond-\d+ atom-1 atom-2['"]/g)).toHaveLength(state === "acetaldehyde" ? 4 : 2);
    expect(/class=['"]bond-\d+ atom-2 atom-\d+['"]/.test(svg)).toBe(state === "ethanol");
    if (drawings.has(state)) expect(svg).toEqual(drawings.get(state));
    else drawings.set(state, svg);
    const current = (await read()).entries[0];
    expect(current.ligand_designation).toMatchObject({
      status: "resolved", instance_id: instance, atom_ids: current.atom_ids, source_artifact_id: current.current_artifact_id,
    });
    await closePanel();
  }
  await check("ethanol");
  await selectPair(page, entry.id, [3], mobile);
  await edit.click();
  await editor.getByRole("button", { name: "Atoms", exact: true }).click();
  await editor.getByRole("button", { name: "Decrease formal charge" }).click();
  await committed();
  await closeEditor.click();
  expect((await structure()).atoms.find(atom => atom.id === 3)).toMatchObject({ element: "O", formal_charge: -1 });
  await check("ethoxide");
  const undo = page.getByRole("button", { name: /^Undo:/ });
  const redo = page.getByRole("button", { name: /^Redo:/ });
  await undo.click(); await committed(); await check("ethanol");
  await redo.click(); await committed(); await check("ethoxide");
  await undo.click(); await committed(); await check("ethanol");

  await selectPair(page, entry.id, [2, 3], mobile);
  await edit.click();
  await editor.getByRole("button", { name: "Bonds", exact: true }).click();
  await editor.getByText("Advanced bond details").click();
  await editor.getByRole("checkbox", { name: "Preview changes before applying" }).check();
  const before = await read();
  const propose = async () => {
    const count = traffic.length;
    await editor.getByRole("button", { name: "Increase bond order" }).click();
    await expect(editor.getByRole("button", { name: "Apply placement" })).toBeEnabled();
    await openLigandInformation(page);
    await expect(header).toContainText("2D unavailable during preview");
    await expect(panel).toContainText("Preview — properties unavailable");
    await closePanel();
    expect(await read()).toEqual(before);
    expect(traffic).toHaveLength(count);
  };
  await propose();
  await editor.getByRole("button", { name: "Cancel placement" }).click();
  await closeEditor.click();
  await check("ethanol");
  expect(await read()).toEqual(before);
  await edit.click();
  await propose();
  await editor.getByRole("button", { name: "Apply placement" }).click();
  await committed();
  await closeEditor.click();
  expect((await structure()).bonds).toContainEqual(expect.objectContaining({ atom_1_id: 2, atom_2_id: 3, order: 2 }));
  await check("acetaldehyde");
  await undo.click(); await committed(); await check("ethanol");
  await redo.click(); await committed(); await check("acetaldehyde");
  if (!mobile) await page.getByRole("button", { name: "Collapse ligand information", exact: true }).click();
  await expect(panel).toBeHidden();
  await check("acetaldehyde");
  const saved = (await read()).entries[0].ligand_designation;
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded");
  expect((await read()).entries[0].ligand_designation).toEqual(saved);
  // Entry inspection is local to each visit. The active ligand persists.
  await openLigandInformation(page);
  await choice.selectOption(entry.id);
  await check("acetaldehyde");
});
