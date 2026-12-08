import { coordinateFailure } from "./coordinate-observation";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, type APIRequestContext, type TestInfo } from "@playwright/test";
import type { AtomReference, Project, StructureProjection } from "../../../apps/web/src/api/types";
import type { PreparedWorkload } from "../ligand-workflow/types";
import { measurementIdentity } from "../ligand-workflow/cache-probe";

export type WorkloadName = "real1STP" | "navigation30000" | "sdf1000";
const sha256 = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const pins = {
  real1STP: { path: "tests/fixtures/complex/1stp.pdb", bytes: 117855,
    sha256: "6fbb3d5c324e717fe7284703426e74ea58191431720daab1b2faa0bbb6430f30" },
  sdf1000: { path: "tests/fixtures/ligand-properties-performance/editable/paired-chromium-10.sdf", bytes: 2633,
    sha256: "ecac8e90bbf07661a4ebecfd7562a52dc53103468e93166aff32aa62260daa60" },
};

// Exact large arm of the released proteinFixture(10000,true). Three observed
// atoms per residue qualify navigation/loading only, never complete chemistry.
function navigationFixture(): Buffer {
  const lines: string[] = []; let id = 0;
  const add = (name: string, chain: string, number: number, code: string, x: number, y: number, element: string) =>
    lines.push(`ATOM  ${String(++id).padStart(5)} ${name.padStart(4)} GLY ${chain}${String(number).padStart(4)}${code || " "}   ${x.toFixed(3).padStart(8)}${y.toFixed(3).padStart(8)}${"0.000".padStart(8)}  1.00 20.00          ${element.padStart(2)}`);
  for (let i = 0; i < 10000; i++) {
    const number = i % 9999 + 1, code = i >= 9999 ? "A" : "";
    const x = (i % 100) * 3, y = Math.floor(i / 100) * 3;
    add("N", "A", number, code, x - 1, y, "N");
    add("CA", "A", number, code, x, y, "C");
    add("C", "A", number, code, x + 1, y, "C");
  }
  lines.push("END"); return Buffer.from(lines.join("\n") + "\n");
}

interface QualifiedAtom { reference: AtomReference; coordinates: [number, number, number]; element: string; name: string; protein: boolean }
export function proteinMembership(projection: StructureProjection): Set<number> {
  const components = projection.hierarchy.components.filter(component => component.category === "protein");
  const direct = new Set(components.flatMap(component => component.atom_ids));
  const residues = new Set(components.flatMap(component => component.residue_ids));
  return new Set(projection.structure.atoms.filter(atom => direct.has(atom.id)
    || (atom.residue_id !== null && residues.has(atom.residue_id))).map(atom => atom.id));
}
const key = (a: AtomReference) => `${a.structure_id}\u0000${String(a.atom_id).padStart(12, "0")}`;
// This oracle deliberately does not import the application selection helpers.
function ordered(references: readonly AtomReference[]): AtomReference[] {
  const keys = references.map(key); expect(new Set(keys).size).toBe(keys.length);
  return [...references].sort((a, b) => key(a).localeCompare(key(b)));
}
function within(atoms: readonly QualifiedAtom[], seeds: readonly AtomReference[]): AtomReference[] {
  const byKey = new Map(atoms.map(atom => [key(atom.reference), atom]));
  const origins = seeds.map(seed => {
    const atom = byKey.get(key(seed));
    if (!atom) throw new Error("Independent oracle seed is unavailable.");
    return atom.coordinates;
  });
  return ordered(atoms.filter(atom => origins.some(origin => {
    const dx = atom.coordinates[0] - origin[0], dy = atom.coordinates[1] - origin[1], dz = atom.coordinates[2] - origin[2];
    return dx * dx + dy * dy + dz * dz <= 16;
  })).map(atom => atom.reference));
}

/** API setup/oracles occur before the fresh browser's timed native actions. */
export async function prepareWorkload(request: APIRequestContext, name: WorkloadName, info: TestInfo): Promise<PreparedWorkload> {
  const identity = measurementIdentity();
  const sourceRoot = identity.sourceRoot;
  if (!sourceRoot) throw new Error("An explicit measured source root is required.");
  const root = resolve(sourceRoot);
  const fixture = name === "navigation30000" ? navigationFixture() : await readFile(resolve(root, pins[name].path));
  if (name === "navigation30000") {
    // Independently generated, fixed-width PDB identity, including insertion A.
    expect(fixture.byteLength).toBe(2370004);
    expect(sha256(fixture)).toBe("030a78a502952c8e4789e044bd320c42b334099c846439b2d0fada0e436d5628");
  } else {
    expect(fixture.byteLength).toBe(pins[name].bytes); expect(sha256(fixture)).toBe(pins[name].sha256);
  }
  if (name === "sdf1000") {
    expect(fixture.toString("utf8").split(/\r?\n/).filter(line => line.trim() === "$$$$")).toHaveLength(1);
    expect(fixture.toString("utf8").trimEnd().endsWith("$$$$")).toBe(true);
  }
  const count = name === "sdf1000" ? 1000 : 1;
  const filename = name === "sdf1000" ? "paired-chromium-10.sdf" : name === "real1STP" ? "1stp.pdb" : "navigation-30000.pdb";
  const created = await request.post("/api/v1/projects", { data: { name: `Workflow baseline ${name} ${info.project.name}` } });
  expect(created.status()).toBe(201); let project = await created.json() as Project;
  for (let offset = 0; offset < count; offset += 50) {
    const form = new FormData(); form.set("expected_revision", String(project.revision)); form.set("generate_3d", "false");
    for (let index = offset; index < Math.min(offset + 50, count); index++) {
      form.append("files", new Blob([new Uint8Array(fixture)]), filename);
    }
    const imported = await request.post(`/api/v1/projects/${project.id}/imports`, { multipart: form });
    expect(imported.status(), await imported.text()).toBe(201); project = (await imported.json() as { project: Project }).project;
  }
  expect(project.entries).toHaveLength(count); expect(new Set(project.entries.map(entry => entry.id)).size).toBe(count);
  const importedSources = project.entries.map(entry => ({ id: entry.id, original: entry.original_artifact_id, current: entry.current_artifact_id }));
  const originalBindings: Record<string, unknown>[] = [], projectionBindings: Record<string, unknown>[] = [], atoms: QualifiedAtom[] = [];
  for (const entry of project.entries) {
    expect(entry.original_artifact_id).toBeTruthy(); expect(entry.current_artifact_id).toBeTruthy();
    const original = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/original`);
    expect(original.ok()).toBe(true); const actual = await original.body(); expect(actual.equals(fixture)).toBe(true);
    originalBindings.push({ entryId: entry.id, originalArtifactId: entry.original_artifact_id, currentArtifactId: entry.current_artifact_id,
      bytes: actual.byteLength, sha256: sha256(actual) });
    const projectionReply = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/structure`, {
      params: { expected_artifact_id: entry.current_artifact_id! },
    });
    expect(projectionReply.ok()).toBe(true); const body = await projectionReply.body(), projection = JSON.parse(body.toString("utf8")) as StructureProjection;
    expect(projection.entry_id).toBe(entry.id); expect(projection.artifact_id).toBe(entry.current_artifact_id);
    expect(projection.projection_state).not.toBe("coordinate-seed");
    expect(projection.structure.atoms.map(atom => atom.id).sort((a,b) => a-b)).toEqual([...entry.atom_ids].sort((a,b) => a-b));
    expect(new Set(projection.structure.atoms.map(atom => atom.id)).size).toBe(entry.atom_count);
    const protein = proteinMembership(projection);
    // All atoms are still checked inside the original whole-case deadline.
    expect(coordinateFailure(entry.id, projection.structure.atoms)).toBeNull();
    for (const atom of projection.structure.atoms) {
      atoms.push({ reference: { structure_id: entry.id, atom_id: atom.id }, coordinates: atom.coordinates,
        element: atom.element, name: atom.name, protein: protein.has(atom.id) });
    }
    projectionBindings.push({ entryId: entry.id, artifactId: entry.current_artifact_id, sha256: sha256(body), bytes: body.byteLength,
      atoms: projection.structure.atoms.length, residues: projection.structure.residues.length, warnings: projection.structure.warnings });
    if (name === "real1STP") expect(projection.structure.atoms).toHaveLength(1001);
    if (name === "navigation30000") {
      expect(projection.structure.atoms).toHaveLength(30000); expect(projection.structure.residues).toHaveLength(10000);
    }
  }
  // Two ordinary API actions hide all entries without changing any coordinates.
  const first = project.entries[0];
  const isolated = await request.post(`/api/v1/projects/${project.id}/entries/${first.id}/isolate`, { data: { expected_revision: project.revision } });
  expect(isolated.ok()).toBe(true); project = await isolated.json() as Project;
  const hidden = await request.post(`/api/v1/projects/${project.id}/entries/${first.id}/visibility`, { data: { expected_revision: project.revision, value: false } });
  expect(hidden.ok()).toBe(true); project = await hidden.json() as Project;
  const lastId = project.entries.at(-1)!.id;
  const locked = await request.post(`/api/v1/projects/${project.id}/entries/${lastId}/lock`, { data: { expected_revision: project.revision, value: true } });
  expect(locked.ok()).toBe(true); project = await locked.json() as Project;
  const preparedRevision = project.revision;
  // Compare canonical GETs across the timed work. Mutation DTOs can serialize
  // freshly assigned timestamps differently from a later persistence read.
  const canonicalReply = await request.get(`/api/v1/projects/${project.id}`);
  expect(canonicalReply.ok()).toBe(true); project = await canonicalReply.json() as Project;
  expect(project.revision).toBe(preparedRevision);
  expect(project.entries.map(entry => ({ id: entry.id, original: entry.original_artifact_id, current: entry.current_artifact_id }))).toEqual(importedSources);
  expect(project.entries.every(entry => !entry.visible)).toBe(true); expect(project.entries.find(entry => entry.id === lastId)!.locked).toBe(true);
  const canonical = ordered(atoms.map(atom => atom.reference)), smallSeed = canonical.slice(0, 1);
  const largeSeed = name === "sdf1000"
    ? ordered(project.entries.map(entry => canonical.find(reference => reference.structure_id === entry.id)!))
    : ordered(atoms.filter(atom => atom.protein && atom.name.trim() === "CA" && atom.element === "C").map(atom => atom.reference));
  expect(smallSeed).toHaveLength(1); expect(largeSeed.length).toBeGreaterThan(1);
  if (name === "sdf1000") expect(largeSeed).toHaveLength(1000);
  if (name === "navigation30000") expect(largeSeed).toHaveLength(10000);
  const expectedCarbon = ordered(atoms.filter(atom => atom.element.toLocaleLowerCase() === "c").map(atom => atom.reference));
  const expectedSmallWithin = within(atoms, smallSeed), expectedLargeWithin = within(atoms, largeSeed);
  const sourceManifest = { name, sourceRoot: root, measurementIdentity: identity,
    ...(identity.kind === "released-source" ? { frozenRuntime: identity.predecessor.commit } : {}),
    fixturePredecessor: identity.predecessor, count,
    input: { filename, bytes: fixture.byteLength, sha256: sha256(fixture), generate3d: false },
    originalBindings, projectionBindings, allEntriesHidden: true, lockedEntry: lastId, coordinateUnits: "angstrom", distance: 4,
    scientificScope: name === "navigation30000" ? "Three observed atoms per residue; navigation/loading only" : name === "sdf1000"
      ? "1000 unchanged identical SDF originals with overlapping coordinates and independent entry identities; repeated-input capacity only" : "Unchanged observed 1STP input",
    preparation: "API originals/projection reads precede workspace navigation and QueryClient construction; server and OS caches may be warm. The Playwright browser/page fixtures already exist; no application QueryClient existed during preparation.",
    seedDefinition: "Canonical first qualified atom; protein-membership carbon atoms named CA, or one canonical atom per independent SDF entry",
    oracle: "Independent full Cartesian binary64 brute force <=16 squared angstroms; no production query helper or membership tolerance", atomCount: atoms.length };
  await writeFile(info.outputPath("workload-manifest.json"), JSON.stringify(sourceManifest, null, 2), { flag: "wx" });
  await writeFile(info.outputPath("workload-oracles.json"), JSON.stringify({ smallSeed, largeSeed, expectedCarbon, expectedSmallWithin, expectedLargeWithin }), { flag: "wx" });
  return { project, expectedKeys: project.entries.map(entry => ["structure", project.id, entry.id, entry.current_artifact_id!] as const),
    smallSeed, largeSeed, expectedCarbon, expectedSmallWithin, expectedLargeWithin, sourceManifest };
}

/** Full immutable-body preservation checks are deliberately after all timings. */
export async function verifyWorkload(request: APIRequestContext, prepared: PreparedWorkload, info: TestInfo): Promise<void> {
  const current = await request.get(`/api/v1/projects/${prepared.project.id}`);
  expect(current.ok()).toBe(true); expect(await current.json()).toEqual(prepared.project);
  const originalBindings = prepared.sourceManifest.originalBindings as {
    entryId: string; originalArtifactId: string; currentArtifactId: string; bytes: number; sha256: string;
  }[];
  const projectionBindings = prepared.sourceManifest.projectionBindings as {
    entryId: string; artifactId: string; bytes: number; sha256: string;
  }[];
  expect(originalBindings).toHaveLength(prepared.project.entries.length);
  expect(projectionBindings).toHaveLength(prepared.project.entries.length);
  const checked = [];
  for (const entry of prepared.project.entries) {
    const originalPin = originalBindings.find(row => row.entryId === entry.id)!;
    const projectionPin = projectionBindings.find(row => row.entryId === entry.id)!;
    expect(originalPin.originalArtifactId).toBe(entry.original_artifact_id);
    expect(originalPin.currentArtifactId).toBe(entry.current_artifact_id);
    expect(projectionPin.artifactId).toBe(entry.current_artifact_id);
    const original = await request.get(`/api/v1/projects/${prepared.project.id}/entries/${entry.id}/original`);
    expect(original.ok()).toBe(true); const originalBody = await original.body();
    expect(originalBody.byteLength).toBe(originalPin.bytes); expect(sha256(originalBody)).toBe(originalPin.sha256);
    const projection = await request.get(`/api/v1/projects/${prepared.project.id}/entries/${entry.id}/structure`, {
      params: { expected_artifact_id: entry.current_artifact_id! },
    });
    expect(projection.ok()).toBe(true); const projectionBody = await projection.body();
    expect(projectionBody.byteLength).toBe(projectionPin.bytes); expect(sha256(projectionBody)).toBe(projectionPin.sha256);
    checked.push({ entryId: entry.id, originalSha256: originalPin.sha256, projectionSha256: projectionPin.sha256 });
  }
  await writeFile(info.outputPath("post-timing-preservation.json"), JSON.stringify({
    projectUnchanged: true, checked, scope: "Exact project DTO and original/qualified projection bodies; API verification after every measured chain completed",
  }, null, 2), { flag: "wx" });
}
