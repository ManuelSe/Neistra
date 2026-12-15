import * as fs from "node:fs";
import { createHash } from "node:crypto";
import type { TraceRecord } from "../../../../tests/qualification/entry-filters/activeFairness";
import { replayFinalWorkOrder } from "../../../../tests/qualification/entry-filters/activeFairness";
import type { naturalWorkOrderProof } from "../../../../tests/qualification/entry-filters/naturalFairness";
import { fixtureDescriptors as descriptors, fixtureSource as source, stagingUnitFixture as fixture, stagingReleaseFixture as releaseFixture, stagingJoinedFixture as joinedFixture, createStagingFixture } from "../../../../tests/qualification/entry-filters/stagingFixture";
import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, linkSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { actualActor, CONTROLLED_TITLE, readStageActorReceipt, readPinnedExternal, reference, StageDeadline, StageDirectory, strictJson, validateEntered, validateManifest,
  validateRecord, validateRelease, validateStagingFence, validateStagingSupplement, validateStagingProof, validateStagingFenceWindow, validateStagingInputJoin, validateTrigger, type Release, type Arm, type StageRecord } from "../../../../tests/qualification/entry-filters/stagedFairness";
import { controlBody } from "../../../../tests/qualification/entry-filters/naturalFairness";

// Keep the actual filesystem implementation behind a configurable test spy;
// native ESM built-in namespace properties cannot be redefined directly.
vi.mock("node:fs", async importOriginal => {
  const actual = await importOriginal<typeof fs>();
  return { ...actual, lstatSync: vi.fn(actual.lstatSync) };
});

// Synthetic protocol controls only. None is native/scientific evidence.

describe("controlled staging prospective protocol", () => {
  it("requires the actual first partial turn and exact prospective 24, independent of sequence=9 versus generation=1", () => {
    const f = fixture(); validateManifest(f.manifest, f.arm, f.manifestRef, f.manifest.candidate, f.manifest.campaign_nonce);
    validateEntered(f.entered, f.arm, f.manifest, f.prefix); validateTrigger(f.trigger, f.entered, f.arm, f.manifest, f.prefix, f.controls);
    expect(f.trigger.prospective_unbound_members).toHaveLength(24); expect(CONTROLLED_TITLE).toContain("controlled first bulk turn");
  });
  it.each(["project", "owner", "generation", "coverage", "source", "fully-bound", "prior-B", "later-turn", "unknown-field", "late"])("refuses %s without choosing a later wave", mutation => {
    const f = fixture();
    if (mutation === "project") f.arm = { ...f.arm, cohort_project_id: "wrong" };
    else if (mutation === "owner") f.entered = { ...f.entered, owner_generation_coverage: { ...f.entered.owner_generation_coverage, consumer_id: "wrong" } };
    else if (mutation === "generation") f.entered = { ...f.entered, owner_generation_coverage: { ...f.entered.owner_generation_coverage, generation: 2 } };
    else if (mutation === "coverage") f.arm = { ...f.arm, descriptor_ids: descriptors.slice(1) };
    else if (mutation === "source") f.trigger = { ...f.trigger, prospective_unbound_members: [source(999), ...f.trigger.prospective_unbound_members.slice(1)] };
    else if (mutation === "fully-bound") f.trigger = { ...f.trigger, prospective_unbound_members: [] };
    else if (mutation === "prior-B") f.trigger = { ...f.trigger, prospective_unbound_members: [source(0), ...f.trigger.prospective_unbound_members.slice(1)] };
    else if (mutation === "later-turn") f.entered = { ...f.entered, turn_end_record: { ...f.entered.turn_end_record, turn: 2 } };
    else if (mutation === "unknown-field") f.arm = { ...f.arm, policy: { ...f.arm.policy, extra: true } } as Arm;
    else f.trigger = { ...f.trigger, node_recorded_ms: 30000 };
    expect(() => { validateManifest(f.manifest, f.arm, f.manifestRef, f.manifest.candidate, f.manifest.campaign_nonce); validateTrigger(f.trigger, f.entered, f.arm, f.manifest, f.prefix, f.controls); }).toThrow();
  });
  it("rejects a later replacement and permits an identical equal-sequence renewal", () => {
    const f = fixture(), renewal = { ...structuredClone(f.controls[1]), id: 3, requestAtNodeMs: 4.1, completedAtNodeMs: 4.2 };
    validateTrigger(f.trigger, f.entered, f.arm, f.manifest, f.prefix, [...f.controls, renewal]);
    const replacement = { ...renewal, requestBody: controlBody(Buffer.from(JSON.stringify({ sequence: 10, active_entry_id: null, scope: "project_filter", entries: [source(900)], descriptor_ids: descriptors }))) };
    expect(() => validateTrigger(f.trigger, f.entered, f.arm, f.manifest, f.prefix, [...f.controls, replacement])).toThrow();
  });
  it.each(["duplicate", "nonfinite", "trailing", "utf8"])("refuses malformed %s JSON", kind => {
    const bytes = kind === "duplicate" ? Buffer.from('{"body":{"x":1,"x":2}}') : kind === "nonfinite" ? Buffer.from('{"x":1e999}') : kind === "utf8" ? Buffer.from([0xff]) : Buffer.from("{}{}");
    expect(() => strictJson(bytes)).toThrow();
  });
  it("never creates a new observation budget after editing", () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(100);
    try { const budget = new StageDeadline(100); clock.mockReturnValue(30100); expect(() => budget.guard()).toThrow(); expect(() => new StageDeadline(100, 60100)).toThrow(); }
    finally { clock.mockRestore(); }
  });
  it("rejects unknown phase fields and wrong source binding", () => {
    const f = fixture(), record: StageRecord<"arm"> = { schema: "entry-filter-first-bulk-turn-record-v1", phase: "arm", candidate: f.manifest.candidate, campaign_nonce: f.manifest.campaign_nonce,
      cohort_manifest_sha256: f.manifestRef.sha256, actor: actualActor(), body: f.arm };
    validateRecord(record, "arm", { candidate: record.candidate, campaign_nonce: record.campaign_nonce, manifest: f.manifestRef });
    expect(() => validateRecord({ ...record, extra: true } as StageRecord<"arm">, "arm", { candidate: record.candidate, campaign_nonce: record.campaign_nonce, manifest: f.manifestRef })).toThrow();
    expect(() => validateRecord(record, "arm", { candidate: "f".repeat(40), campaign_nonce: record.campaign_nonce, manifest: f.manifestRef })).toThrow();
  });
});

describe("immutable held stage files", () => {
  it.each(["positive", "symlink", "alias", "collision", "mutation", "oversized"])("enforces %s boundary", async kind => {
    const store = mkdtempSync(join(tmpdir(), "entry-staging-control-")); mkdirSync(join(store, "qualification")); const directory = new StageDirectory(store, true), budget = new StageDeadline(performance.now());
    try {
      const path = join(directory.path, "arm.json");
      if (kind === "symlink") { writeFileSync(join(store, "elsewhere"), "{}"); symlinkSync(join(store, "elsewhere"), path); await expect(directory.read("arm.json", budget)).rejects.toThrow(); }
      else if (kind === "oversized") { writeFileSync(path, "x".repeat(1048577)); await expect(directory.read("arm.json", budget)).rejects.toThrow(); }
      else {
        directory.publish("arm.json", { fixture: true });
        if (kind === "alias") { linkSync(path, join(directory.path, "unknown-alias")); await expect(directory.read("arm.json", budget)).rejects.toThrow(); }
        else if (kind === "collision") expect(() => directory.publish("arm.json", { fixture: false })).toThrow();
        else if (kind === "mutation") { await directory.read("arm.json", budget); writeFileSync(path, '{"fixture":false}\n'); await expect(directory.read("arm.json", budget)).rejects.toThrow(); }
        else { expect((await directory.read<{ fixture: boolean }>("arm.json", budget))!.value).toEqual({ fixture: true }); expect(readFileSync(path).at(-1)).toBe(10); }
      }
    } finally { directory.close(); rmSync(store, { recursive: true }); }
  });
});


describe("real lifecycle protocol shapes", () => {
  it("permits successful initial READY retirement before arm/edit and higher-sequence changed-source reacquisition", () => {
    const f = releaseFixture(); validateRelease(f.release, f.trigger, f.arm);
  });
  it.each(["old-source", "wrong-owner", "wrong-source", "missing-ACK", "retirement-ACK", "retirement-order", "after-deadline", "bulk-revocation"])("refuses %s release", mutation => {
    const f = releaseFixture(), release = structuredClone(f.release) as MutableRelease;
    if (mutation === "old-source") { release.active_put_request = release.active_put_ack.record = release.active_put_ack.app_history[1]; }
    else if (mutation === "wrong-owner") release.active_put_request.url += "-other";
    else if (mutation === "wrong-source") release.new_active_source = source(777);
    else if (mutation === "missing-ACK") release.active_put_ack.record.responseBody = null;
    else if (mutation === "retirement-ACK") release.active_put_ack.app_history[2].responseBody = controlBody(Buffer.from(JSON.stringify({ consumer_id: "active-owner", sequence: 1, released: true })));
    else if (mutation === "retirement-order") release.active_put_ack.app_history = [release.active_put_ack.app_history[0], release.active_put_ack.app_history[2], release.active_put_ack.app_history[1], release.active_put_ack.app_history[3]];
    else if (mutation === "after-deadline") release.node_recorded_ms = 30000;
    else release.active_put_ack.bulk_history = [...release.active_put_ack.bulk_history, { ...release.active_put_ack.bulk_history[1], id: 3, method: "DELETE" }];
    expect(() => validateRelease(release, f.trigger, f.arm)).toThrow();
  });
});

// Synthetic adversarial clones only; actual controller records stay readonly.
type MutableDeep<T> = T extends readonly (infer V)[] ? MutableDeep<V>[] : T extends object ? { -readonly [K in keyof T]: MutableDeep<T[K]> } : T;
type MutableRelease = MutableDeep<Release>;


it("detects an earlier identical-byte replacement before a later phase read", async () => {
  const store = mkdtempSync(join(tmpdir(), "entry-staging-replacement-")); mkdirSync(join(store, "qualification")); const directory = new StageDirectory(store, true);
  try {
    directory.publish("arm.json", { fixture: true }); const path = join(directory.path, "arm.json"), bytes = readFileSync(path);
    rmSync(path); writeFileSync(path, bytes);
    await expect(directory.read("release.json", new StageDeadline(performance.now()), true)).rejects.toThrow();
  } finally { directory.close(); rmSync(store, { recursive: true }); }
});


describe("independent launch actor publication", () => {
  it.each(["complete", "known-transient", "unknown-alias", "symlink", "missing"])("handles %s within the original deadline", async mode => {
    const native = mkdtempSync(join(tmpdir(), "entry-staging-actor-")), path = join(native, "stage-actor-receipt.json");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const originalNow = performance.now.bind(performance), clockStart = originalNow();
    const clock = mode === "missing" ? vi.spyOn(performance, "now").mockImplementation(() => 30_000 + originalNow() - clockStart) : null;
    try {
      const budget = new StageDeadline(performance.now() - (mode === "missing" ? 29995 : 0));
      if (mode !== "missing") writeFileSync(path, '{"disposable":true}\n');
      if (mode === "known-transient") { const temporary = join(native, ".publish-stage-actor-receipt.json"); linkSync(path, temporary); timer = setTimeout(() => rmSync(temporary), 5); }
      if (mode === "unknown-alias") linkSync(path, join(native, "unknown-alias"));
      if (mode === "symlink") { rmSync(path); writeFileSync(join(native, "target"), "{}"); symlinkSync(join(native, "target"), path); }
      if (mode === "complete" || mode === "known-transient") expect((await readStageActorReceipt(path, budget)).ref.filename).toBe("stage-actor-receipt.json");
      else await expect(readStageActorReceipt(path, budget)).rejects.toThrow();
    } finally { if (timer) clearTimeout(timer); clock?.mockRestore(); rmSync(native, { recursive: true }); }
  });
});


describe("stage release, unchanged order inputs and original capture deadline", () => {
  it("joins the actual ordinary job and original Node trigger before accepting the same witness fence", () => {
    const f = joinedFixture(); validateStagingInputJoin(f.arm, f.trigger, f.release, f.inputs, f.natural); validateStagingFenceWindow(f.arm, f.trigger, f.release, f.natural, f.fence);
  });
  it.each(["other-job", "other-created", "ordinary-clock", "inspection-clock", "unsettled-count", "edit-before-ACK", "edit-after-request", "duplicate-edit"])("refuses conflicting %s", mutation => {
    const f = joinedFixture();
    if (mutation === "other-job") f.inputs = { ...f.inputs, ordinary: { ...f.inputs.ordinary, id: "different-job" } };
    else if (mutation === "other-created") f.inputs = { ...f.inputs, ordinary: { ...f.inputs.ordinary, created_at: "2026-11-28T12:00:00.123457Z" } };
    else if (mutation === "ordinary-clock") f.natural = { ...f.natural, ordinarySubmittedAtNodeMs: 6.1 };
    else if (mutation === "inspection-clock") f.natural = { ...f.natural, inspectedAtNodeMs: 3.9 };
    else if (mutation === "unsettled-count") f.natural = { ...f.natural, unsettledRows: 999 };
    else if (mutation === "edit-before-ACK") f.natural = { ...f.natural, editInvokedAtNodeMs: 6.9 };
    else if (mutation === "edit-after-request") f.natural = { ...f.natural, editInvokedAtNodeMs: 8.1 };
    else f.inputs = { ...f.inputs, appRequests: [...f.inputs.appRequests, ...f.inputs.appRequests] };
    expect(() => validateStagingInputJoin(f.arm, f.trigger, f.release, f.inputs, f.natural)).toThrow();
  });
  it.each([29999.999, 30000, 30000.001])("enforces strict original deadline at %s", frozenAtNodeMs => {
    const f = joinedFixture(); const candidate = { ...f.fence, frozenAtNodeMs };
    if (frozenAtNodeMs < 30000) validateStagingFenceWindow(f.arm, f.trigger, f.release, f.natural, candidate);
    else expect(() => validateStagingFenceWindow(f.arm, f.trigger, f.release, f.natural, candidate)).toThrow();
  });
  it("rejects a substituted replay trigger or changed release-history prefix", () => {
    const f = joinedFixture();
    expect(() => validateStagingFenceWindow(f.arm, f.trigger, f.release, f.natural, { ...f.fence, trigger: { ...f.natural, ordinarySubmittedAtNodeMs: 6.1 } })).toThrow();
    expect(() => validateStagingFenceWindow(f.arm, f.trigger, f.release, f.natural, { ...f.fence, controls: f.fence.controls.slice(1) })).toThrow();
  });
});


describe("complete source-pinned staging validation and unchanged actual order replay", () => {
  it.each([true, false])("accepts complete synthetic two-witness evidence (overlapping body observer=%s)", overlapModelBodyObservation => {
    const parent = mkdtempSync(join(tmpdir(), "entry-staging-complete-"));
    try {
      const f = createStagingFixture(join(parent, "store"), { overlapModelBodyObservation, sourceRoot: resolve(process.cwd(), "../..") });
      validateStagingFence(f.validation, f.fence, f.prefix);
      const stage = validateStagingSupplement(f.validation);
      const replay = replayFinalWorkOrder(f.finalTrace, f.prefix, f.inputs, f.fence);
      validateStagingProof(stage, replay.proof as ReturnType<typeof naturalWorkOrderProof>);
      expect(stage.unboundMember.entry_id).toBe("entry-8");
    } finally { rmSync(parent, { recursive: true }); }
  });
  it.each(["job", "created", "active-owner", "active-sequence", "coverage", "ordinary-clock", "inspection", "unsettled", "exact-deadline", "late-fence"])("rejects complete conflicting %s evidence", mutation => {
    const parent = mkdtempSync(join(tmpdir(), "entry-staging-complete-mutant-"));
    try {
      const f = createStagingFixture(join(parent, "store"), { sourceRoot: resolve(process.cwd(), "../..") });
      const validation = structuredClone(f.validation); // Buffers restored below after structuredClone.
      const candidate = { ...validation, parkedPrefix: f.validation.parkedPrefix, workerSourceBytes: f.validation.workerSourceBytes, runningBytes: f.validation.runningBytes };
      let fence = f.fence;
      if (mutation === "job") candidate.inputs = { ...candidate.inputs, ordinary: { ...candidate.inputs.ordinary, id: "other-job" } };
      else if (mutation === "created") candidate.inputs = { ...candidate.inputs, ordinary: { ...candidate.inputs.ordinary, created_at: "2026-11-28T12:00:00.123457Z" } };
      else if (mutation === "active-owner" || mutation === "active-sequence") candidate.inputs = { ...candidate.inputs, appRequests: candidate.inputs.appRequests.map(row => row.method === "PUT" ? { ...row, ...(mutation === "active-owner" ? { consumerId: "other-owner" } : { sequence: 77 }) } : row) };
      else if (mutation === "coverage") candidate.inputs = { ...candidate.inputs, descriptorIds: candidate.inputs.descriptorIds.slice(1) };
      else if (mutation === "ordinary-clock") candidate.trigger = { ...candidate.trigger, ordinarySubmittedAtNodeMs: 6.1 };
      else if (mutation === "inspection") candidate.trigger = { ...candidate.trigger, inspectedAtNodeMs: 3.9 };
      else if (mutation === "unsettled") candidate.trigger = { ...candidate.trigger, unsettledRows: 999 };
      else fence = { ...fence, frozenAtNodeMs: mutation === "exact-deadline" ? 30000 : 30000.001 };
      expect(() => validateStagingFence(candidate, fence, f.prefix)).toThrow();
    } finally { rmSync(parent, { recursive: true }); }
  });
});


it.each(["generation", "coverage"])("rejects a coherent producer %s substitution that unchanged order replay alone accepts", mutation => {
  const parent = mkdtempSync(join(tmpdir(), "entry-staging-authority-mutant-"));
  try {
    const f = createStagingFixture(join(parent, "store"), { sourceRoot: resolve(process.cwd(), "../..") });
    const rows = f.prefix.toString("utf8").trim().split("\n").map(line => JSON.parse(line) as TraceRecord);
    for (const row of rows) {
      if (mutation === "generation") for (const owner of row.owners ?? []) if (owner.project_id === f.inputs.activeProjectId) owner.generation = 4;
      for (const target of [...(row.target ? [row.target] : []), ...(row.admitted ?? [])]) if (target.project_id === f.inputs.activeProjectId && target.active) {
        for (const owner of target.consumers) if (mutation === "generation") owner.generation = 4; else owner.descriptor_ids = owner.descriptor_ids.slice(1);
      }
    }
    const prefix = Buffer.from(rows.map(row => JSON.stringify(row) + "\n").join(""));
    const final = Buffer.concat([prefix, f.finalTrace.subarray(f.prefix.length)]);
    const fence = { ...f.fence, bytes: prefix.length, sha256: createHash("sha256").update(prefix).digest("hex") };
    expect(() => replayFinalWorkOrder(final, prefix, f.inputs, fence)).not.toThrow();
    expect(() => validateStagingFence(f.validation, fence, prefix)).toThrow();
  } finally { rmSync(parent, { recursive: true }); }
});


it.each(["append-growth", "symlink", "alias", "changed-prefix"])("bounds the parked producer prefix and refuses %s ambiguity", mode => {
  const directory = mkdtempSync(join(tmpdir(), "entry-staging-prefix-")), path = join(directory, "worker-turns.jsonl");
  const prefix = Buffer.from("literal frozen producer prefix\n"), ref = reference("worker-turns.jsonl", prefix);
  try {
    writeFileSync(path, Buffer.concat([prefix, Buffer.from("later appended records\n")]));
    if (mode === "append-growth") expect(readPinnedExternal(path, ref, true).equals(prefix)).toBe(true);
    else {
      if (mode === "symlink") { rmSync(path); writeFileSync(join(directory, "target"), prefix); symlinkSync(join(directory, "target"), path); }
      else if (mode === "alias") linkSync(path, join(directory, "unknown-alias"));
      else writeFileSync(path, Buffer.from("changed frozen producer prefix plus enough trailing bytes\n"));
      expect(() => readPinnedExternal(path, ref, true)).toThrow();
    }
  } finally { rmSync(directory, { recursive: true }); }
});


it.each(["control", "actor-receipt"])("accepts the exact publisher unlink during %s alias enumeration", async kind => {
  const root = mkdtempSync(join(tmpdir(), "entry-staging-alias-completion-"));
  mkdirSync(join(root, "qualification")); const held = kind === "control" ? new StageDirectory(root, true) : null;
  const directory = held?.path ?? root, filename = kind === "control" ? "arm.json" : "stage-actor-receipt.json";
  const target = join(directory, filename), temporary = join(directory, `.publish-${filename}`);
  writeFileSync(target, '{"disposable":true}\n'); linkSync(target, temporary);
  const original = (await vi.importActual<typeof fs>("node:fs")).lstatSync; let completedDuringStat = false;
  const replace = ((path: Parameters<typeof fs.lstatSync>[0], ...args: unknown[]) => {
    if (String(path) === temporary && !completedDuringStat) { rmSync(temporary); completedDuringStat = true; }
    return Reflect.apply(original, fs, [path, ...args]) as ReturnType<typeof fs.lstatSync>;
  }) as typeof fs.lstatSync;
  const spy = vi.mocked(fs.lstatSync).mockImplementation(replace);
  try {
    const budget = new StageDeadline(performance.now());
    if (held) expect((await held.read<{ disposable: boolean }>("arm.json", budget))!.value.disposable).toBe(true);
    else expect((await readStageActorReceipt(target, budget)).ref.filename).toBe("stage-actor-receipt.json");
    expect(completedDuringStat).toBe(true);
  } finally { spy.mockImplementation(original); held?.close(); rmSync(root, { recursive: true }); }
});
