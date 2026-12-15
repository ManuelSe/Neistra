import { create } from "zustand";
import type { ComponentCategory, SelectionMode } from "../api/types";

export interface EntryBrowsingState {
  categories: ComponentCategory[];
  proteins: string[];
  scrollTop: number;
}

interface NavigationState {
  selectedRows: Set<string> | null;
  selectRow: (projectId: string, id: string, mode: SelectionMode, displayedSelection: readonly string[]) => void;
  projectId: string | null;
  inspectedEntryId: string | null;
  entries: Record<string, EntryBrowsingState>;
  tab: "entries" | "components";
  setProject: (id: string | null) => void;
  reconcile: (projectId: string, entryIds: string[]) => void;
  inspect: (projectId: string, entryId: string, showComponents?: boolean) => void;
  setTab: (tab: "entries" | "components") => void;
  updateEntry: (projectId: string, entryId: string, update: Partial<EntryBrowsingState>) => void;
}

export const emptyBrowsingState: EntryBrowsingState = { categories: [], proteins: [], scrollTop: 0 };

// Navigation is session state. Molecular structures remain in TanStack Query.
export const useNavigationStore = create<NavigationState>((set) => ({
  selectedRows: null, projectId: null, inspectedEntryId: null, entries: {}, tab: "entries",
  setProject: projectId => set(state => state.projectId === projectId ? state : {
    projectId, selectedRows: null, inspectedEntryId: null, entries: {}, tab: "entries",
  }),
  selectRow: (projectId, id, mode, displayedSelection) => set(state => {
    if (state.projectId !== projectId) return state;
    const selectedRows = new Set(mode === "replace" ? [] : state.selectedRows ?? displayedSelection);
    if (mode === "subtract" || (mode === "toggle" && selectedRows.has(id))) selectedRows.delete(id);
    else selectedRows.add(id);
    return { selectedRows };
  }),
  reconcile: (projectId, entryIds) => set(state => {
    if (state.projectId !== projectId) return state;
    const ids = new Set(entryIds);
    const inspectedEntryId = state.inspectedEntryId && ids.has(state.inspectedEntryId)
      ? state.inspectedEntryId : null;
    const entries = Object.fromEntries(Object.entries(state.entries).filter(([id]) => ids.has(id)));
    const selectedRows = state.selectedRows && [...state.selectedRows].some(id => !ids.has(id))
      ? new Set([...state.selectedRows].filter(id => ids.has(id))) : state.selectedRows;
    return selectedRows === state.selectedRows && inspectedEntryId === state.inspectedEntryId && Object.keys(entries).length === Object.keys(state.entries).length
      ? state : { inspectedEntryId, entries, selectedRows };
  }),
  inspect: (projectId, inspectedEntryId, showComponents = false) => set(state => ({
    projectId, inspectedEntryId, selectedRows: null,
    entries: state.projectId === projectId ? state.entries : {},
    tab: showComponents ? "components" : state.projectId === projectId ? state.tab : "entries",
  })),
  setTab: tab => set({ tab }),
  updateEntry: (projectId, entryId, update) => set(state => state.projectId !== projectId ? state : {
    entries: { ...state.entries, [entryId]: { ...(state.entries[entryId] ?? emptyBrowsingState), ...update } },
  }),
}));
