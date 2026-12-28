import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { molecularEntry, molecularProject } from "../test/molecular-fixtures";
import { useNavigationStore } from "../store/navigation";
import { ResultBrowser } from "./ResultBrowser";

const entry = molecularEntry("entry1", "Source", "ligand", null);
const project = molecularProject([entry]);
const path = `/api/v1/projects/${project.id}/host/results`;
const collection = {
  total: 60, offset: 0, warnings: ["Unverified records skipped."],
  items: ["first", "second"].map((id, index) => ({
    id, tool_id: "unknown/tool", created: 100, status: "COMPLETED", archived: false,
    inputs: [entry.id], files: 2, tables: [{ index: index + 1, name: "Score" }],
  })),
};
const link = { id: "producer-1", ordinal: 0, input: "candidate", entry_id: entry.id, artifact_id: entry.current_artifact_id };
const paired = {
  total: 1, offset: 0, warnings: ["Method warning"],
  method: { tool_id: "unknown/tool", distribution: "sample", version: "1", settings: { weight: 0 } },
  columns: [{ name: "Distance", role: "measure", ranking: "ascending", unit: "nm" }],
  rows: [{
    source: link, reference: { ...link, input: "reference", artifact_id: "previous" }, frame: "frame-1",
    left: { ordinal: 3, status: "COMPLETED", values: { Distance: "0.123456789012345678" } },
    right: { ordinal: 1, status: "COMPLETED", values: { Distance: "0" } },
  }],
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function setup() {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(collection));
  vi.stubGlobal("fetch", request);
  useNavigationStore.getState().setProject(project.id);
  const onOpen = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <ResultBrowser project={project} onOpen={onOpen} />
  </QueryClientProvider>);
  await screen.findByText("Unverified records skipped.");
  return { request, onOpen };
}

function compare() {
  const scores = screen.getAllByText("Score");
  fireEvent.click(scores[0]);
  expect(screen.getByText("Compare")).toBeDisabled();
  fireEvent.click(scores[1]);
  fireEvent.click(screen.getByText("Compare"));
}

it("filters exact IDs over UTC boundaries and opens the selected run", async () => {
  const { request, onOpen } = await setup();
  fireEvent.change(screen.getByLabelText("Tool ID"), { target: { value: "unknown/tool" } });
  fireEvent.change(screen.getByLabelText("Input entry"), { target: { value: entry.id } });
  fireEvent.change(screen.getByLabelText("From (UTC)"), { target: { value: "1970-01-01" } });
  fireEvent.change(screen.getByLabelText("Before (UTC)"), { target: { value: "1970-01-02" } });
  request.mockResolvedValueOnce(Response.json(collection));
  fireEvent.click(screen.getByText("Filter"));
  fireEvent.click(await screen.findByText("unknown/tool · second"));
  expect(onOpen).toHaveBeenCalledWith("second");
  expect(request).toHaveBeenLastCalledWith(path + "?tool_id=unknown%2Ftool&entry_id=entry1&after=0&before=86400&offset=0&limit=50", expect.anything());
  request.mockResolvedValueOnce(Response.json({ ...collection, offset: 50 }));
  fireEvent.click(screen.getByText("Next"));
  await screen.findByText("51–60 of 60");
  expect(screen.getByText("Next")).toBeDisabled();
  request.mockResolvedValueOnce(Response.json({ items: [], offset: 0, total: 0, warnings: [] }));
  fireEvent.click(screen.getByText("Clear"));
  await screen.findByText("No results");
  expect(screen.getByLabelText("Tool ID")).toHaveValue("");
});

it("renders paired rows without inferring order or rounding values and selects only current sources", async () => {
  const { request } = await setup();
  request.mockResolvedValueOnce(Response.json(paired));
  compare();
  expect(await screen.findByText("Method warning")).toBeVisible();
  expect(request).toHaveBeenLastCalledWith(path + "/compare?left_id=first&left_index=1&right_id=second&right_index=2&offset=0&limit=50", expect.anything());
  expect(screen.getByText("Distance (nm)")).toBeVisible();
  expect(screen.getByText(/Rank ascending/)).toBeVisible();
  expect(screen.getByText("A · 3 · COMPLETED")).toBeVisible();
  expect(screen.getByText("0.123456789012345678")).toBeVisible();
  expect(screen.getByText(/Entry changed or unavailable/)).toBeVisible();
  fireEvent.click(screen.getByLabelText("Select Source (entry1)"));
  expect(useNavigationStore.getState().selectedRows).toEqual(new Set([entry.id]));
});

it("explains incompatibility and keeps both runs accessible", async () => {
  const { request, onOpen } = await setup();
  request.mockResolvedValueOnce(Response.json({ detail: { message: "Incompatible units or columns." } }, { status: 409 }));
  compare();
  expect(await screen.findByText(/Incompatible units/)).toBeVisible();
  fireEvent.click(screen.getByText("B · Score · second"));
  expect(onOpen).toHaveBeenCalledWith("second");
});
