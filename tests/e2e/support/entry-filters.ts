import { createHash } from "node:crypto";
import { expect, type APIRequestContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import type * as SelectionStoreModule from "../../../apps/web/src/store/selection";
import type * as NavigationStoreModule from "../../../apps/web/src/store/navigation";
import type { Entry, Project, StructureProjection } from "../../../apps/web/src/api/types";
import type { DescriptorRegistry, PropertyAggregate, PropertyDemand, PropertyRequest, PropertySource } from "../../../apps/web/src/ligandProperties/types";
import { prepare } from "./interactions";
import { closeSelectionTools, openLigandInformation, openSelectionTools, showEntries } from "./navigation";

export const browser = (page: Page) => page.getByRole("region", { name: "Project browser", exact: true });
export const filters = (page: Page) => browser(page).getByRole("region", { name: "Entry filters", exact: true });
export const results = (page: Page) => browser(page).locator('.browser-results[aria-label="Project structures"]');
export const properties = (page: Page) => page.getByRole("region", { name: "Properties", exact: true });
export const carbonValue = (page: Page) => properties(page).locator(".ligand-properties-groups dt")
  .filter({ hasText: /^Carbon atoms$/ }).locator("..").locator("dd");
export const range = (page: Page, id = "carbon_count") => filters(page).locator(`[data-filter-property="${id}"]`);
export const digest = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve };
}
export async function closeCompactPanel(page: Page) {
  const panel = page.locator("aside.mobile-panel[role=dialog]");
  if (await panel.isVisible()) { await panel.focus(); await page.keyboard.press("Escape"); await expect(panel).toBeHidden(); }
}
export async function openBrowser(page: Page) {
  const compact = await page.evaluate(() => matchMedia("(max-width: 840px)").matches);
  await expect(page.getByRole("button", { name: "Project browser", exact: true })).toHaveCount(compact ? 1 : 0);
  if (!await browser(page).isVisible()) {
    if (compact) { await closeCompactPanel(page); await page.getByRole("button", { name: "Project browser", exact: true }).click(); }
    else await page.getByRole("button", { name: "Expand project browser", exact: true }).click();
  }
  await expect(browser(page)).toBeVisible(); await showEntries(page);
}
export async function openFilters(page: Page) {
  await openBrowser(page);
  const button = filters(page).getByRole("button", { name: /^Filters / });
  if (await button.getAttribute("aria-expanded") !== "true") await button.click();
  await expect(filters(page).getByRole("textbox", { name: "Name", exact: true })).toBeVisible();
}
export async function inspect(page: Page, id: string) {
  await closeCompactPanel(page); await openLigandInformation(page);
  await page.getByRole("region", { name: "Ligand of interest", exact: true })
    .getByRole("combobox", { name: "Entry", exact: true }).selectOption(id);
}
export async function setTheme(page: Page, theme: "light" | "dark") {
  await closeCompactPanel(page);
  const toggle = page.getByRole("button", { name: `Use ${theme} theme`, exact: true });
  if (await toggle.isVisible()) await toggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}
export async function project(request: APIRequestContext, id: string): Promise<Project> {
  const response = await request.get(`/api/v1/projects/${id}`); expect(response.ok()).toBe(true);
  return await response.json() as Project;
}
export async function fixture(page: Page, request: APIRequestContext, theme: "light" | "dark", label: string, charged = false, secondarySmiles = "CCC propane\n") {
  const specimens = [{ file: "filters-ethanol.smi", smiles: "CCO ethanol\n" },
    { file: "filters-secondary.smi", smiles: secondarySmiles },
    ...(charged ? [{ file: "filters-charged.smi", smiles: "CC[NH3+] ethylammonium\n" }] : [])];
  let current = await prepare(page, request, specimens.map(value => ({ name: value.file,
    mimeType: "chemical/x-daylight-smiles", buffer: Buffer.from(value.smiles) })), `${label} ${theme}`);
  const entries = specimens.map(value => {
    const entry = current.entries.find(row => row.original_filename === value.file);
    expect(entry).toBeTruthy(); expect(entry!.ligand_designation.status).toBe("resolved"); return entry!;
  });
  const group = await request.post(`/api/v1/projects/${current.id}/groups`, { data: {
    expected_revision: current.revision, name: "Filter fixtures", entry_ids: entries.map(entry => entry.id) } });
  expect(group.ok()).toBe(true); current = await group.json() as Project;
  await page.reload(); await expect(page.locator(".viewer-status")).toContainText(`${specimens.length} visible / ${specimens.length} loaded`);
  await setTheme(page, theme); await openBrowser(page);
  const originals = new Map<string, string>();
  for (const [index, entry] of entries.entries()) {
    const raw = await request.get(`/api/v1/projects/${current.id}/entries/${entry.id}/original`); expect(raw.ok()).toBe(true);
    const hash = digest(await raw.body()); expect(hash).toBe(digest(Buffer.from(specimens[index].smiles))); originals.set(entry.id, hash);
  }
  return { project: await project(request, current.id), ethanol: entries[0], secondary: entries[1], charged: entries[2], originals };
}
export async function originalProof(request: APIRequestContext, id: string, expected: ReadonlyMap<string, string>) {
  for (const [entry, hash] of expected) {
    const response = await request.get(`/api/v1/projects/${id}/entries/${entry}/original`); expect(response.ok()).toBe(true);
    expect(digest(await response.body())).toBe(hash);
  }
}
export async function carbonRange(page: Page, minimum: string | null = "2", maximum: string | null = "2") {
  await openFilters(page);
  await filters(page).getByRole("combobox", { name: "Add property", exact: true }).selectOption("carbon_count");
  const row = range(page);
  if (minimum !== null) await row.getByRole("textbox", { name: "Carbon atoms Min", exact: true }).fill(minimum);
  if (maximum !== null) await row.getByRole("textbox", { name: "Carbon atoms Max", exact: true }).fill(maximum);
  await row.getByRole("checkbox", { name: "Enable Carbon atoms", exact: true }).check();
}
export async function counts(page: Page, expected: readonly [number, number, number, number]) {
  for (const [index, label] of ["Matching", "Excluded", "Pending", "Unavailable"].entries()) {
    await expect(filters(page).locator(".entry-filters-summary dt").filter({ hasText: new RegExp(`^${label}$`) })
      .locator("..").locator("dd")).toHaveText(String(expected[index]));
  }
}
export async function visibleIds(page: Page): Promise<string[]> {
  return results(page).locator(".entry-row").evaluateAll(nodes => nodes.map(node => node.getAttribute("data-entry-id")!));
}
export async function settled(page: Page) { await expect(filters(page).locator(".entry-filters-update > span")).toHaveText("Updates idle", { timeout: 30_000 }); }
export async function canonicalState(page: Page) {
  return page.evaluate(async () => {
    const selectionModule = "/src/store/selection.ts", navigationModule = "/src/store/navigation.ts";
    const { useSelectionStore } = await import(/* @vite-ignore */ selectionModule) as typeof SelectionStoreModule;
    const { useNavigationStore } = await import(/* @vite-ignore */ navigationModule) as typeof NavigationStoreModule;
    const navigation = useNavigationStore.getState();
    // Read-only production store inspection, never grant or mutate controller authority.
    return { selection: structuredClone(useSelectionStore.getState().selection),
      projectId: navigation.projectId, inspectedEntryId: navigation.inspectedEntryId } as {
        selection: { atoms: { structure_id: string; atom_id: number }[] }; projectId: string | null; inspectedEntryId: string | null };
  });
}
export function source(entry: Entry): PropertySource {
  const designation = entry.ligand_designation;
  expect(designation.status).toBe("resolved"); expect(designation.instance_id).toBeTruthy(); expect(entry.current_artifact_id).toBeTruthy();
  return { entry_id: entry.id, source_artifact_id: entry.current_artifact_id!, instance_id: designation.instance_id!, atom_ids: [...designation.atom_ids] };
}
/** Actual production READ; independent expected count comes from normalized source membership. */
export async function qualifiedCarbon(request: APIRequestContext, current: Project, entry: Entry) {
  const captured = source(entry), endpoint = `/api/v1/projects/${current.id}`;
  const registryResponse = await request.get("/api/v1/ligand-properties/registry"); expect(registryResponse.ok()).toBe(true);
  const registry = await registryResponse.json() as DescriptorRegistry;
  const response = await request.post(`${endpoint}/ligand-properties/read`, { data: { entries: [captured], descriptor_ids: ["carbon_count"] } });
  expect(response.ok()).toBe(true); const body = await response.json() as PropertyAggregate;
  expect(body.project_id).toBe(current.id); expect(body.entries).toHaveLength(1);
  const row = body.entries[0]; expect(row.source).toEqual(captured); expect(row.status).toBe("ready"); expect(row.report).not.toBeNull();
  const report = row.report!; expect(report.model_status).toBe("qualified"); expect(report.model_reason).toBeNull(); expect(report.input_hash).toMatch(/^[0-9a-f]{64}$/);
  for (const key of ["implementation_version", "policy_version", "library_version"] as const) expect(report[key]).toBe(registry[key]);
  const structureResponse = await request.get(`${endpoint}/entries/${entry.id}/structure`); expect(structureResponse.ok()).toBe(true);
  const structure = await structureResponse.json() as StructureProjection; expect(structure.artifact_id).toBe(captured.source_artifact_id);
  const ids = new Set(captured.atom_ids), selected = structure.structure.atoms.filter(atom => ids.has(atom.id)); expect(selected).toHaveLength(ids.size);
  const expected = selected.filter(atom => atom.element === "C").length;
  const value = report.values.find(value => value.descriptor_id === "carbon_count");
  expect(value).toMatchObject({ status: "ready", value: expected, reason: null }); expect(report.coverage).toContain("carbon_count");
  return { source: captured, expected, report, explicitMembershipCarbonAtoms: selected.filter(atom => atom.element === "C").map(atom => atom.id) };
}
export interface Traffic { method: string; path: string; body: PropertyDemand | PropertyRequest | null }
export function traffic(page: Page) {
  const records: Traffic[] = [];
  page.on("request", outgoing => {
    const path = new URL(outgoing.url()).pathname;
    if (path.includes("/ligand-properties/")) records.push({ method: outgoing.method(), path,
      body: outgoing.postData() === null ? null : outgoing.postDataJSON() as PropertyDemand | PropertyRequest });
  });
  return records;
}
export async function selectAtom(page: Page, entry: Entry) {
  await closeCompactPanel(page); const tools = await openSelectionTools(page);
  await tools.getByRole("combobox", { name: "Select by", exact: true }).selectOption("atom_reference");
  await tools.getByRole("group", { name: "Selection operation mode", exact: true }).getByRole("button", { name: "Replace", exact: true }).click();
  await tools.getByRole("textbox", { name: "Value", exact: true }).fill(`${entry.id}:1`);
  await tools.getByRole("button", { name: "Apply query", exact: true }).click();
  await expect(tools.getByRole("status")).toHaveText("Selected 1 atom.");
  await expect(page.locator(".viewer-status")).toContainText("/ 1 selected");
  await closeSelectionTools(page);
}
export async function reachable(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  const position = await control.evaluate(node => {
    const box = node.getBoundingClientRect(); let left = 0, top = 0, right = innerWidth, bottom = innerHeight;
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent), rect = parent.getBoundingClientRect();
      if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) { left = Math.max(left, rect.left); right = Math.min(right, rect.right); }
      if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) { top = Math.max(top, rect.top); bottom = Math.min(bottom, rect.bottom); }
    }
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, viewport: { left, right, top, bottom }, hit: hit === node || node.contains(hit) };
  });
  expect(position.left).toBeGreaterThanOrEqual(position.viewport.left - 1); expect(position.right).toBeLessThanOrEqual(position.viewport.right + 1);
  expect(position.top).toBeGreaterThanOrEqual(position.viewport.top - 1); expect(position.bottom).toBeLessThanOrEqual(position.viewport.bottom + 1); expect(position.hit).toBe(true);
  return position;
}
export async function attach(info: TestInfo, name: string, value: unknown) { await info.attach(name, { contentType: "application/json", body: JSON.stringify(value, null, 2) }); }
