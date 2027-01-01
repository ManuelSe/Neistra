import { raiseWorkspaceTool } from "./workspaceToolFocus";
import { readFold, saveFold } from "../store/windowPreferences";
import { bindCommands } from "./windowLayout";
import { registerWindow } from "./windowStack";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronDown, ChevronUp, Ellipsis, Maximize2, Minimize2, RotateCcw } from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { fitPanel, panelViewport, readPlacement, resizeEdges, resizePanel, type ResizeEdge, type PanelRect } from "./workspacePanel";
import type { WindowKind } from "./WindowFrame";
import "./panel-placement.css";

const directions = [
  ["ArrowLeft", -1, 0, ArrowLeft], ["ArrowRight", 1, 0, ArrowRight],
  ["ArrowUp", 0, -1, ArrowUp], ["ArrowDown", 0, 1, ArrowDown],
] as const;

interface Drag {
  owner: HTMLElement;
  edge?: ResizeEdge;
  minimumHeight: number;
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
  if (panel.hasAttribute("data-maximized")) {
    const view = panelViewport();
    const message = panel.matches('[aria-modal="true"]') ? null
      : document.querySelector("[data-application-notice]")?.getBoundingClientRect();
    const top = Math.max(view.top, Math.min(message?.bottom ?? view.top, view.top + Math.max(0, view.height - 160)));
    panel.style.setProperty("--max-left", view.left + 8 + "px");
    panel.style.setProperty("--max-top", top + 8 + "px");
    panel.style.setProperty("--max-width", Math.max(1, view.width - 16) + "px");
    panel.style.setProperty("--max-height", Math.max(1, view.top + view.height - top - 16) + "px");
    return;
  }
  const details = panel.matches(":is(.component-details, .entry-details, .viewer-info-dialog):not([aria-modal=true])");
  if (!preferred && !details) return;
  const view = panelViewport();
  const notice = !panel.matches('[aria-modal="true"]')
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

interface PanelPlacementProps {
  name: string;
  kind: WindowKind;
  collapsible: boolean;
  compact?: boolean;
  onFoldChange?: (folded: boolean) => void;
  allowGroupClose?: boolean;
  collapse?: ReactNode;
  endAction: ReactNode;
}

/** Keep the tool's existing dialog, focus lifecycle and default anchor. */
export function PanelPlacement({
  name, collapsible, kind, compact, onFoldChange, allowGroupClose, collapse, endAction,
}: PanelPlacementProps) {
  const sizable = kind !== "prompt";
  const label = kind === "configuration" || kind === "prompt" ? "window" : name;
  const [maximized, setMaximized] = useState(false);
  const key = `neistra.panel.v1.${name}`;
  const grip = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement | null>(null);
  const preferred = useRef<PanelRect | null>(null);
  const drag = useRef<Drag | null>(null);
  const [folded, setFolded] = useState(() => collapsible && readFold(name));
  const [options, setOptions] = useState(false);
  const [resize, setResize] = useState(false);
  const ignoreClick = useRef(false);
  const beforeFold = useRef(0);
  const menuStart = useRef<PanelRect | null>(null);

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
    const unregister = registerWindow(root);
    refit();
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
      unregister();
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
    paint(root, preferred.current);
  }, [folded, name, options, maximized]);

  const toggleMaximize = () => {
    if (!sizable || folded || (!maximized && panel.current?.hasAttribute("data-compact-panel"))) return;
    setOptions(false);
    setMaximized(value => !value);
  };
  usePanelGestures(panel, grip, drag, ignoreClick, toggleMaximize, expanded, endDrag);

  const settle = useCallback((rect: PanelRect | null) => {
    if (!panel.current) return;
    preferred.current = rect;
    paint(panel.current, rect);
    try {
      if (rect) localStorage.setItem(key, JSON.stringify(rect));
      else localStorage.removeItem(key);
    } catch { /* Keep the current placement usable in a private browser. */ }
  }, [key]);

  function fold(value: boolean) {
    const root = panel.current;
    if (!root) return;
    if (collapse) {
      if (!!compact !== value) onFoldChange?.(value);
      return;
    }
    if (!collapsible || folded === value) return;
    if (value) {
      const bounds = root.getBoundingClientRect();
      if (!compact) beforeFold.current = bounds.height;
      root.style.setProperty("--fold-width", bounds.width + "px");
      root.style.setProperty("--fold-left", bounds.left + "px");
      root.style.setProperty("--fold-top", bounds.top + "px");
    }
    saveFold(name, value);
    setFolded(value);
  }

  const reset = () => {
    setMaximized(false);
    fold(false);
    settle(null);
    setOptions(false);
    setResize(false);
  };

  useLayoutEffect(() => {
    const root = panel.current;
    if (!root || kind === "prompt") return;
    return bindCommands(root, {
      name, reset,
      reveal: () => {
        fold(false);
        if (root.hasAttribute("data-workspace-tool")) raiseWorkspaceTool(root, root);
        root.querySelector<HTMLElement>(".window-heading .panel-placement button:not(:disabled)")?.focus({ preventScroll: true });
      },
      arrange: rect => { setMaximized(false); fold(false); settle(rect); },
      collapse: () => { if (!compact) fold(true); },
      closeSafe: allowGroupClose
        ? () => root.querySelector<HTMLButtonElement>(".window-close")?.click() : undefined,
    });
  });

  // Radix listens at document capture. Retire a placement gesture first.
  useLayoutEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || (!options && !drag.current)
        || !grip.current || (!drag.current && !grip.current.parentElement?.contains(document.activeElement))) return;
      event.preventDefault();
      event.stopPropagation();
      const current = drag.current;
      drag.current = null;
      grip.current.removeAttribute("data-dragging");
      if (current?.frame !== undefined) cancelAnimationFrame(current.frame);
      if (current && current.owner.hasPointerCapture(current.pointer)) {
        ignoreClick.current = true;
        current.owner.releasePointerCapture(current.pointer);
      }
      if (options && !current) settle(menuStart.current);
      else if (panel.current) paint(panel.current, preferred.current);
      setOptions(false);
      setResize(false);
      grip.current.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  }, [options, settle]);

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
    if (current.owner.hasPointerCapture(current.pointer)) current.owner.releasePointerCapture(current.pointer);
  }

  return <span className="panel-placement" onKeyDown={event => {
    if (maximized || !(event.target instanceof HTMLElement) || !event.target.closest(".panel-grip, .panel-adjust")) return;
    const direction = directions.find(([key]) => key === event.key);
    if (direction) adjust(direction[1] * 16, direction[2] * 16, sizable && (event.shiftKey || (options && resize)));
    else if (event.key === "Home") reset();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) { setOptions(false); setResize(false); }
  }}>
    <button type="button" ref={grip} className="panel-grip" aria-label={`Move ${label}`}
      title={sizable ? "Move or resize window" : "Move window"}
      disabled={maximized} aria-expanded={options} onClick={event => {
        if (ignoreClick.current && event.detail) { ignoreClick.current = false; return; }
        if (!options) menuStart.current = preferred.current;
        setOptions(!options);
        setResize(false);
      }}>
      <Ellipsis size={16} aria-hidden="true" />
    </button>
    {collapse}
    {collapsible && <button type="button" aria-label={`${folded ? "Expand" : "Collapse"} ${label}`}
      data-expand-window={folded || undefined} aria-expanded={!folded} onClick={() => fold(!folded)}>
      {folded ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
    </button>}
    {sizable && <button type="button" aria-label={`${maximized ? "Restore" : "Maximize"} ${label}`}
      title={maximized ? "Restore" : "Maximize"} disabled={folded || (!!compact && !maximized)}
      onClick={toggleMaximize}>
      {maximized ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
    </button>}
    {endAction}
    {options && <span className="panel-adjust" role="group" aria-label={`Position ${label}`}>
      {sizable && <button type="button" aria-pressed={resize} onClick={() => setResize(!resize)}>Resize</button>}
      {directions.map(([key, dx, dy, Icon]) => <button type="button" key={key}
        aria-label={`${resize ? "Resize" : "Move"} ${key.slice(5).toLowerCase()}`}
        onClick={() => adjust(dx * 16, dy * 16, resize)}><Icon size={15} /></button>)}
      <button type="button" onClick={() => {
        const root = panel.current;
        if (!root) return;
        const view = panelViewport();
        const { width, height } = root.getBoundingClientRect();
        const fullHeight = expanded(height);
        settle(fitPanel({ width, height: fullHeight, left: view.left + (view.width - width) / 2,
          top: view.top + (view.height - fullHeight) / 2 }, view));
        setOptions(false);
        setResize(false);
        grip.current?.focus();
      }}>Center</button>
      <button type="button" aria-label="Cancel adjustment" onClick={() => {
        settle(menuStart.current);
        setOptions(false);
        setResize(false);
        grip.current?.focus();
      }}>Cancel</button>
      <button type="button" aria-label="Reset position" title="Reset position" onClick={() => { reset(); grip.current?.focus(); }}><RotateCcw size={15} /></button>
    </span>}
  </span>;
}

/** Pointer handling is local to a frame. Only the capture owner can finish a gesture. */
function usePanelGestures(
  panel: React.RefObject<HTMLElement | null>, grip: React.RefObject<HTMLButtonElement | null>,
  drag: React.RefObject<Drag | null>, ignoreClick: React.RefObject<boolean>,
  maximize: () => void, expanded: (height: number) => number, end: (commit: boolean) => void,
) {
  const callbacks = useRef({ maximize, expanded, end });
  useLayoutEffect(() => { callbacks.current = { maximize, expanded, end }; });
  useLayoutEffect(() => {
    const root = panel.current;
    const control = grip.current;
    if (!root || !control) return;
    const title = control.closest(".window-heading");
    const titleTarget = (target: EventTarget | null) => target instanceof Element && title?.contains(target)
      && !target.closest("button, a, select, input, textarea, label, summary, [contenteditable], [role=button], .panel-adjust");
    const toggle = (event: MouseEvent) => {
      if (titleTarget(event.target)) callbacks.current.maximize();
    };
    const start = (event: PointerEvent) => {
      if (drag.current || !event.isPrimary || event.button !== 0 || root.hasAttribute("data-maximized")) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const border = target.closest<HTMLElement>("[data-resize-edge]");
      if (!border && !control.contains(target) && (!titleTarget(target)
        || (event.pointerType === "touch" && title?.querySelector(".panel-adjust")))) return;
      const edge = resizeEdges.find(value => value === border?.dataset.resizeEdge);
      const owner = border ?? (control.contains(target) ? control : title);
      if (!(owner instanceof HTMLElement)) return;
      event.stopPropagation();
      ignoreClick.current = false;
      event.preventDefault();
      owner.setPointerCapture(event.pointerId);
      control.focus({ preventScroll: true });
      control.setAttribute("data-dragging", "");
      const rect = root.getBoundingClientRect();
      drag.current = {
        pointer: event.pointerId, x: event.clientX, y: event.clientY, owner, edge,
        minimumHeight: Math.max(144, (title?.getBoundingClientRect().height ?? 0) + 88),
        start: { left: rect.left, top: rect.top, width: rect.width, height: callbacks.current.expanded(rect.height) },
      };
    };
    const move = (event: PointerEvent) => {
      const active = drag.current;
      if (!active || active.pointer !== event.pointerId) return;
      const dx = event.clientX - active.x, dy = event.clientY - active.y;
      if (!active.pending && Math.hypot(dx, dy) < 3) return;
      ignoreClick.current = true;
      const view = panelViewport();
      active.pending = active.edge
        ? resizePanel(active.start, active.edge, dx, dy, view, active.minimumHeight)
        : fitPanel({ ...active.start, left: active.start.left + dx, top: active.start.top + dy }, view, true);
      if (active.frame === undefined) active.frame = requestAnimationFrame(() => {
        active.frame = undefined;
        if (active.pending && drag.current === active) paint(root, active.pending);
      });
    };
    const finish = (event: PointerEvent) => {
      if (drag.current?.pointer === event.pointerId) callbacks.current.end(event.type === "pointerup");
    };
    const interrupt = () => { if (drag.current) callbacks.current.end(false); };
    root.addEventListener("dblclick", toggle);
    root.addEventListener("pointerdown", start);
    root.addEventListener("pointermove", move);
    root.addEventListener("pointerup", finish);
    root.addEventListener("pointercancel", finish);
    root.addEventListener("lostpointercapture", finish);
    window.addEventListener("blur", interrupt);
    return () => {
      root.removeEventListener("dblclick", toggle);
      root.removeEventListener("pointerdown", start);
      root.removeEventListener("pointermove", move);
      root.removeEventListener("pointerup", finish);
      root.removeEventListener("pointercancel", finish);
      root.removeEventListener("lostpointercapture", finish);
      window.removeEventListener("blur", interrupt);
    };
  }, [panel, grip, drag, ignoreClick]);
}
