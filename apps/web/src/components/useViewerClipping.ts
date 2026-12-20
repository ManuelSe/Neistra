import { useEffect, useRef, useState, type RefObject } from "react";
import type { MolecularViewer } from "../viewer/MolecularViewer";
import type { ClipAdjustment } from "../viewer/clipping";

export function useViewerClipping(host: RefObject<HTMLDivElement | null>,
  viewer: RefObject<MolecularViewer | undefined>, projectId: string, enabled: boolean) {
  const [active, setActive] = useState(false);
  const feedback = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  function reset() {
    viewer.current?.adjustClipping?.("reset");
    setActive(false);
    window.clearTimeout(timer.current);
  }

  useEffect(() => {
    setActive(false);
    return () => window.clearTimeout(timer.current);
  }, [projectId]);

  useEffect(() => {
    const root = host.current;
    if (!root || !enabled) return;
    let drag: { canvas: HTMLCanvasElement; id: number; y: number; height: number } | undefined;
    function update(change: ClipAdjustment) {
      const slab = viewer.current?.adjustClipping?.(change);
      if (!slab) {
        window.clearTimeout(timer.current);
        setActive(false);
        return;
      }
      setActive(true);
      // Avoid rendering the workspace or queuing announcements on each pointer sample.
      if (feedback.current) {
        feedback.current.textContent = `Slice ${(2 * slab.half).toFixed(1)} Å · Depth ${slab.offset.toFixed(1)} Å`;
      }
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        if (feedback.current) feedback.current.textContent = "Clipped";
      }, 1100);
    }
    function wheel(event: WheelEvent) {
      if (!(event.target instanceof HTMLCanvasElement) || !event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? event.target.clientHeight : 1;
      if (event.deltaY && !drag) update({ wheelPixels: event.deltaY * unit });
    }
    function down(event: PointerEvent) {
      if (!(event.target instanceof HTMLCanvasElement) || event.pointerType !== "mouse"
        || event.buttons !== 2 || !event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      event.target.focus({ preventScroll: true });
      event.target.setPointerCapture(event.pointerId);
      drag = { canvas: event.target, id: event.pointerId, y: event.clientY, height: Math.max(1, event.target.clientHeight) };
    }
    function end(event?: PointerEvent) {
      if (!drag || (event && event.pointerId !== drag.id)) return;
      const { canvas, id } = drag;
      drag = undefined;
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    }
    function move(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId) return;
      if (!event.ctrlKey || event.buttons !== 2) return end();
      const dy = drag.y - event.clientY;
      drag.y = event.clientY;
      if (dy) update({ dragFraction: dy / drag.height });
    }
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    root.addEventListener("wheel", wheel, { ...options, passive: false });
    root.addEventListener("pointerdown", down, options);
    root.addEventListener("pointermove", move, options);
    root.addEventListener("pointerup", end, options);
    root.addEventListener("pointercancel", end, options);
    root.addEventListener("lostpointercapture", end, options);
    window.addEventListener("blur", () => end(), options);
    window.addEventListener("keyup", event => { if (event.key === "Control") end(); }, options);
    return () => { controller.abort(); end(); };
  }, [host, viewer, projectId, enabled]);
  return { active, feedback, reset };
}
