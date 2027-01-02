import * as Tooltip from "@radix-ui/react-tooltip";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { SurfaceManager } from "../components/SurfaceManager";
import { molecularEntry, surfaceObject } from "./molecular-fixtures";
import { createSurfaceManagerSession } from "../surfaces/surfaceManagerSession";

afterEach(cleanup);
function fixture() {
  const entry = molecularEntry("protein", "Receptor", "protein");
  entry.viewer_settings.surface_objects = [surfaceObject("first", { kind: "entry" }), surfaceObject("second", {
    kind: "pocket", profile: "pocket-v1", radius: 5, seed_atom_references: [{ structure_id: "protein", atom_id: 1 }],
  })];
  const props: ComponentProps<typeof SurfaceManager> = { projectId: "project", session: createSurfaceManagerSession("project"), open: true, onOpenChange: vi.fn(), entries: [entry], active: null,
    onActivate: vi.fn(), busy: false, autoFocus: true, statuses: [], onCancel: vi.fn(), onRetry: vi.fn(),
    actions: { create: vi.fn().mockResolvedValue([]), update: vi.fn().mockResolvedValue(undefined), remove: vi.fn().mockResolvedValue(undefined) } };
  return { entry, props };
}
const panel = (props: ComponentProps<typeof SurfaceManager>) => <Tooltip.Provider><SurfaceManager {...props} /></Tooltip.Provider>;

it("toggles an active row off by pointer or keyboard without hiding or mutating it", async () => {
  const { props, entry } = fixture(), user = userEvent.setup();
  props.active = { entryId: entry.id, surfaceId: "first" };
  const view = render(panel(props));
  const row = screen.getByRole("button", { name: /entry surface Whole entry/ });
  expect(row).toHaveAttribute("aria-pressed", "true");
  await user.click(row);
  expect(props.onActivate).toHaveBeenLastCalledWith(null);
  expect(row).toHaveFocus();
  view.rerender(panel({ ...props, active: null }));
  expect(row).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByText(/Select a surface to edit its appearance/)).toBeVisible();
  await user.keyboard("{Enter}");
  expect(props.onActivate).toHaveBeenLastCalledWith(props.active);
  view.rerender(panel(props));
  await user.keyboard(" ");
  expect(props.onActivate).toHaveBeenLastCalledWith(null);
  expect(entry.viewer_settings.surface_objects[0].visible).toBe(true);
  expect(props.actions.update).not.toHaveBeenCalled();
  expect(props.actions.remove).not.toHaveBeenCalled();
});

it("returns from creation to the chosen row rather than toggling a visually inactive row off", async () => {
  const { props, entry } = fixture(), user = userEvent.setup();
  props.active = { entryId: entry.id, surfaceId: "first" };
  render(panel(props));
  await user.click(screen.getByRole("button", { name: "Create surface" }));
  const row = screen.getByRole("button", { name: /entry surface Whole entry/ });
  expect(row).toHaveAttribute("aria-pressed", "false");
  await user.click(row);
  expect(props.onActivate).toHaveBeenLastCalledWith(props.active);
  expect(row).toHaveAttribute("aria-pressed", "true");
});

it("activates one object without issuing a project mutation, and changes only the requested visibility", async () => {
  const { props } = fixture();
  render(panel(props)); const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /entry surface Whole entry/ }));
  expect(props.onActivate).toHaveBeenCalledWith({ entryId: "protein", surfaceId: "first" });
  expect(props.actions.update).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Hide surface pocket surface" }));
  expect(props.actions.update).toHaveBeenCalledWith("protein", "second", { visible: false });
  expect(props.actions.remove).not.toHaveBeenCalled();
});

it("removes an unavailable saved pocket without requiring selection or protein eligibility", async () => {
  const { props } = fixture();
  props.statuses = [{ entryId: "protein", surfaceId: "second", channel: "pocket", label: "Pocket", state: "fallback", message: "No protein context is available." }];
  render(panel(props)); const user = userEvent.setup();
  expect(screen.getByText("No protein context is available.")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Remove surface pocket surface" }));
  expect(props.actions.remove).toHaveBeenCalledWith("protein", "second");
});

it("renames the active object and reflects external undo rather than keeping a stale draft", async () => {
  const { props, entry } = fixture(); props.active = { entryId: "protein", surfaceId: "first" };
  const view = render(panel(props)); const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Rename surface entry surface" }));
  const input = screen.getByRole("textbox", { name: "Surface name" });
  await user.clear(input); await user.type(input, "Binding site");
  await user.click(screen.getByRole("button", { name: "Save name" }));
  expect(props.actions.update).toHaveBeenCalledWith("protein", "first", { name: "Binding site" });
  const changed = structuredClone(entry); changed.viewer_settings.surface_objects[0].name = "From undo";
  view.rerender(panel({ ...props, entries: [changed] }));
  await user.click(screen.getByRole("button", { name: "Rename surface From undo" }));
  expect(screen.getByRole("textbox", { name: "Surface name" })).toHaveValue("From undo");
});

it("keeps errors named to the affected object and prevents overlapping operations", async () => {
  const { props } = fixture();
  let reject!: (error: Error) => void;
  props.actions.update = vi.fn(() => new Promise<void>((_, fail) => { reject = fail; }));
  render(panel(props)); const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Hide surface entry surface" }));
  expect(screen.getByRole("button", { name: "Remove surface pocket surface" })).toHaveAttribute("aria-disabled", "true");
  reject(new Error("Revision conflict. Reload."));
  expect(await screen.findByRole("alert")).toHaveTextContent("entry surface: Revision conflict. Reload.");
  await waitFor(() => expect(screen.getByRole("button", { name: "Remove surface pocket surface" })).toHaveAttribute("aria-disabled", "false"));
});

it("suspends excluded parent controls and preserves requested visibility across reinclusion", async () => {
  const { props, entry } = fixture(); entry.visible = false;
  props.statuses = [{ entryId: "protein", surfaceId: "second", channel: "pocket", label: "Pocket", state: "rendering", message: "Calculating" }];
  const view = render(panel(props)); const user = userEvent.setup();
  expect(screen.queryByRole("button", { name: "Hide surface pocket surface" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Cancel calculation" })).toBeNull();
  view.rerender(panel({ ...props, entries: [{ ...entry, visible: true }] }));
  expect(screen.getByRole("button", { name: "Hide surface pocket surface" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Cancel calculation" }));
  expect(props.onCancel).toHaveBeenCalledWith("protein", entry.viewer_settings.surface_objects[1]);
});

it("opens the shared chooser without an atom selection and activates only the exact first created identity", async () => {
  const { props } = fixture(), user = userEvent.setup();
  const identities = [{ entryId: "protein", surfaceId: "created-a" }, { entryId: "protein", surfaceId: "created-b" }];
  props.actions.create = vi.fn().mockResolvedValue(identities);
  render(panel(props));
  await user.click(screen.getByRole("button", { name: "Create surface" }));
  await user.click(screen.getByRole("button", { name: "Whole entry" }));
  await user.click(screen.getByRole("button", { name: "Create entry surface" }));
  expect(props.onActivate).toHaveBeenCalledExactlyOnceWith(identities[0]);
  expect(await screen.findByText("2 surfaces created.")).toBeVisible();
  expect(props.actions.update).not.toHaveBeenCalled();
});

it("keeps the object list separate from details and retains unapplied sources across closing and reopening", async () => {
  const { props, entry } = fixture(), user = userEvent.setup();
  entry.viewer_settings.surface_objects[0] = surfaceObject("first", { kind: "fragment", profile: "molecular-v1", atom_ids: [1] });
  props.active = { entryId: entry.id, surfaceId: "first" }; props.selection = [{ structure_id: entry.id, atom_id: 2 }];
  const view = render(panel(props));
  await user.click(screen.getByText("Source", { exact: true }));
  await user.click(screen.getByRole("button", { name: "Capture fragment from selection" }));
  expect(screen.getByRole("button", { name: /fragment surface Captured fragment · unapplied/ })).toBeVisible();
  expect(screen.getByRole("button", { name: "Apply source" }).closest(".surface-object-list")).toBeNull();
  await user.click(screen.getByRole("button", { name: /fragment surface Captured fragment · unapplied/ }));
  expect(props.onActivate).toHaveBeenLastCalledWith(null);
  view.rerender(panel({ ...props, active: null }));
  expect(screen.getByText(/Select a surface to edit its appearance/)).toBeVisible();
  view.rerender(panel(props));
  expect(screen.getByRole("button", { name: "Apply source" })).toBeVisible();
  view.rerender(panel({ ...props, open: false }));
  view.rerender(panel({ ...props, selection: [{ structure_id: entry.id, atom_id: 3 }] }));
  await user.click(screen.getByRole("button", { name: "Apply source" }));
  expect(props.actions.update).toHaveBeenCalledWith(entry.id, "first", { source: { kind: "fragment", profile: "molecular-v1", atom_ids: [2] } });
});

it("retires an unfinished appearance preview on deselection without publishing", () => {
  const { props } = fixture();
  props.active = { entryId: "protein", surfaceId: "first" };
  props.onPreviewAppearance = vi.fn();
  const view = render(panel(props));
  fireEvent.change(screen.getByLabelText("Surface opacity"), { target: { value: "0.7" } });
  expect(Object.values(props.session.getSnapshot().previews)[0]?.phase).toBe("gesture");
  view.rerender(panel({ ...props, active: null }));
  expect(props.session.getSnapshot().previews).toEqual({});
  expect(props.onPreviewAppearance).toHaveBeenLastCalledWith(props.active, null);
  expect(props.actions.update).not.toHaveBeenCalled();
});

it.each([false, true])("keeps a submitted appearance outcome after deselection (failure=%s)", async failure => {
  const { props } = fixture();
  props.active = { entryId: "protein", surfaceId: "first" };
  let resolve!: () => void, reject!: (error: Error) => void;
  props.actions.update = vi.fn(() => new Promise<void>((yes, no) => { resolve = yes; reject = no; }));
  const view = render(panel(props));
  const input = screen.getByLabelText("Surface opacity");
  fireEvent.change(input, { target: { value: "0.7" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(Object.values(props.session.getSnapshot().previews)[0]?.phase).toBe("saving");
  view.rerender(panel({ ...props, active: null }));
  expect(Object.values(props.session.getSnapshot().previews)[0]?.phase).toBe("saving");
  await act(async () => { if (failure) reject(new Error("Offline")); else resolve(); await Promise.resolve(); });
  expect(screen.getByText(/Select a surface to edit its appearance/)).toBeVisible();
  expect(props.onActivate).not.toHaveBeenCalled();
  expect(props.actions.update).toHaveBeenCalledTimes(1);
  if (failure) expect(Object.values(props.session.getSnapshot().previews)[0]?.phase).toBe("uncertain");
});

it("never activates a late created object after the manager has been retired", async () => {
  const { props } = fixture(), user = userEvent.setup();
  props.creationRequest = { id: "entry", kind: "entry", entryId: "protein", selection: [] };
  let finish!: (value: { entryId: string; surfaceId: string }[]) => void;
  props.actions.create = vi.fn(() => new Promise<{ entryId: string; surfaceId: string }[]>(resolve => { finish = resolve; }));
  const view = render(panel(props));
  await user.click(screen.getByRole("button", { name: "Create entry surface" }));
  view.unmount();
  await act(async () => { finish([{ entryId: "protein", surfaceId: "late" }]); await Promise.resolve(); });
  expect(props.onActivate).not.toHaveBeenCalled();
});

it("refreshes an unconfirmed creation without guessing identities or replaying the command", async () => {
  const { props } = fixture(), user = userEvent.setup();
  props.creationRequest = { id: "entry", kind: "entry", entryId: "protein", selection: [] };
  props.actions.create = vi.fn().mockRejectedValue(new Error("Interrupted"));
  props.actions.refresh = vi.fn().mockResolvedValue(props.entries);
  render(panel(props));
  await user.click(screen.getByRole("button", { name: "Create entry surface" }));
  await waitFor(() => expect(props.actions.refresh).toHaveBeenCalledOnce());
  expect(props.actions.create).toHaveBeenCalledOnce();
  expect(props.onActivate).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Create entry surface" })).toHaveAttribute("aria-disabled", "true");
  expect(screen.getAllByText(/Inspect saved surfaces before creating again/).length).toBeGreaterThan(0);
});

it("recovers an uncertain appearance through Check again and allows a new independent gesture", async () => {
  const { props, entry } = fixture(), user = userEvent.setup();
  props.active = { entryId: entry.id, surfaceId: "first" };
  props.actions.update = vi.fn().mockRejectedValueOnce(new Error("Interrupted")).mockResolvedValue(undefined);
  const view = render(panel(props));
  props.actions.refresh = vi.fn().mockRejectedValueOnce(new Error("Offline")).mockImplementation(() => {
    const next = structuredClone(entry); next.viewer_settings.surface_objects[0].appearance.opacity = 0.55;
    view.rerender(panel({ ...props, entries: [next] })); return Promise.resolve([next]);
  });
  view.rerender(panel(props));
  const input = screen.getByLabelText("Surface opacity");
  fireEvent.change(input, { target: { value: "0.2" } }); fireEvent.keyDown(input, { key: "Enter" });
  await screen.findByRole("button", { name: "Check again" });
  expect(input).toHaveAttribute("readonly");
  await user.click(screen.getByRole("button", { name: "Check again" }));
  await waitFor(() => expect(input).not.toHaveAttribute("readonly"));
  expect(input).toHaveValue(0.55);
  fireEvent.keyDown(input, { key: "6" }); fireEvent.change(input, { target: { value: "0.65" } }); fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(props.actions.update).toHaveBeenCalledTimes(2));
  expect(props.actions.refresh).toHaveBeenCalledTimes(2);
});

it("lets the first Escape cancel an appearance gesture before the dialog capture handler can dismiss it", async () => {
  const { props } = fixture(), user = userEvent.setup();
  props.active = { entryId: "protein", surfaceId: "first" };
  render(<><button type="button">Outside surface controls</button>{panel(props)}</>);
  const input = screen.getByLabelText("Surface opacity");
  act(() => input.focus());
  fireEvent.change(input, { target: { value: "0.7" } });
  expect(Object.values(props.session.getSnapshot().previews)[0]?.phase).toBe("gesture");
  await user.keyboard("{Escape}");
  expect(props.onOpenChange).not.toHaveBeenCalled();
  expect(props.session.getSnapshot().previews).toEqual({});
  expect(input).toHaveValue(0.45);
  expect(props.actions.update).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  expect(props.onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  vi.mocked(props.onOpenChange).mockClear();
  await user.click(screen.getByRole("button", { name: "Outside surface controls" }));
  await user.keyboard("{Escape}");
  expect(props.onOpenChange).not.toHaveBeenCalled();
});

it("offers explicit frame refresh for a paused surface without changing its saved definition", async () => {
  const { props, entry } = fixture();
  props.statuses = [{ entryId: entry.id, surfaceId: "first", channel: "entry", label: "Surface",
    state: "paused", message: "Hidden until refreshed on a displayed frame." }];
  render(panel(props));
  await userEvent.click(screen.getByRole("button", { name: "Pause and refresh surface" }));
  expect(props.onRetry).toHaveBeenCalledWith(entry.id, entry.viewer_settings.surface_objects[0]);
  expect(props.actions.update).not.toHaveBeenCalled();
});

it("keeps an appearance preview through placement, then lets Escape cancel or Enter save it", async () => {
  const { props } = fixture(), user = userEvent.setup();
  props.active = { entryId: "protein", surfaceId: "first" };
  render(panel(props));
  const input = screen.getByLabelText("Surface opacity");
  const grip = screen.getByRole("button", { name: "Move Surfaces" });
  act(() => input.focus());
  fireEvent.change(input, { target: { value: "0.7" } });
  const preview = props.session.getSnapshot().previews;
  act(() => grip.focus());
  await user.keyboard("{ArrowLeft}{Shift>}{ArrowRight}{/Shift}{Home}");
  expect(props.session.getSnapshot().previews).toEqual(preview);
  expect(props.actions.update).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  expect(props.onOpenChange).not.toHaveBeenCalled();
  expect(props.session.getSnapshot().previews).toEqual({});
  expect(input).toHaveValue(0.45);
  act(() => input.focus());
  fireEvent.change(input, { target: { value: "0.6" } });
  act(() => grip.focus());
  act(() => input.focus());
  expect(props.actions.update).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(props.actions.update).toHaveBeenCalledExactlyOnceWith("protein", "first",
    { appearance: { ...props.entries[0].viewer_settings.surface_objects[0].appearance, opacity: 0.6 } });
});

it("retains an appearance draft through frame changes and cancels it on explicit Close", async () => {
  const { props } = fixture(), user = userEvent.setup();
  props.active = { entryId: "protein", surfaceId: "first" };
  render(panel(props));
  const input = screen.getByLabelText("Surface opacity");
  act(() => input.focus());
  fireEvent.change(input, { target: { value: "0.7" } });
  const draft = props.session.getSnapshot().previews;
  expect(Object.keys(draft)).toHaveLength(1);
  for (const name of ["Maximize Surfaces", "Restore Surfaces", "Collapse Surfaces", "Expand Surfaces"]) {
    await user.click(screen.getByRole("button", { name }));
    expect(props.session.getSnapshot().previews).toEqual(draft);
    expect(props.actions.update).not.toHaveBeenCalled();
  }
  await user.click(screen.getByRole("button", { name: "Close surfaces" }));
  expect(props.onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  expect(props.session.getSnapshot().previews).toEqual({});
  expect(props.actions.update).not.toHaveBeenCalled();
});
