import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, type APIRequestContext, type Page, type Route, type TestInfo } from "@playwright/test";
import type { Entry, NormalizedStructure, Project, SelectionEditResult } from "../../../apps/web/src/api/types";
import { capturePropertyBasis, qualifyPropertyAggregate } from "../../../apps/web/src/ligandProperties/qualification";
import type { DescriptorRegistry, PropertyAggregate, PropertyDemand, PropertyPreferences } from "../../../apps/web/src/ligandProperties/types";
import type { EntryFilterAcquisitionHarness, ExperimentalEntryFilterPolicy, ProjectPublicationTicket } from "../../../apps/web/src/test/entryFilterAcquisitionHarness";
import { allocationRecords, assertProtocolBounds, demandRecords, digest, inspect, observe, readRecords, retirement, source, verifyRows, type TrafficRecord } from "./workloads";

import { assertCanonicalProjectUnchanged, type CanonicalProjectCheckpoint } from "./projectCheckpoint";

export const descriptorIds = ["heavy_atom_count", "tpsa"];
export function experimentalPolicy(): ExperimentalEntryFilterPolicy {
  const raw = process.env.NEISTRA_ENTRY_FILTER_EXPERIMENTAL_POLICY;
  expect(raw, "An explicit experimental policy is required; this family chooses no defaults.").toBeTruthy();
  const value = JSON.parse(raw!) as ExperimentalEntryFilterPolicy;
  expect(Object.keys(value).sort()).toEqual(["disposeTimeoutMs", "maxAtoms", "maxEntries", "pollMs", "releaseRetryMs"]);
  for (const number of Object.values(value)) expect(Number.isSafeInteger(number) && number > 0).toBe(true);
  expect(value.maxEntries).toBeLessThanOrEqual(200); expect(value.maxAtoms).toBeLessThanOrEqual(65_536);
  return value;
}

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  void promise.catch(() => undefined);
  return { promise, resolve, reject };
}
export async function within<T>(promise: Promise<T>, label: string, milliseconds = 45_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => { reject(new Error(`Bounded lifecycle observation timed out: ${label}`)); }, milliseconds);
    })]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}
export interface GateObservation {
  readonly method: string;
  readonly url: string;
  readonly requestBody: string | null;
  readonly selectedAt: number;
  readonly phase: "before" | "after" | "abort-after";
  status?: number;
  responseBody?: string;
  acceptedAt?: number;
  deliveryStartedAt?: number;
  deliveredAt?: number;
  intentionallyAborted?: boolean;
  retiredRequestFailure?: string;
}
export interface RequestGate {
  readonly blocked: Promise<GateObservation>;
  readonly done: Promise<GateObservation>;
  release(): void;
  finish(): Promise<void>;
  isHeld(): boolean;
}

/** Select an actual request once. All successful bodies come from route.fetch.
 * A before gate proves only that the fixture has not forwarded this request. */
export async function gateRequest(page: Page, project: Project, options: {
  readonly method: "POST" | "PUT" | "DELETE";
  readonly resource: "read" | "allocate" | "consumer";
  readonly phase: GateObservation["phase"];
  readonly select?: (request: { url: string; body: string | null }) => boolean;
  readonly accepted?: (observation: GateObservation) => void;
  readonly allowRetiredReadAbort?: () => boolean;
}): Promise<RequestGate> {
  const prefix = `/api/v1/projects/${project.id}/ligand-properties`;
  const blocked = deferred<GateObservation>(), done = deferred<GateObservation>(), permission = deferred<void>();
  const errors: unknown[] = [];
  let selected = false, permitted = false;
  const handler = async (route: Route) => {
    const request = route.request(), url = new URL(request.url());
    const resource = options.resource === "read" ? url.pathname === `${prefix}/read`
      : options.resource === "allocate" ? url.pathname === `${prefix}/consumers` : url.pathname.startsWith(`${prefix}/consumers/`);
    if (!resource || request.method() !== options.method || selected || permitted) {
      await route.fallback(); return;
    }
    try {
      if (options.select && !options.select({ url: request.url(), body: request.postData() })) { await route.fallback(); return; }
      selected = true;
      const record: GateObservation = { method: request.method(), url: request.url(), requestBody: request.postData(),
        selectedAt: performance.now(), phase: options.phase };
      if (options.phase === "before") { blocked.resolve(record); await permission.promise; }
      const actual = await route.fetch();
      record.status = actual.status(); record.responseBody = await actual.text(); record.acceptedAt = performance.now();
      expect(actual.ok(), "Keep the genuine unsuccessful response as failure evidence.").toBe(true);
      options.accepted?.(record);
      if (options.phase === "abort-after") {
        blocked.resolve(record); record.intentionallyAborted = true; await route.abort("failed");
      } else {
        if (options.phase === "after") { blocked.resolve(record); await permission.promise; }
        record.deliveryStartedAt = performance.now();
        try { await route.fulfill({ response: actual }); record.deliveredAt = performance.now(); }
        catch (error) {
          if (!options.allowRetiredReadAbort?.()) throw error;
          const failure = request.failure() ?? (await page.waitForEvent("requestfailed", {
            predicate: failed => failed === request, timeout: 5000,
          })).failure();
          if (!failure) throw error;
          record.retiredRequestFailure = failure.errorText;
        }
      }
      done.resolve(record);
    } catch (error) {
      selected = true;
      errors.push(error); blocked.reject(error); done.reject(error);
      try { await route.abort("failed"); } catch (abortError) { errors.push(abortError); }
    }
  };
  await page.route(url => url.pathname.startsWith(prefix), handler);
  return { blocked: blocked.promise, done: done.promise,
    release() { permitted = true; permission.resolve(); },
    isHeld: () => selected && !permitted && options.phase !== "abort-after",
    async finish() {
      permitted = true; permission.resolve();
      if (selected) {
        try { await within(done.promise, "request gate completion"); }
        catch (error) { if (!errors.includes(error)) errors.push(error); }
      }
      if (errors.length) throw new AggregateError(errors, "Lifecycle request gate failed.");
    } };
}

declare global { interface Window {
  entryFilterLifecycleRuntime?: EntryFilterAcquisitionHarness;
  entryFilterLifecycleTicket?: ProjectPublicationTicket;
} }
export async function rememberRuntime(page: Page, captureTicket = false) {
  await page.evaluate(capture => {
    const current = window.entryFilterAcquisitionTest!.current!;
    window.entryFilterLifecycleRuntime = current;
    if (capture) window.entryFilterLifecycleTicket = current.captureVisit();
  }, captureTicket);
}
export const sameRuntime = (page: Page) => page.evaluate(() => window.entryFilterAcquisitionTest!.current === window.entryFilterLifecycleRuntime);
export const open = (page: Page, id: string) => within(page.evaluate(projectId => window.entryFilterAcquisitionTest!.current!.openProject(projectId), id), "project publication");
export const action = (page: Page, name: "stop" | "retry" | "activate" | "deactivate") => page.evaluate(name => {
  window.entryFilterAcquisitionTest!.current![name]();
}, name);

export async function waitSettled(page: Page, project: Project) {
  await expect.poll(async () => {
    const state = await inspect(page);
    return state.projectId === project.id && state.canonicalRevision === project.revision && state.rows === project.entries.length
      && !state.reading && state.unsettledRows === 0 && state.lease.state === "idle" && state.lease.mutation === null;
  }, { timeout: 180_000 }).toBe(true);
  return inspect(page);
}
export async function noReplacement(page: Page, traffic: ReturnType<typeof observe>, allocationCount: number,
  demandCount: number, policy: ExperimentalEntryFilterPolicy) {
  const duration = 2 * policy.pollMs + 100;
  expect(duration).toBeLessThanOrEqual(30_000);
  await traffic.drain(); await page.waitForTimeout(duration); await traffic.drain();
  expect(allocationRecords(traffic.records)).toHaveLength(allocationCount);
  expect(demandRecords(traffic.records)).toHaveLength(demandCount);
  return { observedMs: duration, snapshot: await inspect(page), recordCount: traffic.records.length,
    limitation: "Finite no-replacement observation, not expiry or permanent inactivity proof. READ-only inspection is allowed." };
}
export function releaseSequence(record: GateObservation) {
  const url = new URL(record.url), values = url.searchParams.getAll("sequence");
  expect(values).toHaveLength(1); expect(values[0]).toMatch(/^[1-9]\d*$/);
  const value = Number(values[0]); expect(Number.isSafeInteger(value)).toBe(true); return value;
}
export function exactRelease(record: GateObservation) {
  const sequence = releaseSequence(record), id = new URL(record.url).pathname.split("/").at(-1)!;
  expect(record.status).toBe(200); expect(record.responseBody).toBeTruthy();
  expect(JSON.parse(record.responseBody!)).toEqual({ consumer_id: id, sequence, released: true });
  return { consumerId: id, sequence, record };
}
export function assertReadFirst(records: readonly TrafficRecord[], project: Project, deliveryStart: number) {
  const nextAllocation = allocationRecords(records).find(row => row.requestAt >= deliveryStart);
  const reads = readRecords(records).filter(row => row.requestAt >= deliveryStart && (!nextAllocation || row.requestAt < nextAllocation.requestAt)
    && new URL(row.url).pathname === `/api/v1/projects/${project.id}/ligand-properties/read`);
  expect(reads.length, "A fresh READ after the exact ACK delivery-start fence precedes optional replacement allocation.").toBeGreaterThan(0);
  return { reads, nextAllocation: nextAllocation ?? null,
    fence: "Node delivery-start lower bound, not the browser's unobservable metadata-validation instant." };
}

/** One allocation per proven ownership episode; all issued PUTs need a matching
 * safe higher DELETE acknowledgement. A failed first DELETE is not an ACK. */
export function confirmKnownOwners(records: readonly TrafficRecord[]) {
  const owners = allocationRecords(records).map(row => {
    expect(row.status).toBe(200); expect(row.responseBody).toBeTruthy();
    const body = JSON.parse(row.responseBody!) as PropertyAggregate;
    expect(body.consumer_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(body.project_id).toBe(new URL(row.url).pathname.match(/\/projects\/([^/]+)\//)?.[1]);
    expect(body.sequence).toBe(0); expect(body.entries).toEqual([]);
    const id = body.consumer_id!, path = `/api/v1/projects/${body.project_id}/ligand-properties/consumers/${id}`;
    const owned = records.filter(record => new URL(record.url).pathname === path);
    const puts = owned.filter(record => record.method === "PUT");
    const maximumPut = Math.max(0, ...puts.map(record => {
      const sequence = (JSON.parse(record.requestBody!) as PropertyDemand).sequence;
      expect(Number.isSafeInteger(sequence) && sequence > 0).toBe(true); return sequence;
    }));
    const acknowledged = owned.filter(record => record.method === "DELETE" && record.status === 200 && record.responseBody).find(record => {
      const fields = new URL(record.url).searchParams.getAll("sequence");
      if (fields.length !== 1 || !/^[1-9]\d*$/.test(fields[0])) return false;
      const sequence = Number(fields[0]), value = JSON.parse(record.responseBody!) as { consumer_id?: unknown; sequence?: unknown; released?: unknown };
      return Number.isSafeInteger(sequence) && sequence > maximumPut && value.consumer_id === id
        && value.sequence === sequence && typeof value.sequence === "number" && Number.isSafeInteger(value.sequence) && value.released === true;
    });
    expect(acknowledged, `No exact safe retirement for observed owner ${id}`).toBeDefined();
    assertProtocolBounds([row, ...owned, ...readRecords(records)]);
    return { consumerId: id, maximumIssuedPut: maximumPut, acknowledgement: acknowledged };
  });
  expect(new Set(owners.map(owner => owner.consumerId)).size).toBe(owners.length);
  const issuedIds = new Set(owners.map(owner => owner.consumerId));
  for (const row of records) {
    if (row.method !== "PUT" && row.method !== "DELETE") continue;
    const id = new URL(row.url).pathname.match(/\/ligand-properties\/consumers\/([^/]+)$/)?.[1];
    if (id) expect(issuedIds.has(id), "Every observed mutation needs its own actual issued allocation.").toBe(true);
  }
  return owners;
}

export async function emptyPreferences(request: APIRequestContext) {
  const path = "/api/v1/workspace/ligand-property-preferences";
  const response = await request.get(path); expect(response.ok()).toBe(true);
  const original = await response.json() as PropertyPreferences;
  const hidden = await request.put(path, { data: { expected_revision: original.revision, enabled_categories: [] } });
  expect(hidden.ok(), await hidden.text()).toBe(true); const changed = await hidden.json() as PropertyPreferences;
  return { original, changed, async restore() {
    const currentResponse = await request.get(path); expect(currentResponse.ok()).toBe(true);
    const current = await currentResponse.json() as PropertyPreferences;
    const restored = await request.put(path, { data: { expected_revision: current.revision, enabled_categories: original.enabled_categories } });
    expect(restored.ok(), await restored.text()).toBe(true); return restored.json() as Promise<PropertyPreferences>;
  } };
}

export async function finishCase(page: Page, request: APIRequestContext, info: TestInfo, project: Project | undefined, checkpoint: CanonicalProjectCheckpoint | undefined,
  traffic: ReturnType<typeof observe>, gates: readonly RequestGate[], evidence: Record<string, unknown>, failures: unknown[],
  preferences?: Awaited<ReturnType<typeof emptyPreferences>>,
  finalOwnershipCheck: (records: readonly TrafficRecord[]) => unknown = confirmKnownOwners) {
  // Release all gates before awaiting any callback, including gates not reached.
  gates.forEach(gate => gate.release());
  for (const gate of gates) { try { await gate.finish(); } catch (error) { failures.push(error); } }
  try { evidence.retirement = await retirement(page, info, "controller-lifecycle-final"); } catch (error) { failures.push(error); }
  try { await traffic.drain(); } catch (error) { failures.push(error); }
  if (preferences) { try { evidence.restoredPreferences = await preferences.restore(); } catch (error) { failures.push(error); } }
  if (project) {
    try {
      const actual = await request.get(`/api/v1/projects/${project.id}`), body = await actual.body();
      await writeFile(info.outputPath("final-project.http-body"), body); expect(actual.ok()).toBe(true);
      const finalProject = JSON.parse(body.toString("utf8")) as Project; evidence.canonicalPreservationAfter = finalProject;
      assertCanonicalProjectUnchanged(checkpoint, finalProject);
    } catch (error) { failures.push(error); }
  }
  try { await traffic.drain(); evidence.finalObservedOwners = finalOwnershipCheck(traffic.records); }
  catch (error) { failures.push(error); }
  evidence.traffic = traffic.records; evidence.trafficSha256 = digest(JSON.stringify(traffic.records));
  evidence.failures = failures.map(error => error instanceof Error ? `${error.name}: ${error.message}` : String(error));
  evidence.scope = "Actual retained-controller component lifecycle; no latency, admission-policy, App integration or scientific-limit claim.";
  evidence.finalCertification = "PENDING: outer process/port closure, exact raw retention and source/job/resource joins remain required. Native success is not final release qualification.";
  try { await writeFile(info.outputPath("controller-lifecycle-evidence.json"), JSON.stringify(evidence, null, 2)); } catch (error) { failures.push(error); }
  if (failures.length) throw new AggregateError(failures, "Controller lifecycle or evidence/retirement failed.");
}

export async function verifyCurrent(page: Page, request: APIRequestContext, project: Project, ids = descriptorIds) {
  const settlement = await waitSettled(page, project), qualification = await verifyRows(page, request, project, ids);
  expect(qualification.observed.every(row => row.state === "current" && row.values.every(value => value.state === "ready" && value.value !== null))).toBe(true);
  return { settlement, qualification };
}

export const countDescriptorIds = ["carbon_count", "heavy_atom_count"];

/** Three frozen uploads, identified by preserved originals rather than DTO order. */
export async function stoppedEditCohort(request: APIRequestContext, info: TestInfo) {
  const directory = resolve("tests/fixtures/ligand-properties-performance/editable");
  const manifestBytes = await readFile(resolve(directory, "manifest.json"));
  expect(digest(manifestBytes)).toBe("7826731f86f04fe9b22a56fa35a5755885da041979cfc9938c315b1777a01421");
  const manifest = JSON.parse(manifestBytes.toString("utf8")) as {
    fixtures: { id: string; filename: string; sha256: string; bytes: number; intended_smiles: string }[] };
  const pins = [
    { id: "paired-chromium-10", filename: "paired-chromium-10.sdf", bytes: 2633,
      sha256: "ecac8e90bbf07661a4ebecfd7562a52dc53103468e93166aff32aa62260daa60" },
    { id: "paired-chromium-14", filename: "paired-chromium-14.sdf", bytes: 3577,
      sha256: "2ec2af29afbc0b12029c07cf2db79f9104a238996d8539321e8470b94e53b7d3" },
  ];
  const inputs: ((typeof pins)[number] & { body: Buffer })[] = [];
  for (const pin of pins) {
    expect(manifest.fixtures.find(row => row.id === pin.id)).toMatchObject(pin);
    const bytes = await readFile(resolve(directory, pin.filename));
    expect(bytes.byteLength).toBe(pin.bytes); expect(digest(bytes)).toBe(pin.sha256);
    inputs.push({ ...pin, body: bytes });
  }
  const created = await request.post("/api/v1/projects", { data: { name: "Stopped current-source edit" } });
  expect(created.ok()).toBe(true); const initial = await created.json() as Project; await created.dispose();
  const form = new FormData(); form.set("expected_revision", String(initial.revision)); form.set("generate_3d", "false");
  for (const input of [inputs[0], inputs[0], inputs[1]]) form.append("files", new Blob([new Uint8Array(input.body)]), input.filename);
  const imported = await request.post(`/api/v1/projects/${initial.id}/imports`, { multipart: form });
  expect(imported.ok(), await imported.text()).toBe(true);
  const project = (await imported.json() as { project: Project }).project; await imported.dispose();
  expect(project.entries).toHaveLength(3); expect(new Set(project.entries.map(entry => entry.id)).size).toBe(3);
  const originals = new Map<string, Buffer>(), bindings = [];
  for (const entry of project.entries) {
    const response = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/original`);
    try {
      expect(response.ok()).toBe(true); const bytes = await response.body(), sha256 = digest(bytes);
      const input = inputs.find(value => value.sha256 === sha256); expect(input).toBeDefined();
      expect(bytes.equals(input!.body)).toBe(true); source(entry);
      originals.set(entry.id, bytes); await writeFile(info.outputPath(`original-before-${entry.id}.body`), bytes);
      bindings.push({ entryId: entry.id, sha256, originalArtifactId: entry.original_artifact_id, source: source(entry) });
    } finally { await response.dispose(); }
  }
  expect(bindings.map(row => row.sha256).sort()).toEqual([inputs[0].sha256, inputs[0].sha256, inputs[1].sha256].sort());
  const pair = project.entries.filter(entry => digest(originals.get(entry.id)!) === inputs[0].sha256).sort((a, b) => a.id.localeCompare(b.id));
  const unfinished = project.entries.filter(entry => digest(originals.get(entry.id)!) === inputs[1].sha256);
  expect(pair).toHaveLength(2); expect(unfinished).toHaveLength(1);
  return { project, target: pair[0], healthy: pair[1], unfinished: unfinished[0], originals,
    evidence: { manifestSha256: digest(manifestBytes), pins, bindings, targetId: pair[0].id, healthyId: pair[1].id, unfinishedId: unfinished[0].id } };
}

export function qualifyRecordedRead(record: TrafficRecord, project: Project, entries: readonly Entry[], ids: readonly string[], registry: DescriptorRegistry) {
  expect(record.method).toBe("POST"); expect(new URL(record.url).pathname).toBe(`/api/v1/projects/${project.id}/ligand-properties/read`);
  expect(record.status).toBe(200); expect(record.responseBody).toBeTruthy();
  const body = JSON.parse(record.requestBody!) as { entries: unknown[]; descriptor_ids: string[] };
  expect(body.entries).toEqual(expect.arrayContaining(entries.map(source))); expect(body.entries).toHaveLength(entries.length);
  expect([...body.descriptor_ids].sort()).toEqual([...ids].sort());
  const qualified = qualifyPropertyAggregate(JSON.parse(record.responseBody!), entries.map(entry =>
    capturePropertyBasis(project.id, source(entry), entry.original_artifact_id, ids, registry)));
  expect(qualified.ok).toBe(true); if (!qualified.ok) throw new Error(qualified.reason);
  return qualified.rows.map(row => {
    expect(row.ok).toBe(true); if (!row.ok) throw new Error(row.reason);
    expect(row.physicalFailure).toBeNull(); expect(row.current.read_constraint ?? null).toBeNull(); return row.current;
  });
}

export async function normalizedSource(request: APIRequestContext, info: TestInfo, entry: Entry, label: string) {
  expect(entry.current_artifact_id).toBeTruthy();
  const response = await request.get(`/api/v1/artifacts/${entry.current_artifact_id}`);
  try {
    expect(response.ok()).toBe(true); const bytes = await response.body();
    await writeFile(info.outputPath(`normalized-${label}-${entry.id}.json`), bytes);
    const structure = JSON.parse(bytes.toString("utf8")) as NormalizedStructure;
    expect(structure.schema_version).toBe(1);
    const membership = source(entry).atom_ids, atoms = structure.atoms.filter(atom => membership.includes(atom.id));
    expect(new Set(atoms.map(atom => atom.id)).size).toBe(membership.length);
    const heavy = atoms.filter(atom => atom.element !== "H"), heavyIds = new Set(heavy.map(atom => atom.id));
    const edges = structure.bonds.filter(bond => heavyIds.has(bond.atom_1_id) && heavyIds.has(bond.atom_2_id)).map(bond => ({
      endpoints: [bond.atom_1_id, bond.atom_2_id].sort((a, b) => a - b), order: bond.order, aromatic: bond.aromatic, stereo: bond.stereo,
    })).sort((a, b) => a.endpoints[0] - b.endpoints[0] || a.endpoints[1] - b.endpoints[1]);
    return { source: source(entry), sha256: digest(bytes), bytes: bytes.byteLength, structure,
      facts: { heavy: heavy.length, carbon: atoms.filter(atom => atom.element === "C").length,
        explicitHydrogen: atoms.filter(atom => atom.element === "H").length,
        atoms: atoms.map(atom => ({ id: atom.id, element: atom.element, formalCharge: atom.formal_charge, inferredFields: atom.inferred_fields })),
        heavyAtoms: heavy.map(atom => ({ id: atom.id, element: atom.element })).sort((a, b) => a.id - b.id), heavyEdges: edges } };
  } finally { await response.dispose(); }
}

/** The authority ticket remains a live browser object, never serialized. */
export async function publishActualStoppedEdit(page: Page, project: Project, target: Entry, selectedIds: string[]) {
  return within(page.evaluate(async ({ project, target, selectedIds }) => {
    const runtime = window.entryFilterAcquisitionTest!.current!, ticket = runtime.captureVisit();
    const body = { expected_revision: project.revision, expected_artifact_id: target.current_artifact_id,
      selection: { schema_version: 1, atoms: [{ structure_id: target.id, atom_id: 1 }], granularity: "atom", source: "inspector" },
      action: { operation: "atom.element", element: "N" }, hydrogen_policy: "automatic" };
    const response = await fetch(`/api/v1/projects/${project.id}/entries/${target.id}/model-edits`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(90_000),
    });
    const responseBody = await response.text();
    let result: SelectionEditResult | null = null;
    try { result = JSON.parse(responseBody) as SelectionEditResult; }
    catch (error) { return { request: body, status: response.status, responseBody, result, publication: null, immediate: null, error: String(error) }; }
    if (!response.ok || result?.applied !== true) return { request: body, status: response.status, responseBody,
      result, publication: null, immediate: null, error: "Actual model edit did not apply." };
    // No await or React turn between canonical publication and this observation.
    try {
      const publication = runtime.publishProject(ticket, result.project), immediate = runtime.inspect(selectedIds);
      return { request: body, status: response.status, responseBody, result, publication, immediate, error: null };
    } catch (error) { return { request: body, status: response.status, responseBody,
      result, publication: null, immediate: null, error: String(error) }; }
  }, { project, target, selectedIds }), "actual guarded edit and same-task canonical publication", 120_000);
}
