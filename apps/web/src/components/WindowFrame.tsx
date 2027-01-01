import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { PanelPlacement } from "./PanelPlacement";
import { resizeEdges } from "./workspacePanel";
import "./window-frame.css";

export type WindowKind = "tool" | "information" | "configuration" | "prompt" | "dock";

/** A restored fold hides the normal autofocus target before Radix opens. */
export function focusFoldedWindow(event: Event) {
  const expand = event.target instanceof HTMLElement && event.target.matches("[data-folded]")
    ? event.target.querySelector<HTMLButtonElement>(".window-heading [data-expand-window]") : null;
  if (!expand) return false;
  event.preventDefault();
  expand.focus({ preventScroll: true });
  return true;
}

interface WindowFrameProps {
  name: string;
  kind: WindowKind;
  title: ReactNode;
  headingClass?: string;
  actions?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  closeLabel?: string | null;
  headingProps?: Pick<React.HTMLAttributes<HTMLDivElement>, "onBlur" | "onKeyDown">;
  suspended?: boolean;
  compact?: boolean;
  onFoldChange?: (folded: boolean) => void;
  allowGroupClose?: boolean;
  onClose?: () => void;
  closeDisabled?: boolean;
  collapse?: ReactNode;
}

/** The host retains its portal and dialog semantics. Keep bodies mounted through layout changes. */
export function WindowFrame({
  name, kind, title, headingClass = "dialog-heading", actions, children, footer,
  closeLabel = "Close dialog", onClose, closeDisabled, collapse, headingProps, suspended, compact, onFoldChange, allowGroupClose,
}: WindowFrameProps) {
  const close = closeLabel && <button type="button" aria-label={closeLabel} title={closeLabel}
    className="window-close" disabled={closeDisabled} onClick={onClose}>
    <X size={17} aria-hidden="true" />
  </button>;
  return <>
    {!suspended && <div {...headingProps} className={`window-heading ${headingClass}`} data-window-kind={kind}>
      {title}
      {actions}
      {kind !== "dock" && <PanelPlacement key={name} name={name} collapsible={!collapse && kind !== "prompt"}
        kind={kind} compact={compact} collapse={collapse} onFoldChange={onFoldChange}
        allowGroupClose={allowGroupClose} endAction={!close || onClose ? close : <Dialog.Close asChild>{close}</Dialog.Close>} />}
    </div>}
    {children}
    {footer}
    {!suspended && kind !== "prompt" && kind !== "dock" && resizeEdges.map(edge =>
      <span key={edge} aria-hidden="true" className="window-edge" data-resize-edge={edge} />)}
  </>;
}

/** Docks retain their own splitters, tab order and collapse commands. */
export function DockHeading({ className, ...props }: React.ComponentPropsWithRef<"div">) {
  return <div {...props} className={`window-dock-heading ${className ?? ""}`} data-window-kind="dock" />;
}
