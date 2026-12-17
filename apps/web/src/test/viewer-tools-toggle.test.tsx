import * as Tooltip from "@radix-ui/react-tooltip";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ViewerToolsToggle } from "../components/ViewerToolsToggle";
import { useWorkspaceStore } from "../store/workspace";
import { WORKSPACE_STORAGE_KEY } from "../theme";

function Tools() {
  return <Tooltip.Provider>
    <div className="viewer-header">
      <ViewerToolsToggle />
      <button type="button">Fit</button>
      <input aria-label="Name" />
    </div>
  </Tooltip.Provider>;
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspaceStore.getState().setViewerToolsCollapsed(false);
  localStorage.removeItem(WORKSPACE_STORAGE_KEY);
});

it("persists only collapse preference, validates it and keeps existing workspace preferences", async () => {
  const user = userEvent.setup();
  render(<Tools />);
  const before = useWorkspaceStore.getState();
  await user.click(screen.getByRole("button", { name: "Collapse viewer tools" }));
  expect(screen.getByRole("button", { name: "Restore viewer tools" })).toHaveFocus();
  expect(useWorkspaceStore.getState()).toEqual({ ...before, viewerToolsCollapsed: true });
  const saved = JSON.parse(localStorage.getItem(WORKSPACE_STORAGE_KEY)!) as { state: Record<string, unknown> };
  expect(saved.state.viewerToolsCollapsed).toBe(true);
  cleanup();
  localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ ...saved,
    state: { ...saved.state, viewerToolsCollapsed: "false" } }));
  await useWorkspaceStore.persist.rehydrate();
  expect(useWorkspaceStore.getState().viewerToolsCollapsed).toBe(false);
});

it("preserves shortcut ownership and restores focus after keyboard collapse even without storage", async () => {
  const user = userEvent.setup();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("storage blocked"); });
  const view = render(<Tools />);
  const fit = screen.getByRole("button", { name: "Fit" });
  const toggle = screen.getByRole("button", { name: "Collapse viewer tools" });
  const shortcut = { key: "V", altKey: true, shiftKey: true };
  fireEvent.keyDown(screen.getByRole("textbox"), shortcut);
  for (const extra of [{ repeat: true }, { ctrlKey: true }, { metaKey: true }, { shiftKey: false },
    { altKey: false }, { isComposing: true }]) fireEvent.keyDown(fit, { ...shortcut, ...extra });
  view.rerender(<><Tools /><div role="dialog" aria-modal="true" /></>);
  fireEvent.keyDown(window, shortcut);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  view.rerender(<Tools />);
  fit.focus();
  await user.keyboard("{Alt>}{Shift>}v{/Shift}{/Alt}");
  expect(toggle).toHaveFocus();
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  await user.keyboard("{Enter}");
  expect(fit).toHaveFocus();
});
