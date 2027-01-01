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
  expect(onNotice).toHaveBeenCalledWith("success", expect.stringContaining("Mapping warning"), "persistent");
  changeRevision(project.revision + 2);
  expect(button).toBeEnabled();
  expect(request).toHaveBeenCalledTimes(3);
  fireEvent.click(button);
  changeRevision(project.revision + 3);
  expect(screen.getByText(/Project changed during review/)).toBeVisible();
  expect(screen.getByText("Import structures")).toBeDisabled();
});

it.each([false, true])("preserves pose import warnings on an unchanged revision (warned=%s)", async warned => {
  const pairs = { kind: "artifact", name: "Pairs", suffix: ".sdf", available: true, poses: true };
  const { request, onNotice } = setup({ ...run, rows: [pairs] });
  request.mockResolvedValueOnce(Response.json({ total: 1, warnings: [], columns: [], rows: [{
    ordinal: 91, source: "seed1", pose: "child1", frame: "aligned", rank: 1, policy: "flexible",
    receptor: "stateA", record: 5, available: true, warnings: [], values: {},
  }] }));
  fireEvent.click(await screen.findByRole("button", { name: "Inspect poses Pairs" }));
  fireEvent.click(await screen.findByLabelText("Select pair from row 91"));
  fireEvent.click(screen.getByText("Review pairs (1)"));
  request.mockResolvedValueOnce(Response.json({
    project, imported_entry_ids: [], warnings: warned ? [{ message: "Mapping warning" }] : [],
  }));
  fireEvent.click(screen.getByText("Import pairs"));
  await waitFor(() => expect(onNotice).toHaveBeenCalledWith("success",
    warned ? "Selection already present. Mapping warning" : "Selection already present.",
    warned ? "persistent" : "transient"));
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

const primary = {
  name: "complex", suffix: ".pdb", kind: "artifact", available: true,
  representatives: true, pdb_frame: "workflow output", incorporable: true,
};
const representativePath = path + "/one/files/1/representatives";
const first = {
  rank: 1, population: 3, source_frame: 4, time_ns: 0.01275, step: 120,
  member: "first.pdb", sha256: "a".repeat(64),
};
const second = {
  ...first, rank: 2, population: 1, source_frame: 0, time_ns: 0.0125, step: 0, member: "second.pdb",
};

it("loads one verified representative at a time after restore while importing only the primary PDB", async () => {
  const restored = { ...run, archived: true, rows: [run.rows[0], primary] };
  const {request, onProjectUpdate} = setup(restored);
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const scene = { atoms: [[0,0,0,"C"]], bonds: [], ligand_start: 0, warnings: [] };
  try {
    const open = await screen.findByRole("button", {name:"View representatives for complex"});
    expect(request).toHaveBeenCalledTimes(2);
    request.mockResolvedValueOnce(Response.json({rows:[first,second]}))
      .mockResolvedValueOnce(Response.json({...scene, warnings:["First warning"]}));
    fireEvent.click(open);
    expect(await screen.findByText("First warning")).toBeVisible();
    expect(request.mock.calls.slice(2).map(([url]) => url)).toEqual([representativePath, representativePath + "/1"]);
    expect(screen.getByRole("button", {name:"Previous representative"})).toBeDisabled();
    expect(screen.getByText(/Source frame 4 .*0.01275 ns .*Step 120/)).toBeVisible();
    expect(screen.getByText("3 frames in cluster")).toBeVisible();

    let finish!: (response: Response) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    fireEvent.click(screen.getByRole("button", {name:"Next representative"}));
    expect(screen.queryByText("First warning")).toBeNull();
    expect(screen.queryByRole("img", {name:"Structure preview"})).toBeNull();
    expect(screen.getByText("Loading structure…")).toBeVisible();
    expect(screen.getByRole("button", {name:"Next representative"})).toBeDisabled();
    expect(screen.getByText("1 frame in cluster")).toBeVisible();
    expect(screen.getByText(/Source frame 0 .*0.0125 ns .*Step 0/)).toBeVisible();
    expect(screen.getByText(/Verified file · second.pdb/)).toBeVisible();
    finish(Response.json(scene));
    expect(await screen.findByRole("img", {name:"Structure preview"})).toBeVisible();
    expect(request.mock.calls.at(-1)?.[0]).toBe(representativePath + "/2");

    request.mockResolvedValueOnce(Response.json(scene));
    fireEvent.click(screen.getByRole("button", {name:"Import primary PDB complex"}));
    expect(await screen.findByRole("dialog", {name:"Import primary PDB?"})).toBeVisible();
    expect(screen.getByText(/The primary PDB is fixed/)).toBeVisible();
    expect(request.mock.calls.at(-1)?.[0]).toBe(path + "/one/files/1/structure");
    fireEvent.click(screen.getByRole("button", {name:"Cancel"}));
    expect(screen.getByLabelText("Representative by population")).toHaveValue("2");
    expect(onProjectUpdate).not.toHaveBeenCalled();
  } finally { canvas.mockRestore(); }
});

it("keeps downloads and navigation available after bundle and individual preview failures", async () => {
  const {request} = setup({ ...run, rows: [run.rows[0], primary] });
  request.mockResolvedValueOnce(new Response(null, {status:409}));
  fireEvent.click(await screen.findByRole("button", {name:"View representatives for complex"}));
  expect(await screen.findByText(/Could not verify the representatives/)).toBeVisible();
  expect(screen.getByRole("link", {name:"Download complex"})).toBeVisible();
  request.mockResolvedValueOnce(Response.json({rows:[first,second]}))
    .mockResolvedValueOnce(new Response(null, {status:409}));
  fireEvent.click(screen.getByRole("button", {name:"Retry"}));
  expect(await screen.findByText(/Download the representative archive/)).toBeVisible();
  request.mockResolvedValueOnce(new Response(null, {status:409}));
  fireEvent.change(screen.getByLabelText("Representative by population"), {target:{value:"2"}});
  expect(request.mock.calls.at(-1)?.[0]).toBe(representativePath + "/2");
  fireEvent.click(screen.getByRole("button", {name:"Hide representatives for complex"}));
  expect(screen.queryByLabelText("Representative by population")).toBeNull();
});

it("keeps Slurm cancellation pending while showing uncertain child status, pack use and heartbeat", async () => {
  const scheduled = {
    ...running, id: "one", status: "UNCERTAIN",
    draft: { ...draft, expected_revision: 1, compute: {
      backend: "slurm", name: "Cluster", partition: "main", account: "lab", cpus: 4,
      gpus: 1, memory_mb: 8192, time_minutes: 10, pack_digest: "d".repeat(64), cache: true,
    } },
    monitor: { status: "UNCERTAIN", job: "parent", scheduler_id: "123", pin: "held", cache: "reused",
      heartbeat: "2026-12-30T03:40:00.000Z", stage: "Publishing", telemetry: "stale", uncertain: true,
      children: [{ job: "worker", status: "RUNNING", pipeline_stage: "Step 2", stage: "Calculating",
        telemetry: "unavailable", uncertain: true, scheduler_id: "456" }] },
  };
  const { request, client } = setup(scheduled);
  expect(await screen.findByText("Slurm ID · 123")).toBeVisible();
  expect(screen.getByText(/Execution status unconfirmed/)).toBeVisible();
  expect(screen.queryByText(/Submission unconfirmed/)).toBeNull();
  expect(screen.getByText(/Heartbeat · stale/)).toBeVisible();
  expect(screen.getByText("Worker cache · reused")).toBeVisible();
  expect(screen.getByText("Pack pin · held")).toBeVisible();
  fireEvent.click(screen.getByText("Child jobs (1)"));
  expect(await screen.findByText("Step 2 · worker · RUNNING")).toBeVisible();
  expect(screen.getByText("Slurm ID · 456")).toBeVisible();
  expect(screen.getByText("Stage · Calculating")).toBeVisible();
  fireEvent.click(screen.getByText("Cancel"));
  expect(screen.getByText("Request cancellation")).toBeDisabled();
  const key = "f".repeat(64);
  fireEvent.change(screen.getByLabelText(/Operator key/), { target: { value: key } });
  fireEvent.click(screen.getByText("Keep running"));
  fireEvent.click(screen.getByText("Cancel"));
  expect(screen.getByLabelText(/Operator key/)).toHaveValue("");
  fireEvent.change(screen.getByLabelText(/Operator key/), { target: { value: key } });
  const requested = { ...scheduled, cancel: true };
  request.mockResolvedValueOnce(Response.json(requested))
    .mockImplementation(async url => Promise.resolve(Response.json(url === path ? [requested] : requested)));
  fireEvent.click(screen.getByText("Request cancellation"));
  await screen.findByText(/Cancellation requested/);
  expect(request).toHaveBeenCalledWith(path + "/one/cancel", expect.objectContaining({
    method: "POST", headers: { "X-Neistra-Management": key },
  }));
  expect(client.getMutationCache().getAll()).toHaveLength(0);
  expect(screen.queryByText("CANCELLED")).toBeNull();
});

it("reconciles another client's recovery of the same terminal parent after a failed read", async () => {
  const parent = { ...run, status: "FAILED", can_review_recovery: true, stages: [], rows: [run.rows[2]],
    draft: { ...run.draft, graph: { name: "Saved", stages: [{id: "a", tool_id: "tool", links: {}}] } } };
  const { client, request } = setup(parent);
  await screen.findByText("Review recovery");
  const queryKey = ["installed-runs", project.id];
  const resuming = { ...parent, can_review_recovery: false, status: "RESUMING", complete: false, updated: 201 };
  request.mockResolvedValueOnce(Response.json([resuming])).mockRejectedValueOnce(new Error("offline"));
  await client.invalidateQueries({ queryKey, exact: true });
  await screen.findByText("Check status");
  expect(screen.queryByText("Review recovery")).toBeNull();
  const live = { ...resuming, status: "RUNNING", updated: 202 };
  request.mockResolvedValueOnce(Response.json([live])).mockResolvedValueOnce(Response.json(live));
  await client.invalidateQueries({ queryKey, exact: true });
  await screen.findByText("Cancel");
  expect(screen.getByRole("link", { name: "Download Opaque" })).toBeVisible();
  const done = { ...parent, can_review_recovery: false, status: "COMPLETED", updated: 203,
    rows: [...parent.rows, { ...run.rows[2], name: "Final" }] };
  request.mockResolvedValueOnce(Response.json(done));
  await client.invalidateQueries({ queryKey: [...queryKey, run.id] });
  await screen.findByRole("link", { name: "Download Final" });
  expect(screen.getAllByRole("link")).toHaveLength(2);
  expect(request.mock.calls.every(([, init]) => !init?.method)).toBe(true);
});
