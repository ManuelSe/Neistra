import { expect, test, type APIRequestContext, type Page, type Request } from "@playwright/test";
import type { observeEditPicks } from "../../apps/web/src/test/molecularEditHarness";
import type { Entry, StructureProjection } from "../../apps/web/src/api/types";
import type { LigandCandidatesRead, LigandDepictionRead } from "../../apps/web/src/ligands/types";
import type { PropertyAggregate, PropertyPreferences, PropertyRequest } from "../../apps/web/src/ligandProperties/types";
import { attach, closeCompactPanel, counts, deferred, filters, inspect, openFilters, project,
  properties, range, settled, source, visibleIds } from "./support/entry-filters";
import { prepare } from "./support/interactions";
import { observe, previewState, selectPair } from "./support/modeling";

declare global { interface Window { editingPicks: Awaited<ReturnType<typeof observeEditPicks>> } }

const preferencePath = "/api/v1/workspace/ligand-property-preferences";
const specimen = Buffer.from("CCO ethanol\n");
const information = (page: Page) => page.getByRole("region", { name: "Ligand information panel", exact: true });
const identity = (page: Page) => information(page).getByRole("group", { name: "Designated ligand information", exact: true });
const comparison = (page: Page) => properties(page).getByRole("region", { name: "Profile comparison", exact: true });

async function json<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get(path);
  expect(response.ok(), path).toBe(true);
  return await response.json() as T;
}

async function committedPresentation(page: Page, request: APIRequestContext, endpoint: string,
  entry: Entry, formula: string, mass: number) {
  await inspect(page, entry.id);
  await expect(properties(page).getByRole("status")).toHaveText("Properties current Within profile criteria.", { timeout: 30_000 });
  const header = identity(page);
  await expect(header).toContainText(entry.ligand_designation.instance_id!);
  await expect(header).toContainText(formula);
  const sourceIdentity = source(entry);
  const entryPath = `${endpoint}/entries/${entry.id}`;
  const inventory = await json<LigandCandidatesRead>(request,
    `${entryPath}/ligand-candidates?expected_artifact_id=${sourceIdentity.source_artifact_id}&offset=0&limit=12`);
  const candidate = inventory.designated_candidate!;
  expect(inventory.artifact_id).toBe(sourceIdentity.source_artifact_id);
  expect(inventory.designation).toEqual(entry.ligand_designation);
  expect(candidate.atom_ids).toEqual(sourceIdentity.atom_ids);
  const drawing = await json<LigandDepictionRead>(request,
    `${entryPath}/ligand-candidates/${encodeURIComponent(candidate.candidate_key)}/depiction?expected_artifact_id=${sourceIdentity.source_artifact_id}`);
  expect(drawing).toMatchObject({ entry_id: entry.id, artifact_id: sourceIdentity.source_artifact_id,
    candidate_key: candidate.candidate_key, input_hash: candidate.chemical_input_hash, status: "ready", formula });
  const image = header.locator("img");
  await expect(image).toHaveAttribute("src", drawing.artifact!.download_url);
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);

  const requested: PropertyRequest = { entries: [sourceIdentity], descriptor_ids: ["molecular_weight"] };
  const response = await request.post(`${endpoint}/ligand-properties/read`, { data: requested });
  expect(response.ok()).toBe(true);
  const facts = await response.json() as PropertyAggregate;
  expect(facts.project_id).toBe(inventory.project_id);
  expect(facts.entries).toHaveLength(1);
  expect(facts.entries[0]).toMatchObject({ source: sourceIdentity, status: "ready", report: { model_status: "qualified" } });
  const report = facts.entries[0].report!;
  const weight = report.values.find(value => value.descriptor_id === "molecular_weight");
  expect(weight).toMatchObject({ status: "ready", reason: null });
  expect(weight!.value).toBeCloseTo(mass, 6);
  await expect(properties(page).locator(".ligand-properties-groups dt").filter({ hasText: /^Molecular weight$/ })
    .locator("..").locator("dd")).toHaveText(`${mass} g/mol`);
  await expect(comparison(page).locator(".comparison-point")).toHaveCount(6);
  const table = comparison(page).locator(".comparison-table");
  if (await table.getAttribute("open") === null) await table.locator("summary").click();
  await expect(table.locator('tr[data-descriptor="molecular_weight"] td > span:first-child')).toHaveText(`${mass} g/mol`);
  return { source: sourceIdentity, inputHash: report.input_hash, depiction: drawing.artifact!.id, mass: weight!.value! };
}

test("keeps standalone ligand information and committed filtering synchronized through a real preview and history", async ({ page, request }, info) => {
  test.setTimeout(180_000); // Existing native filter/history cap includes chemical worker and transport waits.
  const saved = await json<PropertyPreferences>(request, preferencePath);
  const needsComposition = saved.enabled_categories.length !== 1 || saved.enabled_categories[0] !== "composition";
  const release = deferred<void>();
  const captured = deferred<{ source: ReturnType<typeof source>; mass: number }>();
  const finished = deferred<"attempted" | "request-cancelled">();
  let armed = false, heldRequest: Request | null = null;
  try {
    if (needsComposition) {
      expect((await request.put(preferencePath, { data: { expected_revision: saved.revision, enabled_categories: ["composition"] } })).ok()).toBe(true);
    }
    const initial = await prepare(page, request, [{ name: "parent-ethanol.smi", mimeType: "chemical/x-daylight-smiles", buffer: specimen }], "Integrated standalone ligand");
    const entry = initial.entries[0], endpoint = `/api/v1/projects/${initial.id}`, entryPath = `${endpoint}/entries/${entry.id}`;
    const read = () => project(request, initial.id);
    const structure = () => json<StructureProjection>(request, `${entryPath}/structure`);
    const readOriginal = async () => {
      const response = await request.get(`${entryPath}/original`);
      expect(response.ok()).toBe(true);
      return await response.body();
    };
    expect(await readOriginal()).toEqual(specimen);
    await inspect(page, entry.id);
    const controls = information(page).getByRole("region", { name: "Ligand of interest", exact: true });
    await expect(controls).toContainText("Automatic single instance");
    await controls.getByRole("button", { name: "Clear", exact: true }).click();
    await expect.poll(async () => (await read()).entries[0].ligand_designation.status).toBe("cleared");
    await controls.getByRole("button", { name: "Choose", exact: true }).click();
    const chooser = page.getByRole("dialog", { name: "Choose ligand of interest", exact: true });
    await expect(chooser.getByRole("radio")).toHaveCount(1);
    await chooser.getByRole("radio").check();
    await chooser.getByRole("button", { name: "Use ligand", exact: true }).click();
    await expect(chooser).toBeHidden();
    await expect.poll(async () => (await read()).entries[0].ligand_designation.origin).toBe("manual");
    const original = await read(), originalStructure = await structure();
    await properties(page).getByRole("combobox", { name: "Profile", exact: true }).selectOption("ro5-veber");
    const originalFacts = await committedPresentation(page, request, endpoint, original.entries[0], "C2H6O", 46.069);
    expect(originalFacts.mass).toBeGreaterThan(45);

    await openFilters(page);
    const panel = filters(page);
    await panel.getByRole("combobox", { name: "Add property", exact: true }).selectOption("molecular_weight");
    const weight = range(page, "molecular_weight");
    await weight.getByRole("textbox", { name: "Molecular weight Max (g/mol)", exact: true }).fill("45");
    await weight.getByRole("checkbox", { name: "Enable Molecular weight", exact: true }).check();
    const checkFilter = async (matches: boolean) => {
      await openFilters(page);
      await settled(page);
      await counts(page, matches ? [1, 0, 0, 0] : [0, 1, 0, 0]);
      expect(await visibleIds(page)).toEqual(matches ? [entry.id] : []);
    };
    await checkFilter(false);

    const editor = page.getByRole("dialog", { name: "Edit molecule", exact: true });
    const startProposal = async () => {
      await closeCompactPanel(page);
      await selectPair(page, entry.id, [1, 2], info.project.name === "mobile-chromium");
      await observe(page);
      await page.getByRole("button", { name: "Edit molecule", exact: true }).click();
      await editor.getByRole("button", { name: "Bonds", exact: true }).click();
      await editor.getByText("Advanced bond details", { exact: true }).click();
      await editor.getByRole("checkbox", { name: "Preview changes before applying", exact: true }).check();
      await editor.getByRole("button", { name: "Increase bond order", exact: true }).click();
      await expect(editor.getByRole("button", { name: "Apply placement", exact: true })).toBeEnabled({ timeout: 30_000 });
      const preview = await previewState(page) as { preview: unknown; objects: { drawCount: number }[] };
      expect(preview.preview).not.toBeNull();
      expect(preview.objects.some(object => object.drawCount > 0)).toBe(true);
      await inspect(page, entry.id);
      await expect(editor).toBeVisible();
      await expect(properties(page).getByRole("status")).toHaveText("Preview — properties unavailable Preview — profile unavailable.");
      await expect(identity(page)).toContainText("Composition unavailable during preview.");
      await expect(identity(page)).toContainText("2D unavailable during preview");
      await expect(identity(page).locator("img")).toHaveCount(0);
      await expect(comparison(page).locator(".comparison-point")).toHaveCount(0);
      await expect(properties(page).locator(".ligand-properties-groups dd")).toHaveCount(0);
      await checkFilter(false);
      await expect(panel).toContainText("Filters use committed structures during preview.");
      expect(await read()).toEqual(original);
      expect(await structure()).toEqual(originalStructure);
      await closeCompactPanel(page);
    };
    const closeEditor = () => editor.getByRole("button", { name: "Close molecular editor", exact: true }).click();

    await startProposal();
    await editor.getByRole("button", { name: "Cancel placement", exact: true }).click();
    await closeEditor();
    expect(await read()).toEqual(original);
    expect(await structure()).toEqual(originalStructure);
    expect(await committedPresentation(page, request, endpoint, original.entries[0], "C2H6O", 46.069)).toEqual(originalFacts);

    await page.route(url => url.pathname.startsWith(`${endpoint}/ligand-properties/`), async route => {
      const outgoing = route.request();
      if (!armed || !["POST", "PUT"].includes(outgoing.method()) || !outgoing.postData()) {
        await route.continue();
        return;
      }
      const body = outgoing.postDataJSON() as Partial<PropertyRequest>;
      const binding = body.entries?.find(item => item.entry_id === entry.id && item.source_artifact_id !== originalFacts.source.source_artifact_id);
      if (!binding || body.descriptor_ids?.length !== 1 || body.descriptor_ids[0] !== "molecular_weight") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const result = response.ok() ? await response.json() as PropertyAggregate : null;
      const fact = result?.entries.find(item => item.source.entry_id === entry.id);
      const mass = fact?.report?.values.find(item => item.descriptor_id === "molecular_weight");
      if (result?.project_id !== initial.id || fact?.status !== "ready" || mass?.status !== "ready" || mass.value === null) {
        await route.fulfill({ response });
        return;
      }
      expect(fact.source).toEqual(binding);
      const first = heldRequest === null;
      if (first) {
        heldRequest = outgoing;
        captured.resolve({ source: binding, mass: mass.value });
      }
      await release.promise;
      try {
        await route.fulfill({ response });
      } catch (error) {
        // A source-changing Undo can cancel its superseded request before delivery.
        if (!outgoing.failure()) throw error;
      }
      if (first) finished.resolve(outgoing.failure() ? "request-cancelled" : "attempted");
    });

    await startProposal();
    armed = true;
    await editor.getByRole("button", { name: "Apply placement", exact: true }).click();
    await expect.poll(async () => (await read()).revision).toBe(original.revision + 1);
    const applied = await read(), appliedStructure = await structure();
    expect(appliedStructure.artifact_id).not.toBe(originalStructure.artifact_id);
    const order = (projection: StructureProjection) => projection.structure.bonds.find(
      bond => (bond.atom_1_id === 1 && bond.atom_2_id === 2) || (bond.atom_1_id === 2 && bond.atom_2_id === 1))?.order;
    expect(order(originalStructure)).toBe(1);
    expect(order(appliedStructure)).toBe(2);
    await closeEditor();

    const heldFilter = await captured.promise;
    expect(heldFilter.source).toEqual(source(applied.entries[0]));
    expect(heldFilter.mass).toBeCloseTo(44.053, 6);
    expect(heldFilter.mass).toBeLessThan(45);
    await openFilters(page);
    await counts(page, [0, 0, 1, 0]);
    expect(await visibleIds(page)).toEqual([]);
    const appliedFacts = await committedPresentation(page, request, endpoint, applied.entries[0], "C2H4O", 44.053);
    expect(appliedFacts.mass).toBe(heldFilter.mass);
    expect(appliedFacts.inputHash).not.toBe(originalFacts.inputHash);
    expect(appliedFacts.depiction).not.toBe(originalFacts.depiction);

    await closeCompactPanel(page);
    await page.getByRole("button", { name: /^Undo:/ }).click();
    await expect.poll(async () => (await read()).revision).toBe(applied.revision + 1);
    const undone = await read();
    expect(undone.entries[0].ligand_designation).toEqual(original.entries[0].ligand_designation);
    expect(await structure()).toEqual(originalStructure);
    release.resolve();
    const transport = await finished.promise;
    armed = false;
    await checkFilter(false);
    expect(await committedPresentation(page, request, endpoint, undone.entries[0], "C2H6O", 46.069)).toEqual(originalFacts);

    await closeCompactPanel(page);
    await page.getByRole("button", { name: /^Redo:/ }).click();
    await expect.poll(async () => (await read()).revision).toBe(undone.revision + 1);
    const redone = await read();
    expect(redone.entries[0].ligand_designation).toEqual(applied.entries[0].ligand_designation);
    expect(await structure()).toEqual(appliedStructure);
    await checkFilter(true);
    expect(await committedPresentation(page, request, endpoint, redone.entries[0], "C2H4O", 44.053)).toEqual(appliedFacts);
    expect(await readOriginal()).toEqual(specimen);
    await attach(info, "standalone-cross-surface-source-history", {
      revisions: [original.revision, applied.revision, undone.revision, redone.revision],
      original: originalFacts, applied: appliedFacts, heldFilter, transport, restoredArtifacts: [originalStructure.artifact_id, appliedStructure.artifact_id],
    });
  } finally {
    release.resolve();
    await page.unrouteAll({ behavior: "wait" });
    if (needsComposition) {
      const current = await json<PropertyPreferences>(request, preferencePath);
      expect((await request.put(preferencePath, { data: { expected_revision: current.revision, enabled_categories: saved.enabled_categories } })).ok()).toBe(true);
    }
  }
});
