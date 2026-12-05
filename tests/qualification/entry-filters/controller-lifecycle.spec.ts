import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import type { Project } from "../../../apps/web/src/api/types";
import { assertCanonicalProjectUnchanged, type CanonicalProjectCheckpoint } from "./projectCheckpoint";
import { assertStoppedCurrentRows } from "./rowOracle";
import type { PropertyAggregate, PropertyDemand, PropertyRequest } from "../../../apps/web/src/ligandProperties/types";
import type { HarnessRetirement } from "../../../apps/web/src/test/entryFilterAcquisitionHarness";
import { action, confirmKnownOwners, countDescriptorIds, descriptorIds, emptyPreferences, exactRelease, experimentalPolicy,
  finishCase, gateRequest, noReplacement, normalizedSource, open, publishActualStoppedEdit, qualifyRecordedRead,
  releaseSequence, rememberRuntime, sameRuntime, stoppedEditCohort, verifyCurrent, waitSettled, within,
  type GateObservation, type RequestGate } from "./controllerLifecycle";
import { ForeignOwners, PublicTraffic, currentRows, fullReport, waitReports } from "./foreignPins";
import { allocationRecords, captureCanonicalProject, demandRecords, digest, freshApplicationStore, importCohort, inspect, mount, observe, readRecords, registry, source,
  type TrafficRecord } from "./workloads";

function recoveryReadFirst(records: readonly TrafficRecord[], project: Project, retryStartedAt: number, retirementDeliveryStartedAt: number) {
  const relevant = records.filter(row => row.requestAt >= retryStartedAt);
  const reads = readRecords(relevant).filter(row => new URL(row.url).pathname === `/api/v1/projects/${project.id}/ligand-properties/read`);
  expect(reads.length, "The one explicit Retry must obtain current READ evidence.").toBeGreaterThan(0);
  const replacements = allocationRecords(relevant);
  for (const allocation of replacements) {
    expect(allocation.requestAt).toBeGreaterThanOrEqual(retirementDeliveryStartedAt);
    expect(reads.some(read => read.requestAt < allocation.requestAt)).toBe(true);
  }
  return { reads, replacements,
    scope: "Qualified current warm READ reuse during the hold is permitted when no replacement demand is needed. Any new owner is fenced by exact retirement and current READ-first evidence. The separate genuine failed/cache-miss oracle requires a fresh postproof READ." };
}

function beforeIssuedExpiry(acceptedPut: GateObservation, remainingObservationMs: number) {
  const expiresAt = (JSON.parse(acceptedPut.responseBody!) as PropertyAggregate).expires_at;
  expect(expiresAt).toBeTruthy(); const expires = Date.parse(expiresAt!), observedAt = Date.now();
  expect(Number.isFinite(expires)).toBe(true); expect(Number.isSafeInteger(remainingObservationMs) && remainingObservationMs >= 0).toBe(true);
  expect(observedAt + remainingObservationMs, "This ACK-specific experiment must finish its hold window before the real issued expiry.").toBeLessThan(expires);
  return { expiresAt, observedAt, remainingObservationMs,
    scope: "Fixture window precondition only; elapsed time does not certify release. This case still requires the exact DELETE acknowledgement." };
}

// One exact title and runner per fresh store. These controlled faults qualify
// the real retained owner; no campaign here chooses timing/admission defaults.
test("keeps one actual mutation lane through an unaccepted PUT, Stop, Retry and project ABA", async ({ page, request }, info) => {
  test.setTimeout(600_000);
  const policy = experimentalPolicy(), traffic = observe(page), gates: RequestGate[] = [], failures: unknown[] = [];
  const evidence: Record<string, unknown> = { experimental: policy };
  let project: Project | undefined;
  let preservation: CanonicalProjectCheckpoint | undefined;
  try {
    await freshApplicationStore(request, info);
    project = (await importCohort(request, "repeated", 100, info)).project;
    preservation = await captureCanonicalProject(request, project, info, "post-import");
    evidence.canonicalPreservationBefore = preservation;
    const emptyResponse = await request.post("/api/v1/projects", { data: { name: "Lifecycle empty alternate visit" } });
    expect(emptyResponse.ok()).toBe(true); const alternate = await emptyResponse.json() as Project;
    expect(alternate.entries).toHaveLength(0);
    const put = await gateRequest(page, project, { method: "PUT", resource: "consumer", phase: "before" }); gates.push(put);
    const deletion = await gateRequest(page, project, { method: "DELETE", resource: "consumer", phase: "after" }); gates.push(deletion);
    await mount(page, { experimental: policy, descriptorIds });
    evidence.initialPublication = await open(page, project.id);
    const unforwarded = await within(put.blocked, "first unaccepted PUT");
    expect(unforwarded.acceptedAt).toBeUndefined(); expect(unforwarded.responseBody).toBeUndefined();
    const originalId = new URL(unforwarded.url).pathname.split("/").at(-1)!;
    await traffic.drain(); expect(allocationRecords(traffic.records)).toHaveLength(1);
    const allocation = JSON.parse(allocationRecords(traffic.records)[0].responseBody!) as PropertyAggregate;
    expect(allocation.consumer_id).toBe(originalId); expect(allocation.sequence).toBe(0);
    await rememberRuntime(page, true);
    await action(page, "stop"); await action(page, "retry");
    await action(page, "deactivate"); await action(page, "activate");
    evidence.alternateVisit = await open(page, alternate.id);
    const reentryOffset = traffic.records.length;
    evidence.reentry = await open(page, project.id);
    expect(await sameRuntime(page)).toBe(true);
    const rejected = await page.evaluate(actual => {
      try {
        window.entryFilterAcquisitionTest!.current!.publishProject(window.entryFilterLifecycleTicket!, actual);
        return { rejected: false, name: null };
      } catch (error) { return { rejected: true, name: error instanceof Error ? error.name : null }; }
    }, project);
    expect(rejected).toEqual({ rejected: true, name: "AbortError" });
    const staleAttempt = (await inspect(page)).lastPublicationAttempt;
    expect(staleAttempt).toMatchObject({ outcome: "retired", reason: "retired_authority", capturedProjectId: project.id });
    evidence.stalePublication = { rejected, attempt: staleAttempt };
    evidence.beforeForwarding = await noReplacement(page, traffic, 1, 1, policy);
    expect(put.isHeld()).toBe(true);
    expect((await inspect(page)).lease).toMatchObject({ consumerId: originalId, mutation: "demand" });
    put.release(); const accepted = await within(put.done, "forwarded original PUT");
    expect(accepted.status).toBe(200);
    const demand = JSON.parse(accepted.requestBody!) as PropertyDemand;
    expect(JSON.parse(accepted.responseBody!) as PropertyAggregate).toMatchObject({ consumer_id: originalId, sequence: demand.sequence, project_id: project.id });
    const oldDelete = await within(deletion.blocked, "old owner DELETE acknowledgement");
    const releaseProof = exactRelease(oldDelete);
    expect(releaseProof.consumerId).toBe(originalId); expect(releaseProof.sequence).toBeGreaterThan(demand.sequence);
    await traffic.drain(); expect(allocationRecords(traffic.records)).toHaveLength(1); expect(demandRecords(traffic.records)).toHaveLength(1);
    deletion.release(); const delivered = await within(deletion.done, "old owner exact DELETE delivery");
    evidence.originalOwnership = { unforwarded, accepted, releaseProof, delivered };
    evidence.current = await verifyCurrent(page, request, project);
    await traffic.drain();
    const currentReads = readRecords(traffic.records.slice(reentryOffset));
    expect(currentReads.length).toBeGreaterThan(0);
    const replacement = allocationRecords(traffic.records).slice(1);
    for (const row of replacement) {
      expect(row.requestAt).toBeGreaterThanOrEqual(delivered.deliveryStartedAt!);
      expect(currentReads.some(read => read.requestAt < row.requestAt)).toBe(true);
    }
    expect(await sameRuntime(page)).toBe(true);
    evidence.currentVisitReads = currentReads;
    evidence.reuseScope = "The ABA visit may qualify current cached values before retirement by independent READ; only replacement mutations require exact old retirement. No stale publication ticket is reused.";
  } catch (error) { failures.push(error); }
  await finishCase(page, request, info, project, preservation, traffic, gates, evidence, failures);
});

test("preserves qualified cells on Stop and fences Retry behind an accepted but undelivered DELETE acknowledgement", async ({ page, request }, info) => {
  test.setTimeout(600_000);
  const policy = experimentalPolicy(), traffic = observe(page), gates: RequestGate[] = [], failures: unknown[] = [];
  const evidence: Record<string, unknown> = { experimental: policy };
  let project: Project | undefined, preferences: Awaited<ReturnType<typeof emptyPreferences>> | undefined;
  let preservation: CanonicalProjectCheckpoint | undefined;
  let expandedReadCount = 0, retiredRead = false;
  try {
    await freshApplicationStore(request, info); preferences = await emptyPreferences(request);
    evidence.preferenceBoundary = { original: preferences.original, changed: preferences.changed };
    project = (await importCohort(request, "repeated", 100, info)).project;
    preservation = await captureCanonicalProject(request, project, info, "post-import");
    evidence.canonicalPreservationBefore = preservation;
    await mount(page, { experimental: policy, descriptorIds: ["heavy_atom_count"] });
    await open(page, project.id); evidence.seed = await verifyCurrent(page, request, project, ["heavy_atom_count"]);
    const seed = evidence.seed as Awaited<ReturnType<typeof verifyCurrent>>;
    for (const aggregate of seed.qualification.reports) for (const row of aggregate.entries) expect(row.report?.coverage).not.toContain("tpsa");
    const baseline = seed.qualification.observed;
    expect(baseline.every(row => row.state === "current" && row.values.every(cell => cell.state === "ready"))).toBe(true);
    await rememberRuntime(page);
    const read = await gateRequest(page, project, { method: "POST", resource: "read", phase: "after",
      select: value => {
        if (value.body === null || !(JSON.parse(value.body) as PropertyRequest).descriptor_ids.includes("tpsa")) return false;
        // Deliver the initial genuine partial READ so real demand can begin.
        // Hold the next actual READ before any new numbers reach the matrix.
        expandedReadCount++; return expandedReadCount === 2;
      },
      allowRetiredReadAbort: () => retiredRead }); gates.push(read);
    const put = await gateRequest(page, project, { method: "PUT", resource: "consumer", phase: "after" }); gates.push(put);
    const deletion = await gateRequest(page, project, { method: "DELETE", resource: "consumer", phase: "after" }); gates.push(deletion);
    await page.evaluate(ids => { window.entryFilterAcquisitionTest!.current!.setDependencies(ids); }, descriptorIds);
    const acceptedPut = await within(put.blocked, "real expanded-coverage PUT acceptance");
    const heldRead = await within(read.blocked, "actual expanded-coverage READ before Stop");
    expect(acceptedPut.status).toBe(200); expect(heldRead.status).toBe(200);
    const selectedIds = (JSON.parse(heldRead.requestBody!) as PropertyRequest).entries.slice(0, 16).map(value => value.entry_id);
    expect(selectedIds.length).toBeGreaterThan(0);
    const beforeStop = await inspect(page, selectedIds);
    expect(beforeStop.selected.some(row => row.values.find(value => value.descriptorId === "tpsa")?.state === "pending")).toBe(true);
    retiredRead = true; await action(page, "stop");
    const stopped = await inspect(page, selectedIds);
    for (const row of stopped.selected) {
      const previous = baseline.find(item => item.entryId === row.entryId)!;
      expect(row.values.find(value => value.descriptorId === "heavy_atom_count")).toEqual(previous.values[0]);
      const formerTpsa = beforeStop.selected.find(item => item.entryId === row.entryId)!.values.find(value => value.descriptorId === "tpsa")!;
      expect(row.values.find(value => value.descriptorId === "tpsa")).toEqual(formerTpsa.state === "ready" ? formerTpsa
        : { descriptorId: "tpsa", state: "unavailable", value: null });
    }
    expect(await sameRuntime(page)).toBe(true); evidence.stopped = { baseline, beforeStop, stopped, heldRead, acceptedPut };
    read.release(); await read.finish(); put.release(); await within(put.done, "retired PUT acknowledgement delivery");
    const acceptedDelete = await within(deletion.blocked, "actual DELETE acceptance before ACK delivery");
    const releaseProof = exactRelease(acceptedDelete);
    expect(releaseProof.consumerId).toBe(new URL(acceptedPut.url).pathname.split("/").at(-1));
    expect(releaseProof.sequence).toBeGreaterThan((JSON.parse(acceptedPut.requestBody!) as PropertyDemand).sequence);
    const afterRetiredReplies = await inspect(page, selectedIds);
    expect(afterRetiredReplies.selected, "Actual late READ/PUT replies cannot resume stopped cells.").toEqual(stopped.selected);
    evidence.afterRetiredReplies = afterRetiredReplies;
    await traffic.drain(); const dependencyFence = traffic.records.length;
    await page.evaluate(() => { window.entryFilterAcquisitionTest!.current!.remountPresenter(); });
    await expect.poll(async () => (await inspect(page)).presenterGeneration).toBe(afterRetiredReplies.presenterGeneration + 1);
    await page.evaluate(() => { window.entryFilterAcquisitionTest!.current!.setDependencies(["heavy_atom_count"]); });
    // Observe the committed middle dependency set before restoring TPSA.
    await expect.poll(async () => (await inspect(page, selectedIds)).selected.every(row =>
      row.values.length === 1 && row.values[0].descriptorId === "heavy_atom_count")).toBe(true);
    const heavyOnly = await inspect(page, selectedIds);
    for (const row of heavyOnly.selected) expect(row.values).toEqual(stopped.selected.find(old => old.entryId === row.entryId)!.values
      .filter(value => value.descriptorId === "heavy_atom_count"));
    await page.evaluate(ids => { window.entryFilterAcquisitionTest!.current!.setDependencies(ids); }, descriptorIds);
    await expect.poll(async () => (await inspect(page, selectedIds)).selected).toEqual(stopped.selected);
    expect(2 * policy.pollMs + 100).toBeLessThanOrEqual(30_000);
    await page.waitForTimeout(2 * policy.pollMs + 100); await traffic.drain();
    const dependencyTraffic = traffic.records.slice(dependencyFence);
    expect(readRecords(dependencyTraffic)).toEqual([]); expect(demandRecords(dependencyTraffic)).toEqual([]);
    expect(allocationRecords(dependencyTraffic)).toEqual([]);
    expect(deletion.isHeld()).toBe(true); expect(await sameRuntime(page)).toBe(true);
    evidence.stoppedDependencyAndPresenterChanges = { heavyOnly, restored: await inspect(page, selectedIds), dependencyTraffic,
      scope: "Real both-to-heavy-only-to-both commits and presenter remount while stopped cannot initiate a new READ, PUT or allocation. Already issued held requests precede this fence." };
    await traffic.drain(); const allocations = allocationRecords(traffic.records).length, demands = demandRecords(traffic.records).length;
    evidence.beforeHeldRetryWindow = beforeIssuedExpiry(acceptedPut, 2 * policy.pollMs + 100);
    const retryStartedAt = performance.now(); await action(page, "retry");
    evidence.retryWhileAckHeld = await noReplacement(page, traffic, allocations, demands, policy);
    expect(deletion.isHeld()).toBe(true); expect((await inspect(page)).lease).toMatchObject({ consumerId: releaseProof.consumerId, mutation: "release" });
    evidence.afterHeldRetryWindow = beforeIssuedExpiry(acceptedPut, 0);
    deletion.release(); const delivered = await within(deletion.done, "exact original DELETE ACK delivery");
    evidence.retirementFence = { acceptedDelete, delivered, releaseProof };
    evidence.current = await verifyCurrent(page, request, project);
    await traffic.drain(); evidence.readFirst = recoveryReadFirst(traffic.records, project, retryStartedAt, delivered.deliveryStartedAt!);
    evidence.ownerProof = confirmKnownOwners(traffic.records);
    expect(await sameRuntime(page)).toBe(true);
  } catch (error) { failures.push(error); }
  await finishCase(page, request, info, project, preservation, traffic, gates, evidence, failures, preferences);
});

test("retries a genuinely lost DELETE acknowledgement at its reserved sequence before one Retry recovers", async ({ page, request }, info) => {
  test.setTimeout(600_000);
  const policy = experimentalPolicy(), traffic = observe(page), gates: RequestGate[] = [], failures: unknown[] = [];
  const evidence: Record<string, unknown> = { experimental: policy };
  let project: Project | undefined, firstDeleteAccepted = false;
  let preservation: CanonicalProjectCheckpoint | undefined;
  try {
    await freshApplicationStore(request, info);
    project = (await importCohort(request, "repeated", 100, info)).project;
    preservation = await captureCanonicalProject(request, project, info, "post-import");
    evidence.canonicalPreservationBefore = preservation;
    const put = await gateRequest(page, project, { method: "PUT", resource: "consumer", phase: "after" }); gates.push(put);
    const lostDelete = await gateRequest(page, project, { method: "DELETE", resource: "consumer", phase: "abort-after",
      accepted: () => { firstDeleteAccepted = true; } }); gates.push(lostDelete);
    // Registered last so the first request falls back to lostDelete, while its
    // actual retry is intercepted before the idempotent real server call.
    const retriedDelete = await gateRequest(page, project, { method: "DELETE", resource: "consumer", phase: "before",
      select: () => firstDeleteAccepted }); gates.push(retriedDelete);
    await mount(page, { experimental: policy, descriptorIds });
    await open(page, project.id); const acceptedPut = await within(put.blocked, "initial accepted demand before Stop");
    evidence.beforeLostAckWindow = beforeIssuedExpiry(acceptedPut, policy.releaseRetryMs + 2 * policy.pollMs + 100);
    await rememberRuntime(page); await action(page, "stop");
    put.release(); await within(put.done, "initial demand reply after Stop");
    const lost = await within(lostDelete.done, "genuine DELETE acceptance with aborted reply");
    const originalRelease = exactRelease(lost); expect(lost.intentionallyAborted).toBe(true);
    await expect.poll(async () => {
      await traffic.drain();
      return traffic.records.some(row => row.method === "DELETE" && row.url === lost.url && !!row.error && row.responseBody === undefined);
    }).toBe(true);
    const beforeRetryDispatch = await inspect(page);
    const retried = await within(retriedDelete.blocked, "same reserved DELETE retry", Math.min(120_000, policy.releaseRetryMs + 45_000));
    expect(retried.acceptedAt).toBeUndefined(); expect(retried.responseBody).toBeUndefined();
    expect(new URL(retried.url).pathname).toBe(new URL(lost.url).pathname);
    expect(releaseSequence(retried)).toBe(originalRelease.sequence);
    expect(originalRelease.sequence).toBeGreaterThan((JSON.parse(acceptedPut.requestBody!) as PropertyDemand).sequence);
    await traffic.drain(); const allocations = allocationRecords(traffic.records).length, demands = demandRecords(traffic.records).length;
    const retryStartedAt = performance.now(); await action(page, "retry");
    evidence.noReplacementDuringRetry = await noReplacement(page, traffic, allocations, demands, policy);
    expect(retriedDelete.isHeld()).toBe(true);
    expect((await inspect(page)).lease).toMatchObject({ consumerId: originalRelease.consumerId, mutation: "release" });
    evidence.afterLostAckWindow = beforeIssuedExpiry(acceptedPut, 0);
    retriedDelete.release(); const delivered = await within(retriedDelete.done, "same reserved DELETE actual acknowledgement");
    const retryRelease = exactRelease(delivered); expect(retryRelease.sequence).toBe(originalRelease.sequence);
    evidence.lostAcknowledgement = { acceptedPut, lost, originalRelease, beforeRetryDispatch, retried, delivered, retryRelease,
      scope: "The first real DELETE reached the server but its reply was deliberately aborted. The later same-sequence request supplies client retirement proof. Raw failed transport and the real retry are retained; no transient state is claimed without a snapshot, and elapsed time is not release proof." };
    evidence.current = await verifyCurrent(page, request, project);
    await traffic.drain(); evidence.readFirst = recoveryReadFirst(traffic.records, project, retryStartedAt, delivered.deliveryStartedAt!);
    evidence.ownerProof = confirmKnownOwners(traffic.records); expect(await sameRuntime(page)).toBe(true);
  } catch (error) { failures.push(error); }
  await finishCase(page, request, info, project, preservation, traffic, gates, evidence, failures);
});

test("quarantines a genuinely lost allocation through same-runtime recovery and requires document reload", async ({ page, request }, info) => {
  test.setTimeout(600_000);
  const policy = experimentalPolicy(), traffic = observe(page), gates: RequestGate[] = [], failures: unknown[] = [];
  const evidence: Record<string, unknown> = { experimental: policy };
  let project: Project | undefined, captured: { id: string; projectId: string; record: GateObservation } | undefined;
  let preservation: CanonicalProjectCheckpoint | undefined;
  let externalRelease: { consumer_id: string; sequence: number; released: boolean } | undefined;
  let failedAllocation: TrafficRecord | undefined;
  const operatorCleanup = async () => {
    if (!captured || externalRelease) return;
    const path = `/api/v1/projects/${captured.projectId}/ligand-properties/consumers/${captured.id}?sequence=1`;
    const response = await request.delete(path), body: unknown = await response.json();
    expect(response.status()).toBe(200); expect(body).toEqual({ consumer_id: captured.id, sequence: 1, released: true });
    externalRelease = body as { consumer_id: string; sequence: number; released: boolean };
    evidence.externalOperatorCleanup = { path, response: body,
      scope: "Fixture-only captured server ID; never delivered to the original client. This is not in-place client recovery." };
  };
  try {
    await freshApplicationStore(request, info);
    project = (await importCohort(request, "repeated", 100, info)).project;
    preservation = await captureCanonicalProject(request, project, info, "post-import");
    evidence.canonicalPreservationBefore = preservation;
    const currentProject = project;
    const allocation = await gateRequest(page, project, { method: "POST", resource: "allocate", phase: "abort-after", accepted: actual => {
      expect(actual.status).toBe(200);
      const body = JSON.parse(actual.responseBody!) as PropertyAggregate;
      expect(body.project_id).toBe(currentProject.id); expect(body.sequence).toBe(0); expect(body.entries).toEqual([]);
      expect(body.consumer_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
      captured = { id: body.consumer_id!, projectId: currentProject.id, record: actual };
    } }); gates.push(allocation);
    await mount(page, { experimental: policy, descriptorIds });
    await open(page, project.id);
    const lostAllocation = await within(allocation.done, "actual accepted allocation with deliberately lost reply");
    const originalServerId = (JSON.parse(lostAllocation.responseBody!) as PropertyAggregate).consumer_id!;
    await expect.poll(async () => (await inspect(page)).lease.state).toBe("allocation_uncertain");
    await traffic.drain(); expect(allocationRecords(traffic.records)).toHaveLength(1);
    failedAllocation = allocationRecords(traffic.records)[0];
    await expect.poll(() => allocationRecords(traffic.records)[0]?.error).toBeTruthy();
    expect(failedAllocation.responseBody).toBeUndefined();
    expect(demandRecords(traffic.records)).toHaveLength(0);
    await rememberRuntime(page, true);
    const alternateResponse = await request.post("/api/v1/projects", { data: { name: "Quarantined alternate visit" } });
    expect(alternateResponse.ok()).toBe(true); const alternate = await alternateResponse.json() as Project;
    await action(page, "stop"); await action(page, "retry");
    await action(page, "deactivate"); await action(page, "activate");
    await open(page, alternate.id); await open(page, project.id);
    evidence.quarantineBeforeExternalCleanup = await noReplacement(page, traffic, 1, 0, policy);
    expect((await inspect(page)).lease.state).toBe("allocation_uncertain"); expect(await sameRuntime(page)).toBe(true);
    await operatorCleanup();
    await action(page, "retry");
    evidence.quarantineAfterExternalCleanup = await noReplacement(page, traffic, 1, 0, policy);
    expect((await inspect(page)).lease.state).toBe("allocation_uncertain");
    // Capture every recovery observation while this facade is still live.
    evidence.originalLiveRuntime = { snapshot: await inspect(page), sameRuntime: await sameRuntime(page),
      allocation: captured, failedTransport: failedAllocation, readOnlyRequests: readRecords(traffic.records) };
    const uncertain: HarnessRetirement = await page.evaluate(() => window.entryFilterAcquisitionTest!.current!.dispose());
    expect(uncertain).toMatchObject({ status: "uncertain", state: "allocation_uncertain", retained: true });
    evidence.uncertainRetirement = uncertain;
    const refused = await page.evaluate(async options => {
      try { await window.entryFilterAcquisitionTest!.mount("entry-filter-harness", options); return { refused: false, error: null }; }
      catch (error) { return { refused: true, error: error instanceof Error ? error.message : String(error) }; }
    }, { experimental: policy, descriptorIds });
    expect(refused.refused).toBe(true); expect(refused.error).toContain("Retire the existing harness");
    expect(await sameRuntime(page)).toBe(true); evidence.sameDocumentMountRefusal = refused;
    await traffic.drain(); expect(allocationRecords(traffic.records)).toHaveLength(1);
    const reloadOffset = traffic.records.length;
    const previousTimeOrigin = await page.evaluate(() => performance.timeOrigin);
    await page.reload(); await page.waitForFunction(() => window.entryFilterAcquisitionTest !== undefined);
    expect(await page.evaluate(() => window.entryFilterLifecycleRuntime === undefined)).toBe(true);
    await page.evaluate(async options => { await window.entryFilterAcquisitionTest!.mount("entry-filter-harness", options); }, { experimental: policy, descriptorIds });
    await open(page, project.id);
    evidence.afterExplicitReload = await verifyCurrent(page, request, project);
    await traffic.drain(); const recovered = traffic.records.slice(reloadOffset);
    expect(readRecords(recovered).length).toBeGreaterThan(0);
    expect(allocationRecords(recovered)).toHaveLength(1);
    const firstRead = readRecords(recovered)[0], firstAllocation = allocationRecords(recovered)[0];
    expect(firstRead.requestAt).toBeLessThan(firstAllocation.requestAt);
    expect((JSON.parse(firstAllocation.responseBody!) as PropertyAggregate).consumer_id).not.toBe(originalServerId);
    evidence.explicitReload = { previousTimeOrigin, currentTimeOrigin: await page.evaluate(() => performance.timeOrigin),
      records: recovered, scope: "Actual new document/runtime after fixture-confirmed server cleanup; original adapter never learned its ID or recovered in place." };
  } catch (error) { failures.push(error); }
  finally { try { await operatorCleanup(); } catch (error) { failures.push(error); } }
  await finishCase(page, request, info, project, preservation, traffic, gates, evidence, failures, undefined, records => {
    if (!failedAllocation || !captured || !externalRelease) throw new Error("Lost allocation has no exact fixture-owned cleanup proof.");
    expect(records.includes(failedAllocation)).toBe(true); expect(failedAllocation.error).toBeTruthy();
    expect(externalRelease).toEqual({ consumer_id: captured.id, sequence: 1, released: true });
    const known = confirmKnownOwners(records.filter(row => row !== failedAllocation));
    expect(allocationRecords(records)).toHaveLength(known.length + 1);
    expect(known.every(owner => owner.consumerId !== captured!.id)).toBe(true);
    return { externalUnknownToClient: { allocation: captured, request: failedAllocation, release: externalRelease }, known };
  });
});

test("automatically reopens only a genuinely changed source after Stop while unchanged rows stay paused", async ({ page, request }, info) => {
  test.setTimeout(900_000);
  const policy = experimentalPolicy(), traffic = observe(page), gates: RequestGate[] = [], failures: unknown[] = [];
  const api = new PublicTraffic(request, info), producer = new ForeignOwners(api, countDescriptorIds);
  const evidence: Record<string, unknown> = { experimental: policy, publicApi: api.records };
  let project: Project | undefined, preferences: Awaited<ReturnType<typeof emptyPreferences>> | undefined;
  let preservation: CanonicalProjectCheckpoint | undefined;
  try {
    await freshApplicationStore(request, info); preferences = await emptyPreferences(request);
    evidence.preferenceBoundary = { original: preferences.original, changed: preferences.changed };
    const cohort = await stoppedEditCohort(request, info); project = cohort.project;
    preservation = await captureCanonicalProject(request, project, info, "post-import");
    evidence.canonicalPreservationBefore = preservation;
    const { target, healthy, unfinished } = cohort, selectedIds = [target.id, healthy.id, unfinished.id];
    const installed = await registry(request), actualAtoms = project.entries.reduce((sum, entry) => sum + source(entry).atom_ids.length, 0);
    expect(policy.maxEntries).toBeGreaterThanOrEqual(3); expect(policy.maxAtoms).toBeGreaterThanOrEqual(actualAtoms);
    evidence.cohort = { ...cohort.evidence, actualAtoms, project };
    // Only the two downloaded C10 originals enter this independent producer.
    // Their identical content may reuse one genuine qualified computation.
    const owner = await producer.allocate(project, [target, healthy], "stopped-edit-c10-seed");
    const seedReports = await waitReports(api, project, [target, healthy], countDescriptorIds, installed, producer, "stopped-edit-seed");
    await producer.release(owner, "stopped-edit-seed-release");
    evidence.seed = { reports: [...seedReports.entries()], owners: producer.snapshot(), attempts: producer.allocationAttempts };
    const put = await gateRequest(page, project, { method: "PUT", resource: "consumer", phase: "before" }); gates.push(put);
    const deletion = await gateRequest(page, project, { method: "DELETE", resource: "consumer", phase: "after" }); gates.push(deletion);
    await mount(page, { experimental: policy, descriptorIds: countDescriptorIds, selectedIds });
    await open(page, project.id); await rememberRuntime(page);
    const unforwarded = await within(put.blocked, "only genuine C14 cache miss before Stop");
    expect(unforwarded.acceptedAt).toBeUndefined(); expect(unforwarded.responseBody).toBeUndefined();
    const originalDemand = JSON.parse(unforwarded.requestBody!) as PropertyDemand;
    expect(originalDemand.entries).toEqual([source(unfinished)]);
    expect([...originalDemand.descriptor_ids].sort()).toEqual(countDescriptorIds);
    await traffic.drain();
    const initialRead = readRecords(traffic.records).find(row => row.responseBody !== undefined &&
      (JSON.parse(row.requestBody!) as PropertyRequest).entries.length === 3);
    expect(initialRead).toBeDefined();
    const initialRows = qualifyRecordedRead(initialRead!, project, project.entries, countDescriptorIds, installed);
    for (const entry of [target, healthy]) {
      const row = initialRows.find(row => row.source.entry_id === entry.id)!;
      const report = fullReport(row, countDescriptorIds);
      expect(report.values.find(value => value.descriptor_id === "carbon_count")!.value).toBe(10);
      expect(report.values.find(value => value.descriptor_id === "heavy_atom_count")!.value).toBe(10);
    }
    const pending = initialRows.find(row => row.source.entry_id === unfinished.id)!;
    expect(pending.status).toBe("pending"); expect(pending.report).toBeNull();
    const baseline = await inspect(page, selectedIds);
    for (const id of [target.id, healthy.id]) expect(baseline.selected.find(row => row.entryId === id)).toMatchObject({
      state: "current", values: [{ descriptorId: "carbon_count", state: "ready", value: 10 }, { descriptorId: "heavy_atom_count", state: "ready", value: 10 }] });
    expect(baseline.selected.find(row => row.entryId === unfinished.id)!.values.every(cell => cell.state === "pending" && cell.value === null)).toBe(true);
    await action(page, "stop"); const stopped = await inspect(page, selectedIds);
    const completeIds = [target.id, healthy.id];
    assertStoppedCurrentRows(completeIds, countDescriptorIds,
      completeIds.map(id => baseline.selected.find(row => row.entryId === id)!),
      completeIds.map(id => stopped.selected.find(row => row.entryId === id)!));
    expect(stopped.selected.find(row => row.entryId === unfinished.id)!.values).toEqual(countDescriptorIds.map(descriptorId => ({
      descriptorId, state: "unavailable", value: null })));
    put.release(); const acceptedOldPut = await within(put.done, "already issued C14 PUT after Stop");
    const acceptedDelete = await within(deletion.blocked, "old C14 owner real release");
    const releaseProof = exactRelease(acceptedDelete);
    expect(releaseProof.consumerId).toBe(new URL(acceptedOldPut.url).pathname.split("/").at(-1));
    expect(releaseProof.sequence).toBeGreaterThan(originalDemand.sequence);
    deletion.release(); const deliveredDelete = await within(deletion.done, "old C14 owner exact ACK delivery");
    await put.finish(); await deletion.finish(); await waitSettled(page, project); await traffic.drain();
    expect((await inspect(page, selectedIds)).selected).toEqual(stopped.selected);
    const closedOldOwnership = confirmKnownOwners(traffic.records);
    expect(closedOldOwnership).toHaveLength(1); expect(await sameRuntime(page)).toBe(true);
    evidence.stoppedBoundary = { initialRead, initialRows, baseline, stopped, unforwarded, acceptedOldPut, acceptedDelete, deliveredDelete, releaseProof,
      closedOldOwnership, scope: "Any C14 backend work from the already issued pre-Stop PUT remains pre-Stop causal. Exact retirement and all gate callbacks precede the source edit; no controller disposal or Retry occurs." };

    const before = await normalizedSource(request, info, target, "before");
    expect(before.facts.heavy).toBe(10); expect(before.facts.carbon).toBe(10);
    expect(before.facts.atoms.find(atom => atom.id === 1)?.element).toBe("C");
    expect(before.facts.heavyEdges.filter(edge => edge.endpoints.includes(1))).toHaveLength(1);
    const beforeActual = await api.json<Project>("stopped-edit-guard-basis", "GET", `/api/v1/projects/${project.id}`);
    assertCanonicalProjectUnchanged(preservation, beforeActual);
    evidence.canonicalPreEdit = beforeActual;
    const actualTarget = beforeActual.entries.find(entry => entry.id === target.id)!;
    expect(actualTarget.current_artifact_id).toBe(target.current_artifact_id);
    await traffic.drain(); const publicationTrafficFence = traffic.records.length;
    // The live ticket is captured inside this browser call immediately before
    // the guarded API edit. Only its actual response DTO is ever published.
    const edit = await publishActualStoppedEdit(page, beforeActual, actualTarget, selectedIds);
    evidence.edit = edit;
    await writeFile(info.outputPath("stopped-edit-actual-response.json"), edit.responseBody);
    // Retain the actual committed DTO for final readback even if publication fails.
    if (edit.result?.applied === true) { project = edit.result.project; preservation = undefined; }
    expect(edit.status).toBe(200); expect(edit.error).toBeNull(); expect(edit.result?.applied).toBe(true);
    if (!edit.result || !edit.publication || !edit.immediate) throw new Error("Actual edit/publication observation is incomplete; raw response retained.");
    expect(edit.publication.status).toBe("published");
    expect(edit.request.expected_revision).toBe(beforeActual.revision); expect(edit.request.expected_artifact_id).toBe(actualTarget.current_artifact_id);
    expect(project.id).toBe(beforeActual.id); expect(project.revision).toBeGreaterThan(beforeActual.revision);
    const changed = project.entries.find(entry => entry.id === target.id)!; expect(changed).toBeDefined();
    const newSource = source(changed); expect(newSource.source_artifact_id).not.toBe(source(target).source_artifact_id);
    expect(changed.original_artifact_id).toBe(target.original_artifact_id);
    expect(edit.immediate.canonicalRevision).toBe(project.revision);
    expect(edit.immediate.selected.find(row => row.entryId === target.id)!.values.every(cell => cell.value === null && cell.state !== "ready")).toBe(true);
    for (const old of [healthy, unfinished]) {
      expect(source(project.entries.find(entry => entry.id === old.id)!)).toEqual(source(old));
      expect(edit.immediate.selected.find(row => row.entryId === old.id)).toEqual(stopped.selected.find(row => row.entryId === old.id));
    }
    preservation = await captureCanonicalProject(request, project, info, "post-edit",
      () => api.json<Project>("stopped-edit-post-boundary", "GET", `/api/v1/projects/${project!.id}`));
    evidence.canonicalPostEdit = preservation;
    // Observe automatic current qualification before any fixture READ of the
    // new tuple; no Retry, dependency change or new runtime grants this work.
    await expect.poll(async () => (await inspect(page, [target.id])).selected[0]?.values.every(cell =>
      cell.state === "ready" && cell.value !== null), { timeout: 180_000 }).toBe(true);
    const settled = await waitSettled(page, project), final = await inspect(page, selectedIds);
    expect(await sameRuntime(page)).toBe(true);
    for (const id of [healthy.id, unfinished.id]) expect(final.selected.find(row => row.entryId === id)).toEqual(stopped.selected.find(row => row.entryId === id));
    await traffic.drain(); const postPublication = traffic.records.slice(publicationTrafficFence);
    const newReads = readRecords(postPublication), newDemands = demandRecords(postPublication);
    expect(newReads.length).toBeGreaterThan(0);
    for (const record of [...newReads, ...newDemands]) {
      expect(new URL(record.url).pathname.startsWith(`/api/v1/projects/${project.id}/ligand-properties/`)).toBe(true);
      const body = JSON.parse(record.requestBody!) as PropertyRequest;
      expect(body.entries).toEqual([newSource]); expect([...body.descriptor_ids].sort()).toEqual(countDescriptorIds);
    }
    for (const allocation of allocationRecords(postPublication)) expect(newReads.some(read => read.requestAt < allocation.requestAt)).toBe(true);
    const actual = await currentRows(api, "stopped-edit-new-current", project, [changed], countDescriptorIds, installed);
    const report = fullReport(actual[0], countDescriptorIds), oldReport = seedReports.get(target.id)!;
    expect(report.input_hash).not.toBe(oldReport.input_hash);
    const after = await normalizedSource(request, info, changed, "after");
    expect(after.facts.atoms.find(atom => atom.id === 1)?.element).toBe("N");
    expect(after.facts.heavy).toBe(10); expect(after.facts.carbon).toBe(9);
    expect(after.facts.heavyEdges).toEqual(before.facts.heavyEdges);
    expect(after.facts.heavyAtoms).toEqual(before.facts.heavyAtoms.map(atom => atom.id === 1 ? { ...atom, element: "N" } : atom));
    for (const [descriptorId, key] of [["carbon_count", "carbon"], ["heavy_atom_count", "heavy"]] as const) {
      expect(oldReport.values.find(cell => cell.descriptor_id === descriptorId)!.value).toBe(before.facts[key]);
      expect(report.values.find(cell => cell.descriptor_id === descriptorId)!.value).toBe(after.facts[key]);
      expect(final.selected.find(row => row.entryId === target.id)!.values.find(cell => cell.descriptorId === descriptorId)!.value).toBe(after.facts[key]);
    }
    const originalAfter = [];
    for (const entry of project.entries) {
      expect(entry.original_artifact_id).toBe(cohort.project.entries.find(old => old.id === entry.id)!.original_artifact_id);
      const response = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/original`);
      try {
        expect(response.ok()).toBe(true); const bytes = await response.body(); expect(bytes.equals(cohort.originals.get(entry.id)!)).toBe(true);
        await writeFile(info.outputPath(`original-after-${entry.id}.body`), bytes);
        originalAfter.push({ entryId: entry.id, sha256: digest(bytes), bytes: bytes.byteLength });
      } finally { await response.dispose(); }
    }
    evidence.changedSourceOnly = { publicationTrafficFence, postPublication, newSource, settled, final, before, after,
      oldReport, report, originalAfter, warnings: { operation: edit.result.warnings, entry: changed.warnings, normalized: after.structure.warnings },
      hydrogenReport: edit.result.hydrogen_report ?? null, hydrogenReconciliation: edit.result.hydrogen_reconciliation_report ?? null,
      provenance: report.provenance, containsFormallyChargedAtoms: report.contains_formally_charged_atoms,
      scope: "The traffic fence is established after old callbacks and exact ownership closure, immediately before the guarded edit. The new DTO tuple is unavailable to this retained controller until canonical publication. Same-task inspection follows publication without await; actual hydrogen/charge facts and reconciliation are recorded without assuming protonation or neutrality." };
  } catch (error) { failures.push(error); }
  finally {
    try { await producer.finish(); } catch (error) { failures.push(error); }
    evidence.producerFinal = { owners: producer.snapshot(), attempts: producer.allocationAttempts };
  }
  await finishCase(page, request, info, project, preservation, traffic, gates, evidence, failures, preferences);
});
