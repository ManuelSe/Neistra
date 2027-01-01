const dialogSelector = '[role="dialog"], [role="alertdialog"]';
const workspaceToolSelector = '[data-workspace-tool][data-state="open"]';
const deferredEscapes = new WeakSet<KeyboardEvent>();

export function eventDialog(event: Event, panel: HTMLElement | null): Element | null {
  const target = event.target instanceof Element ? event.target : panel?.ownerDocument.activeElement;
  return target?.closest(dialogSelector) ?? null;
}

// The newest layer must prevent Radix's dismissal even when its peer owns the key.
export function deferWorkspaceToolEscape(event: KeyboardEvent, panel: Element | null) {
  if (!event.defaultPrevented && !event.isComposing && event.keyCode !== 229
    && !panel?.closest('[aria-hidden="true"], [inert]') && panel?.matches(workspaceToolSelector)) {
    deferredEscapes.add(event);
  }
  event.preventDefault();
}

export function ownsWorkspaceToolEscape(event: KeyboardEvent, panel: HTMLElement) {
  return event.key === "Escape" && !event.repeat && !event.isComposing && event.keyCode !== 229
    && (!event.defaultPrevented || deferredEscapes.has(event))
    && eventDialog(event, panel) === panel && panel.contains(panel.ownerDocument.activeElement)
    && !panel.closest('[aria-hidden="true"], [inert]') && panel.matches(workspaceToolSelector);
}

export function canUseWorkspaceToolCompanion(launcher: HTMLButtonElement) {
  const focusedDialog = launcher.ownerDocument.activeElement?.closest(dialogSelector);
  return launcher.isConnected && !launcher.closest('[aria-hidden="true"], [inert]')
    && (!focusedDialog || focusedDialog.getAttribute("aria-modal") === "false");
}

export function focusWorkspaceTool(document: Document, name: "selection" | "measurements") {
  const target = document.querySelector<HTMLElement>(`${workspaceToolSelector}[data-workspace-tool="${name}"]`);
  if (!target || target.closest('[aria-hidden="true"], [inert]')) return;
  raiseWorkspaceTool(target, target);
  target.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
}

export function setWorkspaceToolViewport(panel: HTMLElement, width: number) {
  // The two docked widths and their offsets meet at 760 CSS pixels.
  panel.toggleAttribute("data-workspace-tools-overlap", width < 760);
}

export function raiseWorkspaceTool(panel: HTMLElement, target: EventTarget) {
  if (!(target instanceof Element) || target.closest(dialogSelector) !== panel) return;
  for (const active of panel.ownerDocument.querySelectorAll(`${workspaceToolSelector}[data-workspace-tool-front]`)) {
    if (active !== panel) active.removeAttribute("data-workspace-tool-front");
  }
  panel.setAttribute("data-workspace-tool-front", "");
}

/** A transient launcher can disappear when its operation ends in a collapsed header. */
export function viewerReturnTarget(launcher: HTMLElement | null | undefined) {
  return launcher?.closest('.viewer-header[data-tools-collapsed="true"]')
    ?.querySelector<HTMLButtonElement>(".viewer-tools-toggle") ?? launcher;
}

/** Keep the viewer edge button reachable while either nonmodal tool is open. */
export function workspaceToolTop(panel: HTMLElement, left: number, width: number, top: number, height: number) {
  const toggle = panel.ownerDocument.querySelector(".viewer-tools-toggle")?.getBoundingClientRect();
  const clearance = toggle && toggle.right > left && toggle.left < left + width ? toggle.bottom - top + 6 : 0;
  return Math.min(Math.max(72, clearance), Math.max(8, height - 180));
}

/** A restored fold hides the normal autofocus target before Radix opens. */
export function focusFoldedWindow(event: Event) {
  const expand = event.target instanceof HTMLElement && event.target.matches("[data-folded]")
    ? event.target.querySelector<HTMLButtonElement>(".window-heading [data-expand-window]") : null;
  if (!expand) return false;
  event.preventDefault();
  expand.focus({ preventScroll: true });
  return true;
}
