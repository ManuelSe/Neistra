import * as Tooltip from "@radix-ui/react-tooltip";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { TrajectoryDescriptor, TrajectorySource } from "../api/types";
import { TrajectoryDialog } from "../trajectory/TrajectoryDialog";
import { molecularProject } from "./molecular-fixtures";

const topology: TrajectorySource = { id: "top", mode: "link", name: "model.pdb", sha256: "", size: 4 };
const segment: TrajectorySource = { ...topology, mode: "copy", id: "seg", name: "run.xtc" };
const preview: TrajectoryDescriptor = { topology, segments: [segment], atom_count: 8, frame_count: 11,
  duration_ps: 100, timing: "recorded", warnings: ["Unknown order"] };
const project = molecularProject();
const entry = { ...project.entries[0], trajectory: preview };
const files = [new File(["test"], topology.name), new File(["test"], segment.name)];

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function setup(options: { relink?: boolean; files?: File[]; hold?: boolean; multi?: boolean } = {}) {
  const segment2 = { ...segment, id: "two", name: "later.dcd" };
  const sources = options.relink ? { topology, segment, ...(options.multi && { segment2 }) } : {};
  const recording = options.multi ? { ...preview, segments: [segment, segment2],
    segment_frames: [11, 5], frame_count: 16, seams: ["overlap"] } : preview;
  const bodies: Record<string, unknown> = {};
  const draft = { id: "draft", link_available: true, sources };
  const requests: string[] = [];
  const imported = vi.fn();
  const close = vi.fn();
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => {
    const action = url.split("/drafts")[1] || "/start";
    if (typeof init.body === "string") bodies[action] = JSON.parse(init.body) as unknown;
    requests.push(init.method + " " + action);
    if (action === "/draft/validate" && options.hold) return new Promise<Response>(() => undefined);
    if (action === "/draft/commit") return Promise.resolve(Response.json({ ...project, entries: [entry] }));
    if (action.includes("topology")) Object.assign(sources, { topology });
    if (action.includes("segment2")) Object.assign(sources, { segment2 });
    else if (action.includes("segment")) Object.assign(sources, { segment });
    return Promise.resolve(Response.json({ ...draft, preview: action === "/draft/validate" ? recording : null }));
  }));
  render(<Tooltip.Provider><TrajectoryDialog project={project} files={options.files} entry={options.relink ? { ...entry, trajectory: recording } : undefined}
    onImported={imported} onClose={close} assertWritable={vi.fn()} writeBlocked={false} /></Tooltip.Provider>);
  return { requests, bodies, imported, close, user: userEvent.setup() };
}

it("requires explicit correction of duplicate files before uploading and reviewing", async () => {
  const { requests, imported, user } = setup({ files: [...files, files[0]] });
  const validate = screen.getByRole("button", { name: "Validate" });
  expect(validate).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("Choose one topology");
  const picker = await screen.findByLabelText("Topology file");
  await waitFor(() => expect(picker).toBeEnabled());
  await user.upload(picker, files[0]);
  expect(screen.getByText("Copy 8 B into project storage")).toBeVisible();
  expect(requests).toEqual(["POST /start"]);
  await user.click(validate);
  expect(await screen.findByText("Unknown order")).toBeVisible();
  expect(screen.getByText("8 atoms · 11 frames")).toBeVisible();
  expect(screen.getByText(/0.1 ns/)).toBeVisible();
  expect(imported).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Import trajectory" }));
  await waitFor(() => expect(imported).toHaveBeenCalledWith(expect.objectContaining({ entries: [entry] }), entry.id));
  cleanup();
  expect(requests).toEqual(["POST /start", "PUT /draft/copy/topology?name=model.pdb",
    "PUT /draft/copy/segment?name=run.xtc", "POST /draft/validate", "POST /draft/commit"]);
});

it("replaces just one binding and invalidates its preview after correction", async () => {
  const { requests, user } = setup({ relink: true });
  await user.click(await screen.findByRole("button", { name: "Validate" }));
  await screen.findByRole("button", { name: "Save links" });
  await user.selectOptions(screen.getByLabelText("Topology storage"), "link");
  expect(screen.queryByRole("button", { name: "Save links" })).toBeNull();
  await user.type(screen.getByLabelText("Topology path"), "new/model.pdb");
  await user.click(screen.getByRole("button", { name: "Validate" }));
  await user.click(await screen.findByRole("button", { name: "Save links" }));
  expect(requests).toEqual(["POST /start", "POST /draft/validate", "POST /draft/link/topology",
    "POST /draft/validate", "POST /draft/commit"]);
});

it("accepts drops and cancels validation on Escape", async () => {
  const { requests, close, user } = setup({ hold: true });
  const path = await screen.findByLabelText("Trajectory path");
  fireEvent.drop(path, { dataTransfer: { files } });
  await user.click(screen.getByRole("button", { name: "Validate" }));
  await screen.findByText("Validating and indexing");
  await user.keyboard("{Escape}");
  expect(close).toHaveBeenCalledOnce();
  expect(requests.at(-1)).toBe("DELETE /draft");
});

it("stages files once, revalidates a new order and explicitly keeps both sides of a restart", async () => {
  const { user, bodies, requests } = setup({ files, multi: true });
  const add = screen.getByRole("button", { name: "Add segment" });
  await waitFor(() => expect(add).toBeEnabled());
  await user.click(add);
  await user.type(screen.getByLabelText("Segment 2 path"), "run/later.dcd");
  const validate = () => screen.getByRole("button", { name: "Validate" });
  const publish = () => screen.getByRole("button", { name: "Import trajectory" });
  await user.click(validate());
  expect(await screen.findByText(/Break before segment 2 · overlap/)).toBeVisible();
  expect(publish()).toBeDisabled();
  await user.click(screen.getByRole("checkbox"));
  expect(publish()).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Move segment 2 up" }));
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  await user.click(validate());
  expect(bodies["/draft/validate"]).toEqual({ segments: ["segment2", "segment"] });
  expect(publish()).toBeDisabled();
  await user.click(screen.getByRole("checkbox"));
  await user.click(publish());
  expect(bodies["/draft/commit"]).toEqual({ confirm_order: true });
  expect(requests.filter(url => url.includes("link/segment2"))).toHaveLength(1);
});

it("keeps the original sequence when replacing a later file", async () => {
  const { user, requests } = setup({ relink: true, multi: true });
  await screen.findByText(/later.dcd/);
  expect(screen.queryByRole("button", { name: /Move segment|Remove segment|Add segment/ })).toBeNull();
  await user.selectOptions(screen.getByLabelText("Segment 2 storage"), "link");
  await user.type(screen.getByLabelText("Segment 2 path"), "run/later.dcd");
  await user.click(screen.getByRole("button", { name: "Validate" }));
  expect(requests).toEqual(["POST /start", "POST /draft/link/segment2", "POST /draft/validate"]);
  expect(await screen.findByRole("button", { name: "Save links" })).toBeDisabled();
});

it("keeps a remaining source after removing the first of multiple dropped files", async () => {
  const later = new File(["data"], "later.dcd");
  const { user, bodies, requests } = setup({ files: [...files, later] });
  const remove = screen.getByRole("button", { name: "Remove segment 1" });
  await waitFor(() => expect(remove).toBeEnabled());
  await user.click(remove);
  await user.click(screen.getByRole("button", { name: "Validate" }));
  expect(requests).toContain("PUT /draft/copy/segment2?name=later.dcd");
  expect(bodies["/draft/validate"]).toEqual({ segments: ["segment2"] });
});
