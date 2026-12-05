import * as Tooltip from "@radix-ui/react-tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Entry, Project, Selection } from "../api/types";
import { molecularApi } from "../api/client";
import type { IconButton } from "../components/IconButton";
import type * as IconButtonModule from "../components/IconButton";
import { captureGroupScope, type GroupScope } from "../groups/membership";
import { canonicalSelection } from "../selection/selection";
import { useNavigationStore } from "../store/navigation";
import { useWorkspaceStore } from "../store/workspace";
import { molecularProject } from "./molecular-fixtures";
import { ProjectBrowser } from "./project-browser-presenter";

type Click = ComponentProps<typeof IconButton>["onClick"];
const observed = vi.hoisted(() => ({ clicks: new Map<string, Click>() }));
vi.mock("../components/IconButton", async importOriginal => {
  const actual = await importOriginal<typeof IconButtonModule>();
  return { IconButton: (props: ComponentProps<typeof IconButton>) => {
    observed.clicks.set(props.label, props.onClick);
    return <actual.IconButton {...props} />;
  } };
});

const clients: QueryClient[] = [];
beforeEach(() => {
  observed.clicks.clear();
  useWorkspaceStore.getState().setActiveProjectId("project-1");
  useNavigationStore.getState().setProject(null);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute("data-panel-resize-handle-id") ? new DOMRect(1000, 1000, 6, 100) : new DOMRect(0, 0, 320, 800);
  });
  vi.spyOn(molecularApi, "structure").mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  cleanup(); clients.splice(0).forEach(client => client.clear()); vi.restoreAllMocks();
  useWorkspaceStore.getState().setActiveProjectId(null); useNavigationStore.getState().setProject(null);
});
function actions() {
  return { onRename: vi.fn<(entry: Entry) => void>(), onDuplicate: vi.fn<(entry: Entry) => void>(),
    onVisibility: vi.fn<(entry: Entry) => void>(), onLock: vi.fn<(entry: Entry) => void>(),
    onIsolate: vi.fn<(entry: Entry) => void>(), onGroup: vi.fn<(entry: Entry, scope: GroupScope) => void>(),
    onDelete: vi.fn<(entry: Entry) => void>(), onExport: vi.fn<(entry: Entry) => void>() };
}
function mount(initial: ComponentProps<typeof ProjectBrowser>, held?: Click) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }); clients.push(client);
  const tree = (props: ComponentProps<typeof ProjectBrowser>, old = held) => <QueryClientProvider client={client}>
    <Tooltip.Provider><ProjectBrowser {...props} />{old ? <button onClick={old}>Invoke retained row action</button> : null}</Tooltip.Provider>
  </QueryClientProvider>;
  const view = render(tree(initial));
  return { ...view, replace: async (props: ComponentProps<typeof ProjectBrowser>, old = held) => {
    await act(async () => { view.rerender(tree(props, old)); await Promise.resolve(); });
  } };
}
function row(id: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`.entry-row[data-entry-id="${id}"]`);
  if (!found) throw new Error(`Expected mounted entry ${id}`);
  return found;
}
async function groupAction(name = "Receptor") {
  const launcher = screen.getByRole("button", { name: `Actions for ${name}` });
  await act(async () => { launcher.focus(); fireEvent.keyDown(launcher, { key: "Enter" }); await Promise.resolve(); });
  await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name: "Add to new group" })); await Promise.resolve(); });
  await waitFor(() => expect(launcher).toHaveFocus());
}

const bothSelected = (): Selection => canonicalSelection([
  { structure_id: "protein", atom_id: 1 }, { structure_id: "ligand", atom_id: 1 },
]);

describe("memoized browser row authority", () => {
  it("uses replacement callbacks while a retained real IconButton handler keeps its original callback and entry", async () => {
    const project = molecularProject(), callbacks = actions(), first = callbacks.onVisibility;
    const initial = { project, ...callbacks }, view = mount(initial);
    const originalButton = screen.getByRole("button", { name: "Hide Receptor" });
    const retained = observed.clicks.get("Hide Receptor"); expect(retained).toBeTypeOf("function");
    const replacement = vi.fn<(entry: Entry) => void>();
    await view.replace({ ...initial, onVisibility: replacement }, retained);
    expect(screen.getByRole("button", { name: "Hide Receptor" })).toBe(originalButton);
    fireEvent.click(originalButton);
    expect(replacement).toHaveBeenCalledExactlyOnceWith(project.entries[0]); expect(first).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Invoke retained row action" }));
    expect(first).toHaveBeenCalledExactlyOnceWith(project.entries[0]); expect(replacement).toHaveBeenCalledTimes(1);
    const changed: Project = { ...project, revision: project.revision + 1,
      entries: [{ ...project.entries[0], current_artifact_id: "replacement-source", visible: false }, project.entries[1]] };
    await view.replace({ ...initial, project: changed, onVisibility: replacement }, retained);
    fireEvent.click(screen.getByRole("button", { name: "Show Receptor" }));
    expect(replacement).toHaveBeenLastCalledWith(changed.entries[0]);
    fireEvent.click(screen.getByRole("button", { name: "Invoke retained row action" }));
    expect(first).toHaveBeenLastCalledWith(project.entries[0]);
    expect(first.mock.calls[1][0]).toBe(project.entries[0]);
    expect(first.mock.calls[1][0].current_artifact_id).not.toBe("replacement-source");
  });

  it("captures legacy-equivalent hidden-member scopes and isolates each clone across revision, source and project changes", async () => {
    const project = molecularProject(), selection = bothSelected(), canonical = structuredClone(selection), callbacks = actions();
    const initial = { project, selection, selectedEntryIds: new Set(["protein", "ligand"]), ...callbacks };
    const view = mount(initial);
    await userEvent.type(screen.getByRole("searchbox", { name: "Search entry names" }), "Receptor");
    expect(document.querySelectorAll(".entry-row")).toHaveLength(1);
    const expected = captureGroupScope(project, selection, "protein", new Set(["protein"]));
    await groupAction();
    const corrupted = callbacks.onGroup.mock.calls[0][1];
    expect(corrupted).toEqual(expected); expect(corrupted.selection).not.toBe(selection);
    expect(corrupted.selection.atoms[0]).not.toBe(selection.atoms[0]);
    corrupted.entryIds.push("injected"); corrupted.selection.atoms[0].atom_id = 999; corrupted.selection.atoms.push({ structure_id: "injected", atom_id: 99 });
    expect(selection).toEqual(canonical);
    await groupAction();
    const retained = callbacks.onGroup.mock.calls[1][1];
    expect(retained).toEqual(expected); expect(retained).not.toBe(corrupted);
    expect(retained.selection).not.toBe(corrupted.selection);
    const replacement = vi.fn<(entry: Entry, scope: GroupScope) => void>(), changed: Project = { ...project, revision: project.revision + 1,
      entries: [{ ...project.entries[0], current_artifact_id: "replacement-source" }, project.entries[1]] };
    await view.replace({ ...initial, project: changed, onGroup: replacement });
    await groupAction();
    expect(replacement).toHaveBeenCalledExactlyOnceWith(changed.entries[0],
      captureGroupScope(changed, selection, "protein", new Set(["protein"])));
    expect(retained).toEqual(expected);
    expect(callbacks.onGroup).toHaveBeenCalledTimes(2);
    const other = { ...changed, id: "other-project", revision: changed.revision + 1 };
    await act(async () => { useWorkspaceStore.getState().setActiveProjectId(other.id); await Promise.resolve(); });
    await view.replace({ ...initial, project: other, onGroup: replacement });
    await groupAction();
    expect(replacement).toHaveBeenLastCalledWith(other.entries[0],
      captureGroupScope(other, selection, "protein", new Set(["protein", "ligand"])));
    expect(retained).toEqual(expected); expect(selection).toEqual(canonical);
  });

  it("renders current visibility, locks, warnings, busy state, selection and inspection", async () => {
    const project = molecularProject(), callbacks = actions(), move = vi.fn();
    const initial = { project, ...callbacks, onMoveMembership: move }, view = mount(initial);
    expect(row("protein")).not.toHaveAttribute("data-inspected");
    expect(within(row("protein")).getByRole("button", { name: "Hide Receptor" })).toBeVisible();
    expect(row("protein").querySelector(".entry-drag-handle")).toHaveAttribute("draggable", "true");
    const changedEntry: Entry = { ...project.entries[0], visible: false, locked: true,
      warnings: [{ code: "retained_warning", message: "Check current source", severity: "warning", operation: "parse", field: null, blocking: false }] };
    const changed = { ...project, entries: [changedEntry, project.entries[1]] };
    await view.replace({ ...initial, project: changed, busy: true, selection: bothSelected(), selectedEntryIds: new Set(["protein", "ligand"]) });
    expect(row("protein")).toHaveClass("entry-hidden", "selected");
    expect(within(row("protein")).getByRole("button", { name: "Show Receptor" })).toBeVisible();
    expect(within(row("protein")).getByRole("button", { name: "Unlock Receptor" })).toBeVisible();
    expect(within(row("protein")).getByText("1 warnings; open Details for messages")).toBeInTheDocument();
    expect(row("protein").querySelector(".entry-drag-handle")).toHaveAttribute("draggable", "false");
    fireEvent.click(screen.getByRole("button", { name: "Unlock Receptor" }));
    expect(callbacks.onLock).toHaveBeenCalledExactlyOnceWith(changedEntry);
    await userEvent.click(screen.getByRole("button", { name: "Actions for Receptor" }));
    expect(screen.getByRole("menuitem", { name: "Add to new group" })).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("{Escape}");
    await act(async () => { useNavigationStore.getState().inspect(project.id, "protein"); await Promise.resolve(); });
    expect(row("protein")).toHaveAttribute("data-inspected", "true");
    await act(async () => { useNavigationStore.getState().inspect(project.id, "ligand"); await Promise.resolve(); });
    expect(row("protein")).not.toHaveAttribute("data-inspected");
    expect(row("ligand")).toHaveAttribute("data-inspected", "true");
    await view.replace(initial);
    expect(row("protein")).not.toHaveClass("entry-hidden", "selected");
    expect(screen.getByRole("button", { name: "Hide Receptor" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Lock Receptor" })).toBeVisible();
    expect(within(row("protein")).queryByText("1 warnings; open Details for messages")).toBeNull();
  });

  it("keeps actual drag targets marker-only, consumes once and cancels revised, escaped and ended drags", async () => {
    const project = molecularProject(), move = vi.fn(), initial = { project, ...actions(), onMoveMembership: move };
    const view = mount(initial);
    const target = document.querySelector<HTMLElement>('[data-group-id="group-1"]')!;
    const transfer = { effectAllowed: "none", dropEffect: "none", setData: vi.fn(), getData: vi.fn(() => '["forged"]') };
    fireEvent.drop(target, { dataTransfer: transfer }); expect(move).not.toHaveBeenCalled();
    const handle = () => row("ligand").querySelector<HTMLElement>(".entry-drag-handle")!;
    fireEvent.dragStart(handle(), { dataTransfer: transfer });
    expect(transfer.setData).toHaveBeenCalledExactlyOnceWith("text/plain", "Neistra structure group membership");
    fireEvent.drop(target, { dataTransfer: transfer });
    expect(move).toHaveBeenCalledExactlyOnceWith(captureGroupScope(project, canonicalSelection([]), "ligand", new Set(["protein", "ligand"])), "group-1");
    fireEvent.drop(target, { dataTransfer: transfer }); expect(move).toHaveBeenCalledTimes(1);
    fireEvent.dragStart(handle(), { dataTransfer: transfer });
    fireEvent.keyDown(window, { key: "Escape" }); fireEvent.drop(target, { dataTransfer: transfer });
    expect(move).toHaveBeenCalledTimes(1);
    fireEvent.dragStart(handle(), { dataTransfer: transfer }); fireEvent.dragEnd(handle());
    fireEvent.drop(target, { dataTransfer: transfer }); expect(move).toHaveBeenCalledTimes(1);
    fireEvent.dragStart(handle(), { dataTransfer: transfer });
    await view.replace({ ...initial, project: { ...project, revision: project.revision + 1 } });
    fireEvent.drop(target, { dataTransfer: transfer }); expect(move).toHaveBeenCalledTimes(1);
    expect(transfer.getData).not.toHaveBeenCalled();
  });
});
