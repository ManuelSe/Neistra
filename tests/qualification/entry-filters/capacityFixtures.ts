import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, type APIRequestContext, type TestInfo } from "@playwright/test";
import type { Entry, NormalizedStructure, Project } from "../../../apps/web/src/api/types";
import type { PropertyAggregate, PropertySource } from "../../../apps/web/src/ligandProperties/types";
import { digest, propertyPath, source } from "./workloads";

export const SOURCE_BYTE_LIMIT = 64 * 1024 * 1024;
export const PADDING_PROPERTY = "NEISTRA_QUALIFICATION_PADDING";
export const CAPACITY_DESCRIPTORS = ["heavy_atom_count", "molecular_weight"] as const;
export type CapacityFixtureKey = "prefix" | "suffix" | "a" | "b" | "oversized";
interface FrozenFixture {
  readonly id: string;
  readonly filename: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly heavy_atoms: number;
  readonly intended_smiles: string;
  readonly chemistry_facts: { readonly atoms: readonly unknown[]; readonly bonds: readonly unknown[] };
}
export interface ArtifactEvidence {
  readonly id: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly retainedPath: string;
}
export interface CapacityEntry {
  readonly key: CapacityFixtureKey;
  readonly entryId: string;
  readonly original: ArtifactEvidence;
  readonly current: ArtifactEvidence;
  readonly ctabSha256: string;
  readonly annotationBytes: number;
}
export interface CapacityProject {
  readonly project: Project;
  readonly frozen: FrozenFixture;
  readonly libraryVersion: string;
  readonly baseBytes: Buffer;
  readonly reference: NormalizedStructure;
  readonly entries: ReadonlyMap<CapacityFixtureKey, CapacityEntry>;
}
export interface PublicCapacityRead {
  readonly stage: string;
  readonly keys: readonly CapacityFixtureKey[];
  readonly request: { readonly entries: PropertySource[]; readonly descriptor_ids: string[] };
  readonly status: number | null;
  readonly responseBody: string | null;
  readonly error?: string;
}

function ctab(bytes: Buffer): Buffer {
  let marker = Buffer.from("\nM  END\n"), offset = bytes.indexOf(marker);
  if (offset < 0) { marker = Buffer.from("\r\nM  END\r\n"); offset = bytes.indexOf(marker); }
  expect(offset, "The frozen CTAB must have its normal terminating record.").toBeGreaterThanOrEqual(0);
  return bytes.subarray(0, offset + marker.byteLength);
}

/** Ordinary SD data only; constructing this payload does not establish import legality. */
function annotated(base: Buffer, annotationBytes: number, variant: string): Buffer {
  expect(Number.isSafeInteger(annotationBytes)).toBe(true);
  expect(annotationBytes).toBeGreaterThan(1024);
  expect(variant).toMatch(/^[A-Z]+$/);
  const separator = base.lastIndexOf(Buffer.from("$$$$"));
  expect(separator).toBeGreaterThan(0);
  expect(base.subarray(separator + 4).toString("utf8").trim()).toBe("");
  expect(base.subarray(0, separator).includes(Buffer.from("$$$$"))).toBe(false);
  expect(base.includes(Buffer.from(PADDING_PROPERTY))).toBe(false);
  // All data lines are at most 180 ASCII characters. Neither the field name nor
  // its values use an atom-property-list or another interpreted property name.
  const first = `variant-${variant}\n`, line = `${variant[0].repeat(180)}\n`;
  const remaining = annotationBytes - Buffer.byteLength(first);
  const value = first + line.repeat(Math.floor(remaining / line.length))
    + variant[0].repeat(remaining % line.length);
  expect(Buffer.byteLength(value)).toBe(annotationBytes);
  const result = Buffer.concat([base.subarray(0, separator),
    Buffer.from(`\n>  <${PADDING_PROPERTY}>\n${value}\n\n$$$$\n`, "ascii")]);
  expect(ctab(result).equals(ctab(base))).toBe(true);
  return result;
}

/** Remove exactly the experiment's data field, preserving every other molecular fact. */
function withoutAnnotation(structure: NormalizedStructure): NormalizedStructure {
  const metadata = { ...structure.metadata };
  if (metadata.properties !== undefined) {
    expect(metadata.properties !== null && typeof metadata.properties === "object"
      && !Array.isArray(metadata.properties)).toBe(true);
    const properties = { ...metadata.properties as Record<string, unknown> };
    delete properties[PADDING_PROPERTY];
    if (Object.keys(properties).length) metadata.properties = properties;
    else delete metadata.properties;
  }
  return { ...structure, metadata };
}

async function publicImport(request: APIRequestContext, project: Project, filename: string, bytes: Buffer) {
  const previousIds = new Set(project.entries.map(entry => entry.id));
  const form = new FormData();
  form.set("expected_revision", String(project.revision)); form.set("generate_3d", "false");
  form.append("files", new Blob([new Uint8Array(bytes)]), filename);
  const response = await request.post(`/api/v1/projects/${project.id}/imports`, { multipart: form });
  expect(response.ok(), await response.text()).toBe(true);
  const actual = (await response.json() as { project: Project }).project;
  const added = actual.entries.filter(entry => !previousIds.has(entry.id));
  expect(added).toHaveLength(1);
  expect(actual.entries).toHaveLength(project.entries.length + 1);
  expect(added[0].ligand_designation.status).toBe("resolved");
  return { project: actual, entry: added[0] };
}

async function artifacts(request: APIRequestContext, project: Project, entry: Entry, key: CapacityFixtureKey,
  expectedOriginal: Buffer, annotationBytes: number, info: TestInfo) {
  expect(entry.original_artifact_id).toBeTruthy(); expect(entry.current_artifact_id).toBeTruthy();
  const bodies: { original?: Buffer; current?: Buffer } = {};
  const retained: { original?: ArtifactEvidence; current?: ArtifactEvidence } = {};
  for (const role of ["original", "current"] as const) {
    const id = role === "original" ? entry.original_artifact_id! : entry.current_artifact_id!;
    const response = await request.get(`/api/v1/artifacts/${id}`);
    try {
      expect(response.ok(), `${key} ${role} must download through the public artifact route.`).toBe(true);
      const bytes = await response.body(), retainedPath = info.outputPath(`${key}-${role}.${role === "original" ? "sdf" : "json"}`);
      await writeFile(retainedPath, bytes);
      bodies[role] = bytes; retained[role] = { id, bytes: bytes.byteLength, sha256: digest(bytes), retainedPath };
      await writeFile(info.outputPath(`${key}-${role}-identity.json`), JSON.stringify(retained[role], null, 2));
      // Retain unexpected actual sizes before refusing the proposed legal fixture.
      expect(bytes.byteLength).toBeLessThanOrEqual(SOURCE_BYTE_LIMIT);
    } finally { await response.dispose(); }
  }
  expect(bodies.original!.equals(expectedOriginal)).toBe(true);
  const originalRoute = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/original`);
  try {
    expect(originalRoute.ok()).toBe(true);
    expect((await originalRoute.body()).equals(expectedOriginal)).toBe(true);
  } finally { await originalRoute.dispose(); }
  const structure = JSON.parse(bodies.current!.toString("utf8")) as NormalizedStructure;
  expect(structure.schema_version).toBe(1);
  expect(structure.atoms.length).toBe(entry.atom_count);
  expect(structure.bonds.length).toBe(entry.bond_count);
  expect(structure.warnings).toEqual(entry.warnings);
  if (annotationBytes) {
    const properties = structure.metadata?.properties as Record<string, unknown> | undefined;
    expect(typeof properties?.[PADDING_PROPERTY], "The normal importer must actually retain the SD annotation.").toBe("string");
    expect((properties![PADDING_PROPERTY] as string).startsWith("variant-")).toBe(true);
  }
  return { structure, retained: { key, entryId: entry.id, original: retained.original!, current: retained.current!,
    ctabSha256: digest(ctab(expectedOriginal)), annotationBytes } satisfies CapacityEntry };
}

/** No generation or import occurs during discovery; call from one selected fresh-store case. */
export async function prepareCapacityReference(request: APIRequestContext, info: TestInfo): Promise<CapacityProject> {
  const directory = resolve("tests/fixtures/ligand-properties-performance/editable");
  const manifest = JSON.parse(await readFile(resolve(directory, "manifest.json"), "utf8")) as {
    scope: string; source_identities: { rdkit_version: string }; fixtures: FrozenFixture[] };
  const frozen = manifest.fixtures.find(item => item.id === "paired-chromium-10")!;
  expect(frozen).toBeTruthy(); expect(frozen.filename).toBe("paired-chromium-10.sdf");
  const baseBytes = await readFile(resolve(directory, frozen.filename));
  expect(baseBytes.byteLength).toBe(frozen.bytes); expect(digest(baseBytes)).toBe(frozen.sha256);
  const created = await request.post("/api/v1/projects", { data: { name: `Source byte capacity ${info.project.name}` } });
  expect(created.ok()).toBe(true);
  let project = await created.json() as Project, reference: NormalizedStructure | undefined;
  const entries = new Map<CapacityFixtureKey, CapacityEntry>();
  for (const key of ["prefix", "suffix"] as const) {
    const imported = await publicImport(request, project, frozen.filename, baseBytes); project = imported.project;
    const actual = await artifacts(request, project, imported.entry, key, baseBytes, 0, info);
    if (reference) expect(actual.structure).toEqual(reference); else reference = actual.structure;
    expect(actual.structure.atoms.filter(atom => atom.element !== "H")).toHaveLength(frozen.heavy_atoms);
    entries.set(key, actual.retained);
  }
  expect(entries.get("prefix")!.original).toMatchObject({ id: entries.get("suffix")!.original.id });
  expect(entries.get("prefix")!.current).toMatchObject({ id: entries.get("suffix")!.current.id });
  await writeFile(info.outputPath("frozen-reference.json"), JSON.stringify({ scope: manifest.scope,
    manifestSha256: digest(await readFile(resolve(directory, "manifest.json"))), libraryVersion: manifest.source_identities.rdkit_version,
    frozen, structure: reference, project, entries: [...entries.values()] }, null, 2));
  return { project, frozen, libraryVersion: manifest.source_identities.rdkit_version, baseBytes, reference: reference!, entries };
}

export async function addCapacityAnnotations(request: APIRequestContext, prepared: CapacityProject,
  scenario: "joint" | "singleton", info: TestInfo): Promise<CapacityProject> {
  let project = prepared.project;
  const entries = new Map(prepared.entries);
  // Fixture sizes exercise the preserved byte limit; they are not admission or polling defaults.
  const variants: readonly [CapacityFixtureKey, number, string][] = scenario === "joint"
    ? [["a", 20 * 1024 * 1024, "A"], ["b", 20 * 1024 * 1024, "B"]]
    : [["oversized", 34 * 1024 * 1024, "C"]];
  for (const [key, bytes, variant] of variants) {
    const payload = annotated(prepared.baseBytes, bytes, variant);
    const imported = await publicImport(request, project, prepared.frozen.filename, payload); project = imported.project;
    const actual = await artifacts(request, project, imported.entry, key, payload, bytes, info);
    expect(withoutAnnotation(actual.structure), "Only the ordinary SD annotation may differ from the frozen molecular representation.")
      .toEqual(withoutAnnotation(prepared.reference));
    expect(actual.retained.original.sha256).not.toBe(entries.get("prefix")!.original.sha256);
    expect(actual.retained.current.sha256).not.toBe(entries.get("prefix")!.current.sha256);
    expect(actual.retained.original.id).not.toBe(entries.get("prefix")!.original.id);
    expect(actual.retained.current.id).not.toBe(entries.get("prefix")!.current.id);
    expect(actual.retained.ctabSha256).toBe(entries.get("prefix")!.ctabSha256);
    entries.set(key, actual.retained);
  }
  const annotatedEntries = variants.map(([key]) => entries.get(key)!);
  if (scenario === "joint") {
    for (const entry of annotatedEntries) expect(distinctArtifactBytes([entry])).toBeLessThanOrEqual(SOURCE_BYTE_LIMIT);
    expect(new Set(annotatedEntries.flatMap(entry => [entry.original.id, entry.current.id])).size).toBe(4);
    expect(new Set(annotatedEntries.flatMap(entry => [entry.original.sha256, entry.current.sha256])).size).toBe(4);
    expect(distinctArtifactBytes(annotatedEntries)).toBeGreaterThan(SOURCE_BYTE_LIMIT);
  } else expect(distinctArtifactBytes(annotatedEntries)).toBeGreaterThan(SOURCE_BYTE_LIMIT);
  await writeFile(info.outputPath("capacity-fixtures.json"), JSON.stringify({ scenario, limit: SOURCE_BYTE_LIMIT,
    actualDistinctAnnotatedBytes: distinctArtifactBytes(annotatedEntries), entries: [...entries.values()], project,
    molecularInvariance: "Actual downloaded normalized objects compare equal after removing only the test annotation; frozen CTAB bytes are identical.",
    sourceIdentity: "Actual artifact IDs and hashes change. Raw-source proof is expected to differ from its implementation contract; it is not exposed as a fabricated API field.",
    limitation: "Source-verification byte pressure only, not distinct scientific content, cache pressure or latency." }, null, 2));
  return { ...prepared, project, entries };
}

export function distinctArtifactBytes(entries: readonly CapacityEntry[]): number {
  const artifacts = new Map<string, ArtifactEvidence>();
  for (const entry of entries) for (const artifact of [entry.original, entry.current]) {
    const previous = artifacts.get(artifact.id);
    if (previous) expect({ bytes: artifact.bytes, sha256: artifact.sha256 })
      .toEqual({ bytes: previous.bytes, sha256: previous.sha256 });
    artifacts.set(artifact.id, artifact);
  }
  return [...artifacts.values()].reduce((sum, artifact) => sum + artifact.bytes, 0);
}

export function entryFor(prepared: CapacityProject, key: CapacityFixtureKey): Entry {
  const entry = prepared.project.entries.find(item => item.id === prepared.entries.get(key)?.entryId);
  expect(entry, `Missing actual imported entry for ${key}`).toBeTruthy();
  return entry!;
}

export async function capacityRead(request: APIRequestContext, prepared: CapacityProject,
  keys: readonly CapacityFixtureKey[], trace: PublicCapacityRead[], stage: string): Promise<PropertyAggregate> {
  const entries: PropertySource[] = keys.map(key => source(entryFor(prepared, key)));
  const body = { entries, descriptor_ids: [...CAPACITY_DESCRIPTORS] };
  let observed = false;
  try {
    const response = await request.post(`${propertyPath(prepared.project)}/read`, { data: body });
    try {
      const responseBody = await response.text();
      trace.push({ stage, keys: [...keys], request: body, status: response.status(), responseBody });
      observed = true;
      expect(response.ok(), responseBody).toBe(true);
      const aggregate = JSON.parse(responseBody) as PropertyAggregate;
      expect(aggregate.project_id).toBe(prepared.project.id);
      expect(aggregate.entries.map(row => row.source)).toEqual(entries);
      return aggregate;
    } finally { await response.dispose(); }
  } catch (error) {
    if (!observed) trace.push({ stage, keys: [...keys], request: body,
      status: null, responseBody: null, error: String(error) });
    throw error;
  }
}
