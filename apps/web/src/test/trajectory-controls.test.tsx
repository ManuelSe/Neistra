import * as Tooltip from "@radix-ui/react-tooltip";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PlayerControls } from "../trajectory/PlayerControls";

afterEach(cleanup);

function setup(options: Partial<ComponentProps<typeof PlayerControls>> = {}) {
  const topology = { id: "t", name: "model.pdb", size: 4, mode: "link" as const, sha256: "" };
  const props: ComponentProps<typeof PlayerControls> = {
    source: { topology, segments: [{...topology, id: "s", name: "sequence.xtc"}], timing: "recorded",
      atom_count: 2000, frame_count: 10, duration_ps: 4000, warnings: [] },
    settings: { start: 2, end: 9, frame: 2, stride: 3, direction: 1, fps: 24, loop: "loop", mode: "every",
      diagnostics: false, collapsed: false },
    frame: { index: 2, topology: "t", segment: "s", time_ps: 1400, step: 100, box: null, warnings: [],
      xyz: new Float32Array(6), access: "warm" },
    name: "Sample", disabled: false, playing: false, error: "", pending: null, delivered: 23, buffered: 1.5,
    onPlay: vi.fn(), onPause: vi.fn(), onSeek: vi.fn(), onStep: vi.fn(), onTime: vi.fn(),
    onChange: vi.fn(), onFiles: vi.fn(), onRetry: vi.fn(), ...options,
  };
  render(<Tooltip.Provider><PlayerControls {...props} /></Tooltip.Provider>);
  return props;
}

it("distinguishes pending from drawn samples and scopes keyboard commands", () => {
  const props = setup({ pending: 7 });
  expect(screen.getByText("3 / 10")).toBeVisible();
  expect(screen.getByText("Buffering frame 8")).toBeVisible();
  const slider = screen.getByRole("slider");
  fireEvent.keyDown(slider, {key: "ArrowRight"});
  expect(props.onStep).not.toHaveBeenCalled();
  fireEvent.change(slider, {target: {value: 4}});
  expect(props.onSeek).toHaveBeenCalledWith(3);
  const dock = screen.getByRole("region");
  fireEvent.keyDown(dock, {key: " "});
  expect(props.onPlay).toHaveBeenCalledOnce();
  fireEvent.keyDown(dock, {key: "End"});
  expect(props.onSeek).toHaveBeenCalledWith(8);
  expect(props.onPause).toHaveBeenCalledTimes(2);
});

it("checks inclusive bounds, changes loop mode and returns keyboard focus", async () => {
  const user = userEvent.setup();
  const props = setup();
  const trigger = screen.getByRole("button", {name: "Playback settings"});
  await user.click(trigger);
  const end = screen.getByLabelText("End frame");
  fireEvent.change(end, {target:{value: "2"}});
  await user.click(screen.getByText("Apply"));
  expect(screen.getByRole("alert")).toHaveTextContent("End frame");
  expect(props.onChange).not.toHaveBeenCalled();
  fireEvent.change(end, {target:{value: "7"}});
  await user.selectOptions(screen.getByLabelText("Repeat"), "pingpong");
  await user.click(screen.getByText("Apply"));
  expect(props.onChange).toHaveBeenCalledWith({...props.settings, end: 6, loop: "pingpong", window: 1});
  await waitFor(() => expect(trigger).toHaveFocus());
});

it("routes exact frame and time jumps independently", async () => {
  const user = userEvent.setup();
  const props = setup();
  await user.click(screen.getByLabelText("Jump to frame"));
  fireEvent.change(screen.getByLabelText("Frame number"), {target:{value: "5"}});
  await user.click(screen.getByText("Go"));
  expect(props.onSeek).toHaveBeenCalledWith(4);
  await user.click(screen.getByLabelText("Jump to time"));
  fireEvent.change(screen.getByLabelText("Time (ps)"), {target:{value: "440.125"}});
  await user.click(screen.getByLabelText("Time (ps)"));
  await user.keyboard("{Enter}");
  expect(props.onTime).toHaveBeenCalledWith(440.125);
});

it("keeps recovery available with no valid frame", () => {
  const props = setup({error:"File moved", frame:null, disabled:true});
  expect(screen.getByLabelText("Play")).toBeDisabled();
  fireEvent.click(screen.getByLabelText("Locate file"));
  fireEvent.click(screen.getByLabelText("Retry frame"));
  expect(props.onRetry).toHaveBeenCalledOnce();
  expect(props.onFiles).toHaveBeenCalledOnce();
});

it("labels inferred samples on a mixed timeline and disables global time jumps", () => {
  const { source, frame } = setup();
  cleanup();
  setup({ source: { ...source, timing: "unknown", duration_ps: null }, frame: { ...frame!, timing: "inferred" } });
  const time = screen.getByRole("button", { name: "Jump to time" });
  expect(time).toHaveTextContent("≈1.4 ns");
  expect(time).toBeDisabled();
});
