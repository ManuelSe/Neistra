import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, type APIRequestContext, type TestInfo } from "@playwright/test";
import type { Entry, NormalizedStructure, Project } from "../../../apps/web/src/api/types";
import type { DescriptorRegistry, DescriptorReport, PropertySource } from "../../../apps/web/src/ligandProperties/types";
import { digest, source } from "./workloads";

export const PROOF_ANNOTATION = "NEISTRA_QUALIFICATION_PADDING";
export const PROOF_LABELS = ["A", "B", "C"] as const;
export interface RetainedArtifact {
  readonly id: string; readonly bytes: number; readonly sha256: string; readonly retainedPath: string;
}
export interface ProofVariant {
  readonly label: string; readonly annotation: string; readonly source: PropertySource;
  readonly original: RetainedArtifact; readonly current: RetainedArtifact;
  readonly ctabSha256: string; readonly normalized: NormalizedStructure;
  report?: DescriptorReport;
}
interface FrozenFixture {
  readonly id: string; readonly filename: string; readonly bytes: number; readonly sha256: string;
  readonly heavy_atoms: number;
}

function ctab(body: Buffer): Buffer {
  const marker = Buffer.from("\nM  END\n"), end = body.indexOf(marker);
  expect(end, "The frozen single-record SDF must have its ordinary CTAB terminator.").toBeGreaterThanOrEqual(0);
  return body.subarray(0, end + marker.length);
}

/** Short ordinary SD data. Public import/producer checks still decide legality. */
function variantBytes(base: Buffer, label: string): { bytes: Buffer; annotation: string } {
  const boundary = base.lastIndexOf(Buffer.from("$$$$"));
  expect(boundary).toBeGreaterThan(0);
  expect(base.subarray(boundary + 4).toString("utf8").trim()).toBe("");
  expect(base.subarray(0, boundary).includes(Buffer.from("$$$$"))).toBe(false);
  expect(base.includes(Buffer.from(PROOF_ANNOTATION))).toBe(false);
  const annotation = `proof-variant-${label}`;
  const bytes = Buffer.concat([base.subarray(0, boundary),
    Buffer.from(`\n>  <${PROOF_ANNOTATION}>\n${annotation}\n\n$$$$\n`, "ascii")]);
  expect(ctab(bytes).equals(ctab(base))).toBe(true);
  return { bytes, annotation };
}

/** Compare all normalized fields, removing only the one experiment-owned value. */
export function withoutProofAnnotation(structure: NormalizedStructure, expected: string): NormalizedStructure {
  const metadata = { ...structure.metadata };
  const raw = metadata.properties;
  expect(raw !== null && typeof raw === "object" && !Array.isArray(raw)).toBe(true);
  const properties = { ...raw as Record<string, unknown> };
  expect(properties[PROOF_ANNOTATION]).toBe(expected);
  delete properties[PROOF_ANNOTATION];
  return { ...structure, metadata: { ...metadata, properties } };
}

async function artifact(request: APIRequestContext, info: TestInfo, id: string,
  label: string, role: "original" | "current"): Promise<{ bytes: Buffer; evidence: RetainedArtifact }> {
  const response = await request.get(`/api/v1/artifacts/${id}`);
  try {
    expect(response.ok()).toBe(true);
    const bytes = await response.body(), retainedPath = info.outputPath(`proof-${label}-${role}.${role === "original" ? "sdf" : "json"}`);
    await writeFile(retainedPath, bytes);
    return { bytes, evidence: { id, bytes: bytes.length, sha256: digest(bytes), retainedPath } };
  } finally { await response.dispose(); }
}

/** Exactly three variants. No unannotated reference entry or warming App is imported. */
export async function importProofVariants(request: APIRequestContext, info: TestInfo) {
  const directory = resolve("tests/fixtures/ligand-properties-performance/editable");
  const manifestBytes = await readFile(resolve(directory, "manifest.json"));
  const manifest = JSON.parse(manifestBytes.toString("utf8")) as {
    source_identities: { rdkit_version: string }; fixtures: FrozenFixture[] };
  const frozen = manifest.fixtures.find(item => item.id === "paired-chromium-10");
  if (!frozen) throw new Error("The required frozen single-record source is missing.");
  expect(frozen.filename).toBe("paired-chromium-10.sdf");
  const base = await readFile(resolve(directory, frozen.filename));
  expect(base.length).toBe(frozen.bytes); expect(digest(base)).toBe(frozen.sha256);
  const created = await request.post("/api/v1/projects", { data: { name: `Qualified proof envelope ${info.project.name}` } });
  expect(created.ok()).toBe(true);
  let project = await created.json() as Project;
  const variants: ProofVariant[] = [];
  let reference: NormalizedStructure | undefined;
  for (const label of PROOF_LABELS) {
    const prepared = variantBytes(base, label), previous = new Set(project.entries.map(entry => entry.id));
    const form = new FormData(); form.set("expected_revision", String(project.revision)); form.set("generate_3d", "false");
    form.append("files", new Blob([new Uint8Array(prepared.bytes)]), frozen.filename);
    const response = await request.post(`/api/v1/projects/${project.id}/imports`, { multipart: form });
    expect(response.ok(), await response.text()).toBe(true);
    project = (await response.json() as { project: Project }).project;
    const added = project.entries.filter(entry => !previous.has(entry.id)); expect(added).toHaveLength(1);
    const entry = added[0]; expect(entry.ligand_designation.status).toBe("resolved");
    if (!entry.original_artifact_id || !entry.current_artifact_id) throw new Error("Actual source artifacts are required.");
    const original = await artifact(request, info, entry.original_artifact_id, label, "original");
    const current = await artifact(request, info, entry.current_artifact_id, label, "current");
    expect(original.bytes.equals(prepared.bytes)).toBe(true);
    const download = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/original`);
    try { expect(download.ok()).toBe(true); expect((await download.body()).equals(prepared.bytes)).toBe(true); }
    finally { await download.dispose(); }
    const normalized = JSON.parse(current.bytes.toString("utf8")) as NormalizedStructure;
    expect(normalized.atoms.length).toBe(entry.atom_count); expect(normalized.bonds.length).toBe(entry.bond_count);
    expect(normalized.warnings).toEqual(entry.warnings);
    expect(normalized.atoms.filter(atom => atom.element !== "H")).toHaveLength(frozen.heavy_atoms);
    const comparable = withoutProofAnnotation(normalized, prepared.annotation);
    if (reference) expect(comparable, "Every other normalized fact must remain identical.").toEqual(reference);
    else reference = comparable;
    variants.push({ label, annotation: prepared.annotation, source: source(entry), original: original.evidence,
      current: current.evidence, ctabSha256: digest(ctab(original.bytes)), normalized });
  }
  expect(project.entries).toHaveLength(3);
  for (const role of ["original", "current"] as const) {
    expect(new Set(variants.map(item => item[role].id)).size).toBe(3);
    expect(new Set(variants.map(item => item[role].sha256)).size).toBe(3);
    expect(new Set(variants.map(item => item[role].bytes)).size).toBe(1);
  }
  expect(new Set(variants.map(item => item.ctabSha256)).size).toBe(1);
  return { project, variants, frozen: { ...frozen, manifestSha256: digest(manifestBytes),
    libraryVersion: manifest.source_identities.rdkit_version }, reference };
}

/** Producer timestamps are preserved separately; scientific fields and numbers are compared. */
export function sameScientificReport(actual: DescriptorReport, expected: DescriptorReport, registry: DescriptorRegistry): void {
  for (const field of ["schema_version", "input_hash", "implementation_version", "library_version", "policy_version",
    "model_status", "model_reason", "provenance", "contains_formally_charged_atoms", "coverage"] as const) {
    expect(actual[field], `Scientific report ${field} must remain identical.`).toEqual(expected[field]);
  }
  expect(actual.model_status).toBe("qualified");
  expect(Number.isFinite(Date.parse(actual.created_at))).toBe(true);
  expect(actual.values.map(item => item.descriptor_id)).toEqual(expected.values.map(item => item.descriptor_id));
  actual.values.forEach((value, index) => {
    const other = expected.values[index], definition = registry.definitions.find(item => item.id === value.descriptor_id);
    if (!definition) throw new Error(`Missing actual descriptor definition: ${value.descriptor_id}`);
    expect(value.status).toBe(other.status); expect(value.reason).toBe(other.reason);
    if (value.status !== "ready") { expect(value.value).toBeNull(); return; }
    if (typeof value.value !== "number" || typeof other.value !== "number") throw new Error("Ready values must be numeric.");
    expect(Number.isFinite(value.value)).toBe(true); expect(Number.isFinite(other.value)).toBe(true);
    if (definition.value_type === "integer") {
      expect(Number.isSafeInteger(value.value)).toBe(true); expect(value.value).toBe(other.value);
    } else expect(Math.abs(value.value - other.value), "Absolute 1e-10, relative zero scientific regression tolerance.").toBeLessThanOrEqual(1e-10);
  });
}

export function entryFor(project: Project, variant: ProofVariant): Entry {
  const entry = project.entries.find(item => item.id === variant.source.entry_id);
  if (!entry) throw new Error("A recorded source entry disappeared.");
  return entry;
}
