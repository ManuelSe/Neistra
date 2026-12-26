import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { molecularApi } from "../api/client";
import { molecularEntry, molecularProject, proteinProjection } from "../test/molecular-fixtures";
import { bounds } from "./workspaceBounds";
import { WorkspaceBox } from "./WorkspaceBox";

const entry = molecularEntry("protein", "Example", "protein");
function example() {
  const p = proteinProjection();
  p.structure.atoms[0].coordinates = [-3, 2, 7];
  p.structure.atoms[1].coordinates = [5, 8, 7];
  p.structure.atoms[2].coordinates = [4, 7, 7];
  return p;
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("uses the midpoint of bounds with padding on each face and guards invalid projections", () => {
  const p = example();
  expect(bounds(entry, p, 2)).toMatchObject({ center: [1, 5, 7], lengths: [12, 10, 4] });
  for (const value of [0, -1, NaN, Infinity]) expect(bounds(entry, p, value)).toBeNull();
  expect(bounds(entry, { ...p, projection_state: "coordinate-seed" }, 2)).toBeNull();
  expect(bounds(entry, { ...p, artifact_id: "old" }, 2)).toBeNull();
  expect(bounds({ ...entry, conformer_count: 2 }, p, 2)).toBeNull();
  p.structure.atoms[0].coordinates[1] = NaN;
  expect(bounds(entry, p, 2)).toBeNull();
});

it("reads only an explicit source and clears frame confirmation on changes", async () => {
  const read = vi.spyOn(molecularApi, "structure").mockResolvedValue(example());
  render(<QueryClientProvider client={new QueryClient()}><WorkspaceBox project={molecularProject([entry])} /></QueryClientProvider>);
  fireEvent.click(screen.getByText("Search box from workspace"));
  expect(read).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Source entry"), { target: { value: entry.id } });
  const padding = screen.getByLabelText(/Padding/);
  fireEvent.change(padding, { target: { value: "2" } });
  fireEvent.click(await screen.findByRole("checkbox"));
  expect(screen.getByText("12, 10, 4")).toBeVisible();
  fireEvent.change(padding, { target: { value: "3" } });
  expect(screen.queryByText(/Full lengths/)).toBeNull();
});
