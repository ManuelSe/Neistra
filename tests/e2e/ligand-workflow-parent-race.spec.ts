import { expect, test, type APIRequestContext, type Page, type Request } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Entry, SelectionEditResult, StructureProjection } from "../../apps/web/src/api/types";
import type { LigandCandidatesRead, LigandDepictionRead } from "../../apps/web/src/ligands/types";
import type { PropertyAggregate, PropertyPreferences, PropertyRequest, PropertySource } from "../../apps/web/src/ligandProperties/types";
import { attach, carbonRange, carbonValue, closeCompactPanel, counts, deferred, inspect, openFilters,
  project, properties, selectAtom, settled, source, visibleIds } from "./support/entry-filters";
import { prepare } from "./support/interactions";
import { closeSelectionTools, openSelectionTools } from "./support/navigation";

const fixture = "tests/fixtures/editing/ethanol-3d.mol";
const preferences = "/api/v1/workspace/ligand-property-preferences";
// Neutral N-C-O with single bonds gives NH2-CH2-OH. Independent
// reference values use the hydrogen-suppressed NCO SMILES.
const currentRo5 = [
  ["hbd", 2, "≤ 5 · Met"],
  ["hba", 2, "≤ 10 · Met"],
  ["molecular_weight", 47.057, "≤ 500 g/mol · Met"],
  ["calculated_logp", -1.1051, "≤ 5 · Met"],
] as const;
const profile = (page: Page) => properties(page).getByRole("combobox", { name: "Profile", exact: true });
const comparison = (page: Page) => properties(page).getByRole("region", { name: "Profile comparison", exact: true });
const header = (page: Page) => page.getByRole("group", { name: "Designated ligand information", exact: true });

interface HeldRead {
  binding: PropertySource;
  reportHash: string;
  bodyHash: string;
  outgoing: Request;
}

async function readJson<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get(path);
  expect(response.ok(), path).toBe(true);
  return await response.json() as T;
}

async function chooseWholeEntry(page: Page, entry: Entry) {
  const tools = await openSelectionTools(page);
  await tools.getByRole("group", { name: "Selection operation mode" })
    .getByRole("button", { name: "Replace", exact: true }).click();
  await tools.getByRole("combobox", { name: "Select by", exact: true }).selectOption("structure");
  await tools.getByRole("textbox", { name: "Value", exact: true }).fill(entry.id);
  await tools.getByRole("button", { name: "Apply query", exact: true }).click();
  await expect(page.locator(".viewer-status")).toContainText(`/ ${entry.atom_count} selected`);
  await closeSelectionTools(page);
}

function gate() {
  return { captured: deferred<HeldRead>(), release: deferred<void>(), completed: deferred<void>(),
    artifact: null as string | null, capturedOnce: false };
}

async function transportOutcome(held: HeldRead) {
  const response = await held.outgoing.response();
  if (response === null) {
    const failure = held.outgoing.failure();
    expect(failure, "A released request without a response must have native cancellation evidence").not.toBeNull();
    expect(failure?.errorText).toMatch(/abort|cancel/i);
    return { status: "cancelled", failure: failure!.errorText };
  }
  expect(response.ok()).toBe(true);
  expect(await response.finished()).toBeNull();
  expect(createHash("sha256").update(await response.body()).digest("hex")).toBe(held.bodyHash);
  return { status: "delivered", httpStatus: response.status() };
}

test("keeps a third committed ligand source current while two real former-source property responses are retained", async ({ page, request }, info) => {
  test.setTimeout(180_000); // Existing molecular edit and held-filter qualification cap.
  const saved = await readJson<PropertyPreferences>(request, preferences);
  const installComposition = saved.enabled_categories.length !== 1 || saved.enabled_categories[0] !== "composition";
  const a = gate(), b = gate();
  let waitingForB = false;
  try {
    if (installComposition) {
      expect((await request.put(preferences, { data: { expected_revision: saved.revision, enabled_categories: ["composition"] } })).ok()).toBe(true);
    }
    const original = await prepare(page, request, [fixture], "Integrated ligand source race");
    const entry = original.entries[0];
    const endpoint = `/api/v1/projects/${original.id}`;
    const structurePath = `${endpoint}/entries/${entry.id}/structure`;
    const read = () => project(request, original.id);
    const structure = () => readJson<StructureProjection>(request, structurePath);
    const originalPath = `${endpoint}/entries/${entry.id}/original`;
    const originalResponse = await request.get(originalPath);
    expect(originalResponse.ok()).toBe(true);
    const originalBytes = await originalResponse.body();
    expect(originalBytes).toEqual(await readFile(fixture));
    const originalProjection = await structure();
    const sourceA = source(entry);
    expect(originalProjection.artifact_id).toBe(sourceA.source_artifact_id);
    a.artifact = sourceA.source_artifact_id;

    // Warm the independent information consumer. The one-descriptor filter READ
    // is separate and starts only after the native predicate is enabled.
    await inspect(page, entry.id);
    await profile(page).selectOption("ro5");
    await expect(carbonValue(page)).toHaveText("2", { timeout: 30_000 });
    await expect(comparison(page).locator(".comparison-point")).toHaveCount(4);
    await page.route(url => url.pathname === `${endpoint}/ligand-properties/read`, async route => {
      const outgoing = route.request();
      if (outgoing.method() !== "POST" || !outgoing.postData()) { await route.continue(); return; }
      const body = outgoing.postDataJSON() as PropertyRequest;
      const binding = body.entries?.[0];
      if (body.entries?.length !== 1 || binding?.entry_id !== entry.id
        || body.descriptor_ids?.length !== 1 || body.descriptor_ids[0] !== "carbon_count") {
        await route.continue();
        return;
      }
      const selected = binding.source_artifact_id === a.artifact ? a
        : binding.source_artifact_id === b.artifact || (waitingForB && b.artifact === null) ? b : null;
      if (!selected) { await route.continue(); return; }
      const response = await route.fetch();
      const actual = response.ok() ? await response.json() as PropertyAggregate : null;
      const current = actual?.entries[0];
      if (!current?.report || current.status !== "ready") { await route.fulfill({ response }); return; }
      expect(actual!.project_id).toBe(original.id);
      expect(actual!.entries).toHaveLength(1);
      expect(current.source).toEqual(binding);
      expect(current.report.model_status).toBe("qualified");
      expect(current.report.values.find(value => value.descriptor_id === "carbon_count"))
        .toMatchObject({ status: "ready", value: 2, reason: null });
      const first = !selected.capturedOnce;
      if (first) {
        selected.artifact = binding.source_artifact_id;
        selected.capturedOnce = true;
        selected.captured.resolve({ binding, reportHash: current.report.input_hash,
          bodyHash: createHash("sha256").update(await response.body()).digest("hex"), outgoing });
      }
      try {
        await selected.release.promise;
        await route.fulfill({ response });
      } catch (error) {
        // A wholly superseded filter read can be aborted before the response is forwarded.
        if (!outgoing.failure()) throw error;
      } finally {
        if (first) selected.completed.resolve();
      }
    });

    await carbonRange(page, "2", "2");
    const resultA = await a.captured.promise;
    expect(resultA.binding).toEqual(sourceA);
    await counts(page, [0, 0, 1, 0]);
    await closeCompactPanel(page);
    await chooseWholeEntry(page, entry);

    await page.getByRole("button", { name: "Transform selection", exact: true }).click();
    const movement = page.getByRole("region", { name: "Move selection controls", exact: true });
    await movement.getByRole("button", { name: "More movement tools", exact: true }).click();
    const tools = page.getByRole("dialog", { name: "More movement tools", exact: true });
    await tools.getByRole("button", { name: "Translate", exact: true }).click();
    await tools.getByRole("button", { name: "Step right", exact: true }).click();
    await tools.getByRole("button", { name: "Close movement panel", exact: true }).click();
    expect(await structure()).toEqual(originalProjection);
    waitingForB = true;
    await movement.getByRole("button", { name: "Apply movement", exact: true }).click();
    await expect(movement).toBeHidden();
    await expect.poll(async () => (await read()).revision).toBe(original.revision + 1);
    const moved = await read(), projectionB = await structure();
    const sourceB = source(moved.entries[0]);
    expect(projectionB.artifact_id).toBe(sourceB.source_artifact_id);
    expect(projectionB.artifact_id).not.toBe(originalProjection.artifact_id);
    expect(projectionB.structure.bonds).toEqual(originalProjection.structure.bonds);
    expect(projectionB.structure.atoms.map(atom => [atom.id, atom.element]))
      .toEqual(originalProjection.structure.atoms.map(atom => [atom.id, atom.element]));
    const translation = projectionB.structure.atoms[0].coordinates.map((value, axis) =>
      value - originalProjection.structure.atoms[0].coordinates[axis]);
    expect(Math.hypot(...translation)).toBeGreaterThan(0);
    for (const [index, atom] of projectionB.structure.atoms.entries()) {
      for (const [axis, position] of atom.coordinates.entries()) {
        expect(position - originalProjection.structure.atoms[index].coordinates[axis]).toBeCloseTo(translation[axis], 6);
      }
    }
    const resultB = await b.captured.promise;
    expect(resultB.binding).toEqual(sourceB);
    waitingForB = false;
    await openFilters(page);
    await counts(page, [0, 0, 1, 0]);

    await selectAtom(page, moved.entries[0]);
    await page.getByRole("button", { name: "Edit molecule", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Edit molecule", exact: true });
    const accepted = page.waitForResponse(response => response.request().method() === "POST"
      && new URL(response.url()).pathname === `${endpoint}/entries/${entry.id}/model-edits`);
    await editor.getByRole("button", { name: "Replace selected atom with N", exact: true }).click();
    const acknowledgement = await accepted;
    expect(acknowledgement.ok()).toBe(true);
    expect(acknowledgement.request().postDataJSON()).toMatchObject({
      expected_revision: moved.revision, expected_artifact_id: sourceB.source_artifact_id,
      selection: { atoms: [{ structure_id: entry.id, atom_id: 1 }] },
      action: { operation: "atom.element", element: "N" }, hydrogen_policy: "automatic",
    });
    const result = await acknowledgement.json() as SelectionEditResult;
    await expect.poll(async () => (await read()).revision).toBe(moved.revision + 1);
    const edited = await read(), projectionC = await structure();
    const sourceC = source(edited.entries[0]);
    expect(result.project.revision).toBe(edited.revision);
    expect(result.project.history).toEqual(edited.history);
    expect(source(result.project.entries[0])).toEqual(sourceC);
    expect(projectionC.artifact_id).toBe(sourceC.source_artifact_id);
    expect(new Set([originalProjection.artifact_id, projectionB.artifact_id, projectionC.artifact_id]).size).toBe(3);

    const priorIds = new Set(projectionB.structure.atoms.map(atom => atom.id));
    const retained = projectionC.structure.atoms.filter(atom => priorIds.has(atom.id));
    expect(retained.map(atom => [atom.id, atom.element, atom.coordinates]))
      .toEqual(projectionB.structure.atoms.map(atom => [atom.id, atom.id === 1 ? "N" : atom.element, atom.coordinates]));
    expect(projectionC.structure.bonds.filter(bond => priorIds.has(bond.atom_1_id) && priorIds.has(bond.atom_2_id)))
      .toEqual(projectionB.structure.bonds);

    // Automatic maintenance applies to the edited N and its one-hop carbon.
    // The unchanged oxygen is outside that local reconciliation.
    const hydrogen = result.hydrogen_reconciliation_report;
    expect(hydrogen).toMatchObject({ policy: "automatic", status: "complete", target_count: 2,
      completed_count: 2, unchanged_count: 0, skipped_count: 0, unprocessed_count: 0,
      added_hydrogen_count: 4, removed_hydrogen_count: 0, moved_hydrogen_count: 0 });
    const localSites = hydrogen!.sites;
    expect(localSites).toMatchObject([
      { atom_id: 1, status: "complete", added_hydrogen_ids: [4, 5], removed_hydrogen_ids: [], moved_hydrogen_ids: [] },
      { atom_id: 2, status: "complete", added_hydrogen_ids: [6, 7], removed_hydrogen_ids: [], moved_hydrogen_ids: [] },
    ]);
    const added = projectionC.structure.atoms.filter(atom => !priorIds.has(atom.id));
    expect(added.map(atom => [atom.id, atom.element, atom.formal_charge]))
      .toEqual([[4, "H", 0], [5, "H", 0], [6, "H", 0], [7, "H", 0]]);
    expect(added.every(atom => atom.coordinates.length === 3 && atom.coordinates.every(Number.isFinite))).toBe(true);
    const addedBonds = projectionC.structure.bonds.filter(bond => !priorIds.has(bond.atom_1_id) || !priorIds.has(bond.atom_2_id));
    const endpoints = addedBonds.map(bond => {
      expect(bond).toMatchObject({ order: 1, aromatic: false, inferred: true });
      return [bond.atom_1_id, bond.atom_2_id].sort((left, right) => left - right);
    });
    expect(endpoints).toEqual([[1, 4], [1, 5], [2, 6], [2, 7]]);
    await editor.getByRole("button", { name: "Close molecular editor", exact: true }).click();

    const currentIsC = async () => {
      await inspect(page, entry.id);
      await expect(carbonValue(page)).toHaveText("1", { timeout: 30_000 });
      await expect(header(page)).toContainText(sourceC.instance_id);
      const composition = header(page).locator(".ligand-designated-composition > div");
      await expect(composition.filter({ hasText: "Formula" }).locator("dd")).toHaveText("CH5NO");
      await expect(composition.filter({ hasText: "Formal charge" }).locator("dd")).toHaveText("0");
      await expect(header(page).locator("img")).toBeVisible();
      await expect(profile(page)).toHaveValue("ro5");
      await expect(properties(page).getByRole("status"))
        .toHaveText("Properties current Within profile criteria.");
      await expect(comparison(page).locator(".comparison-point")).toHaveCount(4);
      await expect(comparison(page).locator(".comparison-shape")).toHaveCount(1);
      await expect(comparison(page).locator(".comparison-segment")).toHaveCount(0);
      const table = comparison(page).locator(".comparison-table");
      if (await table.getAttribute("open") === null) await table.locator("summary").click();
      await expect(table.locator("tbody tr")).toHaveCount(4);
      for (const [descriptor, expected, criterion] of currentRo5) {
        const row = table.locator(`tr[data-descriptor="${descriptor}"]`);
        const displayed = row.locator("td > span").first();
        if (descriptor === "calculated_logp") expect(Number(await displayed.textContent())).toBeCloseTo(expected, 8);
        else await expect(displayed).toHaveText(String(expected) + (descriptor === "molecular_weight" ? " g/mol" : ""));
        await expect(row.locator("td > span").last()).toHaveText(criterion);
      }
      await openFilters(page);
      await settled(page);
      await counts(page, [0, 1, 0, 0]);
      expect(await visibleIds(page)).toEqual([]);
      expect(await read()).toEqual(edited);
      expect(await structure()).toEqual(projectionC);
    };
    await currentIsC();
    const inventoryC = await readJson<LigandCandidatesRead>(request,
      `${endpoint}/entries/${entry.id}/ligand-candidates?expected_artifact_id=${sourceC.source_artifact_id}&offset=0&limit=12`);
    expect(inventoryC).toMatchObject({ project_id: original.id, entry_id: entry.id,
      artifact_id: sourceC.source_artifact_id, designation: edited.entries[0].ligand_designation });
    const candidate = inventoryC.designated_candidate!;
    expect(candidate).toMatchObject({ atom_ids: sourceC.atom_ids, formula: "CH5NO", observed_formula: null, formal_charge: 0,
      chemistry_status: "qualified", chemistry_reason: null });
    const drawing = await readJson<LigandDepictionRead>(request,
      `${endpoint}/entries/${entry.id}/ligand-candidates/${encodeURIComponent(candidate.candidate_key)}/depiction?expected_artifact_id=${sourceC.source_artifact_id}`);
    expect(drawing).toMatchObject({ entry_id: entry.id, artifact_id: sourceC.source_artifact_id,
      candidate_key: candidate.candidate_key, status: "ready", formula: "CH5NO", input_hash: candidate.chemical_input_hash, provenance: "working_current" });
    const reportResponse = await request.post(`${endpoint}/ligand-properties/read`, {
      data: { entries: [sourceC], descriptor_ids: ["carbon_count", ...currentRo5.map(([descriptor]) => descriptor)] },
    });
    expect(reportResponse.ok()).toBe(true);
    const actualC = await reportResponse.json() as PropertyAggregate;
    expect(actualC.project_id).toBe(original.id);
    expect(actualC.entries).toHaveLength(1);
    expect(actualC.entries[0]).toMatchObject({ source: sourceC, status: "ready",
      report: { model_status: "qualified", model_reason: null } });
    const currentReport = actualC.entries[0].report!;
    expect(currentReport.input_hash).not.toBe(resultA.reportHash);
    expect(currentReport.input_hash).not.toBe(resultB.reportHash);
    expect(currentReport.values.find(value => value.descriptor_id === "carbon_count"))
      .toMatchObject({ status: "ready", value: 1, reason: null });
    for (const [descriptor, expected] of currentRo5) {
      expect(currentReport.values.find(value => value.descriptor_id === descriptor))
        .toMatchObject({ status: "ready", value: expect.closeTo(expected, 8), reason: null });
    }

    b.release.resolve();
    await b.completed.promise;
    const transportB = await transportOutcome(resultB);
    await currentIsC();
    a.release.resolve();
    await a.completed.promise;
    const transportA = await transportOutcome(resultA);
    await currentIsC();
    const after = await request.get(originalPath);
    expect(after.ok()).toBe(true);
    expect(await after.body()).toEqual(originalBytes);
    await attach(info, "actual-three-source-retirement", {
      revisions: [original.revision, moved.revision, edited.revision],
      old: [{ binding: resultA.binding, reportHash: resultA.reportHash, bodyHash: resultA.bodyHash, transport: transportA },
        { binding: resultB.binding, reportHash: resultB.reportHash, bodyHash: resultB.bodyHash, transport: transportB }],
      current: { binding: sourceC, reportHash: currentReport.input_hash,
        chemistryReason: candidate.chemistry_reason, propertyModelStatus: currentReport.model_status,
        propertyModelReason: currentReport.model_reason, drawingStatus: drawing.status, hydrogen }, releaseOrder: ["B", "A"],
    });
  } finally {
    a.release.resolve(); b.release.resolve();
    await page.unrouteAll({ behavior: "wait" });
    if (installComposition) {
      const current = await readJson<PropertyPreferences>(request, preferences);
      expect((await request.put(preferences, { data: { expected_revision: current.revision, enabled_categories: saved.enabled_categories } })).ok()).toBe(true);
    }
  }
});
