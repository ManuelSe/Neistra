import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { createFilterCriteria, setFilterName } from "../entryFilters/criteria";
import { projectFilterEntries } from "../entryFilters/project";
import { useEntryFilterSession } from "../entryFilters/useEntryFilterSession";
import { useWorkspaceStore } from "../store/workspace";
import { WORKSPACE_STORAGE_KEY } from "../theme";
import { molecularEntry } from "./molecular-fixtures";

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup(); clients.splice(0).forEach(client => client.clear());
  useWorkspaceStore.getState().setActiveProjectId(null); localStorage.clear();
});
function currentSession() {
  useWorkspaceStore.getState().setActiveProjectId("A");
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } }); clients.push(client);
  return renderHook(() => useEntryFilterSession(), { wrapper: ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children) });
}

describe("display-name projection after replacing legacy browser preferences", () => {
  it("matches comma-separated current names rather than original filenames", () => {
    const entry = { ...molecularEntry("ethanol", "Ethanol", "ligand"), original_filename: "Archived_INPUT.SDF" };
    const project = (name: string) => projectFilterEntries([{ entry,
      facts: { state: "pending", reason: "No numeric constraint" } }], setFilterName(createFilterCriteria(), name));
    expect(project("archived_input,.sdf").matchingIds).toEqual([]);
    expect(project(" missing, ETHANOL ").matchingIds).toEqual([entry.id]);
    expect(entry.original_filename).toBe("Archived_INPUT.SDF");
  });

  it("does not serialize current filter criteria into workspace preferences", () => {
    const h = currentSession();
    act(() => { h.result.current.transition(latest => ({ ...latest, name: "Session only", type: "complex", sort: "atoms" })); });
    useWorkspaceStore.getState().setTheme("dark");
    const saved = JSON.parse(localStorage.getItem(WORKSPACE_STORAGE_KEY)!) as { state: Record<string, unknown> };
    expect(saved.state).not.toHaveProperty("browserFilters"); expect(saved.state).not.toHaveProperty("browserFilterVisit");
    expect(saved.state).not.toHaveProperty("criteria"); expect(saved.state.activeProjectId).toBe("A");
    expect(h.result.current.snapshot.criteria).toMatchObject({ name: "Session only", type: "complex", sort: "atoms" });
  });

  it("ignores injected legacy filters while preserving current same-project session intent", async () => {
    const h = currentSession();
    act(() => { h.result.current.transition(latest => ({ ...latest, name: "Current", type: "protein" })); });
    const before = h.result.current.snapshot;
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ state: { activeProjectId: "A",
      browserFilters: { search: "Injected", type: "complex" }, browserFilterVisit: "injected" }, version: 0 }));
    await act(async () => { await useWorkspaceStore.persist.rehydrate(); });
    expect(h.result.current.snapshot).toBe(before);
    expect(useWorkspaceStore.getState()).not.toHaveProperty("browserFilters");
    expect(useWorkspaceStore.getState()).not.toHaveProperty("browserFilterVisit");
  });

  it("restoring a different project retires the current visit and resets criteria", async () => {
    const h = currentSession();
    act(() => { h.result.current.transition(latest => ({ ...latest, name: "Current", type: "ligand", sort: "atoms" })); });
    const old = h.result.current.transition, visit = h.result.current.snapshot.visit;
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ state: { activeProjectId: "B",
      browserFilters: { search: "Injected", type: "protein" }, browserFilterVisit: {} }, version: 0 }));
    await act(async () => { await useWorkspaceStore.persist.rehydrate(); });
    expect(h.result.current.snapshot.projectId).toBe("B");
    expect(h.result.current.snapshot.criteria).toEqual(createFilterCriteria());
    expect(h.result.current.snapshot.visit).not.toBe(visit);
    act(() => { expect(old(latest => setFilterName(latest, "Late A"))).toBeNull(); });
    expect(h.result.current.snapshot.criteria.name).toBe("");
  });
});
