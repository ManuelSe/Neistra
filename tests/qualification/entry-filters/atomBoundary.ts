import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { expect, type APIRequestContext, type TestInfo } from "@playwright/test";
import type { Entry, NormalizedStructure, Project } from "../../../apps/web/src/api/types";
import { capturePropertyBasis, qualifyPropertyAggregate } from "../../../apps/web/src/ligandProperties/qualification";
import type { DescriptorRegistry, DescriptorReport, PropertyAggregate, PropertyDemand, PropertyRequest } from "../../../apps/web/src/ligandProperties/types";
import { appRetirementProof } from "./activeFairness";
import { digest, source, type TrafficRecord } from "./workloads";

export const ATOM_BOUNDARY_TITLE = "qualifies real App ordered admission at8193 and16384 source atoms with truthful scientific unavailability";
const BYTE_LIMIT = 64 * 1024 * 1024;
export interface BoundaryInput { readonly name: string; readonly filename: string; readonly body: Buffer;
  readonly elements: readonly string[] | null; readonly atoms: number; readonly carbon: number | null }
export interface BoundaryArtifact { readonly id: string; readonly bytes: number; readonly sha256: string; readonly retainedPath: string }
export interface BoundaryEntry { readonly input: Omit<BoundaryInput, "body">; readonly entryId: string;
  readonly original: BoundaryArtifact; readonly current: BoundaryArtifact; readonly observedCarbonAtoms: number }
export interface BoundaryFixture { readonly project: Project; readonly entries: readonly BoundaryEntry[];
  readonly generationMs: number; readonly imports: readonly { name: string; bodyReceivedMs: number; responsePath: string }[] }

/** Deterministic ordinary source text, generated only inside the selected native case.
 * Coordinates are synthetic/unoptimized angstrom observations, not a physical conformer.
 * This declares one connected graph; successful import and source identity are separate oracles. */
export function chainSdf(name: string, count: 8193 | 16384): Buffer {
  ok(/^[a-zA-Z0-9-]+$/.test(name)); ok(count === 8193 || count === 16384);
  const rows = [name, "  Neistra         2D", "", "  0  0  0     0  0            999 V3000",
    "M  V30 BEGIN CTAB", `M  V30 COUNTS ${count} ${count - 1} 0 0 0`, "M  V30 BEGIN ATOM"];
  for (let id = 1; id <= count; id++) rows.push(`M  V30 ${id} C ${((id - 1) * 1.5).toFixed(3)} ${(id % 2 === 0 ? 0.5 : 0).toFixed(3)} 0.000 0`);
  rows.push("M  V30 END ATOM", "M  V30 BEGIN BOND");
  for (let id = 1; id < count; id++) rows.push(`M  V30 ${id} 1 ${id} ${id + 1}`);
  rows.push("M  V30 END BOND", "M  V30 END CTAB", "M  END", ">  <NEISTRA_QUALIFICATION_COORDINATES>",
    "Synthetic unoptimized angstrom coordinates; no embedding, minimization or physical-conformer claim.", "", "$$$$", "");
  return Buffer.from(rows.join("\n"));
}

function inputs(): readonly BoundaryInput[] {
  const small = (name: string, smiles: string, elements: string[], carbon: number): BoundaryInput => ({
    name, filename: `${name}.smi`, body: Buffer.from(`${smiles} ${name}\n`), elements, atoms: 3, carbon,
  });
  return [small("01-prefix", "CCO", ["C", "C", "O"], 2),
    { name: "02-8193", filename: "02-8193.sdf", body: chainSdf("02-8193", 8193), elements: null, atoms: 8193, carbon: null },
    small("03-middle", "CCC", ["C", "C", "C"], 3),
    { name: "04-16384", filename: "04-16384.sdf", body: chainSdf("04-16384", 16384), elements: null, atoms: 16384, carbon: null },
    small("05-tail", "CCN", ["C", "C", "N"], 2)];
}

function assertSourceGraph(entry: Entry, structure: NormalizedStructure, input: BoundaryInput): number {
  strictEqual(structure.schema_version, 1); strictEqual(structure.title, input.name);
  strictEqual(structure.atoms.length, input.atoms); strictEqual(entry.atom_count, input.atoms);
  const ids = Array.from({ length: input.atoms }, (_, index) => index + 1);
  deepStrictEqual(structure.atoms.map(atom => atom.id), ids);
  deepStrictEqual(entry.atom_ids, ids); deepStrictEqual(entry.ligand_designation.atom_ids, ids);
  strictEqual(entry.ligand_designation.status, "resolved");
  strictEqual(entry.ligand_designation.source_artifact_id, entry.current_artifact_id);
  ok(entry.ligand_designation.instance_id); strictEqual(structure.bonds.length, input.atoms - 1);
  strictEqual(entry.bond_count, input.atoms - 1); deepStrictEqual(structure.warnings, entry.warnings);
  for (const [index, atom] of structure.atoms.entries()) {
    strictEqual(atom.source_index, index); strictEqual(atom.element, input.elements?.[index] ?? "C");
    strictEqual(atom.formal_charge, 0); strictEqual(atom.coordinates.length, 3);
    ok(atom.coordinates.every(Number.isFinite), "Every source coordinate must be finite.");
    if (input.elements === null) deepStrictEqual(atom.coordinates, [index * 1.5, (index + 1) % 2 === 0 ? 0.5 : 0, 0]);
  }
  // Declared consecutive edges on exactly N vertices independently establish a single path.
  for (const [index, bond] of structure.bonds.entries()) {
    deepStrictEqual([bond.atom_1_id, bond.atom_2_id].sort((a, b) => a - b), [index + 1, index + 2]);
    strictEqual(bond.order, 1); strictEqual(bond.aromatic, false); strictEqual(bond.inferred, false);
  }
  strictEqual(structure.conformers.length, 1); strictEqual(entry.conformer_count, 1);
  for (const conformer of structure.conformers) {
    strictEqual(conformer.coordinates.length, input.atoms);
    deepStrictEqual(conformer.coordinates, structure.atoms.map(atom => atom.coordinates));
  }
  const carbon = structure.atoms.filter(atom => atom.element === "C").length;
  if (input.carbon !== null) strictEqual(carbon, input.carbon);
  return carbon;
}

export async function prepareBoundaryFixture(request: APIRequestContext, info: TestInfo): Promise<BoundaryFixture> {
  const began = performance.now(), fixtures = inputs(), generationMs = performance.now() - began;
  const created = await request.post("/api/v1/projects", { data: { name: `Atom admission boundary ${info.project.name}` } });
  expect(created.ok(), await created.text()).toBe(true); let project = await created.json() as Project;
  const entries: BoundaryEntry[] = [], imports: { name: string; bodyReceivedMs: number; responsePath: string }[] = [];
  for (const input of fixtures) {
    await writeFile(info.outputPath(`input-${input.filename}`), input.body, { flag: "wx" });
    const oldIds = new Set(project.entries.map(entry => entry.id));
    const form = new FormData(); form.set("expected_revision", String(project.revision)); form.set("generate_3d", "false");
    form.append("files", new Blob([new Uint8Array(input.body)]), input.filename);
    const start = performance.now();
    const response = await request.post(`/api/v1/projects/${project.id}/imports`, { multipart: form });
    const body = await response.body(), bodyReceivedMs = performance.now() - start, responsePath = info.outputPath(`import-${input.name}.http-body`);
    await writeFile(responsePath, body, { flag: "wx" }); imports.push({ name: input.name, bodyReceivedMs, responsePath });
    expect(response.ok(), body.toString("utf8")).toBe(true); project = (JSON.parse(body.toString("utf8")) as { project: Project }).project;
    const added = project.entries.filter(entry => !oldIds.has(entry.id)); expect(added).toHaveLength(1);
    const entry = added[0]; expect(entry.name).toBe(input.name); expect(entry.original_filename).toBe(input.filename);
    expect(entry.original_artifact_id).toBeTruthy(); expect(entry.current_artifact_id).toBeTruthy(); source(entry);
    const artifacts: Partial<Record<"original" | "current", BoundaryArtifact>> = {};
    let currentStructure: NormalizedStructure | null = null;
    for (const role of ["original", "current"] as const) {
      const id = role === "original" ? entry.original_artifact_id! : entry.current_artifact_id!;
      const download = await request.get(`/api/v1/artifacts/${id}`);
      try {
        expect(download.ok()).toBe(true); const bytes = await download.body();
        const retainedPath = info.outputPath(`${input.name}-${role}.${role === "original" ? input.filename.slice(input.filename.lastIndexOf(".") + 1) : "json"}`);
        await writeFile(retainedPath, bytes, { flag: "wx" }); artifacts[role] = { id, bytes: bytes.byteLength, sha256: digest(bytes), retainedPath };
        expect(bytes.byteLength).toBeGreaterThan(0); expect(bytes.byteLength).toBeLessThanOrEqual(BYTE_LIMIT);
        if (role === "original") expect(bytes.equals(input.body)).toBe(true);
        else currentStructure = JSON.parse(bytes.toString("utf8")) as NormalizedStructure;
      } finally { await download.dispose(); }
    }
    const original = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/original`);
    try { expect(original.ok()).toBe(true); expect((await original.body()).equals(input.body)).toBe(true); }
    finally { await original.dispose(); }
    ok(currentStructure); const observedCarbonAtoms = assertSourceGraph(entry, currentStructure, input);
    entries.push({ input: { name: input.name, filename: input.filename, elements: input.elements, atoms: input.atoms, carbon: input.carbon },
      entryId: entry.id, original: artifacts.original!, current: artifacts.current!, observedCarbonAtoms });
  }
  deepStrictEqual(project.entries.map(entry => entry.name), fixtures.map(input => input.name));
  strictEqual(new Set(project.entries.map(entry => entry.ligand_designation.instance_id)).size, 5);
  // All five pairs fit one verification operation, stronger than each admitted wave.
  const pairBytes = entries.reduce((total, entry) => total + entry.original.bytes + entry.current.bytes, 0);
  expect(pairBytes).toBeLessThanOrEqual(BYTE_LIMIT);
  const isolated = await request.post(`/api/v1/projects/${project.id}/entries/${entries[0].entryId}/isolate`,
    { data: { expected_revision: project.revision } });
  expect(isolated.ok()).toBe(true); project = await isolated.json() as Project;
  deepStrictEqual(project.entries.filter(entry => entry.visible).map(entry => entry.id), [entries[0].entryId]);
  const result = { project, entries, imports, generationMs };
  await writeFile(info.outputPath("atom-boundary-fixture.json"), JSON.stringify({ ...result, pairBytes,
    coordinateBasis: "Synthetic unoptimized angstrom coordinates; no physical conformer claim.",
    timingScope: "Generation and import-to-full-body observations only; importer still performs canonicalization. No strict-host or zero-preprocessing claim." }, null, 2), { flag: "wx" });
  return result;
}

export async function assertBoundaryArtifactsUnchanged(request: APIRequestContext, fixture: BoundaryFixture) {
  const observations = [];
  for (const entry of fixture.entries) for (const role of ["original", "current"] as const) {
    const expected = entry[role], response = await request.get(`/api/v1/artifacts/${expected.id}`);
    try {
      expect(response.ok()).toBe(true); const bytes = await response.body();
      strictEqual(bytes.byteLength, expected.bytes); strictEqual(digest(bytes), expected.sha256);
      observations.push({ entryId: entry.entryId, role, id: expected.id, bytes: bytes.byteLength, sha256: digest(bytes) });
    } finally { await response.dispose(); }
  }
  return { observations, geometryScope: "Exact complete normalized artifact bytes include all atom/conformer coordinates, graph, warnings and metadata; no hidden-large-entry viewer export is used as authority." };
}

function qualifiedReads(project: Project, definitions: DescriptorRegistry, records: readonly TrafficRecord[]) {
  const entries = new Map(project.entries.map(entry => [entry.id, entry]));
  const result = [];
  for (const [index, record] of records.entries()) {
    if (record.method !== "POST" || new URL(record.url).pathname !== `/api/v1/projects/${project.id}/ligand-properties/read`) continue;
    strictEqual(record.status, 200); strictEqual(record.error, undefined); ok(record.requestBody && record.responseBody);
    const request = JSON.parse(record.requestBody) as PropertyRequest;
    deepStrictEqual(request.descriptor_ids, ["carbon_count"]);
    const bases = request.entries.map(expected => {
      const entry = entries.get(expected.entry_id); ok(entry); deepStrictEqual(expected, source(entry));
      return capturePropertyBasis(project.id, expected, entry.original_artifact_id, request.descriptor_ids, definitions);
    });
    const parsed = JSON.parse(record.responseBody) as PropertyAggregate, qualified = qualifyPropertyAggregate(parsed, bases);
    ok(qualified.ok, "Actual App READ envelope must qualify against its captured current sources.");
    const rows = qualified.rows.map(row => {
      ok(row.ok); strictEqual(row.physicalFailure, null); strictEqual(row.current.read_constraint ?? null, null);
      return row.current;
    });
    result.push({ index, record, request, rows });
  }
  return result;
}

/** Pure replay of genuine completed App transport. It grants no producer/store custody. */
export function assertBoundaryAdmission(project: Project, definitions: DescriptorRegistry, records: readonly TrafficRecord[]) {
  strictEqual(project.entries.length, 5);
  const known = new Map(project.entries.map(entry => [entry.id, source(entry)]));
  const path = `/api/v1/projects/${project.id}/ligand-properties`, reads = qualifiedReads(project, definitions, records);
  const allocations = records.filter(record => record.method === "POST" && new URL(record.url).pathname === `${path}/consumers`);
  strictEqual(allocations.length, 1); strictEqual(allocations[0].status, 200); ok(allocations[0].responseBody);
  const allocated = JSON.parse(allocations[0].responseBody) as PropertyAggregate;
  strictEqual(allocated.project_id, project.id); strictEqual(allocated.sequence, 0); ok(allocated.consumer_id);
  const waves: { body: PropertyDemand; requestIndex: number; readIndex: number }[] = [];
  for (const [requestIndex, record] of records.entries()) {
    const uri = new URL(record.url);
    if (record.method !== "PUT" || !uri.pathname.startsWith(`${path}/consumers/`)) continue;
    strictEqual(uri.pathname, `${path}/consumers/${allocated.consumer_id}`);
    strictEqual(record.status, 200); strictEqual(record.error, undefined); ok(record.requestBody && record.responseBody);
    const body = JSON.parse(record.requestBody) as PropertyDemand;
    strictEqual(body.active_entry_id, null); deepStrictEqual(body.descriptor_ids, ["carbon_count"]);
    ok(Number.isSafeInteger(body.sequence) && body.sequence > 0);
    for (const member of body.entries) deepStrictEqual(member, known.get(member.entry_id));
    const response = JSON.parse(record.responseBody) as PropertyAggregate;
    strictEqual(response.project_id, project.id); strictEqual(response.consumer_id, allocated.consumer_id); strictEqual(response.sequence, body.sequence);
    deepStrictEqual(response.entries.map(row => row.source), body.entries);
    if (waves.at(-1)?.body.sequence === body.sequence) { deepStrictEqual(waves.at(-1)!.body, body); continue; }
    if (waves.length) ok(body.sequence > waves.at(-1)!.body.sequence);
    const prior = reads.find(read => read.index < requestIndex && JSON.stringify(read.request.entries) === JSON.stringify(body.entries)
      && read.rows.every(row => row.status === "pending" && row.report === null));
    ok(prior, "Each new wave needs an earlier actual READ with pending/null values for the exact source membership.");
    waves.push({ body, requestIndex, readIndex: prior.index });
  }
  deepStrictEqual(waves.map(wave => wave.body.entries.map(entry => entry.entry_id)), [project.entries.slice(0, 3).map(entry => entry.id), [project.entries[3].id], [project.entries[4].id]]);
  deepStrictEqual(waves.map(wave => wave.body.entries.reduce((total, row) => total + row.atom_ids.length, 0)), [8199, 16384, 3]);
  for (const wave of waves) { ok(wave.body.entries.length <= 32); ok(wave.body.entries.reduce((sum, row) => sum + row.atom_ids.length, 0) <= 16384); }
  const terminal = new Map<string, { report: DescriptorReport; readIndex: number }>();
  for (const read of reads) for (const row of read.rows) if (row.status === "ready") {
    ok(row.report); const entryIndex = project.entries.findIndex(entry => entry.id === row.source.entry_id);
    ok(entryIndex >= 0); const report = row.report;
    if (entryIndex === 1 || entryIndex === 3) {
      strictEqual(report.model_status, "unavailable"); strictEqual(report.model_reason, "property_atom_limit");
      for (const value of report.values) {
        strictEqual(value.status, "unavailable"); strictEqual(value.value, null);
        strictEqual(value.reason, value.descriptor_id === "formal_charge" ? "atomic_charge_not_qualified"
          : ["heavy_atom_count", "heteroatom_count", "carbon_count"].includes(value.descriptor_id) ? "element_identity_not_qualified" : "property_atom_limit");
      }
    } else {
      strictEqual(report.model_status, "qualified"); strictEqual(report.model_reason, null);
      const value = report.values.find(value => value.descriptor_id === "carbon_count"); ok(value);
      strictEqual(value.status, "ready"); strictEqual(value.reason, null); strictEqual(value.value, entryIndex === 2 ? 3 : 2);
    }
    const previous = terminal.get(row.source.entry_id);
    if (previous) deepStrictEqual(report, previous.report);
    terminal.set(row.source.entry_id, { report, readIndex: read.index });
  }
  strictEqual(terminal.size, 5); strictEqual(new Set([...terminal.values()].map(item => item.report.input_hash)).size, 5);
  const retirement = appRetirementProof(records); strictEqual(retirement.length, 1); ok(retirement.every(item => item.confirmed));
  strictEqual(retirement[0].consumerId, allocated.consumer_id);
  return { consumerId: allocated.consumer_id, waves, terminal: [...terminal].map(([entryId, item]) => ({ entryId, ...item })), retirement,
    clockScope: "Actual request ordering plus completed retained bodies and the real App READ-before-demand contract; Node response-header timestamps are not body ACK timestamps.",
    scope: "Admission and source-qualified outcomes only; full ordinary worker/closed-store producer and resource joins remain external." };
}

/** Clones challenge the replay oracle; these are never alternative native evidence. */
export function boundaryAdmissionNegativeControls(project: Project, definitions: DescriptorRegistry, records: readonly TrafficRecord[]) {
  assertBoundaryAdmission(project, definitions, records);
  const refusals: string[] = [];
  const refuse = (label: string, mutate: (copy: TrafficRecord[]) => void) => {
    const copy = structuredClone([...records]); mutate(copy);
    let rejected = false; try { assertBoundaryAdmission(project, definitions, copy); } catch { rejected = true; }
    ok(rejected, `Corrupted ${label} was accepted.`); refusals.push(label);
  };
  const root = `/api/v1/projects/${project.id}/ligand-properties`;
  const isMaximum = (row: TrafficRecord) => row.method === "PUT" && new URL(row.url).pathname.startsWith(`${root}/consumers/`)
    && (JSON.parse(row.requestBody!) as PropertyDemand).entries.some(entry => entry.entry_id === project.entries[3].id);
  refuse("missing maximum-source demand", copy => { for (let i = copy.length - 1; i >= 0; i--) if (isMaximum(copy[i])) copy.splice(i, 1); });
  refuse("maximum membership truncated below former atom budget", copy => {
    const row = copy.find(isMaximum)!; const body = JSON.parse(row.requestBody!) as PropertyDemand;
    body.entries[0].atom_ids = body.entries[0].atom_ids.slice(0, 8192); Object.assign(row, { requestBody: JSON.stringify(body) });
  });
  refuse("required earlier maximum-source READ absent", copy => {
    for (let i = copy.length - 1; i >= 0; i--) if (copy[i].method === "POST" && new URL(copy[i].url).pathname === `${root}/read`
      && (JSON.parse(copy[i].requestBody!) as PropertyRequest).entries.some(entry => entry.entry_id === project.entries[3].id)
      && (JSON.parse(copy[i].responseBody!) as PropertyAggregate).entries.every(row => row.report === null)) copy.splice(i, 1);
  });
  refuse("large-source DTO count cannot grant a qualified numeric descriptor", copy => {
    const record = copy.find(item => item.method === "POST" && new URL(item.url).pathname === `${root}/read`
      && (JSON.parse(item.responseBody!) as PropertyAggregate).entries.some(row => row.source.entry_id === project.entries[3].id && row.status === "ready" && row.report));
    ok(record); const body = JSON.parse(record.responseBody!) as PropertyAggregate;
    const row = body.entries.find(row => row.source.entry_id === project.entries[3].id)!; ok(row.report);
    row.report.model_status = "qualified"; row.report.model_reason = null; row.report.contains_formally_charged_atoms = false;
    const carbon = row.report.values.find(value => value.descriptor_id === "carbon_count"); ok(carbon);
    carbon.status = "ready"; carbon.value = 16384; carbon.reason = null;
    const responseBody = JSON.stringify(body); Object.assign(record, { responseBody, responseBytes: Buffer.byteLength(responseBody) });
  });
  return { refusals, basis: "Synthetic cloned genuine transport only; actual native records remain unchanged." };
}

export async function productionAdmissionSource(info: TestInfo) {
  const path = "apps/web/src/entryFilters/useEntryFilters.ts", body = await readFile(path, "utf8");
  expect(body).toContain("admit: createPropertyAdmission(32, 16_384), pollMs: 250");
  const result = { path, sha256: digest(body), scope: "Source guard supplements actual real App requests, not a test-controller policy injection." };
  await writeFile(info.outputPath("atom-boundary-production-admission.json"), JSON.stringify(result, null, 2), { flag: "wx" }); return result;
}
