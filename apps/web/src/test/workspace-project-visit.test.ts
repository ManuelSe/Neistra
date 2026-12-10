import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useWorkspaceStore } from "../store/workspace";
import { WORKSPACE_STORAGE_KEY } from "../theme";

beforeEach(() => { useWorkspaceStore.getState().setActiveProjectId(null); localStorage.clear(); });
afterEach(() => { localStorage.clear(); });

describe("transient atomic workspace project visits", () => {
  it("publishes an immutable fresh visit together with each changed ID, including hidden ABA and null", () => {
    const initial = useWorkspaceStore.getState().projectVisit;
    const seen: { id: string | null; token: object }[] = [];
    const off = useWorkspaceStore.subscribe(() => {
      const current = useWorkspaceStore.getState(); seen.push({ id: current.activeProjectId, token: current.projectVisit });
    });
    try {
      for (const id of ["A", "B", "A", null]) useWorkspaceStore.getState().setActiveProjectId(id);
      expect(seen.map(value => value.id)).toEqual(["A", "B", "A", null]);
      expect(new Set([initial, ...seen.map(value => value.token)]).size).toBe(5);
      expect([initial, ...seen.map(value => value.token)].every(Object.isFrozen)).toBe(true);
    } finally { off(); }
  });

  it("preserves the exact token on same-ID calls and all presentation preferences", () => {
    const store = useWorkspaceStore.getState(); store.setActiveProjectId("A");
    const token = useWorkspaceStore.getState().projectVisit;
    store.setActiveProjectId("A"); store.setTheme("dark"); store.setMobilePanel("history");
    store.setSequenceDisplay("hidden"); store.setHorizontalLayout([20, 60, 20]); store.setVerticalLayout([80, 20]);
    store.setBrowserLayout([50, 50]); store.setComponentsCollapsed(true); store.setLeftCollapsed(true);
    store.setRightCollapsed(true); store.setLowerCollapsed(true);
    expect(useWorkspaceStore.getState().projectVisit).toBe(token);
  });

  it("excludes visit authority from persisted JSON", () => {
    useWorkspaceStore.getState().setActiveProjectId("A");
    const saved: unknown = JSON.parse(localStorage.getItem(WORKSPACE_STORAGE_KEY)!);
    expect(saved).toMatchObject({ state: { activeProjectId: "A" } });
    expect(Object.keys((saved as { state: object }).state)).not.toContain("projectVisit");
    expect(localStorage.getItem(WORKSPACE_STORAGE_KEY)).not.toContain("WorkspaceProjectVisit");
  });

  it("ignores forged saved tokens and preserves a same-project visit during rehydration", async () => {
    useWorkspaceStore.getState().setActiveProjectId("A"); const token = useWorkspaceStore.getState().projectVisit;
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ state: { activeProjectId: "A", projectVisit: { forged: true }, theme: "dark" }, version: 0 }));
    await useWorkspaceStore.persist.rehydrate();
    expect(useWorkspaceStore.getState().projectVisit).toBe(token); expect(useWorkspaceStore.getState().theme).toBe("dark");
  });

  it.each(["B", null, 17])("rotates authority atomically when rehydration normalizes a different saved ID: %s", async id => {
    useWorkspaceStore.getState().setActiveProjectId("A"); const token = useWorkspaceStore.getState().projectVisit;
    const observations: { id: string | null; token: object }[] = [];
    const off = useWorkspaceStore.subscribe(() => { const value = useWorkspaceStore.getState(); observations.push({ id: value.activeProjectId, token: value.projectVisit }); });
    try {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ state: { activeProjectId: id, projectVisit: { forged: true } }, version: 0 }));
      await useWorkspaceStore.persist.rehydrate();
      const current = useWorkspaceStore.getState();
      expect(current.activeProjectId).toBe(typeof id === "string" ? id : null);
      expect(current.projectVisit).not.toBe(token); expect(Object.isFrozen(current.projectVisit)).toBe(true);
      expect(observations).toEqual([{ id: current.activeProjectId, token: current.projectVisit }]);
      await useWorkspaceStore.persist.rehydrate(); expect(useWorkspaceStore.getState().projectVisit).toBe(current.projectVisit);
    } finally { off(); }
  });
});
