import { viewerReturnTarget } from "./workspaceToolFocus";
import * as Dialog from "@radix-ui/react-dialog";
import { PanelPlacement } from "./PanelPlacement";
import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { IconButton } from "./IconButton";

/** Non-modal workspace tool: outside interactions belong to the workspace. */
export function SelectionPalette({ open, onOpenChange, children, count, restoreFocus = true }: {
  open: boolean;
  count: number;
  restoreFocus?: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const content = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const anchor = useRef<Element | null>(null);
  const [anchorNode, setAnchorNode] = useState<Element | null>(null);
  const position = useCallback(() => {
    const panel = content.current;
    if (!panel) return;
    const box = anchor.current?.getBoundingClientRect();
    const modeling = anchor.current?.querySelector(".viewer-modeling")?.getBoundingClientRect();
    const toolbar = anchor.current?.querySelector(".viewer-toolbar")?.getBoundingClientRect();
    const beside = box && modeling && toolbar?.height && modeling.width
      && box.right - modeling.right >= panel.offsetWidth + 8;
    const left = beside ? box.right - panel.offsetWidth : Math.max(8, Math.min(box?.left ?? 10, window.innerWidth - 352));
    // Leave the lower row usable while preserving vertical space on short screens.
    const bottom = beside ? toolbar.bottom : box?.bottom ?? 50;
    const naturalHeight = panel.scrollHeight + 2 * panel.clientTop;
    const top = Math.max(8, bottom + 2, Math.min(bottom + 8, window.innerHeight - naturalHeight - 12));
    panel.style.setProperty("--palette-left", `${left}px`);
    panel.style.setProperty("--palette-top", `${top}px`);
  }, []);
  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", position);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(position);
    if (anchorNode) {
      observer?.observe(anchorNode);
      const modeling = anchorNode.querySelector(".viewer-modeling");
      if (modeling) observer?.observe(modeling);
      if (anchorNode.parentElement) observer?.observe(anchorNode.parentElement);
    }
    // Observe content changes without observing our own constrained panel height.
    for (const child of Array.from(content.current?.children ?? [])) observer?.observe(child);
    return () => { window.removeEventListener("resize", position); observer?.disconnect(); };
  }, [open, position, anchorNode]);
  return <Dialog.Root open={open} onOpenChange={onOpenChange} modal={false}>
    <Dialog.Portal><Dialog.Content aria-modal="false" ref={content} className="dialog-content selection-palette"
      aria-describedby={undefined}
      onInteractOutside={(event) => event.preventDefault()}
      onEscapeKeyDown={(event) => {
        if (!content.current?.contains(document.activeElement)) event.preventDefault();
      }}
      onOpenAutoFocus={(event) => {
        returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        anchor.current = returnFocus.current?.closest(".structure-viewer")?.querySelector(".viewer-header") ?? null;
        setAnchorNode(anchor.current);
        position();
        event.preventDefault();
        const first = content.current?.querySelector<HTMLElement>(
          '.selection-style-option:not(:disabled), .selection-style-dialog input:not(:disabled)',
        );
        (first ?? content.current)?.focus();
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        if (restoreFocus && returnFocus.current?.isConnected) {
          viewerReturnTarget(returnFocus.current)?.focus();
        }
      }}>
      <div className="dialog-heading">
        <div><Dialog.Title>Style selection</Dialog.Title>
          <span className="selection-style-summary">{count} {count === 1 ? "atom" : "atoms"}</span></div>
        <PanelPlacement name="Style selection" />
        <Dialog.Close asChild><IconButton label="Close dialog"><X size={18} /></IconButton></Dialog.Close>
      </div>
      {children}
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}
