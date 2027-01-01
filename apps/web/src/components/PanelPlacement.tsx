import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronDown, ChevronUp, Ellipsis, Maximize2, Minimize2, RotateCcw } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { fitPanel, panelViewport, readPlacement, type PanelRect } from "./workspacePanel";
import type { WindowKind } from "./WindowFrame";
import "./panel-placement.css";

const directions = [
  ["ArrowLeft", -1, 0, ArrowLeft], ["ArrowRight", 1, 0, ArrowRight],
  ["ArrowUp", 0, -1, ArrowUp], ["ArrowDown", 0, 1, ArrowDown],
] as const;

interface Drag {
  pointer: number;
  x: number;
  y: number;
  start: PanelRect;
  frame?: number;
  pending?: PanelRect;
}

function panelHeader(panel: HTMLElement) {
  return panel.querySelector<HTMLElement>(":scope > :has(.panel-placement)");
}

function paint(panel: HTMLElement, preferred: PanelRect | null) {
  panel.toggleAttribute("data-placed", !!preferred);
  const details = panel.matches(":is(.component-details, .entry-details, .viewer-info-dialog):not([aria-modal=true])");
  if (!preferred && !details) return;
  const view = panelViewport();
  const notice = (details || panel.matches(".selection-tools"))
    && document.querySelector("[data-application-notice]")?.getBoundingClientRect();
  if (!preferred) {
    // Constrain the reading dialog to the unobscured area until the notice clears.
    if (notice && notice.height && notice.bottom > view.top && notice.top < view.top + view.height) {
      panel.style.setProperty("--details-clearance", `${notice.bottom}px`);
    } else panel.style.removeProperty("--details-clearance");
    return;
  }
  let rect = fitPanel(preferred, view);
  // Wrap at the requested width before measuring. A stored size may come
  // from a wider screen or a header without the adjustment controls.
  panel.style.setProperty("--panel-width", `${rect.width}px`);
  const heading = panelHeader(panel);
  if (heading) {
    const minimum = Math.ceil(heading.getBoundingClientRect().height) + 88;
    if (minimum > rect.height) rect = fitPanel({ ...preferred, height: minimum }, view);
  }
  if (notice && notice.width && notice.height && notice.bottom > view.top
    && notice.top < view.top + view.height && notice.right > rect.left && notice.left < rect.left + rect.width) {
    rect.top = Math.max(rect.top, notice.bottom + 8);
    rect.height = Math.max(1, Math.min(rect.height, view.top + view.height - rect.top - 8));
  }
  for (const [key, value] of Object.entries(rect)) {
    panel.style.setProperty(`--panel-${key}`, `${value}px`);
  }
}

/** Keep the tool's existing dialog, focus lifecycle and default anchor. */
export function PanelPlacement({ name, collapsible = true, kind, collapse, endAction }: { name: string; collapsible?: boolean; kind?: WindowKind; collapse?: ReactNode; endAction?: ReactNode }) {
  const sizable = kind !== "prompt";
  const label = kind === "configuration" || kind === "prompt" ? "window" : name;
  const [maximized, setMaximized] = useState(false);
  const key = `neistra.panel.v1.${name}`;
  const grip = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement | null>(null);
  const preferred = useRef<PanelRect | null>(null);
  const drag = useRef<Drag | null>(null);
  const [folded, setFolded] = useState(false);
  const [options, setOptions] = useState(false);
  const [resize, setResize] = useState(false);
  const ignoreClick = useRef(false);
  const beforeFold = useRef(0);

  useLayoutEffect(() => {
    const root = grip.current?.closest<HTMLElement>('[role="dialog"], [data-floating-panel]');
    if (!root) return;
    panel.current = root;
    preferred.current = readPlacement(key);
    root.dataset.movable = name;
    const refit = () => paint(root, preferred.current);
    const onNotice = () => {
      // Selection keeps its clearance on dismissal to avoid shifting a live draft.
      if (root.matches(".selection-tools") && !document.querySelector("[data-application-notice]")) return;
      refit();
    };
    const raise = (event: Event) => {
      if (!(event.target instanceof Element) || event.target.closest('[role="dialog"], [data-floating-panel]') !== root) return;
      for (const other of document.querySelectorAll("[data-movable][data-raised]")) {
        if (other !== root) other.removeAttribute("data-raised");
      }
      root.setAttribute("data-raised", "");
    };
    refit();
    root.addEventListener("pointerdown", raise, true);
    root.addEventListener("focusin", raise);
    const rememberHeight = () => {
      if (!root.matches("[data-folded], [data-compact-panel]")) {
        beforeFold.current = root.getBoundingClientRect().height;
      }
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(rememberHeight);
    observer?.observe(root);
    const heading = panelHeader(root);
    const headerObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      if (preferred.current && !drag.current) refit();
    });
    if (heading) headerObserver?.observe(heading);
    rememberHeight();
    window.addEventListener("neistra:notice-layout", onNotice);
    window.addEventListener("resize", refit);
    const viewport = window.visualViewport;
    viewport?.addEventListener("scroll", refit);
    viewport?.addEventListener("resize", refit);
    return () => {
      if (drag.current?.frame !== undefined) cancelAnimationFrame(drag.current.frame);
      drag.current = null;
      root.removeEventListener("pointerdown", raise, true);
      root.removeEventListener("focusin", raise);
      observer?.disconnect();
      headerObserver?.disconnect();
      window.removeEventListener("neistra:notice-layout", onNotice);
      window.removeEventListener("resize", refit);
      viewport?.removeEventListener("scroll", refit);
      viewport?.removeEventListener("resize", refit);
      for (const attr of ["data-movable", "data-raised", "data-folded", "data-placed", "data-maximized"]) root.removeAttribute(attr);
      panel.current = null;
    };
  }, [key, name]);

  useLayoutEffect(() => {
    const root = panel.current;
    if (!root) return;
    root.toggleAttribute("data-maximized", maximized);
    root.toggleAttribute("data-folded", folded);
    if (preferred.current) paint(root, preferred.current);
  }, [folded, name, options, maximized]);

  // Radix listens at document capture. Retire a placement gesture first.
  useLayoutEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || (!options && !drag.current)
        || !grip.current?.parentElement?.contains(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      const current = drag.current;
      drag.current = null;
      grip.current.removeAttribute("data-dragging");
      if (current?.frame !== undefined) cancelAnimationFrame(current.frame);
      if (current && grip.current.hasPointerCapture(current.pointer)) {
        ignoreClick.current = true;
        grip.current.releasePointerCapture(current.pointer);
      }
      if (panel.current) paint(panel.current, preferred.current);
      setOptions(false);
      setResize(false);
      grip.current.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  }, [options]);

  function settle(rect: PanelRect | null) {
    if (!panel.current) return;
    preferred.current = rect;
    paint(panel.current, rect);
    try {
      if (rect) localStorage.setItem(key, JSON.stringify(rect));
      else localStorage.removeItem(key);
    } catch { /* Keep the current placement usable in a private browser. */ }
  }

  function expanded(height: number) {
    if (!folded && !panel.current?.hasAttribute("data-compact-panel")) return height;
    return preferred.current?.height ?? (beforeFold.current || Math.min(480, panelViewport().height - 16));
  }

  function adjust(dx: number, dy: number, sizing: boolean) {
    const root = panel.current;
    if (!root) return;
    const { left, top, width, height } = root.getBoundingClientRect();
    const expandedHeight = expanded(height);
    settle(fitPanel(sizing
      ? { left, top, width: width + dx, height: expandedHeight + dy }
      : { left: left + dx, top: top + dy, width, height: expandedHeight }, panelViewport()));
  }

  function endDrag(commit: boolean) {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    grip.current?.removeAttribute("data-dragging");
    if (current.frame !== undefined) cancelAnimationFrame(current.frame);
    if (commit && current.pending) settle(current.pending);
    else if (panel.current) paint(panel.current, preferred.current);
    if (grip.current?.hasPointerCapture(current.pointer)) grip.current.releasePointerCapture(current.pointer);
  }

  return <span className="panel-placement" onKeyDown={event => {
    if (maximized) return;
    const direction = directions.find(([key]) => key === event.key);
    if (direction) adjust(direction[1] * 16, direction[2] * 16, sizable && (event.shiftKey || resize));
    else if (event.key === "Home") settle(null);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) { setOptions(false); setResize(false); }
  }}>
    <button type="button" ref={grip} className="panel-grip" aria-label={`Move ${label}`}
      title={sizable ? "Move or resize window" : "Move window"}
      aria-expanded={options} onClick={event => {
        if (ignoreClick.current && event.detail) return;
        setOptions(!options);
        setResize(false);
      }}
      onPointerDown={event => {
        if (maximized || event.button !== 0 || !event.isPrimary || !panel.current) return;
        ignoreClick.current = false;
        event.stopPropagation();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.setAttribute("data-dragging", "");
        drag.current = { x: event.clientX, y: event.clientY, pointer: event.pointerId,
          start: panel.current.getBoundingClientRect() };
      }}
      onPointerMove={event => {
        const active = drag.current;
        if (!active || active.pointer !== event.pointerId) return;
        const dx = event.clientX - active.x, dy = event.clientY - active.y;
        if (!active.pending && Math.hypot(dx, dy) < 3) return;
        ignoreClick.current = true;
        const { left, top, width, height } = active.start;
        active.pending = fitPanel({ left: left + dx, top: top + dy, width,
          height: expanded(height) }, panelViewport(), true);
        if (active.frame === undefined) active.frame = requestAnimationFrame(() => {
          active.frame = undefined;
          if (panel.current && active.pending) paint(panel.current, active.pending);
        });
      }}
      onPointerUp={event => { if (drag.current?.pointer === event.pointerId) endDrag(true); }}
      onLostPointerCapture={event => { if (drag.current?.pointer === event.pointerId) endDrag(false); }}>
      <Ellipsis size={16} aria-hidden="true" />
    </button>
    {collapse}
    {collapsible && <button type="button" aria-label={`${folded ? "Expand" : "Collapse"} ${label}`}
      aria-expanded={!folded} onClick={() => {
        if (!folded && panel.current && !panel.current.hasAttribute("data-compact-panel")) beforeFold.current = panel.current.getBoundingClientRect().height;
        setFolded(!folded);
      }}>
      {folded ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
    </button>}
    {kind && sizable && <button type="button" aria-label={`${maximized ? "Restore" : "Maximize"} ${label}`}
      title={maximized ? "Restore" : "Maximize"} disabled={folded}
      onClick={() => setMaximized(!maximized)}>
      {maximized ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
    </button>}
    {endAction}
    {options && <span className="panel-adjust" role="group" aria-label={`Position ${label}`}>
      {sizable && <button type="button" aria-pressed={resize} onClick={() => setResize(!resize)}>Resize</button>}
      {directions.map(([key, dx, dy, Icon]) => <button type="button" key={key}
        aria-label={`${resize ? "Resize" : "Move"} ${key.slice(5).toLowerCase()}`}
        onClick={() => adjust(dx * 16, dy * 16, resize)}><Icon size={15} /></button>)}
      <button type="button" aria-label="Reset position" title="Reset position" onClick={() => { settle(null); setOptions(false); setResize(false); grip.current?.focus(); }}><RotateCcw size={15} /></button>
    </span>}
  </span>;
}
