import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { SeriesPlot } from "./ResultPreview";

afterEach(cleanup);

it("plots only finite pairs from the selected columns and identifies rows", () => {
  const view = render(<SeriesPlot columns={["x", "y", "z"].map(name => ({ name, unit: name === "y" ? "K" : null }))}
    rows={["1", "2", "NaN", ""].map((y, i) => ({ ordinal: i + 1, values: { x: "0", y, z: String(i) } }))}/>);
  fireEvent.click(screen.getByText("Plot current page"));
  expect(screen.getByRole("img")).toHaveAccessibleName("y (K) versus x, current page");
  expect(view.container.querySelectorAll("circle")).toHaveLength(2);
  fireEvent.change(screen.getByLabelText("Y"), { target: { value: "z" } });
  expect(view.container.querySelectorAll("circle")).toHaveLength(4);
  expect(view.container.querySelector("circle")?.getAttribute("cx")).toBe("247.5");
});
