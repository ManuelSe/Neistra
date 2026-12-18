import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { Entry } from "../api/types";
import { SurfaceCreateForm } from "../components/SurfaceCreateForm";
import { SurfaceEditor } from "../components/SurfaceEditor";
import { createSurfaceManagerSession } from "../surfaces/surfaceManagerSession";
import { molecularEntry, proteinProjection, surfaceObject } from "./molecular-fixtures";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const response = (entry: Entry, candidates: { label: string; atom_ids: number[] }[]) =>
  Response.json({ entry_id: entry.id, artifact_id: entry.current_artifact_id, candidates });

function ligand(id: string) {
  const entry = molecularEntry(id, id, "ligand");
  entry.atom_ids = [10, 11, 12, 13];
  const active = { ...entry.ligand_designation, source_artifact_id: entry.current_artifact_id, instance_id: "first",
    atom_ids: [10, 11], status: "resolved" as const };
  entry.ligand_assignments = [active, { ...active, atom_ids: [12, 13], instance_id: "other" }];
  entry.ligand_designation = active;
  return entry;
}

const refs = (entry: Entry, ...ids: number[]) => ids.map(atom_id => ({ structure_id: entry.id, atom_id }));
function fixture() {
  const receptor = molecularEntry("protein", "Protein", "protein"), seed = ligand("first");
  const projection = proteinProjection();
  const props = { entries: [receptor, seed], request: { id: "one", kind: "pocket" as const, selection: refs(seed, 10) },
    busy: false, selection: refs(seed, 10), onCancel: vi.fn(), onCreate: vi.fn().mockResolvedValue(undefined),
    loadPocketStructures: vi.fn().mockResolvedValue(new Map([[receptor.id, projection]])) };
  return { receptor, seed, projection, props, user: userEvent.setup() };
}

it("prefers a whole selected assignment over the active one and preserves it across live selection changes", async () => {
  const { props, seed, user } = fixture();
  props.request.selection = refs(seed, 13, 12);
  const view = render(<SurfaceCreateForm {...props} />);
  expect(await screen.findByLabelText("Pocket mode")).toHaveValue("pocket-v2");
  expect(screen.getByLabelText("Ligand seed")).toHaveDisplayValue(/Assigned .*atom #12/);
  expect(screen.getByRole("button", { name: "Use current selection" })).toBeDisabled();
  view.rerender(<SurfaceCreateForm {...props} selection={refs(seed, 10, 11)} />);
  await user.click(screen.getByRole("button", { name: "Create pocket" }));
  expect(props.onCreate).toHaveBeenCalledWith([{ entry_id: "protein", source: { kind: "pocket", profile: "pocket-v2",
    radius: 5, seed_atom_references: refs(seed, 12, 13) } }]);
  await user.click(screen.getByRole("button", { name: "Use current selection" }));
  expect(screen.getByLabelText("Ligand seed")).toHaveDisplayValue(/Active .*atom #10/);
});

it("prefers a complete unassigned molecule but keeps fragment capture independent", async () => {
  const { props, receptor, projection, user } = fixture();
  projection.hierarchy.components.push({ ...projection.hierarchy.components[0], id: "lig", category: "ligand",
    display_label: "Site ligand", atom_ids: [2, 3], residue_ids: [] });
  props.request.selection = refs(receptor, 3, 2);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(receptor, [{ label: "Site ligand", atom_ids: [2, 3] }])));
  render(<SurfaceCreateForm {...props} projectId="p" />);
  expect(await screen.findByLabelText("Ligand seed")).toHaveDisplayValue(/Selection · Site ligand/);
  await user.selectOptions(screen.getByLabelText("Ligand seed"), "1");
  await user.click(screen.getByRole("button", { name: "Selected atoms" }));
  await user.click(screen.getByRole("button", { name: "Create fragment" }));
  expect(props.onCreate).toHaveBeenCalledWith([{ entry_id: "protein", source: { kind: "fragment", profile: "molecular-v1", atom_ids: [2, 3] } }]);
});

it("requires a choice across active entries and never redirects the seed after exclusion", async () => {
  const { props, receptor, seed, user } = fixture(), other = ligand("second");
  const entries = [receptor, seed, other];
  const view = render(<SurfaceCreateForm {...props} entries={entries} />);
  expect(await screen.findByText("Choose a ligand seed.")).toBeVisible();
  await user.selectOptions(screen.getByLabelText("Ligand seed"), "3");
  expect(screen.getByRole("button", { name: "Create pocket" })).toBeEnabled();
  view.rerender(<SurfaceCreateForm {...props} />);
  expect(await screen.findByText(/Captured ligand unavailable/)).toBeVisible();
  view.rerender(<SurfaceCreateForm {...props} entries={entries} />);
  await screen.findByText(/Captured ligand unavailable/);
  expect(screen.getByRole("button", { name: "Create pocket" })).toBeDisabled();
});

it("uses the active seed for a partial selection and keeps it after active switching until recapture", async () => {
  const { props, receptor, seed, user } = fixture();
  receptor.viewer_settings.surface_objects = [surfaceObject("enabled", { kind: "entry" })];
  const view = render(<SurfaceCreateForm {...props} />);
  expect(await screen.findByLabelText("Ligand seed")).toHaveDisplayValue(/Active .*atom #10/);
  expect(screen.getByText(/Other surfaces switched on: entry surface/)).toBeVisible();
  view.rerender(<SurfaceCreateForm {...props} entries={[receptor, { ...seed, ligand_designation: seed.ligand_assignments![1] }]} />);
  expect(screen.getByLabelText("Ligand seed")).toHaveDisplayValue(/Assigned .*atom #10/);
  await user.click(screen.getByRole("button", { name: "Create pocket" }));
  expect(props.onCreate).toHaveBeenCalledWith([{ entry_id: "protein", source: { kind: "pocket", profile: "pocket-v2",
    radius: 5, seed_atom_references: refs(seed, 10, 11) } }]);
});

it("stages explicit assignment recapture and radius edits without downgrading a lining surface", async () => {
  const { receptor, seed, projection, user } = fixture();
  const surface = surfaceObject("lining", { kind: "pocket", profile: "pocket-v2", radius: 6, seed_atom_references: refs(seed, 10, 11) });
  receptor.viewer_settings.surface_objects = [surface];
  const onSave = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(receptor, [])));
  render(<SurfaceEditor projectId="p" session={createSurfaceManagerSession("p")} surface={surface}
    entry={receptor} entries={[receptor, seed]} selection={refs(receptor, 1)} busy={false} onSave={onSave}
    load={vi.fn().mockResolvedValue(projection)} />);
  await user.click(screen.getByText("Source", { exact: true }));
  await waitFor(() => expect(screen.getByLabelText("Ligand seed")).toHaveDisplayValue(/Active/));
  expect(screen.getByRole("button", { name: "Capture seeds from selection" })).toBeDisabled();
  await user.selectOptions(screen.getByLabelText("Ligand seed"), "1");
  await user.clear(screen.getByLabelText("Surface pocket radius"));
  await user.type(screen.getByLabelText("Surface pocket radius"), "6.5");
  expect(onSave).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Apply source" }));
  expect(onSave).toHaveBeenCalledWith({ source: { kind: "pocket", profile: "pocket-v2", radius: 6.5,
    seed_atom_references: refs(seed, 12, 13) } });
});

it("uses a second exact molecule within one display component and rejects the union", async () => {
  const { props, seed, user } = fixture();
  seed.ligand_assignments = [seed.ligand_designation];
  const candidates = [{ label: "CC", atom_ids: [10, 11] }, { label: "CO", atom_ids: [12, 13] }];
  const fetch = vi.fn().mockResolvedValue(response(seed, candidates));
  vi.stubGlobal("fetch", fetch);
  props.request.selection = refs(seed, 13, 12);
  props.selection = refs(seed, 10, 11, 12, 13);
  const view = render(<SurfaceCreateForm {...props} projectId="p" />);
  expect(await screen.findByLabelText("Ligand seed")).toHaveDisplayValue(/Selection · CO/);
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/v1/projects/p/entries/first/pocket-seeds?expected_artifact_id=current-first",
    expect.anything());
  expect(screen.getByRole("button", { name: "Use current selection" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Create pocket" }));
  expect(props.onCreate).toHaveBeenCalledWith([{ entry_id: "protein", source: { kind: "pocket", profile: "pocket-v2",
    radius: 5, seed_atom_references: refs(seed, 12, 13) } }]);
  view.rerender(<SurfaceCreateForm {...props} selection={refs(seed, 10, 11)} projectId="p" />);
  await user.click(screen.getByRole("button", { name: "Use current selection" }));
  expect(screen.getByLabelText("Ligand seed")).toHaveDisplayValue(/Active/);
});

it("blocks active fallback on stale inventory until a successful explicit retry", async () => {
  const { props, seed, user } = fixture();
  const fetch = vi.fn().mockResolvedValueOnce(response({ ...seed, current_artifact_id: "obsolete" }, []))
    .mockResolvedValueOnce(response(seed, []));
  vi.stubGlobal("fetch", fetch);
  render(<SurfaceCreateForm {...props} projectId="p" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("could not be verified");
  expect(screen.getByRole("button", { name: "Create pocket" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Retry ligand check" }));
  expect(await screen.findByLabelText("Ligand seed")).toHaveDisplayValue(/Active/);
});

it("aborts checks on exclusion and never fetches an excluded selection", async () => {
  const { props, seed, receptor } = fixture();
  let signal: AbortSignal | undefined;
  const fetch = vi.fn((_path: string, init: RequestInit) => {
    signal = init.signal ?? undefined;
    return new Promise<Response>(() => {});
  });
  vi.stubGlobal("fetch", fetch);
  const view = render(<SurfaceCreateForm {...props} projectId="p" />);
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  view.rerender(<SurfaceCreateForm {...props} projectId="p" entries={[receptor]} />);
  await waitFor(() => expect(signal?.aborted).toBe(true));
  view.rerender(<SurfaceCreateForm {...props} entries={[receptor]} selection={refs(seed, 12)} projectId="p" />);
  expect(fetch).toHaveBeenCalledOnce();
  expect(screen.getByRole("button", { name: "Create pocket" })).toBeDisabled();
});

it("stages only an exact API molecule on recapture without loading a second structure", async () => {
  const { receptor, seed, projection, user } = fixture();
  seed.ligand_assignments = [seed.ligand_designation];
  const surface = surfaceObject("lining", { kind: "pocket", profile: "pocket-v2", radius: 6, seed_atom_references: refs(seed, 10, 11) });
  receptor.viewer_settings.surface_objects = [surface];
  const onSave = vi.fn().mockResolvedValue(undefined), load = vi.fn().mockResolvedValue(projection);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(seed, [{ label: "CO", atom_ids: [12, 13] }])));
  render(<SurfaceEditor projectId="p" session={createSurfaceManagerSession("p")} surface={surface}
    entry={receptor} entries={[receptor, seed]} selection={refs(seed, 13, 12)} busy={false} onSave={onSave} load={load} />);
  await user.click(screen.getByText("Source", { exact: true }));
  const capture = screen.getByRole("button", { name: "Capture seeds from selection" });
  await waitFor(() => expect(capture).toBeEnabled());
  await user.click(capture);
  await user.click(screen.getByRole("button", { name: "Apply source" }));
  expect(load).toHaveBeenCalledExactlyOnceWith(receptor.id);
  expect(onSave).toHaveBeenCalledWith({ source: { kind: "pocket", profile: "pocket-v2", radius: 6,
    seed_atom_references: refs(seed, 12, 13) } });
});

it("does not fetch for an exact assignment and retires a pending unassigned request on close", async () => {
  const { props, seed } = fixture();
  let signal: AbortSignal | undefined;
  const fetch = vi.fn((_path: string, init: RequestInit) => {
    signal = init.signal ?? undefined;
    return new Promise<Response>(() => {});
  });
  vi.stubGlobal("fetch", fetch);
  props.request.selection = props.selection = refs(seed, 10, 11);
  const view = render(<SurfaceCreateForm {...props} projectId="p" />);
  await screen.findByLabelText("Ligand seed");
  expect(fetch).not.toHaveBeenCalled();
  view.rerender(<SurfaceCreateForm {...props} projectId="p" selection={refs(seed, 10)} />);
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  view.unmount();
  expect(signal?.aborted).toBe(true);
});
