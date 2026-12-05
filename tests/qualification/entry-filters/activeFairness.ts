import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import { expect, type APIRequestContext, type Locator, type Page, type Route, type TestInfo } from "@playwright/test";
import type { Project } from "../../../apps/web/src/api/types";
import type { DescriptorReport, PropertyAggregate, PropertyDemand, PropertySource } from "../../../apps/web/src/ligandProperties/types";
import type { ExperimentalEntryFilterPolicy } from "../../../apps/web/src/test/entryFilterAcquisitionHarness";
import { digest, inspect, propertyPath, source, type TrafficRecord } from "./workloads";
import { freezeNaturalFence, naturalWorkOrderProof, type NaturalFairnessInputs, type NaturalProgressFence, type NaturalTrigger, type observeNaturalControls } from "./naturalFairness";

export function experimentalPolicy(): ExperimentalEntryFilterPolicy {
  const raw = process.env.NEISTRA_ENTRY_FILTER_EXPERIMENTAL_POLICY;
  expect(raw, "Supply measured-campaign policy explicitly; this family supplies no production defaults.").toBeTruthy();
  const value = JSON.parse(raw!) as ExperimentalEntryFilterPolicy;
  expect(Object.keys(value).sort()).toEqual(["disposeTimeoutMs", "maxAtoms", "maxEntries", "pollMs", "releaseRetryMs"]);
  for (const number of Object.values(value)) { expect(Number.isSafeInteger(number)).toBe(true); expect(number).toBeGreaterThan(0); }
  expect(value.maxEntries).toBeLessThanOrEqual(200); expect(value.maxAtoms).toBeLessThanOrEqual(65_536);
  return value;
}

export async function activeFixture(request: APIRequestContext, info: TestInfo) {
  const manifestBytes = await readFile("tests/fixtures/ligand-properties-performance/editable/manifest.json");
  const manifest = JSON.parse(manifestBytes.toString("utf8")) as { fixtures: {
    id: string; filename: string; sha256: string; bytes: number; intended_smiles: string;
    chemistry_facts: { atoms: [string, ...unknown[]][] };
  }[] };
  const identity = `bulk-active-${info.project.name}-distinct`, fixture = manifest.fixtures.find(item => item.id === identity);
  expect(fixture, "Use the existing source-bound editable fixture for this actual runner.").toBeDefined();
  expect(basename(fixture!.filename)).toBe(fixture!.filename);
  const bytes = await readFile(resolve("tests/fixtures/ligand-properties-performance/editable", fixture!.filename));
  expect(bytes.byteLength).toBe(fixture!.bytes); expect(digest(bytes)).toBe(fixture!.sha256);
  const carbonCount = fixture!.chemistry_facts.atoms.filter(atom => atom[0] === "C").length;
  expect(carbonCount).toBeGreaterThan(1); expect(fixture!.chemistry_facts.atoms[0][0]).toBe("C");
  const created = await request.post("/api/v1/projects", { data: { name: `Filter active fairness ${info.project.name}` } });
  expect(created.ok(), await created.text()).toBe(true); let project = await created.json() as Project;
  const form = new FormData(); form.set("expected_revision", String(project.revision)); form.set("generate_3d", "false");
  form.append("files", new Blob([new Uint8Array(bytes)]), fixture!.filename);
  const imported = await request.post(`/api/v1/projects/${project.id}/imports`, { multipart: form });
  expect(imported.ok(), await imported.text()).toBe(true); project = (await imported.json() as { project: Project }).project;
  expect(project.entries).toHaveLength(1); const entry = project.entries[0]; source(entry);
  const original = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/original`);
  expect(original.ok()).toBe(true); expect(digest(await original.body())).toBe(fixture!.sha256);
  const proof = { identity, manifestSha256: digest(manifestBytes), originalSha256: fixture!.sha256,
    intendedSmiles: fixture!.intended_smiles, carbonCount, source: source(entry),
    geometry: "Frozen idealized/unoptimized SDF; no runtime embedding, no preparation or low-energy claim." };
  await writeFile(info.outputPath("active-fixture.json"), JSON.stringify(proof, null, 2));
  return { project, entry, carbonCount, proof };
}

export interface BrowserRequest {
  readonly method: string; readonly path: string; readonly at: number; readonly sources: PropertySource[];
  finished?: number; observedAt?: number; status?: number; consumerId?: string | null; sequence?: number | null;
  results?: { source: PropertySource; status: string; report: DescriptorReport | null }[];
}
interface ActiveClock {
  readonly timeOrigin: number; readonly dateBefore: number; readonly now: number; readonly dateAfter: number;
}
type ActiveSamplerStopReason = "complete" | "cancelled" | "helper-finally" | "pagehide" | "replaced";
interface ActiveSample {
  started: number | null; trusted: boolean; feedback: number | null; oldValue: string; nextValue: string;
  rawReady: number | null; visibleReady: number | null; retired: number | null;
  oldVisibleAtStart: boolean; visibilityAtStart: DocumentVisibilityState;
  animationFrames: number; framePending: boolean; stopped: boolean; stopReason: ActiveSamplerStopReason | null;
}
interface AppObservation { readonly clock: ActiveClock; readonly requests: BrowserRequest[]; sample: ActiveSample | null }
declare global { interface Window { entryFilterActiveFairness?: AppObservation;
  entryFilterActiveFairnessSampler?: { cancel(reason: ActiveSamplerStopReason): void } } }

/** Observes the real App transport and DOM without supplying descriptor data. */
export async function installAppObservation(page: Page) {
  await page.addInitScript(() => {
    const dateBefore = Date.now(), now = performance.now(), dateAfter = Date.now();
    const state: AppObservation = { clock: { dateBefore, now, dateAfter, timeOrigin: performance.timeOrigin }, requests: [], sample: null };
    window.entryFilterActiveFairness = state;
    const original = window.fetch.bind(window);
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const [input, init] = args;
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      const selected = url.pathname.includes("/ligand-properties") || url.pathname.endsWith("/model-edits");
      let sources: PropertySource[] = [];
      if (selected && typeof init?.body === "string") {
        try { sources = (JSON.parse(init.body) as { entries?: PropertySource[] }).entries ?? []; }
        catch { /* Ordinary App parsing remains authoritative for non-JSON commands. */ }
      }
      const row: BrowserRequest = { method, path: url.pathname, at: performance.now(), sources };
      if (selected) state.requests.push(row);
      const response = await original(...args);
      row.finished = performance.now(); row.status = response.status;
      if (selected && response.ok && /\/ligand-properties\/(read|consumers\/[^/]+)$/.test(url.pathname)) {
        void response.clone().json().then((body: PropertyAggregate) => {
          row.results = body.entries?.map(item => ({ source: item.source, status: item.status, report: item.report }));
          row.consumerId = body.consumer_id; row.sequence = body.sequence; row.observedAt = performance.now();
        }).catch(() => { /* Failed observation cannot invent a READY; the oracle will refuse it. */ });
      }
      return response;
    };
  });
}

const carbon = (page: Page) => page.getByRole("region", { name: "Properties", exact: true })
  .locator(".ligand-properties-groups dt").filter({ hasText: /^Carbon atoms$/ }).locator("..").locator("dd");

/** Scoped adapter for the released information/tools topology, including compact access. */
async function information(page: Page, tools = false) {
  const panel = page.getByRole("region", { name: "Project inspector", exact: true });
  if (!await panel.isVisible()) {
    if (await page.evaluate(() => innerWidth <= 840)) await page.getByRole("button", { name: "Inspector", exact: true }).click();
    else await page.getByRole("button", { name: "Expand inspector", exact: true }).click();
  }
  await expect(panel).toBeVisible();
  const target = tools ? panel.getByRole("tablist", { name: "Inspector views", exact: true })
    : panel.getByRole("region", { name: "Ligand information", exact: true });
  if (!await target.isVisible()) await panel.getByRole("button", { name: tools ? "Inspector tools" : "Ligand information", exact: true }).click();
  await expect(target).toBeVisible();
}

export async function openActiveApp(page: Page, project: Project, oldCarbon: number) {
  await installAppObservation(page); await page.goto("/");
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  const escaped = project.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await page.getByRole("dialog", { name: "Projects", exact: true }).getByRole("button", { name: new RegExp(`^${escaped}(?:\\s|$)`) }).click();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded", { timeout: 30_000 });
  await information(page);
  await page.getByRole("region", { name: "Ligand of interest", exact: true }).getByRole("combobox", { name: "Entry", exact: true }).selectOption(project.entries[0].id);
  await carbon(page).scrollIntoViewIfNeeded(); await expect(carbon(page)).toHaveText(String(oldCarbon), { timeout: 30_000 });
  const initial = await automaticReady(page, source(project.entries[0]), 0);
  expect(initial.report.values.find(value => value.descriptor_id === "carbon_count")?.value).toBe(oldCarbon);
  await information(page, true);
  await page.getByRole("tab", { name: "selection", exact: true }).click();
  await page.getByRole("combobox", { name: "Select by", exact: true }).selectOption("atom_reference");
  await page.getByRole("textbox", { name: "Value", exact: true }).fill(`${project.entries[0].id}:1`);
  await page.getByRole("button", { name: "Apply query", exact: true }).click();
  await information(page); await carbon(page).scrollIntoViewIfNeeded();
  const drawer = page.getByRole("dialog", { name: "Inspector panel", exact: true });
  if (await drawer.isVisible()) { await drawer.getByRole("combobox", { name: "Entry", exact: true }).focus(); await page.keyboard.press("Escape"); await expect(drawer).toBeHidden(); }
  await page.getByRole("button", { name: "Edit molecule", exact: true }).click();
  const button = page.getByRole("dialog", { name: "Edit molecule", exact: true }).getByRole("button", { name: "Replace selected atom with N", exact: true });
  await expect(button).toBeEnabled(); return { initial, button };
}

export async function automaticReady(page: Page, expected: PropertySource, since: number) {
  await expect.poll(() => page.evaluate(({ expected, since }) => {
    const same = (value: PropertySource) => value.entry_id === expected.entry_id && value.source_artifact_id === expected.source_artifact_id
      && value.instance_id === expected.instance_id && JSON.stringify(value.atom_ids) === JSON.stringify(expected.atom_ids);
    return window.entryFilterActiveFairness!.requests.some(row => row.at >= since && row.results?.some(item => same(item.source)
      && item.status === "ready" && item.report?.model_status === "qualified" && item.report.values.length === 14
      && item.report.values.every(value => value.status === "ready" && typeof value.value === "number" && Number.isFinite(value.value))));
  }, { expected, since }), { timeout: 90_000 }).toBe(true);
  return page.evaluate(({ expected, since }) => {
    for (const row of window.entryFilterActiveFairness!.requests) {
      if (row.at < since || row.finished === undefined || row.observedAt === undefined) continue;
      const found = row.results?.find(item => item.status === "ready" && item.report?.model_status === "qualified"
        && item.source.entry_id === expected.entry_id && item.source.source_artifact_id === expected.source_artifact_id
        && item.source.instance_id === expected.instance_id && JSON.stringify(item.source.atom_ids) === JSON.stringify(expected.atom_ids)
        && item.report.values.length === 14 && item.report.values.every(value => value.status === "ready" && typeof value.value === "number" && Number.isFinite(value.value)));
      if (found?.report) return { source: found.source, report: found.report, requestAt: row.at, responseAt: row.finished,
        observedAt: row.observedAt, consumerId: row.consumerId ?? null, sequence: row.sequence ?? null };
    }
    throw new Error("Missing exact-source automatic App READY observation.");
  }, { expected, since });
}

/** Serializable document-owned sampler shared with focused browser regression.
 * Mutation callbacks retain the original raw/feedback/retirement observations;
 * frames add prospective visible publication when scrolling causes no mutation. */
export function installActiveSampler(element: Element, values: { oldValue: string; nextValue: string }) {
  window.entryFilterActiveFairnessSampler?.cancel("replaced");
  const state = window.entryFilterActiveFairness!;
  const snapshot = () => {
    const rows = [...document.querySelectorAll(".ligand-properties-groups dt")].filter(item => item.textContent === "Carbon atoms");
    const visible = (item: Element) => { const box = item.getBoundingClientRect(), style = getComputedStyle(item);
      return item.isConnected && !item.closest('[aria-hidden="true"], [inert]') && box.width > 0 && box.height > 0
        && box.top < innerHeight && box.bottom > 0 && style.visibility !== "hidden" && style.display !== "none"; };
    const shown = rows.find(visible);
    return { raw: rows[0]?.parentElement?.querySelector("dd")?.textContent?.trim() ?? null,
      visible: shown?.parentElement?.querySelector("dd")?.textContent?.trim() ?? null };
  };
  const sample: ActiveSample = { started: null, trusted: false, feedback: null, oldValue: values.oldValue, nextValue: values.nextValue,
    rawReady: null, visibleReady: null, retired: null, oldVisibleAtStart: false, visibilityAtStart: document.visibilityState,
    animationFrames: 0, framePending: false, stopped: false, stopReason: null };
  state.sample = sample;
  let frame: number | null = null;
  const stop = (reason: ActiveSamplerStopReason) => {
    if (sample.stopped) return;
    sample.stopped = true; sample.stopReason = reason;
    observer.disconnect();
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null; sample.framePending = false;
    element.removeEventListener("click", start, true);
    window.removeEventListener("pagehide", pagehide);
  };
  const complete = () => {
    if (sample.feedback !== null && sample.rawReady !== null && sample.visibleReady !== null
      && (!sample.oldVisibleAtStart || sample.retired !== null)) stop("complete");
  };
  const visibleSample = () => {
    if (snapshot().visible === sample.nextValue && sample.visibleReady === null) sample.visibleReady = performance.now();
  };
  const queueFrame = () => {
    if (sample.stopped || sample.started === null || frame !== null) return;
    sample.framePending = true;
    frame = requestAnimationFrame(() => {
      frame = null; sample.framePending = false;
      if (sample.stopped) return;
      sample.animationFrames += 1;
      visibleSample(); complete(); queueFrame();
    });
  };
  const observer = new MutationObserver(() => {
    if (sample.started === null || sample.stopped) return;
    const current = snapshot(), now = performance.now();
    if (sample.feedback === null && element.matches(":disabled") && element.isConnected) sample.feedback = now;
    if (sample.oldVisibleAtStart && current.visible !== sample.oldValue && sample.retired === null) sample.retired = now;
    if (current.raw === sample.nextValue && sample.rawReady === null) sample.rawReady = now;
    if (current.visible === sample.nextValue && sample.visibleReady === null) sample.visibleReady = now;
    complete();
  });
  const start = (event: Event) => {
    const started = performance.now(); // First operation in the measured capture handler.
    if (!event.isTrusted || sample.started !== null || sample.stopped) return;
    sample.started = started; sample.trusted = event.isTrusted;
    sample.oldVisibleAtStart = snapshot().visible === sample.oldValue; sample.visibilityAtStart = document.visibilityState;
    element.removeEventListener("click", start, true);
    queueFrame();
  };
  const pagehide = () => stop("pagehide");
  window.entryFilterActiveFairnessSampler = { cancel: stop };
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ["disabled", "aria-busy", "aria-hidden", "class", "style"] });
  element.addEventListener("click", start, { capture: true });
  window.addEventListener("pagehide", pagehide, { once: true });
}

export async function actualActiveEdit(page: Page, project: Project, button: Locator, oldCarbon: number, initialHash: string) {
  await page.bringToFront();
  await button.evaluate(installActiveSampler, { oldValue: String(oldCarbon), nextValue: String(oldCarbon - 1) });
  const measure = async () => {
    const entry = project.entries[0], responsePromise = page.waitForResponse(response => response.request().method() === "POST"
      && response.url().endsWith(`/entries/${entry.id}/model-edits`));
    await button.click(); const response = await responsePromise; expect(response.ok(), await response.text()).toBe(true);
    const changed = (await response.json() as { project: Project }).project, next = changed.entries.find(item => item.id === entry.id);
    expect(next).toBeDefined(); expect(changed.id).toBe(project.id); expect(next!.current_artifact_id).not.toBe(entry.current_artifact_id);
    const started = await page.evaluate(() => window.entryFilterActiveFairness!.sample!.started!);
    const ready = await automaticReady(page, source(next!), started);
    expect(ready.report.input_hash).not.toBe(initialHash);
    expect(ready.report.values.find(value => value.descriptor_id === "carbon_count")?.value).toBe(oldCarbon - 1);
    // Opening the presenter happens only after the real App has acquired READY.
    await page.getByRole("button", { name: "Close molecular editor", exact: true }).click();
    await information(page); await carbon(page).scrollIntoViewIfNeeded(); await expect(carbon(page)).toHaveText(String(oldCarbon - 1));
    await expect.poll(() => page.evaluate(() => window.entryFilterActiveFairness!.sample!.visibleReady)).not.toBeNull();
    const observed = await page.evaluate(() => window.entryFilterActiveFairness!);
    const sample = observed.sample!; expect(sample.trusted).toBe(true); expect(sample.started).not.toBeNull();
    const command = observed.requests.find(row => row.at >= sample.started! && row.method === "POST" && row.path.endsWith("/model-edits"));
    expect(command?.finished).toBeDefined(); expect(sample.feedback, "Observe actual disabled-command feedback; absence is not zero latency.").not.toBeNull();
    const timing = { timeOrigin: observed.clock.timeOrigin, calibration: observed.clock, sample,
      feedbackMs: sample.feedback! - started, commandAckMs: command!.finished! - started,
      automaticNetworkReadyMs: ready.observedAt - started, rawDomCurrentMs: sample.rawReady === null ? null : sample.rawReady - started,
      visiblePublicationMs: sample.visibleReady! - started, commandAckToReadyMs: ready.observedAt - command!.finished!,
      retirementMs: sample.retired === null ? null : sample.retired - started,
      visibilityLimit: "Hidden presentation has no measured visible retirement; visible publication includes normal presenter reopening and scrolling." };
    for (const value of [timing.feedbackMs, timing.commandAckMs, timing.automaticNetworkReadyMs, timing.visiblePublicationMs]) {
      expect(Number.isFinite(value) && value >= 0).toBe(true);
    }
    return { project: changed, entry: next!, ready, timing, requests: observed.requests };
  };
  const failures: unknown[] = [];
  let result: Awaited<ReturnType<typeof measure>> | undefined;
  try { result = await measure(); } catch (error) { failures.push(error); }
  finally {
    try { await page.evaluate(() => window.entryFilterActiveFairnessSampler?.cancel("helper-finally")); }
    catch (error) { failures.push(error); }
  }
  if (failures.length > 1) throw new AggregateError(failures, "Active edit and sampler stop failed.");
  if (failures.length === 1) throw failures[0];
  return result!;
}

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  void promise.catch(() => undefined); return { promise, resolve, reject };
}
export interface HeldAcceptance {
  readonly projectId: string; readonly consumerId: string; readonly sequence: number;
  readonly request: PropertyDemand; readonly response: PropertyAggregate; readonly status: number;
  readonly acceptedNodeMs: number; readonly responseBody: string;
}
export async function holdFirstDemand(page: Page, project: Project) {
  const accepted = deferred<HeldAcceptance>(), release = deferred<void>(), completed = deferred<void>();
  let held = false, releaseRequested = false; const errors: unknown[] = [];
  const matches = (url: URL) => url.pathname.startsWith(`${propertyPath(project)}/consumers/`);
  const handler = async (route: Route) => {
    if (held || route.request().method() !== "PUT") { await route.continue(); return; }
    held = true;
    try {
      const demand = route.request().postDataJSON() as PropertyDemand;
      expect(demand.active_entry_id).toBeNull(); expect(demand.entries.length).toBeGreaterThan(0);
      const response = await route.fetch(), acceptedNodeMs = performance.now(), responseBody = await response.text();
      expect(response.ok(), responseBody).toBe(true); const body = JSON.parse(responseBody) as PropertyAggregate;
      expect(body.project_id).toBe(project.id); expect(body.consumer_id).toBeTruthy(); expect(body.sequence).toBe(demand.sequence);
      expect(body.entries.map(row => row.source)).toEqual(demand.entries);
      expect(body.entries.some(row => row.status === "pending"), "Already-settled accepted wave cannot qualify contested priority.").toBe(true);
      accepted.resolve({ projectId: project.id, consumerId: body.consumer_id!, sequence: demand.sequence,
        request: demand, response: body, status: response.status(), acceptedNodeMs, responseBody });
      await release.promise; await route.fulfill({ response });
    } catch (error) {
      errors.push(error); accepted.reject(error);
      try { await route.abort("failed"); } catch (cleanupError) { errors.push(cleanupError); }
    }
    finally { completed.resolve(); }
  };
  await page.route(matches, handler);
  return { accepted: accepted.promise, errors, isHeld: () => held && !releaseRequested,
    release: () => { releaseRequested = true; release.resolve(); }, async finish() {
    releaseRequested = true; release.resolve(); if (held) await completed.promise; await page.unroute(matches, handler);
    if (errors.length) throw new AggregateError(errors, "Held genuine demand acknowledgement failed.");
  } };
}

interface AppRetirement {
  readonly consumerId: string | null; readonly lastIssuedSequence: number | null; readonly confirmed: boolean;
  readonly reason?: string; readonly acknowledgement?: unknown; readonly request?: TrafficRecord;
}

/** Recompute every allocation and maximum issued sequence from the supplied
 * observation. A formerly sufficient ACK cannot retire a later PUT/allocation. */
export function appRetirementProof(records: readonly TrafficRecord[]): AppRetirement[] {
  const issued = new Map<string, { projectId: string; sequence: number }>(), unknown: AppRetirement[] = [];
  for (const [index, row] of records.entries()) {
    const path = new URL(row.url).pathname, projectId = path.match(/\/projects\/([^/]+)\//)?.[1];
    if (row.method === "POST" && path.endsWith("/ligand-properties/consumers")) {
      if (!row.responseBody) { unknown.push({ consumerId: null, lastIssuedSequence: null, confirmed: false, reason: `Allocation ${index} has no observed response.` }); continue; }
      const body = JSON.parse(row.responseBody) as PropertyAggregate;
      if (row.status !== 200 || !projectId || !body.consumer_id || body.project_id !== projectId || body.sequence !== 0) {
        unknown.push({ consumerId: body.consumer_id ?? null, lastIssuedSequence: null, confirmed: false, reason: `Allocation ${index} has no exact accepted ownership metadata.` }); continue;
      }
      const previous = issued.get(body.consumer_id);
      if (previous && previous.projectId !== projectId) throw new Error("An observed consumer changed project identity.");
      issued.set(body.consumer_id, { projectId, sequence: Math.max(previous?.sequence ?? 0, 0) });
    }
    const consumerId = path.match(/\/ligand-properties\/consumers\/([^/]+)$/)?.[1];
    if (row.method === "PUT" && consumerId) {
      const body = JSON.parse(row.requestBody!) as PropertyDemand;
      if (!projectId || !Number.isSafeInteger(body.sequence) || body.sequence < 1) throw new Error("Observed PUT has an invalid project or sequence.");
      const previous = issued.get(consumerId);
      if (previous && previous.projectId !== projectId) throw new Error("An observed consumer changed project identity.");
      issued.set(consumerId, { projectId, sequence: Math.max(previous?.sequence ?? 0, body.sequence) });
    }
  }
  return [...unknown, ...[...issued].map(([consumerId, issuedOwner]): AppRetirement => {
    for (const deletion of records) {
      const url = new URL(deletion.url), sequences = url.searchParams.getAll("sequence");
      if (deletion.method !== "DELETE" || url.pathname !== `/api/v1/projects/${issuedOwner.projectId}/ligand-properties/consumers/${consumerId}`
        || sequences.length !== 1 || !/^[1-9]\d*$/.test(sequences[0]) || deletion.status !== 200 || !deletion.responseBody) continue;
      const requestSequence = Number(sequences[0]);
      if (!Number.isSafeInteger(requestSequence) || requestSequence <= issuedOwner.sequence) continue;
      const body = JSON.parse(deletion.responseBody) as { consumer_id?: unknown; sequence?: unknown; released?: unknown };
      if (body.consumer_id === consumerId && body.released === true && typeof body.sequence === "number"
        && Number.isSafeInteger(body.sequence) && body.sequence === requestSequence) {
        return { consumerId, lastIssuedSequence: issuedOwner.sequence, confirmed: true, acknowledgement: body, request: deletion };
      }
    }
    return { consumerId, lastIssuedSequence: issuedOwner.sequence, confirmed: false, reason: "No exact safe higher DELETE request/response acknowledgement." };
  })];
}

function assertRetired(records: readonly TrafficRecord[]) {
  const proof = appRetirementProof(records);
  if (!proof.every(item => item.confirmed)) throw new Error("Observed App ownership is not completely retired.");
  return proof;
}

/** Synthetic negatives mutate clones of genuine observed transport. They are
 * helper-oracle controls, never alternative producer or retirement evidence. */
export function retirementNegativeControls(records: readonly TrafficRecord[]) {
  assertRetired(records);
  const allocation = records.find(row => row.method === "POST" && new URL(row.url).pathname.endsWith("/ligand-properties/consumers"));
  const demand = records.find(row => row.method === "PUT" && new URL(row.url).pathname.includes("/ligand-properties/consumers/"));
  expect(allocation, "The actual edit must exercise App allocation.").toBeDefined(); expect(demand).toBeDefined();
  const negatives: { name: string; result: string; basis: string }[] = [];
  const reject = (name: string, cloned: TrafficRecord[]) => {
    expect(() => assertRetired(cloned)).toThrow("Observed App ownership is not completely retired.");
    negatives.push({ name, result: "REJECTED", basis: "Synthetic mutation of cloned genuine observed transport; not producer proof." });
  };
  const laterPut = structuredClone(demand!);
  const maxSequence = Math.max(...records.filter(row => row.method === "DELETE")
    .map(row => Number(new URL(row.url).searchParams.get("sequence"))).filter(Number.isSafeInteger));
  const body = JSON.parse(laterPut.requestBody!) as PropertyDemand;
  const latePut: TrafficRecord = { ...laterPut, requestBody: JSON.stringify({ ...body, sequence: maxSequence + 1 }) };
  reject("late higher issued PUT invalidates previously sufficient release", [...structuredClone(records), latePut]);
  const allocated = JSON.parse(allocation!.responseBody!) as PropertyAggregate, originalId = allocated.consumer_id!;
  const replacementId = originalId.slice(0, -1) + (originalId.endsWith("0") ? "1" : "0");
  expect(records.some(row => row.url.includes(replacementId))).toBe(false);
  const lateAllocation: TrafficRecord = { ...structuredClone(allocation!), responseBody: JSON.stringify({ ...allocated, consumer_id: replacementId }) };
  reject("late observed allocation needs its own retirement acknowledgement", [...structuredClone(records), lateAllocation]);
  for (const [name, replace] of [
    ["mismatched DELETE request and response sequence", (sequence: number) => sequence + 1],
    ["non-safe-integer DELETE response sequence", () => Number.MAX_SAFE_INTEGER + 1],
  ] as const) {
    const changed = structuredClone(records).map(row => {
      if (row.method !== "DELETE" || !row.responseBody) return row;
      const response = JSON.parse(row.responseBody) as { sequence?: number };
      return { ...row, responseBody: JSON.stringify({ ...response, sequence: replace(response.sequence ?? 0) }) };
    });
    reject(name, changed);
  }
  return negatives;
}

/** A real empty-project visit retires the App owner before its context closes.
 * Context disappearance alone cannot prove an accepted server lease retired. */
export async function retireActiveApp(page: Page, request: APIRequestContext,
  traffic: { records: TrafficRecord[]; drain: () => Promise<void> }) {
  if (page.isClosed()) throw new Error("App closed before its consumer release could be proved.");
  const readActiveProjectId = () => page.evaluate(async () => {
    const path = "/src/store/workspace.ts";
    const { useWorkspaceStore } = await import(/* @vite-ignore */ path) as {
      useWorkspaceStore: { getState(): { activeProjectId: string | null } };
    };
    // Observe the real canonical owner; no query-cache or workspace state is injected.
    return useWorkspaceStore.getState().activeProjectId;
  });
  const previousActiveProjectId = await readActiveProjectId();
  const editorClose = page.getByRole("button", { name: "Close molecular editor", exact: true });
  if (await editorClose.isVisible()) await editorClose.click();
  const drawer = page.locator('aside.mobile-panel.projects[role="dialog"], aside.mobile-panel.inspector[role="dialog"]');
  if (await drawer.isVisible()) {
    await drawer.focus(); await page.keyboard.press("Escape"); await expect(drawer).toBeHidden();
  }
  const projects = page.getByRole("dialog", { name: "Projects", exact: true });
  if (!await projects.isVisible()) await page.getByRole("button", { name: "Projects", exact: true }).click();
  await expect(projects).toBeVisible();
  await projects.getByRole("button", { name: "Create project", exact: true }).click();
  const createDialog = page.getByRole("dialog", { name: "Create project", exact: true });
  await expect(createDialog).toBeVisible();
  const terminalName = "Active fairness terminal empty visit";
  await createDialog.getByRole("textbox", { name: "Name", exact: true }).fill(terminalName);
  const createdResponse = page.waitForResponse(response => {
    const outgoing = response.request();
    if (outgoing.method() !== "POST" || new URL(response.url()).pathname !== "/api/v1/projects") return false;
    const body = outgoing.postDataJSON() as { name?: unknown } | null;
    return body?.name === terminalName;
  });
  await createDialog.getByRole("button", { name: "Create project", exact: true }).click();
  const created = await createdResponse;
  expect(created.ok(), await created.text()).toBe(true); expect(await created.finished()).toBeNull();
  const empty = await created.json() as Project;
  expect(empty.name).toBe(terminalName); expect(typeof empty.id).toBe("string"); expect(empty.id).not.toBe("");
  expect(empty.id).not.toBe(previousActiveProjectId); expect(empty.entries).toHaveLength(0);
  await expect(createDialog).toBeHidden(); await expect(projects).toBeHidden();
  await expect(page.getByRole("main").getByRole("heading", { name: terminalName, exact: true })).toBeVisible();
  const canonicalActiveProjectId = await readActiveProjectId(); expect(canonicalActiveProjectId).toBe(empty.id);
  const publicResponse = await request.get(`/api/v1/projects/${empty.id}`);
  expect(publicResponse.ok(), await publicResponse.text()).toBe(true);
  const publicProject = await publicResponse.json() as Project;
  expect(publicProject.id).toBe(empty.id); expect(publicProject.name).toBe(terminalName); expect(publicProject.entries).toHaveLength(0);
  await expect.poll(async () => {
    await traffic.drain(); return appRetirementProof(traffic.records).every(item => item.confirmed);
  }, { timeout: 15_000 }).toBe(true);
  await traffic.drain(); const controls = retirementNegativeControls(structuredClone(traffic.records));
  // Recompute again after controls, not from the map that passed an earlier poll.
  await traffic.drain(); const finalRecords = structuredClone(traffic.records), consumers = assertRetired(finalRecords);
  return { emptyProjectId: empty.id, confirmed: true, consumers, syntheticNegativeControls: controls,
    observedTrafficRecords: finalRecords.length, observedTrafficSha256: digest(JSON.stringify(finalRecords)),
    departure: { previousActiveProjectId, requestedName: terminalName,
      response: { status: created.status(), url: created.url(), project: empty }, canonicalActiveProjectId, publicProject },
    scope: "Exact safe higher DELETE request/response sequence for every allocation/demand through this final drained observation. Context close and final closed-store audit remain separate; no expiry or future-event inference." };
}

export interface Stamp { entry_id: string; source_artifact_id: string; instance_id: string; atom_count: number; membership_sha256: string }
export interface Target { project_id: string; source: Stamp; active: boolean; consumers: { id: string; generation: number; descriptor_ids: string[] }[] }
export interface Owner { id: string; project_id: string; sequence: number; generation: number; source: Stamp }
export interface TraceJob { id: string; project_id: string; purpose: string; created_at: string }
export interface TraceRecord {
  record: number; event: string; turn: number | null; epoch_us: number; monotonic_ns: string;
  owners?: Owner[]; target?: Target; input_hash?: string; kind?: string; admitted?: Target[]; job?: TraceJob;
  worked?: boolean; ordinary_claims?: TraceJob[]; materialize?: { kind: string; prefer_bulk: boolean };
  format_version?: number; database?: string; data_dir?: string; source_digest?: string; source_count?: number; sources?: string;
  caps?: { bytes: number; records: number; turns: number; record_bytes: number };
  live?: boolean; phase?: string;
}
export interface FairnessInputs {
  readonly activeProjectId: string; readonly activeSource: PropertySource; readonly activeInputHash: string;
  readonly appRequests: readonly BrowserRequest[]; readonly accepted: HeldAcceptance;
  readonly ordinary: { id: string; created_at: string };
}
interface GenerationAuthority {
  readonly record: number; readonly turn: number | null; readonly event: "target_live";
  readonly generation: number; readonly target: Target;
}
interface HeldWitness {
  readonly observedNodeMs: number; readonly acknowledgementHeld: true; readonly mutation: "demand";
  readonly consumerId: string; readonly sequence: number;
}
export interface HeldPrefixFence {
  readonly schema: "entry-filter-held-work-order-v1";
  readonly bytes: number; readonly sha256: string; readonly lastRecord: number;
  readonly generationAuthority: GenerationAuthority;
  readonly firstPut: TrafficRecord; readonly before: HeldWitness; readonly after: HeldWitness;
}
const stamp = (value: PropertySource): Stamp => ({ entry_id: value.entry_id, source_artifact_id: value.source_artifact_id,
  instance_id: value.instance_id, atom_count: value.atom_ids.length, membership_sha256: digest(JSON.stringify(value.atom_ids)) });
const sameStamp = (left: Stamp, right: Stamp) => left.entry_id === right.entry_id && left.source_artifact_id === right.source_artifact_id
  && left.instance_id === right.instance_id && left.atom_count === right.atom_count && left.membership_sha256 === right.membership_sha256;
function epochMicroseconds(value: string) {
  const [whole, fraction = ""] = value.replace(" ", "T").replace(/(?:Z|\+00:00)$/, "").split(".");
  const result = Date.parse(`${whole}Z`) * 1000 + Number(fraction.padEnd(6, "0").slice(0, 6));
  expect(Number.isSafeInteger(result)).toBe(true); return result;
}

function descriptorKey(values: readonly string[]) { return JSON.stringify([...values].sort()); }
function firstAcceptedGeneration(records: readonly TraceRecord[], input: FairnessInputs): GenerationAuthority | null {
  const accepted = input.accepted, expected = accepted.request.entries.map(stamp);
  for (const row of records) {
    const target = row.target;
    if (row.event !== "target_live" || row.live !== true || !target || target.active || target.project_id !== accepted.projectId
      || !expected.some(value => sameStamp(target.source, value))) continue;
    const owner = target.consumers.find(item => item.id === accepted.consumerId
      && descriptorKey(item.descriptor_ids) === descriptorKey(accepted.request.descriptor_ids));
    if (!owner) continue;
    expect(Number.isSafeInteger(owner.generation) && owner.generation > 0).toBe(true);
    return { record: row.record, turn: row.turn, event: "target_live", generation: owner.generation, target: structuredClone(target) };
  }
  return null;
}

function targets(row: TraceRecord): Target[] { return [...(row.target ? [row.target] : []), ...(row.admitted ?? [])]; }

function heldTraffic(records: readonly TrafficRecord[], input: FairnessInputs): TrafficRecord {
  const puts = records.filter(row => row.method === "PUT" && new URL(row.url).pathname.startsWith(`/api/v1/projects/${input.accepted.projectId}/ligand-properties/consumers/`));
  expect(puts, "One original held PUT; replacement or renewal dispatch cannot supply another generation's proof.").toHaveLength(1);
  expect(new URL(puts[0].url).pathname).toBe(`/api/v1/projects/${input.accepted.projectId}/ligand-properties/consumers/${input.accepted.consumerId}`);
  expect(JSON.parse(puts[0].requestBody!)).toEqual(input.accepted.request);
  expect(input.accepted.response.consumer_id).toBe(input.accepted.consumerId); expect(input.accepted.response.sequence).toBe(input.accepted.sequence);
  expect(input.accepted.request.sequence).toBe(input.accepted.sequence); expect(input.accepted.response.entries.map(item => item.source)).toEqual(input.accepted.request.entries);
  return structuredClone(puts[0]);
}

function enforceHeldFence(input: FairnessInputs, fence: HeldPrefixFence) {
  expect(fence.schema).toBe("entry-filter-held-work-order-v1");
  expect(Number.isSafeInteger(fence.bytes) && fence.bytes > 0).toBe(true); expect(fence.sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(Number.isSafeInteger(fence.lastRecord) && fence.lastRecord > 0).toBe(true);
  for (const witness of [fence.before, fence.after]) {
    expect(witness.acknowledgementHeld).toBe(true); expect(witness.mutation).toBe("demand");
    expect(witness.consumerId).toBe(input.accepted.consumerId); expect(witness.sequence).toBe(input.accepted.sequence);
  }
  expect(fence.after.observedNodeMs).toBeGreaterThanOrEqual(fence.before.observedNodeMs);
  heldTraffic([fence.firstPut], input);
}

/** The upper record boundary is immutable. Later-generation or post-release
 * events in a final trace cannot satisfy missing overlap inside the held prefix. */
export function workOrderProof(allRecords: readonly TraceRecord[], input: FairnessInputs, fence: HeldPrefixFence) {
  enforceHeldFence(input, fence);
  const records = allRecords.filter(row => row.record <= fence.lastRecord);
  expect(records.at(-1)?.record).toBe(fence.lastRecord);
  const generation = firstAcceptedGeneration(records, input);
  expect(generation, "The producer must actually observe this first accepted request.").not.toBeNull();
  expect(generation).toEqual(fence.generationAuthority);
  for (const row of records) for (const target of targets(row)) {
    const owner = target.consumers.find(item => item.id === input.accepted.consumerId);
    if (owner && (target.project_id !== input.accepted.projectId || owner.generation !== generation!.generation)) {
      throw new Error("Accepted held consumer changed producer generation inside fence.");
    }
  }
  const { completed, ordinary, preceding, seen, admission, publication, intervening } = priorityWorkOrderProof(records, input);
  const acceptedStamps = input.accepted.request.entries.map(stamp);
  const bulk = records.filter(row => row.event === "bind_return" && row.target && !row.target.active
    && row.target.project_id === input.accepted.projectId && acceptedStamps.some(value => sameStamp(row.target!.source, value))
    && row.target.consumers.some(owner => owner.id === input.accepted.consumerId && owner.generation === generation!.generation
      && descriptorKey(owner.descriptor_ids) === descriptorKey(input.accepted.request.descriptor_ids))
    && completed.get(row.turn)?.worked);
  const overlap = bulk.filter(row => row.record > publication.record && row.record > ordinary.record);
  if (!overlap.length) throw new Error("No completed same-generation accepted-wave bind exists inside held prefix after active publication and ordinary claim.");
  return { ordinaryClaimRecord: ordinary.record, precedingProductiveTurns: preceding.map(row => row.turn),
    activeOwner: seen.owner, activeObservedRecord: seen.row.record, activeAdmissionRecord: admission.record,
    activePublicationRecord: publication.record, interveningBulkTurns: intervening.map(row => row.turn),
    acceptedWaveConsumerId: input.accepted.consumerId, acceptedWaveSequence: input.accepted.sequence,
    actualAcceptedWaveGeneration: generation!.generation, generationAuthority: generation!, heldPrefixFence: fence,
    laterAcceptedWaveBindings: overlap.map(row => ({ record: row.record, successfulTurnEndRecord: completed.get(row.turn)!.record,
      source: row.target!.source, inputHash: row.input_hash })),
    scope: "Actual producer generation and completed turns inside the frozen pre-release prefix only; no SQL or final resource-store audit." };
}

/** Shared priority bounds; ownership overlap is checked by the selected fence schema. */
export function priorityWorkOrderProof(records: readonly TraceRecord[], input: Pick<FairnessInputs,
  "activeProjectId" | "activeSource" | "activeInputHash" | "appRequests" | "ordinary">) {
  const ends = records.filter(row => row.event === "turn_end"), completed = new Map(ends.map(row => [row.turn, row]));
  const productive = ends.filter(row => row.worked && row.materialize && ["True", "Job", "exception"].includes(row.materialize.kind)
    && !row.ordinary_claims?.length);
  const ordinary = records.find(row => row.event === "ordinary_claim" && row.job?.id === input.ordinary.id);
  expect(ordinary, "Observe the actual ordinary public job claim.").toBeDefined();
  expect(ordinary!.job?.purpose).toBe("user"); expect(completed.get(ordinary!.turn)?.worked).toBe(true);
  const preceding = productive.filter(row => row.record < ordinary!.record && row.epoch_us >= epochMicroseconds(input.ordinary.created_at));
  expect(preceding.length, "Count warm/failure progress too; ordinary claim permits at most four productive derived turns.").toBeLessThanOrEqual(4);
  const expected = stamp(input.activeSource);
  const demand = input.appRequests.find(row => row.method === "PUT" && row.status === 200 && row.consumerId && row.sequence
    && row.sources.some(value => sameStamp(stamp(value), expected)));
  expect(demand, "Exact new active source needs an actual accepted App consumer request.").toBeDefined();
  const seen = records.flatMap(row => row.event === "active_owners" ? (row.owners ?? []).map(owner => ({ row, owner })) : [])
    .find(item => item.owner.project_id === input.activeProjectId && item.owner.id === demand!.consumerId
      && item.owner.sequence === demand!.sequence && sameStamp(item.owner.source, expected));
  expect(seen).toBeDefined(); expect(seen!.row.turn).not.toBeNull();
  const active = (target: Target) => target.project_id === input.activeProjectId && target.active && sameStamp(target.source, expected)
    && target.consumers.some(owner => owner.id === seen!.owner.id && owner.generation === seen!.owner.generation);
  const admission = records.find(row => row.record >= seen!.row.record && (
    row.event === "bind_return" && row.target && active(row.target) && row.input_hash === input.activeInputHash
    || row.event === "materialize_return" && row.kind === "Job" && row.admitted?.some(active)));
  expect(admission).toBeDefined(); expect(completed.get(admission!.turn)?.worked).toBe(true);
  const publication = records.find(row => row.record >= admission!.record && row.event === "bind_return" && row.target
    && active(row.target) && row.input_hash === input.activeInputHash && completed.get(row.turn)?.worked);
  expect(publication, "Matching automatic App result plus successful exact-source bind proves active publication.").toBeDefined();
  const intervening = productive.filter(row => row.turn! >= seen!.row.turn! && row.turn! < admission!.turn!);
  expect(intervening.length).toBeLessThanOrEqual(1); expect(intervening.every(row => row.materialize?.prefer_bulk)).toBe(true);
  return { completed, ordinary: ordinary!, preceding, seen: seen!, admission: admission!, publication: publication!, intervening };
}

export function traceRecords(raw: Uint8Array, requireComplete: boolean) {
  // Plain strict assertions preserve validation without per-record browser steps.
  const atMost = (value: unknown, maximum: number, label: string) => {
    ok(typeof value === "number" && value <= maximum, label);
  };
  const body = Buffer.from(raw); atMost(body.byteLength, 128 * 1024 * 1024, "Trace byte limit");
  const end = body.lastIndexOf(10), complete = end < 0 ? Buffer.alloc(0) : body.subarray(0, end + 1);
  if (requireComplete) strictEqual(complete.byteLength, body.byteLength, "Complete trace requires a final newline");
  const lines = complete.toString("utf8").split("\n").filter(Boolean), records = lines.map(line => JSON.parse(line) as TraceRecord);
  const header = records[0]; strictEqual(header?.event, "header", "Trace header event");
  strictEqual(header.format_version, 1, "Trace format version");
  deepStrictEqual(header.caps, { bytes: 128 * 1024 * 1024, records: 200_000, turns: 100_000, record_bytes: 256 * 1024 }, "Trace caps");
  records.forEach((row, index) => {
    strictEqual(row.record, index + 1, "Trace row ordinal"); atMost(row.record, header.caps!.records, "Trace record limit");
    atMost(Buffer.byteLength(lines[index]) + 1, header.caps!.record_bytes, "Trace record byte limit");
    strictEqual(Number.isSafeInteger(row.epoch_us), true, "Trace epoch microseconds");
    ok(BigInt(row.monotonic_ns) >= 0n, "Trace monotonic nanoseconds");
    ok(row.event !== "turn_error", "Trace producer error");
    if (row.turn !== null) atMost(row.turn, header.caps!.turns, "Trace turn limit");
  });
  return { complete, records, header, trailingPartialBytes: body.byteLength - complete.byteLength };
}

/** Called by the later post-closure analyser with its retained final trace and
 * literal frozen prefix. This replay does not itself establish process closure,
 * source sidecar custody, copied-store joins or complete release qualification. */
export function replayFinalWorkOrder(finalTrace: Uint8Array, prefix: Uint8Array, input: FairnessInputs | NaturalFairnessInputs, fence: HeldPrefixFence | NaturalProgressFence) {
  expect(["entry-filter-held-work-order-v1", "entry-filter-natural-work-order-v1"]).toContain(fence.schema);
  expect(prefix.byteLength).toBe(fence.bytes); expect(digest(prefix)).toBe(fence.sha256);
  expect(finalTrace.byteLength).toBeGreaterThanOrEqual(fence.bytes);
  expect(Buffer.from(finalTrace).subarray(0, fence.bytes).equals(Buffer.from(prefix)), "Final trace must literally extend the frozen held prefix.").toBe(true);
  const parsed = traceRecords(finalTrace, true), frozen = traceRecords(prefix, true);
  expect(frozen.records.at(-1)?.record).toBe(fence.lastRecord);
  let proof: unknown;
  if (fence.schema === "entry-filter-natural-work-order-v1") {
    if (!("bulkProjectId" in input)) throw new Error("Natural fence requires natural work-order inputs.");
    proof = naturalWorkOrderProof(frozen.records, input, fence, priorityWorkOrderProof(frozen.records, input));
  } else {
    if (!("accepted" in input)) throw new Error("Held fence requires held work-order inputs.");
    proof = workOrderProof(parsed.records, input, fence);
  }
  return { proof, finalTraceSha256: digest(finalTrace), finalTraceBytes: finalTrace.byteLength,
    frozenPrefixSha256: fence.sha256, frozenLastRecord: fence.lastRecord,
    remaining: "Outer proof must still establish closure, exact source sidecars and fresh copied-store source/job/binding/resource joins." };
}

/** Synthetic clones exercise helper refusal without editing real evidence. */
function orderNegativeControls(records: readonly TraceRecord[], input: FairnessInputs, fence: HeldPrefixFence) {
  const positive = workOrderProof(records, input, fence), overlapIds = new Set(positive.laterAcceptedWaveBindings.map(row => row.record));
  const laterGeneration = structuredClone(records);
  for (const row of laterGeneration) if (overlapIds.has(row.record) && row.target) {
    for (const owner of row.target.consumers) if (owner.id === input.accepted.consumerId) owner.generation += 1;
  }
  expect(() => workOrderProof(laterGeneration, input, fence)).toThrow("Accepted held consumer changed producer generation inside fence.");
  const afterFence = structuredClone([...records]);
  const original = afterFence.find(row => overlapIds.has(row.record))!;
  const newTurn = Math.max(...records.map(row => row.turn ?? 0)) + 1;
  const lateBind: TraceRecord = { ...structuredClone(original), record: fence.lastRecord + 1, turn: newTurn };
  const originalEnd = records.find(row => row.event === "turn_end" && row.turn === original.turn)!;
  const lateEnd: TraceRecord = { ...structuredClone(originalEnd), record: fence.lastRecord + 2, turn: newTurn };
  for (const row of afterFence) if (overlapIds.has(row.record)) row.event = "synthetic_removed_bind_for_negative_control";
  afterFence.push(lateBind, lateEnd);
  expect(() => workOrderProof(afterFence, input, fence)).toThrow("No completed same-generation accepted-wave bind exists inside held prefix");
  return [
    { name: "later producer generation cannot satisfy held-wave overlap", result: "REJECTED" },
    { name: "same-generation bind and completion after frozen held fence cannot satisfy overlap", result: "REJECTED" },
  ].map(item => ({ ...item, basis: "Synthetic cloned genuine observed records; never producer proof." }));
}

/** Wait only for natural progress of the already accepted wave while its original
 * ACK is still held. No campaign restart or favourable-order retry occurs. */
export async function observedWorkOrder(info: TestInfo, input: FairnessInputs, page: Page,
  traffic: { records: TrafficRecord[]; drain: () => Promise<void> }, isHeld: () => boolean) {
  const data = process.env.NEISTRA_E2E_DATA_DIR, path = process.env.NEISTRA_PROPERTY_WORKER_TRACE;
  expect(data && isAbsolute(data)).toBe(true); expect(path).toBe(resolve(data!, "qualification/worker-turns.jsonl"));
  expect(process.env.NEISTRA_ENTRY_FILTER_CACHE_TRACE).toBeUndefined();
  const witness = async (): Promise<HeldWitness> => {
    expect(isHeld(), "The original accepted acknowledgement must not have been released.").toBe(true);
    const current = await inspect(page); expect(current.lease.mutation).toBe("demand");
    expect(current.lease.consumerId).toBe(input.accepted.consumerId); expect(current.lease.sequence).toBe(input.accepted.sequence);
    return { observedNodeMs: performance.now(), acknowledgementHeld: true, mutation: "demand",
      consumerId: current.lease.consumerId!, sequence: current.lease.sequence! };
  };
  let latest: { raw: Buffer; parsed: ReturnType<typeof traceRecords> } | null = null;
  let captured: { parsed: ReturnType<typeof traceRecords>; fence: HeldPrefixFence; raw: Buffer } | null = null;
  const captureFailures: unknown[] = [];
  const deadline = performance.now() + 30_000;
  try {
    while (!captured && performance.now() < deadline) {
      await traffic.drain(); const firstPut = heldTraffic(traffic.records, input), before = await witness();
      let incomplete: Buffer | null = null;
      try { incomplete = await readFile(`${path!}.incomplete.json`); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      if (incomplete) await writeFile(info.outputPath("active-fairness-worker-incomplete.json"), incomplete);
      expect(incomplete).toBeNull();
      const size = await stat(path!); expect(size.size).toBeLessThanOrEqual(128 * 1024 * 1024);
      const raw = await readFile(path!), parsed = traceRecords(raw, false); latest = { raw, parsed };
      const after = await witness(); await traffic.drain(); expect(heldTraffic(traffic.records, input)).toEqual(firstPut);
      const authority = firstAcceptedGeneration(parsed.records, input);
      if (authority) {
        const fence: HeldPrefixFence = { schema: "entry-filter-held-work-order-v1", bytes: parsed.complete.byteLength,
          sha256: digest(parsed.complete), lastRecord: parsed.records.at(-1)!.record, generationAuthority: authority,
          firstPut, before, after };
        const ends = new Map(parsed.records.filter(row => row.event === "turn_end").map(row => [row.turn, row]));
        const completedBulk = parsed.records.filter(row => row.event === "bind_return" && row.target
          && row.target.project_id === input.accepted.projectId && row.target.consumers.some(owner => owner.id === input.accepted.consumerId)
          && input.accepted.request.entries.some(value => sameStamp(stamp(value), row.target!.source)) && ends.get(row.turn)?.worked);
        const activePublished = parsed.records.find(row => row.event === "bind_return" && row.input_hash === input.activeInputHash
          && row.target?.project_id === input.activeProjectId && sameStamp(row.target.source, stamp(input.activeSource)) && ends.get(row.turn)?.worked);
        const ordinary = parsed.records.find(row => row.event === "ordinary_claim" && row.job?.id === input.ordinary.id && ends.get(row.turn)?.worked);
        const overlap = activePublished && ordinary && completedBulk.some(row => row.record > activePublished.record && row.record > ordinary.record);
        const finishedWave = new Set(completedBulk.map(row => row.target!.source.entry_id)).size === input.accepted.request.entries.length;
        const generationChanged = parsed.records.some(row => targets(row).some(target => target.consumers.some(owner => owner.id === input.accepted.consumerId
          && owner.generation !== authority.generation)));
        // A finished wave cannot gain overlap later while the ACK remains held.
        // Capture and let the hard oracle reject it instead of waiting for new work.
        if (generationChanged || activePublished && ordinary && (overlap || finishedWave)) captured = { parsed, fence, raw };
      }
      if (!captured) await page.waitForTimeout(500);
    }
    if (!captured) throw new Error("The original accepted wave did not supply completed held-prefix overlap within the bounded observation interval.");
  } catch (error) { captureFailures.push(error); }
  try {
    if (latest) {
      await writeFile(info.outputPath("active-fairness-worker-held-observation.jsonl"), latest.raw);
      await writeFile(info.outputPath("active-fairness-worker-held-prefix.jsonl"), latest.parsed.complete);
    }
  } catch (error) { captureFailures.push(error); }
  if (captureFailures.length > 1) throw new AggregateError(captureFailures, "Held-prefix observation and retention both failed.");
  if (captureFailures.length === 1) throw captureFailures[0];
  if (!captured) throw new Error("Missing successful held-prefix capture.");
  const { parsed, fence } = captured, { records, header, complete } = parsed;
  expect(header.data_dir).toBe(resolve(data!)); expect(header.database).toBe(resolve(data!, "neistra.db"));
  expect(header.sources && basename(header.sources) === header.sources).toBe(true);
  const sourceBytes = await readFile(resolve(dirname(path!), header.sources!)), inventory = JSON.parse(sourceBytes.toString("utf8")) as Record<string, string>;
  const sorted = Object.fromEntries(Object.entries(inventory).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  expect(Object.keys(sorted)).toHaveLength(header.source_count!); expect(digest(JSON.stringify(sorted))).toBe(header.source_digest);
  for (const [name, expected] of Object.entries(sorted)) {
    const sourcePath = resolve(name), rel = relative(process.cwd(), sourcePath);
    expect(!rel.startsWith("..") && !isAbsolute(rel)).toBe(true); expect(expected).toMatch(/^[0-9a-f]{64}$/);
    expect(digest(await readFile(sourcePath)), `Worker source changed: ${name}`).toBe(expected);
  }
  await writeFile(info.outputPath("active-fairness-worker-sources.json"), sourceBytes);
  const proof = workOrderProof(records, input, fence), controls = orderNegativeControls(records, input, fence);
  // Recheck held ownership and absence of replacement traffic before returning;
  // the caller releases only after it has retained this exact fenced result.
  await witness(); await traffic.drain(); expect(heldTraffic(traffic.records, input)).toEqual(fence.firstPut);
  return { proof, fence, syntheticNegativeControls: controls,
    prefix: { bytes: complete.byteLength, sha256: digest(complete), lastRecord: fence.lastRecord,
      rawObservedBytes: captured.raw.byteLength, trailingPartialBytes: parsed.trailingPartialBytes, records: records.length, header },
    finalQualification: "PENDING: outer coordinator must retain full final trace, prove process/port closure, copy exact raw stores, then call replayFinalWorkOrder with this literal prefix/fence and join source/job/binding/resource evidence. Later records cannot replace missing held-prefix evidence." };
}

/** Observe the first qualifying natural prefix after the one-shot trigger. Never
 * withhold an ACK or search for a replacement trigger/wave after a failed run. */
export async function observedNaturalWorkOrder(info: TestInfo, input: NaturalFairnessInputs, page: Page,
  controls: ReturnType<typeof observeNaturalControls>, trigger: NaturalTrigger, sharedCaptureDeadlineNodeMs?: number) {
  const data = process.env.NEISTRA_E2E_DATA_DIR, path = process.env.NEISTRA_PROPERTY_WORKER_TRACE;
  expect(data && isAbsolute(data)).toBe(true); expect(path).toBe(resolve(data!, "qualification/worker-turns.jsonl"));
  expect(process.env.NEISTRA_ENTRY_FILTER_CACHE_TRACE).toBeUndefined();
  const deadline = sharedCaptureDeadlineNodeMs ?? performance.now() + 30_000;
  if (sharedCaptureDeadlineNodeMs !== undefined) {
    expect(Number.isFinite(sharedCaptureDeadlineNodeMs)).toBe(true);
    expect(sharedCaptureDeadlineNodeMs).toBeGreaterThan(performance.now());
    expect(sharedCaptureDeadlineNodeMs - performance.now()).toBeLessThanOrEqual(30_000);
  }
  const observations: { nodeMs: number; reason: string }[] = [];
  let latest: Buffer | undefined;
  const capture = async () => {
    while (performance.now() < deadline) {
      await controls.drain();
      if (performance.now() >= deadline) break;
      const history = controls.snapshot(), historyObservedAtNodeMs = performance.now();
      if (history.some(row => row.completedAtNodeMs === null || row.error)) {
        if (history.some(row => row.error)) throw new Error("Natural control history contains transport failure.");
        observations.push({ nodeMs: historyObservedAtNodeMs, reason: "Control full-body completion still pending." });
        await page.waitForTimeout(500); continue;
      }
      let incomplete: Buffer | null = null;
      try { incomplete = await readFile(`${path!}.incomplete.json`); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      if (incomplete) await writeFile(info.outputPath("active-fairness-worker-incomplete.json"), incomplete);
      expect(incomplete).toBeNull();
      const size = await stat(path!); expect(size.size).toBeLessThanOrEqual(128 * 1024 * 1024);
      const raw = await readFile(path!); latest = raw; const parsed = traceRecords(raw, false);
      if (JSON.stringify(history) !== JSON.stringify(controls.snapshot())) {
        observations.push({ nodeMs: performance.now(), reason: "Control history advanced while reading prefix; no fence was declared." });
        await page.waitForTimeout(500); continue;
      }
      const frozenAtNodeMs = performance.now();
      if (frozenAtNodeMs >= deadline) break;
      const fence = freezeNaturalFence({ schema: "entry-filter-natural-work-order-v1", bytes: parsed.complete.byteLength,
        sha256: digest(parsed.complete), lastRecord: parsed.records.at(-1)!.record, frozenAtNodeMs, controls: history, trigger });
      let proof: ReturnType<typeof naturalWorkOrderProof>;
      try { proof = naturalWorkOrderProof(parsed.records, input, fence, priorityWorkOrderProof(parsed.records, input)); }
      catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        // Absence of a second witness may resolve through ordinary progress.
        // Authority, priority bounds and malformed evidence fail immediately.
        if (!reason.includes("source-bound pending-at-active interval requires") && !reason.includes("authorized bulk bind after both")) throw error;
        observations.push({ nodeMs: performance.now(), reason });
        if ((await inspect(page)).unsettledRows === 0) throw error;
        await page.waitForTimeout(500); continue;
      }
      const { header, complete } = parsed;
      expect(header.data_dir).toBe(resolve(data!)); expect(header.database).toBe(resolve(data!, "neistra.db"));
      expect(header.sources && basename(header.sources) === header.sources).toBe(true);
      const sourceBytes = await readFile(resolve(dirname(path!), header.sources!)), inventory = JSON.parse(sourceBytes.toString("utf8")) as Record<string, string>;
      const sorted = Object.fromEntries(Object.entries(inventory).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
      expect(Object.keys(sorted)).toHaveLength(header.source_count!); expect(digest(JSON.stringify(sorted))).toBe(header.source_digest);
      for (const [name, expected] of Object.entries(sorted)) {
        const sourcePath = resolve(name), rel = relative(process.cwd(), sourcePath);
        expect(!rel.startsWith("..") && !isAbsolute(rel)).toBe(true); expect(expected).toMatch(/^[0-9a-f]{64}$/);
        expect(digest(await readFile(sourcePath)), `Worker source changed: ${name}`).toBe(expected);
      }
      await writeFile(info.outputPath("active-fairness-worker-sources.json"), sourceBytes);
      await writeFile(info.outputPath("active-fairness-worker-natural-prefix.jsonl"), complete);
      await writeFile(info.outputPath("active-fairness-natural-controls.json"), JSON.stringify(fence.controls, null, 2));
      expect(performance.now(), "Shared original capture deadline after source verification").toBeLessThan(deadline);
      return { proof, fence, prefix: { bytes: complete.byteLength, sha256: digest(complete), lastRecord: fence.lastRecord,
        rawObservedBytes: raw.byteLength, trailingPartialBytes: parsed.trailingPartialBytes, records: parsed.records.length, header },
      finalQualification: "PENDING: outer coordinator must prove process/port closure, retain full literal final trace and raw stores, call replayFinalWorkOrder with the natural schema, and join source/job/binding/resource evidence. No post-fence traffic or binds can repair either witness." };
    }
    throw new Error("Natural progress supplied no complete two-witness prefix within the existing bounded observation interval.");
  };
  let result: Awaited<ReturnType<typeof capture>> | undefined;
  const failures: unknown[] = [];
  try { result = await capture(); } catch (error) { failures.push(error); }
  try { if (latest) await writeFile(info.outputPath("active-fairness-worker-natural-observation.jsonl"), latest); }
  catch (error) { failures.push(error); }
  try { await writeFile(info.outputPath("active-fairness-natural-observations.json"), JSON.stringify(observations, null, 2)); }
  catch (error) { failures.push(error); }
  try { await writeFile(info.outputPath("active-fairness-natural-final-observed-controls.json"), JSON.stringify(controls.snapshot(), null, 2)); }
  catch (error) { failures.push(error); }
  if (failures.length > 1) throw new AggregateError(failures, "Natural observation and lossless evidence retention failed.");
  if (failures.length === 1) throw failures[0];
  if (!result) throw new Error("Missing natural prefix result.");
  return result;
}
