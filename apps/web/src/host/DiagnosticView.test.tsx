import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { molecularProject } from "../test/molecular-fixtures";
import { RunTable } from "./RunTable";

const series = {
  protocol: "Test protocol", leg: "complex", repeat_id: "765", kind: "series",
  label: "Forward convergence", x_axis: "Fraction", y_axis: "Energy", unit: "kcal/mol",
};
const matrix = {
  ...series, leg: "solvent", repeat_id: "766", label: "Transition", kind: "matrices",
  x_axis: "column_state", y_axis: "row_state", unit: "dimensionless",
};
const points = [
  { x: "0.5", value: "-2", lower: "-2.3", upper: "-1.7", y: "", ordinal: 1 },
  { x: "0.75", value: "", lower: "", upper: "", y: "", ordinal: 2 },
  { x: "1", value: "-3", lower: "", upper: "", y: "", ordinal: 51 },
];
const cells = ["1", "0.0", "", "0.9000000000000001"].map((value, i) => ({
  ...points[1], ordinal: i + 52, x: String(i % 2), y: String(Math.floor(i / 2)), value,
}));
const groups = [series, matrix];

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function setup(view: object) {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
    columns: [], offset: 0, total: 55, rows: [], warnings: [], diagnostics: true,
  })).mockResolvedValueOnce(Response.json(view));
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={new QueryClient()}>
    <RunTable url="/table" filesUrl="" project={molecularProject([])} name="Measurement"
      review={vi.fn()} disabled canImport={() => false} />
  </QueryClientProvider>);
  const summary = await screen.findByText("Plots and matrices · All rows");
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Plot current page")).toBeNull();
  fireEvent.click(summary);
  await screen.findByRole("combobox");
  expect(fetcher).toHaveBeenLastCalledWith("/table?diagnostic=0", expect.anything());
  return fetcher;
}

it("keeps repeats separate across pages, plots supplied bounds and orients an asymmetric matrix", async () => {
  const fetcher = await setup({ groups, points });
  const plot = screen.getByRole("img", { name: "Energy versus Fraction" });
  expect(plot.querySelectorAll("g[transform]")).toHaveLength(2);
  expect(plot.querySelectorAll("g[transform] path")).toHaveLength(1);
  expect(screen.getByText(/Bounds \[-2.3, -1.7\]/)).toBeVisible();
  expect(screen.getByText("Energy · kcal/mol")).toBeVisible();
  fireEvent.change(screen.getByRole("slider"), { target: { value: "1" } });
  expect(screen.getByText(/Row 51.*Bounds unavailable/)).toBeVisible();
  fetcher.mockResolvedValueOnce(Response.json({ groups, points: [...cells].reverse() }));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "1" } });
  const table = await screen.findByRole("table", { name: "Transition" });
  expect(fetcher).toHaveBeenLastCalledWith("/table?diagnostic=1", expect.anything());
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.getByText("2 × 2 · dimensionless · 1 missing")).toBeVisible();
  const values = within(table).getAllByRole("cell");
  expect(values.map(cell => cell.textContent)).toEqual(["1", "0.0", "", "0.9000000000000001"]);
  expect(values[2]).toHaveAccessibleName("Missing");
});

it("withholds ambiguous cells without hiding the original rows", async () => {
  await setup({ groups: [matrix], points: [...cells, cells[0]] });
  expect(screen.getByRole("alert")).toHaveTextContent("Ambiguous");
  expect(screen.getByRole("table", { name: "Measurement" })).toBeVisible();
});

it("shows a withheld diagnostic without inventing a plot", async () => {
  await setup({ groups: [series], points: [], issue: "The producer marked this diagnostic unavailable." });
  expect(screen.getByRole("alert")).toHaveTextContent("unavailable");
  expect(screen.queryByRole("img")).toBeNull();
});
