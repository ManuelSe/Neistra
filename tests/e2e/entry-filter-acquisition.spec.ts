import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import type { Project } from "../../apps/web/src/api/types";
import type { PropertyAggregate } from "../../apps/web/src/ligandProperties/types";
import type { EntryFilterHarnessInspection, EntryFilterHarnessOptions } from "../../apps/web/src/test/entryFilterAcquisitionHarness";
import { assertStoppedCurrentRows } from "../qualification/entry-filters/rowOracle";

// Functional protocol smoke only. These experimental values are not a measured
// admission/polling policy or the separate mandatory cold/held-PUT qualification.
const experimental = { maxEntries: 2, maxAtoms: 256, pollMs: 100, releaseRetryMs: 100, disposeTimeoutMs: 5000 };
const descriptorIds = ["heavy_atom_count", "molecular_weight"];
const hash = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve };
}
async function importedPair(request: APIRequestContext, name: string) {
  const directory = resolve("tests/fixtures/ligand-properties-performance/editable");
  const manifestBytes = await readFile(resolve(directory, "manifest.json"));
  const manifest = JSON.parse(manifestBytes.toString("utf8")) as { fixtures: {
    id: string; filename: string; intended_smiles: string; sha256: string; bytes: number }[] };
  const inputs = [];
  for (const id of ["paired-chromium-10", "paired-chromium-14"]) {
    const source = manifest.fixtures.find(row => row.id === id)!;
    expect(source).toBeTruthy(); expect(source.filename).toBe(`${id}.sdf`);
    const bytes = await readFile(resolve(directory, source.filename));
    expect(bytes.length).toBe(source.bytes); expect(hash(bytes)).toBe(source.sha256);
    inputs.push({ source: { id: source.id, filename: source.filename, intended_smiles: source.intended_smiles,
      sha256: source.sha256, bytes: source.bytes }, bytes });
  }
  const created = await request.post("/api/v1/projects", { data: { name } }); expect(created.ok()).toBe(true);
  const initial = await created.json() as Project;
  const form = new FormData(); form.set("expected_revision", String(initial.revision)); form.set("generate_3d", "false");
  for (const input of inputs) form.append("files", new Blob([new Uint8Array(input.bytes)], { type: "chemical/x-mdl-sdfile" }), input.source.filename);
  const imported = await request.post(`/api/v1/projects/${initial.id}/imports`, { multipart: form });
  expect(imported.ok(), await imported.text()).toBe(true);
  const project = (await imported.json() as { project: Project }).project;
  expect(project.entries).toHaveLength(2);
  for (const [index, entry] of project.entries.entries()) {
    expect(entry.ligand_designation.status).toBe("resolved"); expect(entry.ligand_designation.atom_ids.length).toBeGreaterThan(0);
    expect(entry.current_artifact_id).toBeTruthy(); expect(entry.original_artifact_id).toBeTruthy();
    const original = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/original`);
    expect(original.ok()).toBe(true); expect(hash(await original.body())).toBe(inputs[index].source.sha256);
  }
  return { project, inputProof: { manifestSha256: hash(manifestBytes), fixtures: inputs.map(input => input.source) } };
}
function observe(page: Page) {
  const traffic: { method: string; path: string; entryIds: string[]; artifactIds: string[]; sequence: number | null }[] = [];
  page.on("request", outgoing => {
    const url = new URL(outgoing.url()), path = url.pathname;
    if (!path.includes("/ligand-properties/")) return;
    const body = outgoing.postDataJSON() as { entries?: { entry_id: string; source_artifact_id: string }[]; sequence?: number } | null;
    traffic.push({ method: outgoing.method(), path, entryIds: body?.entries?.map(row => row.entry_id) ?? [],
      artifactIds: body?.entries?.map(row => row.source_artifact_id) ?? [],
      sequence: body?.sequence ?? (url.searchParams.has("sequence") ? Number(url.searchParams.get("sequence")) : null) });
  });
  return traffic;
}
async function mounted(page: Page, project: Project, open = true) {
  await page.goto("/entry-filter-test.html");
  await page.waitForFunction(() => window.entryFilterAcquisitionTest !== undefined);
  const options: EntryFilterHarnessOptions = { experimental, descriptorIds, selectedIds: project.entries.map(entry => entry.id) };
  await page.evaluate(async ({ options, id, open }) => {
    await window.entryFilterAcquisitionTest!.mount("entry-filter-harness", options);
    if (open) await window.entryFilterAcquisitionTest!.current!.openProject(id);
  }, { options, id: project.id, open });
}
const inspect = (page: Page, ids: string[] = []) => page.evaluate(selected => window.entryFilterAcquisitionTest!.current!.inspect(selected), ids);
async function ready(page: Page, project: Project): Promise<EntryFilterHarnessInspection> {
  const ids = project.entries.map(entry => entry.id);
  await expect.poll(async () => {
    const snapshot = await inspect(page, ids);
    return snapshot.selected.every(row => row.state === "current" && row.values.length === 2 && row.values.every(value => value.state === "ready"));
  }, { timeout: 45_000 }).toBe(true);
  return inspect(page, ids);
}
async function settled(page: Page) {
  await expect.poll(async () => {
    const snapshot = await inspect(page);
    return !snapshot.reading && snapshot.unsettledRows === 0 && snapshot.lease.state === "idle" && snapshot.lease.mutation === null;
  }, { timeout: 15_000 }).toBe(true);
}
async function retire(page: Page, info: TestInfo) {
  const result = await page.evaluate(async () => window.entryFilterAcquisitionTest?.current?.dispose() ?? null);
  await writeFile(info.outputPath("retirement.json"), JSON.stringify(result, null, 2));
  if (result) expect(result.status, "An unproved retirement retains context and fails this ordinary smoke cleanup.").toBe("confirmed");
}
async function actualRead(request: APIRequestContext, project: Project) {
  const body = { descriptor_ids: descriptorIds, entries: project.entries.map(entry => ({ entry_id: entry.id,
    source_artifact_id: entry.current_artifact_id!, instance_id: entry.ligand_designation.instance_id!, atom_ids: entry.ligand_designation.atom_ids })) };
  const response = await request.post(`/api/v1/projects/${project.id}/ligand-properties/read`, { data: body });
  expect(response.ok()).toBe(true); const result = await response.json() as PropertyAggregate;
  expect(result.project_id).toBe(project.id); expect(result.entries).toHaveLength(2);
  for (const row of result.entries) { expect(row.status).toBe("ready"); expect(row.report?.input_hash).toMatch(/^[a-f0-9]{64}$/); }
  expect(new Set(result.entries.map(row => row.report!.input_hash)).size).toBe(2);
  return result;
}
async function translate(request: APIRequestContext, project: Project): Promise<Project> {
  const entry = project.entries[0];
  const response = await request.post(`/api/v1/projects/${project.id}/entries/${entry.id}/transform`, { data: {
    expected_revision: project.revision, entry_id: entry.id, scope: "structure",
    selection: { schema_version: 1, atoms: [], granularity: "atom", source: "inspector" },
    translation: [1, 0, 0], rotation_degrees: [0, 0, 0], pivot_mode: "structure_centroid", pivot: null,
  } });
  expect(response.ok(), await response.text()).toBe(true); return response.json() as Promise<Project>;
}

test("automatically acquires two real inputs through remount, source edit, Undo and Stop/Retry", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const fixture = await importedPair(request, `Entry acquisition protocol ${Date.now()}`), traffic = observe(page);
  let project = fixture.project;
  try {
    await mounted(page, project);
    const initial = await ready(page, project); await settled(page);
    expect(initial.selected.map(row => row.values.find(value => value.descriptorId === "heavy_atom_count")!.value)).toEqual([10, 14]);
    const verification = await actualRead(request, project);
    const automatic = { reads: traffic.filter(row => row.path.endsWith("/read")).length,
      allocations: traffic.filter(row => row.method === "POST" && row.path.endsWith("/consumers")).length,
      demands: traffic.filter(row => row.method === "PUT").length };
    expect(automatic.reads).toBeGreaterThan(0);
    const mode = automatic.demands ? "observed automatic demand" : "actual warm READ reuse";
    if (automatic.demands) expect(automatic.allocations).toBeGreaterThan(0); else expect(automatic.allocations).toBe(0);
    const beforeRemount = traffic.length;
    await page.evaluate(() => {
      const harness = window.entryFilterAcquisitionTest!.current!;
      harness.remountPresenter(); harness.setDependencies(["molecular_weight", "heavy_atom_count"]);
    });
    await expect.poll(async () => (await inspect(page)).presenterGeneration).toBe(initial.presenterGeneration + 1);
    expect((await ready(page, project)).selected).toEqual(initial.selected); expect(traffic.length).toBe(beforeRemount);

    const editTicket = await page.evaluateHandle(() => window.entryFilterAcquisitionTest!.current!.captureVisit());
    const moved = await translate(request, project);
    expect(moved.revision).toBeGreaterThan(project.revision);
    expect(moved.entries[0].current_artifact_id).not.toBe(project.entries[0].current_artifact_id);
    expect(moved.entries[0].original_artifact_id).toBe(project.entries[0].original_artifact_id);
    await editTicket.evaluate((ticket, dto) => window.entryFilterAcquisitionTest!.current!.publishProject(ticket, dto), moved);
    await editTicket.dispose();
    await ready(page, moved); await settled(page);
    expect(traffic.some(row => row.path.endsWith("/read") && row.artifactIds.includes(moved.entries[0].current_artifact_id!))).toBe(true);
    const oldSourceReads = traffic.filter(row => row.path.endsWith("/read") && row.artifactIds.includes(project.entries[0].current_artifact_id!)).length;

    const undoTicket = await page.evaluateHandle(() => window.entryFilterAcquisitionTest!.current!.captureVisit());
    const undoResponse = await request.post(`/api/v1/projects/${project.id}/history/undo`, { data: { expected_revision: moved.revision } });
    expect(undoResponse.ok()).toBe(true); const undone = await undoResponse.json() as Project;
    expect(undone.revision).toBeGreaterThan(moved.revision); expect(undone.entries[0].current_artifact_id).toBe(project.entries[0].current_artifact_id);
    await undoTicket.evaluate((ticket, dto) => window.entryFilterAcquisitionTest!.current!.publishProject(ticket, dto), undone);
    await undoTicket.dispose(); project = undone;
    await ready(page, project); await settled(page);
    expect(traffic.filter(row => row.path.endsWith("/read") && row.artifactIds.includes(project.entries[0].current_artifact_id!)).length).toBeGreaterThan(oldSourceReads);

    const beforeStop = (await ready(page, project)).selected;
    expect(beforeStop).toEqual(initial.selected);
    const readsBeforeRetry = traffic.filter(row => row.path.endsWith("/read")).length;
    await page.evaluate(() => window.entryFilterAcquisitionTest!.current!.stop());
    const afterStop = (await ready(page, project)).selected;
    assertStoppedCurrentRows(project.entries.map(entry => entry.id), descriptorIds, beforeStop, afterStop);
    await page.evaluate(() => window.entryFilterAcquisitionTest!.current!.retry());
    const afterRetry = (await ready(page, project)).selected;
    expect(afterRetry).toEqual(beforeStop); await settled(page);
    expect(traffic.filter(row => row.path.endsWith("/read")).length).toBeGreaterThan(readsBeforeRetry);
    const actual = await (await request.get(`/api/v1/projects/${project.id}`)).json() as Project;
    expect(actual.revision).toBe(project.revision);
    await writeFile(info.outputPath("protocol.json"), JSON.stringify({ scope: "Two-entry functional smoke; no cold/held-PUT capacity claim",
      experimental, mode, inputProof: fixture.inputProof, verification, initialProject: fixture.project, moved, undone,
      beforeStop, afterStop, afterRetry, traffic }, null, 2));
  } finally { await retire(page, info); }
});

test("preserves actual newer and equal-later project publications while genuine GET responses are held", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const fixture = await importedPair(request, `Entry publication protocol ${Date.now()}`), project = fixture.project;
  const first = { release: deferred<void>(), fetched: deferred<Project>(), completed: deferred<void>() };
  const second = { release: deferred<void>(), fetched: deferred<Project>(), completed: deferred<void>() };
  let hold: typeof first | null = first;
  await page.route(url => url.pathname === `/api/v1/projects/${project.id}`, async route => {
    if (!hold || route.request().method() !== "GET") { await route.continue(); return; }
    const captured = hold; hold = null;
    try {
      const actual = await route.fetch(); expect(actual.ok()).toBe(true);
      captured.fetched.resolve(await actual.json() as Project); await captured.release.promise; await route.fulfill({ response: actual });
    } finally { captured.completed.resolve(); }
  });
  try {
    await mounted(page, project, false);
    const opening = await page.evaluateHandle(id => ({ completion: window.entryFilterAcquisitionTest!.current!.openProject(id)
      .then(value => ({ ok: true, value }), (error: Error) => ({ ok: false, name: error.name })) }), project.id);
    const oldGet = await first.fetched.promise;
    const equalTicket = await page.evaluateHandle(() => window.entryFilterAcquisitionTest!.current!.captureVisit());
    const equalActual = await (await request.get(`/api/v1/projects/${project.id}`)).json() as Project;
    await equalTicket.evaluate((ticket, dto) => window.entryFilterAcquisitionTest!.current!.publishProject(ticket, dto), equalActual);
    await equalTicket.dispose();
    first.release.resolve(); await first.completed.promise;
    expect(await opening.evaluate(async operation => operation.completion)).toMatchObject({ ok: true, value: { status: "retained_equal" } });
    await opening.dispose(); expect((await inspect(page)).canonicalRevision).toBe(equalActual.revision);

    hold = second;
    const laterOpening = await page.evaluateHandle(id => ({ completion: window.entryFilterAcquisitionTest!.current!.openProject(id)
      .then(value => ({ ok: true, value }), (error: Error) => ({ ok: false, name: error.name })) }), project.id);
    const olderGet = await second.fetched.promise;
    // Both raw GET/acknowledgement records are actual public responses.
    const mutationTicket = await page.evaluateHandle(() => window.entryFilterAcquisitionTest!.current!.captureVisit());
    const entry = project.entries[0];
    const mutation = await request.patch(`/api/v1/projects/${project.id}/entries/${entry.id}`, { data: {
      expected_revision: equalActual.revision, name: "Published protocol entry", description: entry.description, user_metadata: entry.user_metadata,
    } });
    expect(mutation.ok()).toBe(true); const changed = await mutation.json() as Project;
    await mutationTicket.evaluate((ticket, dto) => window.entryFilterAcquisitionTest!.current!.publishProject(ticket, dto), changed);
    await mutationTicket.dispose(); expect(changed.revision).toBeGreaterThan(oldGet.revision);
    second.release.resolve(); await second.completed.promise;
    expect(await laterOpening.evaluate(async operation => operation.completion)).toMatchObject({ ok: true, value: { status: "retained_newer" } });
    await laterOpening.dispose(); expect((await inspect(page)).canonicalRevision).toBe(changed.revision);
    await ready(page, changed);
    await writeFile(info.outputPath("publication-records.json"), JSON.stringify({ inputProof: fixture.inputProof, oldGet, equalActual, olderGet, changed }, null, 2));
  } finally { first.release.resolve(); second.release.resolve(); await retire(page, info); }
});

test("retires original mutation and Undo tickets across real project ABA without retrying acknowledgements", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const fixture = await importedPair(request, `Entry stale acknowledgement ${Date.now()}`), project = fixture.project;
  const otherResponse = await request.post("/api/v1/projects", { data: { name: "Entry protocol alternate" } });
  expect(otherResponse.ok()).toBe(true); const other = await otherResponse.json() as Project;
  try {
    await mounted(page, project); await ready(page, project);
    const ticket = await page.evaluateHandle(() => window.entryFilterAcquisitionTest!.current!.captureVisit());
    const moved = await translate(request, project);
    await page.evaluate(async ({ a, b }) => {
      const harness = window.entryFilterAcquisitionTest!.current!;
      await Promise.allSettled([harness.openProject(b), harness.openProject(a)]);
    }, { a: project.id, b: other.id });
    const staleMutation = await ticket.evaluate((captured, dto) => {
      const harness = window.entryFilterAcquisitionTest!.current!;
      try { harness.publishProject(captured, dto); return { name: "published", attempt: harness.inspect().lastPublicationAttempt }; }
      catch (error) { return { name: (error as Error).name, attempt: harness.inspect().lastPublicationAttempt }; }
    }, moved);
    await ticket.dispose(); expect(staleMutation).toEqual({ name: "AbortError", attempt: { outcome: "retired",
      suppliedProjectId: moved.id, suppliedRevision: moved.revision, capturedProjectId: project.id,
      canonicalRevision: null, reason: "retired_authority" } });
    expect((await inspect(page)).canonicalRevision).toBe(moved.revision);

    const undoTicket = await page.evaluateHandle(() => window.entryFilterAcquisitionTest!.current!.captureVisit());
    const response = await request.post(`/api/v1/projects/${project.id}/history/undo`, { data: { expected_revision: moved.revision } });
    expect(response.ok()).toBe(true); const undone = await response.json() as Project;
    expect(undone.revision).toBeGreaterThan(moved.revision);
    await page.evaluate(async ({ a, b }) => {
      const harness = window.entryFilterAcquisitionTest!.current!;
      await Promise.allSettled([harness.openProject(b), harness.openProject(a)]);
    }, { a: project.id, b: other.id });
    const staleUndo = await undoTicket.evaluate((captured, dto) => {
      const harness = window.entryFilterAcquisitionTest!.current!;
      try { harness.publishProject(captured, dto); return { name: "published", attempt: harness.inspect().lastPublicationAttempt }; }
      catch (error) { return { name: (error as Error).name, attempt: harness.inspect().lastPublicationAttempt }; }
    }, undone);
    await undoTicket.dispose(); expect(staleUndo).toEqual({ name: "AbortError", attempt: { outcome: "retired",
      suppliedProjectId: undone.id, suppliedRevision: undone.revision, capturedProjectId: project.id,
      canonicalRevision: null, reason: "retired_authority" } });
    await ready(page, undone); expect((await inspect(page)).canonicalRevision).toBe(undone.revision);
    await writeFile(info.outputPath("retired-acknowledgements.json"), JSON.stringify({ moved, undone, staleMutation, staleUndo,
      note: "Full moved/undone bodies are actual public responses retained externally. Scalar attempt diagnostics only describe retired publication authority; neither acknowledgement was published or retried after its original visit retired." }, null, 2));
  } finally { await retire(page, info); }
});
