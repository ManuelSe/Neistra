import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { Project } from "../api/types";
import type { MatrixApplyResult, MatrixCapture, MatrixSnapshot, ProjectPropertyMatrix } from "../entryFilters/matrix";
import { useProjectPropertyMatrix } from "../entryFilters/useProjectPropertyMatrix";
import { INVENTORY_CHEMISTRY_POLICY, INVENTORY_OCCURRENCE_POLICY, INVENTORY_POLICY,
  LigandInventoryOwner, inventorySourceKey } from "../ligands/inventoryQualification";
import { PROPERTY_REGISTRY_KEY } from "../ligandProperties/context";
import { LigandPropertySession, type PropertyTarget } from "../ligandProperties/session";
import type { LigandPropertyApi, PropertyAggregate } from "../ligandProperties/types";
import { useWorkspaceStore } from "../store/workspace";
import { propertyEntry, propertyPreferences, propertyRegistry, propertyResult } from "./ligand-properties-fixtures";
import { molecularProject } from "./molecular-fixtures";

const releases: (() => void)[] = [];
afterEach(() => {
  cleanup();
  releases.splice(0).reverse().forEach(release => release());
  vi.restoreAllMocks();
  useWorkspaceStore.getState().setActiveProjectId(null);
});

function project(id = "project-1"): Project {
  return { ...molecularProject(["a", "b"].map(entryId => ({ ...propertyEntry(`artifact-${entryId}`),
    id: entryId, original_artifact_id: `original-${entryId}` }))), id };
}
function pair(initial = project()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  client.setQueryData(["project", initial.id], initial);
  client.setQueryData(PROPERTY_REGISTRY_KEY, propertyRegistry);
  const inventory = new LigandInventoryOwner(client);
  inventory.activate();
  releases.push(() => { inventory.deactivate(); client.clear(); });
  return { client, inventory };
}
function mount(initial = pair(), descriptorIds: readonly string[] = ["molecular_weight"], strict = false) {
  let current = initial;
  useWorkspaceStore.getState().setActiveProjectId("project-1");
  function Wrapper({ children }: { children: ReactNode }) {
    const content = <QueryClientProvider client={current.client}>{children}</QueryClientProvider>;
    return strict ? <StrictMode>{content}</StrictMode> : content;
  }
  const hook = renderHook(({ ids }: { ids: readonly string[] }) => useProjectPropertyMatrix(ids, current.inventory),
    { initialProps: { ids: descriptorIds }, wrapper: Wrapper });
  return { ...hook, pair: initial,
    replace(next: ReturnType<typeof pair>, ids = descriptorIds) { current = next; hook.rerender({ ids }); },
    descriptors(ids: readonly string[]) { hook.rerender({ ids }); } };
}
function capture(matrix: ProjectPropertyMatrix, ids = ["a", "b"]): MatrixCapture {
  const ticket = matrix.capture("read", ids);
  if (!ticket) throw new Error("Expected current bridge capture.");
  return ticket;
}
function target(ticket: MatrixCapture, index = 0): PropertyTarget {
  const source = ticket.entries[index];
  return { projectId: ticket.projectId, source, originalArtifactId: `original-${source.entry_id}`,
    registry: propertyRegistry, descriptorIds: [...ticket.descriptorIds] };
}
function response(ticket: MatrixCapture): PropertyAggregate {
  return { project_id: ticket.projectId, entries: ticket.entries.map((_, index) => propertyResult(target(ticket, index)).entries[0]) };
}
function physical(ticket: MatrixCapture, id = "a"): PropertyAggregate {
  const result = response(ticket), row = result.entries.find(item => item.source.entry_id === id)!;
  row.status = "failed"; row.report = null; row.reason = "artifact_unavailable";
  row.source_failure = { source_verification: "current", reason: "artifact_unavailable", source_identity: {
    project_id: ticket.projectId, entry_id: id, current_artifact_id: row.source.source_artifact_id,
    original_artifact_id: `original-${id}` } };
  return result;
}
function number(snapshot: MatrixSnapshot, id = "a", descriptorId = "molecular_weight") {
  const facts = snapshot.facts.get(id), cell = facts?.state === "current" ? facts.cells.get(descriptorId) : undefined;
  return cell?.state === "ready" ? cell.value : undefined;
}
function ready(matrix: ProjectPropertyMatrix) {
  const ticket = capture(matrix);
  act(() => { matrix.apply(ticket, response(ticket)); });
}
function replaceSource(client: QueryClient, artifact: string) {
  client.setQueryData<Project>(["project", "project-1"], previous => ({ ...previous!, entries: previous!.entries.map(entry => entry.id === "a"
    ? { ...entry, current_artifact_id: artifact, ligand_designation: { ...entry.ligand_designation, source_artifact_id: artifact } } : entry) }));
}
async function settle() { for (let index = 0; index < 16; index++) await Promise.resolve(); }
function sessionFor(inventory: LigandInventoryOwner, initial: PropertyAggregate) {
  const api: LigandPropertyApi = { registry: vi.fn().mockResolvedValue(propertyRegistry),
    preferences: vi.fn().mockResolvedValue(propertyPreferences), savePreferences: vi.fn().mockResolvedValue(propertyPreferences),
    allocate: vi.fn().mockRejectedValue(new Error("Unexpected allocation")), read: vi.fn().mockResolvedValue(initial),
    demand: vi.fn().mockRejectedValue(new Error("Unexpected demand")), release: vi.fn().mockResolvedValue({}) };
  const session = new LigandPropertySession(undefined, api);
  const stopFailure = inventory.subscribeVerificationFailures(failure => session.invalidateSource(failure.source, failure.token, failure.reason));
  const stopPublish = session.publishSourceFailuresTo(inventory.recordSourceFailure);
  releases.push(() => { stopFailure(); stopPublish(); session.deactivate(); });
  return { session, api };
}

describe("canonical project property matrix bridge", () => {
  it("reads exact canonical DTO and registry data without transport or query observers", () => {
    const h = mount(), matrix = h.result.current.matrix;
    expect(capture(matrix).entries.map(item => item.entry_id)).toEqual(["a", "b"]);
    expect(h.pair.client.getQueryCache().getAll().every(query => query.getObserversCount() === 0)).toBe(true);
    ready(matrix);
    expect(number(h.result.current.snapshot)).toBe(46.069);
    act(() => replaceSource(h.pair.client, "new-artifact"));
    expect(number(h.result.current.snapshot)).toBeUndefined();
    expect(number(h.result.current.snapshot, "b")).toBe(46.069);
    expect(h.result.current.matrix).toBe(matrix);
    expect(h.pair.client.isFetching()).toBe(0);
  });

  it("observes each real batched workspace A B A transition before React renders", () => {
    const h = mount(), matrix = h.result.current.matrix, old = capture(matrix);
    h.pair.client.setQueryData(["project", "project-b"], project("project-b"));
    act(() => {
      useWorkspaceStore.getState().setActiveProjectId("project-b");
      useWorkspaceStore.getState().setActiveProjectId("project-1");
    });
    expect(h.result.current.matrix).toBe(matrix);
    expect(h.result.current.snapshot.projectId).toBe("project-1");
    expect(matrix.apply(old, response(old)).stale).toEqual(["a", "b"]);
    expect(number(h.result.current.snapshot)).toBeUndefined();
    expect(capture(matrix).projectId).toBe("project-1");
  });

  it("observes source replacement and restoration in one cache-event batch, retaining healthy B", () => {
    const h = mount(), matrix = h.result.current.matrix, old = capture(matrix);
    act(() => { replaceSource(h.pair.client, "replacement"); replaceSource(h.pair.client, "artifact-a"); });
    let applied: MatrixApplyResult | undefined;
    act(() => { applied = matrix.apply(old, response(old)); });
    expect(applied).toMatchObject({ stale: ["a"], accepted: ["b"] });
    expect(number(h.result.current.snapshot)).toBeUndefined();
    expect(number(h.result.current.snapshot, "b")).toBe(46.069);
  });

  it.each(["project", "registry"] as const)("masks removed canonical %s data and restores retained cells from canonical cache only", kind => {
    const h = mount(), matrix = h.result.current.matrix;
    ready(matrix);
    const key = kind === "project" ? ["project", "project-1"] : PROPERTY_REGISTRY_KEY;
    act(() => { h.pair.client.removeQueries({ queryKey: key, exact: true }); });
    expect(h.result.current.snapshot.facts.size).toBe(0);
    expect(matrix.capture("read", ["a"])).toBeNull();
    act(() => { h.pair.client.setQueryData(key, kind === "project" ? project() : propertyRegistry); });
    expect(number(h.result.current.snapshot)).toBe(46.069);
  });

  it("reconciles added keys whose data is not yet available, then their canonical update", () => {
    const state = pair();
    state.client.removeQueries({ queryKey: ["project", "project-1"], exact: true });
    const h = mount(state);
    expect(h.result.current.snapshot.facts.size).toBe(0);
    act(() => { state.client.setQueryData(["project", "project-1"], project()); });
    expect(h.result.current.snapshot.facts.size).toBe(2);
    expect(capture(h.result.current.matrix).entries).toHaveLength(2);
  });

  it("ignores other projects, key prefixes and unrelated workspace changes", () => {
    const h = mount(), matrix = h.result.current.matrix, initial = h.result.current.snapshot;
    const reconcile = vi.spyOn(matrix, "reconcile");
    act(() => {
      h.pair.client.setQueryData(["project", "other"], project("other"));
      h.pair.client.setQueryData(["project", "project-1", "preview"], project());
      h.pair.client.setQueryData([...PROPERTY_REGISTRY_KEY, "other"], propertyRegistry);
      useWorkspaceStore.getState().setTheme("dark");
      useWorkspaceStore.getState().setLeftCollapsed(true);
      useWorkspaceStore.getState().setActiveProjectId("project-1");
    });
    expect(reconcile).not.toHaveBeenCalled();
    expect(h.result.current.snapshot).toBe(initial);
  });

  it("masks a canonical key containing the wrong project identity", () => {
    const h = mount(); ready(h.result.current.matrix);
    act(() => { h.pair.client.setQueryData(["project", "project-1"], project("wrong-project")); });
    expect(h.result.current.snapshot.facts.size).toBe(0);
    expect(h.result.current.matrix.capture("read", ["a"])).toBeNull();
  });

  it("retires work when the workspace closes its project and never borrows a cached project", () => {
    const h = mount(), matrix = h.result.current.matrix, old = capture(matrix);
    ready(matrix);
    act(() => { useWorkspaceStore.getState().setActiveProjectId(null); });
    expect(h.result.current.snapshot.projectId).toBeNull();
    expect(h.result.current.snapshot.facts.size).toBe(0);
    expect(matrix.capture("read", ["a"])).toBeNull();
    expect(matrix.apply(old, response(old)).accepted).toEqual([]);
  });

  it("owns dependency content and treats equal reordered duplicate sets as one intent", () => {
    const input = ["molecular_weight"], h = mount(pair(), input), matrix = h.result.current.matrix;
    const revision = h.result.current.snapshot.acquisitionRevision;
    input.push("tpsa");
    expect(capture(matrix).descriptorIds).toEqual(["molecular_weight"]);
    h.descriptors(["molecular_weight"]);
    expect(h.result.current.snapshot.acquisitionRevision).toBe(revision);
    h.descriptors(["tpsa", "molecular_weight", "tpsa"]);
    const expanded = h.result.current.snapshot.acquisitionRevision;
    expect(expanded).toBeGreaterThan(revision);
    expect(capture(matrix).descriptorIds).toEqual(["molecular_weight", "tpsa"]);
    h.descriptors(["molecular_weight", "tpsa"]);
    expect(h.result.current.snapshot.acquisitionRevision).toBe(expanded);
    expect(h.result.current.matrix).toBe(matrix);
  });

  it("retires matching cells and in-flight tickets synchronously on shared inventory failures", () => {
    const h = mount(), matrix = h.result.current.matrix;
    ready(matrix);
    const old = capture(matrix), source = { projectId: "project-1", entryId: "a", currentArtifactId: "artifact-a", originalArtifactId: "original-a" };
    act(() => {
      h.pair.inventory.recordSourceFailure({ source, reason: "artifact_unavailable" });
      expect(number(matrix.getSnapshot())).toBeUndefined();
      expect(number(matrix.getSnapshot(), "b")).toBe(46.069);
    });
    let applied: MatrixApplyResult | undefined;
    act(() => { applied = matrix.apply(old, response(old)); });
    expect(applied).toMatchObject({ stale: ["a"], accepted: ["b"] });
    expect(h.result.current.snapshot.facts.get("a")).toMatchObject({ state: "unavailable", reason: "artifact_unavailable" });
  });

  it("ignores physical failures for a different artifact or project", () => {
    const h = mount(); ready(h.result.current.matrix);
    const before = h.result.current.snapshot;
    act(() => {
      h.pair.inventory.recordSourceFailure({ source: { projectId: "project-1", entryId: "a", currentArtifactId: "old", originalArtifactId: "original-a" }, reason: "artifact_unavailable" });
      h.pair.inventory.recordSourceFailure({ source: { projectId: "other", entryId: "a", currentArtifactId: "artifact-a", originalArtifactId: "original-a" }, reason: "source_conflict" });
    });
    expect(h.result.current.snapshot).toBe(before);
  });

  it("publishes matrix physical retirement through the shared inventory to an existing Session", async () => {
    const h = mount(), matrix = h.result.current.matrix;
    ready(matrix);
    const ticket = capture(matrix), sessionTarget = target(ticket), state = sessionFor(h.pair.inventory, propertyResult(sessionTarget));
    await act(async () => { state.session.connect(sessionTarget); await settle(); });
    expect(state.session.view(sessionTarget).status).toBe("ready");
    const observed: string[] = [];
    releases.push(h.pair.inventory.subscribeVerificationFailures(failure => {
      observed.push(failure.source.entryId);
      expect(state.session.view(sessionTarget).current).toBeUndefined();
      expect(number(matrix.getSnapshot(), "b")).toBe(46.069);
    }));
    const result = physical(ticket);
    result.entries[1].report!.values[0].value = 321;
    act(() => { matrix.apply(ticket, result); });
    expect(observed).toEqual(["a"]);
    expect(state.session.view(sessionTarget).status).toBe("unavailable");
    expect(number(h.result.current.snapshot, "b")).toBe(321);
    const canonical = project();
    expect(h.pair.inventory.qualification(inventorySourceKey(canonical, canonical.entries[0])).blocked).toBe(true);
    expect(state.api.allocate).not.toHaveBeenCalled(); expect(state.api.demand).not.toHaveBeenCalled();
  });

  it("receives an existing Session's validated physical failure through the shared inventory", async () => {
    const h = mount(), matrix = h.result.current.matrix;
    ready(matrix);
    const ticket = capture(matrix, ["a"]), sessionTarget = target(ticket), state = sessionFor(h.pair.inventory, physical(ticket));
    await act(async () => { state.session.connect(sessionTarget); await settle(); });
    expect(h.result.current.snapshot.facts.get("a")).toMatchObject({ state: "unavailable", reason: "artifact_unavailable" });
    expect(number(h.result.current.snapshot, "b")).toBe(46.069);
    expect(state.api.allocate).not.toHaveBeenCalled(); expect(state.api.demand).not.toHaveBeenCalled();
  });

  it("replays StrictMode subscriptions once and leaves the shared inventory active after cleanup", async () => {
    const state = pair(), subscribe = state.inventory.subscribeVerificationFailures;
    let subscriptions = 0;
    vi.spyOn(state.inventory, "subscribeVerificationFailures").mockImplementation(listener => {
      subscriptions++;
      const release = subscribe(listener);
      return () => { subscriptions--; release(); };
    });
    const deactivate = vi.spyOn(state.inventory, "deactivate");
    const h = mount(state, ["molecular_weight"], true), matrix = h.result.current.matrix;
    const old = capture(matrix);
    expect(subscriptions).toBe(1);
    h.unmount();
    expect(subscriptions).toBe(0); expect(deactivate).not.toHaveBeenCalled();
    expect(matrix.capture("read", ["a"])).toBeNull();
    expect(matrix.apply(old, response(old)).accepted).toEqual([]);
    const canonical = project();
    // A real cache error after bridge unmount must still reach the shared owner.
    await state.client.fetchQuery({ queryKey: ["ligand-candidates", INVENTORY_POLICY, canonical.id, "a", "artifact-a", "original-a",
      INVENTORY_CHEMISTRY_POLICY, INVENTORY_OCCURRENCE_POLICY, "designation", 0, 12, "likely"],
    queryFn: () => Promise.reject(new ApiError(409, "artifact_integrity_error", "Controlled source failure")) }).catch(() => undefined);
    expect(state.inventory.qualification(inventorySourceKey(canonical, canonical.entries[0])).blocked).toBe(true);
  });

  it("replaces a QueryClient and inventory pair while fencing every old capture and subscription", () => {
    const first = pair(), second = pair(), h = mount(first), oldMatrix = h.result.current.matrix;
    const firstDeactivate = vi.spyOn(first.inventory, "deactivate"), secondDeactivate = vi.spyOn(second.inventory, "deactivate");
    const old = capture(oldMatrix);
    h.replace(second, ["tpsa"]);
    const matrix = h.result.current.matrix;
    expect(matrix).not.toBe(oldMatrix);
    expect(oldMatrix.capture("read", ["a"])).toBeNull();
    expect(oldMatrix.apply(old, response(old)).accepted).toEqual([]);
    expect(capture(matrix).descriptorIds).toEqual(["tpsa"]);
    const before = h.result.current.snapshot;
    act(() => {
      replaceSource(first.client, "obsolete-client-source");
      first.inventory.recordSourceFailure({ source: { projectId: "project-1", entryId: "a", currentArtifactId: "artifact-a", originalArtifactId: "original-a" }, reason: "artifact_unavailable" });
    });
    expect(h.result.current.snapshot).toBe(before);
    ready(matrix);
    expect(number(h.result.current.snapshot, "a", "tpsa")).toBe(20.23);
    h.unmount();
    expect(firstDeactivate).not.toHaveBeenCalled(); expect(secondDeactivate).not.toHaveBeenCalled();
  });
});
