import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { AtomReference, Contact, Entry, Project, SelectionEditResult, StructureProjection } from "../../apps/web/src/api/types";
import type { LigandCandidatesRead } from "../../apps/web/src/ligands/types";
import type { PropertyAggregate, PropertyPreferences } from "../../apps/web/src/ligandProperties/types";
import type { observeEditPicks } from "../../apps/web/src/test/molecularEditHarness";
import type * as SelectionStoreModule from "../../apps/web/src/store/selection";
import { selectPair } from "./support/modeling";
import { openLigandInformation } from "./support/navigation";
import { orderInformationTargets, prepareInformationProject } from "./support/viewer-information";

declare global { interface Window { editingPicks: Awaited<ReturnType<typeof observeEditPicks>> } }

const preferencePath = "/api/v1/workspace/ligand-property-preferences";
const information = (page: Page) => page.getByRole("region", { name: "Ligand information panel", exact: true });
const properties = (page: Page) => information(page).getByRole("region", { name: "Properties", exact: true });
const refs = (entryId: string, ids: number[]): AtomReference[] => ids.map(atom_id => ({ structure_id: entryId, atom_id }));
// Exact declared source shape used by the scientific repeated-instance and API
// occurrence controls. Shared source entity 2 establishes occurrence membership,
// while absent chemical tables do not establish qualified depiction chemistry.
const repeatedComplex = () => Buffer.from(`data_exact
loop_
_entity.id
_entity.type
1 polymer
2 non-polymer
loop_
_struct_asym.id
_struct_asym.entity_id
A 1
B 2
C 2
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_alt_id
_atom_site.label_comp_id
_atom_site.label_asym_id
_atom_site.label_entity_id
_atom_site.label_seq_id
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
_atom_site.occupancy
_atom_site.B_iso_or_equiv
_atom_site.auth_seq_id
_atom_site.auth_asym_id
_atom_site.auth_atom_id
_atom_site.auth_comp_id
_atom_site.pdbx_PDB_ins_code
_atom_site.pdbx_PDB_model_num
ATOM 1 C CA . ALA A 1 1 0 0 0 1 10 1 A CA ALA ? 1
HETATM 2 C C1 . LIG B 2 . 3 0 0 1 10 7 B C1 LIG ? 1
HETATM 3 O O1 . LIG B 2 . 4 0 0 1 10 7 B O1 LIG ? 1
HETATM 4 C C1 . LIG C 2 . 6 0 0 1 10 7 C C1 LIG ? 1
HETATM 5 O O1 . LIG C 2 . 7 0 0 1 10 7 C O1 LIG ? 1
`);
async function readProject(request: APIRequestContext, id: string): Promise<Project> {
  const response = await request.get(`/api/v1/projects/${id}`); expect(response.ok()).toBe(true);
  return response.json() as Promise<Project>;
}
function fixtureEntry(project: Project, filename: string): Entry {
  const matches = project.entries.filter(entry => entry.original_filename === filename);
  expect(matches, filename).toHaveLength(1); return matches[0];
}
async function projection(request: APIRequestContext, project: Project, entry: Entry): Promise<StructureProjection> {
  const response = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/structure`, { params: { expected_artifact_id: entry.current_artifact_id! } });
  expect(response.ok()).toBe(true); const result = await response.json() as StructureProjection;
  expect([result.entry_id, result.artifact_id, result.projection_state]).toEqual([entry.id, entry.current_artifact_id, undefined]);
  expect(result.structure.atoms.map(atom => atom.id).sort((a, b) => a - b)).toEqual([...entry.atom_ids].sort((a, b) => a - b));
  return result;
}
async function selection(page: Page) {
  return page.evaluate(async () => {
    const path = "/src/store/selection.ts";
    const state = (await import(/* @vite-ignore */ path) as typeof SelectionStoreModule).useSelectionStore.getState();
    return { selection: state.selection, order: state.inspectionOrder, anchor: state.rangeAnchor };
  });
}
async function closeInformation(page: Page) {
  const drawer = page.getByRole("dialog", { name: "Ligand information panel", exact: true });
  if (await drawer.isVisible()) { await drawer.focus(); await page.keyboard.press("Escape"); await expect(drawer).toBeHidden(); }
}
async function atomPixel(page: Page, source: StructureProjection, atomId: number) {
  const atom = source.structure.atoms.find(item => item.id === atomId); expect(atom).toBeDefined();
  return page.evaluate(async ({ coordinates, reference }) => {
    const { atomPickPixel, settleSelectionScene } = await import("/src/test/selectionGestureHarness.ts");
    const engine = window.interactionEngines.at(-1)!;
    await settleSelectionScene(engine, reference);
    return atomPickPixel(engine, window.editingPicks.point(coordinates), reference);
  }, { coordinates: atom!.coordinates, reference: { structure_id: source.entry_id, atom_id: atomId } });
}

test("keeps a repeated raw-complex ligand fixed through other-target native inspection, measurements and reversible editing", async ({ page, request }, info) => {
  const beforePreferences = await (await request.get(preferencePath)).json() as PropertyPreferences;
  const configured = await request.put(preferencePath, { data: { expected_revision: beforePreferences.revision, enabled_categories: ["composition"] } });
  expect(configured.ok()).toBe(true);
  try {
    let imported = await prepareInformationProject(page, request, "Parent complex integration", [
      "tests/fixtures/complex/1stp.pdb", "tests/fixtures/editing/ethanol-3d.mol",
    ]);
    const repeatedOriginal = repeatedComplex();
    await page.getByRole("button", { name: "Import structures", exact: true }).first().click();
    const importer = page.getByRole("dialog", { name: "Import structures", exact: true });
    await importer.locator('input[type="file"]').setInputFiles({ name: "parent-repeated-source.cif", mimeType: "chemical/x-mmcif", buffer: repeatedOriginal });
    await importer.getByRole("button", { name: "Import", exact: true }).click();
    await expect(importer).toBeHidden();
    await expect(page.locator(".viewer-status")).toContainText("4 visible / 4 loaded");
    imported = await readProject(request, imported.id);
    const raw = fixtureEntry(imported, "parent-repeated-source.cif"), reference = fixtureEntry(imported, "1stp.pdb"), geometry = fixtureEntry(imported, "ordered-geometry.xyz"), editable = fixtureEntry(imported, "ethanol-3d.mol");
    expect(reference.structure_type).toBe("complex"); expect(reference.atom_count).toBe(1001);
    expect(raw.structure_type).toBe("complex"); expect(raw.atom_count).toBe(5);
    expect(raw.ligand_designation.status).toBe("selection_required");
    const endpoint = `/api/v1/projects/${imported.id}`;
    const originals = await Promise.all(imported.entries.map(async entry => ({ id: entry.id,
      bytes: await (await request.get(`${endpoint}/entries/${entry.id}/original`)).body() })));
    expect(originals.find(original => original.id === raw.id)!.bytes).toEqual(repeatedOriginal);
    const rawSource = await projection(request, imported, raw), referenceSource = await projection(request, imported, reference), geometrySource = await projection(request, imported, geometry), editableSource = await projection(request, imported, editable);
    expect(geometrySource.structure.atoms.map(atom => [atom.id, atom.element, atom.coordinates])).toEqual([
      [1, "C", [3, 0, 0]], [2, "N", [0, 0, 0]], [3, "O", [0, 3, 0]], [4, "F", [3, 3, 3]],
    ]);
    expect(editableSource.structure.atoms.find(atom => atom.id === 1)?.element).toBe("C");
    const candidatesResponse = await request.get(`${endpoint}/entries/${raw.id}/ligand-candidates`, { params: { expected_artifact_id: raw.current_artifact_id!, offset: 0, limit: 12 } });
    expect(candidatesResponse.ok()).toBe(true); const inventory = await candidatesResponse.json() as LigandCandidatesRead;
    expect([inventory.project_id, inventory.entry_id, inventory.artifact_id]).toEqual([imported.id, raw.id, raw.current_artifact_id]);
    // Inventory total also includes the polymer row. Repetition is proved by
    // exact selectable memberships and the independently source-qualified count.
    expect(inventory.total).toBe(3); expect(inventory.candidates).toHaveLength(3);
    const selectable = inventory.candidates.filter(candidate => inventory.selectable_candidate_keys.includes(candidate.candidate_key));
    expect(selectable.map(candidate => candidate.atom_ids).sort((left, right) => left[0] - right[0])).toEqual([[2, 3], [4, 5]]);
    for (const candidate of selectable) {
      expect(candidate.occurrence_count).toBe(2); expect(candidate.occurrence_basis).toBe("verified_source_entity_v1");
      expect(candidate.chemistry_status).toBe("unavailable");
    }
    const chosen = selectable.find(candidate => candidate.locations.some(location => location.residue_name === "LIG" && location.author_number === 7 && location.chain_name === "C"));
    expect(chosen).toBeDefined(); expect(chosen!.boundary_status).toBe("qualified");
    expect(chosen!.chemistry_status).toBe("unavailable");
    expect(chosen!.atom_ids).toEqual([4, 5]);
    expect(chosen!.residue_ids).toHaveLength(1);
    const chosenResidue = rawSource.structure.residues.find(residue => residue.id === chosen!.residue_ids[0])!;
    expect(chosenResidue).toMatchObject({ name: "LIG", author_number: 7 });
    expect(rawSource.structure.chains.find(chain => chain.id === chosenResidue.chain_id)?.name).toBe("C");
    expect(rawSource.structure.atoms.filter(atom => atom.residue_id === chosenResidue.id).map(atom => atom.id)).toEqual([4, 5]);
    const beforeChoice = await selection(page);
    await openLigandInformation(page);
    await information(page).getByRole("combobox", { name: "Entry", exact: true }).selectOption(raw.id);
    await information(page).getByRole("button", { name: "Choose", exact: true }).click();
    const chooser = page.getByRole("dialog", { name: "Choose ligand of interest", exact: true });
    await expect(chooser.getByRole("radio", { disabled: false })).toHaveCount(2);
    await chooser.getByRole("radio", { name: /LIG 7 · chain C/ }).check();
    await chooser.getByRole("button", { name: "Use ligand", exact: true }).click(); await expect(chooser).toBeHidden();
    const assignedProject = await readProject(request, imported.id), designation = assignedProject.entries.find(entry => entry.id === raw.id)!.ligand_designation;
    expect(designation).toMatchObject({ status: "resolved", origin: "manual", source_artifact_id: raw.current_artifact_id, atom_ids: chosen!.atom_ids });
    expect(designation.instance_id).not.toBe(chosen!.candidate_key);
    expect(await selection(page)).toEqual(beforeChoice);
    await properties(page).getByRole("combobox", { name: "Profile", exact: true }).selectOption("ro5");
    const fixedInformation = async () => {
      await openLigandInformation(page);
      await expect(information(page).getByRole("combobox", { name: "Entry", exact: true })).toHaveValue(raw.id);
      const header = information(page).getByRole("group", { name: "Designated ligand information", exact: true });
      await expect(header).toContainText(designation.instance_id!);
      await expect(header).toContainText("2D unavailable"); await expect(header.locator("img")).toHaveCount(0);
      const composition = header.locator(".ligand-designated-composition > div");
      await expect(composition.filter({ hasText: "Observed composition" }).locator("dd")).toHaveText("CO");
      await expect(composition.filter({ hasText: "Formal charge" }).locator("dd")).toHaveText("Unavailable");
      await expect(properties(page).locator(".ligand-properties-reference")).toHaveCount(0);
      await expect(properties(page).getByRole("status")).toContainText("Some properties are unavailable");
      await expect(properties(page).getByRole("status")).toContainText("Profile unavailable for the current molecular representation.");
      for (const [label, count] of [["Heavy atoms", "2"], ["Heteroatoms", "1"], ["Carbon atoms", "1"]]) {
        await expect(properties(page).locator(".ligand-properties-groups dl > div").filter({ has: page.locator("dt", { hasText: label }) }).locator("dd")).toHaveText(count);
      }
      const comparison = properties(page).getByRole("region", { name: "Profile comparison", exact: true });
      await expect(comparison.locator(".comparison-point, .comparison-shape")).toHaveCount(0);
      const table = comparison.locator(".comparison-table"); if (await table.getAttribute("open") === null) await table.locator("summary").click();
      await expect(table.locator("tbody tr")).toHaveCount(4);
      await expect(table.locator('tr[data-descriptor="molecular_weight"] td > span:first-child')).toHaveText("Unavailable");
      const current = await readProject(request, imported.id), currentRaw = current.entries.find(entry => entry.id === raw.id)!;
      expect(currentRaw.ligand_designation).toEqual(designation); expect(currentRaw.current_artifact_id).toBe(raw.current_artifact_id);
      await closeInformation(page);
      return current;
    };
    await fixedInformation();
    const reportResponse = await request.post(`${endpoint}/ligand-properties/read`, { data: {
      entries: [{ entry_id: raw.id, source_artifact_id: raw.current_artifact_id, instance_id: designation.instance_id, atom_ids: designation.atom_ids }],
      descriptor_ids: ["heavy_atom_count", "heteroatom_count", "carbon_count", "formal_charge", "molecular_weight", "hbd", "hba", "calculated_logp"],
    } });
    expect(reportResponse.ok()).toBe(true); const aggregate = await reportResponse.json() as PropertyAggregate;
    const rawReport = aggregate.entries.find(row => row.source.entry_id === raw.id)!;
    expect(rawReport.source).toEqual({ entry_id: raw.id, source_artifact_id: raw.current_artifact_id, instance_id: designation.instance_id, atom_ids: designation.atom_ids });
    expect(rawReport.report?.model_status).toBe("unavailable"); expect(rawReport.report?.contains_formally_charged_atoms).toBeNull();
    expect(rawReport.report?.ccd_reference ?? null).toBeNull();
    expect(rawReport.report?.values.find(value => value.descriptor_id === "formal_charge")).toMatchObject({ status: "unavailable", value: null, reason: "atomic_charge_not_qualified" });

    await selectPair(page, geometry.id, [1, 2, 3, 4], info.project.name === "mobile-chromium");
    await page.getByRole("button", { name: "Focus selection", exact: true }).click();
    await selectPair(page, geometry.id, [1], info.project.name === "mobile-chromium");
    const beforeInspection = await selection(page);
    if (info.project.name === "chromium") {
      const pixel = await atomPixel(page, geometrySource, 4), canvas = page.locator(".molstar-host canvas").first();
      await canvas.hover({ position: pixel });
      await expect.poll(() => page.evaluate(() => {
        const event = window.interactionEngines.at(-1)!.getAtomHover();
        return event ? { reference: event.reference, artifactId: event.source.artifactId } : null;
      })).toEqual({ reference: { structure_id: geometry.id, atom_id: 4 }, artifactId: geometry.current_artifact_id });
      await expect(page.getByTestId("viewer-atom-information")).toContainText("F");
      await page.mouse.move(0, 0);
    } else {
      // Touch has no persistent hover. Exercise the retained selected-atom route.
      await page.getByRole("button", { name: "Atom details", exact: true }).click();
      const details = page.getByRole("dialog", { name: "Atom details", exact: true });
      await expect(details.locator(".viewer-info-properties > div").filter({ has: page.getByText("Atom ID", { exact: true }) }).locator("dd")).toHaveText("1");
      await expect(details).toContainText("3.000, 0.000, 0.000");
      await details.getByRole("button", { name: "Close viewer information", exact: true }).click();
    }
    expect(await selection(page)).toEqual(beforeInspection); await fixedInformation();
    for (const [ids, expected] of [[[1, 2], "Distance 3.00 Å"], [[1, 2, 3], "Angle 90.0°"], [[1, 2, 3, 4], "Torsion -45.0°"]] as const) {
      await selectPair(page, geometry.id, [...ids], info.project.name === "mobile-chromium");
      if (ids.length > 2) await orderInformationTargets(page, geometry.id, [...ids]);
      await expect(page.getByTestId("viewer-selection-geometry")).toHaveText(expected);
    }
    await fixedInformation();
    const ordered = await selection(page);
    expect(ordered.order).toEqual(refs(geometry.id, [1, 2, 3, 4]));
    expect(await readProject(request, imported.id)).toEqual(assignedProject);
    await page.getByRole("button", { name: "Measurements", exact: true }).click();
    const measurements = page.getByRole("dialog", { name: "Measurements", exact: true });
    await measurements.getByRole("button", { name: "Torsion", exact: true }).click();
    await measurements.getByRole("button", { name: "Use selection", exact: true }).click();
    await expect(measurements.locator(".measurement-target")).toHaveCount(4);
    for (const [index, id] of [1, 2, 3, 4].entries()) await expect(measurements.locator(".measurement-target").nth(index)).toContainText(` · atom ${id}`);
    await measurements.getByLabel("Measurement name", { exact: true }).fill("Parent complex torsion");
    await measurements.getByRole("button", { name: "Save measurement", exact: true }).click();
    await expect(measurements.getByLabel("Measurement name", { exact: true })).toHaveValue("");
    const saved = await readProject(request, imported.id), record = saved.measurements.find(item => item.name === "Parent complex torsion")!;
    expect(record).toMatchObject({ kind: "dihedral", visible: true, atom_references: refs(geometry.id, [1, 2, 3, 4]) });
    expect(saved.revision).toBe(assignedProject.revision + 1); expect(await selection(page)).toEqual(ordered);
    await measurements.getByRole("button", { name: "Close contacts", exact: true }).click();
    const contacts = measurements.getByRole("region", { name: "Close contacts", exact: true });
    await contacts.getByRole("combobox", { name: "Structure", exact: true }).selectOption(geometry.id);
    await contacts.getByLabel("Cutoff (Å)").fill("4");
    const contactRead = page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === `${endpoint}/contacts`);
    await contacts.getByRole("button", { name: "Find contacts", exact: true }).click();
    const contactResponse = await contactRead; expect(contactResponse.ok()).toBe(true);
    expect(contactResponse.request().postDataJSON()).toEqual({ entry_id: geometry.id, cutoff: 4, minimum_distance: 0.5, expected_artifact_id: geometry.current_artifact_id });
    const contactRows = await contactResponse.json() as Contact[];
    expect(contactRows.map(row => [row.atom_1.atom_id, row.atom_2.atom_id, row.distance])).toEqual([[1, 2, 3], [2, 3, 3]]);
    await expect(contacts.locator(".contact-results button")).toHaveCount(2);
    await contacts.getByRole("button", { name: "Atoms 1–2 3.00 Å", exact: true }).click();
    expect((await selection(page)).selection.atoms).toEqual(refs(geometry.id, [1, 2]));
    await measurements.getByRole("button", { name: "Close measurements", exact: true }).click();
    expect(await readProject(request, imported.id)).toEqual(saved); await fixedInformation();

    await selectPair(page, editable.id, [1], info.project.name === "mobile-chromium");
    const beforeEdit = await readProject(request, imported.id);
    await page.getByRole("button", { name: "Edit molecule", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Edit molecule", exact: true });
    await editor.getByRole("button", { name: "Atoms", exact: true }).click();
    const editedResponse = page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === `${endpoint}/entries/${editable.id}/model-edits`);
    await editor.getByRole("button", { name: "Replace selected atom with N", exact: true }).click();
    const acknowledgement = await editedResponse; expect(acknowledgement.ok()).toBe(true);
    expect(acknowledgement.request().postDataJSON()).toMatchObject({ expected_revision: beforeEdit.revision, expected_artifact_id: editable.current_artifact_id,
      selection: { atoms: refs(editable.id, [1]) }, action: { operation: "atom.element", element: "N" }, hydrogen_policy: "automatic" });
    const result = await acknowledgement.json() as SelectionEditResult, afterEdit = await readProject(request, imported.id), next = afterEdit.entries.find(entry => entry.id === editable.id)!;
    expect(result.project.revision).toBe(beforeEdit.revision + 1); expect(afterEdit.revision).toBe(result.project.revision);
    expect(next.current_artifact_id).not.toBe(editable.current_artifact_id);
    const changed = await projection(request, afterEdit, next);
    expect(changed.structure.atoms.find(atom => atom.id === 1)?.element).toBe("N");
    expect(changed.structure.atoms.filter(atom => atom.element !== "H").map(atom => [atom.id, atom.element, atom.coordinates]))
      .toEqual(editableSource.structure.atoms.filter(atom => atom.element !== "H").map(atom => [atom.id, atom.id === 1 ? "N" : atom.element, atom.coordinates]));
    const heavyIds = new Set(editableSource.structure.atoms.filter(atom => atom.element !== "H").map(atom => atom.id));
    expect(changed.structure.bonds.filter(bond => heavyIds.has(bond.atom_1_id) && heavyIds.has(bond.atom_2_id)))
      .toEqual(editableSource.structure.bonds.filter(bond => heavyIds.has(bond.atom_1_id) && heavyIds.has(bond.atom_2_id)));
    await editor.getByRole("button", { name: "Close molecular editor", exact: true }).click();
    await fixedInformation();
    await page.getByRole("button", { name: /^Undo:/ }).click();
    await expect.poll(async () => (await readProject(request, imported.id)).entries.find(entry => entry.id === editable.id)!.current_artifact_id).toBe(editable.current_artifact_id);
    const undone = await fixedInformation(), undoneEntry = undone.entries.find(entry => entry.id === editable.id)!;
    expect(undoneEntry.current_artifact_id).toBe(editable.current_artifact_id);
    expect((await projection(request, undone, undoneEntry)).structure).toEqual(editableSource.structure);
    await page.getByRole("button", { name: /^Redo:/ }).click();
    await expect.poll(async () => (await readProject(request, imported.id)).entries.find(entry => entry.id === editable.id)!.current_artifact_id).toBe(next.current_artifact_id);
    const redone = await fixedInformation(), redoneEntry = redone.entries.find(entry => entry.id === editable.id)!;
    expect(redoneEntry.current_artifact_id).toBe(next.current_artifact_id);
    expect((await projection(request, redone, redoneEntry)).structure).toEqual(changed.structure);
    expect(redone.measurements.find(item => item.id === record.id)).toEqual(record);
    expect(await projection(request, redone, raw)).toEqual(rawSource);
    expect(await projection(request, redone, reference)).toEqual(referenceSource);
    expect(await projection(request, redone, geometry)).toEqual(geometrySource);
    for (const original of originals) expect(await (await request.get(`${endpoint}/entries/${original.id}/original`)).body()).toEqual(original.bytes);
    await info.attach("parent-complex-source-and-targets", { contentType: "application/json", body: JSON.stringify({
      designation, rawSource: { entryId: raw.id, artifactId: raw.current_artifact_id, candidateKey: chosen!.candidate_key, boundary: chosen!.boundary_status, chemistry: chosen!.chemistry_status },
      unchanged1STP: { entryId: reference.id, artifactId: reference.current_artifact_id, atomCount: reference.atom_count, role: "Independent original source control; no repeated-occurrence claim" },
      orderedReferences: record.atom_references, savedMeasurementId: record.id, contacts: contactRows,
      edit: { entryId: editable.id, beforeArtifact: editable.current_artifact_id, afterArtifact: next.current_artifact_id },
      pointerRoute: info.project.name === "chromium" ? "native fine-pointer hover" : "selected-atom touch inspection; persistent hover is unavailable on this input profile",
    }) });
  } finally {
    const current = await (await request.get(preferencePath)).json() as PropertyPreferences;
    const restored = await request.put(preferencePath, { data: { expected_revision: current.revision, enabled_categories: beforePreferences.enabled_categories } });
    expect(restored.ok()).toBe(true);
  }
});
