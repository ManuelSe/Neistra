import { QueryClient } from "@tanstack/react-query";
import { act, within } from "@testing-library/react";
import * as ReactDom from "react-dom";
import * as ReactDomClient from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../api/types";
import { getLigandInventoryOwner } from "../ligands/inventoryQualification";
import type { LigandPropertyApi, PropertyRequest } from "../ligandProperties/types";
import { useWorkspaceStore } from "../store/workspace";
import { EntryFilterHarnessMountError, mountEntryFilterAcquisitionHarness,
  type EntryFilterAcquisitionHarness, type EntryFilterHarnessOptions, type EntryFilterHarnessTestPorts } from "./entryFilterAcquisitionHarness";
import { propertyEntry, propertyPreferences, propertyRegistry, propertyResult } from "./ligand-properties-fixtures";
import { molecularProject } from "./molecular-fixtures";

vi.mock("react-dom", async importOriginal => {
  const actual = await importOriginal<typeof ReactDom>();
  return { ...actual, flushSync: vi.fn(actual.flushSync) };
});
vi.mock("react-dom/client", async importOriginal => {
  const actual = await importOriginal<typeof ReactDomClient>();
  return { ...actual, createRoot: vi.fn(actual.createRoot) };
});

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const options: EntryFilterHarnessOptions = { experimental: { maxEntries: 2, maxAtoms: 64, pollMs: 50,
  releaseRetryMs: 50, disposeTimeoutMs: 10 }, descriptorIds: ["molecular_weight"], selectedIds: ["entry-a"] };
const consumerId = "00000000-0000-4000-8000-000000000001";
function expectAborted(operation: () => unknown) {
  let caught: unknown;
  try { operation(); } catch (error) { caught = error; }
  expect(caught).toBeInstanceOf(DOMException);
  expect(caught).toMatchObject({ name: "AbortError" });
}
const contexts: { harness: EntryFilterAcquisitionHarness; target: HTMLElement }[] = [];
afterEach(async () => {
  for (const context of contexts.splice(0)) {
    let confirmed = false;
    await act(async () => { confirmed = (await context.harness.dispose()).status === "confirmed"; });
    if (confirmed) context.target.remove();
    // Unproved mock retirement retains its owner until this isolated environment ends.
  }
  act(() => { useWorkspaceStore.getState().setActiveProjectId(null); }); vi.restoreAllMocks();
});
function project(id = "A", revision = 0): Project {
  return { ...molecularProject([{ ...propertyEntry(), original_artifact_id: "original-a" }]), id, revision };
}
function aggregate(projectId: string, body: PropertyRequest, pending = false) {
  return { project_id: projectId, entries: body.entries.map(source => propertyResult({ projectId, source,
    originalArtifactId: "original-a", descriptorIds: body.descriptor_ids, registry: propertyRegistry }, pending ? "pending" : "ready").entries[0]) };
}
function fixture() {
  useWorkspaceStore.getState().setActiveProjectId(null);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const metadata = (projectId: string, sequence: number) => ({ project_id: projectId, consumer_id: consumerId,
    sequence, expires_at: new Date(Date.now() + 60_000).toISOString() });
  // Explicit unit DTO transport. The native installer has no injectable API.
  const properties = { registry: vi.fn<LigandPropertyApi["registry"]>().mockResolvedValue(propertyRegistry),
    preferences: vi.fn<LigandPropertyApi["preferences"]>().mockResolvedValue(propertyPreferences),
    savePreferences: vi.fn<LigandPropertyApi["savePreferences"]>().mockResolvedValue(propertyPreferences),
    read: vi.fn<LigandPropertyApi["read"]>((id, body) => Promise.resolve(aggregate(id, body))),
    allocate: vi.fn<LigandPropertyApi["allocate"]>(id => Promise.resolve({ ...metadata(id, 0), entries: [] })),
    demand: vi.fn<LigandPropertyApi["demand"]>((id, _consumerId, body) => Promise.resolve({ ...metadata(id, body.sequence), ...aggregate(id, body, true) })),
    release: vi.fn<LigandPropertyApi["release"]>((_projectId, id, sequence) => Promise.resolve({ consumer_id: id, sequence, released: true })) };
  const getProject = vi.fn<EntryFilterHarnessTestPorts["getProject"]>(id => Promise.resolve(project(id)));
  const ports = { client, properties, getProject };
  return { client, properties, getProject, ports, metadata };
}
async function mounted(f = fixture(), configuration = options) {
  const target = document.createElement("div"); document.body.append(target);
  let harness!: EntryFilterAcquisitionHarness;
  await act(async () => { harness = await mountEntryFilterAcquisitionHarness(target, configuration, f.ports); });
  contexts.push({ harness, target }); return { ...f, harness, target };
}
async function perform<T>(operation: () => T | Promise<T>): Promise<T> {
  let result!: T;
  await act(async () => { result = await operation(); for (let count = 0; count < 100; count++) await Promise.resolve(); });
  return result;
}

describe("explicit development acquisition harness contracts", () => {
  it("exposes a sparse second row while the original expanded demand acknowledgement remains held", async () => {
    const f = fixture(), original = project("A");
    f.properties.preferences.mockResolvedValue({ ...propertyPreferences, enabled_categories: [] });
    f.getProject.mockResolvedValue({ ...original, entries: [original.entries[0], { ...structuredClone(original.entries[0]), id: "entry-b" }] });
    const h = await mounted(f, { ...options, experimental: { ...options.experimental, maxEntries: 1 } });
    const read = deferred<Awaited<ReturnType<LigandPropertyApi["read"]>>>(),
      put = deferred<Awaited<ReturnType<LigandPropertyApi["demand"]>>>();
    let secondRead: PropertyRequest | undefined, demand: Parameters<LigandPropertyApi["demand"]>[2] | undefined;
    h.properties.read.mockImplementation((id, body) => {
      if (!body.descriptor_ids.includes("tpsa")) return Promise.resolve(aggregate(id, body));
      if (body.entries[0].entry_id === "entry-b") { secondRead = body; return read.promise; }
      const partial = aggregate(id, body), row = partial.entries[0];
      row.status = "pending"; row.progress = 25;
      row.report!.coverage = ["molecular_weight"];
      row.report!.values = row.report!.values.filter(value => value.descriptor_id === "molecular_weight");
      return Promise.resolve(partial);
    });
    h.properties.demand.mockImplementation((_id, _consumer, body) => { demand = body; return put.promise; });
    try {
      await perform(() => h.harness.openProject("A"));
      await perform(() => h.harness.setDependencies(["molecular_weight", "tpsa"]));
      await vi.waitFor(() => { expect(secondRead).toBeDefined(); expect(demand).toBeDefined(); });
      expect(h.harness.inspect().lease.mutation).toBe("demand");
      expect(h.harness.inspect(["entry-b"]).selected[0]).toEqual({ entryId: "entry-b", state: "current", reason: null,
        values: [{ descriptorId: "molecular_weight", state: "ready", value: 46.069 },
          { descriptorId: "tpsa", state: "pending", value: null }] });
      await perform(() => h.harness.stop());
      expect(h.harness.inspect().lease.mutation).toBe("demand");
      expect(h.harness.inspect(["entry-b"]).selected[0]).toEqual({ entryId: "entry-b", state: "current", reason: "Update stopped",
        values: [{ descriptorId: "molecular_weight", state: "ready", value: 46.069 },
          { descriptorId: "tpsa", state: "unavailable", value: null }] });
    } finally {
      await perform(() => {
        h.harness.stop();
        if (secondRead) read.resolve(aggregate("A", secondRead, true));
        if (demand) put.resolve({ ...h.metadata("A", demand.sequence), ...aggregate("A", demand, true) });
      });
    }
  });

  it("reports sparse current coverage as pending and then unavailable on Stop without losing qualified values", async () => {
    const f = fixture();
    f.properties.preferences.mockResolvedValue({ ...propertyPreferences, enabled_categories: [] });
    const h = await mounted(f), held = deferred<Awaited<ReturnType<LigandPropertyApi["read"]>>>();
    let expanded: PropertyRequest | undefined;
    h.properties.read.mockImplementation((id, body) => {
      if (body.descriptor_ids.includes("tpsa")) { expanded = body; return held.promise; }
      return Promise.resolve(aggregate(id, body));
    });
    try {
      await perform(() => h.harness.openProject("A"));
      const before = h.harness.inspect(["entry-a"]), allocations = h.properties.allocate.mock.calls.length,
        demands = h.properties.demand.mock.calls.length;
      expect(before.selected[0].values).toEqual([{ descriptorId: "molecular_weight", state: "ready", value: 46.069 }]);
      await perform(() => h.harness.setDependencies(["molecular_weight", "tpsa"]));
      await vi.waitFor(() => expect(expanded).toBeDefined());
      expect(h.harness.inspect(["entry-a"]).selected[0]).toEqual({ entryId: "entry-a", state: "current", reason: null,
        values: [{ descriptorId: "molecular_weight", state: "ready", value: 46.069 },
          { descriptorId: "tpsa", state: "pending", value: null }] });
      await perform(() => h.harness.stop());
      expect(h.harness.inspect(["entry-a"]).selected[0]).toEqual({ entryId: "entry-a", state: "current", reason: "Update stopped",
        values: [{ descriptorId: "molecular_weight", state: "ready", value: 46.069 },
          { descriptorId: "tpsa", state: "unavailable", value: null }] });
      expect(h.properties.allocate).toHaveBeenCalledTimes(allocations);
      expect(h.properties.demand).toHaveBeenCalledTimes(demands);
    } finally {
      await perform(() => {
        h.harness.stop();
        if (expanded) held.resolve(aggregate("A", expanded, true));
      });
    }
  });

  it("mounts real binding owners, labels experimental policy and automatically READs/demands public unit DTOs", async () => {
    const h = await mounted();
    h.properties.read.mockImplementationOnce((id, body) => Promise.resolve(aggregate(id, body, true)));
    await perform(() => h.harness.openProject("A"));
    expect(h.getProject).toHaveBeenCalledTimes(1); expect(h.getProject.mock.calls[0][1]).toBeInstanceOf(AbortSignal);
    expect(h.properties.allocate).toHaveBeenCalledTimes(1); expect(h.properties.demand).toHaveBeenCalledTimes(1);
    expect(h.harness.inspect(["entry-a"]).selected[0].values).toContainEqual({ descriptorId: "molecular_weight", state: "ready", value: 46.069 });
    expect(within(h.target).getByText(/Experimental admission: 2 entries \/ 64 atoms/)).toBeTruthy();
    expect(() => h.harness.inspect(Array.from({ length: 17 }, (_, index) => String(index)))).toThrow(/compact harness observations/);
  });

  it("keeps controller and matrix owners above presenter remounts and equal dependencies", async () => {
    const h = await mounted(); await perform(() => h.harness.openProject("A"));
    const before = h.harness.inspect(["entry-a"]), reads = h.properties.read.mock.calls.length;
    await perform(() => { h.harness.remountPresenter(); h.harness.setDependencies(["molecular_weight", "molecular_weight"]); });
    const after = h.harness.inspect(["entry-a"]);
    expect(after.presenterGeneration).toBe(before.presenterGeneration + 1); expect(after.matrixRevision).toBe(before.matrixRevision);
    expect(after.selected).toEqual(before.selected); expect(h.properties.read).toHaveBeenCalledTimes(reads);
    await perform(() => { h.harness.stop(); h.harness.retry(); });
    expect(h.properties.read.mock.calls.length).toBeGreaterThan(reads);
    await perform(() => h.harness.deactivate()); expect(h.harness.inspect().active).toBe(false);
    await perform(() => h.harness.activate()); expect(h.harness.inspect().active).toBe(true);
    expect(h.harness.inspect(["entry-a"]).selected).toEqual(before.selected);
  });

  it("installs publication visit observation before held GETs and rejects actual workspace ABA", async () => {
    const h = await mounted(), held = deferred<Project>(); h.getProject.mockReturnValueOnce(held.promise);
    const request = h.harness.openProject("A"); const rejected = request.catch((error: unknown) => error);
    await perform(() => {
      useWorkspaceStore.getState().setActiveProjectId("B"); useWorkspaceStore.getState().setActiveProjectId("A");
    });
    expect(h.getProject.mock.calls[0][1].aborted).toBe(true);
    held.resolve(project("A", 5));
    expect(await perform(() => rejected)).toMatchObject({ name: "AbortError" });
    expect(h.client.getQueryData(["project", "A"])).toBeUndefined();
    expect(h.harness.inspect().lastPublicationAttempt).toEqual({ outcome: "retired", suppliedProjectId: "A", suppliedRevision: 5,
      capturedProjectId: "A", canonicalRevision: null, reason: "retired_authority" });
  });

  it("preserves a higher cached revision when an older GET completes", async () => {
    const h = await mounted(), held = deferred<Project>(); h.getProject.mockReturnValueOnce(held.promise);
    const request = h.harness.openProject("A");
    const actualMutation = project("A", 9), ticket = h.harness.captureVisit();
    await perform(() => h.harness.publishProject(ticket, actualMutation));
    held.resolve(project("A", 8));
    const result = await perform(() => request);
    expect(result.status).toBe("retained_newer"); expect(h.client.getQueryData<Project>(["project", "A"])!.revision).toBe(9);
    expect(actualMutation.revision).toBe(9);
    expect(h.harness.inspect().lastPublicationAttempt).toMatchObject({ outcome: "retained_newer", suppliedRevision: 8, canonicalRevision: 9, reason: null });
  });

  it("preserves equal-revision publication installed after GET dispatch using serial and data identity", async () => {
    const h = await mounted(), held = deferred<Project>(); h.getProject.mockReturnValueOnce(held.promise);
    const request = h.harness.openProject("A");
    const mutation = { ...project("A", 4), name: "Later publication" };
    await perform(() => h.harness.publishProject(h.harness.captureVisit(), mutation));
    const installed = h.client.getQueryData<Project>(["project", "A"]);
    held.resolve({ ...project("A", 4), name: "Earlier GET" });
    expect((await perform(() => request)).status).toBe("retained_equal");
    expect(h.client.getQueryData(["project", "A"])).toBe(installed);
    expect(h.harness.inspect().lastPublicationAttempt).toMatchObject({ outcome: "retained_equal", suppliedRevision: 4, canonicalRevision: 4, reason: null });
    mutation.name = "Caller changed original record";
    expect(h.client.getQueryData<Project>(["project", "A"])!.name).toBe("Later publication");
  });

  it("owns a frozen scalar attempt record independently of the caller's mutable project", async () => {
    const h = await mounted(); await perform(() => h.harness.openProject("A"));
    const supplied = project("A", 7);
    await perform(() => h.harness.publishProject(h.harness.captureVisit(), supplied));
    const attempt = h.harness.inspect().lastPublicationAttempt;
    expect(attempt).toEqual({ outcome: "published", suppliedProjectId: "A", suppliedRevision: 7,
      capturedProjectId: "A", canonicalRevision: 7, reason: null });
    supplied.id = "Caller changed ID"; supplied.revision = 999; supplied.name = "Caller changed name";
    expect(h.harness.inspect().lastPublicationAttempt).toBe(attempt);
    expect(h.harness.inspect().lastPublicationAttempt).toEqual({ outcome: "published", suppliedProjectId: "A", suppliedRevision: 7,
      capturedProjectId: "A", canonicalRevision: 7, reason: null });
    expect(Object.isFrozen(attempt)).toBe(true); expect(Reflect.set(attempt!, "suppliedRevision", 1000)).toBe(false);
    expect(h.client.getQueryData<Project>(["project", "A"])).toMatchObject({ id: "A", revision: 7 });
  });

  it("also protects equal-revision canonical cache writes made by another current consumer", async () => {
    const h = await mounted(), held = deferred<Project>(); h.getProject.mockReturnValueOnce(held.promise);
    const request = h.harness.openProject("A");
    await perform(() => h.client.setQueryData(["project", "A"], { ...project("A", 2), name: "Other canonical consumer" }));
    const installed = h.client.getQueryData<Project>(["project", "A"]);
    held.resolve({ ...project("A", 2), name: "Held GET" });
    expect((await perform(() => request)).status).toBe("retained_equal"); expect(h.client.getQueryData(["project", "A"])).toBe(installed);
  });

  it("checks publication authority again inside the actual cache updater", async () => {
    const h = await mounted(); await perform(() => h.harness.openProject("A"));
    const ticket = h.harness.captureVisit(), before = h.client.getQueryData(["project", "A"]), setData = h.client.setQueryData.bind(h.client);
    const reentrantSetData: QueryClient["setQueryData"] = (...args) => {
      if (args[0][0] === "project") {
        useWorkspaceStore.getState().setActiveProjectId("B"); useWorkspaceStore.getState().setActiveProjectId("A");
      }
      return setData(...args);
    };
    vi.spyOn(h.client, "setQueryData").mockImplementation(reentrantSetData);
    act(() => { expectAborted(() => h.harness.publishProject(ticket, project("A", 8))); });
    expect(h.client.getQueryData(["project", "A"])).toBe(before);
    expect(h.harness.inspect().lastPublicationAttempt).toMatchObject({ outcome: "retired", reason: "retired_authority", canonicalRevision: null });
  });

  it("rejects wrong IDs, fractional revisions and consumed mutation tickets without retry", async () => {
    const h = await mounted(); await perform(() => h.harness.openProject("A"));
    const before = h.client.getQueryData(["project", "A"]);
    for (const value of [project("B", 1), project("A", 1.5), project("A", -1)]) {
      expect(() => h.harness.publishProject(h.harness.captureVisit(), value)).toThrow(/identity or integer revision/);
      expect(h.client.getQueryData(["project", "A"])).toBe(before);
      expect(h.harness.inspect().lastPublicationAttempt).toEqual({ outcome: "rejected", suppliedProjectId: value.id,
        suppliedRevision: Number.isSafeInteger(value.revision) && value.revision >= 0 ? value.revision : null,
        capturedProjectId: "A", canonicalRevision: null, reason: "invalid_project" });
    }
    const invalidScalar = { ...project("A", 1), id: 123 } as unknown as Project;
    expect(() => h.harness.publishProject(h.harness.captureVisit(), invalidScalar)).toThrow(/identity or integer revision/);
    expect(h.client.getQueryData(["project", "A"])).toBe(before);
    expect(h.harness.inspect().lastPublicationAttempt).toMatchObject({ outcome: "rejected", suppliedProjectId: null,
      suppliedRevision: 1, reason: "invalid_project" });
    const forged = Object.freeze({ projectId: "A", signal: new AbortController().signal });
    expectAborted(() => h.harness.publishProject(forged, project("A", 40)));
    expect(h.client.getQueryData(["project", "A"])).toBe(before);
    expect(h.harness.inspect().lastPublicationAttempt).toEqual({ outcome: "rejected", suppliedProjectId: "A", suppliedRevision: 40,
      capturedProjectId: null, canonicalRevision: null, reason: "unknown_or_consumed_ticket" });
    const ticket = h.harness.captureVisit();
    await perform(() => h.harness.publishProject(ticket, project("A", 2)));
    expectAborted(() => h.harness.publishProject(ticket, project("A", 3)));
    expect(h.harness.inspect().lastPublicationAttempt).toMatchObject({ outcome: "rejected", capturedProjectId: null,
      reason: "unknown_or_consumed_ticket", canonicalRevision: null });
    expect(h.client.getQueryData<Project>(["project", "A"])!.revision).toBe(2);
    expect(h.getProject).toHaveBeenCalledTimes(1);
  });

  it("retires and aborts held GETs before confirmed cache/inventory cleanup", async () => {
    const h = await mounted(), held = deferred<Project>(); h.getProject.mockReturnValueOnce(held.promise);
    const inventory = getLigandInventoryOwner(h.client), deactivate = vi.spyOn(inventory, "deactivate");
    const request = h.harness.openProject("A"), rejected = request.catch((error: unknown) => error);
    expect((await perform(() => h.harness.dispose())).status).toBe("confirmed");
    expect(h.getProject.mock.calls[0][1].aborted).toBe(true); expect(deactivate).toHaveBeenCalledTimes(1);
    held.resolve(project("A", 7)); expect(await perform(() => rejected)).toMatchObject({ name: "AbortError" });
    expect(h.client.getQueryCache().getAll()).toEqual([]);
  });

  it("keeps unproved retirement context and cache until a real later DELETE acknowledgement", async () => {
    const h = await mounted(), release = deferred<unknown>();
    h.properties.read.mockImplementation((id, body) => Promise.resolve(aggregate(id, body, true)));
    h.properties.release.mockReturnValueOnce(release.promise);
    await perform(() => h.harness.openProject("A"));
    const inventory = getLigandInventoryOwner(h.client), deactivate = vi.spyOn(inventory, "deactivate");
    const result = await perform(() => h.harness.dispose());
    expect(result).toMatchObject({ status: "incomplete", retained: true, mutation: "release" });
    expect(h.client.getQueryData(["project", "A"])).toBeTruthy(); expect(deactivate).not.toHaveBeenCalled();
    expect(h.target.childElementCount).toBeGreaterThan(0);
    const sent = h.properties.release.mock.calls[0];
    release.resolve({ consumer_id: sent[1], sequence: sent[2], released: true });
    expect((await perform(() => h.harness.dispose())).status).toBe("confirmed");
    expect(deactivate).toHaveBeenCalledTimes(1); expect(h.client.getQueryCache().getAll()).toEqual([]);
  });

  it("uses confirmed retirement cleanup after a failed mount", async () => {
    const f = fixture(), target = document.createElement("div"); document.body.append(target);
    f.properties.registry.mockRejectedValueOnce(new Error("Controlled registry failure"));
    let failure: unknown;
    await act(async () => { try { await mountEntryFilterAcquisitionHarness(target, options, f.ports); } catch (error) { failure = error; } });
    expect(failure).toBeInstanceOf(EntryFilterHarnessMountError);
    expect(failure).toMatchObject({ retirement: { status: "confirmed", retained: false }, retained: null });
    expect(f.client.getQueryCache().getAll()).toEqual([]); expect(target.childElementCount).toBe(0); target.remove();
  });

  it.each([0, false, "", null, undefined, new Error("Controlled render failure")])(
    "retains the original render failure %s while confirming owner retirement", async thrown => {
      const f = fixture(), target = document.createElement("div"); document.body.append(target);
      const inventory = getLigandInventoryOwner(f.client), deactivate = vi.spyOn(inventory, "deactivate");
      const { createRoot: ordinaryCreateRoot } = await vi.importActual<typeof ReactDomClient>("react-dom/client");
      const { flushSync: ordinaryFlush } = await vi.importActual<typeof ReactDom>("react-dom");
      let report: ReactDomClient.RootOptions["onUncaughtError"], callbacks = 0;
      vi.spyOn(ReactDomClient, "createRoot").mockImplementation((container, rootOptions) => {
        report = rootOptions?.onUncaughtError;
        return ordinaryCreateRoot(container, rootOptions);
      });
      vi.spyOn(ReactDom, "flushSync").mockImplementation(<T,>(callback: () => T): T => {
        const result = ordinaryFlush(callback);
        if (!report) throw new Error("The real root must install its error callback.");
        callbacks++; report(thrown, { componentStack: "Controlled synchronous render callback" });
        return result;
      });
      let failure: unknown;
      await act(async () => { try { await mountEntryFilterAcquisitionHarness(target, options, f.ports); } catch (error) { failure = error; } });
      expect(callbacks).toBe(1);
      expect(failure).toBeInstanceOf(EntryFilterHarnessMountError);
      if (!(failure instanceof EntryFilterHarnessMountError)) throw new Error("Expected retained mount failure.");
      expect(failure.retirement).toMatchObject({ status: "confirmed", retained: false }); expect(failure.retained).toBeNull();
      if (thrown instanceof Error) expect(failure.original).toBe(thrown);
      else {
        expect(failure.original).toBeInstanceOf(Error);
        if (!(failure.original instanceof Error)) throw new Error("Expected normalized render error.");
        expect(failure.original.message).toBe("Entry filter probe rendering failed.");
        expect(Object.hasOwn(failure.original, "cause")).toBe(true); expect(failure.original.cause).toBe(thrown);
      }
      expect(f.properties.registry).not.toHaveBeenCalled(); expect(f.properties.allocate).not.toHaveBeenCalled();
      expect(deactivate).toHaveBeenCalledTimes(1); expect(f.client.getQueryCache().getAll()).toEqual([]);
      expect(target.childElementCount).toBe(0); target.remove();
    });

  it("returns bounded uncertainty and retains a quarantined mock owner without pretending expiry", async () => {
    const h = await mounted();
    h.properties.read.mockImplementation((id, body) => Promise.resolve(aggregate(id, body, true)));
    h.properties.allocate.mockRejectedValueOnce(new Error("Unknown mock allocation response"));
    await perform(() => h.harness.openProject("A"));
    const result = await perform(() => h.harness.dispose());
    expect(result).toMatchObject({ status: "uncertain", retained: true, state: "allocation_uncertain" });
    expect(h.client.getQueryData(["project", "A"])).toBeTruthy(); expect(h.target.childElementCount).toBeGreaterThan(0);
    expect(h.properties.allocate).toHaveBeenCalledTimes(1);
  });
});
