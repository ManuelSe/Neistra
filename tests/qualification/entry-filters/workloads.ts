import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { expect, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import type { Entry, Project } from "../../../apps/web/src/api/types";
import type { DescriptorRegistry, PropertyAggregate, PropertySource } from "../../../apps/web/src/ligandProperties/types";
import type { EntryFilterHarnessInspection, EntryFilterHarnessOptions, HarnessRetirement } from "../../../apps/web/src/test/entryFilterAcquisitionHarness";
import { assertAcquisitionRows } from "./rowOracle";
import { makeCanonicalProjectCheckpoint, type CanonicalProjectCheckpoint, type CanonicalProjectPhase } from "./projectCheckpoint";
import { requireResolvedDesignation } from "./scientificOracle";

export async function captureCanonicalProject(request: APIRequestContext, expected: Project, info: TestInfo,
  phase: CanonicalProjectPhase, read?: () => Promise<Project>, fileStem = phase as string): Promise<CanonicalProjectCheckpoint> {
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(fileStem)) throw new Error("Invalid canonical checkpoint artifact name.");
  let actual: Project;
  if (read) actual = await read(); // The supplied traffic recorder retains its complete GET response.
  else {
    const response = await request.get(`/api/v1/projects/${expected.id}`), body = await response.body();
    await writeFile(info.outputPath(`${fileStem}-project.http-body`), body, { flag: "wx" });
    expect(response.ok()).toBe(true);
    actual = JSON.parse(body.toString("utf8")) as Project;
  }
  const checkpoint = makeCanonicalProjectCheckpoint(expected, actual, phase);
  await writeFile(info.outputPath(`${fileStem}-canonical-project.json`), JSON.stringify(checkpoint, null, 2), { flag: "wx" });
  return checkpoint;
}

export type CohortKind = "repeated" | "distinct" | "mixed";
export interface InputFixture { readonly format: "smi" | "xyz" | "pdb" | "sdf"; readonly name: string;
  readonly body: Buffer; readonly intended: string; readonly digest: string }
export interface ImportedCohort { readonly project: Project; readonly inputs: readonly InputFixture[];
  readonly generator: { readonly sourceSha256: string; readonly manifestSha256: string; readonly library: string } }
interface GraphManifest { library: string; repeated: string; distinct: { smiles: string; canonical: string; heavy_atoms: number }[] }
export const digest = (body: string | Uint8Array) => createHash("sha256").update(body).digest("hex");
export const propertyPath = (project: Project) => `/api/v1/projects/${project.id}/ligand-properties`;
const execute = promisify(execFile);

/** Called only inside a selected test; --list never generates fixtures or opens a store. */
export async function workload(kind: CohortKind, count: number): Promise<Omit<ImportedCohort, "project">> {
  expect([100, 1000]).toContain(count);
  const generatorPath = resolve("tests/support/ligand_property_performance_qualification.py");
  const generated = await execute(resolve(".venv/bin/python"), ["-B", "-c",
    "import json; from tests.support.ligand_property_performance_qualification import fixture_manifest; print(json.dumps(fixture_manifest(),sort_keys=True))"],
  { cwd: process.cwd(), maxBuffer: 2 * 1024 * 1024 });
  const manifest = JSON.parse(generated.stdout) as GraphManifest;
  expect(manifest.distinct).toHaveLength(1000);
  expect(new Set(manifest.distinct.map(row => row.canonical)).size).toBe(1000);
  const sdfDirectory = resolve("tests/fixtures/ligand-properties-performance/editable");
  const frozenManifest = JSON.parse(await readFile(resolve(sdfDirectory, "manifest.json"), "utf8")) as {
    fixtures: { id: string; filename: string; sha256: string; bytes: number; intended_smiles: string }[] };
  const frozen = frozenManifest.fixtures.find(row => row.id === "paired-chromium-10")!;
  expect(frozen).toBeTruthy(); expect(frozen.filename).toBe("paired-chromium-10.sdf");
  const frozenBytes = await readFile(resolve(sdfDirectory, frozen.filename));
  expect(frozenBytes.byteLength).toBe(frozen.bytes); expect(digest(frozenBytes)).toBe(frozen.sha256);
  const inputs: InputFixture[] = [];
  for (let index = 0; index < count; index++) {
    let format: InputFixture["format"] = "smi", body: Buffer, intended: string;
    if (kind === "mixed" && index % 5 === 2) {
      format = "xyz"; intended = "two observed carbon atoms; connectivity not supplied";
      body = Buffer.from("2\nObserved-only pair\nC 0 0 0\nC 1.5 0 0\n");
    } else if (kind === "mixed" && index % 5 === 3) {
      format = "pdb"; intended = "two repeated one-carbon residue candidates; preserve actual designation";
      body = Buffer.from("HETATM    1  C1  LIG A   1       0.000   0.000   0.000  1.00 20.00           C  \nHETATM    2  C1  LIG B   2       5.000   0.000   0.000  1.00 20.00           C  \nEND\n");
    } else if (kind === "mixed" && index % 5 === 4) {
      format = "sdf"; intended = frozen.intended_smiles; body = frozenBytes;
    } else {
      intended = kind === "repeated" || (kind === "mixed" && index % 5 === 0)
        ? manifest.repeated : manifest.distinct[index].smiles;
      // Duplicate filenames and identical repeated bodies are intentional.
      body = Buffer.from(`${intended} capacity\n`);
    }
    inputs.push({ format, name: format === "sdf" ? frozen.filename : `capacity.${format}`, body,
      intended, digest: digest(body) });
  }
  return { inputs, generator: { sourceSha256: digest(await readFile(generatorPath)),
    manifestSha256: digest(generated.stdout), library: manifest.library } };
}

export async function importCohort(request: APIRequestContext, kind: CohortKind, count: number, info: TestInfo): Promise<ImportedCohort> {
  const fixtures = await workload(kind, count);
  const created = await request.post("/api/v1/projects", { data: { name: `Entry filter ${kind} ${count} ${info.project.name}` } });
  expect(created.ok(), await created.text()).toBe(true); let project = await created.json() as Project;
  for (let offset = 0; offset < count; offset += 50) {
    const form = new FormData(); form.set("expected_revision", String(project.revision)); form.set("generate_3d", "false");
    for (const input of fixtures.inputs.slice(offset, offset + 50)) {
      form.append("files", new Blob([new Uint8Array(input.body)]), input.name);
    }
    const response = await request.post(`/api/v1/projects/${project.id}/imports`, { multipart: form });
    expect(response.ok(), await response.text()).toBe(true);
    project = (await response.json() as { project: Project }).project;
  }
  expect(project.entries).toHaveLength(count);
  expect(new Set(project.entries.map(entry => entry.id)).size).toBe(count);
  for (const entry of project.entries) {
    expect(entry.current_artifact_id).toBeTruthy(); expect(entry.original_artifact_id).toBeTruthy();
    if (kind !== "mixed") expect(entry.ligand_designation.status).toBe("resolved");
  }
  const eligible = project.entries.filter(entry => entry.ligand_designation.status === "resolved");
  expect(eligible.length).toBeGreaterThan(0);
  expect(new Set(eligible.map(entry => entry.ligand_designation.instance_id)).size).toBe(eligible.length);
  // DTO entries are sorted by name/id, not upload order. Bind each actual
  // entry through its immutable downloaded original and compare whole SHA
  // multisets, retaining repeated identical filenames/bodies with multiplicity.
  const inputByDigest = new Map<string, InputFixture[]>();
  for (const input of fixtures.inputs) {
    const matches = inputByDigest.get(input.digest) ?? []; matches.push(input); inputByDigest.set(input.digest, matches);
  }
  const actualDigests: string[] = [], entryInputBindings = [];
  for (const entry of project.entries) {
    const original = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/original`);
    expect(original.ok()).toBe(true); const bytes = await original.body(), sha256 = digest(bytes);
    const matches = inputByDigest.get(sha256);
    expect(matches, "Every actual original must bind to a frozen requested input.").toBeTruthy();
    expect(matches!.every(input => input.body.equals(bytes))).toBe(true);
    actualDigests.push(sha256);
    entryInputBindings.push({ entryId: entry.id, originalArtifactId: entry.original_artifact_id,
      currentArtifactId: entry.current_artifact_id, originalSha256: sha256, originalBytes: bytes.byteLength,
      input: { format: matches![0].format, name: matches![0].name, intended: matches![0].intended },
      identicalRequestedInputMultiplicity: matches!.length });
  }
  expect(actualDigests.sort()).toEqual(fixtures.inputs.map(input => input.digest).sort());
  await writeFile(info.outputPath("import.json"), JSON.stringify({ kind, count, generator: fixtures.generator,
    inputs: fixtures.inputs.map(({ body, ...input }) => ({ ...input, bytes: body.byteLength })),
    entryInputBindings, project }, null, 2));
  return { ...fixtures, project };
}

export function source(entry: Entry): PropertySource {
  const designation = requireResolvedDesignation(entry);
  return { entry_id: entry.id, source_artifact_id: entry.current_artifact_id!,
    instance_id: designation.instance_id!, atom_ids: [...designation.atom_ids] };
}
export async function freshApplicationStore(request: APIRequestContext, info: TestInfo) {
  const response = await request.get("/api/v1/projects"); expect(response.ok()).toBe(true);
  expect(await response.json(), "Each exact workload and runner needs its own never-used store; do not clear an existing store.").toEqual([]);
  await writeFile(info.outputPath("store-precondition.json"), JSON.stringify({ dataDirectory: process.env.NEISTRA_E2E_DATA_DIR,
    exactTitle: info.title, runner: info.project.name, projects: [],
    limitation: "Public empty-project precondition supplements outer fresh-path/process/port/raw-retention proof; it does not prove filesystem freshness." }, null, 2));
}
export async function registry(request: APIRequestContext) {
  const response = await request.get("/api/v1/ligand-properties/registry"); expect(response.ok()).toBe(true);
  const value = await response.json() as DescriptorRegistry;
  expect(value.definitions).toHaveLength(14); return value;
}

export interface TrafficRecord { readonly method: string; readonly url: string; readonly requestBody: string | null;
  readonly requestAt: number; status?: number; responseAt?: number; responseBody?: string; responseBytes?: number; error?: string }
export function observe(page: Page) {
  const records: TrafficRecord[] = [], pending = new Set<Promise<void>>();
  const lookup = new Map<import("@playwright/test").Request, TrafficRecord>();
  page.on("request", request => {
    const url = new URL(request.url());
    if (!url.pathname.includes("/ligand-properties") && !/^\/api\/v1\/projects\/[^/]+$/.test(url.pathname)) return;
    const row: TrafficRecord = { method: request.method(), url: request.url(), requestBody: request.postData(), requestAt: performance.now() };
    records.push(row); lookup.set(request, row);
  });
  page.on("response", response => {
    const row = lookup.get(response.request()); if (!row) return;
    const task = (async () => {
      row.status = response.status(); row.responseAt = performance.now();
      try { const bytes = await response.body(); row.responseBytes = bytes.byteLength; row.responseBody = bytes.toString("utf8"); }
      catch (error) { row.error = String(error); }
    })();
    pending.add(task); void task.finally(() => pending.delete(task));
  });
  page.on("requestfailed", request => { const row = lookup.get(request); if (row) row.error = request.failure()?.errorText ?? "request failed"; });
  return { records, async drain() { while (pending.size) await Promise.all([...pending]); } };
}
export function demandRecords(records: readonly TrafficRecord[]) { return records.filter(row => row.method === "PUT" && row.url.includes("/consumers/")); }
export function allocationRecords(records: readonly TrafficRecord[]) { return records.filter(row => row.method === "POST" && new URL(row.url).pathname.endsWith("/consumers")); }
export function readRecords(records: readonly TrafficRecord[]) { return records.filter(row => new URL(row.url).pathname.endsWith("/ligand-properties/read")); }
export function assertProtocolBounds(records: readonly TrafficRecord[]) {
  const consumers = new Set<string>();
  for (const row of records) {
    const path = new URL(row.url).pathname, consumer = path.match(/\/consumers\/([^/]+)$/)?.[1];
    if (consumer) consumers.add(consumer);
    if (row.method !== "PUT" && !path.endsWith("/read")) continue;
    const body = JSON.parse(row.requestBody!) as { entries: PropertySource[]; descriptor_ids: string[]; active_entry_id?: string | null };
    expect(body.entries.length).toBeLessThanOrEqual(200); expect(body.descriptor_ids.length).toBeLessThanOrEqual(14);
    expect(body.entries.every(entry => entry.atom_ids.length <= 16_384)).toBe(true);
    expect(body.entries.reduce((sum, entry) => sum + entry.atom_ids.length, 0)).toBeLessThanOrEqual(65_536);
    if (row.method === "PUT") expect(body.active_entry_id).toBeNull();
  }
  expect(consumers.size, "One continuous acquisition episode rotates one bulk consumer; a confirmed idle release permits a later allocation.").toBeLessThanOrEqual(1);
  expect(allocationRecords(records).length).toBeLessThanOrEqual(1);
}

interface VisibleSample { readonly action: string; readonly trusted: boolean; readonly inputAt: number;
  readonly settledAt: number | null; readonly error: string | null; readonly snapshot: EntryFilterHarnessInspection | null }
interface QualificationPageState { sample: VisibleSample | null; readonly longTasks: { startTime: number; duration: number }[];
  readonly observer: PerformanceObserver | null }
declare global { interface Window { entryFilterQualification?: QualificationPageState } }
export async function mount(page: Page, options: EntryFilterHarnessOptions) {
  await page.goto("/entry-filter-test.html"); await page.waitForFunction(() => window.entryFilterAcquisitionTest !== undefined);
  await page.evaluate(async options => { await window.entryFilterAcquisitionTest!.mount("entry-filter-harness", options); }, options);
  await page.evaluate(() => {
    const tasks: { startTime: number; duration: number }[] = [];
    const observer = PerformanceObserver.supportedEntryTypes.includes("longtask") ? new PerformanceObserver(list => {
      for (const entry of list.getEntries()) tasks.push({ startTime: entry.startTime, duration: entry.duration });
    }) : null;
    observer?.observe({ entryTypes: ["longtask"] });
    window.entryFilterQualification = { sample: null, longTasks: tasks, observer };
    const start = document.createElement("button"); start.id = "qualification-start"; start.textContent = "Start acquisition sample";
    const result = document.createElement("output"); result.id = "qualification-result"; result.setAttribute("aria-live", "polite");
    document.body.prepend(start, result);
  });
}
export async function sample(page: Page, project: Project, action: "open" | "retry" | "expand", ids: readonly string[] = []) {
  await page.evaluate(({ projectId, rows, revision, action, ids }) => {
    const button = document.getElementById("qualification-start")!;
    button.onclick = event => {
      const inputAt = performance.now();
      const state = window.entryFilterQualification!, harness = window.entryFilterAcquisitionTest!.current!;
      const previousRevision = harness.inspect().matrixRevision;
      const result = document.getElementById("qualification-result")!;
      const sample = { action, trusted: event.isTrusted, inputAt, settledAt: null as number | null,
        error: null as string | null, snapshot: null as EntryFilterHarnessInspection | null };
      state.sample = sample; result.textContent = "Acquiring";
      let opened = action !== "open";
      if (action === "open") void harness.openProject(projectId).then(() => { opened = true; }, error => { sample.error = String(error); });
      else if (action === "retry") harness.retry(); else harness.setDependencies(ids);
      const frame = () => {
        if (state.sample !== sample) return;
        if (sample.error) { result.textContent = sample.error; return; }
        const current = harness.inspect();
        const visibleStatus = document.querySelector('[aria-label="Experimental entry property acquisition"] [role="status"]');
        if (opened && (action === "open" || current.matrixRevision !== previousRevision)
          && current.projectId === projectId && current.canonicalRevision === revision && current.rows === rows
          && !current.reading && current.unsettledRows === 0 && current.lease.state === "idle" && current.lease.mutation === null
          && visibleStatus?.textContent?.includes(`rows ${rows}; unsettled 0; lease idle`)) {
          sample.snapshot = current; result.textContent = `Settled ${rows} entries`;
          // The next frame follows the DOM update, without serializing selected rows in this clock.
          requestAnimationFrame(() => { sample.settledAt = performance.now(); });
        } else requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    };
  }, { projectId: project.id, rows: project.entries.length, revision: project.revision, action, ids: [...ids] });
  await page.getByRole("button", { name: "Start acquisition sample", exact: true }).click();
  await page.waitForFunction(() => window.entryFilterQualification?.sample?.settledAt !== null
    && window.entryFilterQualification?.sample?.settledAt !== undefined || !!window.entryFilterQualification?.sample?.error,
  undefined, { timeout: 180_000 });
  const measured = await page.evaluate(() => window.entryFilterQualification!.sample!);
  expect(measured.trusted).toBe(true); expect(measured.error).toBeNull(); expect(measured.settledAt).not.toBeNull();
  expect(measured.settledAt!).toBeGreaterThanOrEqual(measured.inputAt);
  await expect(page.locator("#qualification-result")).toHaveText(`Settled ${project.entries.length} entries`);
  return { ...measured, durationMs: measured.settledAt! - measured.inputAt,
    clockScope: "Trusted probe action through frame-visible settled summary; selected-row/API verification occurs afterward. This is not App entry-list latency." };
}
export const inspect = (page: Page, ids: string[] = []) => page.evaluate(selected => window.entryFilterAcquisitionTest!.current!.inspect(selected), ids);
/** Full cohort verification is deliberately outside the measured callback, in <=16-row observations. */
export async function verifyRows(page: Page, request: APIRequestContext, project: Project, descriptorIds: readonly string[]) {
  const observed: EntryFilterHarnessInspection["selected"][number][] = [];
  for (let offset = 0; offset < project.entries.length; offset += 16) {
    observed.push(...(await inspect(page, project.entries.slice(offset, offset + 16).map(entry => entry.id))).selected);
  }
  expect(observed).toHaveLength(project.entries.length);
  const eligible = project.entries.filter(entry => entry.ligand_designation.status === "resolved"), reports: PropertyAggregate[] = [];
  for (let offset = 0; offset < eligible.length; offset += 16) {
    const expected = eligible.slice(offset, offset + 16).map(source);
    const response = await request.post(`${propertyPath(project)}/read`, { data: { entries: expected, descriptor_ids: descriptorIds } });
    expect(response.ok(), await response.text()).toBe(true); const aggregate = await response.json() as PropertyAggregate;
    expect(aggregate.project_id).toBe(project.id); expect(aggregate.entries.map(row => row.source)).toEqual(expected);
    reports.push(aggregate);
  }
  assertAcquisitionRows(project, descriptorIds, observed, reports);
  return { observed, reports };
}
export async function retirement(page: Page, info: TestInfo, label: string): Promise<HarnessRetirement | null> {
  const result = await page.evaluate(async () => {
    if (window.entryFilterQualification) {
      window.entryFilterQualification.observer?.disconnect();
      window.entryFilterQualification.sample = null; // Retire this sample's animation-frame callback.
    }
    return await window.entryFilterAcquisitionTest?.current?.dispose() ?? null;
  });
  await writeFile(info.outputPath(`${label}-retirement.json`), JSON.stringify(result, null, 2));
  if (result) expect(result.status, "Unproved retirement retains context; do not treat a timeout as server expiry.").toBe("confirmed");
  return result;
}
