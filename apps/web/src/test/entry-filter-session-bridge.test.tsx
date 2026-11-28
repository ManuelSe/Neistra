import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import metadata from "../../../../tests/fixtures/profiles/registry.json";
import { addFilterRange, editRangeDraft, setFilterName, setRangeEnabled } from "../entryFilters/criteria";
import { EntryFilterSession } from "../entryFilters/session";
import { useEntryFilterSession } from "../entryFilters/useEntryFilterSession";
import type { CriteriaTransition, FilterCriteria } from "../entryFilters/types";
import { PROPERTY_REGISTRY_KEY } from "../ligandProperties/context";
import { parseProfileRegistry } from "../ligandProfiles/validate";
import { useWorkspaceStore } from "../store/workspace";
import { propertyProject, propertyRegistry } from "./ligand-properties-fixtures";

const registry = parseProfileRegistry(metadata), clients: QueryClient[] = [];
afterEach(() => {
  cleanup(); clients.splice(0).forEach(client => client.clear()); vi.restoreAllMocks();
  useWorkspaceStore.getState().setActiveProjectId(null);
});
function client() {
  const value = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(value); return value;
}
function mount(initial = client(), strict = false, projectId: string | null = "A") {
  let current = initial;
  useWorkspaceStore.getState().setActiveProjectId(projectId);
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={current}>{children}</QueryClientProvider>;
  }
  const hook = renderHook(() => useEntryFilterSession(), { wrapper: Wrapper, reactStrictMode: strict });
  return { ...hook, client: initial, replace(next: QueryClient) { current = next; hook.rerender(); } };
}

describe("canonical workspace criteria-session bridge", () => {
  it("retires a rendered currentness capability during canonical ABA before replacement props", () => {
    const h = mount(), current = h.result.current.isCurrentScope;
    expect(current()).toBe(true);
    act(() => {
      useWorkspaceStore.getState().setActiveProjectId("B"); expect(current()).toBe(false);
      useWorkspaceStore.getState().setActiveProjectId("A"); expect(current()).toBe(false);
    });
    expect(h.result.current.isCurrentScope()).toBe(true);
  });

  it("keeps read-only same-visit checks valid across edits but retires connections and clients", () => {
    const h = mount(), current = h.result.current.isCurrentScope;
    const before = h.result.current.snapshot;
    for (let count = 0; count < 10; count++) expect(current()).toBe(true);
    expect(h.result.current.snapshot).toBe(before);
    act(() => { h.result.current.transition(latest => setFilterName(latest, "Same visit")); });
    expect(current()).toBe(true); expect(h.result.current.isCurrentScope).toBe(current);
    act(() => { h.result.current.owner.deactivate(); expect(current()).toBe(false); });
    act(() => { h.result.current.owner.activate("A"); });
    expect(current()).toBe(false);
    const reconnected = h.result.current.isCurrentScope;
    expect(reconnected()).toBe(true);
    h.replace(client()); expect(reconnected()).toBe(false);
    const replacement = h.result.current.isCurrentScope;
    expect(replacement()).toBe(true);
    h.unmount(); expect(replacement()).toBe(false);
  });

  it("activates from actual workspace identity without needing a project DTO or cache observer", () => {
    const current = client(), cacheSubscribe = vi.spyOn(current.getQueryCache(), "subscribe"), h = mount(current);
    expect(h.result.current.snapshot.projectId).toBe("A"); expect(h.result.current.snapshot.connection).not.toBeNull();
    expect(h.result.current.snapshot.criteria.name).toBe(""); expect(current.getQueryCache().getAll()).toEqual([]);
    expect(cacheSubscribe).not.toHaveBeenCalled();
  });

  it("retains one owner for a stable client and gives old same-visit callbacks latest criteria", () => {
    const h = mount(), owner = h.result.current.owner, action = h.result.current.transition;
    act(() => { action(latest => setFilterName(latest, "Alpha")); });
    act(() => { action(latest => Object.freeze({ ...latest, sort: "atoms", type: "ligand" })); });
    h.rerender();
    expect(h.result.current.owner).toBe(owner);
    expect(h.result.current.snapshot.criteria).toMatchObject({ name: "Alpha", sort: "atoms", type: "ligand" });
  });

  it("observes both real batched A B A transitions and rejects a delayed rendered A callback", () => {
    const h = mount(), owner = h.result.current.owner, action = h.result.current.transition;
    act(() => { action(latest => setFilterName(latest, "First A")); });
    const before = h.result.current.snapshot;
    act(() => {
      useWorkspaceStore.getState().setActiveProjectId("B");
      useWorkspaceStore.getState().setActiveProjectId("A");
    });
    expect(h.result.current.owner).toBe(owner); expect(h.result.current.snapshot.projectId).toBe("A");
    expect(h.result.current.snapshot.criteria.name).toBe(""); expect(h.result.current.snapshot.visit).not.toBe(before.visit);
    const update = vi.fn((latest: FilterCriteria) => setFilterName(latest, "Delayed A"));
    let result: CriteriaTransition | null = null;
    const after = h.result.current.snapshot;
    act(() => { result = action(update); });
    expect(result).toBeNull(); expect(update).not.toHaveBeenCalled(); expect(h.result.current.snapshot).toBe(after);
  });

  it("starts fresh criteria when a project closes and reopens", () => {
    const h = mount(), action = h.result.current.transition;
    act(() => { action(latest => setFilterName(latest, "Before close")); });
    act(() => { useWorkspaceStore.getState().setActiveProjectId(null); });
    expect(h.result.current.snapshot.projectId).toBeNull(); expect(h.result.current.snapshot.criteria.name).toBe("");
    act(() => { useWorkspaceStore.getState().setActiveProjectId("A"); });
    expect(h.result.current.snapshot.criteria.name).toBe("");
    act(() => { expect(action(latest => setFilterName(latest, "Old project"))).toBeNull(); });
  });

  it("preserves criteria through same-ID DTO edits, cache removal, registry changes and unrelated workspace state", () => {
    const h = mount(), action = h.result.current.transition;
    act(() => { action(latest => setFilterName(latest, "  alpha, beta ")); });
    const before = h.result.current.snapshot;
    act(() => {
      const project = { ...propertyProject(), id: "A" };
      h.client.setQueryData(["project", "A"], project);
      h.client.setQueryData(["project", "A"], { ...project, entries: project.entries.map(entry => ({ ...entry, name: "Renamed", current_artifact_id: "edited" })) });
      h.client.removeQueries({ queryKey: ["project", "A"], exact: true });
      h.client.setQueryData(PROPERTY_REGISTRY_KEY, propertyRegistry);
      h.client.removeQueries({ queryKey: PROPERTY_REGISTRY_KEY, exact: true });
      h.client.setQueryData(["project", "A"], project);
      useWorkspaceStore.getState().setTheme("dark");
      useWorkspaceStore.getState().setLeftCollapsed(true);
      useWorkspaceStore.getState().setActiveProjectId("A");
    });
    h.rerender();
    expect(h.result.current.snapshot).toBe(before); expect(h.result.current.snapshot.criteria.name).toBe("  alpha, beta ");
  });

  it("publishes invalid draft feedback without reverting its last valid applied predicate", () => {
    const h = mount(), action = h.result.current.transition;
    act(() => {
      action(latest => addFilterRange(latest, "molecular_weight", registry));
      action(latest => editRangeDraft(latest, "molecular_weight", { maximum: "400" }));
      action(latest => setRangeEnabled(latest, "molecular_weight", true));
    });
    const valid = h.result.current.snapshot.criteria.ranges;
    let rejected: CriteriaTransition | null = null;
    act(() => { rejected = action(latest => editRangeDraft(latest, "molecular_weight", { maximum: "1e" })); });
    expect(rejected).toMatchObject({ ok: false });
    expect(h.result.current.snapshot.criteria.ranges).toBe(valid);
    expect(h.result.current.snapshot.criteria.ranges[0].maximum?.value).toBe(400);
    expect(h.result.current.snapshot.criteria.drafts.molecular_weight.maximum).toBe("1e");
    expect(h.result.current.snapshot.error).toBeTruthy();
    act(() => { action(latest => editRangeDraft(latest, "molecular_weight", { maximum: "350" })); });
    expect(h.result.current.snapshot.error).toBeNull();
    expect(h.result.current.snapshot.criteria.ranges[0].maximum?.value).toBe(350);
  });

  it("keeps getSnapshot and capture pure through rendering and does not emit React render-update warnings", () => {
    const error = vi.spyOn(console, "error"), h = mount(), owner = h.result.current.owner, listener = vi.fn();
    const release = owner.subscribe(listener), before = h.result.current.snapshot;
    for (let count = 0; count < 3; count++) {
      expect(owner.getSnapshot()).toBe(before); owner.capture(before); h.rerender();
    }
    expect(h.result.current.snapshot).toBe(before); expect(listener).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled(); release();
  });

  it("subscribes before activation and reconciles a current identity change during subscription setup", () => {
    const original = useWorkspaceStore.subscribe;
    let first = true;
    vi.spyOn(useWorkspaceStore, "subscribe").mockImplementation(listener => {
      const release = original(listener);
      if (first) { first = false; useWorkspaceStore.getState().setActiveProjectId("B"); }
      return release;
    });
    const h = mount();
    expect(h.result.current.snapshot.projectId).toBe("B"); expect(h.result.current.snapshot.criteria.name).toBe("");
    act(() => { h.result.current.transition(latest => setFilterName(latest, "Current B")); });
    expect(h.result.current.snapshot.criteria.name).toBe("Current B");
  });

  it("reconnects under StrictMode without losing criteria and retires the first connection's callbacks", () => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- Rebound with call(this, projectId) inside the replacement below.
    const originalActivate = EntryFilterSession.prototype.activate, originalSubscribe = useWorkspaceStore.subscribe;
    const connections: object[] = [];
    let activeSubscriptions = 0, oldAction: (() => CriteriaTransition | null) | undefined;
    vi.spyOn(useWorkspaceStore, "subscribe").mockImplementation(listener => {
      activeSubscriptions++; const release = originalSubscribe(listener);
      return () => { activeSubscriptions--; release(); };
    });
    vi.spyOn(EntryFilterSession.prototype, "activate").mockImplementation(function(this: EntryFilterSession, projectId) {
      originalActivate.call(this, projectId);
      const snapshot = this.getSnapshot(); connections.push(snapshot.connection!);
      if (connections.length === 1) {
        const ticket = this.capture(snapshot);
        this.transition(ticket, latest => setFilterName(latest, "Retained through replay"));
        this.transition(ticket, latest => addFilterRange(latest, "molecular_weight", registry));
        this.transition(ticket, latest => editRangeDraft(latest, "molecular_weight", { maximum: "400" }));
        this.transition(ticket, latest => setRangeEnabled(latest, "molecular_weight", true));
        this.transition(ticket, latest => editRangeDraft(latest, "molecular_weight", { maximum: "1e" }));
        oldAction = () => this.transition(ticket, latest => setFilterName(latest, "Old connection"));
      }
    });
    const h = mount(client(), true), owner = h.result.current.owner;
    expect(connections).toHaveLength(2); expect(connections[0]).not.toBe(connections[1]);
    expect(activeSubscriptions).toBe(1); expect(h.result.current.snapshot.criteria.name).toBe("Retained through replay");
    expect(h.result.current.snapshot.criteria.drafts.molecular_weight.maximum).toBe("1e");
    expect(h.result.current.snapshot.criteria.ranges[0]).toMatchObject({ enabled: true, maximum: { value: 400, inclusive: true } });
    expect(h.result.current.snapshot.error).toBeTruthy();
    act(() => { expect(oldAction?.()).toBeNull(); });
    const action = h.result.current.transition;
    h.unmount();
    expect(activeSubscriptions).toBe(0); expect(owner.getSnapshot().connection).toBeNull();
    const inactive = owner.getSnapshot();
    act(() => { useWorkspaceStore.getState().setActiveProjectId("B"); expect(action(latest => setFilterName(latest, "Unmounted"))).toBeNull(); });
    expect(owner.getSnapshot()).toBe(inactive);
  });

  it("replaces the owner on a real QueryClient replacement and leaves the former binding inactive", () => {
    const h = mount(), first = h.result.current.owner, action = h.result.current.transition;
    act(() => { action(latest => setFilterName(latest, "First client")); });
    const next = client(); h.replace(next);
    expect(h.result.current.owner).not.toBe(first); expect(first.getSnapshot().connection).toBeNull();
    expect(h.result.current.snapshot.criteria.name).toBe("");
    act(() => { expect(action(latest => setFilterName(latest, "Retired client"))).toBeNull(); });
    const before = h.result.current.snapshot;
    act(() => { h.client.setQueryData(["project", "A"], { id: "A", revision: 100 }); });
    expect(h.result.current.snapshot).toBe(before);
    act(() => { h.result.current.transition(latest => setFilterName(latest, "Second client")); });
    expect(h.result.current.snapshot.criteria.name).toBe("Second client");
    expect(first.getSnapshot().criteria.name).toBe("First client");
  });

  it("creates a fresh ephemeral owner after a real App bridge unmount and remount", () => {
    const current = client(), first = mount(current);
    act(() => { first.result.current.transition(latest => setFilterName(latest, "Previous App")); });
    const old = first.result.current.owner;
    first.unmount();
    const second = mount(current);
    expect(second.result.current.owner).not.toBe(old); expect(second.result.current.snapshot.criteria.name).toBe("");
  });
});
