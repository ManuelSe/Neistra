import { browseComponents, showEntries } from "./support/navigation";
import AxeBuilder from "@axe-core/playwright";
import { resolve } from "node:path";
import { expect, test, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import type { Project } from "../../apps/web/src/api/types";

async function setup(page: Page, request: APIRequestContext, info: TestInfo) {
  const project = await (await request.post("/api/v1/projects", { data: { name: `Membership ${info.project.name} ${Date.now()}` } })).json() as Project;
  await page.goto("/");
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp(`^${project.name}`) }).click();
  await page.getByRole("button", { name: "Import structures" }).first().click();
  const importer = page.getByRole("dialog", { name: "Import structures" });
  await importer.locator('input[type="file"]').setInputFiles([
    resolve("tests/fixtures/formats/protein_editing.pdb"), resolve("tests/fixtures/formats/ethanol.mol"),
  ]);
  await importer.getByRole("button", { name: "Import", exact: true }).click();
  await expect(importer).toBeHidden({ timeout: 15000 });
  await expect(page.locator(".viewer-status")).toContainText("2 visible / 2 loaded", { timeout: 30000 });
  let state = await (await request.get(`/api/v1/projects/${project.id}`)).json() as Project;
  // Empty destinations and duplicate stored names are valid current project state.
  for (const name of ["Source", "Destination", "Destination"]) {
    const response = await request.post(`/api/v1/projects/${state.id}/groups`, { data: { expected_revision: state.revision, name, entry_ids: state.entries.map(entry => entry.id) } });
    expect(response.status()).toBe(200);
    state = await response.json() as Project;
  }
  const response = await request.post(`/api/v1/projects/${state.id}/group-membership`, { data: { expected_revision: state.revision, entry_ids: state.entries.map(entry => entry.id), group_id: state.groups.find(group => group.name === "Source")!.id } });
  expect(response.status()).toBe(200);
  state = await response.json() as Project;
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("2 visible / 2 loaded", { timeout: 30000 });
  if (info.project.name === "mobile-chromium") await page.getByRole("button", { name: "Project browser", exact: true }).click();
  return state;
}

async function dialogAccessibility(page: Page) {
  await page.locator(".dialog-content").evaluate(async (dialog) => {
    await Promise.all(dialog.getAnimations({ subtree: true }).map(animation => animation.finished));
  });
  return (await new AxeBuilder({ page }).include('.dialog-content').withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze()).violations;
}

function row(page: Page, entryId: string) { return page.locator(`.entry-row[data-entry-id="${entryId}"]`); }
async function action(page: Page, entryId: string, name: string) {
  await showEntries(page);
  const trigger = row(page, entryId).locator(".entry-menu-trigger");
  await trigger.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name, exact: true }).click();
}
async function getProject(request: APIRequestContext, id: string) { return await (await request.get(`/api/v1/projects/${id}`)).json() as Project; }

async function dragGeometry(page: Page, entryId: string) {
  return await page.evaluate(id => [
    `.entry-row[data-entry-id="${id}"] .entry-drag-handle`,
    ".browser-controls", ".browser-results", '[aria-label="Resize entries and components"]',
    '[data-group-id="ungrouped"] .group-heading',
  ].map(selector => {
    const element = document.querySelector(selector);
    if (!element) throw new Error(`Missing drag geometry: ${selector}`);
    const { x, y, width, height } = element.getBoundingClientRect();
    return { selector, x, y, width, height };
  }), entryId);
}

async function ungroupedDropPoint(page: Page) {
  return await page.locator('[data-group-id="ungrouped"] .group-heading').evaluate(target => {
    const box = target.getBoundingClientRect();
    const x = box.x + Math.min(40, box.width / 2), y = box.y + box.height / 2;
    let insideClips = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight;
    for (let ancestor = target.parentElement; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor), clip = ancestor.getBoundingClientRect();
      if (/auto|scroll|hidden|clip/.test(style.overflowX)) {
        insideClips &&= x >= clip.left + ancestor.clientLeft && x < clip.left + ancestor.clientLeft + ancestor.clientWidth;
      }
      if (/auto|scroll|hidden|clip/.test(style.overflowY)) {
        insideClips &&= y >= clip.top + ancestor.clientTop && y < clip.top + ancestor.clientTop + ancestor.clientHeight;
      }
    }
    return { x, y, reachable: insideClips && target.contains(document.elementFromPoint(x, y)) };
  });
}

test("moves filtered selected batches, preserves molecular state, and supports keyboard/touch and history", async ({ page, request }, info) => {
  test.setTimeout(120000);
  const initial = await setup(page, request, info);
  const origin = initial.entries.find(entry => entry.source_format === "mol")!;
  const other = initial.entries.find(entry => entry.id !== origin.id)!;
  await page.locator('[data-group-id]').filter({ has: page.getByText("Source", { exact: true }) }).locator(".group-select").click();
  const selectedStatus = await page.locator(".viewer-status").textContent();
  await page.getByRole("searchbox", { name: "Search entry names", exact: true }).fill(origin.name);
  const requests: string[] = [];
  page.on("request", request => { if (/\/structure(?:\?|$)/.test(new URL(request.url()).pathname)) requests.push(request.url()); });
  let mutationCount = 0;
  page.on("request", request => { if (request.method() === "POST" && request.url().endsWith("/group-membership")) mutationCount++; });
  await action(page, origin.id, "Move to group…");
  const dialog = page.getByRole("dialog", { name: "Move to group", exact: true });
  await expect(dialog).toContainText("2 complete structures (1 hidden by the current filter)");
  await expect(dialog.getByLabel("Destination group")).toBeFocused();
  const labels = await dialog.getByLabel("Destination group").locator("option").allTextContents();
  expect(labels.filter(label => label.startsWith("Destination"))).toHaveLength(2);
  expect(new Set(labels).size).toBe(labels.length);
  const target = initial.groups.find(group => group.name === "Destination")!;
  await dialog.getByLabel("Destination group").selectOption(target.id);
  expect(await dialogAccessibility(page)).toEqual([]);
  await dialog.getByRole("button", { name: "Move structures" }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, origin.id).locator(".entry-menu-trigger")).toBeFocused();
  await expect(page.locator(".viewer-status")).toHaveText(selectedStatus!);
  let moved = await getProject(request, initial.id);
  expect(moved.entries.map(entry => entry.group_id)).toEqual([target.id, target.id]);
  for (const entry of moved.entries) {
    const before = initial.entries.find(item => item.id === entry.id)!;
    expect({ ...entry, group_id: before.group_id, dirty: before.dirty }).toEqual(before);
  }
  expect(moved.groups.find(group => group.name === "Source")).toBeDefined();
  expect(mutationCount).toBe(1);
  await action(page, origin.id, "Move to group…");
  await page.getByRole("dialog", { name: "Move to group" }).getByLabel("Destination group").selectOption(target.id);
  await page.getByRole("button", { name: "Move structures" }).click();
  await expect(page.locator(".notice[role=status]")).toContainText("Group membership unchanged.");
  expect((await getProject(request, initial.id)).revision).toBe(moved.revision);
  await action(page, origin.id, "Remove from group");
  await expect.poll(async () => (await getProject(request, initial.id)).entries.map(entry => entry.group_id)).toEqual([null, null]);
  await page.getByRole("button", { name: /^Undo:/ }).click();
  await expect.poll(async () => (await getProject(request, initial.id)).entries.map(entry => entry.group_id)).toEqual([target.id, target.id]);
  await page.getByRole("button", { name: /^Redo:/ }).click();
  await expect.poll(async () => (await getProject(request, initial.id)).entries.map(entry => entry.group_id)).toEqual([null, null]);
  await action(page, origin.id, "Add to new group");
  const create = page.getByRole("dialog", { name: "Create group" });
  await expect(create).toContainText("2 complete structures");
  await create.getByLabel("Group name").fill("Batch");
  await create.getByRole("button", { name: "Create group" }).click();
  await expect(create).toBeHidden();
  await expect(page.locator(".viewer-status")).toHaveText(selectedStatus!);
  moved = await getProject(request, initial.id);
  expect(new Set(moved.entries.map(entry => entry.group_id)).size).toBe(1);
  expect(moved.groups.find(group => group.name === "Batch")?.id).toBe(moved.entries[0].group_id);
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: "Save checkpoint" }).click();
  await expect(page.locator(".notice[role=status]")).toContainText("Checkpoint saved");
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("2 visible / 2 loaded", { timeout: 30000 });
  if (info.project.name === "mobile-chromium") await page.getByRole("button", { name: "Project browser", exact: true }).click();
  await expect(page.locator(`[data-group-id="${moved.entries[0].group_id}"] [data-entry-id="${other.id}"]`)).toBeVisible();
  await page.getByRole("button", { name: "Use dark theme" }).click();
  if (info.project.name === "mobile-chromium") await expect(page.locator(".entry-drag-handle").first()).toBeHidden();
  await action(page, origin.id, "Move to group…");
  expect(await dialogAccessibility(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Move to group" })).toBeHidden();
});

test("rejects stale-tab actions and keeps a partial selection scoped to its complete entry", async ({ page, request }, info) => {
  const initial = await setup(page, request, info);
  const entry = initial.entries.find(entry => entry.source_format === "pdb")!;
  await browseComponents(page, entry.name);
  const unclassified = page.locator(".hierarchy-category").filter({ has: page.getByText("Protein", { exact: true }) });
  await unclassified.locator(".hierarchy-disclosure").click();
  await page.locator(".hierarchy-component").first().click();
  await action(page, entry.id, "Move to group…");
  const dialog = page.getByRole("dialog", { name: "Move to group" });
  await expect(dialog).toContainText("1 complete structure.");
  const target = initial.groups.find(group => group.name === "Destination")!;
  await dialog.getByLabel("Destination group").selectOption(target.id);
  const current = await getProject(request, initial.id);
  const changed = await request.post(`/api/v1/projects/${initial.id}/group-membership`, { data: { expected_revision: current.revision, entry_ids: [entry.id], group_id: null } });
  expect(changed.status()).toBe(200);
  await dialog.getByRole("button", { name: "Move structures" }).click();
  await expect(dialog.getByRole("alert").filter({ hasText: /project changed|revision/i }).first()).toBeVisible();
  expect((await getProject(request, initial.id)).entries.find(item => item.id === entry.id)?.group_id).toBeNull();
  await page.keyboard.press("Escape");
  await action(page, entry.id, "Move to group…");
  await page.getByRole("dialog", { name: "Move to group" }).getByLabel("Destination group").selectOption(target.id);
  await page.getByRole("button", { name: "Move structures" }).click();
  await expect.poll(async () => (await getProject(request, initial.id)).entries.find(item => item.id === entry.id)?.group_id).toBe(target.id);
});

test("uses real desktop drags for batches, collapsed/empty destinations, Ungrouped, and exact no-ops", async ({ page, request }, info) => {
  test.skip(info.project.name !== "chromium", "Pixel 7 uses the equivalent explicit workflow; touch drag is not supported.");
  test.setTimeout(120000);
  const initial = await setup(page, request, info);
  const origin = initial.entries.find(entry => entry.source_format === "mol")!;
  const target = initial.groups.find(group => group.name === "Destination")!;
  const source = initial.groups.find(group => group.name === "Source")!;
  let count = 0;
  page.on("request", request => { if (request.method() === "POST" && request.url().endsWith("/group-membership")) count++; });
  await page.locator(`[data-group-id="${source.id}"] .group-select`).click();
  const status = await page.locator(".viewer-status").textContent();
  await page.locator(`[data-group-id="${target.id}"] .group-toggle`).click();
  await page.getByRole("searchbox", { name: "Search entry names", exact: true }).fill(origin.name);
  await row(page, origin.id).locator(".entry-drag-handle").dragTo(page.locator(`[data-group-id="${target.id}"] .group-heading`), { timeout: 10000 });
  await expect.poll(async () => (await getProject(request, initial.id)).entries.map(entry => entry.group_id)).toEqual([target.id, target.id]);
  await expect(page.locator(".viewer-status")).toHaveText(status!);
  expect(count).toBe(1);
  await page.locator(`[data-group-id="${target.id}"] .group-toggle`).click();
  // Ungrouped stays available before the gesture; feedback must not move the source or targets.
  const handle = row(page, origin.id).locator(".entry-drag-handle");
  await handle.hover();
  const beforeDrag = await dragGeometry(page, origin.id);
  await page.mouse.down();
  await page.mouse.move(350, 300, { steps: 12 });
  await expect(page.locator('[data-group-id="ungrouped"] .group-heading')).toBeVisible();
  await expect(page.locator(".group-drag-status")).toContainText("2 complete structures (1 hidden");
  expect(await dragGeometry(page, origin.id)).toEqual(beforeDrag);
  const feedback = await page.locator(".group-drag-status").boundingBox();
  const search = await page.getByRole("searchbox", { name: "Search entry names", exact: true }).boundingBox();
  const results = await page.locator(".browser-results").boundingBox();
  expect(feedback!.y).toBeGreaterThanOrEqual(search!.y + search!.height);
  expect(feedback!.y + feedback!.height).toBeLessThanOrEqual(results!.y);
  // Scroll with the actual pointer while retaining the native drag, then hit-test the exposed target.
  await page.mouse.move(results!.x + results!.width - 12, results!.y + results!.height - 12, { steps: 5 });
  await page.mouse.wheel(0, results!.height);
  await expect.poll(async () => (await ungroupedDropPoint(page)).reachable).toBe(true);
  const ungrouped = await ungroupedDropPoint(page);
  await page.mouse.move(ungrouped.x, ungrouped.y, { steps: 10 });
  await expect(page.locator('[data-group-id="ungrouped"]')).toHaveClass(/group-drop-hover/);
  await page.mouse.up();
  await expect.poll(async () => (await getProject(request, initial.id)).entries.map(entry => entry.group_id)).toEqual([null, null]);
  expect(count).toBe(2);
  await handle.dragTo(page.locator(`[data-group-id="${source.id}"] .group-heading`));
  await expect.poll(async () => (await getProject(request, initial.id)).entries.map(entry => entry.group_id)).toEqual([source.id, source.id]);
  await page.getByRole("button", { name: /^Undo:/ }).click();
  const beforeNoop = await getProject(request, initial.id);
  expect(beforeNoop.history.can_redo).toBe(true);
  await handle.dragTo(page.locator('[data-group-id="ungrouped"] .group-heading'));
  await expect(page.locator(".notice[role=status]")).toContainText("Group membership unchanged.");
  expect(await getProject(request, initial.id)).toEqual(beforeNoop);
  await page.getByRole("button", { name: /^Redo:/ }).click();
  await expect.poll(async () => (await getProject(request, initial.id)).entries.map(entry => entry.group_id)).toEqual([source.id, source.id]);
  const beforeCancel = await getProject(request, initial.id);
  const beforeCount = count;
  await handle.hover(); await page.mouse.down(); await page.mouse.move(350, 300, { steps: 12 });
  await expect(page.locator(".group-drag-status")).toBeVisible();
  await page.keyboard.press("Escape"); await page.mouse.up();
  await expect(page.locator(".group-drag-status")).toBeHidden();
  expect(count).toBe(beforeCount);
  expect(await getProject(request, initial.id)).toEqual(beforeCancel);
  // An external/forged drop cannot choose entries or start a mutation.
  const forged = await page.evaluateHandle(() => {
    const data = new DataTransfer(); data.setData("text/plain", '["forged-entry-id"]'); return data;
  });
  await page.locator(`[data-group-id="${target.id}"]`).dispatchEvent("drop", { dataTransfer: forged });
  await forged.dispose();
  expect(count).toBe(beforeCount);
});

interface ViewerEvidence {
  camera: unknown;
  counts: Record<string, number>;
  surfaceJobs: number;
}

test("keeps a live molecular viewer and prepared surface unchanged during membership edits", async ({ page, request }, info) => {
  test.setTimeout(120000);
  await page.addInitScript(() => {
    const stats = { surfaceJobs: 0 };
    Object.assign(window, { __groupWorkerStats: stats });
    const original = Object.getOwnPropertyDescriptor(Worker.prototype, "postMessage")?.value as Worker["postMessage"] | undefined;
    if (typeof original !== "function") throw new Error("Missing Worker postMessage boundary.");
    Worker.prototype.postMessage = function(this: Worker, message: unknown, ...options: [Transferable[]] | [StructuredSerializeOptions?]) {
      if (typeof message === "object" && message !== null && "x" in message && message.x instanceof Float64Array) stats.surfaceJobs++;
      // Preserve the actual overload and all worker behavior; observe inputs only.
      return Reflect.apply(original, this, [message, ...options]) as ReturnType<Worker["postMessage"]>;
    };
  });
  const initial = await setup(page, request, info);
  const receptor = initial.entries.find(entry => entry.source_format === "pdb")!;
  const surface = await request.post(`/api/v1/projects/${initial.id}/surfaces`, { data: {
    expected_revision: initial.revision,
    surfaces: [{ entry_id: receptor.id, source: { kind: "fragment", profile: "molecular-v1", atom_ids: receptor.atom_ids } }],
  } });
  expect(surface.status(), await surface.text()).toBe(200);
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("2 visible / 2 loaded", { timeout: 30000 });
  await page.getByRole("button", { name: "Style selection", exact: true }).click();
  await page.getByRole("button", { name: "Manage surfaces" }).click();
  await expect(page.locator(".surface-object-status")).toContainText("ready", { timeout: 30000 });
  await page.getByRole("button", { name: "Close surfaces" }).click();
  // Instrument the loaded production module in this test context; no product debug API.
  await page.evaluate(async () => {
    const moduleUrl = "/src/viewer/MolstarEngine.ts";
    const { MolstarEngine } = await import(moduleUrl) as { MolstarEngine: { prototype: Record<string, (...args: unknown[]) => unknown> } };
    let camera: (() => unknown) | null = null;
    const methods = ["syncStructures", "replaceStructure", "applyCoordinatePatch", "setCamera", "fitVisible", "loadStructure", "prepareSurfaces"];
    const counts: Record<string, number> = Object.fromEntries(methods.map(method => [method, 0]));
    for (const method of methods) {
      const original = MolstarEngine.prototype[method];
      if (typeof original !== "function") throw new Error(`Missing viewer boundary: ${method}`);
      MolstarEngine.prototype[method] = function(this: { getCamera: () => unknown }, ...args: unknown[]) {
        camera = () => this.getCamera();
        counts[method]++;
        return original.apply(this, args);
      };
    }
    Object.assign(window, {
      __groupViewerEvidence: () => ({ camera: camera?.(), counts: { ...counts }, surfaceJobs: (window as unknown as { __groupWorkerStats: { surfaceJobs: number } }).__groupWorkerStats.surfaceJobs }),
      __resetGroupViewerCounts: () => { for (const method of methods) counts[method] = 0; },
    });
  });
  await page.getByRole("button", { name: "Fit all visible", exact: true }).click();
  await page.waitForTimeout(750); // Existing Mol* camera reset animation settles before the comparison.
  if (info.project.name === "mobile-chromium") await page.getByRole("button", { name: "Project browser", exact: true }).click();
  await row(page, receptor.id).locator(".entry-select").click();
  const selected = await page.locator(".viewer-status").textContent();
  await page.evaluate(() => (window as unknown as { __resetGroupViewerCounts: () => void }).__resetGroupViewerCounts());
  const readEvidence = () => page.evaluate(() => (window as unknown as { __groupViewerEvidence: () => ViewerEvidence }).__groupViewerEvidence());
  const before = await readEvidence();
  expect(before.camera).toBeTruthy();
  expect(before.surfaceJobs).toBeGreaterThan(0);
  const gets: string[] = [];
  page.on("request", request => { if (/\/structure(?:\?|$)/.test(new URL(request.url()).pathname)) gets.push(request.url()); });
  await action(page, receptor.id, "Move to group…");
  const target = initial.groups.find(group => group.name === "Destination")!;
  await page.getByRole("dialog", { name: "Move to group" }).getByLabel("Destination group").selectOption(target.id);
  await page.getByRole("button", { name: "Move structures" }).click();
  await expect(page.getByRole("dialog", { name: "Move to group" })).toBeHidden();
  await expect(page.locator(".viewer-status")).toHaveText(selected!);
  const after = await readEvidence();
  expect(after).toEqual(before);
  expect(Object.values(after.counts)).toEqual(Object.values(after.counts).map(() => 0));
  expect(gets).toEqual([]);
  const state = await getProject(request, initial.id);
  const surfaceSource = state.entries.find(entry => entry.id === receptor.id)?.viewer_settings.surface_objects[0].source;
  if (surfaceSource?.kind !== "fragment") throw new Error("Expected the original fragment surface source.");
  expect(surfaceSource.atom_ids).toEqual(receptor.atom_ids);
  await info.attach("membership-viewer-invariance", { body: JSON.stringify({ before, after, normalizedRequests: gets }), contentType: "application/json" });
});


for (const outcome of ["success", "conflict"] as const) {
  test(`keeps late membership ${outcome} feedback and focus in its captured project`, async ({ page, request }, info) => {
    const other = await (await request.post("/api/v1/projects", { data: { name: `Other membership workspace ${Date.now()}` } })).json() as Project;
    const initial = await setup(page, request, info);
    const origin = initial.entries[0];
    let release!: () => void;
    let received!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const intercepted = new Promise<void>(resolve => { received = resolve; });
    await page.route("**/group-membership", async route => {
      received();
      await held;
      await route.continue();
    });
    await action(page, origin.id, "Remove from group");
    await intercepted;
    if (outcome === "conflict") {
      const changed = await request.post(`/api/v1/projects/${initial.id}/group-membership`, { data: {
        expected_revision: initial.revision, entry_ids: [origin.id], group_id: null,
      } });
      expect(changed.status()).toBe(200);
    }
    if (info.project.name === "mobile-chromium") {
      await page.getByRole("searchbox", { name: "Search entry names", exact: true }).focus();
      await page.keyboard.press("Escape");
      await expect(page.locator(".mobile-panel")).toBeHidden();
    }
    await page.getByRole("button", { name: "Projects", exact: true }).click();
    await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp(`^${other.name}`) }).click();
    if (info.project.name === "mobile-chromium") await page.getByRole("button", { name: "Project browser", exact: true }).click();
    const search = page.getByRole("searchbox", { name: "Search entry names", exact: true });
    await search.fill("Keep this workspace focus");
    const currentFocus = page.getByRole("region", { name: "Project browser", exact: true }).getByRole("combobox", { name: "Type", exact: true });
    await currentFocus.focus();
    const noticeBefore = await page.locator(".notice").allTextContents();
    const reply = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/group-membership"));
    release();
    expect((await reply).status()).toBe(outcome === "success" ? 200 : 409);
    await expect(page.getByRole("button", { name: "Import structures" }).first()).toBeEnabled();
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(currentFocus).toBeFocused();
    expect(await page.locator(".notice").allTextContents()).toEqual(noticeBefore);
    expect((await getProject(request, other.id)).revision).toBe(0);
    expect((await getProject(request, initial.id)).entries.find(entry => entry.id === origin.id)?.group_id).toBeNull();
  });
}

// API completion can precede the query notification that remounts a row. Focus
// must resolve against the accepted rendered revision, without movement active.
test("restores group action focus across repeated accepted row remounts", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const initial = await setup(page, request, info);
  const origin = initial.entries.find(entry => entry.source_format === "mol")!;
  const destination = initial.groups.find(group => group.name === "Destination")!;
  await row(page, origin.id).locator(".entry-select").click();
  const molecular = initial.entries.map(entry => ({ id: entry.id, artifact: entry.current_artifact_id, original: entry.original_artifact_id }));
  for (let iteration = 0; iteration < 12; iteration++) {
    if (iteration % 2 === 0) {
      await action(page, origin.id, "Remove from group");
      await expect(page.locator(`[data-group-id="ungrouped"] .entry-row[data-entry-id="${origin.id}"]`)).toBeVisible();
      await expect(page.getByRole("menu")).toBeHidden();
    } else {
      await action(page, origin.id, "Move to group…");
      const dialog = page.getByRole("dialog", { name: "Move to group", exact: true });
      await dialog.getByLabel("Destination group").selectOption(destination.id);
      await dialog.getByRole("button", { name: "Move structures" }).click();
      await expect(dialog).toBeHidden();
    }
    await expect(row(page, origin.id).locator(".entry-menu-trigger")).toBeFocused();
  }
  const final = await getProject(request, initial.id);
  expect(final.entries.map(entry => ({ id: entry.id, artifact: entry.current_artifact_id, original: entry.original_artifact_id }))).toEqual(molecular);
  await expect(page.getByRole("region", { name: "Move selection controls" })).toBeHidden();
});
