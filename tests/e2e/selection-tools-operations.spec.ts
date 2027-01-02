import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { AtomReference, Entry, Project, Selection, StructureProjection } from "../../apps/web/src/api/types";
import type { loadOperationSources } from "../../apps/web/src/selection/loadOperationSources";
import type * as SelectionStoreModule from "../../apps/web/src/store/selection";
import type * as StructureQueryModule from "../../apps/web/src/structures/query";
import { closeSelectionTools, openSelectionTools } from "./support/navigation";

declare global { interface Window {
  __selectionOperationClient: Parameters<typeof loadOperationSources>[0];
  __selectionOperationWaiter?: { phase: "pending" | "completed" | "failed"; entryId?: string; artifactId?: string; atomIds?: number[]; error?: string };
  __selectionOperationEmissions: Selection[];
  __selectionOperationStop?: () => void;
} }

interface Input { name: string; mimeType: string; buffer: Buffer }
const spatialInputs = (): Input[] => [
  { name: "selection-visible.xyz", mimeType: "chemical/x-xyz", buffer: Buffer.from("1\nSelection visible\nC 0 0 0\n") },
  { name: "selection-hidden.xyz", mimeType: "chemical/x-xyz", buffer: Buffer.from("3\nSelection hidden\nC 0 0 0\nN 4 0 0\nO 10 0 0\n") },
  { name: "selection-locked.xyz", mimeType: "chemical/x-xyz", buffer: Buffer.from("1\nSelection locked\nF 20 0 0\n") },
];
const readProject = async (request: APIRequestContext, id: string): Promise<Project> => {
  const response = await request.get(`/api/v1/projects/${id}`);
  expect(response.ok()).toBe(true);
  return response.json() as Promise<Project>;
};
const ordered = (refs: readonly AtomReference[]) => [...refs].sort((a, b) => a.structure_id.localeCompare(b.structure_id) || a.atom_id - b.atom_id);
const refKey = (ref: AtomReference) => JSON.stringify([ref.structure_id, ref.atom_id]);

// Set up genuine immutable artifacts before opening the workspace. Hidden inputs
// must not depend on a visible viewer or a previous selection warming their reads.
async function createInputs(request: APIRequestContext, inputs: Input[], label: string, hiddenFilenames = inputs.slice(1).map(input => input.name)) {
  const created = await request.post("/api/v1/projects", { data: { name: `${label} ${Date.now()}` } });
  expect(created.status()).toBe(201);
  let project = await created.json() as Project;
  const importedIds = new Map<string, string>();
  const boundEntry = (filename: string): Entry => {
    const matches = project.entries.filter(entry => entry.id === importedIds.get(filename) && entry.original_filename === filename);
    expect(matches, `Unique imported identity for ${filename}`).toHaveLength(1);
    return matches[0];
  };
  for (const input of inputs) {
    expect(importedIds.has(input.name)).toBe(false);
    const priorIds = new Set(project.entries.map(entry => entry.id));
    const imported = await request.post(`/api/v1/projects/${project.id}/imports`, { multipart: {
      expected_revision: String(project.revision), generate_3d: "true", infer_bonds: "true", files: input,
    } });
    expect(imported.status()).toBe(201);
    project = await readProject(request, project.id);
    const added = project.entries.filter(entry => !priorIds.has(entry.id));
    expect(added).toHaveLength(1);
    expect(added[0].original_filename).toBe(input.name);
    importedIds.set(input.name, added[0].id);
  }
  expect(project.entries).toHaveLength(inputs.length);
  for (const [index, input] of inputs.entries()) {
    const entry = boundEntry(input.name);
    const renamed = await request.patch(`/api/v1/projects/${project.id}/entries/${entry.id}`, { data: {
      expected_revision: project.revision, name: `Selection ${index === 0 ? "visible" : index === 1 ? "hidden" : "locked"}`,
      description: entry.description, user_metadata: entry.user_metadata,
    } });
    expect(renamed.ok()).toBe(true); project = await renamed.json() as Project;
  }
  for (const filename of hiddenFilenames) {
    const entry = boundEntry(filename);
    const hidden = await request.post(`/api/v1/projects/${project.id}/entries/${entry.id}/visibility`, { data: { expected_revision: project.revision, value: false } });
    expect(hidden.ok()).toBe(true); project = await hidden.json() as Project;
  }
  const lockedId = boundEntry(inputs.at(-1)!.name).id;
  const locked = await request.post(`/api/v1/projects/${project.id}/entries/${lockedId}/lock`, { data: { expected_revision: project.revision, value: true } });
  expect(locked.ok()).toBe(true); project = await locked.json() as Project;
  // GET is the comparison baseline; retain its canonical order and serialized
  // timestamps exactly, rather than comparing a mutation-response presentation.
  project = await readProject(request, project.id);
  const fixtures = new Map(inputs.map(input => [input.name, boundEntry(input.name)]));
  for (const filename of hiddenFilenames) expect(fixtures.get(filename)!.visible).toBe(false);
  expect(fixtures.get(inputs.at(-1)!.name)!.locked).toBe(true);
  return { project, fixtures };
}

async function openProject(page: Page, project: Project, exposeClient = false) {
  if (exposeClient) await page.route("**/src/workspace.tsx*", async route => {
    const response = await route.fetch();
    // Passive access to the real provider's client; its original source is intact.
    await route.fulfill({ response, body: `${await response.text()}\nwindow.__selectionOperationClient = queryClient;` });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("dialog", { name: "Projects", exact: true }).getByRole("button", { name: new RegExp(`^${project.name}`) }).click();
  const visible = project.entries.filter(entry => entry.visible).length;
  await expect(page.locator(".viewer-status")).toContainText(`${visible} visible / ${visible} loaded`);
}

async function selection(page: Page): Promise<Selection> {
  return page.evaluate(async () => {
    const path = "/src/store/selection.ts";
    const { useSelectionStore } = await import(/* @vite-ignore */ path) as typeof SelectionStoreModule;
    return useSelectionStore.getState().selection;
  });
}

async function recordSelection(page: Page) {
  await page.evaluate(async () => {
    const path = "/src/store/selection.ts";
    const { useSelectionStore } = await import(/* @vite-ignore */ path) as typeof SelectionStoreModule;
    window.__selectionOperationStop?.();
    window.__selectionOperationEmissions = [];
    window.__selectionOperationStop = useSelectionStore.subscribe((state, before) => {
      if (state.selection !== before.selection) window.__selectionOperationEmissions.push(state.selection);
    });
  });
}

async function selectVisibleEntry(page: Page, entry: Entry) {
  const launcher = page.getByRole("button", { name: "Project browser", exact: true });
  if (await launcher.isVisible()) await launcher.click();
  await page.locator(`.entry-row[data-entry-id="${entry.id}"] .entry-select`).click();
  await expect.poll(async () => ordered((await selection(page)).atoms)).toEqual(ordered(entry.atom_ids.map(atom_id => ({ structure_id: entry.id, atom_id }))));
  return openSelectionTools(page);
}

async function predicate(tools: Locator, field: string, value: string, mode: "Replace" | "Add" | "Subtract" | "Toggle", count: number) {
  await tools.getByRole("group", { name: "Selection operation mode", exact: true }).getByRole("button", { name: mode, exact: true }).click();
  await tools.getByRole("combobox", { name: "Select by", exact: true }).selectOption(field);
  await tools.getByRole("textbox", { name: "Value", exact: true }).fill(value);
  await tools.getByRole("button", { name: "Apply query", exact: true }).click();
  await expect(tools.getByRole("status")).toHaveText(`Selected ${count} ${count === 1 ? "atom" : "atoms"}.`);
}

async function usableExternalFocus(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body || active.tabIndex < 0
      || active.hasAttribute("data-radix-focus-guard") || active.closest(".selection-tools")
      || active.matches(":disabled") || active.getAttribute("aria-disabled") === "true") return false;
    const box = active.getBoundingClientRect(), style = getComputedStyle(active);
    return active.isConnected && box.width > 0 && box.height > 0 && style.display !== "none"
      && style.visibility !== "hidden" && style.opacity !== "0";
  });
}

test("qualifies all eight predicates and four modes on included filtered and locked entries", async ({ page, request }) => {
  const buffer = await readFile(resolve("tests/fixtures/complex/component_hierarchy.pdb"));
  const { project, fixtures } = await createInputs(request, ["visible", "hidden", "locked"].map(name => ({ name: `selection-${name}.pdb`, mimeType: "chemical/x-pdb", buffer })), "Selection predicates", ["selection-hidden.pdb"]);
  const visible = fixtures.get("selection-visible.pdb")!, hidden = fixtures.get("selection-hidden.pdb")!, locked = fixtures.get("selection-locked.pdb")!;
  expect(visible.visible).toBe(true); expect(locked.visible).toBe(true); expect(locked.locked).toBe(true);
  const excludedPath = `/api/v1/projects/${project.id}/entries/${hidden.id}/structure`;
  expect((await request.get(excludedPath)).status()).toBe(422);
  const excludedReads: string[] = [];
  page.on("request", request => { if (new URL(request.url()).pathname === excludedPath) excludedReads.push(request.url()); });
  const facts = await Promise.all(project.entries.filter(entry => entry.visible).map(async entry => {
    const response = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/structure`, { params: { expected_artifact_id: entry.current_artifact_id! } });
    expect(response.ok()).toBe(true);
    const projection = await response.json() as StructureProjection;
    expect([projection.entry_id, projection.artifact_id, projection.projection_state]).toEqual([entry.id, entry.current_artifact_id, undefined]);
    expect(projection.structure.atoms.map(atom => atom.id).sort((a, b) => a - b)).toEqual([...entry.atom_ids].sort((a, b) => a - b));
    return { entry, structure: projection.structure };
  }));
  const rows = facts.flatMap(({ entry, structure }) => structure.atoms.map(atom => {
    const residue = structure.residues.find(item => item.id === atom.residue_id);
    const chain = structure.chains.find(item => item.id === residue?.chain_id);
    return { ref: { structure_id: entry.id, atom_id: atom.id }, atom_name: atom.name, atom_index: String(atom.id),
      atom_reference: `${entry.id}:${atom.id}`, element: atom.element, residue_name: residue?.name,
      residue_number: residue ? String(residue.author_number ?? residue.label_number ?? "") : undefined, chain: chain?.name, structure: entry.id };
  }));
  const example = rows.find(row => row.atom_name && row.residue_name && row.residue_number && row.chain)!;
  expect(example).toBeDefined();
  const queries = [
    ["atom_name", example.atom_name], ["atom_index", example.atom_index], ["atom_reference", rows.find(row => row.ref.structure_id === locked.id)!.atom_reference],
    ["element", example.element], ["residue_name", example.residue_name!], ["residue_number", example.residue_number!], ["chain", example.chain!], ["structure", locked.id],
  ] as const;
  await openProject(page, project);
  const browser = page.getByRole("button", { name: "Project browser", exact: true });
  if (await browser.isVisible()) await browser.click();
  await page.getByRole("searchbox", { name: "Search entry names", exact: true }).fill("Selection visible");
  await expect(page.locator(`.entry-row[data-entry-id="${hidden.id}"]`)).toHaveCount(0);
  await expect(page.locator(`.entry-row[data-entry-id="${locked.id}"]`)).toHaveCount(0);
  const tools = await openSelectionTools(page), seed = visible.atom_ids.map(atom_id => ({ structure_id: visible.id, atom_id }));
  for (const [field, value] of queries) {
    const operand = rows.filter(row => row[field]?.toLowerCase() === value.toLowerCase()).map(row => row.ref);
    expect(operand.length, field).toBeGreaterThan(0);
    expect(operand.some(ref => ref.structure_id !== visible.id), `${field}: includes an entry outside the browser filter`).toBe(true);
    const operandKeys = new Set(operand.map(refKey)), seedKeys = new Set(seed.map(refKey));
    const union = [...seed, ...operand.filter(ref => !seedKeys.has(refKey(ref)))];
    const difference = seed.filter(ref => !operandKeys.has(refKey(ref)));
    for (const mode of ["Replace", "Add", "Subtract", "Toggle"] as const) {
      await predicate(tools, "structure", visible.id, "Replace", seed.length);
      await expect.poll(async () => ordered((await selection(page)).atoms)).toEqual(ordered(seed));
      const expected = mode === "Replace" ? operand : mode === "Subtract" ? difference : union;
      await predicate(tools, field, ` ${value.toLowerCase()} `, mode, expected.length);
      await expect.poll(async () => ordered((await selection(page)).atoms)).toEqual(ordered(expected));
      expect((await selection(page)).granularity).toBe("atom");
      expect((await selection(page)).source).toBe("inspector");
      if (mode === "Toggle") {
        // Toggle first adds a partly unselected operand, then removes the whole
        // now-selected operand. It is deliberately not symmetric difference.
        await predicate(tools, field, value, "Toggle", difference.length);
        await expect.poll(async () => ordered((await selection(page)).atoms)).toEqual(ordered(difference));
      }
    }
  }
  expect(await readProject(request, project.id)).toEqual(project);
  expect(excludedReads).toEqual([]);
});

// The viewer already loads every included source. Force a real fresh fetch
// without detaching its observer or changing the saved workspace.
async function invalidateSource(page: Page, project: Project, entry: Entry) {
  await page.evaluate(({ projectId, entryId, artifactId }) => window.__selectionOperationClient.invalidateQueries({
    queryKey: ["structure", projectId, entryId, artifactId], exact: true, refetchType: "none",
  }), { projectId: project.id, entryId: entry.id, artifactId: entry.current_artifact_id });
}

test("keeps native Tab traversal and the prior seed while cancelling a genuinely pending included-source read", async ({ page, request }) => {
  const { project, fixtures } = await createInputs(request, spatialInputs().slice(0, 2), "Selection pending cancellation", []);
  const visible = fixtures.get("selection-visible.xyz")!, hidden = fixtures.get("selection-hidden.xyz")!;
  expect([visible.atom_count, hidden.atom_count]).toEqual([1, 3]);
  const path = `/api/v1/projects/${project.id}/entries/${hidden.id}/structure`;
  await openProject(page, project, true);
  let entered = 0, backendReady = false, release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === path, async route => {
    entered++;
    expect(new URL(route.request().url()).searchParams.get("expected_artifact_id")).toBe(hidden.current_artifact_id);
    const response = await route.fetch();
    expect(response.ok()).toBe(true); backendReady = true;
    await held;
    await route.fulfill({ response });
  });
  try {
    const tools = await selectVisibleEntry(page, visible), prior = await selection(page);
    expect(entered).toBe(0);
    await invalidateSource(page, project, hidden);
    await recordSelection(page);
    await tools.getByRole("combobox", { name: "Select by", exact: true }).selectOption("element");
    await tools.getByRole("textbox", { name: "Value", exact: true }).fill("N");
    await tools.getByRole("button", { name: "Apply query", exact: true }).click();
    await expect.poll(() => entered).toBe(1);
    await expect.poll(() => backendReady).toBe(true);
    await expect(tools.getByRole("status")).toHaveText("Loading selection inputs… 1 of 2");
    await page.evaluate(async ({ projectId, entryId, artifactId }) => {
      const modulePath = "/src/structures/query.ts";
      const { structureQueryOptions } = await import(/* @vite-ignore */ modulePath) as typeof StructureQueryModule;
      window.__selectionOperationWaiter = { phase: "pending" };
      void window.__selectionOperationClient.fetchQuery(structureQueryOptions(projectId, entryId, artifactId)).then(result => {
        window.__selectionOperationWaiter = { phase: "completed", entryId: result.entry_id, artifactId: result.artifact_id, atomIds: result.structure.atoms.map(atom => atom.id) };
      }, error => { window.__selectionOperationWaiter = { phase: "failed", error: String(error) }; });
    }, { projectId: project.id, entryId: hidden.id, artifactId: hidden.current_artifact_id });
    expect(entered).toBe(1);
    expect(await page.evaluate(({ projectId, entryId, artifactId }) => window.__selectionOperationClient.getQueryState(["structure", projectId, entryId, artifactId])?.fetchStatus,
      { projectId: project.id, entryId: hidden.id, artifactId: hidden.current_artifact_id })).toBe("fetching");
    const cancel = tools.getByRole("button", { name: "Cancel", exact: true });
    await expect(tools.locator("button:visible:enabled, input:visible:enabled, select:visible:enabled").last()).toHaveText("Cancel");
    const companion = tools.getByRole("button", { name: "Show Measurements", exact: true });
    const first = await companion.isVisible() ? companion : tools.getByRole("button", { name: "Move Selection tools", exact: true });
    await first.focus();
    await page.keyboard.press("Shift+Tab");
    await expect.poll(() => usableExternalFocus(page)).toBe(true);
    await cancel.focus(); await page.keyboard.press("Tab");
    await expect.poll(() => usableExternalFocus(page)).toBe(true);
    await expect(tools).toBeVisible();
    await expect(tools.getByRole("textbox", { name: "Value", exact: true })).toHaveValue("N");
    await expect(tools.getByRole("combobox", { name: "Select by", exact: true })).toHaveValue("element");
    await expect(tools.getByRole("button", { name: "Apply query", exact: true })).toBeDisabled();
    await expect(cancel).toBeEnabled();
    await expect(tools.getByRole("status")).toHaveText("Loading selection inputs… 1 of 2");
    expect(await selection(page)).toEqual(prior);
    await cancel.focus();
    await expect(cancel).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(cancel).toBeHidden();
    await expect(tools.locator(".selection-tools-progress")).toHaveCount(0);
    await expect(tools.getByRole("button", { name: "Apply query", exact: true })).toBeEnabled();
    await expect(tools.getByRole("button", { name: "Apply query", exact: true })).toBeFocused();
    await expect(tools.getByRole("status")).toHaveText("Selection operation cancelled.");
    const stoppedStatus = await tools.getByRole("status").innerText();
    expect(await page.evaluate(() => window.__selectionOperationWaiter?.phase)).toBe("pending");
    release();
    await expect.poll(() => page.evaluate(() => window.__selectionOperationWaiter?.phase)).toBe("completed");
    expect(await page.evaluate(() => window.__selectionOperationWaiter)).toEqual({ phase: "completed", entryId: hidden.id,
      artifactId: hidden.current_artifact_id, atomIds: hidden.atom_ids });
    expect(entered).toBe(1);
    await expect(tools).toBeVisible();
    await expect(tools.getByRole("status")).toHaveText(stoppedStatus);
    await expect(tools.locator(".selection-tools-progress")).toHaveCount(0);
    await expect(tools.getByRole("textbox", { name: "Value", exact: true })).toHaveValue("N");
    expect(await selection(page)).toEqual(prior);
    expect(await page.evaluate(() => window.__selectionOperationEmissions)).toEqual([]);
    expect(await readProject(request, project.id)).toEqual(project);
  } finally {
    release();
    await page.evaluate(() => { window.__selectionOperationStop?.(); delete window.__selectionOperationStop; });
  }
});

test("switches between both compact tools by pointer and gives Escape to the focused older tool", async ({ page, request }, info) => {
  const mobile = info.project.name === "mobile-chromium";
  await page.setViewportSize({ width: 320, height: 700 });
  const { project, fixtures } = await createInputs(request, spatialInputs().slice(0, 2), "Compact Selection and Measurements");
  const entry = fixtures.get("selection-visible.xyz")!;
  await openProject(page, project);
  const prior = await selection(page);
  const selectionTool = page.getByRole("dialog", { name: "Selection tools", exact: true });
  const measurementTool = page.getByRole("dialog", { name: "Measurements", exact: true });
  const selectionLauncher = page.getByRole("button", { name: "Selection tools", exact: true });
  const measurementLauncher = page.getByRole("button", { name: "Measurements", exact: true });
  const showSelection = measurementTool.getByRole("button", { name: "Show Selection tools", exact: true });
  const showMeasurements = selectionTool.getByRole("button", { name: "Show Measurements", exact: true });
  const choose = measurementTool.getByRole("button", { name: "Choose atom for target 1", exact: true });
  const chooser = measurementTool.getByRole("region", { name: "Choose measurement atom", exact: true });
  const measurementName = measurementTool.getByRole("textbox", { name: "Measurement name", exact: true });
  const selectionValue = selectionTool.getByRole("textbox", { name: "Value", exact: true });
  const collapseSelection = selectionTool.getByRole("button", { name: "Collapse selection tools", exact: true });
  const expandSelection = selectionTool.getByRole("button", { name: "Expand selection tools", exact: true });
  const nativeCanvas = page.locator(".molstar-host canvas").first();
  const centerHitsCanvas = () => nativeCanvas.evaluate(node => {
    const box = node.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === node;
  });
  async function pointer(control: Locator, size = 44) {
    await control.scrollIntoViewIfNeeded();
    await expect.poll(() => control.evaluate((node, minimumSize) => {
      const box = node.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return box.height >= minimumSize && box.width >= minimumSize && node.contains(hit);
    }, size)).toBe(true);
    if (mobile) await control.tap();
    else await control.click();
  }
  async function pressCanvas() {
    const box = (await nativeCanvas.boundingBox())!;
    const position = { x: Math.round(box.width / 4), y: Math.round(box.height * 0.7) };
    expect(await nativeCanvas.evaluate((node, point) => {
      const rect = node.getBoundingClientRect();
      return document.elementFromPoint(rect.x + point.x, rect.y + point.y) === node;
    }, position)).toBe(true);
    if (mobile) await nativeCanvas.tap({ position });
    else await nativeCanvas.click({ position });
  }
  async function expectViewerInputFocus() {
    // The native renderer consumes touchstart, so touch retains the last DOM focus.
    if (mobile) await expect(expandSelection).toBeFocused();
    else await expect.poll(() => nativeCanvas.evaluate(node =>
      document.activeElement === node || document.activeElement === document.body)).toBe(true);
  }

  await pointer(selectionLauncher, 1);
  await selectionValue.fill("First selection draft");
  await pointer(collapseSelection);
  await expect(selectionValue).toBeHidden();
  await expect.poll(centerHitsCanvas).toBe(true);
  await pointer(expandSelection);
  await expect(selectionValue).toHaveValue("First selection draft");
  await pointer(showMeasurements);
  await expect(measurementTool.getByRole("heading", { name: "Measurements" })).toBeFocused();
  await measurementName.fill("First measurement draft");
  await pointer(choose);
  await expect(chooser).toBeVisible();
  await pointer(showSelection);
  await expect(selectionTool.getByRole("heading", { name: "Selection tools" })).toBeFocused();
  await expect(selectionValue).toHaveValue("First selection draft");
  await pointer(collapseSelection);
  await expect(measurementTool).toBeHidden();
  await expect.poll(centerHitsCanvas).toBe(true);
  await pointer(showMeasurements);
  await expect(chooser).toBeVisible();
  await pointer(showSelection);
  await pointer(expandSelection);
  if (mobile) {
    await pointer(collapseSelection);
    await pressCanvas();
    await expectViewerInputFocus();
    await page.keyboard.press("Shift+Tab");
    await expect(selectionTool.getByRole("button", { name: "Move Selection tools", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(expandSelection).toBeFocused();
  }
  await page.keyboard.press("Escape");
  await expect(selectionTool).toBeHidden();
  await expect(selectionLauncher).toBeFocused();
  await expect(chooser).toBeVisible();
  await expect(measurementName).toHaveValue("First measurement draft");
  await pointer(measurementTool.getByRole("button", { name: "Close measurements" }));
  await expect(measurementTool).toBeHidden();

  await pointer(measurementLauncher);
  await measurementName.fill("Second measurement draft");
  await pointer(choose);
  await pointer(chooser.getByRole("button", { name: entry.name, exact: true }));
  await pointer(chooser.getByRole("button", { name: new RegExp(`atom ${entry.atom_ids[0]}$`) }));
  const retainedTarget = measurementTool.getByRole("button", { name: "Pick target 1", exact: true });
  await expect(retainedTarget).toHaveAttribute("aria-description", new RegExp(`atom ${entry.atom_ids[0]}$`));
  await pointer(showSelection);
  await expect(selectionTool.getByRole("heading", { name: "Selection tools" })).toBeFocused();
  if (mobile) {
    // The first visit closed with an explicit fold. Reopening preserves it.
    await expect(expandSelection).toBeVisible();
    await pointer(expandSelection);
  }
  await expect(measurementTool.getByRole("button", { name: "Stop picking", exact: true })).toBeVisible();
  await selectionValue.fill("Second selection draft");
  await pointer(collapseSelection);
  await expect(measurementTool).toBeHidden();
  await pressCanvas();
  await expectViewerInputFocus();
  await page.keyboard.press("Escape");
  await expect(expandSelection).toBeVisible();
  await expectViewerInputFocus();
  expect(await selection(page)).toEqual(prior);
  await pointer(showMeasurements);
  await expect(measurementTool.getByRole("status").filter({ hasText: "Atom picking stopped." })).toBeVisible();
  await expect(measurementTool.getByRole("button", { name: "Stop picking", exact: true })).toBeHidden();
  await expect(retainedTarget).toHaveAttribute("aria-description", new RegExp(`atom ${entry.atom_ids[0]}$`));
  await expect(measurementName).toHaveValue("Second measurement draft");
  await pointer(showSelection);
  await pointer(expandSelection);
  await expect(selectionValue).toHaveValue("Second selection draft");
  await pointer(showMeasurements);
  await pointer(choose);
  await expect(chooser).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chooser).toBeHidden();
  await expect(choose).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(measurementTool.getByRole("button", { name: "Stop picking", exact: true })).toBeHidden();
  await expect(measurementName).toHaveValue("Second measurement draft");
  await page.keyboard.press("Escape");
  await expect(measurementTool).toBeHidden();
  await expect(measurementLauncher).toBeFocused();
  await expect(selectionValue).toHaveValue("Second selection draft");
  expect(await selection(page)).toEqual(prior);

  await selectionTool.getByRole("combobox", { name: "Select by", exact: true }).selectOption("structure");
  await selectionValue.fill(entry.id);
  await selectionTool.getByRole("button", { name: "Apply query", exact: true }).click();
  await expect(selectionTool.getByRole("status")).toHaveText("Selected 1 atom.");
  await pointer(collapseSelection);
  const movement = page.getByRole("button", { name: "Transform selection", exact: true });
  await movement.focus();
  await page.keyboard.press("Enter");
  const canvas = page.getByRole("group", { name: "Move selection canvas", exact: true });
  await expect(canvas).toBeFocused();
  await page.getByRole("button", { name: "Adjust view", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Resume transform", exact: true })).toHaveAttribute("aria-pressed", "true");
  await selectionTool.getByRole("heading", { name: "Selection tools", exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(selectionTool).toBeHidden();
  await expect(canvas).toBeVisible();
  await canvas.focus();
  await page.keyboard.press("Escape");
  await expect(canvas).toBeHidden();

  const restore = page.getByRole("button", { name: "Restore viewer tools" });
  const hide = page.getByRole("button", { name: "Collapse viewer tools" });
  for (const [launcher, companion, peer] of [
    [measurementLauncher, showSelection, selectionTool],
    [selectionLauncher, showMeasurements, measurementTool],
  ]) {
    await launcher.click();
    await pointer(companion);
    await expect(peer.getByRole("heading").first()).toBeFocused();
    if (peer === measurementTool) {
      await pointer(showSelection);
      await expect(expandSelection).toBeVisible();
      await expect(measurementTool).toBeHidden();
      await page.getByRole("button", { name: "View windows", exact: true }).click();
      await page.getByRole("menuitem", { name: "Show Measurements", exact: true }).click();
      await expect(measurementTool.getByRole("button", { name: "Move Measurements" })).toBeFocused();
    }
    await page.keyboard.press("Alt+Shift+v");
    await expect(restore).toBeFocused();
    const stop = peer.getByRole("button", { name: "Stop picking", exact: true });
    if (await stop.isVisible()) await stop.click();
    await peer.getByRole("heading").first().focus();
    await page.keyboard.press("Escape");
    await expect(peer).toBeHidden();
    await expect(companion).toBeFocused();
    await pointer(restore, 1);
    await expect(hide).toBeVisible();
    const owner = launcher === measurementLauncher ? measurementTool : selectionTool;
    await pointer(owner.getByRole("button", { name: /^Close (measurements|selection tools)$/ }));
    await expect(owner).toBeHidden();
  }
  expect(ordered((await selection(page)).atoms)).toEqual(entry.atom_ids.map(atom_id => ({ structure_id: entry.id, atom_id })));
  expect(await readProject(request, project.id)).toEqual(project);
});

test("refuses a missing middle source as a whole and recovers exact zero-within and positive inclusive expansion", async ({ page, request }) => {
  const { project, fixtures } = await createInputs(request, spatialInputs(), "Selection source refusal and geometry", []);
  const visible = fixtures.get("selection-visible.xyz")!, hidden = fixtures.get("selection-hidden.xyz")!, locked = fixtures.get("selection-locked.xyz")!;
  expect([visible.atom_count, hidden.atom_count, locked.atom_count]).toEqual([1, 3, 1]);
  // Choose the actual captured middle source for this fault; fixture chemistry
  // remains bound separately by immutable import identity, never by this index.
  const missing = project.entries[1];
  expect(missing.visible).toBe(true);
  await openProject(page, project, true);
  const path = `/api/v1/projects/${project.id}/entries/${missing.id}/structure`;
  let refuse = true, failedReads = 0;
  await page.route(url => url.pathname === path, async route => {
    expect(new URL(route.request().url()).searchParams.get("expected_artifact_id")).toBe(missing.current_artifact_id);
    if (!refuse) return route.continue();
    failedReads++;
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Selection qualification source unavailable" }) });
  });
  await invalidateSource(page, project, missing);
  const tools = await selectVisibleEntry(page, visible), prior = await selection(page);
  expect(failedReads).toBe(0);
  await recordSelection(page);
  try {
    await tools.getByRole("combobox", { name: "Select by", exact: true }).selectOption("element");
    await tools.getByRole("textbox", { name: "Value", exact: true }).fill("C");
    await tools.getByRole("button", { name: "Apply query", exact: true }).click();
    await expect(tools.getByRole("alert")).toContainText("Selection qualification source unavailable");
    await expect(tools.getByRole("status")).toHaveText("Selection unchanged.");
    expect(failedReads).toBe(1);
    expect(await selection(page)).toEqual(prior);
    expect(await page.evaluate(() => window.__selectionOperationEmissions)).toEqual([]);
    refuse = false;
    const response = await request.get(`/api/v1/projects/${project.id}/entries/${hidden.id}/structure`, { params: { expected_artifact_id: hidden.current_artifact_id! } });
    expect(response.ok()).toBe(true);
    const projection = await response.json() as StructureProjection;
    expect([projection.entry_id, projection.artifact_id]).toEqual([hidden.id, hidden.current_artifact_id]);
    expect(projection.structure.atoms.map(atom => [atom.element, atom.coordinates])).toEqual([
      ["C", [0, 0, 0]], ["N", [4, 0, 0]], ["O", [10, 0, 0]],
    ]);
    expect([...projection.structure.atoms.map(atom => atom.id)].sort((a, b) => a - b)).toEqual([...hidden.atom_ids].sort((a, b) => a - b));
    const carbon = projection.structure.atoms.find(atom => atom.element === "C")!;
    const nitrogen = projection.structure.atoms.find(atom => atom.element === "N")!;
    await tools.getByRole("spinbutton", { name: "Within (Å)", exact: true }).fill("0");
    await tools.getByRole("combobox", { name: "Result", exact: true }).selectOption("atom");
    await tools.getByRole("button", { name: "Run distance selection", exact: true }).click();
    const seed = { structure_id: visible.id, atom_id: visible.atom_ids[0] };
    // Hand-authored XYZ facts: the seed and hidden C coincide at the origin;
    // hidden N lies exactly 4 Å away, O at 10 Å, and the final F at 20 Å.
    const coincident = [seed, { structure_id: hidden.id, atom_id: carbon.id }];
    await expect(tools.getByRole("status")).toHaveText("Selected 2 atoms.");
    await expect.poll(async () => ordered((await selection(page)).atoms)).toEqual(ordered(coincident));
    await closeSelectionTools(page);
    await page.getByRole("button", { name: "Style selection", exact: true }).click();
    const style = page.getByRole("dialog", { name: "Style selection", exact: true });
    await style.getByText("Expand by distance", { exact: true }).click();
    await style.getByRole("spinbutton", { name: "Distance (Å)", exact: true }).fill("4");
    await style.getByRole("combobox", { name: "Expand to", exact: true }).selectOption("atom");
    await style.getByRole("button", { name: "Expand selection", exact: true }).click();
    const expanded = [...coincident, { structure_id: hidden.id, atom_id: nitrogen.id }];
    await expect.poll(async () => ordered((await selection(page)).atoms)).toEqual(ordered(expanded));
    expect((await selection(page)).atoms).toHaveLength(3);
    expect(await readProject(request, project.id)).toEqual(project);
  } finally {
    await page.evaluate(() => { window.__selectionOperationStop?.(); delete window.__selectionOperationStop; });
  }
});
