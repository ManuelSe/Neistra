import * as Dialog from "@radix-ui/react-dialog";
import { WindowFrame, type WindowKind } from "./WindowFrame";
import { useRef, type ReactNode } from "react";

interface ModalProps {
  kind?: Extract<WindowKind, "configuration" | "prompt">;
  open: boolean;
  title: string;
  description?: string;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  returnFocus?: () => HTMLElement | null;
}

export function Modal({ kind = "configuration", open, title, description, onOpenChange, children, returnFocus }: ModalProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          aria-modal="true"
          {...(!description ? { "aria-describedby": undefined } : {})}
          ref={contentRef}
          className="dialog-content window-modal"
          onOpenAutoFocus={(event) => {
            returnFocusRef.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
            const expand = contentRef.current?.querySelector<HTMLButtonElement>(".window-heading button[aria-label='Expand window']");
            if (expand) { event.preventDefault(); expand.focus(); return; }
            const controls = contentRef.current?.querySelectorAll<HTMLElement>(
              'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
            );
            const firstWorkflowControl = Array.from(controls ?? []).find(
              (control) => !control.closest(".window-heading"),
            );
            if (!firstWorkflowControl) return;
            event.preventDefault();
            firstWorkflowControl.focus();
          }}
          onCloseAutoFocus={(event) => {
            const returnTarget = returnFocus?.() ?? returnFocusRef.current;
            if (!returnTarget?.isConnected) return;
            event.preventDefault();
            returnTarget.focus();
            returnFocusRef.current = null;
          }}
        >
          <WindowFrame name={title} kind={kind} title={<div>
            <Dialog.Title>{title}</Dialog.Title>
            {description ? <Dialog.Description>{description}</Dialog.Description> : null}
          </div>}>
            <div className="window-body">{children}</div>
          </WindowFrame>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
