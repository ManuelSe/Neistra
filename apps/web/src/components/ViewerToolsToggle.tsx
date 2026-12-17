import { PanelTopClose, PanelTopOpen } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useWorkspaceStore } from "../store/workspace";
import { IconButton } from "./IconButton";

export function ViewerToolsToggle() {
  const collapsed = useWorkspaceStore(state => state.viewerToolsCollapsed);
  const setCollapsed = useWorkspaceStore(state => state.setViewerToolsCollapsed);
  const button = useRef<HTMLButtonElement>(null);
  const restore = useRef<HTMLElement | null>(null);
  const toggled = useRef(false);
  const toggle = useCallback(() => {
    const current = document.activeElement;
    if (!collapsed) {
      restore.current = current instanceof HTMLElement && button.current?.closest(".viewer-header")?.contains(current)
        ? current : null;
    }
    toggled.current = true;
    setCollapsed(!collapsed);
  }, [collapsed, setCollapsed]);

  useLayoutEffect(() => {
    if (!toggled.current) return;
    toggled.current = false;
    const target = !collapsed && restore.current?.isConnected ? restore.current : button.current;
    target?.focus({ preventScroll: true });
    if (target !== document.activeElement) button.current?.focus({ preventScroll: true });
  }, [collapsed]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.metaKey || event.ctrlKey
        || !event.altKey || !event.shiftKey || event.key.toLowerCase() !== "v") return;
      const target = event.target instanceof Element ? event.target : document.activeElement;
      if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="slider"]')
        || document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"]')
        || button.current?.closest('[inert], [aria-hidden="true"]')) return;
      event.preventDefault();
      toggle();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  const label = collapsed ? "Restore viewer tools" : "Collapse viewer tools";
  const Icon = collapsed ? PanelTopOpen : PanelTopClose;
  return <IconButton ref={button} className="viewer-tools-toggle" label={label}
    aria-expanded={!collapsed} aria-keyshortcuts="Alt+Shift+V" tooltipClassName="viewer-toolbar-tooltip"
    tooltip={label + " (Alt+Shift+V)"} onClick={toggle}>
    <Icon size={17} aria-hidden="true" />
  </IconButton>;
}
