import * as Tooltip from "@radix-ui/react-tooltip";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { TransformControls } from "../trajectory/TransformControls";
import { recorded } from "../trajectory/display";

afterEach(cleanup);

test("saves a pocket by active-entry identity and captures a fixed frame", async () => {
  const user = userEvent.setup();
  const pause = vi.fn(), apply = vi.fn();
  render(<Tooltip.Provider>
    <TransformControls pause={pause} value={recorded} apply={apply} current={7}
      count={20} disabled={false} selection={[3, 7, 9]} />
  </Tooltip.Provider>);
  await user.click(screen.getByRole("button", { name: "Display transforms" }));
  expect(pause).toHaveBeenCalledOnce();
  await user.selectOptions(screen.getByRole("combobox", { name: "Periodic boundaries" }), "continuous");
  expect(screen.getByText(/Large jumps/)).toBeVisible();
  await user.selectOptions(screen.getByRole("combobox", { name: "Align on" }), "selection");
  const save = screen.getByRole("button", { name: "Apply transforms" });
  expect(save).toBeDisabled();
  await user.click(screen.getByRole("button", { name: /Use selection for alignment/ }));
  await user.click(screen.getByRole("button", { name: /Use current/ }));
  await user.click(save);
  expect(apply).toHaveBeenCalledWith({
    ...recorded, pbc: "continuous", fit: "selection", fit_ids: [3, 7, 9], reference: 7,
  });
});
