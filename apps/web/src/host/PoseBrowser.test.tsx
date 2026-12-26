import * as Tooltip from "@radix-ui/react-tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { molecularEntry, molecularProject } from "../test/molecular-fixtures";
import { PoseBrowser } from "./PoseBrowser";

const url = "/projects/a/host/runs/b/files/1/poses";
const project = molecularProject([]);
const pose = {
  ordinal: 91, source: "seed1", pose: "child1", frame: "aligned", rank: 1,
  policy: "flexible", receptor: "stateA", record: 5, available: true, warnings: [],
  values: { energy: "-0.056000000001", confidence: "0" },
};
const page = {
  total: 82, warnings: [], rows: [
    pose, { ...pose, ordinal: 3, available: false, receptor: null, warnings: ["Missing receptor state"] },
    { ...pose, ordinal: 2, pose: "child2", receptor: "stateB", record: 7, rank: 2 },
  ],
  columns: [
    {name: "energy", role: "Energy", ranking: "ascending", unit: "kcal/mol"},
    {name: "confidence", role: "Confidence", ranking: "descending"},
  ],
};

afterEach(() => {cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks();});

function setup(response = Response.json(page), workspace = project) {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", fetcher);
  const client = new QueryClient();
  const onImported = vi.fn();
  const panel = (revision: number, disabled = false) => <Tooltip.Provider>
    <QueryClientProvider client={client}>
      <PoseBrowser url={url} project={{...workspace, revision}} disabled={disabled} onImported={onImported} />
    </QueryClientProvider>
  </Tooltip.Provider>;
  const { rerender } = render(panel(4));
  return { fetcher, onImported, update: (revision: number, disabled?: boolean) => rerender(panel(revision, disabled)) };
}

it("keeps independent scores and only inspects exact available pairs", async () => {
  const {fetcher, onImported} = setup();
  const stroke = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    clearRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke,
  } as unknown as CanvasRenderingContext2D);
  expect(await screen.findByText("Missing receptor state")).toBeVisible();
  expect(screen.getByText("Energy · ascending")).toBeVisible();
  expect(screen.getByText("Confidence · descending")).toBeVisible();
  expect(screen.getByText("energy (kcal/mol)")).toBeVisible();
  expect(screen.getAllByText(pose.values.energy)).toHaveLength(3);
  expect(screen.getAllByText("0")).toHaveLength(3);
  expect(screen.queryByLabelText("Preview row 3")).toBeNull();
  expect(screen.queryByLabelText("Select pair from row 3")).toBeNull();
  fetcher.mockResolvedValueOnce(Response.json({
    atoms: [[0,0,0,"O"],[1,2,3,"C"],[3,2,1,"N"]], ligand_start: 1, bonds: [[1,2]], warnings: ["Preview warning"],
  }));
  fireEvent.click(screen.getByLabelText("Preview row 91"));
  expect(await screen.findByRole("img", {name: /child1 with flexible receptor stateA/})).toBeVisible();
  expect(fetcher).toHaveBeenLastCalledWith(url + "/91", expect.anything());
  expect(screen.getByText("Preview warning")).toBeVisible();
  stroke.mockClear();
  fireEvent.click(screen.getByLabelText("Rotate left"));
  expect(stroke).toHaveBeenCalled();
  fetcher.mockResolvedValueOnce(Response.json({detail:{message:"Unverified pairing."}}, {status:409}));
  fireEvent.click(screen.getByLabelText("Next available pose"));
  expect(await screen.findByText(/Unverified pairing/)).toBeVisible();
  expect(fetcher).toHaveBeenLastCalledWith(url + "/2", expect.anything());
  expect(screen.queryByRole("img")).toBeNull();
  const preview = screen.getByRole("region", {name:"Pose preview"});
  expect(preview).toHaveFocus();
  fireEvent.keyDown(preview, {key: "Escape"});
  expect(screen.getByLabelText("Preview row 91")).toHaveFocus();
  expect(onImported).not.toHaveBeenCalled();
});

it("changes page, order or best-per-ligand filter without carrying stale selections", async () => {
  const {fetcher} = setup();
  fireEvent.click(await screen.findByLabelText("Select pair from row 91"));
  fetcher.mockResolvedValueOnce(Response.json(page));
  fireEvent.change(screen.getByLabelText("Order by"), {target:{value:"confidence"}});
  expect(await screen.findByLabelText("Select pair from row 91")).not.toBeChecked();
  expect(fetcher).toHaveBeenLastCalledWith(url + "?offset=0&limit=50&best=false&rank_by=confidence", expect.anything());
  fetcher.mockResolvedValueOnce(Response.json(page));
  fireEvent.click(screen.getByLabelText("Next page"));
  expect(await screen.findByText("51–53 of 82")).toBeVisible();
  expect(fetcher).toHaveBeenLastCalledWith(url + "?offset=50&limit=50&best=false&rank_by=confidence", expect.anything());
  fetcher.mockResolvedValueOnce(Response.json({...page, total:0, rows:[]}));
  fireEvent.click(screen.getByLabelText("Engine rank 1"));
  expect(await screen.findByText("No poses")).toBeVisible();
  expect(fetcher).toHaveBeenLastCalledWith(url + "?offset=0&limit=50&best=true&rank_by=confidence", expect.anything());
  expect(screen.queryByText(/Review pairs/)).toBeNull();
});

it("requires fresh confirmation and submits original ordinals once", async () => {
  const {fetcher, onImported, update} = setup();
  fireEvent.click(await screen.findByLabelText("Select pair from row 91"));
  fireEvent.click(screen.getByLabelText("Select pair from row 2"));
  fireEvent.click(screen.getByText("Review pairs (2)"));
  expect(screen.getByText(/Row 91 · seed1 · child1 · Record 5/)).toBeVisible();
  update(5);
  expect(screen.getByText("Import pairs")).toBeDisabled();
  fireEvent.click(screen.getByText("Cancel"));
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Review pairs (2)"));
  const imported = {project, imported_entry_ids:["one","two"], warnings:[]};
  fetcher.mockResolvedValueOnce(Response.json(imported));
  fireEvent.click(screen.getByText("Import pairs"));
  await waitFor(() => expect(onImported).toHaveBeenCalledWith(imported));
  expect(fetcher).toHaveBeenLastCalledWith(url, expect.objectContaining({
    method:"POST", body:JSON.stringify({expected_revision:5, ordinals:[91,2]}),
  }));
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Review pairs (0)")).toBeDisabled();
});

it("caps each import and preserves read-only inspection when blocked", async () => {
  const {update} = setup(Response.json({...page, rows: Array.from({length:26}, (_,i) => ({...pose, ordinal:i+1}))}));
  const checks = await screen.findAllByLabelText(/Select pair from row/);
  for (const check of checks.slice(0,25)) fireEvent.click(check);
  expect(checks[25]).toBeDisabled();
  expect(screen.getByText("Review pairs (25)")).toBeEnabled();
  update(4,true);
  expect(screen.getByText("Review pairs (25)")).toBeDisabled();
  expect(screen.getByLabelText("Preview row 1")).toBeEnabled();
});

it("links only the exact workspace artifact when ligand names coincide", async () => {
  const entries = ["left", "right"].map(id => molecularEntry(id, "Duplicate", "ligand"));
  const rows = entries.map((entry, i) => ({
    ...pose, ordinal: i + 1, source: entry.id,
    evidence: { id: entry.id, input: "library", ordinal: i, entry_id: entry.id,
      artifact_id: i ? "old" : entry.current_artifact_id },
  }));
  setup(Response.json({ ...page, rows }), molecularProject(entries));
  expect(await screen.findByRole("button", { name: "Select ligand Duplicate (left)" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Select ligand Duplicate (right)" })).toBeNull();
  expect(screen.getByText(/Entry changed or unavailable/)).toBeVisible();
  fireEvent.click(screen.getByLabelText("Select pair from row 1"));
  fireEvent.click(screen.getByText("Review pairs (1)"));
  expect(screen.getByText(/Duplicate \(left\)/)).toBeVisible();
});
