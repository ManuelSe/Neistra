import { useEffect, useLayoutEffect, useRef } from "react";
import { useWorkspaceStore } from "../store/workspace";
import type { MolecularViewer, ViewerAtomPick, ViewerStructure } from "../viewer/MolecularViewer";

export type LigandScene = {
  viewer: MolecularViewer | undefined;
  ready: boolean;
  sources: ViewerStructure[];
  releaseMeasurements(): void;
};

// One short-lived acquisition. The viewer resolves raw atoms independently of
// normal selection granularity. The panel retains all roles and draft state.
export function useLigandPicking(scene: LigandScene, active: boolean,
  pick: (event: ViewerAtomPick) => void, stop: (reason?: string) => void) {
  const visit = useWorkspaceStore(state => state.projectVisit);
  const latest = useRef({ scene, pick, stop });
  useLayoutEffect(() => { latest.current = { scene, pick, stop }; });
  const { viewer, ready } = scene;
  useLayoutEffect(() => {
    if (!active) return;
    if (!ready || !viewer?.acquireAtomPickLease) {
      latest.current.stop("Wait for the current view or choose by name.");
      return;
    }
    latest.current.scene.releaseMeasurements();
    let live = true;
    const current = () => live && useWorkspaceStore.getState().projectVisit === visit;
    const release = viewer.acquireAtomPickLease({
      owner: {}, isCurrent: current,
      onPick: event => {
        const source = latest.current.scene.sources.find(s => s.entryId === event.reference.structure_id);
        if (current() && source?.artifactId && source.artifactId === event.source.artifactId
          && source.normalized === event.source.normalized && source.settings === event.source.settings) latest.current.pick(event);
      },
      onRetire: reason => {
        if (current() && reason !== "disposed") latest.current.stop("Picking stopped. Choose a target to resume.");
      },
    });
    return () => { live = false; release(); };
  }, [active, viewer, ready, visit]);
  useEffect(() => {
    if (!active) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      // Placement and picking both listen at window capture. Dismiss the grip first.
      const placement = document.activeElement?.closest(".panel-placement");
      if (placement?.querySelector('.panel-grip:is([aria-expanded="true"], [data-dragging])')) return;
      event.preventDefault(); event.stopPropagation();
      latest.current.stop();
    }
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [active]);
}
