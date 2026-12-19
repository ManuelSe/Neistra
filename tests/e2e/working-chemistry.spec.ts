import { expect, test, type Locator } from "@playwright/test";
import type { Project, StructureProjection } from "../../apps/web/src/api/types";
import { prepare } from "./support/interactions";
import { openLigandInformation } from "./support/navigation";

for (const fragment of [false, true]) test(`PN0 current chemistry, ${fragment ? "methyl fragment" : "direct substitution and correction"}`, async ({ page, request }, info) => {
  test.setTimeout(240_000);
  const mobile = info.project.name === "mobile-chromium";
  const press = async (target: Locator) => {
    if (mobile) await target.tap();
    else { await target.focus(); await target.press("Enter"); }
  };
  const project = await prepare(page, request, ["tests/fixtures/hydrogens/3tda-prepared.pdb"], "Current ligand");
  if (mobile !== fragment) await page.getByRole("button", { name: "Use dark theme" }).click();
  const entry = project.entries[0];
  const root = `/api/v1/projects/${project.id}`;
  const read = async () => await (await request.get(root)).json() as Project;
  const graph = async () => (await (await request.get(`${root}/entries/${entry.id}/structure`)).json() as StructureProjection).structure;
  const panel = await openLigandInformation(page);
  const designation = panel.getByRole("region", { name: "Ligand of interest", exact: true });
  await designation.getByRole("combobox", { name: "Entry", exact: true }).selectOption(entry.id);
  await designation.getByRole("button", { name: /^(Choose|Change)$/ }).click();
  const chooser = page.getByRole("dialog", { name: "Choose ligand of interest", exact: true });
  await chooser.getByRole("radio", { name: /PN0 503/ }).check();
  await expect(chooser.getByRole("img", { name: /PN0 503/ })).toBeVisible({ timeout: 30_000 });
  await chooser.getByRole("button", { name: "Use ligand", exact: true }).click();
  await expect(chooser).toBeHidden();
  const properties = panel.getByRole("region", { name: "Properties", exact: true });
  await expect(properties.getByText("Reference formal charge", { exact: true })).toBeVisible({ timeout: 30_000 });
  const previous = (await read()).entries[0].ligand_designation;
  const header = panel.getByRole("group", { name: "Designated ligand information" });
  const originalImage = await header.locator("img").getAttribute("src");
  const editor = page.getByRole("dialog", { name: "Edit molecule" });
  async function showSite() {
    await openLigandInformation(page);
    const details = panel.locator("details.chemistry-details");
    if (!await details.evaluate(node => (node as HTMLDetailsElement).open)) await press(details.locator("summary"));
    const search = details.getByRole("searchbox", { name: "Filter chemistry sites" });
    expect(await search.evaluate(input => {
      const style = getComputedStyle(input, "::placeholder");
      return { color: style.color, opacity: style.opacity };
    })).toEqual({ color: mobile !== fragment ? "rgb(186, 196, 203)" : "rgb(85, 91, 99)", opacity: "1" });
    await search.fill("H181");
    await press(details.getByRole("button", { name: "Edit charge for H181", exact: true }));
    await expect(editor.getByLabel("Absolute formal charge")).toBeVisible();
  }
  const commit = async (target: Locator) => {
    const saved = page.waitForResponse(r => r.url().endsWith("/model-edits") && r.request().method() === "POST", { timeout: 30_000 });
    await press(target);
    const result = await saved;
    expect(result.ok(), await result.text().then(text => text.slice(0, 220))).toBeTruthy();
    await expect(editor.getByText("Applying edit", { exact: true })).toBeHidden();
  };
  await showSite();
  if (fragment) {
    await press(editor.getByRole("button", { name: "Fragments", exact: true }));
    await press(editor.getByRole("button", { name: /Replace H with methyl/i }));
    await expect(editor.getByRole("button", { name: "Apply placement", exact: true })).toBeEnabled();
    expect((await read()).entries[0].ligand_designation).toEqual(previous);
    await commit(editor.getByRole("button", { name: "Apply placement", exact: true }));
  } else {
    await commit(editor.getByRole("button", { name: "Replace selected atom with C", exact: true }));
  }
  const close = editor.getByRole("button", { name: "Close molecular editor" });
  await press(close);
  await openLigandInformation(page);
  const current = (await read()).entries[0].ligand_designation;
  expect(current.instance_id).toEqual(previous.instance_id);
  expect(current.atom_ids).toHaveLength(52);
  const data = await graph();
  expect(data.atoms.filter(a => current.atom_ids.includes(a.id) && a.element === "H")).toHaveLength(23);
  expect(data.bonds.some(b => b.id === 88 && [b.atom_1_id, b.atom_2_id].includes(7417))).toBe(true);
  await expect(header).toContainText("C19H23N3O5S2", { timeout: 30_000 });
  await expect(header.locator("img")).toBeVisible();
  await expect(header.locator("img")).not.toHaveAttribute("src", originalImage!);
  await expect(properties).toContainText("437.543", { timeout: 30_000 });
  await expect(properties.locator(".ligand-properties-groups dd")).toHaveCount(14);
  await expect(properties.locator("dd[data-unavailable=true]")).toHaveCount(0);
  if (fragment) return;
  await showSite();
  await editor.getByLabel("Absolute formal charge").fill("0");
  await commit(editor.getByRole("button", { name: "Assign charge", exact: true }));
  const pinned = await graph();
  await commit(editor.getByRole("button", { name: "Use automatic", exact: true }));
  await expect(editor.getByRole("button", { name: "Use automatic", exact: true })).toHaveCount(0);
  await press(close);
  const automatic = await graph();
  expect(automatic.metadata).not.toEqual(pinned.metadata);
  for (const [name, expected] of [[/^Undo:/, pinned], [/^Redo:/, automatic]] as const) {
    const published = page.waitForResponse(r => r.url().includes(`${root}/history/`) && r.request().method() === "POST");
    await press(page.getByRole("button", { name }));
    expect((await published).ok()).toBe(true);
    expect(await graph()).toEqual(expected);
    expect((await read()).entries[0].ligand_designation.instance_id).toEqual(previous.instance_id);
  }
  await openLigandInformation(page);
  await expect(properties).toContainText("437.543", { timeout: 30_000 });
});
