import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEntryDialogFocus, type EntryDialogFocusTicket } from "../entryFilters/entryDialogFocus";

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });
beforeEach(() => {
  // jsdom has no layout. Individual cases still exercise absent layout, actual
  // hidden/style/disabled ancestors, connectedness and real DOM focus changes.
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this: HTMLElement) {
    return (this.hasAttribute("data-no-layout") ? [] : [new DOMRect()]) as unknown as DOMRectList;
  });
});

function fixture() {
  document.body.innerHTML = `<section class="project-browser"><div data-entry-id="entry-a">
    <button class="entry-menu-trigger">Actions for entry</button></div>
    <label class="entry-filters-search">Search entry names<input></label></section>`;
  const origin = document.querySelector<HTMLButtonElement>(".entry-menu-trigger")!;
  const search = document.querySelector<HTMLInputElement>("input")!;
  let activeProjectId: string | null = "project-a";
  let cached: { id: string; revision: number; entries: { id: string }[] } | undefined = {
    id: "project-a", revision: 1, entries: [{ id: "entry-a" }],
  };
  let currentScope = true;
  const isCurrentScope = vi.fn(() => currentScope);
  const getCachedProject = vi.fn<(projectId: string) => typeof cached>(() => cached);
  const controller = createEntryDialogFocus({ getWorkspaceProjectId: () => activeProjectId, getCachedProject });
  const capture = (mode: "rename" | "delete" = "rename") => controller.capture({
    projectId: "project-a", entryId: "entry-a", mode, isCurrentScope,
  });
  const dialog = (ticket: EntryDialogFocusTicket) => {
    const node = document.createElement("section");
    node.setAttribute("role", "dialog");
    node.innerHTML = '<button>Close dialog</button><form><input aria-label="Name"></form>';
    document.body.append(node);
    controller.bindDialog(ticket, node.querySelector("form"));
    node.querySelector("input")!.focus();
    return node;
  };
  return { controller, capture, dialog, origin, search, isCurrentScope, getCachedProject,
    setProject: (value: string | null) => { activeProjectId = value; },
    setCache: (value: typeof cached) => { cached = value; },
    retire: () => { currentScope = false; } };
}

describe("entry dialog focus ownership", () => {
  it("captures immutable local identity and the original visit capability", () => {
    const f = fixture(), ticket = f.capture();
    expect(Object.isFrozen(ticket)).toBe(true);
    expect(ticket).toEqual({ id: 1, projectId: "project-a", entryId: "entry-a", mode: "rename", isCurrentScope: f.isCurrentScope });
    const next = f.capture("delete");
    expect(next.id).toBe(2);
    expect(next).not.toBe(ticket);
  });

  it("does not restore or consume an open/failed workflow, then recovers after explicit Cancel", () => {
    const f = fixture(), ticket = f.capture(), dialog = f.dialog(ticket);
    const input = dialog.querySelector("input")!;
    expect(f.controller.resolve(ticket)).toBe(input);
    expect(f.controller.resolve(ticket)).toBe(input);
    expect(input).toHaveFocus();
    expect(f.controller.close(ticket)).toBe(true);
    dialog.remove();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    expect(f.controller.resolve(ticket)).toBe(f.origin);
    expect(focus).not.toHaveBeenCalled();
    expect(document.body).toHaveFocus();
    expect(f.controller.close(ticket)).toBe(false);
    expect(f.controller.resolve(ticket)).toBe(document.body);
  });

  it.each(["rename", "delete"] as const)("returns the current origin after cancelling %s", mode => {
    const f = fixture(), ticket = f.capture(mode), dialog = f.dialog(ticket);
    expect(f.controller.close(ticket)).toBe(true);
    f.controller.bindDialog(ticket, null);
    dialog.remove();
    const target = f.controller.resolve(ticket);
    expect(target).toBe(f.origin);
    target.focus();
    expect(f.origin).toHaveFocus();
  });

  it("uses a same-visit refetch and replacement row after an accepted Rename without a revision guard", () => {
    const f = fixture(), ticket = f.capture(), dialog = f.dialog(ticket);
    f.setCache({ id: "project-a", revision: 7, entries: [{ id: "entry-a" }] });
    const replacement = f.origin.cloneNode(true) as HTMLButtonElement;
    replacement.textContent = "Actions for renamed entry";
    f.origin.replaceWith(replacement);
    f.controller.close(ticket);
    dialog.remove();
    expect(f.origin.isConnected).toBe(false);
    expect(f.controller.resolve(ticket)).toBe(replacement);
    expect(f.getCachedProject).toHaveBeenCalledWith("project-a");
  });

  it("uses current browser search after accepted Delete even if the old row has not rendered away", () => {
    const f = fixture(), ticket = f.capture("delete"), dialog = f.dialog(ticket);
    f.setCache({ id: "project-a", revision: 2, entries: [] });
    f.controller.close(ticket);
    dialog.remove();
    expect(f.origin.isConnected).toBe(true);
    expect(f.controller.resolve(ticket)).toBe(f.search);
  });

  it.each(["no-layout", "hidden", "display", "visibility", "disabled", "inert", "disconnected"])("falls back when the origin is %s", kind => {
    const f = fixture(), ticket = f.capture(), dialog = f.dialog(ticket);
    const row = f.origin.parentElement!;
    if (kind === "no-layout") f.origin.setAttribute("data-no-layout", "");
    if (kind === "hidden") row.hidden = true;
    if (kind === "display") row.style.display = "none";
    if (kind === "visibility") row.style.visibility = "hidden";
    if (kind === "disabled") f.origin.disabled = true;
    if (kind === "inert") row.setAttribute("inert", "");
    if (kind === "disconnected") row.remove();
    f.controller.close(ticket);
    dialog.remove();
    expect(f.controller.resolve(ticket)).toBe(f.search);
  });

  it("uses the current replacement search rather than a hidden duplicate browser", () => {
    const f = fixture(), ticket = f.capture(), dialog = f.dialog(ticket);
    f.origin.remove();
    f.search.closest<HTMLElement>(".project-browser")!.hidden = true;
    const current = document.createElement("section");
    current.className = "project-browser";
    current.innerHTML = '<label class="entry-filters-search"><input></label>';
    document.body.append(current);
    f.controller.close(ticket);
    dialog.remove();
    expect(f.controller.resolve(ticket)).toBe(current.querySelector("input"));
  });

  it.each(["missing", "disabled", "hidden", "disconnected"])("returns a body veto when origin and %s fallback are unavailable", kind => {
    const f = fixture(), ticket = f.capture(), dialog = f.dialog(ticket);
    f.origin.remove();
    if (kind === "missing" || kind === "disconnected") f.search.remove();
    if (kind === "disabled") f.search.disabled = true;
    if (kind === "hidden") f.search.hidden = true;
    f.controller.close(ticket);
    dialog.remove();
    expect(f.controller.resolve(ticket)).toBe(document.body);
    expect(f.controller.resolve(ticket)).toBeInstanceOf(HTMLElement);
  });

  it("rejects the original scope synchronously after A-to-B-to-A even though current IDs match again", () => {
    const f = fixture(), ticket = f.capture(), dialog = f.dialog(ticket);
    f.setProject("project-b");
    f.retire();
    f.setProject("project-a");
    expect(f.controller.close(ticket)).toBe(true);
    dialog.remove();
    const veto = f.controller.resolve(ticket);
    expect(veto).toBe(document.body);
    expect(veto).toBeInstanceOf(HTMLElement);
    expect(f.isCurrentScope).toHaveBeenCalledOnce();
    expect(f.getCachedProject).not.toHaveBeenCalled();
  });

  it.each(["different-project", "null-project", "missing-cache", "wrong-cache"])("vetoes restoration for %s", kind => {
    const f = fixture(), ticket = f.capture(), dialog = f.dialog(ticket);
    if (kind === "different-project") f.setProject("project-b");
    if (kind === "null-project") f.setProject(null);
    if (kind === "missing-cache") f.setCache(undefined);
    if (kind === "wrong-cache") f.setCache({ id: "project-b", revision: 1, entries: [{ id: "entry-a" }] });
    f.controller.close(ticket);
    dialog.remove();
    expect(f.controller.resolve(ticket)).toBe(document.body);
  });

  it("does not let an old completion close or consume the replacement dialog", () => {
    const f = fixture(), old = f.capture(), oldDialog = f.dialog(old);
    const next = f.capture("delete"), nextDialog = f.dialog(next);
    const active = nextDialog.querySelector("input")!;
    expect(f.controller.close(old)).toBe(false);
    expect(f.controller.resolve(old)).toBe(active);
    f.controller.bindDialog(old, oldDialog);
    expect(f.controller.resolve(next)).toBe(active);
    expect(f.controller.close(next)).toBe(true);
    oldDialog.remove();
    nextDialog.remove();
    expect(f.controller.resolve(next)).toBe(f.origin);
  });

  it("does not accept a reconstructed ticket even when all its values match", () => {
    const f = fixture(), ticket = f.capture(), dialog = f.dialog(ticket);
    expect(f.controller.close({ ...ticket })).toBe(false);
    expect(f.controller.close(ticket)).toBe(true);
    dialog.remove();
    expect(f.controller.resolve({ ...ticket })).toBe(document.body);
    expect(f.controller.resolve(ticket)).toBe(f.origin);
  });

  it("recognizes the matching dialog header through the form binding, retained after ref(null)", () => {
    const f = fixture(), ticket = f.capture(), dialog = f.dialog(ticket);
    const close = dialog.querySelector("button")!;
    close.focus();
    f.controller.bindDialog(ticket, null);
    f.controller.close(ticket);
    expect(f.controller.resolve(ticket)).toBe(f.origin);
    expect(close).toHaveFocus();
  });

  it.each(["control", "dialog", "same-row-control"])("preserves a newer meaningful %s and consumes the old recovery", kind => {
    const f = fixture(), ticket = f.capture(), oldDialog = f.dialog(ticket);
    const task = document.createElement("section");
    if (kind === "dialog") task.setAttribute("role", "dialog");
    task.innerHTML = '<input aria-label="Newer task">';
    if (kind === "same-row-control") f.origin.parentElement!.append(task);
    else document.body.append(task);
    const newer = task.querySelector("input")!;
    newer.focus();
    f.controller.close(ticket);
    expect(f.controller.resolve(ticket)).toBe(newer);
    expect(newer).toHaveFocus();
    oldDialog.remove();
    newer.blur();
    expect(f.controller.resolve(ticket)).toBe(document.body);
  });

  it("vetoes Modal's captured-element fallback for a retired instance with newer focus", () => {
    const f = fixture(), ticket = f.capture(), dialog = f.dialog(ticket);
    const newer = document.createElement("button");
    document.body.append(newer);
    newer.focus();
    f.retire();
    f.controller.close(ticket);
    dialog.remove();
    const resolved = f.controller.resolve(ticket);
    const modalTarget = resolved ?? f.origin;
    expect(resolved).toBeInstanceOf(HTMLElement);
    expect(modalTarget).toBe(newer);
    modalTarget.focus();
    expect(newer).toHaveFocus();
  });
});
