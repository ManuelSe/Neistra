import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { NumericReport, SeriesPlot } from "./ResultPreview";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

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

it("labels output correspondence without inferring a workspace substitution", async () => {
  const mapping = {
    status: "matched", count: 12, ligand_count: 1, structure: "complex", ligand: "ligand",
    added: 1, missing: 0, retained: 11,
    pairs: [{ serial: 4, source: null, ligand: 0, element: "C" }],
  };
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ role: "Mapping", mapping, values: [] })));
  render(<QueryClientProvider client={new QueryClient()}><NumericReport url="/map" /></QueryClientProvider>);
  expect(await screen.findByText("Matched outputs · complex and ligand")).toBeVisible();
  expect(screen.getByText(/11 retained · 1 added · 0 missing/)).toBeVisible();
  fireEvent.click(screen.getByText("Ligand atom pairs"));
  expect(screen.getByText("Added")).toBeVisible();
  expect(screen.getByRole("table")).toHaveTextContent("PDB serial");
});

it("does not offer atom pairs for a partial pocket record", async () => {
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ role: "Pocket", mapping: { status: "partial" }, values: [] })));
  render(<QueryClientProvider client={new QueryClient()}><NumericReport url="/partial" /></QueryClientProvider>);
  expect(await screen.findByRole("alert")).toHaveTextContent("Partial producer mapping");
  expect(screen.queryByText("Ligand atom pairs")).toBeNull();
});
