import type { Entry, Project } from "../api/types";

export interface EntryDialogFocusTicket {
  readonly id: number;
  readonly projectId: string;
  readonly entryId: string;
  readonly mode: "rename" | "delete";
  readonly isCurrentScope: () => boolean;
}

type FocusProject = Pick<Project, "id"> & { readonly entries: readonly Pick<Entry, "id">[] };

interface FocusContext {
  readonly getWorkspaceProjectId: () => string | null;
  readonly getCachedProject: (projectId: string) => FocusProject | null | undefined;
}

interface DialogInstance {
  readonly ticket: EntryDialogFocusTicket;
  readonly origin: HTMLElement | null;
  dialog: HTMLElement | null;
  closed: boolean;
  consumed: boolean;
}

function eligible(element: HTMLElement): boolean {
  if (!element.isConnected || !element.getClientRects().length || element.matches(":disabled, [aria-disabled='true']")) return false;
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (node.hidden || node.hasAttribute("inert") || style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
  }
  return true;
}

function entryTrigger(entryId: string): HTMLElement | null {
  for (const row of document.querySelectorAll<HTMLElement>(".project-browser [data-entry-id]")) {
    if (row.dataset.entryId !== entryId) continue;
    const trigger = row.querySelector<HTMLElement>(".entry-menu-trigger");
    if (trigger && eligible(trigger)) return trigger;
  }
  return null;
}

function browserSearch(): HTMLElement | null {
  return Array.from(document.querySelectorAll<HTMLElement>(".project-browser .entry-filters-search input"))
    .find(eligible) ?? null;
}

function activeElement(): HTMLElement {
  return document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
}

/** Local presentation ownership for the shared entry Rename/Delete caller.
 * Resolve only supplies a target; the closing Modal owns the actual focus call.
 */
export function createEntryDialogFocus(context: FocusContext) {
  let sequence = 0;
  let latest: DialogInstance | null = null;

  return {
    capture(input: Omit<EntryDialogFocusTicket, "id">): EntryDialogFocusTicket {
      const ticket = Object.freeze({ ...input, id: ++sequence });
      latest = { ticket, origin: entryTrigger(ticket.entryId), dialog: null, closed: false, consumed: false };
      return ticket;
    },

    bindDialog(ticket: EntryDialogFocusTicket, element: HTMLElement | null): void {
      if (latest?.ticket !== ticket || !element || latest.consumed) return;
      // A form ref also identifies its header Close button. Keep the bounded
      // ancestor reference through ref(null), unmount and close autofocus.
      latest.dialog = element.closest<HTMLElement>('[role="dialog"]') ?? element;
    },

    close(ticket: EntryDialogFocusTicket): boolean {
      if (latest?.ticket !== ticket || latest.closed || latest.consumed) return false;
      latest.closed = true;
      return true;
    },

    resolve(ticket: EntryDialogFocusTicket): HTMLElement {
      const active = activeElement();
      if (latest?.ticket !== ticket || !latest.closed || latest.consumed) return active;
      const instance = latest;
      instance.consumed = true;
      if (!ticket.isCurrentScope() || context.getWorkspaceProjectId() !== ticket.projectId) return active;
      const project = context.getCachedProject(ticket.projectId);
      if (project?.id !== ticket.projectId) return active;
      const target = project.entries.some(entry => entry.id === ticket.entryId) ? entryTrigger(ticket.entryId) : null;
      // A later task/control keeps its focus. Only the matching closing dialog,
      // original/current launcher or body may hand focus back to this workflow.
      if (active !== document.body && active !== instance.origin && active !== target && !instance.dialog?.contains(active)) return active;
      // Always return an element: null would let Modal fall back to a captured
      // element that this instance's currentness checks have just rejected.
      return target ?? browserSearch() ?? active;
    },
  };
}
