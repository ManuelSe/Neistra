import { writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Project } from "../../../apps/web/src/api/types";
import { appRetirementProof, retireActiveApp, retirementNegativeControls } from "./activeFairness";
import { browserRoot, immutableSession, metadata, openApp, resultRoot } from "./browserBaseline";
import { assertCanonicalProjectUnchanged } from "./projectCheckpoint";
import { assertProtocolBounds, captureCanonicalProject, freshApplicationStore, observe, registry } from "./workloads";
import { assertBoundaryAdmission, assertBoundaryArtifactsUnchanged, ATOM_BOUNDARY_TITLE,
  boundaryAdmissionNegativeControls, prepareBoundaryFixture, productionAdmissionSource } from "./atomBoundary";

test(ATOM_BOUNDARY_TITLE, async ({ page, request }, info) => {
  test.setTimeout(180_000);
  const evidence: Record<string, unknown> = {}, failures: unknown[] = [], traffic = observe(page);
  let appAttempted = false;
  try {
    const baseline = await metadata(info); expect(baseline.implementation).toBe("entry-filters162");
    evidence.prerequisite = baseline; evidence.admissionSource = await productionAdmissionSource(info);
    await freshApplicationStore(request, info);
    const definitions = await registry(request); evidence.registry = definitions;
    const prepared = await prepareBoundaryFixture(request, info); evidence.fixture = prepared;
    const project = prepared.project, checkpoint = await captureCanonicalProject(request, project, info, "post-import");
    evidence.canonicalBefore = checkpoint;
    appAttempted = true; await openApp(page, project, info.project.name === "mobile-chromium");
    await expect.poll(() => page.locator(`${resultRoot} .entry-row`).evaluateAll(nodes => nodes.map(node => node.getAttribute("data-entry-id"))))
      .toEqual(project.entries.map(entry => entry.id));
    const initial = await immutableSession(page); expect(initial.projectId).toBe(project.id);
    expect(initial.selection).toMatchObject({ schema_version: 1, atoms: [] }); expect(initial.inspectionOrder).toBeNull(); expect(initial.inspectedEntryId).toBeNull();
    evidence.initialSession = initial;
    await traffic.drain();
    expect(traffic.records.filter(row => new URL(row.url).pathname.startsWith(`/api/v1/projects/${project.id}/ligand-properties`))).toEqual([]);
    const root = page.locator(browserRoot).getByRole("region", { name: "Entry filters", exact: true });
    const toggle = root.getByRole("button", { name: /^Filters / });
    if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
    await root.getByRole("combobox", { name: "Add property", exact: true }).selectOption("carbon_count");
    const range = root.locator('[data-filter-property="carbon_count"]');
    await range.getByRole("textbox", { name: "Carbon atoms Min", exact: true }).fill("2");
    await range.getByRole("textbox", { name: "Carbon atoms Max", exact: true }).fill("3");
    const started = performance.now(); await range.getByRole("checkbox", { name: "Enable Carbon atoms", exact: true }).check();
    for (const [name, count] of [["Matching", 3], ["Excluded", 0], ["Pending", 0], ["Unavailable", 2]] as const) {
      await expect(root.locator(".entry-filters-summary dt").filter({ hasText: new RegExp(`^${name}$`) }).locator("..").locator("dd"))
        .toHaveText(String(count), { timeout: 90_000 });
    }
    await expect(root.locator(".entry-filters-update > span")).toHaveText("Updates idle");
    evidence.activationThroughVisibleTerminalMs = performance.now() - started;
    await expect.poll(() => page.locator(`${resultRoot} .entry-row`).evaluateAll(nodes => nodes.map(node => node.getAttribute("data-entry-id"))))
      .toEqual([project.entries[0].id, project.entries[2].id, project.entries[4].id]);
    await expect.poll(async () => {
      await traffic.drain(); const proof = appRetirementProof(traffic.records);
      return proof.length === 1 && proof.every(item => item.confirmed);
    }, { timeout: 15_000 }).toBe(true);
    await traffic.drain(); assertProtocolBounds(traffic.records);
    evidence.admission = assertBoundaryAdmission(project, definitions, traffic.records);
    evidence.syntheticOracleControls = boundaryAdmissionNegativeControls(project, definitions, traffic.records);
    evidence.retirementOracleControls = retirementNegativeControls(traffic.records);
    expect(await immutableSession(page)).toEqual(initial);
    await root.getByRole("button", { name: "Clear property filters", exact: true }).click();
    await expect.poll(() => page.locator(`${resultRoot} .entry-row`).evaluateAll(nodes => nodes.map(node => node.getAttribute("data-entry-id"))))
      .toEqual(project.entries.map(entry => entry.id));
    for (const [name, count] of [["Matching", 5], ["Excluded", 0], ["Pending", 0], ["Unavailable", 0]] as const) {
      await expect(root.locator(".entry-filters-summary dt").filter({ hasText: new RegExp(`^${name}$`) }).locator("..").locator("dd")).toHaveText(String(count));
    }
    expect(await immutableSession(page)).toEqual(initial);
    const after = await request.get(`/api/v1/projects/${project.id}`); expect(after.ok()).toBe(true);
    const actual = await after.json() as Project; assertCanonicalProjectUnchanged(checkpoint, actual);
    evidence.canonicalAfter = actual; evidence.artifactsUnchanged = await assertBoundaryArtifactsUnchanged(request, prepared);
    await traffic.drain(); evidence.finalAdmission = assertBoundaryAdmission(project, definitions, traffic.records);
    evidence.completedNativeWorkflow = true;
  } catch (error) { failures.push(error); }
  finally {
    if (appAttempted && !page.isClosed()) {
      try { evidence.terminalVisit = await retireActiveApp(page, request, traffic); } catch (error) { failures.push(error); }
    }
    try { await traffic.drain(); } catch (error) { failures.push(error); }
    evidence.traffic = traffic.records;
    evidence.failures = failures.map(error => error instanceof Error ? `${error.name}: ${error.message}` : String(error));
    evidence.scope = "Actual App admission/source boundary/progress only; giant scientific outcomes remain unavailable. Outer process/port closure, exact raw copies and ordinary worker/private source/producer replay remain required. No fullfeature/default/strict-host claim.";
    try { await writeFile(info.outputPath("atom-boundary-evidence.json"), JSON.stringify(evidence, null, 2), { flag: "wx" }); }
    catch (error) { failures.push(error); }
  }
  if (failures.length > 1) throw new AggregateError(failures, "Atom boundary workflow or retirement/evidence failed.");
  if (failures.length === 1) throw failures[0];
});
