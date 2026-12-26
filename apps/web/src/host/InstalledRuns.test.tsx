import * as Tooltip from "@radix-ui/react-tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { molecularProject } from "../test/molecular-fixtures";
import { InstalledRuns } from "./InstalledRuns";

const project = molecularProject([]);
const path = `/api/v1/projects/${project.id}/host/runs`;
const draft = { tool_id: "example/tool", settings: { weight: 0 }, inputs: { candidates: ["A"] } };
const run = {
  id: "one", tool_id: draft.tool_id, environment: "original", revision: 1, status: "COMPLETED",
  error: null, complete: true, cancel: false, created: 100, updated: 200,
  rows: [
    { kind: "metric", value: 0, name: "Score" }, { kind: "artifact", name: "Missing", available: false },
    { kind: "artifact", name: "Opaque", suffix: ".bin", available: true },
  ],
  sources: [{ role: "candidate", sha256: "original-hash" }],
  draft: { ...draft, expected_revision: 1 }, effective: { weight: 0, quantity: 2 },
  logs: ["first", "second"], warnings: [{ message: "Some records omitted" }],
};
const running = { ...run, id: "two", tool_id: "example/live", status: "RUNNING", complete: false, rows: [] };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(first = run, blocked = false) {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([first, running])).mockResolvedValueOnce(Response.json(first));
  vi.stubGlobal("fetch", request);
  const onReuse = vi.fn();
  const actions = { assertWritable: vi.fn(), onProjectUpdate: vi.fn(), onNotice: vi.fn() };
  function Pane({ revision }: { revision: number }) {
    const [selectedId, onSelect] = useState<string | null>(null);
    return <InstalledRuns project={{ ...project, revision }} writeBlocked={blocked} {...actions} {...{ selectedId, onSelect, onReuse }} />;
  }
  const client = new QueryClient();
  const form = (revision: number) => <QueryClientProvider client={client}>
    <Tooltip.Provider><Pane revision={revision} /></Tooltip.Provider>
  </QueryClientProvider>;
  const { rerender } = render(form(project.revision));
  return { request, onReuse, client, ...actions, changeRevision: (revision: number) => rerender(form(revision)) };
}

it("keeps the original download index and draft values for a historical run", async () => {
  const { request, onReuse } = setup();
  expect(await screen.findByRole("link", { name: "Download Opaque" })).toHaveAttribute("href", path + "/one/files/2");
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(screen.getByText("0")).toBeVisible();
  expect(screen.getByText("Unavailable")).toBeVisible();
  expect(screen.getByText("Some records omitted")).toBeVisible();
  fireEvent.click(screen.getByText("Logs"));
  expect(screen.getByText("first second")).toBeVisible();
  fireEvent.click(screen.getByText("Inputs and provenance"));
  expect(await screen.findByText(/original-hash/)).toBeVisible();
  fireEvent.click(screen.getByText("New draft"));
  expect(onReuse).toHaveBeenCalledWith(draft);
  expect(request).toHaveBeenCalledTimes(2);
});

it("filters runs, confirms cancellation, and waits for server status", async () => {
  const { request } = setup();
  await screen.findByText("New draft");
  request.mockResolvedValueOnce(Response.json(running));
  fireEvent.change(screen.getByLabelText("Search installed runs"), { target: { value: "live" } });
  fireEvent.click(await screen.findByText("Cancel"));
  expect(request).toHaveBeenCalledTimes(3);
  fireEvent.click(screen.getByText("Keep running"));
  expect(request).toHaveBeenCalledTimes(3);
  request.mockResolvedValueOnce(Response.json({ ...running, cancel: true }))
    .mockImplementation(async url => Promise.resolve(Response.json(url === path ? [run, running] : { ...running, cancel: true })));
  fireEvent.click(screen.getByText("Cancel"));
  fireEvent.click(screen.getByText("Request cancellation"));
  await screen.findByText(/Cancellation requested/);
  expect(request).toHaveBeenCalledWith(path + "/two/cancel", expect.objectContaining({ method: "POST" }));
  expect(screen.queryByText("CANCELLED")).toBeNull();
  expect(screen.queryByText("New draft")).toBeNull();
});

it("shows uncertainty, refreshes disconnected details and never dispatches", async () => {
  const { request } = setup();
  await screen.findByText("New draft");
  request.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByText("example/live"));
  await screen.findByText(/Run details unavailable/);
  request.mockImplementation(async url => Promise.resolve(Response.json(
    url === path ? [run, running] : { ...running, status: "UNCERTAIN", error: "submission_uncertain" },
  )));
  fireEvent.click(screen.getByLabelText("Refresh runs"));
  await waitFor(() => expect(screen.getByText(/Submission unconfirmed/)).toBeVisible());
  expect(request.mock.calls.every(([, init]) => !init?.method)).toBe(true);
});

const structureRun = { ...run, rows: [
  ...run.rows, { kind: "artifact", name: "Other", available: true, suffix: ".sdf" },
  { kind: "artifact", name: "Aligned", available: true, suffix: ".sdf", incorporable: true },
] };

it("reviews only eligible results and incorporates into the current revision with warnings", async () => {
  const { request, assertWritable, onProjectUpdate, onNotice, changeRevision } = setup(structureRun);
  const button = await screen.findByRole("button", { name: "Review import of Aligned" });
  expect(screen.queryByRole("button", { name: "Review import of Other" })).toBeNull();
  fireEvent.click(button);
  expect(screen.getByText(/Project changed since this run/)).toBeVisible();
  expect(request).toHaveBeenCalledTimes(2);
  const updated = { ...project, revision: project.revision + 1 };
  request.mockResolvedValueOnce(Response.json({
    project: updated, imported_entry_ids: ["new"], warnings: [{ message: "Mapping warning" }],
  }));
  fireEvent.click(screen.getByText("Import structures"));
  await waitFor(() => expect(onProjectUpdate).toHaveBeenCalledWith(updated));
  expect(assertWritable).toHaveBeenCalledWith(project.id);
  expect(request).toHaveBeenLastCalledWith(path + "/one/files/4/incorporate", expect.objectContaining({
    method: "POST", body: JSON.stringify({ expected_revision: project.revision }),
  }));
  expect(screen.getByText("Mapping warning")).toBeVisible();
  expect(onNotice).toHaveBeenCalledWith("success", expect.stringContaining("Mapping warning"));
  changeRevision(project.revision + 2);
  expect(button).toBeEnabled();
  expect(request).toHaveBeenCalledTimes(3);
  fireEvent.click(button);
  changeRevision(project.revision + 3);
  expect(screen.getByText(/Project changed during review/)).toBeVisible();
  expect(screen.getByText("Import structures")).toBeDisabled();
});

it("keeps downloads available while project writes are blocked", async () => {
  setup(structureRun, true);
  expect(await screen.findByRole("button", { name: "Review import of Aligned" })).toBeDisabled();
  expect(screen.getByRole("link", { name: "Download Aligned" })).toHaveAttribute("href", path + "/one/files/4");
});

it("checks writability at confirmation and preserves the run on refusal", async () => {
  const { request, assertWritable, onNotice } = setup(structureRun);
  assertWritable.mockImplementation(() => { throw new Error("Pending edits"); });
  fireEvent.click(await screen.findByRole("button", { name: "Review import of Aligned" }));
  fireEvent.click(screen.getByText("Import structures"));
  expect(await screen.findByText("Pending edits")).toBeVisible();
  expect(request).toHaveBeenCalledTimes(2);
  expect(onNotice).toHaveBeenCalledWith("error", "Pending edits");
});

it("shows the frozen thread hint without loading current profiles", async () => {
  const saved = { ...run, draft: { ...run.draft, compute: { name: "Original", backend: "local", cpus: 3 } } };
  const { request } = setup(saved);
  expect(await screen.findByText("Local · Original · Thread hint 3")).toBeVisible();
  expect(request).toHaveBeenCalledTimes(2);
});

it("holds a failed terminal transfer until retry or confirmed stop", async () => {
  const paused = { ...run, retention_paused: true, complete: false };
  const { request } = setup(paused);
  fireEvent.click(await screen.findByRole("button", { name: "Stop transfer…" }));
  expect(screen.queryByText("Checking results…")).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  fireEvent.click(screen.getByRole("button", { name: "Stop transfer…" }));
  request.mockResolvedValueOnce(Response.json(run));
  fireEvent.click(screen.getByRole("button", { name: "Keep partial results" }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(path + "/one/retention",
    expect.objectContaining({body:JSON.stringify({action:"stop",updated:200})})));
});

it("previews an independent PDB without labeling it a ligand or importing on cancel", async () => {
  const pdb = { name: "complex", suffix: ".pdb", kind: "artifact", available: true,
    pdb_frame: "workflow output", incorporable: true };
  const { request, onProjectUpdate } = setup({ ...run, rows: [pdb] });
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  try {
    request.mockResolvedValueOnce(Response.json({ atoms: [[0,0,0,"C"]], bonds: [], ligand_start: 0, warnings: [] }));
    fireEvent.click(await screen.findByRole("button", { name: "Review import of complex" }));
    expect(await screen.findByRole("img", { name: "Structure preview" })).toBeVisible();
    expect(screen.getByText(/Workflow output frame/)).toBeVisible();
    expect(screen.queryByText("Focus ligand")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onProjectUpdate).not.toHaveBeenCalled();
  } finally { canvas.mockRestore(); }
});

it("opens the submitted run immediately even when search excludes it and the list is stale", async () => {
  const client = new QueryClient();
  const request = vi.fn<typeof fetch>().mockImplementation(url =>
    Promise.resolve(Response.json(url === path ? [run] : url === path + "/one" ? run : running)));
  vi.stubGlobal("fetch", request);
  const view = (id: string | null) => <QueryClientProvider client={client}>
    <Tooltip.Provider><InstalledRuns project={project} selectedId={id} onSelect={vi.fn()}
      writeBlocked={false} onReuse={vi.fn()} onNotice={vi.fn()} onProjectUpdate={vi.fn()} /></Tooltip.Provider>
  </QueryClientProvider>;
  const { rerender } = render(view(null));
  await screen.findByText("New draft");
  fireEvent.change(screen.getByLabelText("Search installed runs"), { target: { value: "COMPLETED" } });
  rerender(view("two"));
  expect(await screen.findByRole("button", { name: "Cancel" })).toBeVisible();
  expect(screen.getByText("RUNNING")).toBeVisible();
  expect(screen.getByText("two")).toBeVisible();
  fireEvent.click(screen.getByText("Clear search"));
  expect(screen.getByLabelText("Search installed runs")).toHaveValue("");
  expect(screen.getByText("Cancel")).toBeVisible();
});
