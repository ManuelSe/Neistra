import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { Project, NormalizedStructure } from "../../apps/web/src/api/types";
import { current, select, structures } from "./support/minimization";
import { showEntries } from "./support/navigation";

const records = readFileSync("tests/fixtures/complex/1stp.pdb", "utf8").split("\n")
  .filter(line => line.startsWith("ATOM  ") || line.startsWith("HETATM"));
const residue = (line: string) => Number(line.slice(22, 26));
const xyz = (line: string) => [30, 38, 46].map(i => Number(line.slice(i, i + 8)));
const ligand = records.filter(line => line.slice(17, 20) === "BTN").map(xyz);
// Independent reference-side pocket oracle, including the boundary.
const pocket = new Set(records.filter(line => line.startsWith("ATOM") && ligand.some(point =>
  Math.hypot(...xyz(line).map((x, i) => x - point[i])) <= 6)).map(residue));

function fixture(shift: number, end = 40, bound = true, movingDomain = false) {
  const lines = records.filter(line => line.startsWith("ATOM") ? residue(line) <= end
    : bound && line.slice(17, 20) === "BTN");
  return lines.map(line => {
    const [x, y, z] = xyz(line);
    const delta = movingDomain && !pocket.has(residue(line)) ? 3 : 0;
    const coords = shift ? [-y + shift + delta, x, z - shift] : [x, y, z];
    return line.slice(0, 30) + coords.map(value => value.toFixed(3).padStart(8)).join("") + line.slice(54);
  }).join("\n") + "\nEND\n";
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const entry = (project: Project, name: string) => project.entries.find(e => e.name === name)!;
const artifacts = (project: Project) => Object.fromEntries(project.entries.map(e => [e.id, e.current_artifact_id]));

async function open(page: Page, request: APIRequestContext, files: Record<string, string>) {
  const created = await request.post("/api/v1/projects", { data: { name: `Protein alignment ${Date.now()}` } });
  expect(created.status()).toBe(201);
  const initial = await created.json() as Project;
  const root = `/api/v1/projects/${initial.id}`;
  const form = new FormData();
  form.set("expected_revision", String(initial.revision));
  for (const [name, data] of Object.entries(files)) form.append("files", new Blob([data], { type: "chemical/x-pdb" }), name + ".pdb");
  const imported = await request.post(root + "/imports", { multipart: form });
  expect(imported.status()).toBe(201);
  let project = (await imported.json()).project as Project;
  expect(project.entries).toHaveLength(Object.keys(files).length);
  for (const source of project.entries) {
    const path = `${root}/entries/${source.id}`;
    const name = source.original_filename!.slice(0, -4);
    const renamed = await request.patch(path, { data: { expected_revision: project.revision, name } });
    expect(renamed.status()).toBe(200);
    project = await renamed.json();
    if (name === "Excluded") {
      const hidden = await request.post(path + "/visibility", { data: { expected_revision: project.revision, value: false } });
      expect(hidden.status()).toBe(200);
      project = await hidden.json();
    }
  }
  await page.goto("/");
  await button(page, "Projects").click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp("^" + project.name) }).click();
  await expect(button(page, "Align")).toHaveAttribute("aria-disabled", "false", { timeout: 30000 });
  return project;
}

async function advanced(page: Page) {
  await button(page, "Alignment options").click();
  await page.getByRole("menuitem", { name: "Protein Alignment…" }).click();
  await expect(page.getByRole("combobox", { name: "Fit region", exact: true })).toBeVisible();
}

function displacement(a: NormalizedStructure, b: NormalizedStructure, indices: number[]) {
  return Math.max(...indices.map(i => Math.hypot(...a.atoms[i].coordinates.map((x, j) => x - b.atoms[i].coordinates[j]))));
}

test("aligns two whole complexes to a pin while a standalone ligand is selected, then reverses, reopens and exports", async ({ page, request }, info) => {
  test.setTimeout(150000);
  const mobile = info.project.name === "mobile-chromium";
  const files = { Beta: fixture(7), Alpha: fixture(0), Gamma: fixture(-4), Excluded: fixture(12),
    Ligand: readFileSync("tests/fixtures/formats/ligand_conect.pdb", "utf8") };
  const p = await open(page, request, files);
  const before = await structures(request, p);
  const align = button(page, "Align");
  await expect(align).toHaveAccessibleDescription("Align 2 proteins to Alpha (automatic)");
  if (mobile) await button(page, "Project browser").click();
  await showEntries(page);
  const pin = button(page, "Pin Beta as alignment reference");
  await pin.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /Beta is the current alignment reference \(pinned\)/ })).toBeVisible();
  if (mobile) {
    const browser = page.getByRole("dialog", { name: "Project browser panel" });
    await browser.focus();
    await page.keyboard.press("Escape");
    await expect(browser).toBeHidden();
  }
  await select(page, [{ structure_id: entry(p, "Ligand").id, atom_id: 1 }], mobile);
  await expect(align).toHaveAccessibleDescription("Align 2 proteins to Beta (pinned)");
  await button(page, "Use dark theme").click();
  await align.focus();
  await expect(page.getByRole("tooltip")).toContainText("Align 2 proteins to Beta");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/Aligned 2 to Beta/)).toBeVisible({ timeout: 30000 });
  await expect(page.locator(".viewer-status")).toContainText("/ 1 selected");
  await expect(button(page, "Alignment")).toHaveAttribute("aria-pressed", "true");
  const aligned = await current(request, p.id);
  expect(aligned.revision).toBe(p.revision + 1);
  const after = await structures(request, aligned);
  for (const name of ["Beta", "Excluded", "Ligand"]) {
    expect(entry(aligned, name).current_artifact_id).toBe(entry(p, name).current_artifact_id);
  }
  const fixed = before[entry(p, "Beta").id];
  for (const name of ["Alpha", "Gamma"] as const) {
    const mobileEntry = entry(aligned, name);
    expect(mobileEntry.original_artifact_id).toBe(entry(p, name).original_artifact_id);
    const original = await request.get(`/api/v1/projects/${p.id}/entries/${mobileEntry.id}/original`);
    expect(await original.text()).toBe(files[name]);
    const indices = fixed.atoms.map((_, i) => i);
    expect(displacement(fixed, before[mobileEntry.id], indices)).toBeGreaterThan(1);
    expect(displacement(fixed, after[mobileEntry.id], indices)).toBeLessThan(1e-8);
  }
  await button(page, "Undo").click();
  await expect.poll(async () => artifacts(await current(request, p.id))).toEqual(artifacts(p));
  await expect(button(page, "Alignment")).toHaveCount(0);
  await button(page, "Alignment options").press("Enter");
  await expect(page.getByRole("menuitem", { name: "Quick Align" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Protein Alignment…" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary", { name: "Protein alignment results" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("combobox", { name: "Reference", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(align).toBeFocused();
  await page.getByRole("button", { name: /^Redo: Align 2 to Beta/ }).click();
  await expect.poll(async () => artifacts(await current(request, p.id))).toEqual(artifacts(aligned));
  await button(page, "Save checkpoint").click();
  await expect(page.getByText("Checkpoint saved.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(align).toHaveAccessibleDescription("Align 2 proteins to Alpha (automatic)");
  expect(artifacts(await current(request, p.id))).toEqual(artifacts(aligned));
  const exported = await request.post(`/api/v1/projects/${p.id}/entries/${entry(p, "Alpha").id}/exports`,
    { data: { format: "pdb", acknowledge_losses: true } });
  expect(exported.status()).toBe(201);
  const pdb = await request.get((await exported.json()).artifact.download_url);
  const points = (await pdb.text()).split("\n").filter(row => /^(ATOM  |HETATM)/.test(row)).map(xyz);
  expect(points).toHaveLength(fixed.atoms.length);
  expect(Math.max(...points.flatMap((point, i) => point.map((v, j) => Math.abs(v - fixed.atoms[i].coordinates[j]))))).toBeLessThan(0.001);
});

test("keeps a mixed batch unchanged until the user explicitly narrows the preview", async ({ page, request }) => {
  test.setTimeout(120000);
  const p = await open(page, request, { Alpha: fixture(0), Beta: fixture(6), Short: fixture(3, 17, false) });
  await button(page, "Alignment options").click();
  await page.getByRole("menuitem", { name: "Quick Align" }).click();
  await expect(page.getByText(/No changes/)).toBeVisible({ timeout: 30000 });
  expect((await current(request, p.id)).revision).toBe(p.revision);
  await button(page, "Review").click();
  await page.getByRole("checkbox", { name: "Short" }).uncheck();
  await page.getByRole("combobox", { name: "Matching", exact: true }).selectOption("sequence");
  await button(page, "Preview").click();
  await expect(button(page, "Apply")).toBeEnabled({ timeout: 30000 });
  expect(artifacts(await current(request, p.id))).toEqual(artifacts(p));
  await button(page, "Apply").click();
  await expect(page.getByText(/Aligned 1 to Alpha/)).toBeVisible({ timeout: 30000 });
  const after = await current(request, p.id);
  expect(after.revision).toBe(p.revision + 1);
  expect(entry(after, "Short").current_artifact_id).toBe(entry(p, "Short").current_artifact_id);
  expect(entry(after, "Beta").current_artifact_id).not.toBe(entry(p, "Beta").current_artifact_id);
});

test("cancels ordered manual pairs and fits a mobile without a ligand to a reference pocket on a copy", async ({ page, request }) => {
  test.setTimeout(150000);
  const p = await open(page, request, { Bound: fixture(0, 133), Mobile: fixture(7, 133, false, true) });
  const original = await structures(request, p);
  const site = records.filter(line => line.startsWith("ATOM") && residue(line) <= 133)
    .flatMap((line, i) => pocket.has(residue(line)) ? [i] : []);
  expect(site.length).toBeGreaterThan(20);
  const fixed = original[entry(p, "Bound").id];
  await button(page, "Align").click();
  await expect(page.getByText(/Aligned 1 to Bound/)).toBeVisible({ timeout: 30000 });
  const global = (await structures(request, p))[entry(p, "Mobile").id];
  expect(displacement(fixed, global, site)).toBeGreaterThan(0.5);
  await button(page, "Undo").click();
  await expect.poll(async () => artifacts(await current(request, p.id))).toEqual(artifacts(p));
  await expect(button(page, "Alignment")).toHaveCount(0);
  await advanced(page);
  await page.getByRole("combobox", { name: "Fit region", exact: true }).selectOption("manual-residues");
  for (let i = 0; i < 3; i++) {
    await page.getByRole("combobox", { name: "Reference residue", exact: true }).selectOption({ index: 1 });
    await page.getByRole("combobox", { name: "Mobile residue", exact: true }).selectOption({ index: 1 });
    await button(page, "Add pair").click();
  }
  await button(page, "Move pair 2 up").click();
  await button(page, "Preview").click();
  await expect(button(page, "Apply")).toBeEnabled({ timeout: 30000 });
  if (page.viewportSize()!.width < 760) {
    const size = page.viewportSize()!;
    const panel = page.getByRole("complementary", { name: "Protein alignment results" });
    for (const width of [size.width, 320]) {
      await page.setViewportSize({ width, height: size.height });
      await expect(button(page, "Fit settings")).toBeInViewport();
      await expect(button(page, "Apply")).toBeInViewport();
      await expect(button(page, "Cancel")).toBeInViewport();
      expect((await panel.boundingBox())!.y).toBeGreaterThan(size.height * 0.6);
      await button(page, "Fit settings").click();
      await expect(page.getByRole("combobox", { name: "Fit region", exact: true })).toHaveValue("manual-residues");
      await button(page, "Show fit").click();
      await expect(button(page, "Apply")).toBeEnabled();
    }
    await page.setViewportSize(size);
  }
  await button(page, "Cancel").click();
  expect(artifacts(await current(request, p.id))).toEqual(artifacts(p));
  await advanced(page);
  await page.getByRole("combobox", { name: "Fit region", exact: true }).selectOption("pocket");
  await page.getByLabel("Radius (Å)").fill("6");
  await page.getByRole("checkbox", { name: "Create aligned copies" }).check();
  await button(page, "Preview").click();
  await expect(button(page, "Apply")).toBeEnabled({ timeout: 30000 });
  expect(artifacts(await current(request, p.id))).toEqual(artifacts(p));
  await button(page, "Apply").click();
  await expect.poll(async () => (await current(request, p.id)).entries.length).toBe(3);
  const result = await current(request, p.id);
  const copy = result.entries.find(e => !p.entries.some(source => source.id === e.id))!;
  const local = (await structures(request, result))[copy.id];
  expect(displacement(fixed, local, site)).toBeLessThan(1e-8);
  const source = original[entry(p, "Mobile").id];
  expect(entry(result, "Mobile").current_artifact_id).toBe(entry(p, "Mobile").current_artifact_id);
  const span = (s: NormalizedStructure) => Math.hypot(...s.atoms[0].coordinates.map((x, i) => x - s.atoms.at(-1)!.coordinates[i]));
  expect(span(local)).toBeCloseTo(span(source), 8);
});

test("recovers an aligned copy after a lost Apply response without replay", async ({ page, request }, info) => {
  test.setTimeout(120000);
  const p = await open(page, request, { Alpha: fixture(0), Beta: fixture(6) });
  await select(page, [{ structure_id: entry(p, "Beta").id, atom_id: 1 }], info.project.name === "mobile-chromium");
  await button(page, "Transform selection").click();
  await expect(button(page, "Apply movement")).toBeVisible();
  await expect(button(page, "Align")).toBeDisabled();
  await button(page, "Cancel movement").click();
  await advanced(page);
  await expect(button(page, "Align")).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("checkbox", { name: "Create aligned copies" }).check();
  await button(page, "Preview").click();
  await expect(button(page, "Apply")).toBeEnabled({ timeout: 30000 });
  await expect(button(page, "Transform selection")).toBeDisabled();
  await expect(page.getByText(/Mapping coverage/)).toBeVisible();
  let submissions = 0;
  await page.route("**/alignments", async route => {
    const body = route.request().postDataJSON();
    expect(body.attempt_id).toBeTruthy();
    submissions++;
    const result = await route.fetch();
    expect(result.status()).toBe(200);
    await route.abort("failed");
  });
  const receipt = page.waitForResponse(r => r.url().includes("/edit-attempts/") && r.status() === 200);
  await button(page, "Apply").click();
  expect((await (await receipt).json()).outcome).toBe("saved");
  await expect(page.getByRole("complementary", { name: "Alignment recovery" })).toHaveCount(0);
  await expect(page.getByText("No changes", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Undo: Align 1 copies to Alpha/ })).toBeEnabled();
  await page.reload();
  await expect(button(page, "Align")).toHaveAccessibleDescription("Align 2 proteins to Alpha (automatic)");
  expect((await current(request, p.id)).entries).toHaveLength(3);
  expect(submissions).toBe(1);
});

test("inspects mapped rows and adds counterparts without changing ordinary sequence gestures", async ({ page, request }, info) => {
  test.setTimeout(150000);
  const p = await open(page, request, { Alpha: fixture(0), Beta: fixture(7), Gamma: fixture(-4) });
  const viewer = page.getByRole("region", { name: "Protein sequence viewer" });
  const alignment = viewer.getByRole("button", { name: "Alignment", exact: true });
  const sequence = viewer.getByRole("button", { name: "Sequence", exact: true });
  const cells = viewer.locator(".sequence-residue");
  await button(page, "Align").click();
  await expect(alignment).toHaveAttribute("aria-pressed", "true", { timeout: 30000 });
  await button(page, "Dismiss alignment").click();
  await expect(viewer.locator(".sequence-chain-row")).toHaveCount(3);
  await cells.first().click();
  await expect(viewer.locator('.sequence-residue[aria-pressed="true"]')).toHaveCount(1);
  await button(page, "Add counterparts").press("Enter");
  await expect(viewer.locator('.sequence-residue[aria-pressed="true"]')).toHaveCount(3);
  await page.screenshot({ path: info.outputPath("alignment-light.png") });
  await button(page, "Use dark theme").click();
  await page.screenshot({ path: info.outputPath("alignment-dark.png") });
  await button(page, "Alignment key").click();
  await expect(page.getByRole("region", { name: "Alignment details" })).toContainText("Excluded from fit");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "Alignment details" })).toHaveCount(0);
  await sequence.click();
  await expect(sequence).toHaveAttribute("aria-pressed", "true");
  await alignment.press("Enter");
  await cells.first().press("End");
  await button(page, "Reveal selected residue").click();
  await expect(cells.first()).toBeFocused();
  await page.getByRole("button", { name: /^Undo: Align/ }).click();
  await expect(alignment).toHaveCount(0);
  await expect(cells.first()).toBeVisible();
  await page.getByRole("button", { name: /^Redo: Align/ }).click();
  await expect(alignment).toBeVisible();
  await page.reload();
  await expect(alignment).toHaveAttribute("aria-pressed", "true");
  await button(page, "Collapse sequences").click();
  await button(page, "Align").click();
  await expect(button(page, "Dismiss alignment")).toBeVisible({ timeout: 30000 });
  await expect(button(page, "Expand sequences")).toBeVisible();
  await button(page, "Dismiss alignment").click();
  await button(page, "Hide sequences").click();
  await button(page, "Align").click();
  await expect(button(page, "Dismiss alignment")).toBeVisible({ timeout: 30000 });
  await expect(viewer).toHaveCount(0);
  expect((await current(request, p.id)).entries).toHaveLength(3);
});
