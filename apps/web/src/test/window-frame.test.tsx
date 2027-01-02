import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { useState } from "react";
import { Modal } from "../components/Modal";

afterEach(cleanup);

function Nested({ cancel }: { cancel: () => void }) {
  const [open, setOpen] = useState(false);
  return <Modal title="Preferences" open onOpenChange={cancel}>
    <input aria-label="Draft" />
    <button onClick={() => setOpen(true)}>Review</button>
    {open && <Modal kind="prompt" title="Discard changes?" open onOpenChange={setOpen}>
      <button onClick={() => setOpen(false)}>Keep editing</button>
      <button onClick={cancel}>Discard</button>
    </Modal>}
  </Modal>;
}

it("returns from the nested prompt without dismissing its owner or losing a draft", async () => {
  const user = userEvent.setup();
  const cancel = vi.fn();
  render(<Nested cancel={cancel} />);
  const input = screen.getByRole("textbox");
  expect(input).toHaveFocus();
  await user.type(input, "retained");
  const review = screen.getByText("Review");
  await user.click(review);
  const prompt = within(screen.getByRole("dialog", { name: "Discard changes?" }));
  expect(prompt.getByText("Keep editing")).toHaveFocus();
  expect(prompt.queryByRole("button", { name: /Maximize|Collapse/ })).toBeNull();
  prompt.getByRole("button", { name: "Move window" }).focus();
  await user.keyboard("{Enter}");
  expect(prompt.queryByRole("button", { name: "Resize" })).toBeNull();
  await user.keyboard("{Escape}");
  expect(prompt.getByText("Keep editing")).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await vi.waitFor(() => expect(review).toHaveFocus());
  expect(input).toHaveValue("retained");
  expect(cancel).not.toHaveBeenCalled();
});

it("removes a folded host cleanly and does not duplicate controls on remount", async () => {
  const user = userEvent.setup();
  const view = render(<Nested cancel={vi.fn()} />);
  const dialog = screen.getByRole("dialog");
  await user.click(screen.getByRole("button", { name: "Collapse window" }));
  expect(dialog).toHaveAttribute("data-folded");
  view.unmount();
  expect(dialog).not.toHaveAttribute("data-movable");
  render(<Nested cancel={vi.fn()} />);
  expect(screen.getAllByRole("button", { name: "Close dialog" })).toHaveLength(1);
  await vi.waitFor(() => expect(screen.getByRole("button", { name: "Expand window" })).toHaveFocus());
  await user.keyboard("{Enter}");
  expect(screen.getByRole("button", { name: "Collapse window" })).toBeInTheDocument();
});
