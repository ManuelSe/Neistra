import { execFile } from "node:child_process";
import { readFile, stat, writeFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { promisify } from "node:util";
import { strictEqual } from "node:assert/strict";
import { expect, type APIRequestContext, type TestInfo } from "@playwright/test";
import type { Entry, Project } from "../../../apps/web/src/api/types";
import { capturePropertyBasis, qualifyPropertyAggregate } from "../../../apps/web/src/ligandProperties/qualification";
import type { DescriptorRegistry, DescriptorReport, PropertyAggregate, PropertyCurrent, PropertyDemand } from "../../../apps/web/src/ligandProperties/types";
import type { ExperimentalEntryFilterPolicy } from "../../../apps/web/src/test/entryFilterAcquisitionHarness";
import { maintainConsumerHeartbeats } from "../../e2e/support/consumer-heartbeat";
import { digest, propertyPath, source } from "./workloads";
import { assertCacheSample, assertPendingReport, assertPressureConstruction, assertPressureOriginal, assertPressureUpload,
  assertTraceRecordSequence, requireFullReport, requireQualifiedCurrentRow, type PressureFixtureRow } from "./scientificOracle";

const execute = promisify(execFile);
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_TRACE_BYTES = 128 * 1024 * 1024;
export { CONTENT_RECORD_LIMIT } from "./cacheWitness";

export function experiment(): ExperimentalEntryFilterPolicy {
  const raw = process.env.NEISTRA_ENTRY_FILTER_EXPERIMENTAL_POLICY;
  expect(raw, "Provide explicit experimental settings; these tests choose no production defaults.").toBeTruthy();
  const value = JSON.parse(raw!) as ExperimentalEntryFilterPolicy;
  expect(Object.keys(value).sort()).toEqual(["disposeTimeoutMs", "maxAtoms", "maxEntries", "pollMs", "releaseRetryMs"]);
  for (const number of Object.values(value)) {
    expect(Number.isSafeInteger(number)).toBe(true); expect(number).toBeGreaterThan(0);
  }
  expect(value.maxEntries).toBeLessThanOrEqual(200); expect(value.maxAtoms).toBeLessThanOrEqual(65_536);
  return value;
}

export interface ApiEvidence {
  readonly phase: string; readonly method: string; readonly path: string; readonly request: unknown;
  readonly startedAt: number; finishedAt?: number; status?: number; responsePath?: string;
  responseBytes?: number; responseSha256?: string; error?: string;
}

/** Raw bodies belong to retained files, not an in-memory history of report graphs. */
export class PublicTraffic {
  readonly records: ApiEvidence[] = [];
  constructor(readonly request: APIRequestContext, readonly info: TestInfo) {}
  async json<T>(phase: string, method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
    const record: ApiEvidence = { phase, method, path, request: structuredClone(body ?? null), startedAt: performance.now() };
    const index = this.records.push(record);
    let response: Awaited<ReturnType<APIRequestContext["fetch"]>> | undefined;
    try {
      response = await this.request.fetch(path, { method, data: body, timeout: REQUEST_TIMEOUT_MS });
      const bytes = await response.body();
      const output = this.info.outputPath(`foreign-api-${String(index).padStart(6, "0")}.body`);
      await writeFile(output, bytes);
      Object.assign(record, { status: response.status(), responsePath: output,
        responseBytes: bytes.byteLength, responseSha256: digest(bytes), finishedAt: performance.now() });
      expect(response.ok(), `${phase}: actual response retained at ${output}`).toBe(true);
      return JSON.parse(bytes.toString("utf8")) as T;
    } catch (error) { record.error = String(error); throw error; }
    finally { await response?.dispose(); }
  }
}

export async function currentRows(traffic: PublicTraffic, phase: string, project: Project,
  entries: readonly Entry[], descriptorIds: readonly string[], registry: DescriptorRegistry): Promise<PropertyCurrent[]> {
  expect(entries.length).toBeGreaterThan(0); expect(entries.length).toBeLessThanOrEqual(200);
  const body = { entries: entries.map(source), descriptor_ids: [...descriptorIds] };
  expect(body.entries.reduce((sum, row) => sum + row.atom_ids.length, 0)).toBeLessThanOrEqual(65_536);
  const raw = await traffic.json<unknown>(phase, "POST", `${propertyPath(project)}/read`, body);
  const qualified = qualifyPropertyAggregate(raw, entries.map(entry => capturePropertyBasis(project.id,
    source(entry), entry.original_artifact_id, descriptorIds, registry)));
  expect(qualified.ok, `READ envelope qualification failed in ${phase}`).toBe(true);
  if (!qualified.ok) throw new Error(qualified.reason);
  return qualified.rows.map(row => requireQualifiedCurrentRow(row, phase));
}

export function fullReport(row: PropertyCurrent, descriptorIds: readonly string[]): DescriptorReport {
  return requireFullReport(row, descriptorIds);
}

export interface ForeignOwner {
  readonly id: string; readonly projectId: string; readonly body: PropertyDemand;
  renewed: number; active: boolean; released: boolean; lastExpiresAt: string | null;
  lane: Promise<void>; renewals: number; releaseAcknowledgement: unknown;
}

/** Test-owned foreign consumers. Never substitute their responses for matrix READ facts. */
export class ForeignOwners {
  readonly owners: ForeignOwner[] = [];
  readonly allocationAttempts: { label: string; dispatchedAt: number; consumerId: string | null;
    acknowledged: boolean; error: string | null }[] = [];
  private readonly heartbeat: { changed: () => void; check: () => void; stop: () => Promise<void> };
  constructor(readonly traffic: PublicTraffic, readonly descriptorIds: readonly string[]) {
    this.heartbeat = maintainConsumerHeartbeats(() => this.owners.filter(owner => owner.active),
      owner => this.put(owner, "foreign-renewal"));
  }
  check() { this.heartbeat.check(); }
  private serial<T>(owner: ForeignOwner, action: () => Promise<T>): Promise<T> {
    const result = owner.lane.then(action);
    // Keep cleanup possible after a failed mutation without concealing its rejection.
    owner.lane = result.then(() => undefined, () => undefined);
    return result;
  }
  private put(owner: ForeignOwner, phase: string): Promise<void> {
    return this.serial(owner, async () => {
      if (!owner.active) return;
      const reply = await this.traffic.json<PropertyAggregate>(phase, "PUT",
        `/api/v1/projects/${owner.projectId}/ligand-properties/consumers/${owner.id}`, owner.body);
      expect(reply.consumer_id).toBe(owner.id); expect(reply.sequence).toBe(owner.body.sequence);
      expect(reply.project_id).toBe(owner.projectId); expect(typeof reply.expires_at).toBe("string");
      expect(Number.isFinite(Date.parse(reply.expires_at!))).toBe(true);
      owner.lastExpiresAt = reply.expires_at!; owner.renewed = performance.now();
      if (phase === "foreign-renewal") owner.renewals++;
      // Returned progress/report bodies are retained, but cannot publish client numbers.
    });
  }
  async allocate(project: Project, entries: readonly Entry[], label: string): Promise<ForeignOwner> {
    this.check(); expect(entries.length).toBeGreaterThan(0); expect(entries.length).toBeLessThanOrEqual(200);
    const sources = entries.map(source);
    expect(sources.reduce((sum, row) => sum + row.atom_ids.length, 0)).toBeLessThanOrEqual(65_536);
    const attempt = { label, dispatchedAt: performance.now(), consumerId: null as string | null, acknowledged: false, error: null as string | null };
    this.allocationAttempts.push(attempt);
    let allocation: PropertyAggregate;
    try {
      allocation = await this.traffic.json<PropertyAggregate>(`${label}-allocate`, "POST", `${propertyPath(project)}/consumers`);
      expect(allocation.project_id).toBe(project.id); expect(typeof allocation.consumer_id).toBe("string");
      expect(allocation.consumer_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(allocation.sequence).toBe(0);
      attempt.consumerId = allocation.consumer_id!; attempt.acknowledged = true;
    } catch (error) { attempt.error = String(error); throw error; }
    const owner: ForeignOwner = { id: allocation.consumer_id!, projectId: project.id,
      body: { sequence: 1, entries: sources, descriptor_ids: [...this.descriptorIds], active_entry_id: null },
      active: true, released: false, renewed: performance.now(), lastExpiresAt: allocation.expires_at ?? null,
      lane: Promise.resolve(), renewals: 0, releaseAcknowledgement: null };
    this.owners.push(owner); this.heartbeat.changed();
    await this.put(owner, `${label}-demand`); this.check();
    return owner;
  }
  async shards(project: Project, entries: readonly Entry[], label: string): Promise<ForeignOwner[]> {
    const result = [];
    for (let offset = 0; offset < entries.length; offset += 200) {
      result.push(await this.allocate(project, entries.slice(offset, offset + 200), `${label}-${offset / 200}`));
    }
    return result;
  }
  async release(owner: ForeignOwner, phase: string): Promise<void> {
    if (owner.released) return;
    owner.active = false; this.heartbeat.changed();
    await this.serial(owner, async () => {
      if (owner.released) return;
      const sequence = owner.body.sequence + 1;
      const reply = await this.traffic.json<{ consumer_id: string; sequence: number; released: boolean }>(phase,
        "DELETE", `/api/v1/projects/${owner.projectId}/ligand-properties/consumers/${owner.id}?sequence=${sequence}`);
      expect(reply).toEqual({ consumer_id: owner.id, sequence, released: true });
      owner.releaseAcknowledgement = reply; owner.released = true;
    });
  }
  snapshot() {
    return this.owners.map(owner => ({ id: owner.id, projectId: owner.projectId, sequence: owner.body.sequence,
      requestedEntries: owner.body.entries.map(row => row.entry_id), descriptorIds: owner.body.descriptor_ids,
      activeEntryId: owner.body.active_entry_id, active: owner.active, released: owner.released,
      lastExpiresAt: owner.lastExpiresAt, renewals: owner.renewals, releaseAcknowledgement: owner.releaseAcknowledgement }));
  }
  async finish(): Promise<void> {
    const failures: unknown[] = [];
    try { await this.heartbeat.stop(); } catch (error) { failures.push(error); }
    for (const owner of this.owners) {
      try { await this.release(owner, "foreign-cleanup-release"); } catch (error) { failures.push(error); }
    }
    if (this.allocationAttempts.some(attempt => !attempt.acknowledged)) {
      failures.push(new Error("A dispatched foreign allocation lacks a qualified issued ID; retirement is unproved, not inferred from a timeout."));
    }
    if (failures.length) throw new AggregateError(failures, "Foreign owners did not all confirm retirement.");
  }
}

export async function waitReports(traffic: PublicTraffic, project: Project, entries: readonly Entry[],
  descriptorIds: readonly string[], registry: DescriptorRegistry, owners: ForeignOwners, phase: string,
  timeoutMs = 480_000): Promise<Map<string, DescriptorReport>> {
  const pending = [...entries], reports = new Map<string, DescriptorReport>(), deadline = performance.now() + timeoutMs;
  while (pending.length) {
    owners.check();
    if (performance.now() >= deadline) throw new Error(`${phase}: ${pending.length} entries remain without qualified reports; actual responses are retained.`);
    const batch = pending.splice(0, 200);
    const rows = await currentRows(traffic, phase, project, batch, descriptorIds, registry);
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      if (row.status === "ready") reports.set(batch[index].id, fullReport(row, descriptorIds));
      else {
        assertPendingReport(row, phase); pending.push(batch[index]);
      }
    }
    if (pending.length) await new Promise<void>(done => setTimeout(done, 250));
  }
  owners.check(); return reports;
}

interface PressureManifest {
  readonly schema: "entry-filter-pressure-fixtures-v1"; readonly count: number;
  readonly construction_version: string; readonly library_version: string;
  readonly generator_sha256: string; readonly base_generator_sha256: string; readonly rows: readonly PressureFixtureRow[];
}
export async function pressureProject(traffic: PublicTraffic, registry: DescriptorRegistry) {
  const path = traffic.info.outputPath("pressure-manifest.json");
  const command = ["-B", "-m", "tests.support.entry_filter_pressure_fixtures", "--count", "2049", "--output", path];
  const executable = resolve(".venv/bin/python"), commandPath = traffic.info.outputPath("pressure-generator-command.json");
  await writeFile(commandPath, JSON.stringify({ executable, command, status: "dispatched" }, null, 2));
  try {
    const generated = await execute(executable, command, { cwd: process.cwd(), maxBuffer: 2 * 1024 * 1024 });
    await writeFile(commandPath, JSON.stringify({ executable, command, status: "returned",
      stdout: generated.stdout, stderr: generated.stderr }, null, 2));
  } catch (error) {
    const detail = error as Error & { code?: unknown; signal?: unknown; stdout?: unknown; stderr?: unknown };
    try {
      await writeFile(commandPath, JSON.stringify({ executable, command, status: "failed", error: String(error),
        code: detail.code, signal: detail.signal, stdout: detail.stdout, stderr: detail.stderr }, null, 2));
    } catch (retentionError) { throw new AggregateError([error, retentionError], "Generator failure and evidence retention failed."); }
    throw error;
  }
  const bytes = await readFile(path), manifest = JSON.parse(bytes.toString("utf8")) as PressureManifest;
  expect(manifest.schema).toBe("entry-filter-pressure-fixtures-v1"); expect(manifest.count).toBe(2049);
  expect(manifest.construction_version).toBe("distinct-cn-oxygen-tail-v1");
  expect(manifest.rows).toHaveLength(2049); expect(manifest.library_version).toBe(registry.library_version);
  expect(manifest.generator_sha256).toBe(digest(await readFile("tests/support/entry_filter_pressure_fixtures.py")));
  expect(manifest.base_generator_sha256).toBe(digest(await readFile("tests/support/ligand_property_performance_qualification.py")));
  expect(new Set(manifest.rows.map(row => row.canonical)).size).toBe(2049);
  expect(new Set(manifest.rows.map(row => row.upload_sha256)).size).toBe(2049);
  expect(manifest.rows.map(row => row.index).sort((left, right) => left - right)).toEqual(Array.from({ length: 2049 }, (_, index) => index));
  for (const row of manifest.rows) assertPressureConstruction(row);
  let project = await traffic.json<Project>("pressure-create", "POST", "/api/v1/projects", { name: `Foreign record pressure ${traffic.info.project.name}` });
  for (let offset = 0; offset < manifest.rows.length; offset += 50) {
    const form = new FormData(); form.set("expected_revision", String(project.revision)); form.set("generate_3d", "false");
    for (const row of manifest.rows.slice(offset, offset + 50)) {
      const body = Buffer.from(row.upload_utf8, "utf8");
      assertPressureUpload(row, digest(body), body.byteLength);
      form.append("files", new Blob([new Uint8Array(body)]), "capacity.smi");
    }
    const response = await traffic.request.post(`/api/v1/projects/${project.id}/imports`, { multipart: form, timeout: REQUEST_TIMEOUT_MS });
    try {
      const raw = await response.body();
      await writeFile(traffic.info.outputPath(`pressure-import-${offset}.body`), raw);
      expect(response.ok()).toBe(true); project = (JSON.parse(raw.toString("utf8")) as { project: Project }).project;
    } finally { await response.dispose(); }
  }
  expect(project.entries).toHaveLength(2049);
  const requested = new Map(manifest.rows.map(row => [row.upload_sha256, row]));
  const byIndex = new Map<number, Entry>(), actualDigests: string[] = [];
  for (const entry of project.entries) {
    strictEqual(entry.ligand_designation.status, "resolved", "fixture.designation.status");
    const response = await traffic.request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/original`, { timeout: REQUEST_TIMEOUT_MS });
    try {
      const raw = await response.body(), hash = digest(raw), row = requested.get(hash);
      await writeFile(traffic.info.outputPath(`pressure-original-${entry.id}.smi`), raw);
      expect(response.ok()).toBe(true); assertPressureOriginal(entry, raw, row, byIndex);
      byIndex.set(row!.index, entry); actualDigests.push(hash);
    } finally { await response.dispose(); }
  }
  expect(actualDigests.sort()).toEqual(manifest.rows.map(row => row.upload_sha256).sort());
  expect(byIndex.size).toBe(2049);
  await writeFile(traffic.info.outputPath("pressure-project.json"), JSON.stringify({ project,
    manifestSha256: digest(bytes), generator: { construction: manifest.construction_version,
      library: manifest.library_version, source: manifest.generator_sha256, baseSource: manifest.base_generator_sha256 },
    entryIndices: [...byIndex].map(([index, entry]) => ({ index, entryId: entry.id,
      originalArtifactId: entry.original_artifact_id, currentArtifactId: entry.current_artifact_id })),
    limitation: "Canonical fixture uniqueness does not establish producer input hashes; actual qualified reports are required." }, null, 2));
  return { project, byIndex };
}

export interface CacheSample {
  readonly record: number; readonly turn: number | null; readonly operation: string; readonly scope: string;
  readonly schema: string; readonly outcome: string; readonly exception: string | null;
  readonly loaded_before_count?: number; readonly loaded_before_bytes?: number;
  readonly pin_lookup?: "observed" | "not_observed";
  readonly loaded_pinned_count?: number | null; readonly loaded_pinned_observed_bytes?: number | null;
  readonly actual_pin_count?: number | null; readonly selected_uncommitted_victims_count?: number;
  readonly selected_uncommitted_victims_bytes?: number; readonly required_bytes?: number;
  readonly sealed_envelope_bytes?: number; readonly sealed_proof_count?: number;
  readonly planned_remaining_excluding_replacement_and_victims_count?: number;
  readonly observed_planned_remaining_bytes?: number;
  readonly content_record_limit?: number; readonly content_byte_limit?: number;
  readonly replacement_input_hash?: string | null;
}
export interface TraceRecord { readonly record: number; readonly event: string; readonly [field: string]: unknown }
export interface CacheEvidence {
  readonly samples: readonly CacheSample[]; readonly records: readonly TraceRecord[];
  readonly prefixPath: string; readonly bytes: number; readonly sha256: string; readonly trailingPartialBytes: number;
}

export function requireCacheProfile() {
  const data = process.env.NEISTRA_E2E_DATA_DIR, trace = process.env.NEISTRA_PROPERTY_WORKER_TRACE;
  expect(data && isAbsolute(data)).toBe(true);
  expect(process.env.NEISTRA_ENTRY_FILTER_CACHE_TRACE, "Capacity samples require the explicit observed worker.").toBe("1");
  expect(trace).toBe(resolve(data!, "qualification/worker-turns.jsonl"));
  return trace!;
}
export async function cacheEvidence(info: TestInfo, label: string): Promise<CacheEvidence> {
  const path = requireCacheProfile(), size = await stat(path);
  expect(size.size).toBeLessThanOrEqual(MAX_TRACE_BYTES);
  const raw = await readFile(path); expect(raw.byteLength).toBeLessThanOrEqual(MAX_TRACE_BYTES);
  const prefixPath = info.outputPath(`worker-prefix-${label}.jsonl`); await writeFile(prefixPath, raw);
  let incomplete: Buffer | null = null;
  try { incomplete = await readFile(`${path}.incomplete.json`); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  if (incomplete) await writeFile(info.outputPath(`worker-incomplete-${label}.json`), incomplete);
  expect(incomplete, "The observer must not claim complete samples after an internal failure.").toBeNull();
  const end = raw.lastIndexOf(10), complete = end < 0 ? Buffer.alloc(0) : raw.subarray(0, end + 1);
  const records = complete.toString("utf8").split("\n").filter(Boolean).map(line => JSON.parse(line) as TraceRecord);
  expect(records[0]?.event).toBe("header");
  for (const [index, record] of records.entries()) assertTraceRecordSequence(record, index);
  const samples = records.filter(record => record.event === "cache_observation") as unknown as CacheSample[];
  for (const sample of samples) assertCacheSample(sample);
  const result = { samples, records, prefixPath, bytes: raw.byteLength, sha256: digest(raw), trailingPartialBytes: raw.byteLength - complete.byteLength };
  await writeFile(info.outputPath(`cache-observation-${label}.json`), JSON.stringify({ prefixPath,
    prefixBytes: result.bytes, prefixSha256: result.sha256, trailingPartialBytes: result.trailingPartialBytes, samples,
    scope: "Worker-process precommit samples; selected victims are not durable evictions and this is not a global peak.",
    requiredQualification: "The outer gate must pass source-bound real-store observer equivalence first, retain the complete final trace, and verify committed cache/pin/job state on positively closed SHA-exact copied stores. No live SQL is used here." }, null, 2));
  return result;
}

export async function cacheWitness(info: TestInfo, label: string, predicate: (sample: CacheSample, evidence: CacheEvidence) => boolean) {
  // The worker emits after ordinary transaction cleanup. A ready/failure response
  // may beat that emission; this finite wait observes the log, never the database.
  for (let attempt = 0; attempt < 30; attempt++) {
    const evidence = await cacheEvidence(info, `${label}-${attempt}`);
    if (evidence.samples.some(sample => predicate(sample, evidence))) return evidence;
    await new Promise<void>(done => setTimeout(done, 100));
  }
  throw new Error(`${label}: the required actual cache sample was not observed; captured prefixes remain evidence.`);
}
