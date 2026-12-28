import * as Tooltip from "@radix-ui/react-tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { molecularEntry, molecularProject } from "../test/molecular-fixtures";
import { useNavigationStore } from "../store/navigation";
import { InstalledRuns } from "./InstalledRuns";

const entry = molecularEntry("one", "Duplicate", "ligand", null);
const project = molecularProject([entry, molecularEntry("two", "Duplicate", "ligand", null)]);
const run = {
  id: "run1", tool_id: "unknown/tool", status: "COMPLETED", complete: true, created: 100, updated: 200,
  rows: [
    { kind: "artifact", name: "Generic", suffix: ".csv", available: true },
    { kind: "artifact", name: "Quality", suffix: ".csv", available: true, table: true },
  ],
  draft: { compute: null }, logs: [], warnings: [], effective: {}, sources: [],
};
const url = `/api/v1/projects/${project.id}/host/runs/run1/files`;
const row = {
  ordinal: 1, values: { score: "0.100000000000000001" }, warnings: [], frame: "reference",
  source: { input: "candidate", ordinal: 0, id: "abc", entry_id: entry.id, artifact_id: entry.current_artifact_id },
  reference: { input: "reference", ordinal: 0, id: "ref", entry_id: "two", artifact_id: "old" },
  record: { index: 3, one_based_record: 8 },
};
const page = {
  offset: 0, total: 51, warnings: ["Repeated row identities."],
  columns: [{ name: "score", role: "confidence", unit: "nm", ranking: "descending" }],
  rows: [row],
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function setup(first: Response, editable = false) {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json([run]))
    .mockResolvedValueOnce(Response.json(editable ? { ...run, rows: [...run.rows, { kind: "metric", name: "Count", value: 2 }, { kind: "artifact", name: "Products", suffix: ".sdf", available: true, incorporable: true }] } : run)).mockResolvedValueOnce(first);
  vi.stubGlobal("fetch", fetcher);
  useNavigationStore.getState().setProject(project.id);
  render(<Tooltip.Provider><QueryClientProvider client={new QueryClient()}>
    <InstalledRuns project={project} selectedId={run.id} onSelect={vi.fn()} onReuse={vi.fn()}
      writeBlocked={!editable} onProjectUpdate={vi.fn()} onNotice={vi.fn()} />
  </QueryClientProvider></Tooltip.Provider>);
  const toggle = await screen.findByLabelText("Inspect table Quality");
  expect(screen.queryByLabelText("Inspect table Generic")).toBeNull();
  fireEvent.click(toggle);
  return fetcher;
}

it("preserves serialized scores, producer ranking and exact workspace links", async () => {
  const fetcher = await setup(Response.json(page));
  expect(await screen.findByText(row.values.score)).toBeVisible();
  expect(fetcher).toHaveBeenLastCalledWith(url + "/1/table?offset=0&limit=50", expect.anything());
  expect(screen.getByText("score (nm)")).toBeVisible();
  expect(screen.getByText(/Rank descending/)).toBeVisible();
  expect(screen.getByText("Repeated row identities.")).toBeVisible();
  expect(screen.getByText(/Entry changed or unavailable/)).toBeVisible();
  expect(screen.getByText(/Record 8/)).toHaveAttribute("href", url + "/3");
  fireEvent.click(screen.getByLabelText("Select source Duplicate (one)"));
  expect(useNavigationStore.getState().selectedRows).toEqual(new Set(["one"]));
  fetcher.mockResolvedValueOnce(Response.json({ ...page, offset: 50, rows: [
    { ...row, ordinal: 51, source: null, record: null, warnings: ["Ambiguous source."] },
  ] }));
  fireEvent.click(screen.getByText("Next"));
  expect(await screen.findByText("Ambiguous source.")).toBeVisible();
  expect(screen.queryByLabelText(/Select source/)).toBeNull();
  expect(screen.getByText("Next")).toBeDisabled();
  expect(fetcher).toHaveBeenLastCalledWith(url + "/1/table?offset=50&limit=50", expect.anything());
});

it("keeps downloads available after a failed preview", async () => {
  await setup(Response.json({ detail: { message: "Table preview limit." } }, { status: 409 }));
  expect(await screen.findByText(/Table preview limit/)).toBeVisible();
  expect(screen.getByLabelText("Download Quality")).toHaveAttribute("href", url + "/1");
});

it("filters to exact current matches and requests a reviewed record by table ordinal", async () => {
  const request = await setup(Response.json({ ...page, warnings: [], rows: [
    { ...row, joinable: true, reference: null },
    { ...row, ordinal: 2, joinable: true, source: { ...row.source, artifact_id: "old" } },
  ] }), true);
  fireEvent.click(await screen.findByLabelText(/Current entry matches \(1 on page\)/));
  expect(screen.queryByLabelText(/from row 2/)).toBeNull();
  fireEvent.click(screen.getByLabelText("Import record 8 from row 1"));
  fireEvent.click(screen.getByText("Review selected records (1)"));
  expect(screen.getByText(/Table rows 1/)).toBeVisible();
  request.mockResolvedValueOnce(Response.json({ project, imported_entry_ids: [], warnings: [] }));
  fireEvent.click(screen.getByText("Import structures"));
  await vi.waitFor(() => expect(request).toHaveBeenLastCalledWith(url + "/3/incorporate", expect.objectContaining({
    body: JSON.stringify({ expected_revision: project.revision, table_index: 1, ordinals: [1] }),
  })));
});

it("requests producer-declared ranking across the full file without renumbering records", async () => {
  const request = await setup(Response.json(page));
  const order = await screen.findByLabelText("Order by");
  request.mockResolvedValueOnce(Response.json({ ...page, rows:[{...row, ordinal:51}] }));
  fireEvent.change(order, {target:{value:"score"}});
  expect(await screen.findByRole("rowheader",{name:"51"})).toBeVisible();
  expect(request).toHaveBeenLastCalledWith(url + "/1/table?offset=0&limit=50&rank_by=score", expect.anything());
  expect(screen.getByText(/Record 8/)).toHaveAttribute("href",url + "/3");
});
