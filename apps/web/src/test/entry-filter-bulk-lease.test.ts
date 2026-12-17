import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import { RotatingBulkLease, type BulkLeaseApi, type BulkLeaseClock, type BulkLeaseOptions, type BulkLeaseWave } from "../entryFilters/bulkLease";
import type { PropertyDemand, PropertyRequest } from "../ligandProperties/types";

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const settle = async () => { for (let index = 0; index < 30; index++) await Promise.resolve(); };
class FakeClock implements BulkLeaseClock {
  time = 1_000_000;
  private next = 0;
  readonly timers = new Map<number, { at: number; callback: () => void }>();
  now = () => this.time;
  setTimeout(callback: () => void, delayMs: number) {
    const id = ++this.next; this.timers.set(id, { at: this.time + delayMs, callback }); return id;
  }
  clearTimeout(handle: unknown) { if (typeof handle === "number") this.timers.delete(handle); }
  async advance(ms: number) {
    const target = this.time + ms;
    for (let callbacks = 0; ; callbacks++) {
      if (callbacks > 1000) throw new Error("Unbounded timer retry in deterministic control");
      const due = [...this.timers].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.time = due[1].at; this.timers.delete(due[0]); due[1].callback(); await settle();
    }
    this.time = target; await settle();
  }
}
const id = (number = 1) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
function request(entry = "entry-a"): PropertyRequest {
  return { entries: [{ entry_id: entry, source_artifact_id: "artifact-a", instance_id: "instance-a", atom_ids: [1, 2, 3] }],
    descriptor_ids: ["heavy_atom_count", "molecular_weight"] };
}
function setup() {
  const clock = new FakeClock(); let allocations = 0, captures = 0;
  const metadata = (project: string, consumerId: string, sequence: number) => ({ project_id: project,
    consumer_id: consumerId, sequence, expires_at: new Date(clock.now() + 60_000).toISOString(), entries: [] });
  const allocate = vi.fn<BulkLeaseApi["allocate"]>().mockImplementation(project => Promise.resolve(metadata(project, id(++allocations), 0)));
  const demand = vi.fn<BulkLeaseApi["demand"]>().mockImplementation((project, consumerId, body) => Promise.resolve(metadata(project, consumerId, body.sequence)));
  const release = vi.fn<BulkLeaseApi["release"]>().mockImplementation((_project, consumerId, sequence) => Promise.resolve({ consumer_id: consumerId, sequence, released: true }));
  const start = vi.fn((wave: BulkLeaseWave) => ({ token: wave.token, index: ++captures }));
  type Capture = ReturnType<typeof start>;
  const response = vi.fn<BulkLeaseOptions<Capture>["onResponse"]>();
  const error = vi.fn<NonNullable<BulkLeaseOptions<Capture>["onError"]>>();
  const slot = new RotatingBulkLease({ api: { allocate, demand, release }, clock, releaseRetryMs: 10_000,
    onRequestStart: start, onResponse: response, onError: error });
  return { slot, clock, allocate, demand, release, start, response, error, metadata };
}

describe("one canonical latest wave and serialized mutation lane", () => {
  it("deep-copies/freezes canonical input, ignores same-body intent and captures each actual PUT", async () => {
    const f = setup(), raw = request("entry-b"); raw.entries.push({ ...request().entries[0], atom_ids: [3, 1, 2] });
    const expected = structuredClone(raw); expected.entries.reverse(); expected.entries[0].atom_ids.sort((a, b) => a - b);
    expected.descriptor_ids.sort();
    f.slot.setWave("project-a", raw); raw.entries[0].atom_ids.push(99); raw.descriptor_ids.push("tpsa"); await settle();
    expect(f.demand).toHaveBeenCalledTimes(1);
    const sent = f.demand.mock.calls[0][2]; expect(sent).toEqual({ ...expected, sequence: 1, scope: "project_filter", active_entry_id: null });
    expect(Object.isFrozen(sent)).toBe(true); expect(Object.isFrozen(sent.entries)).toBe(true);
    expect(Object.isFrozen(sent.entries[0].atom_ids)).toBe(true); expect(Object.isFrozen(sent.descriptor_ids)).toBe(true);
    const reversed = structuredClone(expected); reversed.entries.reverse(); reversed.descriptor_ids.reverse();
    const snapshot = f.slot.getSnapshot(); f.slot.setWave("project-a", reversed);
    expect(f.slot.getSnapshot()).toBe(snapshot); expect(f.demand).toHaveBeenCalledTimes(1);
    expect(f.start).toHaveBeenCalledTimes(1); expect(f.response.mock.calls[0][1]).toBe(f.start.mock.results[0].value);
    expect(f.clock.timers.size).toBe(1);
    f.slot.clear(); await settle();
  });
  it("coalesces rapid body changes during allocation and a held PUT into the latest body only", async () => {
    const f = setup(), allocation = deferred<unknown>(), first = deferred<unknown>();
    f.allocate.mockReturnValueOnce(allocation.promise); f.demand.mockReturnValueOnce(first.promise);
    f.slot.setWave("project-a", request("first"));
    for (let i = 0; i < 100; i++) f.slot.setWave("project-a", request(`entry-${i}`));
    expect(f.allocate).toHaveBeenCalledTimes(1); expect(f.demand).not.toHaveBeenCalled();
    allocation.resolve(f.metadata("project-a", id(), 0)); await settle();
    expect(f.demand).toHaveBeenCalledTimes(1); expect(f.demand.mock.calls[0][2].entries[0].entry_id).toBe("entry-99");
    for (let i = 100; i < 200; i++) f.slot.setWave("project-a", request(`entry-${i}`));
    expect(f.demand).toHaveBeenCalledTimes(1);
    first.resolve(f.metadata("project-a", id(), 1)); await settle();
    expect(f.demand).toHaveBeenCalledTimes(2); expect(f.demand.mock.calls[1][2].entries[0].entry_id).toBe("entry-199");
    expect(f.demand.mock.calls.map(call => call[2].sequence)).toEqual([1, 2]);
    expect(f.response).toHaveBeenCalledTimes(1); expect(f.allocate).toHaveBeenCalledTimes(1);
    f.slot.clear(); await settle();
  });
  it("renews every20seconds with identical body/sequence and preserves the server failure latch", async () => {
    const f = setup(); let generation = 0, lastSequence = 0, failed = false;
    f.demand.mockImplementation((project, consumer, body) => {
      if (body.sequence > lastSequence) { generation++; failed = false; }
      lastSequence = body.sequence;
      const result = { ...f.metadata(project, consumer, body.sequence), failure_latched: failed };
      return Promise.resolve(result);
    });
    f.slot.setWave("project-a", request()); await settle(); failed = true;
    // A held foreground READ lives outside this mutation adapter.
    const read = deferred<unknown>(); let readSettled = false; void read.promise.then(() => { readSettled = true; });
    await f.clock.advance(60_000);
    expect(readSettled).toBe(false); expect(f.demand).toHaveBeenCalledTimes(4);
    expect(f.demand.mock.calls.map(call => call[2])).toEqual(Array(4).fill(f.demand.mock.calls[0][2]));
    expect(generation).toBe(1); expect(f.response.mock.calls.at(-1)?.[2]).toMatchObject({ failure_latched: true });
    f.slot.retryWave(); await settle(); expect(f.demand.mock.calls.at(-1)?.[2].sequence).toBe(2); expect(generation).toBe(2);
    f.slot.setWave("project-a", request("different")); await settle();
    expect(f.demand.mock.calls.at(-1)?.[2].sequence).toBe(3); expect(generation).toBe(3);
    read.resolve({}); f.slot.clear(); await settle();
  });
  it("reserves the larger sequence before dispatching an explicit retry", async () => {
    const f = setup(); f.slot.setWave("project-a", request()); await settle();
    f.demand.mockImplementation((project, consumer, body) => {
      expect(f.slot.getSnapshot().lease?.sequence).toBe(body.sequence);
      return Promise.resolve(f.metadata(project, consumer, body.sequence));
    });
    f.slot.retryWave(); await settle(); expect(f.demand.mock.calls.at(-1)?.[2].sequence).toBe(2);
    f.slot.clear(); await settle(); expect(f.release.mock.calls[0][2]).toBe(3);
  });
  it("forwards opaque consumer data to its caller without doing scientific qualification", async () => {
    const f = setup(), opaque = { ...f.metadata("project-a", id(), 1), entries: "caller owns qualification" };
    f.demand.mockResolvedValueOnce(opaque); f.slot.setWave("project-a", request()); await settle();
    expect(f.response.mock.calls[0][2]).toBe(opaque); expect(f.slot.getSnapshot().state).toBe("active");
    f.slot.clear(); await settle();
  });
});

describe("late allocations, Stop and visit retirement", () => {
  for (const change of ["stop", "project", "project ABA", "Stop ABA", "deactivate ABA"] as const) {
    it(`releases a late allocation after ${change} before another allocation or PUT`, async () => {
      const f = setup(), allocation = deferred<unknown>(), release = deferred<unknown>();
      f.allocate.mockReturnValueOnce(allocation.promise); f.release.mockReturnValueOnce(release.promise);
      f.slot.setWave("project-a", request());
      if (change === "stop" || change === "Stop ABA") f.slot.clear();
      if (change === "project" || change === "project ABA") f.slot.setWave("project-b", request());
      if (change === "project ABA" || change === "Stop ABA") f.slot.setWave("project-a", request());
      if (change === "deactivate ABA") { f.slot.deactivate(); f.slot.activate(); }
      allocation.resolve(f.metadata("project-a", id(), 0)); await settle();
      expect(f.release).toHaveBeenCalledExactlyOnceWith("project-a", id(), 1);
      expect(f.demand).not.toHaveBeenCalled(); expect(f.allocate).toHaveBeenCalledTimes(1);
      expect(f.slot.getSnapshot().state).toBe("releasing");
      release.resolve({ consumer_id: id(), sequence: 1, released: true }); await settle();
      expect(f.allocate).toHaveBeenCalledTimes(change === "stop" ? 1 : 2);
      if (change !== "stop") expect(f.demand).toHaveBeenCalledTimes(1);
      f.slot.clear(); await settle();
    });
  }
  it("waits for a held PUT, then releases above its issued sequence and suppresses the retired response", async () => {
    const f = setup(), put = deferred<unknown>(); f.demand.mockReturnValueOnce(put.promise);
    f.slot.setWave("project-a", request()); await settle(); f.slot.clear();
    expect(f.slot.getSnapshot().state).toBe("releasing"); expect(f.slot.getSnapshot().lease?.expiresAt).toBeNull();
    await f.clock.advance(120_000); expect(f.release).not.toHaveBeenCalled(); expect(f.allocate).toHaveBeenCalledTimes(1);
    put.resolve(f.metadata("project-a", id(), 1)); await settle();
    expect(f.release).toHaveBeenCalledExactlyOnceWith("project-a", id(), 2);
    expect(f.response).not.toHaveBeenCalled(); expect(f.slot.getSnapshot().state).toBe("idle"); expect(f.clock.timers.size).toBe(0);
  });
  it("keeps release retirement latched when a departed project returns during DELETE", async () => {
    const f = setup(), ack = deferred<unknown>(); f.slot.setWave("project-a", request()); await settle();
    f.release.mockReturnValueOnce(ack.promise); f.slot.setWave("project-b", request()); await settle();
    f.slot.setWave("project-a", request("replacement"));
    expect(f.slot.getSnapshot().state).toBe("releasing"); expect(f.demand).toHaveBeenCalledTimes(1);
    ack.resolve({ consumer_id: id(), sequence: 2, released: true }); await settle();
    expect(f.allocate).toHaveBeenCalledTimes(2); expect(f.demand.mock.calls.at(-1)?.[1]).toBe(id(2));
    f.slot.clear(); await settle();
  });
  it("deactivation stops renewal/publication and safely closes the slot before activation resumes", async () => {
    const f = setup(); f.slot.setWave("project-a", request()); await settle();
    f.slot.deactivate(); await settle(); expect(f.slot.getSnapshot().state).toBe("idle"); expect(f.clock.timers.size).toBe(0);
    await f.clock.advance(120_000); expect(f.allocate).toHaveBeenCalledTimes(1); expect(f.demand).toHaveBeenCalledTimes(1);
    f.slot.activate(); await settle(); expect(f.allocate).toHaveBeenCalledTimes(2); expect(f.demand).toHaveBeenCalledTimes(2);
    f.slot.deactivate(); await settle(); expect(f.clock.timers.size).toBe(0);
  });
});

describe("unknown POST outcomes are quarantined", () => {
  for (const outcome of ["network", "generic503", "wrongstatus", "lost after Stop"] as const) {
    it(`never allocates again automatically after ${outcome}, including retry and lifecycle replay`, async () => {
      const f = setup(), allocation = deferred<unknown>(); f.allocate.mockReturnValueOnce(allocation.promise);
      f.slot.setWave("project-a", request()); if (outcome === "lost after Stop") f.slot.clear();
      allocation.reject(outcome === "generic503" ? new ApiError(503, "property_request_busy", "busy")
        : outcome === "wrongstatus" ? new ApiError(409, "property_capacity_unavailable", "capacity") : new Error("Network response lost"));
      await settle(); expect(f.slot.getSnapshot().state).toBe("allocation_uncertain");
      expect(f.slot.getSnapshot().reason).toContain("Reload the session");
      f.slot.retryWave(); f.slot.clear(); f.slot.setWave("project-b", request()); f.slot.deactivate(); f.slot.activate();
      await f.clock.advance(300_000);
      expect(f.allocate).toHaveBeenCalledTimes(1); expect(f.demand).not.toHaveBeenCalled(); expect(f.release).not.toHaveBeenCalled();
      expect(f.clock.timers.size).toBe(0); expect(f.slot.getSnapshot().state).toBe("allocation_uncertain");
    });
  }
  for (const control of ["id", "project", "sequence", "expiry", "empty allocation"] as const) it(`quarantines malformed ${control} allocation metadata`, async () => {
    const f = setup(), response: Record<string, unknown> = f.metadata("project-a", id(), 0);
    if (control === "id") response.consumer_id = "not-an-issued-uuid";
    if (control === "project") response.project_id = "other";
    if (control === "sequence") response.sequence = 1;
    if (control === "expiry") delete response.expires_at;
    if (control === "empty allocation") response.entries = [request().entries[0]];
    f.allocate.mockResolvedValueOnce(response); f.slot.setWave("project-a", request()); await settle(); f.slot.retryWave();
    await f.clock.advance(120_000);
    expect(f.slot.getSnapshot().state).toBe("allocation_uncertain"); expect(f.allocate).toHaveBeenCalledTimes(1);
    expect(f.demand).not.toHaveBeenCalled();
  });
  it("permits an explicit retry only after the documented preallocation capacity rejection", async () => {
    const f = setup(); f.allocate.mockRejectedValueOnce(new ApiError(503, "property_capacity_unavailable", "capacity"));
    f.slot.setWave("project-a", request()); await settle(); await f.clock.advance(120_000);
    expect(f.allocate).toHaveBeenCalledTimes(1); expect(f.slot.getSnapshot().state).toBe("idle");
    f.slot.retryWave(); await settle(); expect(f.allocate).toHaveBeenCalledTimes(2); expect(f.slot.getSnapshot().state).toBe("active");
    f.slot.clear(); await settle();
  });
});

describe("exact deleted-project recovery", () => {
  it("allows project B after exact preallocation project_not_found without quarantining the slot", async () => {
    const f = setup(); f.allocate.mockRejectedValueOnce(new ApiError(404, "project_not_found", "Project was deleted"));
    f.slot.setWave("project-a", request()); await settle();
    expect(f.slot.getSnapshot().state).toBe("idle");
    await f.clock.advance(120_000); expect(f.allocate).toHaveBeenCalledTimes(1);
    f.slot.setWave("project-b", request()); await settle();
    expect(f.allocate).toHaveBeenCalledTimes(2); expect(f.slot.getSnapshot().state).toBe("active");
    expect(f.demand.mock.calls.map(call => call[0])).toEqual(["project-b"]);
    f.slot.clear(); await settle();
  });
  it("retains latest desired ownership when a held allocation reports exact project absence", async () => {
    const f = setup(), allocation = deferred<unknown>(); f.allocate.mockReturnValueOnce(allocation.promise);
    f.slot.setWave("project-a", request()); f.slot.setWave("project-b", request("latest"));
    allocation.reject(new ApiError(404, "project_not_found", "Project A no longer exists")); await settle();
    expect(f.allocate.mock.calls.map(call => call[0])).toEqual(["project-a", "project-b"]);
    expect(f.demand.mock.calls[0][2].entries[0].entry_id).toBe("latest");
    expect(f.error).not.toHaveBeenCalled(); expect(f.response.mock.calls.map(call => call[0].projectId)).toEqual(["project-b"]);
    f.slot.clear(); await settle();
  });
  it("frees a deleted project's known consumer after lost renewal proof without repeated DELETEs or TTL guesses", async () => {
    const f = setup(); f.slot.setWave("project-a", request()); await settle();
    expect(f.slot.getSnapshot().lease?.expiresAt).toBe(1_060_000);
    f.demand.mockRejectedValueOnce(new ApiError(404, "project_not_found", "Project A was deleted"));
    await f.clock.advance(20_000); expect(f.slot.getSnapshot().lease?.expiresAt).toBeNull();
    f.release.mockImplementation((project, consumer, sequence) => project === "project-a"
      ? Promise.reject(new ApiError(404, "project_not_found", "Project A was deleted"))
      : Promise.resolve({ consumer_id: consumer, sequence, released: true }));
    f.slot.setWave("project-b", request()); await settle(); await f.clock.advance(120_000);
    expect(f.allocate.mock.calls.map(call => call[0])).toEqual(["project-a", "project-b"]);
    expect(f.release.mock.calls.filter(call => call[0] === "project-a")).toEqual([["project-a", id(), 2]]);
    expect(f.slot.getSnapshot().state).toBe("active"); expect(f.slot.getSnapshot().lease?.projectId).toBe("project-b");
    expect(f.response.mock.calls.slice(1).every(call => call[0].projectId === "project-b")).toBe(true);
    f.slot.clear(); await settle();
  });
  for (const error of [new ApiError(404, "entry_not_found", "missing"), new ApiError(404, "request_failed", "project_not_found"),
    new ApiError(403, "project_not_found", "missing"), new Error("404/project_not_found")]) {
    it(`keeps ${error instanceof ApiError ? `${error.status}/${error.code}` : error.name} uncertain unless both exact typed code and status match`, async () => {
      const allocation = setup(); allocation.allocate.mockRejectedValueOnce(error);
      allocation.slot.setWave("project-a", request()); await settle(); allocation.slot.setWave("project-b", request());
      await allocation.clock.advance(120_000);
      expect(allocation.slot.getSnapshot().state).toBe("allocation_uncertain"); expect(allocation.allocate).toHaveBeenCalledTimes(1);
      const release = setup(); release.slot.setWave("project-a", request()); await settle();
      release.demand.mockRejectedValueOnce(new Error("Unknown renewal commit")); await release.clock.advance(20_000);
      release.release.mockRejectedValue(error); release.slot.setWave("project-b", request()); await settle();
      await release.clock.advance(120_000);
      expect(release.slot.getSnapshot().state).toBe("release_uncertain"); expect(release.allocate).toHaveBeenCalledTimes(1);
      release.release.mockImplementation((_project, consumer, sequence) => Promise.resolve({ consumer_id: consumer, sequence, released: true }));
      release.slot.clear(); release.slot.retryWave(); await release.clock.advance(10_000);
    });
  }
});

describe("known-ID uncertainty, exact release retries and expiry proofs", () => {
  for (const control of ["consumer", "project", "sequence", "expiry"] as const) it(`withholds a malformed ${control} PUT reply and loses the old expiry proof`, async () => {
    const f = setup(), response: Record<string, unknown> = f.metadata("project-a", id(), 1);
    if (control === "consumer") response.consumer_id = id(20);
    if (control === "project") response.project_id = "other";
    if (control === "sequence") response.sequence = 0;
    if (control === "expiry") response.expires_at = "invalid";
    f.demand.mockResolvedValueOnce(response); f.slot.setWave("project-a", request()); await settle();
    expect(f.response).not.toHaveBeenCalled(); expect(f.error).toHaveBeenCalledTimes(1);
    expect(f.slot.getSnapshot().lease).toMatchObject({ expiresAt: null, extensionUnconfirmed: true });
    await f.clock.advance(20_000); expect(f.demand.mock.calls.map(call => call[2].sequence)).toEqual([1, 1]);
    expect(f.slot.getSnapshot().lease?.extensionUnconfirmed).toBe(true);
    f.slot.retryWave(); await settle();
    expect(f.slot.getSnapshot().lease?.extensionUnconfirmed).toBe(false);
    f.slot.clear(); await settle(); expect(f.release.mock.calls[0][2]).toBe(3);
  });
  for (const control of ["consumer", "sequence", "released", "missing"] as const) it(`requires an exact ${control} release acknowledgement and repeats the identical DELETE`, async () => {
    const f = setup(); f.slot.setWave("project-a", request()); await settle();
    f.release.mockResolvedValueOnce(control === "missing" ? null : { consumer_id: control === "consumer" ? id(2) : id(),
      sequence: control === "sequence" ? 1 : 2, released: control === "released" ? "true" : true });
    f.slot.clear(); await settle(); f.slot.setWave("project-b", request());
    expect(f.slot.getSnapshot().state).toBe("release_uncertain"); expect(f.allocate).toHaveBeenCalledTimes(1);
    await f.clock.advance(10_000);
    expect(f.release.mock.calls.slice(0, 2)).toEqual([["project-a", id(), 2], ["project-a", id(), 2]]);
    expect(f.allocate).toHaveBeenCalledTimes(2); f.slot.clear(); await settle();
  });
  it("never reuses an old expiry after a lost renewal may have extended the server lease", async () => {
    const f = setup(); f.slot.setWave("project-a", request()); await settle();
    const oldExpiry = f.slot.getSnapshot().lease!.expiresAt!;
    f.demand.mockRejectedValueOnce(new Error("Renewal response lost after possible commit")); await f.clock.advance(20_000);
    expect(f.slot.getSnapshot().lease?.expiresAt).toBeNull();
    f.release.mockRejectedValue(new Error("DELETE response lost")); f.slot.setWave("project-b", request()); await settle();
    await f.clock.advance(70_000); expect(f.clock.now()).toBeGreaterThan(oldExpiry);
    expect(f.allocate).toHaveBeenCalledTimes(1); expect(f.slot.getSnapshot().state).toBe("release_uncertain");
    expect(f.release.mock.calls.every(call => call[2] === 2)).toBe(true);
    f.release.mockImplementation((_project, consumerId, sequence) => Promise.resolve({ consumer_id: consumerId, sequence, released: true }));
    f.slot.retryWave(); await settle(); expect(f.allocate).toHaveBeenCalledTimes(2);
    expect(f.demand.mock.calls.slice(0, 2).map(call => call[2].sequence)).toEqual([1, 1]);
    f.slot.clear(); await settle();
  });
  it("a successful same-sequence renewal cannot fence an earlier lost request at that sequence", async () => {
    const f = setup(); f.slot.setWave("project-a", request()); await settle();
    f.demand.mockRejectedValueOnce(new Error("Lost same-sequence update")); await f.clock.advance(20_000);
    await f.clock.advance(20_000); // This successful ACK does not supersede the old sequence1.
    expect(f.demand.mock.calls.map(call => call[2].sequence)).toEqual([1, 1, 1]);
    expect(f.slot.getSnapshot().lease?.expiresAt).toBeNull();
    f.release.mockRejectedValue(new Error("Unconfirmed release")); f.slot.setWave("project-b", request()); await settle();
    await f.clock.advance(120_000);
    expect(f.allocate).toHaveBeenCalledTimes(1); expect(f.slot.getSnapshot().state).toBe("release_uncertain");
    f.release.mockImplementation((_project, consumerId, sequence) => Promise.resolve({ consumer_id: consumerId, sequence, released: true }));
    f.slot.retryWave(); await settle(); expect(f.allocate).toHaveBeenCalledTimes(2);
    f.slot.clear(); await settle();
  });
  it("allows expiry fallback when every extending PUT was acknowledged", async () => {
    const f = setup(); f.slot.setWave("project-a", request()); await settle();
    const expiry = f.slot.getSnapshot().lease!.expiresAt!;
    f.release.mockRejectedValue(new Error("Release response lost")); f.slot.setWave("project-b", request()); await settle();
    await f.clock.advance(59_999); expect(f.allocate).toHaveBeenCalledTimes(1);
    await f.clock.advance(1); expect(f.clock.now()).toBe(expiry); expect(f.allocate).toHaveBeenCalledTimes(2);
    f.release.mockImplementation((_project, consumerId, sequence) => Promise.resolve({ consumer_id: consumerId, sequence, released: true }));
    f.slot.clear(); await settle();
  });
  it("does not build an automatic allocation chain for an expired known consumer", async () => {
    const f = setup(); f.demand.mockRejectedValueOnce(new ApiError(409, "property_consumer_expired", "expired"));
    f.slot.setWave("project-a", request()); await settle(); await f.clock.advance(120_000);
    expect(f.allocate).toHaveBeenCalledTimes(1); expect(f.release).toHaveBeenCalledExactlyOnceWith("project-a", id(), 2);
    f.slot.retryWave(); await settle(); expect(f.allocate).toHaveBeenCalledTimes(2);
    f.slot.clear(); await settle();
  });
  it("a higher acknowledged DELETE prevents a lost old PUT from reviving server work later", async () => {
    const f = setup(), commit = deferred<unknown>(); let serverSequence = 0, serverReleased = false, oldRejected = false;
    const issued: PropertyDemand[] = [];
    f.demand.mockImplementation((_project, _consumer, body) => {
      issued.push(body);
      // Independent server continuation: its response is lost before this commit arrives.
      void commit.promise.then(() => {
        if (body.sequence < serverSequence) oldRejected = true;
        else { serverSequence = body.sequence; serverReleased = false; }
      });
      return Promise.reject(new Error("Lost PUT reply"));
    });
    f.release.mockImplementation((_project, consumer, sequence) => {
      expect(sequence).toBeGreaterThan(issued[0].sequence);
      serverSequence = sequence; serverReleased = true;
      return Promise.resolve({ consumer_id: consumer, sequence, released: true });
    });
    f.slot.setWave("project-a", request()); await settle(); f.slot.clear(); await settle();
    expect(f.slot.getSnapshot().state).toBe("idle"); commit.resolve({}); await settle();
    expect(oldRejected).toBe(true); expect(serverReleased).toBe(true); expect(serverSequence).toBe(2);
    expect(f.response).not.toHaveBeenCalled(); expect(f.clock.timers.size).toBe(0);
  });
});

describe("callback and subscription lifecycle", () => {
  it("does not dispatch a body retired inside its start capture", async () => {
    const f = setup(); f.start.mockImplementationOnce(wave => { f.slot.clear(); return { token: wave.token, index: 1 }; });
    f.slot.setWave("project-a", request()); await settle();
    expect(f.demand).not.toHaveBeenCalled(); expect(f.release).toHaveBeenCalledExactlyOnceWith("project-a", id(), 1);
    expect(f.slot.getSnapshot().state).toBe("idle");
  });
  it("does not confuse a response callback error with an unacknowledged extending mutation", async () => {
    const f = setup(); f.response.mockImplementationOnce(() => { throw new Error("Caller rejected data"); });
    f.slot.setWave("project-a", request()); await settle();
    expect(f.error).toHaveBeenCalledTimes(1); expect(f.slot.getSnapshot().lease?.extensionUnconfirmed).toBe(false);
    f.slot.clear(); await settle();
  });
  it("subscribes with stable snapshots, tears down exact subscriptions and leaves no timer after release", async () => {
    const f = setup(), listener = vi.fn(), unsubscribe = f.slot.subscribe(listener);
    expect(f.slot.getSnapshot()).toBe(f.slot.getSnapshot()); f.slot.setWave("project-a", request()); await settle();
    expect(listener).toHaveBeenCalled(); unsubscribe(); listener.mockClear(); f.slot.deactivate(); await settle();
    expect(listener).not.toHaveBeenCalled(); expect(f.clock.timers.size).toBe(0);
  });
});
