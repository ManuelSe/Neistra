import type { Project } from "../../../apps/web/src/api/types";
import { assertCanonicalProjectUnchanged } from "./projectCheckpoint";
import { writeFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { currentRows, ForeignOwners, fullReport, PublicTraffic, waitReports } from "./foreignPins";
import { entryFor, importProofVariants, sameScientificReport } from "./proofEnvelope";
import { captureCanonicalProject, freshApplicationStore, registry } from "./workloads";

// This fresh-store scientific identity component is explicit and mandatory when
// selected. It does not mount an App or claim a private committed-envelope join.
test("qualifies three genuine raw-source proofs for one scientific descriptor content", async ({ request }, info) => {
  test.setTimeout(180_000);
  const traffic = new PublicTraffic(request, info), failures: unknown[] = [];
  let owners: ForeignOwners | undefined;
  const evidence: Record<string, unknown> = { schema: "entry-filter-proof-envelope-native-v1",
    run: { dataDirectory: process.env.NEISTRA_E2E_DATA_DIR, runner: info.project.name, exactTitle: info.title,
      tracePath: process.env.NEISTRA_PROPERTY_WORKER_TRACE ?? null },
    annotationField: "NEISTRA_QUALIFICATION_PADDING", nativeWorkflow: "INCOMPLETE", finalCommittedJoin: "PENDING",
    scope: "Exactly three short public SD annotation variants, actual producer qualification and retained READ reports. Private committed proof associations require a separate closed-copy join.",
    limits: "No 1024-proof acceptance, locator eviction, near128KiB envelope, 16MiB saturation, pin pressure, latency or production policy claim." };
  try {
    const data = process.env.NEISTRA_E2E_DATA_DIR;
    expect(data && isAbsolute(data)).toBe(true);
    expect(process.env.NEISTRA_PROPERTY_WORKER_TRACE).toBe(resolve(data!, "qualification/worker-turns.jsonl"));
    expect(process.env.NEISTRA_ENTRY_FILTER_CACHE_TRACE).toBeUndefined();
    await freshApplicationStore(request, info);
    const definitions = await registry(request), descriptorIds = definitions.definitions.map(item => item.id);
    const prepared = await importProofVariants(request, info), { project, variants } = prepared;
    const canonicalBefore = await captureCanonicalProject(request, project, info, "post-import",
      () => traffic.json<Project>("project-canonical-before", "GET", `/api/v1/projects/${project.id}`));
    evidence.canonicalPreservationBefore = canonicalBefore;
    Object.assign(evidence, { projectId: project.id, project, frozen: prepared.frozen, registry: definitions, variants });
    owners = new ForeignOwners(traffic, descriptorIds);
    for (const variant of variants) {
      const entry = entryFor(project, variant);
      const before = await currentRows(traffic, `before-${variant.label}`, project, [entry], descriptorIds, definitions);
      expect(before).toHaveLength(1); expect(before[0].report, "A new genuine raw source has not yet been independently qualified.").toBeNull();
      const owner = await owners.allocate(project, [entry], `proof-${variant.label}`);
      const reports = await waitReports(traffic, project, [entry], descriptorIds, definitions, owners, `qualified-${variant.label}`);
      const report = reports.get(entry.id); if (!report) throw new Error("Actual qualified report is missing.");
      variant.report = report;
      if (variants[0].report) sameScientificReport(report, variants[0].report, definitions);
      await owners.release(owner, `retire-${variant.label}`);
    }
    const first = variants[0], reread = await currentRows(traffic, "reread-first", project, [entryFor(project, first)], descriptorIds, definitions);
    const repeated = fullReport(reread[0], descriptorIds);
    if (!first.report) throw new Error("The initial qualified report is absent.");
    sameScientificReport(repeated, first.report, definitions);
    evidence.firstSourceReread = { source: first.source, report: repeated, qualification: "Final private capture/proof count must remain exactly three after closed-copy analysis." };
    expect(new Set(variants.map(item => item.report?.input_hash)).size).toBe(1);
    const canonical = await request.get(`/api/v1/projects/${project.id}`); expect(canonical.ok()).toBe(true);
    const finalProject = await canonical.json() as Project; evidence.canonicalPreservationAfter = finalProject;
    assertCanonicalProjectUnchanged(canonicalBefore, finalProject);
    evidence.nativeWorkflow = "COMPLETED_PENDING_RETIREMENT";
  } catch (error) { failures.push(error); }
  finally {
    if (owners) { try { await owners.finish(); } catch (error) { failures.push(error); } }
    evidence.consumers = owners?.snapshot() ?? []; evidence.allocationAttempts = owners?.allocationAttempts ?? [];
    evidence.traffic = traffic.records; evidence.failures = failures.map(error => String(error));
    if (!failures.length) evidence.nativeWorkflow = "PASS";
    try { await writeFile(info.outputPath("proof-envelope-evidence.json"), JSON.stringify(evidence, null, 2)); }
    catch (error) { failures.push(error); }
  }
  if (failures.length > 1) throw new AggregateError(failures, "Proof qualification, retirement or evidence retention failed.");
  if (failures.length === 1) throw failures[0];
});
