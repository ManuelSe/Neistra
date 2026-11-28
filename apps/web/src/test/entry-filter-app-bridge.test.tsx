import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useMemo, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import metadata from "../../../../tests/fixtures/profiles/registry.json";
import type { Project } from "../api/types";
import { addFilterRange, editRangeDraft, setFilterName, setRangeEnabled } from "../entryFilters/criteria";
import { useEntryFilters, entryFilterUpdates } from "../entryFilters/useEntryFilters";
import type { PropertyAcquisitionSnapshot } from "../entryFilters/acquisition";
import { getLigandInventoryOwner } from "../ligands/inventoryQualification";
import { PROFILE_REGISTRY_KEY } from "../ligandProfiles/api";
import { parseProfileRegistry } from "../ligandProfiles/validate";
import { ligandPropertyApi } from "../ligandProperties/api";
import { PROPERTY_REGISTRY_KEY } from "../ligandProperties/context";
import type { PropertyAggregate } from "../ligandProperties/types";
import type { ProfilePresentation } from "../ligandProfiles/useProfiles";
import { useWorkspaceStore } from "../store/workspace";
import { propertyProject, propertyRegistry, propertyResult } from "./ligand-properties-fixtures";

const registry = parseProfileRegistry(metadata), clients: QueryClient[] = [];
const profiles = { registry, error: false, loading: false, retry: vi.fn() } as Pick<ProfilePresentation, "registry" | "error" | "loading" | "retry">;
afterEach(async () => { cleanup(); await settle(); clients.splice(0).forEach(client => client.clear());
  useWorkspaceStore.getState().setActiveProjectId(null); vi.restoreAllMocks(); });
async function settle() { for (let count = 0; count < 150; count++) await Promise.resolve(); }
function setup() {
  const initial = propertyProject(), createClient = () => {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
    clients.push(client); client.setQueryData(["project", initial.id], initial);
    client.setQueryData(PROPERTY_REGISTRY_KEY, propertyRegistry); client.setQueryData(PROFILE_REGISTRY_KEY, registry);
    return client;
  };
  let client = createClient(), currentProfiles = profiles, preview = false;
  useWorkspaceStore.getState().setActiveProjectId(initial.id);
  const read = vi.spyOn(ligandPropertyApi, "read").mockImplementation((projectId, request) => Promise.resolve({ project_id: projectId,
    entries: request.entries.map(source => propertyResult({ projectId, source,
      originalArtifactId: initial.entries.find(entry => entry.id === source.entry_id)!.original_artifact_id,
      registry: propertyRegistry, descriptorIds: [...request.descriptor_ids] }).entries[0]) }));
  const allocate = vi.spyOn(ligandPropertyApi, "allocate");
  function Wrapper({ children }: { children: ReactNode }) { return <QueryClientProvider client={client}>{children}</QueryClientProvider>; }
  const hook = renderHook(() => {
    const currentClient = useQueryClient();
    const inventory = useMemo(() => getLigandInventoryOwner(currentClient), [currentClient]);
    return useEntryFilters({ project: currentClient.getQueryData<Project>(["project", useWorkspaceStore.getState().activeProjectId]),
      inventory, profiles: currentProfiles as ProfilePresentation, committedBasis: preview });
  }, { wrapper: Wrapper });
  return { ...hook, initial, read, allocate, client: () => client,
    replaceClient() { client = createClient(); hook.rerender(); },
    definitionsError() { currentProfiles = { ...profiles, registry: undefined, error: true }; hook.rerender(); },
    preview() { preview = true; hook.rerender(); } };
}
function range(h: ReturnType<typeof setup>) {
  act(() => {
    h.result.current.controls.onTransition(state => addFilterRange(state, "molecular_weight", registry));
    h.result.current.controls.onTransition(state => editRangeDraft(state, "molecular_weight", { maximum: "100" }));
    h.result.current.controls.onTransition(state => setRangeEnabled(state, "molecular_weight", true));
  });
}

describe("App filter owner integration", () => {
  it("changes name-only projection without chemistry and retains focus authority through criteria edits", async () => {
    const h = setup(), scope = h.result.current.controls.focusScope;
    await act(settle); expect(h.read).not.toHaveBeenCalled();
    act(() => { h.result.current.controls.onTransition(state => setFilterName(state, "absent, ethanol")); });
    expect(h.result.current.projection.matchingIds).toEqual([h.initial.entries[0].id]);
    expect(h.result.current.controls.focusScope).toBe(scope);
    act(() => { h.result.current.controls.onTransition(state => setFilterName(state, "absent")); });
    expect(h.result.current.projection.counts.excluded).toBe(h.initial.entries.length);
    expect(h.client().getQueryData(["project", h.initial.id])).toEqual(h.initial);
    expect(h.read).not.toHaveBeenCalled(); expect(h.allocate).not.toHaveBeenCalled();
  });
  it("acquires guarded numeric facts, retains parsed metadata on refresh error and keeps preview on committed inputs", async () => {
    const h = setup(); range(h); await act(settle);
    expect(h.read).toHaveBeenCalledTimes(1); expect(h.allocate).not.toHaveBeenCalled();
    expect(h.result.current.projection.matchingIds).toEqual([h.initial.entries[0].id]);
    const criteria = h.result.current.controls.criteria, scope = h.result.current.controls.focusScope;
    h.definitionsError();
    expect(h.result.current.controls.registry).toBe(registry); expect(h.result.current.controls.definitionsStatus).toBe("error");
    expect(h.result.current.controls.criteria).toBe(criteria); expect(h.result.current.controls.focusScope).toBe(scope);
    h.preview(); expect(h.result.current.controls.committedBasis).toBe(true);
    await act(settle); expect(h.read).toHaveBeenCalledTimes(1);
  });
  it("stops its matrix, rejects stale project-ABA callbacks and resets criteria on client replacement", async () => {
    const h = setup(); range(h); await act(settle);
    const old = h.result.current.controls, oldProject = h.initial.id;
    act(() => { old.onStopUpdates?.(); });
    expect(h.result.current.controls.updates.status).toBe("stopped");
    act(() => { h.result.current.controls.onTransition(state => setFilterName(state, "ethanol")); });
    await act(settle); expect(h.result.current.controls.updates.status).toBe("stopped");
    expect(h.read).toHaveBeenCalledTimes(1);
    act(() => { useWorkspaceStore.getState().setActiveProjectId("other"); useWorkspaceStore.getState().setActiveProjectId(oldProject);
      expect(old.onTransition(state => setFilterName(state, "stale"))).toBeNull(); old.onStopUpdates?.(); old.onRetryUpdates?.(); });
    expect(h.result.current.controls.criteria.name).toBe(""); expect(h.result.current.controls.focusScope).not.toBe(old.focusScope);
    act(() => { h.result.current.controls.onTransition(state => setFilterName(state, "current")); });
    h.replaceClient(); expect(h.result.current.controls.criteria.name).toBe("");
    await act(settle); expect(h.read).toHaveBeenCalledTimes(1);
  });
  it("ignores a held old-client READ after rebinding without deactivating a shared inventory owner", async () => {
    const h = setup(); let resolve!: (value: PropertyAggregate) => void;
    h.read.mockImplementation(() => new Promise(yes => { resolve = yes; }));
    range(h); await act(settle); const oldClient = h.client(), inventory = getLigandInventoryOwner(oldClient);
    const deactivate = vi.spyOn(inventory, "deactivate"), request = h.read.mock.calls[0][1];
    h.replaceClient();
    await act(async () => { resolve({ project_id: h.initial.id, entries: request.entries.map(source => propertyResult({
      projectId: h.initial.id, source, originalArtifactId: h.initial.entries[0].original_artifact_id,
      registry: propertyRegistry, descriptorIds: [...request.descriptor_ids] }).entries[0]) }); await settle(); });
    expect(deactivate).not.toHaveBeenCalled(); expect(h.result.current.controls.criteria.ranges).toEqual([]);
    expect(h.result.current.projection.matchingIds).toEqual([h.initial.entries[0].id]);
  });
});

describe("truthful acquisition presentation", () => {
  const snapshot = (patch: Partial<PropertyAcquisitionSnapshot> = {}): PropertyAcquisitionSnapshot => ({ revision: 0, active: true,
    reading: false, unsettledRows: 0, reason: null, lease: { revision: 0, state: "idle", wave: null, mutation: null,
      lease: null, error: null, reason: null }, ...patch });
  it("does not mistake an active lifecycle for ongoing work", () => {
    expect(entryFilterUpdates(snapshot(), 0).status).toBe("idle");
    expect(entryFilterUpdates(snapshot(), 2).status).toBe("stopped");
    expect(entryFilterUpdates(snapshot({ reading: true }), 2)).toEqual({ status: "updating",
      message: "Updating changed entries; other updates remain stopped." });
  });
  it.each(["allocation_uncertain", "release_uncertain"] as const)("surfaces %s ownership uncertainty", state => {
    const value = snapshot(); const result = entryFilterUpdates({ ...value, lease: { ...value.lease, state } }, 0);
    expect(result.status).toBe("error"); expect(result.message).toContain("ownership");
  });
});
