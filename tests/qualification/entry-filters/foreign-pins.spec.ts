import { assertCanonicalProjectUnchanged } from "./projectCheckpoint";
import { writeFile } from "node:fs/promises";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { Entry, Project } from "../../../apps/web/src/api/types";
import type { DescriptorRegistry, DescriptorReport, PropertyAggregate, PropertyDemand, PropertyRequest } from "../../../apps/web/src/ligandProperties/types";
import type { EntryFilterHarnessInspection } from "../../../apps/web/src/test/entryFilterAcquisitionHarness";
import { allocationRecords, assertProtocolBounds, captureCanonicalProject, demandRecords, freshApplicationStore, importCohort,
  digest, inspect, mount, observe, readRecords, retirement, sample, source, type TrafficRecord } from "./workloads";
import { cacheEvidence, cacheWitness, CONTENT_RECORD_LIMIT, currentRows, experiment, ForeignOwners, fullReport,
  pressureProject, PublicTraffic, requireCacheProfile, waitReports } from "./foreignPins";
import { assertNoPhysicalOrByteFailure, assertReportCells, assertRetainedReport, assertSelectedReportBatch } from "./scientificOracle";
import { foregroundPruneWitness, isPinnedCapacityFailure } from "./cacheWitness";

type SelectedRow = EntryFilterHarnessInspection["selected"][number];
interface AcceptedDemand { readonly requestBody: string; readonly status: number; readonly body: string }

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function definitionsFrom(api: PublicTraffic) {
  const definitions = await api.json<DescriptorRegistry>("registry", "GET", "/api/v1/ligand-properties/registry");
  expect(definitions.definitions).toHaveLength(14); return definitions;
}

function assertCells(row: SelectedRow, report: DescriptorReport, ids: readonly string[]) {
  assertReportCells(row, report, ids);
}
async function verifyMatrix(page: Page, entries: readonly Entry[], reports: ReadonlyMap<string, DescriptorReport>, ids: readonly string[]) {
  for (let offset = 0; offset < entries.length; offset += 16) {
    const batch = entries.slice(offset, offset + 16), snapshot = await inspect(page, batch.map(entry => entry.id));
    assertSelectedReportBatch(batch, snapshot.selected, reports, ids);
  }
}
function noPhysicalOrByteFailure(records: readonly TrafficRecord[], entryId?: string) {
  return readRecords(records).flatMap(record => {
    if (!record.responseBody) return [];
    const body = JSON.parse(record.responseBody) as PropertyAggregate;
    return body.entries.filter(row => entryId === undefined || row.source.entry_id === entryId).map(assertNoPhysicalOrByteFailure);
  });
}
async function confirmedIdle(page: Page) {
  await expect.poll(async () => {
    const state = await inspect(page);
    return !state.reading && state.unsettledRows === 0 && state.lease.state === "idle"
      && state.lease.consumerId === null && state.lease.mutation === null;
  }, { timeout: 180_000 }).toBe(true);
  return inspect(page);
}
/** Keep the first actual foreground DELETE unforwarded. Backend release and
 * client acknowledgement remain unproved until the real response is delivered. */
async function holdFirstRelease(page: Page, project: Project) {
  const blocked = deferred<{ consumerId: string; sequence: number; url: string; heldAt: number }>();
  const release = deferred<void>(), completed = deferred<void>();
  const acknowledgement = deferred<{ consumerId: string; sequence: number; response: unknown; acknowledgementStartedAt: number; deliveredAt: number }>();
  void blocked.promise.catch(() => undefined); void acknowledgement.promise.catch(() => undefined);
  const failures: unknown[] = [];
  let intercepted = false, permitted = false;
  await page.route(url => url.pathname.startsWith(`/api/v1/projects/${project.id}/ligand-properties/consumers/`), async route => {
    if (route.request().method() !== "DELETE" || intercepted || permitted) { await route.continue(); return; }
    intercepted = true;
    try {
      const url = new URL(route.request().url()), sequenceFields = url.searchParams.getAll("sequence");
      expect(sequenceFields).toHaveLength(1);
      const sequence = Number(sequenceFields[0]), consumerId = url.pathname.split("/").at(-1)!;
      expect(Number.isSafeInteger(sequence) && sequence > 0).toBe(true); expect(consumerId).toBeTruthy();
      blocked.resolve({ consumerId, sequence, url: url.href, heldAt: performance.now() });
      await release.promise;
      const response = await route.fetch(), body: unknown = await response.json();
      expect(response.status()).toBe(200); expect(body).toEqual({ consumer_id: consumerId, sequence, released: true });
      const acknowledgementStartedAt = performance.now();
      await route.fulfill({ response });
      acknowledgement.resolve({ consumerId, sequence, response: body, acknowledgementStartedAt, deliveredAt: performance.now() });
    } catch (error) {
      failures.push(error); blocked.reject(error); acknowledgement.reject(error);
      try { await route.abort("failed"); } catch (abortError) { failures.push(abortError); }
    } finally { completed.resolve(); }
  });
  return { blocked: blocked.promise, acknowledgement: acknowledgement.promise,
    isHeld: () => intercepted && !permitted,
    permit: () => { permitted = true; release.resolve(); },
    finish: async () => {
      permitted = true; release.resolve();
      if (intercepted) await completed.promise;
      if (failures.length) throw new AggregateError(failures, "Held foreground release or acknowledgement failed.");
    } };
}
function confirmedRelease(records: readonly TrafficRecord[]) {
  const allocations = allocationRecords(records);
  expect(allocations).toHaveLength(1); expect(allocations[0].responseBody).toBeTruthy();
  const id = (JSON.parse(allocations[0].responseBody!) as PropertyAggregate).consumer_id!;
  expect(id).toBeTruthy();
  const requests = records.filter(record => new URL(record.url).pathname.endsWith(`/consumers/${id}`));
  const maximumPut = Math.max(0, ...requests.filter(record => record.method === "PUT")
    .map(record => (JSON.parse(record.requestBody!) as { sequence: number }).sequence));
  const releases = requests.filter(record => record.method === "DELETE");
  expect(releases.length).toBeGreaterThan(0);
  for (const record of releases) {
    expect(record.status).toBe(200); expect(record.responseBody).toBeTruthy();
    const sequence = Number(new URL(record.url).searchParams.get("sequence"));
    expect(Number.isSafeInteger(sequence)).toBe(true); expect(sequence).toBeGreaterThan(maximumPut);
    expect(JSON.parse(record.responseBody!)).toEqual({ consumer_id: id, sequence, released: true });
  }
  return { consumerId: id, maximumIssuedPut: maximumPut, releaseResponses: releases };
}
async function finiteNoReacquisition(page: Page, traffic: ReturnType<typeof observe>, pollMs: number) {
  expect(2 * pollMs + 100).toBeLessThanOrEqual(30_000);
  await traffic.drain(); const offset = traffic.records.length;
  await page.waitForTimeout(2 * pollMs + 100); await traffic.drain();
  expect(traffic.records.slice(offset)).toEqual([]);
  return { observedMs: 2 * pollMs + 100, initialRecords: offset, finalRecords: traffic.records.length,
    limitation: "Finite client non-reacquisition window, not expiry or permanent inactivity proof." };
}
async function finish(page: Page, info: TestInfo, actors: ForeignOwners, api: PublicTraffic,
  foreground: ReturnType<typeof observe>, evidence: Record<string, unknown>, failure: unknown) {
  const failures: unknown[] = failure === undefined ? [] : [failure];
  try { evidence.foregroundRetirement = await retirement(page, info, "foreign-terminal"); }
  catch (error) { failures.push(error); evidence.foregroundRetirementFailure = String(error); }
  try { await actors.finish(); } catch (error) { failures.push(error); evidence.foreignRetirementFailure = String(error); }
  try { await foreground.drain(); } catch (error) { failures.push(error); }
  evidence.foregroundTraffic = foreground.records; evidence.publicApiTraffic = api.records;
  evidence.owners = actors.snapshot(); evidence.foreignAllocationAttempts = actors.allocationAttempts;
  evidence.failures = failures.map(String);
  evidence.scope = "Real foreign ownership, pins and item-capacity protocol only. No latency, byte-limit saturation, 128 KiB envelope, admission-policy or final feature qualification.";
  evidence.retention = "Complete worker trace and source-bound observer equivalence plus strict process/port closure, fresh SHA-exact DB/WAL/SHM copies and copied-store inventories remain required. Never diagnose a primary live database.";
  try { await writeFile(info.outputPath("foreign-pins-evidence.json"), JSON.stringify(evidence, null, 2)); }
  catch (error) { failures.push(error); }
  if (failures.length > 1) throw new AggregateError(failures, "Foreign protocol or evidence retention failed.");
  if (failures.length) throw failures[0];
}

test("preserves genuine foreign pins while one rotating owner acquires 1000 distinct entries", async ({ page, request }, info) => {
  test.setTimeout(900_000);
  const policy = experiment(), api = new PublicTraffic(request, info), foreground = observe(page);
  const ids: string[] = [];
  const actors = new ForeignOwners(api, ids), evidence: Record<string, unknown> = { experimental: policy };
  const accepted = deferred<AcceptedDemand>(), release = deferred<void>(), completed = deferred<void>();
  void accepted.promise.catch(() => undefined);
  let held = false, acquisition: Promise<unknown> | undefined;
  let failure: unknown;
  try {
    requireCacheProfile(); await freshApplicationStore(request, info);
    const definitions = await definitionsFrom(api); ids.push(...definitions.definitions.map(definition => definition.id).sort());
    const fixture = await importCohort(request, "distinct", 1000, info), project = fixture.project;
    const canonicalBefore = await captureCanonicalProject(request, project, info, "post-import",
      () => api.json<Project>("project-canonical-before", "GET", `/api/v1/projects/${project.id}`));
    evidence.canonicalPreservationBefore = canonicalBefore;
    expect(policy.maxAtoms).toBeGreaterThanOrEqual(Math.max(...project.entries.map(entry => entry.ligand_designation.atom_ids.length)));
    const foreign = project.entries.slice(0, 500), other = project.entries.slice(500);
    const owners = await actors.shards(project, foreign, "foreign-half"); expect(owners).toHaveLength(3);
    const foreignReports = await waitReports(api, project, foreign, ids, definitions, actors, "foreign-qualified");
    expect(new Set([...foreignReports.values()].map(report => report.input_hash)).size).toBe(500);
    evidence.foreignQualified = [...foreignReports]; evidence.foreignBeforeForeground = actors.snapshot();
    await page.route(url => url.pathname.startsWith(`/api/v1/projects/${project.id}/ligand-properties/consumers/`), async route => {
      if (held || route.request().method() !== "PUT") { await route.continue(); return; }
      held = true;
      try {
        const response = await route.fetch(), body = await response.text();
        const requestBody = route.request().postData(); expect(requestBody).not.toBeNull();
        const acceptance = { requestBody: requestBody!, status: response.status(), body };
        evidence.heldDemandAcceptance = acceptance;
        expect(response.ok()).toBe(true);
        accepted.resolve(acceptance);
        await release.promise; await route.fulfill({ response });
      } catch (error) { accepted.reject(error); throw error; }
      finally { completed.resolve(); }
    });
    await mount(page, { experimental: policy, descriptorIds: ids });
    acquisition = sample(page, project, "open"); void acquisition.catch(() => undefined);
    const acceptance = await Promise.race([accepted.promise, acquisition.then(() => { throw new Error("Foreground completed without the genuine held demand."); })]);
    const renewalWindowStartedAt = performance.now(), renewalRecordOffset = api.records.length;
    const renewalBaseline = new Map(owners.map(owner => [owner.id, owner.renewals]));
    const overlappingRenewals = () => api.records.slice(renewalRecordOffset).filter(record =>
      record.phase === "foreign-renewal" && record.method === "PUT" && record.status === 200
      && record.finishedAt !== undefined && record.error === undefined
      && record.startedAt >= renewalWindowStartedAt
      && owners.some(owner => record.path.endsWith(`/consumers/${owner.id}`)
        && owner.renewals > renewalBaseline.get(owner.id)!));
    // Observe the ordinary heartbeat timer actually make progress while this
    // foreground ACK stays held; scheduling an independent lane is not proof.
    await expect.poll(() => {
      actors.check();
      return overlappingRenewals().length;
    }, { timeout: 60_000 }).toBeGreaterThan(0);
    const renewedDuringHold = overlappingRenewals();
    for (const record of renewedDuringHold) {
      const owner = owners.find(owner => record.path.endsWith(`/consumers/${owner.id}`))!;
      expect(record.request).toEqual(owner.body);
    }
    const afterRenewal = await inspect(page);
    expect(afterRenewal.lease.mutation).toBe("demand"); expect(afterRenewal.unsettledRows).toBeGreaterThan(0);
    evidence.foreignRenewalDuringHeldDemand = { windowStartedAt: renewalWindowStartedAt,
      baseline: [...renewalBaseline], acknowledgedRenewals: renewedDuringHold,
      after: actors.snapshot(), foreground: afterRenewal };
    const issuedDemand = JSON.parse(acceptance.requestBody) as PropertyDemand;
    const foregroundId = (JSON.parse(acceptance.body) as PropertyAggregate).consumer_id;
    expect(foregroundId).toBeTruthy();
    const witnessScope = { projectId: project.id, consumerId: foregroundId!, sources: issuedDemand.entries,
      minimumLoaded: foreign.length };
    const cache = await cacheWitness(info, "foreign-competition", (sample, evidence) =>
      foregroundPruneWitness(sample, evidence.records, witnessScope) !== null);
    const competition = cache.samples.map(sample => foregroundPruneWitness(sample, cache.records, witnessScope)).find(value => value !== null);
    expect(competition, "A successful below-capacity prune must join the exact issued foreground source, report hash and worker turn.").toBeTruthy();
    const beforeRelease = await inspect(page);
    expect(beforeRelease.lease.mutation).toBe("demand"); expect(beforeRelease.unsettledRows).toBeGreaterThan(0);
    evidence.foregroundBeforeForeignRelease = beforeRelease;
    // Holding the real first ACK keeps a later foreground wave genuinely
    // unfinished: its maximum 200 members cannot cover the 500 cold entries.
    // Foreign heartbeat and DELETE lanes are independent of that held slot.
    const retainedWhileActive = await waitReports(api, project, foreign, ids, definitions, actors, "foreign-during-held-demand");
    for (const entry of foreign) assertRetainedReport(retainedWhileActive.get(entry.id), foreignReports.get(entry.id));
    for (const owner of owners) await actors.release(owner, "foreign-half-release");
    expect(actors.snapshot().filter(owner => !owner.released)).toEqual([]);
    evidence.foreignReleasedDuringForeground = actors.snapshot();
    release.resolve(); await completed.promise;
    evidence.foregroundSettlement = await acquisition; await foreground.drain(); actors.check();
    expect(allocationRecords(foreground.records)).toHaveLength(1); assertProtocolBounds(foreground.records);
    expect(demandRecords(foreground.records).length).toBeGreaterThan(0);
    const actualDemandedIds = new Set(demandRecords(foreground.records).flatMap(record =>
      (JSON.parse(record.requestBody!) as { entries: { entry_id: string }[] }).entries.map(row => row.entry_id)));
    expect([...actualDemandedIds].sort()).toEqual(other.map(entry => entry.id).sort());
    noPhysicalOrByteFailure(foreground.records);
    const allReports = await waitReports(api, project, project.entries, ids, definitions, actors, "all-qualified");
    expect(new Set([...allReports.values()].map(report => report.input_hash)).size).toBe(1000);
    for (const entry of foreign) assertRetainedReport(allReports.get(entry.id), foreignReports.get(entry.id));
    await verifyMatrix(page, project.entries, allReports, ids);
    evidence.cache = { prefixPath: cache.prefixPath, samples: cache.samples, foregroundPrune: competition,
      limit: "Below-capacity live ownership and report preservation; pin lookup was not observed. No computed pin count, eviction protection, 2048-record or 16 MiB saturation is established." };
    expect(cache.samples.filter(sample => sample.operation === "prune" && sample.exception === "PropertyCacheError")).toEqual([]);
    evidence.foregroundRelease = confirmedRelease(foreground.records);
    const retryOffset = foreground.records.length;
    evidence.afterForeignRelease = await sample(page, project, "retry"); await foreground.drain();
    expect(readRecords(foreground.records.slice(retryOffset)).length).toBeGreaterThan(0);
    expect(allocationRecords(foreground.records.slice(retryOffset))).toHaveLength(0);
    expect(demandRecords(foreground.records.slice(retryOffset))).toHaveLength(0);
    await verifyMatrix(page, project.entries, allReports, ids);
    const actual = await api.json<Project>("project-preserved", "GET", `/api/v1/projects/${project.id}`);
    assertCanonicalProjectUnchanged(canonicalBefore, actual); evidence.finalProject = actual;
    evidence.nonReacquisition = await finiteNoReacquisition(page, foreground, policy.pollMs);
  } catch (error) { failure = error; }
  finally {
    release.resolve();
    if (held) {
      try { await completed.promise; } catch (error) { failure = failure === undefined ? error : new AggregateError([failure, error]); }
    }
    if (acquisition) {
      try { await acquisition; } catch (error) { failure = failure === undefined ? error : new AggregateError([failure, error]); }
    }
  }
  await finish(page, info, actors, api, foreground, evidence, failure);
});

test("reaches genuine pinned content-record capacity and recovers after confirmed owner retirement", async ({ page, request }, info) => {
  test.setTimeout(1_200_000);
  const policy = experiment(), api = new PublicTraffic(request, info), foreground = observe(page);
  const ids: string[] = [];
  const actors = new ForeignOwners(api, ids), evidence: Record<string, unknown> = { experimental: policy };
  let failure: unknown, acquisition: Promise<Awaited<ReturnType<typeof sample>>> | undefined;
  let heldRelease: Awaited<ReturnType<typeof holdFirstRelease>> | undefined;
  try {
    requireCacheProfile(); await freshApplicationStore(request, info);
    const definitions = await definitionsFrom(api); ids.push(...definitions.definitions.map(definition => definition.id).sort());
    const fixture = await pressureProject(api, definitions), project = fixture.project;
    const canonicalBefore = await captureCanonicalProject(request, project, info, "post-import",
      () => api.json<Project>("project-canonical-before", "GET", `/api/v1/projects/${project.id}`));
    evidence.canonicalPreservationBefore = canonicalBefore;
    const target = fixture.byIndex.get(CONTENT_RECORD_LIMIT)!;
    const foreign = Array.from({ length: CONTENT_RECORD_LIMIT }, (_, index) => fixture.byIndex.get(index)!);
    expect(policy.maxAtoms).toBeGreaterThanOrEqual(Math.max(...project.entries.map(entry => entry.ligand_designation.atom_ids.length)));
    const referenceOwner = await actors.allocate(project, [target], "target-reference");
    const referenceReports = await waitReports(api, project, [target], ids, definitions, actors, "target-reference-qualified");
    const reference = referenceReports.get(target.id)!; evidence.targetReference = { entry: target, report: reference };
    await actors.release(referenceOwner, "target-reference-release"); expect(referenceOwner.released).toBe(true);
    const foreignOwners = await actors.shards(project, foreign, "foreign-records"); expect(foreignOwners).toHaveLength(11);
    expect(foreignOwners.reduce((sum, owner) => sum + owner.body.entries.length, 0)).toBe(CONTENT_RECORD_LIMIT);
    expect(foreignOwners.every(owner => owner.body.entries.every(row => row.entry_id !== target.id))).toBe(true);
    const retained = await waitReports(api, project, foreign, ids, definitions, actors, "foreign-records-qualified");
    const hashes = [...retained.values()].map(report => report.input_hash);
    expect(new Set(hashes).size).toBe(CONTENT_RECORD_LIMIT); expect(hashes).not.toContain(reference.input_hash);
    const missing = (await currentRows(api, "target-natural-eviction", project, [target], ids, definitions))[0];
    expect(missing.status).toBe("pending"); expect(missing.report).toBeNull(); evidence.targetAfterNaturalEviction = missing;
    heldRelease = await holdFirstRelease(page, project);
    await mount(page, { experimental: policy, descriptorIds: ids });
    acquisition = sample(page, project, "open"); void acquisition.catch(() => undefined);
    const blockedRelease = await Promise.race([heldRelease.blocked, acquisition.then(() => {
      throw new Error("Pressured foreground settled before its unforwarded release could witness early Retry.");
    })]);
    await foreground.drain();
    actors.check(); expect(allocationRecords(foreground.records)).toHaveLength(1); assertProtocolBounds(foreground.records);
    const demanded = demandRecords(foreground.records).flatMap(record =>
      (JSON.parse(record.requestBody!) as { entries: { entry_id: string }[] }).entries.map(row => row.entry_id));
    expect(demanded.length).toBeGreaterThan(0); expect(new Set(demanded)).toEqual(new Set([target.id]));
    const targetHistory = noPhysicalOrByteFailure(foreground.records, target.id);
    expect(targetHistory.some(row => row.status === "pending" && row.report === null)).toBe(true);
    expect(targetHistory.some(row => row.status === "failed" && row.report === null)).toBe(true);
    const unavailable = (await inspect(page, [target.id])).selected[0];
    expect(["unavailable", "unverified"]).toContain(unavailable.state);
    expect(unavailable.values).toHaveLength(ids.length);
    expect(unavailable.values.every(value => value.state === "unavailable" && value.value === null)).toBe(true);
    evidence.targetUnavailable = unavailable;
    await verifyMatrix(page, foreign, retained, ids);
    const cache = await cacheWitness(info, "record-capacity", isPinnedCapacityFailure);
    const failedSample = cache.samples.find(isPinnedCapacityFailure)!;
    expect(failedSample.replacement_input_hash).toBe(reference.input_hash);
    const foregroundId = (JSON.parse(allocationRecords(foreground.records)[0].responseBody!) as PropertyAggregate).consumer_id;
    const failureTurn = cache.records.filter(record => record.turn === failedSample.turn);
    const targetEvents = failureTurn.filter(record => record.event === "target_live" && record.live === true).filter(record => {
      const actual = record.target as { project_id: string; active: boolean; source: { entry_id: string;
        source_artifact_id: string; instance_id: string; atom_count: number; membership_sha256: string };
        consumers: { id: string; generation: number }[] };
      const expected = source(target);
      return actual.project_id === project.id && actual.source.entry_id === target.id
        && actual.source.source_artifact_id === expected.source_artifact_id && actual.source.instance_id === expected.instance_id
        && actual.source.atom_count === expected.atom_ids.length && actual.source.membership_sha256 === digest(JSON.stringify(expected.atom_ids))
        && actual.active === false && actual.consumers.some(owner => owner.id === foregroundId);
    });
    expect(targetEvents.length, "The failed cache turn must belong to the actual foreground source and owner.").toBeGreaterThan(0);
    expect(blockedRelease.consumerId).toBe(foregroundId); expect(heldRelease.isHeld()).toBe(true);
    evidence.recordPressure = { prefixPath: cache.prefixPath, samples: cache.samples,
      failedWorkerTurn: failureTurn, exactForegroundTargetEvents: targetEvents,
      qualifiedHashesAcrossHistory: [...hashes, reference.input_hash],
      witness: "Sampled 2048 retained/pinned contents with no eligible victim; publication exception observed. Committed eviction/rollback and final retained count require the verified closed-store audit.",
      explicitLimit: "2049 qualified hashes across experiment history, never 2049 simultaneously retained records; no 16 MiB byte or 128 KiB envelope saturation claim." };
    evidence.finiteFailure = await finiteNoReacquisition(page, foreground, policy.pollMs);
    const lastDemand = demandRecords(foreground.records).at(-1)!;
    const sameDemand = JSON.parse(lastDemand.requestBody!) as PropertyDemand;
    expect(new URL(lastDemand.url).pathname.endsWith(`/consumers/${foregroundId}`)).toBe(true);
    expect(Number.isSafeInteger(sameDemand.sequence)).toBe(true);
    expect(blockedRelease.sequence).toBeGreaterThan(sameDemand.sequence);
    // This ordinary public renewal is an explicit fixture witness, not knowledge
    // delivered to the waiting client or a new demand generation.
    const liveOwner = await api.json<PropertyAggregate>("failed-foreground-live-witness", "PUT",
      `/api/v1/projects/${project.id}/ligand-properties/consumers/${foregroundId}`, sameDemand);
    expect(liveOwner.consumer_id).toBe(foregroundId); expect(liveOwner.sequence).toBe(sameDemand.sequence);
    expect(liveOwner.expires_at).toBeTruthy();
    expect(Date.parse(liveOwner.expires_at!)).toBeGreaterThan(Date.now());
    await foreground.drain(); const recoveryOffset = foreground.records.length;
    const originalEpisode = foreground.records.slice(0, recoveryOffset);
    await page.evaluate(() => window.entryFilterAcquisitionTest!.current!.retry());
    const retryBeforeRelease = await inspect(page, [target.id]);
    expect(retryBeforeRelease.lease.consumerId).toBe(foregroundId);
    expect(retryBeforeRelease.lease.mutation).toBe("release"); expect(heldRelease.isHeld()).toBe(true);
    expect(2 * policy.pollMs + 100).toBeLessThanOrEqual(30_000);
    await page.waitForTimeout(2 * policy.pollMs + 100); await foreground.drain();
    expect(allocationRecords(foreground.records)).toHaveLength(1);
    expect(demandRecords(foreground.records.slice(recoveryOffset))).toHaveLength(0);
    const heldAfterRetry = await inspect(page);
    expect(heldAfterRetry.lease.consumerId).toBe(foregroundId); expect(heldAfterRetry.lease.mutation).toBe("release");
    evidence.earlyRetryWhileFailedOwnerLive = { blockedRelease, liveOwner, sameDemand, retryBeforeRelease, heldAfterRetry,
      finiteNoReplacementMs: 2 * policy.pollMs + 100,
      witnessScope: "Real same-sequence/body external PUT confirms liveness while DELETE is unforwarded; fixture intervention is not client release/expiry knowledge. READ-only inspection or exact-cohort deferral is permitted during the hold; fresh READ-first recovery after retirement is required." };
    const released = foreignOwners[0];
    // Free the planned foreign shard while the release gate still holds, after
    // the failure/live-owner proof. Queued Retry cannot race a second full cache.
    await actors.release(released, "recovery-foreign-shard-release"); expect(released.released).toBe(true);
    const releasedIds = new Set(released.body.entries.map(row => row.entry_id));
    await foreground.drain();
    expect(allocationRecords(foreground.records)).toHaveLength(1);
    expect(demandRecords(foreground.records.slice(recoveryOffset))).toHaveLength(0);
    const beforeForwarding = await inspect(page);
    expect(beforeForwarding.lease.consumerId).toBe(foregroundId); expect(beforeForwarding.lease.mutation).toBe("release");
    evidence.beforeForwardingRelease = beforeForwarding;
    expect(heldRelease.isHeld()).toBe(true); heldRelease.permit();
    const releaseReceipt = await heldRelease.acknowledgement;
    evidence.failedForegroundDeleteAcknowledgement = releaseReceipt;
    await heldRelease.finish(); heldRelease = undefined;
    // Keep the original sample intact: its eventual settlement includes the
    // pressure failure, early Retry and confirmed retirement. It is not latency.
    evidence.continuousSampleAcrossEarlyRetry = await acquisition; acquisition = undefined;
    await confirmedIdle(page); await foreground.drain(); actors.check();
    evidence.failedForegroundRelease = confirmedRelease(originalEpisode); assertProtocolBounds(originalEpisode);
    const recovery = foreground.records.slice(recoveryOffset);
    expect(readRecords(recovery).length).toBeGreaterThan(0);
    expect(new URL(recovery[0].url).pathname.endsWith("/ligand-properties/read")).toBe(true);
    expect(allocationRecords(recovery)).toHaveLength(1); assertProtocolBounds(recovery);
    const replacementAllocation = allocationRecords(recovery)[0];
    const postRetirementReads = readRecords(recovery).filter(record => record.requestAt >= releaseReceipt.acknowledgementStartedAt
      && record.requestAt < replacementAllocation.requestAt
      && (JSON.parse(record.requestBody!) as PropertyRequest).entries.some(value => value.entry_id === target.id));
    expect(postRetirementReads.length, "A fresh target READ after the retirement delivery fence must precede replacement allocation; a preproof READ cannot stand in.").toBeGreaterThan(0);
    expect((JSON.parse(postRetirementReads[0].requestBody!) as PropertyRequest).entries.find(value => value.entry_id === target.id)).toEqual(source(target));
    evidence.postRetirementReadFirst = { records: postRetirementReads, replacementAllocation,
      fence: "Node timestamp immediately before fulfilling the exact DELETE ACK; a delivery-start lower fence, not the browser's unobservable validation instant." };
    evidence.recoveredForegroundRelease = confirmedRelease(recovery);
    const recovered = fullReport((await currentRows(api, "target-recovered", project, [target], ids, definitions))[0], ids);
    expect(recovered.input_hash).toBe(reference.input_hash); expect(recovered.values).toEqual(reference.values);
    assertCells((await inspect(page, [target.id])).selected[0], recovered, ids);
    const stillPinned = foreign.filter(entry => !releasedIds.has(entry.id));
    const stillCurrent = await waitReports(api, project, stillPinned, ids, definitions, actors, "remaining-foreign-qualified");
    for (const entry of stillPinned) assertRetainedReport(stillCurrent.get(entry.id), retained.get(entry.id));
    await verifyMatrix(page, stillPinned, stillCurrent, ids);
    const recoveredCache = await cacheEvidence(info, "recovery-complete");
    const recoveryBindings = recoveredCache.records.filter(record => record.record > failedSample.record
      && record.event === "bind_return" && record.input_hash === reference.input_hash).filter(record => {
      const actual = record.target as { project_id: string; source: { entry_id: string } };
      return actual.project_id === project.id && actual.source.entry_id === target.id;
    });
    expect(recoveryBindings.length).toBeGreaterThan(0);
    evidence.recoveryWorkerEvidence = { prefixPath: recoveredCache.prefixPath, bindingsBeforeCommit: recoveryBindings,
      successfulTurns: recoveredCache.records.filter(record => record.event === "turn_end" && record.worked === true
        && recoveryBindings.some(binding => binding.turn === record.turn)),
      limitation: "Method-return records require the actual READY READ and later closed-store audit; they alone do not prove commit or durable eviction." };
    evidence.recoveredTarget = recovered; evidence.foreignAfterRecovery = actors.snapshot();
    evidence.nonReacquisitionAfterRecovery = await finiteNoReacquisition(page, foreground, policy.pollMs);
    const finalProject = await api.json<Project>("pressure-project-preserved", "GET", `/api/v1/projects/${project.id}`);
    evidence.canonicalPreservationAfter = finalProject; assertCanonicalProjectUnchanged(canonicalBefore, finalProject);
  } catch (error) { failure = error; }
  finally {
    if (heldRelease) {
      try { await heldRelease.finish(); }
      catch (error) { failure = failure === undefined ? error : new AggregateError([failure, error]); }
    }
    if (acquisition) {
      try { evidence.lateContinuousSample = await acquisition; }
      catch (error) { failure = failure === undefined ? error : new AggregateError([failure, error]); }
    }
  }
  await finish(page, info, actors, api, foreground, evidence, failure);
});
