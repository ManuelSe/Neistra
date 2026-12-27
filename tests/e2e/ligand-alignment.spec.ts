import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { Entry, NormalizedStructure, Project } from "../../apps/web/src/api/types";
import { frameFixture, observeEngine } from "./support/interactions";
import { coordinateEntries, current, select, structures } from "./support/minimization";
import { observe } from "./support/modeling";
import { showEntries } from "./support/navigation";

// Independent heavy-atom fixtures generated with seed 269 and MMFF relaxation.
// Pose reverses Anchor's atoms and maps (x,y,z) to (8-y,x,z-2).
const molecule = (name: string) => readFileSync(`tests/fixtures/ligand-alignment/${name}.mol`, "utf8");
const anchor = molecule("Anchor"), pose = molecule("Pose");
const short = readFileSync("tests/fixtures/formats/molecules.sdf", "utf8").split("$$$$")[1].trim() + "\n";
const rows = readFileSync("tests/fixtures/complex/1stp.pdb", "utf8").split("\n");
const protein = rows.filter(row => row.startsWith("ATOM  ") && Number(row.slice(22, 26)) <= 40);
const btn = rows.filter(row => row.startsWith("HETATM") && row.slice(17, 20) === "BTN");
// Select the second instance by name. Its large offset distinguishes a wrong-instance fit.
const otherBtn = btn.map((row, index) => row.slice(0, 6) + String(1900 + index).padStart(5)
  + row.slice(11, 22) + " 301" + row.slice(26, 30)
  + (Number(row.slice(30, 38)) + 30).toFixed(3).padStart(8) + row.slice(38));
const complex = [...protein, ...btn, ...otherBtn, "END", ""].join("\n");

const button = (root: Locator | Page, name: string) => root.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("complementary", { name: "Ligand Superposition" });
const choice = (root: Locator, name: string) => root.getByRole("combobox", { name, exact: true });
const file = (project: Project, name: string) => project.entries.find(e => e.original_filename === name)!;
const artifacts = (project: Project) => Object.fromEntries(project.entries.map(e => [e.id, e.current_artifact_id]));

async function projectWith(page: Page, request: APIRequestContext, files: Record<string, string>) {
  const create = await request.post("/api/v1/projects", { data: { name: `Ligand fit ${Date.now()}` } });
  expect(create.status()).toBe(201);
  const initial = await create.json() as Project;
  const root = `/api/v1/projects/${initial.id}`;
  const form = new FormData();
  form.set("expected_revision", String(initial.revision));
  for (const [name, contents] of Object.entries(files)) form.append("files", new Blob([contents]), name);
  const upload = await request.post(root + "/imports", { multipart: form });
  expect(upload.status()).toBe(201);
  let project = (await upload.json()).project as Project;
  expect(project.entries).toHaveLength(Object.keys(files).length);
  for (const entry of project.entries) {
    const path = `${root}/entries/${entry.id}`;
    const name = entry.original_filename!.replace(/\d*\.\w+$/, "");
    const renamed = await request.patch(path, { data: { expected_revision: project.revision, name } });
    expect(renamed.status()).toBe(200);
    project = await renamed.json();
    if (name === "Excluded") {
      const excluded = await request.post(path + "/visibility", { data: { expected_revision: project.revision, value: false } });
      expect(excluded.status()).toBe(200);
      project = await excluded.json();
    }
    if (name === "Fluoro") {
      const settings = entry.viewer_settings;
      const masked = await request.put(path + "/viewer-settings", { data: { expected_revision: project.revision,
        settings: { ...settings, components: { ...settings.components, ligands: false } } } });
      expect(masked.status()).toBe(200);
      project = await current(request, project.id);
    }
  }
  await observeEngine(page);
  await page.goto("/");
  await button(page, "Projects").click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp("^" + project.name) }).click();
  const count = project.entries.filter(entry => entry.visible).length;
  await expect(page.locator(".viewer-status")).toContainText(`${count} visible / ${count} loaded`, { timeout: 30000 });
  return project;
}

async function open(page: Page) {
  await button(page, "Alignment options").press("Enter");
  const item = page.getByRole("menuitem", { name: "Ligand Superposition…" });
  await expect(item).toBeEnabled();
  await page.keyboard.press("End");
  await expect(item).toBeFocused();
  await page.keyboard.press("Enter");
  const panel = dialog(page);
  await expect(panel).toBeVisible();
  return panel;
}

async function preview(panel: Locator) {
  await button(panel, "Preview").click();
  await expect(button(panel, "Apply")).toBeEnabled({ timeout: 30000 });
}

async function apply(panel: Locator) {
  await button(panel, "Apply").click();
  await expect(button(panel, "Undo")).toBeEnabled({ timeout: 30000 });
}

async function history(page: Page, request: APIRequestContext, before: Project, after: Project) {
  await button(dialog(page), "Undo").click();
  await expect.poll(async () => artifacts(await current(request, before.id))).toEqual(artifacts(before));
  await page.getByRole("button", { name: /^Redo: Align / }).click();
  await expect.poll(async () => artifacts(await current(request, before.id))).toEqual(artifacts(after));
}

async function original(request: APIRequestContext, project: Project, entry: Entry) {
  const response = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/original`);
  expect(response.status()).toBe(200);
  return response.text();
}

async function checkExport(page: Page, request: APIRequestContext, after: Project, mobile: Entry) {
  await button(page, "Save checkpoint").click();
  await expect(page.getByText("Checkpoint saved.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText(`${after.entries.filter(e => e.visible).length} loaded`, { timeout: 30000 });
  const reopened = await current(request, after.id);
  expect(artifacts(reopened)).toEqual(artifacts(after));
  const structure = (await structures(request, reopened))[mobile.id];
  const result = await request.post(`/api/v1/projects/${after.id}/entries/${mobile.id}/exports`,
    { data: { format: "sdf", acknowledge_losses: true } });
  expect(result.status()).toBe(201);
  const downloaded = await request.get((await result.json()).artifact.download_url);
  expect(downloaded.status()).toBe(200);
  const lines = (await downloaded.text()).split(/\r?\n/);
  expect(Number(lines[3].slice(0, 3))).toBe(structure.atoms.length);
  for (const [index, atom] of structure.atoms.entries()) {
    const line = lines[index + 4];
    expect(line.slice(31, 34).trim()).toBe(atom.element);
    for (const axis of [0, 1, 2]) {
      expect(Math.abs(Number(line.slice(10 * axis, 10 * axis + 10)) - atom.coordinates[axis])).toBeLessThan(0.000051);
    }
  }
}

function distances(model: NormalizedStructure) {
  return model.atoms.flatMap((atom, i) => model.atoms.slice(i + 1).map(other =>
    Math.hypot(...atom.coordinates.map((x, j) => x - other.coordinates[j]))));
}

function internalChange(before: NormalizedStructure, after: NormalizedStructure) {
  expect(after.atoms.map(({ coordinates, ...rest }) => rest)).toEqual(before.atoms.map(({ coordinates, ...rest }) => rest));
  expect(after.bonds).toEqual(before.bonds);
  expect(after.conformers.map(c => c.id)).toEqual(before.conformers.map(c => c.id));
  expect(after.active_conformer_id).toBe(before.active_conformer_id);
  const original = distances(before);
  return Math.max(...distances(after).map((value, index) => Math.abs(value - original[index])));
}

test("previews a mixed ligand-only batch, then applies an explicit subset and preserves the original files", async ({ page, request }, info) => {
  test.setTimeout(150000);
  const files = { "Anchor.mol": anchor, "Pose.mol": pose, "Fluoro.mol": molecule("Analogue"),
    "Unrelated.mol": molecule("PivalicAcid"), "Short.mol": short, "Excluded.mol": pose };
  const project = await projectWith(page, request, files);
  const initial = await structures(request, project);
  const mobile = info.project.name === "mobile-chromium";
  const reference = file(project, "Anchor.mol");
  await expect(button(page, "Align")).toHaveAttribute("aria-disabled", "true");
  await select(page, [{ structure_id: reference.id, atom_id: 1 }], mobile);
  const panel = await open(page);
  await expect(choice(panel, "Reference")).toHaveValue(reference.id);
  await expect(choice(panel, "Reference").getByRole("option", { name: "Excluded" })).toHaveCount(0);
  await expect(choice(panel, "Method")).toHaveValue("automatic");
  await expect(choice(panel, "Mode")).toHaveValue("rigid");
  await expect(panel.getByRole("checkbox", { name: "Create aligned copies" })).not.toBeChecked();
  const mobiles = panel.getByRole("group", { name: "Mobiles" });
  await expect(mobiles.getByRole("checkbox")).toHaveCount(4);
  await button(mobiles, "None").click();
  await expect(button(panel, "Preview")).toBeDisabled();
  await button(mobiles, "All").click();
  await expect(mobiles.getByRole("checkbox", { name: "Fluoro" })).toBeChecked();
  const success = ["Pose.mol", "Unrelated.mol", "Fluoro.mol"] as const;
  const successfulIds = success.map(name => file(project, name).id).sort();
  const displayed = () => expect.poll(async () => (await coordinateEntries(page)).sort()).toEqual(successfulIds);
  await button(panel, "Preview").click();
  const narrow = button(panel, "Remove failed and preview again");
  await expect(narrow).toBeVisible({ timeout: 30000 });
  await expect(panel.getByRole("alert").filter({ hasText: "Short" })).toBeVisible();
  await expect(button(panel, "Apply")).toBeDisabled();
  await displayed();
  expect((await current(request, project.id)).revision).toBe(project.revision);
  await narrow.click();
  await expect(button(panel, "Apply")).toBeEnabled({ timeout: 30000 });
  await displayed();
  const details = panel.locator("section");
  const identical = details.filter({ hasText: /Pose · Identical/ });
  await expect(identical).toContainText("Mapped RMSD 0.00 Å");
  await identical.getByText("Atom mapping").click();
  await expect(identical.getByText("1. #1 → #10", { exact: true })).toBeVisible();
  await expect(details.filter({ hasText: /Fluoro · Common scaffold/ })).toContainText("Coverage");
  const unrelated = details.filter({ hasText: /Unrelated · Shape/ });
  await expect(unrelated).toContainText("Shape overlap");
  await expect(unrelated).not.toContainText("RMSD");
  await expect(panel.getByText(/cannot establish a shared binding mode/)).toBeVisible();
  await expect(panel.getByText(/ambiguous mapping/i).first()).toBeVisible();
  expect(artifacts(await current(request, project.id))).toEqual(artifacts(project));
  await apply(panel);
  await expect(page.locator(".viewer-status")).toContainText("/ 1 selected");
  const aligned = await current(request, project.id);
  expect(aligned.revision).toBe(project.revision + 1);
  const changed = await structures(request, aligned);
  for (const name of ["Anchor.mol", "Excluded.mol", "Short.mol"]) {
    expect(file(aligned, name).current_artifact_id).toBe(file(project, name).current_artifact_id);
  }
  for (const name of success) {
    const item = file(aligned, name);
    expect(item.current_artifact_id).not.toBe(file(project, name).current_artifact_id);
    expect(item.original_artifact_id).toBe(file(project, name).original_artifact_id);
    expect(await original(request, aligned, item)).toBe(files[name]);
    expect(internalChange(initial[item.id], changed[item.id])).toBeLessThan(1e-6);
  }
  const moved = file(aligned, "Pose.mol");
  const expected = [...initial[reference.id].atoms].reverse();
  for (const [i, atom] of changed[moved.id].atoms.entries()) {
    expect(Math.hypot(...atom.coordinates.map((v, j) => v - expected[i].coordinates[j]))).toBeLessThan(1e-6);
  }
  await history(page, request, project, aligned);
  await checkExport(page, request, aligned, moved);
});

test("fits copies to one embedded instance without disturbing the protein pin and recovers a lost Apply response", async ({ page, request }, info) => {
  test.setTimeout(120000);
  const project = await projectWith(page, request, { "Bound.pdb": complex, "Protein.pdb": [...protein, "END", ""].join("\n"),
    "Ligand1.mol": anchor, "Ligand2.mol": pose });
  const mobile = info.project.name === "mobile-chromium";
  if (mobile) await button(page, "Project browser").click();
  await showEntries(page);
  await button(page, "Pin Protein as alignment reference").press("Enter");
  await expect(page.getByRole("button", { name: /Protein is the current alignment reference \(pinned\)/ })).toBeVisible();
  if (mobile) {
    const browser = page.getByRole("dialog", { name: "Project browser panel" });
    await browser.press("Escape");
    await expect(browser).toBeHidden();
  }
  const primary = button(page, "Align");
  await expect(primary).toHaveAccessibleDescription("Align 1 protein to Protein (pinned)");
  await button(page, "Use dark theme").click();
  const panel = await open(page);
  const bound = file(project, "Bound.pdb");
  await choice(panel, "Reference").selectOption(bound.id);
  const instance = choice(panel, "Reference ligand");
  await expect(instance.getByRole("option", { name: /BTN 300/ })).toHaveCount(1);
  const key = await instance.getByRole("option", { name: /BTN 301/ }).getAttribute("value");
  expect(key).toBeTruthy();
  await instance.selectOption(key!);
  const mobiles = panel.getByRole("group", { name: "Mobiles" });
  await expect(mobiles.getByRole("checkbox")).toHaveCount(2);
  for (const i of [1, 2]) await expect(mobiles.getByRole("checkbox", { name: `Ligand · entry ${i}` })).toBeChecked();
  await choice(panel, "Method").selectOption("shape");
  await panel.getByRole("checkbox", { name: "Create aligned copies" }).check();
  await preview(panel);
  await expect(panel.getByText(/Reference · Bound · BTN 301/)).toBeVisible();
  await expect(panel.locator("section").filter({ hasText: /Shape overlap/ })).toHaveCount(2);
  let attempts = 0;
  await page.route("**/alignments", async route => {
    const payload = route.request().postDataJSON();
    expect(payload.attempt_id).toBeTruthy();
    expect(payload.options.candidate_key).toBe(key);
    expect(payload.reference_id).toBe(bound.id);
    attempts++;
    const result = await route.fetch();
    expect(result.status()).toBe(200);
    await route.abort("failed");
  });
  const receipt = page.waitForResponse(r => r.url().includes("/edit-attempts/") && r.status() === 200);
  await button(panel, "Apply").click();
  expect((await (await receipt).json()).outcome).toBe("saved");
  await expect(primary).toHaveAccessibleDescription("Align 1 protein to Protein (pinned)");
  const after = await current(request, project.id);
  expect(after.revision).toBe(project.revision + 1);
  expect(attempts).toBe(1);
  expect(artifacts(after)).toMatchObject(artifacts(project));
  expect(await original(request, after, bound)).toBe(complex);
  expect(file(after, "Bound.pdb").ligand_designation).toEqual(bound.ligand_designation);
  const models = await structures(request, after);
  const copies = after.entries.filter(e => !project.entries.some(old => old.id === e.id));
  expect(copies).toHaveLength(2);
  for (const copy of copies) {
    const transformed = models[copy.id];
    const source = project.entries.find(e => e.original_artifact_id === copy.original_artifact_id)!;
    expect(internalChange(models[source.id], transformed)).toBeLessThan(1e-6);
    const center = transformed.atoms.reduce((sum, atom) => sum + atom.coordinates[0], 0) / transformed.atoms.length;
    expect(center).toBeGreaterThan(35);
    expect(center).toBeLessThan(47);
  }
  await page.getByRole("button", { name: /^Undo: Align 2 copies to Bound/ }).click();
  await expect.poll(async () => artifacts(await current(request, project.id))).toEqual(artifacts(project));
  await page.getByRole("button", { name: /^Redo: Align 2 copies to Bound/ }).click();
  await expect.poll(async () => artifacts(await current(request, project.id))).toEqual(artifacts(after));
});

test("cancels flexible preview, invalidates old poses and persists only reviewed internal changes", async ({ page, request }) => {
  test.setTimeout(150000);
  const project = await projectWith(page, request, { "Anchor.mol": anchor, "Pose.mol": pose });
  const initial = await structures(request, project);
  const mobile = file(project, "Pose.mol");
  const panel = await open(page);
  await preview(panel);
  await expect.poll(() => coordinateEntries(page)).toEqual([mobile.id]);
  if (await button(panel, "Fit settings").isVisible()) await button(panel, "Fit settings").click();
  await choice(panel, "Mode").selectOption("flexible");
  await expect(button(panel, "Apply")).toBeDisabled();
  await expect.poll(() => coordinateEntries(page)).toEqual([]);

  // Delay a real successful response until cancellation. It must not install a stale patch.
  let release!: () => void, held = false, finished = false;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/alignments", async route => {
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    held = true;
    await gate;
    await route.fulfill({ response });
    finished = true;
  }, { times: 1 });
  try {
    await button(panel, "Preview").click();
    await expect(panel.getByRole("progressbar", { name: "Alignment progress" })).toBeVisible();
    await expect.poll(() => held, { timeout: 30000 }).toBe(true);
    await button(panel, "Cancel").click();
    await expect(panel.getByText(/Preview cancelled/)).toBeVisible();
  } finally { release(); }
  await expect.poll(() => finished).toBe(true);
  await expect(choice(panel, "Mode")).toHaveValue("flexible");
  await expect(button(panel, "Apply")).toBeDisabled();
  expect(await coordinateEntries(page)).toEqual([]);
  expect((await current(request, project.id)).revision).toBe(project.revision);

  await preview(panel);
  await expect(panel.getByText(/internal change .* Å RMSD/)).toBeVisible();
  await panel.getByText("Sampling", { exact: true }).click();
  await expect(panel.getByText(/Seed \d+/)).toBeVisible();
  await expect(panel.getByText(/accepted .* generated of 8 requested/)).toBeVisible();
  await apply(panel);
  const aligned = await current(request, project.id);
  expect(aligned.revision).toBe(project.revision + 1);
  expect(file(aligned, "Anchor.mol").current_artifact_id).toBe(file(project, "Anchor.mol").current_artifact_id);
  expect(await original(request, aligned, mobile)).toBe(pose);
  const after = (await structures(request, aligned))[mobile.id];
  expect(internalChange(initial[mobile.id], after)).toBeGreaterThan(1e-4);
  await history(page, request, project, aligned);
  await checkExport(page, request, aligned, mobile);
});

test("keeps method help and preview controls reachable at desktop 200% zoom and 320 CSS px on touch", async ({ page, request, baseURL }, info) => {
  test.setTimeout(120000);
  const mobile = info.project.name === "mobile-chromium";
  const profile = await mkdtemp(join(tmpdir(), "neistra-ligand-fit-zoom-"));
  const extension = resolve("tests/e2e/support/zoom-extension");
  const context = mobile ? null : await chromium.launchPersistentContext(profile, {
    channel: "chromium", headless: true, viewport: null, deviceScaleFactor: undefined, baseURL,
    args: ["--window-size=1440,1000", `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
      "--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    const target = context ? context.pages()[0] : page;
    const project = await projectWith(target, request, { "Anchor.mol": anchor, "Pose.mol": pose });
    if (context) {
      const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
      const factor = await worker.evaluate(async url => {
        type Tabs = { query(query: object): Promise<{ id: number; url?: string }[]>;
          setZoom(id: number, factor: number): Promise<void>; getZoom(id: number): Promise<number> };
        const { tabs } = (globalThis as unknown as { chrome: { tabs: Tabs } }).chrome;
        const active = (await tabs.query({})).find(tab => tab.url === url)!;
        await tabs.setZoom(active.id, 2);
        return tabs.getZoom(active.id);
      }, target.url());
      expect(factor).toBe(2);
      await expect.poll(() => target.evaluate(() => devicePixelRatio)).toBe(2);
    } else {
      await target.setViewportSize({ width: 320, height: 700 });
    }
    // The zoom breakpoint remounts the workspace after devicePixelRatio changes.
    await expect.poll(() => target.evaluate(() => innerWidth)).toBe(mobile ? 320 : 720);
    await expect(button(target, "Project browser")).toBeVisible();
    await expect(target.locator(".viewer-status")).toContainText("2 visible / 2 loaded");
    const panel = await open(target);
    await choice(panel, "Method").selectOption("identical");
    const help = button(panel, "Method help");
    if (mobile) await help.tap();
    else {
      // Follow the keyboard path into Help. Jumping straight to the clipped
      // button scrolls its ancestor on focus, which dismisses the tooltip.
      const mode = choice(panel, "Mode");
      await mode.focus();
      await expect(mode).toBeInViewport({ ratio: 1 });
      await mode.press("Tab");
      await expect(help).toBeFocused();
      await expect(target.getByRole("tooltip")).toContainText("Compare poses");
      await help.press("Enter");
    }
    await expect(panel.getByText(/Match at least three noncollinear/)).toBeVisible();
    if (mobile) await help.tap();
    else await help.press("Enter");
    await preview(panel);
    await expect(panel.getByText(/1 of 1 previewed/)).toBeInViewport();
    for (const name of ["Fit settings", "Apply", "Cancel"]) {
      const action = button(panel, name);
      await expect(action).toBeInViewport({ ratio: 1 });
      expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await button(panel, "Fit settings").click();
    await expect(choice(panel, "Method")).toHaveValue("identical");
    await button(panel, "Show fit").click();
    await button(panel, "Cancel").press("Enter");
    await expect(panel).toBeHidden();
    await expect(button(target, "Alignment options")).toBeFocused();
    await expect.poll(() => coordinateEntries(target)).toEqual([]);
    expect((await current(request, project.id)).revision).toBe(project.revision);
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
});

async function markers(page: Page) {
  return page.evaluate(async () => {
    const engine = window.interactionEngines.at(-1)! as unknown as {
      syncQueue: Promise<void>;
      measurementTargetRefs: Map<string, { props: { customText: string }; state: { visible: boolean; pickable: boolean } }>;
    };
    await engine.syncQueue;
    return [...engine.measurementTargetRefs.values()].map(label => {
      if (!label.state.visible || label.state.pickable) throw new Error("Expected visible passive pair markers.");
      return label.props.customText;
    }).sort();
  });
}

async function selection(page: Page) {
  return page.evaluate(async () => {
    const { useSelectionStore } = await import("/src/store/selection.ts");
    return useSelectionStore.getState().selection.atoms;
  });
}

async function pick(page: Page, id: string, model: NormalizedStructure, touch: boolean, atom?: number) {
  const canvas = page.locator(".molstar-host canvas").first();
  const hit = await canvas.evaluate(async (element, { id, atoms }) => {
    const { atomPickPixel, settleSelectionScene } = await import("/src/test/selectionGestureHarness.ts");
    const engine = window.interactionEngines.at(-1)!;
    await settleSelectionScene(engine, { structure_id: id, atom_id: atoms[0].id });
    const rect = element.getBoundingClientRect();
    for (const target of atoms) {
      const projected = window.editingPicks.point(target.coordinates);
      const ref = { structure_id: id, atom_id: target.id };
      let pixel;
      try { pixel = atomPickPixel(engine, projected, ref, true); }
      catch { continue; }
      if (document.elementFromPoint(rect.x + pixel.x, rect.y + pixel.y) === element) return { pixel, ref };
    }
    throw new Error(`No unobscured molecular pick target for ${id}`);
  }, { id, atoms: model.atoms.filter(a => !atom || a.id === atom) });
  if (touch) await canvas.tap({ position: hit.pixel });
  else await canvas.click({ position: hit.pixel });
  return hit.ref;
}

test("alternates real workspace picks, corrects per-mobile pairs and releases markers on exit", async ({ page, request }, info) => {
  test.setTimeout(150000);
  const project = await projectWith(page, request, { "Anchor.mol": anchor, "Pose.mol": pose, "Fluoro.mol": molecule("Analogue") });
  const models = await structures(request, project);
  const ref = file(project, "Anchor.mol").id;
  const mob = file(project, "Pose.mol").id;
  const other = file(project, "Fluoro.mol").id;
  const mobile = info.project.name === "mobile-chromium";
  const activate = (id: string, atom?: number) => pick(page, id, models[id], mobile, atom);
  await select(page, [{ structure_id: ref, atom_id: 5 }], mobile);
  const before = await selection(page);
  await frameFixture(page);
  await observe(page);
  const panel = await open(page);
  await choice(panel, "Reference").selectOption(mob);
  await button(panel, "Pick reference").click();
  await activate(ref);
  await expect(choice(panel, "Reference")).toHaveValue(ref);
  const mobiles = panel.getByRole("group", { name: "Mobiles" });
  await button(mobiles, "None").click();
  await button(panel, "Pick mobile").click();
  const grip = button(panel, "Move Ligand Superposition");
  await grip.click();
  await expect(grip).toHaveAttribute("aria-expanded", "true");
  await grip.press("Escape");
  await expect(grip).toHaveAttribute("aria-expanded", "false");
  const initial = (await grip.boundingBox())!;
  await grip.hover();
  await page.mouse.down();
  await page.mouse.move(initial.x - 32, initial.y + 44, { steps: 3 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(grip).toBeFocused();
  await activate(mob);
  await expect(mobiles.getByRole("checkbox", { name: "Pose" })).toBeChecked();
  await choice(panel, "Method").selectOption("manual");
  const start = button(panel, "Pick pairs");
  await start.click();
  await expect(panel.getByText("1 · Pick reference Anchor")).toBeVisible();
  await activate(mob);
  await expect(panel.getByRole("alert")).toContainText("Choose an atom in Anchor");
  const first = await activate(ref);
  await expect(panel.getByText("1 · Pick mobile Pose")).toBeVisible();
  await activate(mob);
  await expect(panel.getByText("2 · Pick reference Anchor")).toBeVisible();
  await expect.poll(() => markers(page)).toEqual(["1", "1"]);
  await activate(ref, first.atom_id);
  await expect(panel.getByRole("alert")).toContainText("already paired");
  await page.keyboard.press("Escape");
  await expect(start).toBeVisible();
  expect(await selection(page)).toEqual(before);

  await mobiles.getByRole("checkbox", { name: "Fluoro" }).check();
  const active = choice(panel, "Active mobile");
  await active.selectOption(other);
  await expect(button(panel, "Reset pairs")).toBeDisabled();
  await active.selectOption(mob);
  await expect(button(panel, "Remove pair 1")).toBeEnabled();
  await button(panel, "Reset pairs").click();
  await expect.poll(() => markers(page)).toEqual([]);
  await mobiles.getByRole("checkbox", { name: "Fluoro" }).uncheck();
  const left = choice(panel, "Reference atom"), right = choice(panel, "Mobile atom");
  async function add(leftId: number, rightId: number) {
    await left.selectOption(String(leftId));
    await right.selectOption(String(rightId));
    await button(panel, "Add pair").press("Enter");
  }
  await add(1, 10);
  await add(4, 7);
  await expect(button(panel, "Preview")).toBeDisabled();
  await add(8, 4);
  await button(panel, "Edit pair 3").click();
  await right.selectOption("3");
  await button(panel, "Save pair 3").click();
  await expect.poll(() => markers(page)).toEqual(["1", "1", "2", "2", "3", "3"]);
  await button(panel, "Remove pair 2").click();
  await expect(button(panel, "Preview")).toBeDisabled();
  await add(4, 7);
  await preview(panel);
  await expect(panel.getByText("Mapped RMSD 0.00 Å · 3 atoms")).toBeVisible();
  await button(panel, "Fit settings").click();
  await choice(panel, "Reference").selectOption(mob);
  await expect(button(panel, "Reset pairs")).toBeDisabled();
  await expect(button(panel, "Apply")).toBeDisabled();
  await expect.poll(() => coordinateEntries(page)).toEqual([]);
  await add(10, 1);
  await expect.poll(() => markers(page)).toEqual(["1", "1"]);
  await button(panel, "Cancel").click();
  await expect.poll(() => markers(page)).toEqual([]);
  expect(await selection(page)).toEqual(before);
  const ordinary = await activate(mob);
  await expect.poll(() => selection(page)).toEqual([ordinary]);
  expect((await current(request, project.id)).revision).toBe(project.revision);
});
