import { execFile } from "node:child_process";
import { readFile, stat, writeFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";
import { expect, type APIRequestContext, type Locator, type Page, type Request, type TestInfo } from "@playwright/test";
import type { Entry, Project } from "../../../apps/web/src/api/types";
import { digest } from "./workloads";

export const browserRoot = 'section.project-browser[aria-label="Project browser"]';
export const resultRoot = `${browserRoot} .browser-results[aria-label="Project structures"]`;
const execute = promisify(execFile);
export type BaselineImplementation = "legacy161" | "entry-filters162";
export interface BaselineMetadata {
  readonly implementation: BaselineImplementation;
  readonly released161: { readonly tag: "v0.39.0"; readonly runtimeCommit: string;
    readonly verificationReceiptPath: string; readonly verificationReceiptSha256: string };
}
/** Source/local ancestry guards supplement the caller's actual remote release
 * verification. An environment string or this parser cannot prove publication. */
export async function metadata(info: TestInfo): Promise<BaselineMetadata> {
  const raw = process.env.NEISTRA_ENTRY_FILTER_BROWSER_BASELINE;
  expect(raw, "Supply the explicit control implementation and source-bound released161 prerequisite receipt.").toBeTruthy();
  const value = JSON.parse(raw!) as BaselineMetadata;
  expect(["legacy161", "entry-filters162"]).toContain(value.implementation);
  expect(value.released161.tag).toBe("v0.39.0"); expect(value.released161.runtimeCommit).toMatch(/^[0-9a-f]{40}$/);
  expect(isAbsolute(value.released161.verificationReceiptPath)).toBe(true);
  expect(value.released161.verificationReceiptSha256).toMatch(/^[0-9a-f]{64}$/);
  const receiptStat = await stat(value.released161.verificationReceiptPath);
  expect(receiptStat.isFile()).toBe(true); expect(receiptStat.size).toBeGreaterThan(0); expect(receiptStat.size).toBeLessThanOrEqual(1024 * 1024);
  const receipt = await readFile(value.released161.verificationReceiptPath);
  expect(digest(receipt)).toBe(value.released161.verificationReceiptSha256);
  JSON.parse(receipt.toString("utf8")); // Retain its real schema; never manufacture a receipt verdict.
  await execute("git", ["--no-optional-locks", "merge-base", "--is-ancestor", value.released161.runtimeCommit, "HEAD"]);
  const version = JSON.parse(await readFile("apps/web/package.json", "utf8")) as { version: string };
  const parts = version.version.split(".").map(Number);
  expect(parts.length).toBe(3); expect(parts.every(Number.isSafeInteger)).toBe(true);
  expect(parts[0] > 0 || parts[0] === 0 && parts[1] >= 39, "Current038 source cannot establish the required released161 baseline.").toBe(true);
  const workspace = await readFile("apps/web/src/store/workspace.ts", "utf8");
  const browser = await readFile("apps/web/src/components/ProjectBrowser.tsx", "utf8");
  const app = await readFile("apps/web/src/App.tsx", "utf8");
  let filterBridgeSha256: string | null = null;
  if (value.implementation === "legacy161") {
    for (const contract of ["browserFilters", "browserFilterVisit", "patchBrowserFilters"]) {
      expect(workspace).toContain(contract); expect(browser).toContain(contract);
    }
    expect(browser).not.toContain('<EntryFilterControls');
  } else {
    const bridge = await readFile("apps/web/src/entryFilters/useEntryFilters.ts", "utf8");
    expect(app.match(/const browserFilters = useEntryFilters\(/g)).toHaveLength(1);
    expect(app.match(/filters=\{browserFilters\}/g)).toHaveLength(2);
    expect(bridge).toContain("useEntryFilterSession");
    expect(bridge).toContain("useProjectPropertyMatrix");
    for (const contract of ["browserFilters", "browserFilterVisit", "patchBrowserFilters"]) expect(workspace).not.toContain(contract);
    filterBridgeSha256 = digest(bridge);
    expect(app.includes("EntryFilterControls") || browser.includes("EntryFilterControls")).toBe(true);
  }
  await writeFile(info.outputPath("released161-prerequisite-receipt.json"), receipt);
  await writeFile(info.outputPath("baseline-metadata.json"), JSON.stringify({ ...value, version: version.version,
    sourceSha256: { workspace: digest(workspace), browser: digest(browser), app: digest(app), filterBridge: filterBridgeSha256 },
    limitation: "Actual tag/release verification remains the outer coordinator's responsibility; these local checks do not independently establish publication." }, null, 2));
  return value;
}
export interface BrowserControls { readonly search: Locator; readonly type: Locator; readonly sort: Locator;
  readonly searchSelector: string; readonly typeSelector: string; readonly sortSelector: string }
export async function controls(page: Page, implementation: BaselineImplementation): Promise<BrowserControls> {
  const root = page.locator(browserRoot);
  if (implementation === "legacy161") {
    await expect(root.locator('.entry-filters')).toHaveCount(0);
    const details = root.locator(".browser-filter-details");
    if (await details.getAttribute("open") === null) await details.locator("summary").click();
    return { search: root.getByPlaceholder("Search structures", { exact: true }),
      type: root.getByRole("combobox", { name: "Filter structure type", exact: true }),
      sort: root.getByRole("combobox", { name: "Sort structures", exact: true }),
      searchSelector: `${browserRoot} input[placeholder="Search structures"]`,
      typeSelector: `${browserRoot} select[aria-label="Filter structure type"]`,
      sortSelector: `${browserRoot} select[aria-label="Sort structures"]` };
  }
  // Explicit new-control contract only. Missing integration is a failure, not a
  // reason to fall back to whichever legacy selector happens to be present.
  await expect(root.getByRole("region", { name: "Entry filters", exact: true })).toHaveCount(1);
  return { search: root.getByRole("searchbox", { name: "Search entry names", exact: true }),
    type: root.locator(".entry-filters-scope").getByRole("combobox", { name: "Type", exact: true }),
    sort: root.locator(".entry-filters-scope").getByRole("combobox", { name: "Sort", exact: true }),
    searchSelector: `${browserRoot} .entry-filters-search input`,
    typeSelector: `${browserRoot} .entry-filters-scope label:first-child select`,
    sortSelector: `${browserRoot} .entry-filters-scope label:nth-child(2) select` };
}

export async function groupedAndIsolated(request: APIRequestContext, initial: Project, info: TestInfo) {
  let project = initial;
  const partitions = Array.from({ length: 5 }, (_, group) => initial.entries.filter((_, index) => index % 5 === group).map(entry => entry.id));
  for (let index = 0; index < 4; index++) {
    expect(partitions[index].length).toBeGreaterThan(0);
    const response = await request.post(`/api/v1/projects/${project.id}/groups`, { data: {
      expected_revision: project.revision, name: `Baseline group ${index + 1}`, entry_ids: partitions[index] } });
    expect(response.ok(), await response.text()).toBe(true); project = await response.json() as Project;
  }
  expect(project.groups).toHaveLength(4);
  const originalGroupIds = new Set(project.groups.map(group => group.id));
  const partitionGroups = partitions.slice(0, 4).map((_, index) => {
    const matches = project.groups.filter(group => group.name === `Baseline group ${index + 1}`);
    expect(matches).toHaveLength(1); return matches[0].id;
  });
  const sentinel = partitions[4][0];
  expect(sentinel).toBeTruthy();
  expect(project.entries.find(entry => entry.id === sentinel)?.group_id).toBeNull();
  const created = await request.post(`/api/v1/projects/${project.id}/groups`, { data: {
    expected_revision: project.revision, name: "Baseline empty group", entry_ids: [sentinel] } });
  expect(created.ok(), await created.text()).toBe(true); project = await created.json() as Project;
  const added = project.groups.filter(group => !originalGroupIds.has(group.id));
  expect(added).toHaveLength(1);
  expect(project.entries.filter(entry => entry.group_id === added[0].id).map(entry => entry.id)).toEqual([sentinel]);
  const emptied = await request.post(`/api/v1/projects/${project.id}/group-membership`, { data: {
    expected_revision: project.revision, entry_ids: [sentinel], group_id: null } });
  expect(emptied.ok(), await emptied.text()).toBe(true); project = await emptied.json() as Project;
  expect(project.groups).toHaveLength(5);
  expect(project.groups.some(group => group.id === added[0].id)).toBe(true);
  expect(project.entries.filter(entry => entry.group_id === added[0].id)).toEqual([]);
  for (let index = 0; index < 4; index++) {
    expect(project.entries.filter(entry => entry.group_id === partitionGroups[index]).map(entry => entry.id).sort())
      .toEqual([...partitions[index]].sort());
  }
  expect(project.entries.map(entry => entry.id).sort()).toEqual(initial.entries.map(entry => entry.id).sort());
  expect(project.entries.filter(entry => entry.group_id === null).map(entry => entry.id).sort()).toEqual([...partitions[4]].sort());
  const visibleId = initial.entries[0].id;
  const isolate = await request.post(`/api/v1/projects/${project.id}/entries/${visibleId}/isolate`, { data: { expected_revision: project.revision } });
  expect(isolate.ok(), await isolate.text()).toBe(true); project = await isolate.json() as Project;
  expect(project.entries.filter(entry => entry.visible).map(entry => entry.id)).toEqual([visibleId]);
  await writeFile(info.outputPath("grouped-isolated-project.json"), JSON.stringify({ partitions, visibleId, project,
    fixtureVisibility: "Exactly one molecular entry visible; every imported entry remains in the browser. This is not a 1000-visible-molecule test." }, null, 2));
  return project;
}

export type BrowserSort = "name" | "atoms" | "modified";
/** Independent contract oracle: DTO group order, sort within each, Ungrouped last.
 * This baseline checks the complete current entry DOM. A future virtual-row
 * implementation needs a separately reviewed observation adapter. */
export function expectedRows(project: Project, query = "", type = "all", sort: BrowserSort = "name", collapsed: ReadonlySet<string> = new Set()) {
  const entries = project.entries.filter(entry => (type === "all" || entry.structure_type === type)
    && entry.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const compare = (left: Entry, right: Entry) => (sort === "atoms"
    ? right.atom_count - left.atom_count || left.name.localeCompare(right.name)
    : sort === "modified" ? right.modified_at.localeCompare(left.modified_at)
      : left.name.localeCompare(right.name)) || left.id.localeCompare(right.id);
  return [...project.groups.map(group => group.id), "ungrouped"].flatMap(groupId => collapsed.has(groupId) ? []
    : entries.filter(entry => groupId === "ungrouped" ? entry.group_id === null : entry.group_id === groupId).sort(compare).map(entry => entry.id));
}

interface OperationPlan { readonly label: string; readonly trigger: string; readonly startEvent: "input" | "change" | "click" | "keydown"; readonly key?: string;
  readonly expectedIds: readonly string[]; readonly expectBrowser: boolean; readonly control?: { readonly selector: string; readonly value: string } }
export interface OperationSample { readonly label: string; readonly handlerAt: number | null; readonly paintedAt: number | null;
  readonly events: { type: string; trusted: boolean; at: number; eventTimestamp: number; value: string | null }[];
  readonly scans: number; readonly expectedIds: readonly string[]; readonly observedIds: readonly string[] | null }
type MutableOperationSample = { -readonly [Key in keyof OperationSample]: OperationSample[Key] };
interface ArmedOperation { readonly plan: OperationPlan; readonly result: MutableOperationSample; dirty: boolean; scheduled: boolean; done: boolean }
interface BrowserObservation { operation: ArmedOperation | null; readonly samples: OperationSample[];
  readonly longTasks: { startTime: number; duration: number }[]; readonly observer: MutationObserver;
  readonly performanceObserver: PerformanceObserver | null; schedule(): void }
declare global { interface Window { entryBrowserBaseline?: BrowserObservation } }
export async function installObservation(page: Page) {
  await page.evaluate(({ rootSelector, resultsSelector }) => {
    const tasks: { startTime: number; duration: number }[] = [];
    const state: BrowserObservation = { operation: null, samples: [], longTasks: tasks,
      observer: null as unknown as MutationObserver, performanceObserver: null, schedule: () => {} };
    const relevantNode = (node: Node) => node instanceof Element
      && (node.matches(rootSelector) || !!node.closest(rootSelector) || !!node.querySelector(rootSelector));
    const schedule = () => {
      const operation = state.operation;
      if (!operation || operation.done || operation.result.handlerAt === null) return;
      operation.dirty = true; if (operation.scheduled) return;
      operation.scheduled = true;
      requestAnimationFrame(() => {
        operation.scheduled = false;
        if (state.operation !== operation || operation.done) return;
        operation.dirty = false; operation.result.scans++;
        const root = document.querySelector(rootSelector), result = document.querySelector(resultsSelector);
        const ids = result ? [...result.querySelectorAll<HTMLElement>(".entry-row[data-entry-id]")].map(row => row.dataset.entryId!) : [];
        const control = operation.plan.control ? document.querySelector<HTMLInputElement | HTMLSelectElement>(operation.plan.control.selector) : null;
        const visible = !!root && root.getBoundingClientRect().width > 0 && root.getBoundingClientRect().height > 0;
        if (visible !== operation.plan.expectBrowser || ids.length !== operation.plan.expectedIds.length
          || ids.some((id, index) => id !== operation.plan.expectedIds[index])
          || operation.plan.control && control?.value !== operation.plan.control.value) return;
        operation.result.observedIds = ids;
        requestAnimationFrame(() => {
          if (state.operation !== operation || operation.done) return;
          if (operation.dirty) { schedule(); return; }
          operation.result.paintedAt = performance.now(); operation.done = true;
        });
      });
    };
    state.schedule = schedule;
    const observer = new MutationObserver(records => {
      if (records.some(record => relevantNode(record.target) || [...record.addedNodes, ...record.removedNodes].some(relevantNode))) schedule();
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    Object.assign(state, { observer });
    const handler = (event: Event) => {
      const at = performance.now();
      const operation = state.operation; if (!operation || operation.done || event.type !== operation.plan.startEvent) return;
      if (operation.plan.key && (!(event instanceof KeyboardEvent) || event.key !== operation.plan.key)) return;
      const target = event.target instanceof Element ? event.target.closest(operation.plan.trigger) : null;
      if (!target) return;
      if (operation.result.handlerAt === null) operation.result.handlerAt = at;
      operation.result.events.push({ type: event.type, trusted: event.isTrusted, at, eventTimestamp: event.timeStamp,
        value: target instanceof HTMLInputElement || target instanceof HTMLSelectElement ? target.value : null });
      schedule();
    };
    for (const event of ["input", "change", "click", "keydown"]) document.addEventListener(event, handler, true);
    if (PerformanceObserver.supportedEntryTypes.includes("longtask")) {
      const performanceObserver = new PerformanceObserver(list => { for (const entry of list.getEntries()) tasks.push({ startTime: entry.startTime, duration: entry.duration }); });
      performanceObserver.observe({ entryTypes: ["longtask"] }); Object.assign(state, { performanceObserver });
    }
    window.entryBrowserBaseline = state;
  }, { rootSelector: browserRoot, resultsSelector: resultRoot });
}
export async function measured(page: Page, plan: OperationPlan, action: () => Promise<void>) {
  await page.evaluate(plan => {
    const state = window.entryBrowserBaseline!;
    if (state.operation && !state.operation.done) throw new Error("A previous operation has not settled.");
    const result: MutableOperationSample = { label: plan.label, handlerAt: null, paintedAt: null, events: [], scans: 0,
      expectedIds: plan.expectedIds, observedIds: null };
    state.operation = { plan, result, dirty: false, scheduled: false, done: false }; state.samples.push(result);
  }, plan);
  await action();
  await page.waitForFunction(() => window.entryBrowserBaseline?.operation?.done === true, undefined, { timeout: 30_000 });
  const result = await page.evaluate(() => window.entryBrowserBaseline!.operation!.result);
  expect(result.events.length).toBeGreaterThan(0); expect(result.events.every(event => event.trusted)).toBe(true);
  expect(result.handlerAt).not.toBeNull(); expect(result.paintedAt).not.toBeNull(); expect(result.observedIds).toEqual(plan.expectedIds);
  return { ...result, durationMs: result.paintedAt! - result.handlerAt!, finalEventToPaintMs: result.paintedAt! - result.events.at(-1)!.at,
    clockScope: "First trusted document capture handler to verified rows/control and following frame; no continuous frame-by-frame cohort scan." };
}
export async function selectTrusted(control: Locator, value: string) {
  const index = await control.evaluate((node, value) => [...(node as HTMLSelectElement).options].findIndex(option => option.value === value), value);
  expect(index).toBeGreaterThanOrEqual(0); await control.focus(); await control.press("Space"); await control.press("Home");
  for (let step = 0; step < index; step++) await control.press("ArrowDown");
  await control.press("Enter"); await expect(control).toHaveValue(value);
}
export async function openApp(page: Page, project: Project, mobile: boolean) {
  await page.goto("/"); await page.getByRole("button", { name: "Projects", exact: true }).click();
  const projectButton = page.getByRole("dialog", { name: "Projects", exact: true }).getByRole("button")
    .filter({ has: page.getByText(project.name, { exact: true }) });
  await expect(projectButton).toHaveCount(1); await projectButton.click();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded", { timeout: 45_000 });
  if (mobile) {
    await page.getByRole("button", { name: "Project browser", exact: true }).click();
    await page.getByRole("tab", { name: "Entries", exact: true }).click();
  }
  await expect(page.locator(browserRoot)).toBeVisible();
}

export async function immutableSession(page: Page) {
  return page.evaluate(async () => {
    const selectionPath = "/src/store/selection.ts", navigationPath = "/src/store/navigation.ts";
    const selection = (await import(/* @vite-ignore */ selectionPath)).useSelectionStore.getState();
    const navigation = (await import(/* @vite-ignore */ navigationPath)).useNavigationStore.getState();
    return { projectId: selection.projectId, selection: structuredClone(selection.selection),
      inspectionOrder: structuredClone(selection.inspectionOrder), inspectedEntryId: navigation.inspectedEntryId };
  });
}
export async function geometry(request: APIRequestContext, project: Project, info: TestInfo, label: string) {
  const bodies = [], identities = [];
  for (const entry of project.entries) {
    const response = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/structure`);
    expect(response.ok(), await response.text()).toBe(true);
    const body = await response.json() as { structure: unknown }, serialized = JSON.stringify(body.structure);
    expect(body.structure).toBeTruthy();
    bodies.push({ entryId: entry.id, currentArtifactId: entry.current_artifact_id, structure: body.structure });
    identities.push({ entryId: entry.id, currentArtifactId: entry.current_artifact_id, sha256: digest(serialized), bytes: Buffer.byteLength(serialized) });
  }
  await writeFile(info.outputPath(`geometry-${label}.json`), JSON.stringify(bodies));
  return identities;
}
export async function resources(page: Page) {
  const dom = await page.evaluate(({ rootSelector, resultsSelector }) => {
    const root = document.querySelector(rootSelector), results = document.querySelector<HTMLElement>(resultsSelector);
    const rectangle = (element: Element | null) => {
      if (!element) return null; const r = element.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    };
    const rows = root ? [...root.querySelectorAll<HTMLElement>(".entry-row[data-entry-id]")] : [];
    const heights = rows.map(row => row.getBoundingClientRect().height);
    const memory = (performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
    return { at: performance.now(), documentNodes: document.querySelectorAll("*").length,
      browserNodes: root?.querySelectorAll("*").length ?? 0, entryRows: rows.length,
      hiddenEntryRows: rows.filter(row => row.classList.contains("entry-hidden")).length,
      inspectedRows: rows.filter(row => row.dataset.inspected === "true").length,
      groupRows: root?.querySelectorAll("[data-group-id]").length ?? 0,
      hierarchyNodes: root?.querySelectorAll(".hierarchy-component, .hierarchy-residue, .hierarchy-atom").length ?? 0,
      rowHeight: heights.length ? { minimum: Math.min(...heights), maximum: Math.max(...heights) } : null,
      browser: rectangle(root), results: rectangle(results), controls: rectangle(root?.querySelector(".browser-controls") ?? null),
      resultsScroll: results ? { clientHeight: results.clientHeight, scrollHeight: results.scrollHeight, scrollTop: results.scrollTop,
        clientWidth: results.clientWidth, scrollWidth: results.scrollWidth } : null,
      documentOverflow: { scrollWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth,
        scrollHeight: document.documentElement.scrollHeight, viewportHeight: innerHeight },
      viewport: { width: innerWidth, height: innerHeight, devicePixelRatio, visualScale: visualViewport?.scale ?? null,
        coarse: matchMedia("(any-pointer: coarse)").matches },
      heap: memory ? { usedJSHeapSize: memory.usedJSHeapSize, totalJSHeapSize: memory.totalJSHeapSize, jsHeapSizeLimit: memory.jsHeapSizeLimit } : null,
      longTasks: [...(window.entryBrowserBaseline?.longTasks ?? [])] };
  }, { rootSelector: browserRoot, resultsSelector: resultRoot });
  const cdp = await page.context().newCDPSession(page);
  try {
    return { dom, cdp: { dom: await cdp.send("Memory.getDOMCounters"), heap: await cdp.send("Runtime.getHeapUsage") },
      limitation: "Finite snapshots and observed long tasks only; no peak memory, leak absence, strict-host or physical-device certification." };
  } finally { await cdp.detach(); }
}

export interface BrowserTraffic { readonly phase: string; readonly method: string; readonly url: string; readonly body: string | null;
  readonly startedAt: number; readonly category: string; status?: number; responseBody?: string; responseBytes?: number; error?: string }
export function observeTraffic(page: Page) {
  let phase = "startup";
  const records: BrowserTraffic[] = [], requests = new Map<Request, BrowserTraffic>(), pending = new Set<Promise<void>>();
  const lastDemand = new Map<string, string | null>();
  page.on("request", outgoing => {
    const url = new URL(outgoing.url()), path = url.pathname; if (!path.startsWith("/api/")) return;
    const method = outgoing.method(), body = outgoing.postData();
    let category = path.endsWith("/structure") ? "structure" : "other";
    if (path.endsWith("/ligand-properties/read")) category = "property-read";
    else if (path.endsWith("/ligand-properties/consumers") && method === "POST") category = "property-allocation";
    else if (path.includes("/ligand-properties/consumers/") && method === "PUT") {
      category = lastDemand.has(path) && lastDemand.get(path) === body ? "property-renewal" : "property-demand"; lastDemand.set(path, body);
    } else if (path.includes("/ligand-properties/consumers/") && method === "DELETE") category = "property-release";
    const record: BrowserTraffic = { phase, method, url: outgoing.url(), body, startedAt: performance.now(), category };
    records.push(record); requests.set(outgoing, record);
  });
  page.on("response", response => {
    const record = requests.get(response.request()); if (!record) return;
    const task = (async () => {
      record.status = response.status();
      try { const body = await response.body(); record.responseBody = body.toString("utf8"); record.responseBytes = body.byteLength; }
      catch (error) { record.error = String(error); }
    })(); pending.add(task); void task.finally(() => pending.delete(task));
  });
  page.on("requestfailed", request => { const record = requests.get(request); if (record) record.error = request.failure()?.errorText ?? "request failed"; });
  return { records, phase: (name: string) => { phase = name; }, async drain() {
    // Await responses already being copied, without an unbounded loop when
    // legitimate background polling adds later requests. Cutoff/in-flight
    // records remain explicit; they are never called zero network or zero work.
    await Promise.all([...pending]);
  } };
}
