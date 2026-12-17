import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { WORKSPACE_STORAGE_KEY, type Theme } from "../theme";

export type { Theme } from "../theme";
export type MobilePanel = "projects" | "information" | "history" | null;

export type SequenceDisplay = "expanded" | "collapsed" | "hidden";
const projectVisitBrand: unique symbol = Symbol("WorkspaceProjectVisit");
export interface WorkspaceProjectVisit { readonly [projectVisitBrand]: true }
const createProjectVisit = (): WorkspaceProjectVisit => Object.freeze({ [projectVisitBrand]: true as const });

interface WorkspaceState {
  theme: Theme;
  sequenceDisplay: SequenceDisplay;
  activeProjectId: string | null;
  readonly projectVisit: WorkspaceProjectVisit;
  horizontalLayout: number[];
  verticalLayout: number[];
  browserLayout: number[];
  viewerToolsCollapsed: boolean;
  componentsCollapsed: boolean;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  lowerCollapsed: boolean;
  mobilePanel: MobilePanel;
  setTheme: (theme: Theme) => void;
  setSequenceDisplay: (display: SequenceDisplay) => void;
  setActiveProjectId: (projectId: string | null) => void;
  setHorizontalLayout: (layout: number[]) => void;
  setVerticalLayout: (layout: number[]) => void;
  setBrowserLayout: (layout: number[]) => void;
  setViewerToolsCollapsed: (collapsed: boolean) => void;
  setComponentsCollapsed: (collapsed: boolean) => void;
  setLeftCollapsed: (collapsed: boolean) => void;
  setRightCollapsed: (collapsed: boolean) => void;
  setLowerCollapsed: (collapsed: boolean) => void;
  setMobilePanel: (panel: MobilePanel) => void;
}

// Browser preferences are optional. A blocked/quota-limited storage area must
// not prevent project work or throw from an otherwise successful UI action.
const safeStorage: StateStorage = {
  getItem: (name) => { try { return localStorage.getItem(name); } catch { return null; } },
  setItem: (name, value) => { try { localStorage.setItem(name, value); } catch { /* Session-only preferences. */ } },
  removeItem: (name) => { try { localStorage.removeItem(name); } catch { /* Storage may be unavailable. */ } },
};

function validLayout(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length &&
    value.every((size) => typeof size === "number" && Number.isFinite(size) && size >= 0 && size <= 100) &&
    Math.abs(value.reduce((sum: number, size: number) => sum + size, 0) - 100) < 1;
}

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set) => ({
      theme: "light",
      sequenceDisplay: "expanded",
      activeProjectId: null,
      projectVisit: createProjectVisit(),
      horizontalLayout: [22, 56, 22],
      verticalLayout: [74, 26],
      browserLayout: [60, 40],
      viewerToolsCollapsed: false,
      componentsCollapsed: false,
      leftCollapsed: false,
      rightCollapsed: false,
      lowerCollapsed: false,
      mobilePanel: null,
      setTheme: (theme) => set({ theme }),
      setSequenceDisplay: (sequenceDisplay) => set({ sequenceDisplay }),
      setActiveProjectId: (activeProjectId) => set(current => current.activeProjectId === activeProjectId ? current
        : { activeProjectId, projectVisit: createProjectVisit() }),
      setHorizontalLayout: (horizontalLayout) => set({ horizontalLayout }),
      setVerticalLayout: (verticalLayout) => set({ verticalLayout }),
      setBrowserLayout: (browserLayout) => set({ browserLayout }),
      setViewerToolsCollapsed: (viewerToolsCollapsed) => set({ viewerToolsCollapsed }),
      setComponentsCollapsed: (componentsCollapsed) => set({ componentsCollapsed }),
      setLeftCollapsed: (leftCollapsed) => set({ leftCollapsed }),
      setRightCollapsed: (rightCollapsed) => set({ rightCollapsed }),
      setLowerCollapsed: (lowerCollapsed) => set({ lowerCollapsed }),
      setMobilePanel: (mobilePanel) => set({ mobilePanel }),
    }),
    {
      name: WORKSPACE_STORAGE_KEY,
      storage: createJSONStorage(() => safeStorage),
      merge: (persisted, current) => {
        const saved = persisted && typeof persisted === "object"
          ? persisted as Partial<WorkspaceState> : {};
        const activeProjectId = typeof saved.activeProjectId === "string" ? saved.activeProjectId : null;
        return {
          ...current,
          theme: saved.theme === "dark" ? "dark" : "light",
          sequenceDisplay: saved.sequenceDisplay === "hidden" || saved.sequenceDisplay === "collapsed" ? saved.sequenceDisplay : "expanded",
          activeProjectId,
          projectVisit: activeProjectId === current.activeProjectId ? current.projectVisit : createProjectVisit(),
          horizontalLayout: validLayout(saved.horizontalLayout, 3) ? saved.horizontalLayout : current.horizontalLayout,
          verticalLayout: validLayout(saved.verticalLayout, 2) ? saved.verticalLayout : current.verticalLayout,
          browserLayout: validLayout(saved.browserLayout, 2) ? saved.browserLayout : current.browserLayout,
          viewerToolsCollapsed: saved.viewerToolsCollapsed === true,
          componentsCollapsed: typeof saved.componentsCollapsed === "boolean" ? saved.componentsCollapsed : current.componentsCollapsed,
          leftCollapsed: typeof saved.leftCollapsed === "boolean" ? saved.leftCollapsed : current.leftCollapsed,
          rightCollapsed: typeof saved.rightCollapsed === "boolean" ? saved.rightCollapsed : current.rightCollapsed,
          lowerCollapsed: typeof saved.lowerCollapsed === "boolean" ? saved.lowerCollapsed : current.lowerCollapsed,
        };
      },
      partialize: (state) => ({
        theme: state.theme,
        sequenceDisplay: state.sequenceDisplay,
        activeProjectId: state.activeProjectId,
        horizontalLayout: state.horizontalLayout,
        verticalLayout: state.verticalLayout,
        browserLayout: state.browserLayout,
        viewerToolsCollapsed: state.viewerToolsCollapsed,
        componentsCollapsed: state.componentsCollapsed,
        leftCollapsed: state.leftCollapsed,
        rightCollapsed: state.rightCollapsed,
        lowerCollapsed: state.lowerCollapsed,
      }),
    },
  ),
);
