import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { Entry } from "../api/types";
import { ProjectPropertyAcquisition, type PropertyAcquisitionApi, type PropertyAcquisitionBinding } from "../entryFilters/acquisition";
import type { BulkLeaseClock } from "../entryFilters/bulkLease";
import { ProjectPropertyMatrix, type MatrixContext } from "../entryFilters/matrix";
import type { DescriptorRegistry, PropertyAggregate, PropertyCurrent, PropertyRequest } from "../ligandProperties/types";
import { propertyEntry, propertyRegistry, propertyResult } from "./ligand-properties-fixtures";

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function settle() { for (let index = 0; index < 160; index++) await Promise.resolve(); }
class Clock implements BulkLeaseClock {
  time = 1_000_000;
  private next = 0;
  readonly timers = new Map<number, { at: number; callback: () => void }>();
  now = () => this.time;
  setTimeout(callback: () => void, delayMs: number) {
    const handle = ++this.next; this.timers.set(handle, { at: this.time + delayMs, callback }); return handle;
  }
  clearTimeout(handle: unknown) { if (typeof handle === "number") this.timers.delete(handle); }
  async advance(ms: number) {
    const end = this.time + ms;
    for (let count = 0; ; count++) {
      if (count > 1000) throw new Error("Unbounded deterministic timer loop");
      const due = [...this.timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.time = due[1].at; this.timers.delete(due[0]); due[1].callback(); await settle();
    }
    this.time = end; await settle();
  }
}
const consumerId = (index = 1) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
const controllers: ProjectPropertyAcquisition[] = [];
afterEach(async () => { controllers.splice(0).forEach(controller => controller.deactivate()); await settle(); });
function entry(id: string): Entry { return { ...propertyEntry(`artifact-${id}`), id, original_artifact_id: `original-${id}` }; }
function aggregate(projectId: string, body: PropertyRequest, status: PropertyCurrent["status"] = "ready", registry = propertyRegistry): PropertyAggregate {
  const wanted = new Set(body.descriptor_ids);
  const descriptorIds = [...registry.definitions].sort((a, b) => a.order - b.order).filter(item => wanted.has(item.id)).map(item => item.id);
  return { project_id: projectId, entries: body.entries.map(source => propertyResult({ projectId, source,
    originalArtifactId: `original-${source.entry_id}`, registry, descriptorIds }, status).entries[0]) };
}
function hintRows(projectId: string, body: PropertyRequest, ids = body.entries.map(source => source.entry_id)): PropertyAggregate {
  const result = aggregate(projectId, body);
  for (const row of result.entries) if (ids.includes(row.source.entry_id)) {
    row.status = "unavailable"; row.report = null; row.reason = "Controlled verification capacity.";
    row.read_constraint = { code: "verification_batch_bytes" };
  }
  return result;
}
function physical(projectId: string, body: PropertyRequest, id = body.entries[0].entry_id): PropertyAggregate {
  const result = aggregate(projectId, body), row = result.entries.find(item => item.source.entry_id === id)!;
  row.status = "failed"; row.report = null; row.reason = "artifact_unavailable";
  row.source_failure = { source_verification: "current", reason: "artifact_unavailable", source_identity: {
    project_id: projectId, entry_id: id, current_artifact_id: row.source.source_artifact_id, original_artifact_id: `original-${id}` } };
  return result;
}
function setup(count = 2, admitted = 2, registry: DescriptorRegistry = propertyRegistry) {
  const clock = new Clock(), ids = Array.from({ length: count }, (_, index) => index < 3 ? ["a", "b", "c"][index] : `entry-${index}`);
  let context: MatrixContext = { activeProjectId: "project-1", project: { id: "project-1", entries: ids.map(entry) },
    registry, descriptorIds: ["molecular_weight"] };
  const physicalFacts: string[] = [];
  const matrix = new ProjectPropertyMatrix(() => context, proof => {
    physicalFacts.push(proof.source.entryId); matrix.invalidateSource({ ...proof, token: Object.freeze({}) });
  });
  matrix.reconcile();
  let allocations = 0;
  const metadata = (projectId: string, sequence: number, id = consumerId()) => ({ project_id: projectId, consumer_id: id,
    sequence, expires_at: new Date(clock.now() + 60_000).toISOString() });
  const api = {
    read: vi.fn<PropertyAcquisitionApi["read"]>((projectId, body) => Promise.resolve(aggregate(projectId, body, "ready", registry))),
    allocate: vi.fn<PropertyAcquisitionApi["allocate"]>(projectId => Promise.resolve({ ...metadata(projectId, 0, consumerId(++allocations)), entries: [] })),
    demand: vi.fn<PropertyAcquisitionApi["demand"]>((projectId, id, body) => Promise.resolve({ ...metadata(projectId, body.sequence, id),
      ...aggregate(projectId, body, "pending", registry) })),
    release: vi.fn<PropertyAcquisitionApi["release"]>((_projectId, id, sequence) => Promise.resolve({ consumer_id: id, sequence, released: true })),
  };
  const refresh = vi.fn<PropertyAcquisitionBinding["refreshProject"]>(() => Promise.resolve());
  const binding = { matrix, refreshProject: refresh };
  const controller = new ProjectPropertyAcquisition({ api, clock, admit: candidates => candidates.slice(0, admitted).map(row => row.entryId),
    pollMs: 1000, releaseRetryMs: 10_000 });
  controllers.push(controller); controller.bind(binding);
  return { controller, matrix, api, clock, metadata, binding, refresh, ids, physicalFacts,
    context: () => context,
    set(next: Partial<MatrixContext>) { context = { ...context, ...next }; matrix.reconcile(); },
    replace(id: string, artifact: string) {
      context = { ...context, project: { ...context.project!, entries: context.project!.entries.map(item => item.id === id
        ? { ...item, current_artifact_id: artifact, ligand_designation: { ...item.ligand_designation, source_artifact_id: artifact } } : item) } };
      matrix.reconcile();
    } };
}
type Harness = ReturnType<typeof setup>;
async function heldStoppedOwner(h = setup(1)) {
  pending(h); h.controller.activate(); await settle();
  const deletion = deferred<unknown>(); h.api.release.mockReturnValueOnce(deletion.promise);
  h.controller.stop(); await settle();
  expect(h.controller.getSnapshot().lease.mutation).toBe("release");
  const release = h.api.release.mock.calls[0];
  return { h, reads: h.api.read.mock.calls.length, async acknowledge() {
    deletion.resolve({ consumer_id: release[1], sequence: release[2], released: true }); await settle();
  } };
}
function number(h: Harness, id = "a", descriptor = "molecular_weight") {
  const facts = h.matrix.getSnapshot().facts.get(id), cell = facts?.state === "current" ? facts.cells.get(descriptor) : undefined;
  return cell?.state === "ready" ? cell.value : undefined;
}
function pending(h: Harness) {
  h.api.read.mockImplementation((projectId, body) => Promise.resolve(aggregate(projectId, body, "pending", h.context().registry)));
}
function fault(code = "structure_artifact_conflict", status = 409) { return new ApiError(status, code, "Controlled request rejection."); }

describe("READ-first acquisition and immutable stable waves", () => {
  it("reads every eligible row through injected admission and never allocates for warm required coverage", async () => {
    const h = setup(1000, 100);
    h.controller.activate(); await settle();
    expect(h.api.read).toHaveBeenCalledTimes(10);
    expect(new Set(h.api.read.mock.calls.flatMap(call => call[1].entries.map(source => source.entry_id))).size).toBe(1000);
    expect(h.api.allocate).not.toHaveBeenCalled(); expect(h.api.demand).not.toHaveBeenCalled();
    expect(h.controller.getSnapshot().unsettledRows).toBe(0);
    h.replace("a", "changed-a"); await settle();
    expect(h.api.read).toHaveBeenCalledTimes(11);
    expect(h.api.read.mock.calls[10][1].entries.map(source => source.entry_id)).toEqual(["a"]);
    expect(number(h, "b")).toBe(46.069);
    h.set({ project: { ...h.context().project!, entries: h.context().project!.entries.map(item => ({ ...item, name: "Renamed", visible: false })) } });
    await settle(); expect(h.api.read).toHaveBeenCalledTimes(11);
  });

  it("keeps required partial READ coverage and terminalizes complete required coverage despite producer pending", async () => {
    const h = setup(1);
    h.api.read.mockImplementation((projectId, body) => {
      const result = aggregate(projectId, body);
      result.entries[0].status = "pending";
      return Promise.resolve(result);
    });
    h.controller.activate(); await settle();
    expect(number(h)).toBe(46.069); expect(h.api.allocate).not.toHaveBeenCalled();
    expect(h.controller.getSnapshot().unsettledRows).toBe(0);
  });

  it("preserves a qualified partial MW while requiring a real READ for missing TPSA", async () => {
    const h = setup(1), held = deferred<unknown>(); h.set({ descriptorIds: ["molecular_weight", "tpsa"] });
    h.api.read.mockImplementationOnce((projectId, body) => {
      const result = aggregate(projectId, body), row = result.entries[0];
      row.status = "pending"; row.report!.coverage = ["molecular_weight"];
      row.report!.values = row.report!.values.filter(value => value.descriptor_id === "molecular_weight");
      return Promise.resolve(result);
    }).mockReturnValueOnce(held.promise);
    h.api.demand.mockImplementation((projectId, _id, body) => {
      const result = aggregate(projectId, body); result.entries[0].report!.values.find(value => value.descriptor_id === "tpsa")!.value = 999;
      return Promise.resolve({ ...h.metadata(projectId, body.sequence), ...result });
    });
    h.controller.activate(); await settle();
    expect(number(h)).toBe(46.069); expect(number(h, "a", "tpsa")).toBeUndefined();
    expect(h.api.demand).toHaveBeenCalledTimes(1); expect(h.api.read).toHaveBeenCalledTimes(2);
    held.resolve(aggregate("project-1", h.api.read.mock.calls[1][1])); await settle();
    expect(number(h, "a", "tpsa")).toBe(20.23);
  });

  it("keeps completed wave members and its sequence/body stable until every required row settles", async () => {
    const h = setup(); pending(h);
    h.api.read.mockImplementationOnce((projectId, body) => Promise.resolve(aggregate(projectId, body, "pending")))
      .mockImplementationOnce((projectId, body) => {
        const result = aggregate(projectId, body, "pending"); result.entries[0] = aggregate(projectId, body).entries[0]; return Promise.resolve(result);
      });
    h.controller.activate(); await settle();
    expect(number(h)).toBe(46.069); expect(number(h, "b")).toBeUndefined();
    const first = h.api.demand.mock.calls[0][2];
    await h.clock.advance(1000);
    expect(h.api.demand).toHaveBeenCalledTimes(1);
    expect(h.api.read.mock.calls[2][1].entries.map(source => source.entry_id)).toEqual(["a", "b"]);
    expect(first.sequence).toBe(1);
    h.api.read.mockImplementation((projectId, body) => Promise.resolve(aggregate(projectId, body)));
    await h.clock.advance(1000);
    expect(h.api.demand).toHaveBeenCalledTimes(1); expect(h.api.release).toHaveBeenCalledTimes(1);
    expect(number(h, "b")).toBe(46.069);
  });

  it("renews independently at20s with the same sequence while a READ is held", async () => {
    const h = setup(), held = deferred<unknown>(); pending(h);
    h.api.read.mockImplementationOnce((projectId, body) => Promise.resolve(aggregate(projectId, body, "pending")))
      .mockReturnValueOnce(held.promise);
    h.api.demand.mockImplementation((projectId, _id, body) => {
      const result = aggregate(projectId, body); for (const row of result.entries) row.report!.values[0].value = 999;
      return Promise.resolve({ ...h.metadata(projectId, body.sequence), ...result });
    });
    h.controller.activate(); await settle();
    expect(h.api.read).toHaveBeenCalledTimes(2); expect(number(h)).toBeUndefined();
    const first = h.api.demand.mock.calls[0][2];
    await h.clock.advance(20_000);
    expect(h.api.demand).toHaveBeenCalledTimes(2);
    expect(h.api.demand.mock.calls[1][2]).toEqual(first); expect(h.api.read).toHaveBeenCalledTimes(2);
    expect(number(h)).toBeUndefined();
    held.resolve(aggregate("project-1", h.api.read.mock.calls[1][1])); await settle();
    expect(number(h)).toBe(46.069);
  });

  it("continues qualified READ publication while the accepted PUT acknowledgement is held", async () => {
    const h = setup(1), acknowledgement = deferred<unknown>();
    let committed = false;
    h.api.read.mockImplementation((projectId, body) => Promise.resolve(aggregate(projectId, body, committed ? "ready" : "pending")));
    h.api.demand.mockImplementationOnce(() => { committed = true; return acknowledgement.promise; });
    h.controller.activate(); await settle();
    expect(committed).toBe(true); expect(h.api.demand).toHaveBeenCalledTimes(1);
    expect(h.controller.getSnapshot().lease.mutation).toBe("demand");
    expect(number(h)).toBeUndefined();
    await h.clock.advance(1000);
    expect(number(h)).toBe(46.069); expect(h.api.read).toHaveBeenCalledTimes(2);
    expect(h.controller.getSnapshot().lease.mutation).toBe("demand");
    expect(h.api.allocate).toHaveBeenCalledTimes(1);
    const sent = h.api.demand.mock.calls[0][2], late = aggregate("project-1", sent);
    late.entries[0].report!.values[0].value = 999;
    acknowledgement.resolve({ ...h.metadata("project-1", sent.sequence), ...late }); await settle();
    expect(number(h)).toBe(46.069); expect(h.api.allocate).toHaveBeenCalledTimes(1);
    expect(h.api.demand).toHaveBeenCalledTimes(1); expect(h.api.release).toHaveBeenCalledTimes(1);
  });

  it("does not postpone an earlier READ deadline when renewal dispatches without an acknowledgement", async () => {
    const h = setup(4, 2), laterRead = deferred<unknown>(), renewal = deferred<unknown>();
    let initial = true;
    h.api.read.mockImplementation((projectId, body) => {
      if (body.entries.some(source => source.entry_id === "c")) return laterRead.promise;
      const status = initial ? "pending" : "ready"; initial = false;
      return Promise.resolve(aggregate(projectId, body, status));
    });
    h.api.demand.mockImplementationOnce((projectId, id, body) => Promise.resolve({ ...h.metadata(projectId, body.sequence, id),
      ...aggregate(projectId, body, "pending") })).mockReturnValueOnce(renewal.promise);
    h.controller.activate(); await settle();
    expect(h.api.read).toHaveBeenCalledTimes(2);
    await h.clock.advance(20_000);
    expect(h.api.demand).toHaveBeenCalledTimes(2); expect(h.controller.getSnapshot().lease.mutation).toBe("demand");
    const pendingRead = h.api.read.mock.calls.find(call => call[1].entries.some(source => source.entry_id === "c"))!;
    laterRead.resolve(aggregate(pendingRead[0], pendingRead[1])); await settle();
    // The existing due time must run immediately when the serial lane becomes free.
    expect(h.api.read).toHaveBeenCalledTimes(3); expect(number(h)).toBe(46.069);
    expect(h.clock.now()).toBe(1_020_000); expect(h.api.allocate).toHaveBeenCalledTimes(1);
    const sent = h.api.demand.mock.calls[1][2];
    renewal.resolve({ ...h.metadata("project-1", sent.sequence), ...aggregate("project-1", sent, "pending") }); await settle();
    expect(h.api.demand).toHaveBeenCalledTimes(2); expect(h.api.release).toHaveBeenCalledTimes(1);
  });

  it("reuses a successful completed wave's slot while later READ work is still held", async () => {
    const h = setup(), held = deferred<unknown>();
    let added = false;
    h.api.read.mockImplementation((projectId, body) => {
      if (body.entries[0].entry_id === "a") {
        if (!h.api.demand.mock.calls.length) return Promise.resolve(aggregate(projectId, body, "pending"));
        if (!added) {
          added = true;
          h.set({ project: { ...h.context().project!, entries: [...h.context().project!.entries, entry("c"), entry("entry-3")] } });
        }
        return Promise.resolve(aggregate(projectId, body));
      }
      if (!h.api.demand.mock.calls.some(call => call[2].entries.some(source => source.entry_id === "c"))) return held.promise;
      return Promise.resolve(aggregate(projectId, body));
    });
    h.controller.activate(); await settle();
    expect(h.api.read).toHaveBeenCalledTimes(3); expect(h.api.allocate).toHaveBeenCalledTimes(1);
    expect(h.api.release).not.toHaveBeenCalled();
    held.resolve(aggregate("project-1", h.api.read.mock.calls[2][1], "pending")); await settle();
    expect(h.api.allocate).toHaveBeenCalledTimes(1);
    expect(h.api.demand, JSON.stringify(h.api.read.mock.calls.map(call => call[1].entries.map(source => source.entry_id)))).toHaveBeenCalledTimes(2);
    expect(h.api.demand.mock.calls.map(call => call[2].sequence)).toEqual([1, 2]);
    expect(h.api.demand.mock.calls.map(call => call[2].entries.map(source => source.entry_id))).toEqual([["a", "b"], ["c", "entry-3"]]);
    expect(h.api.release).toHaveBeenCalledTimes(1);
  });

  it("canonicalizes transport comparison independently of registry and source order", async () => {
    const registry = { ...propertyRegistry, definitions: [...propertyRegistry.definitions].reverse().map((item, order) => ({ ...item, order })) };
    const h = setup(2, 2, registry);
    h.set({ descriptorIds: ["tpsa", "molecular_weight"], project: { ...h.context().project!, entries: [...h.context().project!.entries].reverse() } });
    h.api.read.mockImplementationOnce((projectId, body) => Promise.resolve(aggregate(projectId, body, "pending", registry)));
    h.controller.activate(); await settle();
    expect(h.api.demand).toHaveBeenCalledTimes(1);
    const sent = h.api.demand.mock.calls[0][2];
    expect(sent.entries.map(source => source.entry_id)).toEqual(["a", "b"]);
    expect(sent.entries[0].atom_ids).toEqual([1, 2, 3]);
    expect(sent.descriptor_ids).toEqual(["molecular_weight", "tpsa"]);
    expect(number(h, "a", "tpsa")).toBe(20.23);
  });
});

describe("finite qualified recovery and physical retirement", () => {
  it("splits only qualified deferred subsets, preserving healthy prefix and suffix", async () => {
    const h = setup(4, 4);
    h.api.read.mockImplementationOnce((projectId, body) => Promise.resolve(hintRows(projectId, body, ["b", "entry-3"])));
    h.controller.activate(); await settle();
    expect(h.api.read.mock.calls.map(call => call[1].entries.map(source => source.entry_id))).toEqual([["a", "b", "c", "entry-3"], ["b"], ["entry-3"]]);
    for (const id of h.ids) expect(number(h, id)).toBe(46.069);
    expect(h.api.allocate).not.toHaveBeenCalled();
  });

  it("bounds a wholly hinted eight-row root to fifteen nodes and owner-settled singletons", async () => {
    const h = setup(8, 8);
    h.api.read.mockImplementation((projectId, body) => Promise.resolve(hintRows(projectId, body)));
    h.controller.activate(); await settle();
    expect(h.api.read).toHaveBeenCalledTimes(15); expect(h.api.allocate).not.toHaveBeenCalled();
    expect(h.api.read.mock.calls.filter(call => call[1].entries.length === 1)).toHaveLength(8);
    expect(h.controller.getSnapshot().unsettledRows).toBe(0);
    await h.clock.advance(60_000); expect(h.api.read).toHaveBeenCalledTimes(15);
  });

  it("refreshes actual captured project once for typed source409 then isolates finitely", async () => {
    const h = setup(4, 4);
    h.api.read.mockRejectedValue(fault());
    h.controller.activate(); await settle();
    expect(h.refresh).toHaveBeenCalledTimes(1); expect(h.refresh.mock.calls[0][0]).toBe("project-1");
    expect(h.api.read).toHaveBeenCalledTimes(8); expect(h.physicalFacts).toEqual([]);
    expect(h.controller.getSnapshot().unsettledRows).toBe(0);
  });

  it("replans a refreshed source without throwing away independently healthy members", async () => {
    const h = setup();
    h.api.read.mockRejectedValueOnce(fault());
    h.refresh.mockImplementation(() => { h.replace("a", "refreshed-a"); return Promise.resolve(); });
    h.controller.activate(); await settle();
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(h.api.read.mock.calls.map(call => call[1].entries.map(source => source.entry_id))).toEqual([["a", "b"], ["b"], ["a"]]);
    expect(number(h)).toBe(46.069); expect(number(h, "b")).toBe(46.069);
  });

  it("shares the one-refresh finite isolation budget across typed consumer and READ conflicts", async () => {
    const h = setup(); pending(h); h.api.demand.mockRejectedValue(fault());
    h.controller.activate(); await settle();
    expect(h.refresh).toHaveBeenCalledTimes(1); expect(h.api.demand).toHaveBeenCalledTimes(4);
    expect(h.api.demand.mock.calls.map(call => call[2].entries.length)).toEqual([2, 2, 1, 1]);
    expect(h.api.read).toHaveBeenCalledTimes(4); expect(h.physicalFacts).toEqual([]);
    await h.clock.advance(60_000); expect(h.api.demand).toHaveBeenCalledTimes(4);
  });

  it.each([fault("other_conflict"), fault("property_capacity_unavailable", 503), new Error("Offline")])("does not split or retry a generic READ fault", async error => {
    const h = setup(4, 4); h.api.read.mockRejectedValue(error);
    h.controller.activate(); await settle(); h.matrix.reconcile(); await settle();
    await h.clock.advance(60_000);
    expect(h.api.read).toHaveBeenCalledTimes(1); expect(h.refresh).not.toHaveBeenCalled();
    expect(h.api.allocate).not.toHaveBeenCalled(); expect(h.physicalFacts).toEqual([]);
  });

  it.each(["read", "consumer"] as const)("ends its own %s physical-failure attempt without a READ/PUT loop", async producer => {
    const h = setup(1);
    if (producer === "read") h.api.read.mockImplementation((projectId, body) => Promise.resolve(physical(projectId, body)));
    else {
      pending(h);
      h.api.demand.mockImplementation((projectId, _id, body) => Promise.resolve({ ...h.metadata(projectId, body.sequence), ...physical(projectId, body) }));
    }
    h.controller.activate(); await settle(); await h.clock.advance(60_000);
    expect(h.api.read).toHaveBeenCalledTimes(1); expect(h.api.demand).toHaveBeenCalledTimes(producer === "read" ? 0 : 1);
    expect(h.physicalFacts).toEqual(["a"]);
    expect(h.matrix.getSnapshot().facts.get("a")).toMatchObject({ state: "unavailable", reason: "artifact_unavailable" });
  });

  it("uses pending READ scheduling under a physical latch and recovers only with a fresh report", async () => {
    const h = setup(1), put = deferred<unknown>();
    h.matrix.invalidateSource({ token: Object.freeze({}), reason: "artifact_unavailable", source: {
      projectId: "project-1", entryId: "a", currentArtifactId: "artifact-a", originalArtifactId: "original-a" } });
    h.api.read.mockImplementationOnce((projectId, body) => Promise.resolve(aggregate(projectId, body, "pending")));
    h.api.demand.mockReturnValueOnce(put.promise);
    h.controller.activate(); await settle();
    expect(h.api.demand).toHaveBeenCalledTimes(1);
    expect(h.matrix.getSnapshot().facts.get("a")).toMatchObject({ state: "unavailable", reason: "artifact_unavailable" });
    const body = h.api.demand.mock.calls[0][2];
    put.resolve({ ...h.metadata("project-1", body.sequence), ...aggregate("project-1", body, "pending") }); await settle();
    expect(h.api.read).toHaveBeenCalledTimes(2); expect(number(h)).toBe(46.069);
  });
});

describe("binding, Stop and finite mutation failure ownership", () => {
  it("retains an independently current held B when only A changes", async () => {
    const h = setup(), held = deferred<unknown>(); h.api.read.mockReturnValueOnce(held.promise);
    h.controller.activate(); await settle();
    const old = h.api.read.mock.calls[0];
    h.replace("a", "new-a"); await settle(); expect(old[2].aborted).toBe(false);
    held.resolve(aggregate(old[0], old[1])); await settle();
    expect(h.api.read.mock.calls.map(call => call[1].entries.map(source => source.entry_id))).toEqual([["a", "b"], ["a"]]);
    expect(number(h, "b")).toBe(46.069); expect(number(h)).toBe(46.069);
  });

  it.each(["departure", "ABA"] as const)("does not hold a new project visit behind an obsolete READ after %s", async transition => {
    const h = setup(1), held = deferred<unknown>(); h.api.read.mockReturnValueOnce(held.promise);
    h.controller.activate(); await settle();
    const old = h.api.read.mock.calls[0], original = h.context();
    h.set({ activeProjectId: "project-b", project: { ...original.project!, id: "project-b" } });
    if (transition === "ABA") h.set(original);
    await settle();
    expect(old[2].aborted).toBe(true); expect(h.api.read).toHaveBeenCalledTimes(2);
    expect(number(h)).toBe(46.069);
    held.reject(fault()); await settle();
    expect(h.refresh).not.toHaveBeenCalled(); expect(h.api.read).toHaveBeenCalledTimes(2);
  });

  it("Stop retires work before a held READ, then a genuinely new source can proceed", async () => {
    const h = setup(), held = deferred<unknown>(); h.api.read.mockReturnValueOnce(held.promise);
    h.controller.activate(); await settle();
    const old = h.api.read.mock.calls[0]; h.controller.stop();
    expect(old[2].aborted).toBe(true); expect(h.matrix.acquisitionCandidates()).toEqual([]);
    held.resolve(aggregate(old[0], old[1])); await settle(); expect(number(h)).toBeUndefined();
    h.replace("a", "new-a"); await settle();
    expect(h.api.read).toHaveBeenCalledTimes(2); expect(h.api.read.mock.calls[1][1].entries.map(source => source.entry_id)).toEqual(["a"]);
    expect(number(h)).toBe(46.069); expect(number(h, "b")).toBeUndefined();
  });

  it("Retry begins with a fresh READ and owns no matrix activation/deactivation", async () => {
    const h = setup(1); pending(h);
    h.controller.activate(); await settle(); h.controller.stop(); await settle();
    h.api.read.mockImplementation((projectId, body) => Promise.resolve(aggregate(projectId, body)));
    const priorPut = h.api.demand.mock.calls.length;
    h.controller.retry(); await settle();
    expect(number(h)).toBe(46.069); expect(h.api.demand).toHaveBeenCalledTimes(priorPut);
    const activate = vi.spyOn(h.matrix, "activate"), deactivate = vi.spyOn(h.matrix, "deactivate");
    h.controller.deactivate(); h.controller.activate(); await settle();
    expect(activate).not.toHaveBeenCalled(); expect(deactivate).not.toHaveBeenCalled();
  });

  it("honors one early Retry after a failed old consumer actually retires without a second Retry", async () => {
    const h = setup(1), deletion = deferred<unknown>(), events: string[] = [];
    let failedOwnerLive = false, replacementCompleted = false;
    h.api.read.mockImplementation((projectId, body) => {
      // The public producer reports the still-current consumer's failure until
      // its exact release. Once it retires, this same uncached source is pending.
      const status = failedOwnerLive ? "failed" : replacementCompleted ? "ready" : "pending";
      events.push(`read-${status}`);
      const result = aggregate(projectId, body, status);
      if (status === "failed") for (const row of result.entries) row.reason = "Controlled failed consumer still requests this source.";
      return Promise.resolve(result);
    });
    h.api.demand.mockImplementation((projectId, id, body) => {
      if (id === consumerId(1)) failedOwnerLive = true;
      else { events.push("replacement-demand"); replacementCompleted = true; }
      return Promise.resolve({ ...h.metadata(projectId, body.sequence, id), ...aggregate(projectId, body, "pending") });
    });
    h.api.release.mockImplementationOnce((_projectId, id, sequence) => {
      expect(id).toBe(consumerId(1)); expect(sequence).toBeGreaterThan(1);
      return deletion.promise.then(response => { failedOwnerLive = false; events.push("old-owner-retired"); return response; });
    });
    h.controller.activate(); await settle(); await h.clock.advance(1000);
    expect(failedOwnerLive).toBe(true); expect(events).toContain("read-failed");
    expect(h.controller.getSnapshot().lease.mutation).toBe("release");
    expect(h.api.allocate).toHaveBeenCalledTimes(1); expect(h.api.demand).toHaveBeenCalledTimes(1);
    expect(number(h)).toBeUndefined(); expect(h.physicalFacts).toEqual([]);
    h.controller.retry(); await settle();
    expect(failedOwnerLive).toBe(true); expect(h.controller.getSnapshot().lease.mutation).toBe("release");
    expect(h.api.allocate).toHaveBeenCalledTimes(1); expect(h.api.demand).toHaveBeenCalledTimes(1);
    const release = h.api.release.mock.calls[0];
    deletion.resolve({ consumer_id: release[1], sequence: release[2], released: true });
    await settle(); await h.clock.advance(1000);
    // Either implementation may perform READ-only inspection during retirement;
    // recovery still needs its own fresh post-retirement READ before replacement.
    const retiredAt = events.indexOf("old-owner-retired"), demandedAt = events.indexOf("replacement-demand");
    expect(retiredAt).toBeGreaterThanOrEqual(0); expect(demandedAt).toBeGreaterThan(retiredAt);
    expect(events.slice(retiredAt + 1, demandedAt)).toContain("read-pending");
    expect(h.api.allocate).toHaveBeenCalledTimes(2); expect(h.api.demand).toHaveBeenCalledTimes(2);
    expect(replacementCompleted).toBe(true); expect(number(h)).toBe(46.069);
    expect(h.controller.getSnapshot().unsettledRows).toBe(0); expect(h.physicalFacts).toEqual([]);
  });

  it.each(["project", "registry", "both"] as const)("honors one Retry begun while %s context is already unknown before old retirement", async missing => {
    const h = setup(1), deletion = deferred<unknown>(), events: string[] = [];
    let failedOwnerLive = false, replacementCompleted = false;
    h.api.read.mockImplementation((projectId, body) => {
      const status = failedOwnerLive ? "failed" : replacementCompleted ? "ready" : "pending";
      events.push(`read-${status}`);
      const result = aggregate(projectId, body, status);
      if (status === "failed") for (const row of result.entries) row.reason = "Controlled failed consumer still requests this source.";
      return Promise.resolve(result);
    });
    h.api.demand.mockImplementation((projectId, id, body) => {
      if (id === consumerId(1)) failedOwnerLive = true;
      else { events.push("replacement-demand"); replacementCompleted = true; }
      return Promise.resolve({ ...h.metadata(projectId, body.sequence, id), ...aggregate(projectId, body, "pending") });
    });
    h.api.release.mockImplementationOnce((_projectId, id, sequence) => {
      expect(id).toBe(consumerId(1)); expect(sequence).toBeGreaterThan(1);
      return deletion.promise.then(response => { failedOwnerLive = false; events.push("old-owner-retired"); return response; });
    });
    h.controller.activate(); await settle(); await h.clock.advance(1000);
    expect(failedOwnerLive).toBe(true); expect(events).toContain("read-failed");
    expect(h.controller.getSnapshot().lease.mutation).toBe("release");
    const original = h.context();
    h.set({ project: missing !== "registry" ? undefined : original.project,
      registry: missing !== "project" ? undefined : original.registry }); await settle();
    expect(h.matrix.getSnapshot().projectId).toBe("project-1"); expect(h.matrix.acquisitionCandidates()).toEqual([]);
    h.controller.retry(); await settle();
    h.set(original); await settle();
    expect(failedOwnerLive).toBe(true); expect(number(h)).toBeUndefined();
    expect(h.controller.getSnapshot().lease.mutation).toBe("release");
    expect(h.api.allocate).toHaveBeenCalledTimes(1); expect(h.api.demand).toHaveBeenCalledTimes(1);
    const release = h.api.release.mock.calls[0];
    deletion.resolve({ consumer_id: release[1], sequence: release[2], released: true });
    await settle(); await h.clock.advance(1000);
    const retiredAt = events.indexOf("old-owner-retired"), demandedAt = events.indexOf("replacement-demand");
    expect(retiredAt).toBeGreaterThanOrEqual(0); expect(demandedAt).toBeGreaterThan(retiredAt);
    expect(events.slice(retiredAt + 1, demandedAt)).toContain("read-pending");
    expect(h.api.allocate).toHaveBeenCalledTimes(2); expect(h.api.demand).toHaveBeenCalledTimes(2);
    expect(replacementCompleted).toBe(true); expect(number(h)).toBe(46.069);
    expect(h.controller.getSnapshot().unsettledRows).toBe(0); expect(h.physicalFacts).toEqual([]);
  });

  it("preserves a newer reentrant Retry until the failed old consumer retires without a third Retry", async () => {
    const h = setup(1), deletion = deferred<unknown>(), events: string[] = [];
    let failedOwnerLive = false, replacementCompleted = false;
    h.api.read.mockImplementation((projectId, body) => {
      const status = failedOwnerLive ? "failed" : replacementCompleted ? "ready" : "pending";
      events.push(`read-${status}`);
      const result = aggregate(projectId, body, status);
      if (status === "failed") for (const row of result.entries) row.reason = "Controlled failed consumer still requests this source.";
      return Promise.resolve(result);
    });
    h.api.demand.mockImplementation((projectId, id, body) => {
      if (id === consumerId(1)) failedOwnerLive = true;
      else { events.push("replacement-demand"); replacementCompleted = true; }
      return Promise.resolve({ ...h.metadata(projectId, body.sequence, id), ...aggregate(projectId, body, "pending") });
    });
    h.api.release.mockImplementationOnce((_projectId, id, sequence) => {
      expect(id).toBe(consumerId(1)); expect(sequence).toBeGreaterThan(1);
      return deletion.promise.then(response => { failedOwnerLive = false; events.push("old-owner-retired"); return response; });
    });
    h.controller.activate(); await settle(); await h.clock.advance(1000);
    expect(failedOwnerLive).toBe(true); expect(events).toContain("read-failed");
    expect(h.controller.getSnapshot().lease.mutation).toBe("release");
    const retry = vi.spyOn(h.controller, "retry"); let newerAction = false;
    const unsubscribe = h.matrix.subscribe(() => {
      if (newerAction) return;
      newerAction = true;
      // A newer action occurs synchronously during the outer Retry notification.
      h.controller.retry();
    });
    h.controller.retry(); unsubscribe(); await settle();
    expect(newerAction).toBe(true); expect(retry).toHaveBeenCalledTimes(2);
    expect(h.api.allocate).toHaveBeenCalledTimes(1); expect(h.api.demand).toHaveBeenCalledTimes(1);
    const release = h.api.release.mock.calls[0];
    deletion.resolve({ consumer_id: release[1], sequence: release[2], released: true });
    await settle(); await h.clock.advance(1000);
    const retiredAt = events.indexOf("old-owner-retired"), demandedAt = events.indexOf("replacement-demand");
    expect(retiredAt).toBeGreaterThanOrEqual(0); expect(demandedAt).toBeGreaterThan(retiredAt);
    expect(events.slice(retiredAt + 1, demandedAt)).toContain("read-pending");
    expect(retry).toHaveBeenCalledTimes(2); expect(h.api.allocate).toHaveBeenCalledTimes(2);
    expect(h.api.demand).toHaveBeenCalledTimes(2); expect(number(h)).toBe(46.069);
    expect(h.controller.getSnapshot().unsettledRows).toBe(0); expect(h.physicalFacts).toEqual([]);
  });

  it("lets reentrant deactivation cancel the outer Retry before later activation performs a warm READ", async () => {
    const held = await heldStoppedOwner(), { h, reads } = held;
    h.api.read.mockImplementation((projectId, body) => Promise.resolve(aggregate(projectId, body)));
    let newerAction = false;
    const unsubscribe = h.matrix.subscribe(() => {
      if (newerAction) return;
      newerAction = true; h.controller.deactivate();
    });
    h.controller.retry(); unsubscribe();
    expect(newerAction).toBe(true); expect(h.controller.getSnapshot().active).toBe(false);
    h.controller.activate(); await settle();
    try {
      expect(number(h)).toBe(46.069); expect(h.api.read).toHaveBeenCalledTimes(reads + 1);
      expect(h.controller.getSnapshot().lease.mutation).toBe("release");
      expect(h.api.allocate).toHaveBeenCalledTimes(1); expect(h.api.demand).toHaveBeenCalledTimes(1);
    } finally { await held.acknowledge(); }
    expect(number(h)).toBe(46.069); expect(h.api.allocate).toHaveBeenCalledTimes(1);
  });

  it.each(["Stop matrix", "Retry lease"] as const)("keeps the newer Retry after a %s boundary notification", async boundary => {
    const h = setup(1), deletion = deferred<unknown>(), events: string[] = [];
    const heldOldRead = boundary === "Retry lease" ? deferred<unknown>() : null;
    let failedOwnerLive = false, replacementCompleted = false, heldFailedRead = false;
    h.api.read.mockImplementation((projectId, body) => {
      const status = failedOwnerLive ? "failed" : replacementCompleted ? "ready" : "pending";
      if (heldOldRead && failedOwnerLive && !heldFailedRead) {
        // The producer can fail while its polling reply is held; the frontend
        // still has pending facts and an active desired wave at outer Retry.
        heldFailedRead = true; events.push("held-old-failed-read"); return heldOldRead.promise;
      }
      events.push(`read-${status}`);
      const result = aggregate(projectId, body, status);
      if (status === "failed") for (const row of result.entries) row.reason = "Controlled failed consumer still requests this source.";
      return Promise.resolve(result);
    });
    h.api.demand.mockImplementation((projectId, id, body) => {
      if (id === consumerId(1)) failedOwnerLive = true;
      else { events.push("replacement-demand"); replacementCompleted = true; }
      return Promise.resolve({ ...h.metadata(projectId, body.sequence, id), ...aggregate(projectId, body, "pending") });
    });
    h.api.release.mockImplementationOnce((_projectId, id, sequence) => {
      expect(id).toBe(consumerId(1)); expect(sequence).toBeGreaterThan(1);
      return deletion.promise.then(response => { failedOwnerLive = false; events.push("old-owner-retired"); return response; });
    });
    h.controller.activate(); await settle(); await h.clock.advance(1000);
    expect(failedOwnerLive).toBe(true);
    if (boundary === "Stop matrix") {
      expect(events).toContain("read-failed");
      expect(h.controller.getSnapshot().lease).toMatchObject({ state: "releasing", wave: null, mutation: "release" });
    } else {
      expect(heldFailedRead).toBe(true); expect(h.controller.getSnapshot().reading).toBe(true);
      expect(h.controller.getSnapshot().lease.state).toBe("active"); expect(h.controller.getSnapshot().lease.wave).not.toBeNull();
      expect(h.api.release).not.toHaveBeenCalled();
    }
    const oldCapture = heldOldRead ? h.api.read.mock.calls[1] : null;
    const retry = vi.spyOn(h.controller, "retry"); let newerAction = false;
    const onNotification = () => {
      if (newerAction || (boundary === "Retry lease" && h.controller.getSnapshot().lease.state !== "releasing")) return;
      newerAction = true; h.controller.retry();
    };
    const unsubscribe = boundary === "Stop matrix" ? h.matrix.subscribe(onNotification) : h.controller.subscribe(onNotification);
    if (boundary === "Stop matrix") h.controller.stop(); else h.controller.retry();
    unsubscribe(); await settle();
    expect(newerAction).toBe(true); expect(retry).toHaveBeenCalledTimes(boundary === "Stop matrix" ? 1 : 2);
    if (oldCapture) expect(oldCapture[2].aborted).toBe(true);
    expect(h.api.allocate).toHaveBeenCalledTimes(1); expect(h.api.demand).toHaveBeenCalledTimes(1);
    const release = h.api.release.mock.calls[0];
    deletion.resolve({ consumer_id: release[1], sequence: release[2], released: true });
    await settle(); await h.clock.advance(1000);
    if (heldOldRead && oldCapture) { heldOldRead.resolve(aggregate(oldCapture[0], oldCapture[1], "failed")); await settle(); }
    const retiredAt = events.indexOf("old-owner-retired"), demandedAt = events.indexOf("replacement-demand");
    expect(retiredAt).toBeGreaterThanOrEqual(0); expect(demandedAt).toBeGreaterThan(retiredAt);
    expect(events.slice(retiredAt + 1, demandedAt)).toContain("read-pending");
    expect(retry).toHaveBeenCalledTimes(boundary === "Stop matrix" ? 1 : 2);
    expect(h.api.allocate).toHaveBeenCalledTimes(2); expect(h.api.demand).toHaveBeenCalledTimes(2);
    expect(number(h)).toBe(46.069); expect(h.controller.getSnapshot().unsettledRows).toBe(0);
    expect(h.physicalFacts).toEqual([]);
  });

  it("Stop cancels an early Retry instead of resuming it when the old ACK arrives", async () => {
    const held = await heldStoppedOwner(), { h, reads } = held;
    h.controller.retry(); await settle(); expect(h.api.read).toHaveBeenCalledTimes(reads);
    h.controller.stop(); h.api.read.mockImplementation((projectId, body) => Promise.resolve(aggregate(projectId, body)));
    await held.acknowledge(); await h.clock.advance(1000);
    expect(h.api.read).toHaveBeenCalledTimes(reads); expect(number(h)).toBeUndefined();
    expect(h.matrix.acquisitionCandidates()).toEqual([]);
    h.replace("a", "new-after-stop"); await settle();
    expect(h.api.read).toHaveBeenCalledTimes(reads + 1); expect(number(h)).toBe(46.069);
  });

  it.each(["deactivate", "binding"] as const)("cancels an early Retry on %s without blocking independent warm READs", async transition => {
    const held = await heldStoppedOwner(), { h, reads } = held;
    h.controller.retry(); await settle(); expect(h.api.read).toHaveBeenCalledTimes(reads);
    h.api.read.mockImplementation((projectId, body) => Promise.resolve(aggregate(projectId, body)));
    let destination = h;
    if (transition === "deactivate") { h.controller.deactivate(); h.controller.activate(); }
    else { destination = setup(1); h.controller.bind(destination.binding); }
    await settle();
    expect(h.api.read).toHaveBeenCalledTimes(reads + 1); expect(number(destination)).toBe(46.069);
    expect(h.controller.getSnapshot().lease.mutation).toBe("release");
    expect(h.api.allocate).toHaveBeenCalledTimes(1);
    await held.acknowledge(); expect(number(destination)).toBe(46.069);
  });

  it.each(["project departure", "project ABA", "source ABA"] as const)("does not defer new attempt tokens after %s", async transition => {
    const held = await heldStoppedOwner(), { h, reads } = held;
    h.controller.retry(); await settle(); const retried = h.matrix.acquisitionCandidates()[0].attempt;
    h.api.read.mockImplementation((projectId, body) => Promise.resolve(aggregate(projectId, body)));
    const original = h.context();
    if (transition === "source ABA") { h.replace("a", "intermediate-source"); h.replace("a", "artifact-a"); }
    else {
      h.set({ activeProjectId: "project-b", project: { ...original.project!, id: "project-b" } });
      if (transition === "project ABA") h.set(original);
    }
    await settle();
    expect(h.matrix.acquisitionCandidates()[0].attempt).not.toBe(retried);
    expect(h.api.read).toHaveBeenCalledTimes(reads + 1);
    expect(h.api.read.mock.calls.at(-1)![0]).toBe(transition === "project departure" ? "project-b" : "project-1");
    expect(number(h)).toBe(46.069); expect(h.controller.getSnapshot().lease.mutation).toBe("release");
    expect(h.api.allocate).toHaveBeenCalledTimes(1); await held.acknowledge();
    expect(number(h)).toBe(46.069);
  });

  it("lets a new source read independently while only the unchanged Retry cohort awaits old retirement", async () => {
    const held = await heldStoppedOwner(setup()), { h, reads } = held;
    h.controller.retry(); await settle(); expect(h.api.read).toHaveBeenCalledTimes(reads);
    h.api.read.mockImplementation((projectId, body) => Promise.resolve(aggregate(projectId, body)));
    h.replace("a", "genuinely-new-source"); await settle();
    expect(h.api.read).toHaveBeenCalledTimes(reads + 1);
    expect(h.api.read.mock.calls.at(-1)![1].entries.map(row => [row.entry_id, row.source_artifact_id])).toEqual([["a", "genuinely-new-source"]]);
    expect(number(h)).toBe(46.069); expect(number(h, "b")).toBeUndefined();
    expect(h.controller.getSnapshot().lease.mutation).toBe("release");
    await held.acknowledge();
    expect(h.api.read).toHaveBeenCalledTimes(reads + 2);
    expect(h.api.read.mock.calls.at(-1)![1].entries.map(row => row.entry_id)).toEqual(["b"]);
    expect(number(h, "b")).toBe(46.069); expect(h.api.allocate).toHaveBeenCalledTimes(1);
  });

  it.each(["project", "registry", "both"] as const)("retains early Retry deferral through temporary unknown %s context", async missing => {
    const held = await heldStoppedOwner(), { h, reads } = held;
    h.controller.retry(); await settle(); const original = h.context();
    h.set({ project: missing !== "registry" ? undefined : original.project,
      registry: missing !== "project" ? undefined : original.registry }); await settle();
    expect(h.matrix.acquisitionCandidates()).toEqual([]);
    h.set(original); await settle(); await h.clock.advance(1000);
    expect(h.api.read).toHaveBeenCalledTimes(reads); expect(number(h)).toBeUndefined();
    h.api.read.mockImplementation((projectId, body) => Promise.resolve(aggregate(projectId, body)));
    await held.acknowledge();
    expect(h.api.read).toHaveBeenCalledTimes(reads + 1); expect(number(h)).toBe(46.069);
  });

  it("replaces repeated early Retry intent with one latest cohort rather than queuing replays", async () => {
    const held = await heldStoppedOwner(), { h, reads } = held;
    h.controller.retry(); await settle(); const first = h.matrix.acquisitionCandidates()[0].attempt;
    h.controller.retry(); await settle(); expect(h.matrix.acquisitionCandidates()[0].attempt).not.toBe(first);
    expect(h.api.read).toHaveBeenCalledTimes(reads); expect(h.api.release).toHaveBeenCalledTimes(1);
    h.api.read.mockImplementation((projectId, body) => Promise.resolve(aggregate(projectId, body)));
    await held.acknowledge(); await h.clock.advance(1000);
    expect(h.api.read).toHaveBeenCalledTimes(reads + 1); expect(number(h)).toBe(46.069);
    expect(h.api.allocate).toHaveBeenCalledTimes(1); expect(h.controller.getSnapshot().unsettledRows).toBe(0);
  });

  it("allows explicit Retry warm READ reuse when allocation is uncertain and no consumer ID is known", async () => {
    const h = setup(1); pending(h); h.api.allocate.mockRejectedValueOnce(new Error("Unknown allocation"));
    h.controller.activate(); await settle();
    expect(h.controller.getSnapshot().lease).toMatchObject({ state: "allocation_uncertain", lease: null });
    const reads = h.api.read.mock.calls.length;
    h.api.read.mockImplementation((projectId, body) => Promise.resolve(aggregate(projectId, body)));
    h.controller.retry(); await settle();
    expect(h.api.read).toHaveBeenCalledTimes(reads + 1); expect(number(h)).toBe(46.069);
    expect(h.api.allocate).toHaveBeenCalledTimes(1); expect(h.api.release).not.toHaveBeenCalled();
    expect(h.controller.getSnapshot().lease.state).toBe("allocation_uncertain");
  });

  it("rejects an old aborted failed READ even when it finishes after ACK and current Retry publication", async () => {
    const h = setup(1), oldRead = deferred<unknown>(), deletion = deferred<unknown>();
    h.api.read.mockImplementationOnce((projectId, body) => Promise.resolve(aggregate(projectId, body, "pending")))
      .mockReturnValueOnce(oldRead.promise);
    h.api.release.mockReturnValueOnce(deletion.promise);
    h.controller.activate(); await settle(); expect(h.api.read).toHaveBeenCalledTimes(2);
    const captured = h.api.read.mock.calls[1];
    h.controller.retry(); await settle(); expect(captured[2].aborted).toBe(true);
    expect(h.api.read).toHaveBeenCalledTimes(2); expect(h.api.release).toHaveBeenCalledTimes(1);
    const release = h.api.release.mock.calls[0];
    deletion.resolve({ consumer_id: release[1], sequence: release[2], released: true }); await settle();
    expect(number(h)).toBe(46.069); expect(h.api.read).toHaveBeenCalledTimes(3);
    oldRead.resolve(aggregate(captured[0], captured[1], "failed")); await settle();
    expect(number(h)).toBe(46.069); expect(h.api.read).toHaveBeenCalledTimes(3);
    expect(h.controller.getSnapshot().unsettledRows).toBe(0); expect(h.physicalFacts).toEqual([]);
  });

  it("retires old READs and retains the refresh callback captured by their original binding", async () => {
    const first = setup(1), second = setup(1), refresh = deferred<void>();
    first.api.read.mockRejectedValueOnce(fault()); first.refresh.mockReturnValueOnce(refresh.promise);
    first.controller.activate(); await settle(); expect(first.refresh).toHaveBeenCalledTimes(1);
    first.controller.bind(second.binding); await settle();
    refresh.resolve(); await settle();
    expect(second.refresh).not.toHaveBeenCalled(); expect(first.api.read).toHaveBeenCalledTimes(2);
    expect(number(second)).toBe(46.069); expect(number(first)).toBeUndefined();
  });

  it("owns the binding callback even if its caller mutates the supplied wrapper", async () => {
    const h = setup(1), replacementRefresh = vi.fn<PropertyAcquisitionBinding["refreshProject"]>(() => Promise.resolve());
    h.binding.refreshProject = replacementRefresh;
    h.api.read.mockRejectedValueOnce(fault());
    h.controller.activate(); await settle();
    expect(h.refresh).toHaveBeenCalledTimes(1); expect(replacementRefresh).not.toHaveBeenCalled();
    expect(number(h)).toBe(46.069);
  });

  it("does not fail a replacement source when an allocation error arrives late", async () => {
    const h = setup(1), allocation = deferred<unknown>();
    h.api.read.mockImplementationOnce((projectId, body) => Promise.resolve(aggregate(projectId, body, "pending")));
    h.api.allocate.mockReturnValueOnce(allocation.promise);
    h.controller.activate(); await settle();
    h.replace("a", "new-a"); await settle(); expect(number(h)).toBe(46.069);
    allocation.reject(new Error("Lost allocation response")); await settle();
    expect(number(h)).toBe(46.069); expect(h.api.allocate).toHaveBeenCalledTimes(1);
    expect(h.controller.getSnapshot().lease.state).toBe("allocation_uncertain");
  });

  it("never revives an old allocation wave after an equal-body membership ABA", async () => {
    const h = setup(1), allocation = deferred<unknown>();
    h.api.read.mockImplementationOnce((projectId, body) => Promise.resolve(aggregate(projectId, body, "pending")));
    h.api.allocate.mockReturnValueOnce(allocation.promise);
    h.controller.activate(); await settle();
    const original = h.context().project!;
    h.set({ project: { ...original, entries: original.entries.map(item => ({ ...item,
      ligand_designation: { ...item.ligand_designation, atom_ids: [1, 3, 4] } })) } });
    h.set({ project: original }); await settle();
    allocation.resolve({ ...h.metadata("project-1", 0), entries: [] }); await settle();
    expect(h.api.read).toHaveBeenCalledTimes(2); expect(h.api.demand).not.toHaveBeenCalled();
    expect(h.api.release).toHaveBeenCalledTimes(1); expect(number(h)).toBe(46.069);
  });

  it("rejects reordered response atom membership without assigning it numeric authority", async () => {
    const h = setup(1);
    h.api.read.mockImplementation((projectId, body) => {
      const result = aggregate(projectId, body); result.entries[0].source = { ...result.entries[0].source, atom_ids: [3, 2, 1] };
      return Promise.resolve(result);
    });
    h.controller.activate(); await settle();
    expect(number(h)).toBeUndefined(); expect(h.api.read).toHaveBeenCalledTimes(1);
    expect(h.api.allocate).not.toHaveBeenCalled();
  });

  it("keeps ambiguous allocation quarantined across bindings and Retry while allowing warm READ reuse", async () => {
    const h = setup(1), replacement = setup(1);
    h.api.read.mockImplementationOnce((projectId, body) => Promise.resolve(aggregate(projectId, body, "pending")));
    h.api.allocate.mockRejectedValue(new Error("Allocation response lost"));
    h.controller.activate(); await settle(); expect(h.api.allocate).toHaveBeenCalledTimes(1);
    h.controller.deactivate(); h.controller.activate(); await settle();
    expect(h.api.allocate).toHaveBeenCalledTimes(1); expect(number(h)).toBe(46.069);
    h.controller.bind(replacement.binding); await settle(); expect(number(replacement)).toBe(46.069);
    pending(h); h.controller.retry(); await settle();
    expect(h.api.allocate).toHaveBeenCalledTimes(1); expect(h.controller.getSnapshot().lease.state).toBe("allocation_uncertain");
    expect(number(replacement)).toBe(46.069);
  });

  it("suppresses repeated known-no-commit POSTs only until a meaningful acquisition change", async () => {
    const h = setup(4, 2); pending(h);
    h.api.allocate.mockRejectedValueOnce(fault("property_capacity_unavailable", 503));
    h.controller.activate(); await settle();
    expect(h.api.allocate).toHaveBeenCalledTimes(1); expect(h.api.read).toHaveBeenCalledTimes(2);
    h.matrix.reconcile(); await settle(); expect(h.api.allocate).toHaveBeenCalledTimes(1);
    h.api.read.mockImplementation((projectId, body) => Promise.resolve(aggregate(projectId, body)))
      .mockImplementationOnce((projectId, body) => Promise.resolve(aggregate(projectId, body, "pending")));
    h.replace("a", "new-a"); await settle();
    expect(h.api.allocate).toHaveBeenCalledTimes(2); expect(number(h)).toBe(46.069);
  });

  it("does not let exact project absence in A suppress a fresh binding for B", async () => {
    const h = setup(1), other = setup(1);
    other.set({ activeProjectId: "project-b", project: { ...other.context().project!, id: "project-b" } });
    h.api.read.mockImplementationOnce((projectId, body) => Promise.resolve(aggregate(projectId, body, "pending")));
    h.api.allocate.mockRejectedValueOnce(fault("project_not_found", 404));
    h.controller.activate(); await settle();
    h.api.read.mockImplementationOnce((projectId, body) => Promise.resolve(aggregate(projectId, body, "pending")));
    h.controller.bind(other.binding); await settle();
    expect(h.api.allocate.mock.calls.map(call => call[0])).toEqual(["project-1", "project-b"]);
    expect(number(other)).toBe(46.069);
  });

  it("ends only the failed demand wave and advances independent healthy later groups", async () => {
    const h = setup(4, 2);
    h.api.read.mockImplementation((projectId, body) => Promise.resolve(aggregate(projectId, body, h.api.demand.mock.calls.some(call =>
      call[2].entries.some(source => source.entry_id === body.entries[0].entry_id)) ? "ready" : "pending")));
    h.api.demand.mockRejectedValueOnce(new Error("Controlled ordinary PUT failure"));
    h.controller.activate(); await settle();
    expect(h.api.demand).toHaveBeenCalledTimes(2);
    expect(h.api.demand.mock.calls.map(call => call[2].entries.map(source => source.entry_id))).toEqual([["a", "b"], ["c", "entry-3"]]);
    expect(number(h)).toBeUndefined(); expect(number(h, "c")).toBe(46.069);
    h.matrix.reconcile(); await settle(); await h.clock.advance(60_000);
    expect(h.api.demand).toHaveBeenCalledTimes(2);
  });

  it("does not clear a healthy active wave when a later initial READ fails", async () => {
    const h = setup(4, 2); pending(h);
    h.api.read.mockImplementation((projectId, body) => body.entries.some(source => source.entry_id === "c")
      ? Promise.reject(new Error("Later root failed")) : Promise.resolve(aggregate(projectId, body, "pending")));
    h.controller.activate(); await settle();
    expect(h.api.read, JSON.stringify(h.api.read.mock.calls.map(call => call[1].entries.map(source => source.entry_id)))).toHaveBeenCalledTimes(3);
    expect(h.api.release).not.toHaveBeenCalled();
    await h.clock.advance(20_000);
    expect(h.api.demand).toHaveBeenCalledTimes(2);
    expect(h.api.demand.mock.calls[1][2]).toEqual(h.api.demand.mock.calls[0][2]);
    expect(h.api.read.mock.calls.filter(call => call[1].entries.some(source => source.entry_id === "c"))).toHaveLength(1);
    expect(h.api.release).not.toHaveBeenCalled(); expect(h.refresh).not.toHaveBeenCalled();
  });

  it.each(["property_consumer_expired", "property_consumer_conflict", "other_conflict"])("keeps %s outside typed source409 recovery", async code => {
    const h = setup(); pending(h); h.api.demand.mockRejectedValue(fault(code));
    h.controller.activate(); await settle(); await h.clock.advance(60_000);
    expect(h.api.read).toHaveBeenCalledTimes(1); expect(h.api.demand).toHaveBeenCalledTimes(1);
    expect(h.refresh).not.toHaveBeenCalled(); expect(h.physicalFacts).toEqual([]);
    expect(h.controller.getSnapshot().unsettledRows).toBe(0);
  });

  it("does not split or automatically repeat malformed consumer lease metadata", async () => {
    const h = setup(1); pending(h); h.api.demand.mockResolvedValueOnce({ entries: [] });
    h.controller.activate(); await settle(); h.matrix.reconcile(); await settle(); await h.clock.advance(60_000);
    expect(h.api.demand).toHaveBeenCalledTimes(1); expect(h.api.read).toHaveBeenCalledTimes(1);
    expect(h.refresh).not.toHaveBeenCalled(); expect(h.physicalFacts).toEqual([]);
    expect(h.controller.getSnapshot().unsettledRows).toBe(0);
  });

  it("keeps an unresolved release slot across a replacement binding", async () => {
    const h = setup(1), other = setup(1), deletion = deferred<unknown>(); pending(h);
    h.controller.activate(); await settle();
    h.api.release.mockReturnValueOnce(deletion.promise);
    h.controller.bind(other.binding); await settle();
    expect(h.api.allocate).toHaveBeenCalledTimes(1);
    expect(h.controller.getSnapshot().lease.mutation).toBe("release");
    const release = h.api.release.mock.calls[0];
    deletion.resolve({ consumer_id: release[1], sequence: release[2], released: true }); await settle();
    expect(h.api.allocate).toHaveBeenCalledTimes(2);
  });
});
