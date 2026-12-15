import { SelectionToolsTask } from "../components/SelectionToolsTask";
import { createSelectionOperationCompute } from "../selection/computeOperation";
import { SelectionOperationSession } from "../selection/operationSession";
import { useSelectionStore } from "../store/selection";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Project, StructureProjection } from "../api/types";
import { LigandInformationPanel } from "../components/LigandInformationPanel";
import { ViewerMeasurements } from "../components/ViewerMeasurements";
import { MeasurementSession } from "../measurements/session";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import * as Tooltip from "@radix-ui/react-tooltip";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { afterEach, expect, it, vi } from "vitest";

import { canonicalSelection, emptySelection } from "../selection/selection";
import { isCompleteProjection, structureQueryKey } from "../structures/query";
import { molecularEntry, molecularProject, proteinProjection } from "./molecular-fixtures";

// Saved facts use the sole production tool and its exact-source observer boundary.
function MeasurementWorkspace({ project, client, information = "Ligand information body" }: {
  project: Project; client: QueryClient; information?: string;
}) {
  const current = useRef(project); current.current = project;
  const [session] = useState(() => new MeasurementSession({
    context: () => ({ project: current.current, activeProjectId: current.current.id,
      selectionProjectId: current.current.id, projectEpoch: 0, paused: false, busy: false }),
    structures: references => new Map(references.flatMap(reference => {
      const entry = current.current.entries.find(value => value.id === reference.structure_id);
      const state = client.getQueryState<StructureProjection>(structureQueryKey(current.current.id, reference.structure_id, entry?.current_artifact_id));
      return state?.status === "success" && isCompleteProjection(state.data, reference.structure_id, entry?.current_artifact_id)
        ? [[reference.structure_id, state.data.structure] as const] : [];
    })), create: () => Promise.resolve("current"),
  }));
  useLayoutEffect(() => { session.guardContext(); }, [project, session]);
  useEffect(() => () => { session.close(); }, [session]);
  return <>
    <LigandInformationPanel project={project}><p>{information}</p></LigandInformationPanel>
    <button type="button" onClick={() => { session.open(); }}>Measurements</button>
    <ViewerMeasurements session={session} project={project} sceneAvailable={false} busy={false}
      inspection={{ projectId: project.id, viewer: undefined, sources: [], selection: emptySelection(), order: null,
        structures: new Map(), entries: project.entries, paused: false, onOrder: () => undefined }}
      onUpdate={() => Promise.resolve()} onDelete={() => Promise.resolve()} onSelect={() => undefined} onReturnFocus={() => undefined} />
  </>;
}

function measurementWorkspace(project: Project, client: QueryClient, information?: string) {
  return <QueryClientProvider client={client}><Tooltip.Provider>
    <MeasurementWorkspace project={project} client={client} information={information} />
  </Tooltip.Provider></QueryClientProvider>;
}
async function openSavedMeasurement(name = "Saved distance") {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Measurements" }));
  await user.click(screen.getByRole("button", { name: /^Saved measurements/ }));
  await user.click(screen.getByRole("button", { name: `Inspect measurement ${name}` }));
}
const savedValue = () => screen.getByRole("button", { name: "Inspect measurement Saved distance" });

const sessions: SelectionOperationSession[] = [];
const clients: QueryClient[] = [];
afterEach(() => { cleanup(); sessions.splice(0).forEach(session => session.dispose()); useSelectionStore.getState().setProject(null); clients.splice(0).forEach(client => client.clear()); vi.restoreAllMocks(); });

function selectionTask(project: Project, client: QueryClient) {
  client.setQueryData(["project", project.id], project);
  useSelectionStore.getState().setProject(project.id);
  useSelectionStore.getState().replace(canonicalSelection(project.entries.map(entry => ({ structure_id: entry.id, atom_id: 1 })), "atom", "viewer"));
  const session = new SelectionOperationSession({ readContext: () => ({ activeProjectId: project.id,
    project: client.getQueryData<Project>(["project", project.id]), selectionProjectId: useSelectionStore.getState().projectId,
    projectEpoch: useSelectionStore.getState().projectEpoch, selection: useSelectionStore.getState().selection }) });
  session.activate(); session.open(); sessions.push(session);
  return <QueryClientProvider client={client}><Tooltip.Provider><SelectionToolsTask session={session}
    compute={createSelectionOperationCompute(client)} project={project} open visit={{}} onClose={() => undefined}
    onPicking={value => useSelectionStore.getState().setPickingGranularity(value)} /></Tooltip.Provider></QueryClientProvider>;
}

it("keeps inspector projection work linear across 100 and 1000 included eligible entries", async () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(QueryObserver.prototype, "trackProp");
  if (!originalDescriptor || typeof originalDescriptor.value !== "function") throw new Error("Query property tracking is unavailable");
  const originalTrackProp = originalDescriptor.value as QueryObserver["trackProp"];
  const samples: { entries: number; trackedProperties: number; entryIdReads: number }[] = [];
  let trackedProperties = 0;
  // Count actual library work without retaining millions of mock call records.
  QueryObserver.prototype.trackProp = function (key) { trackedProperties++; originalTrackProp.call(this, key); };
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected molecular read"));
  try {
    for (const count of [100, 1000]) {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
      clients.push(client);
      const entries = Array.from({ length: count }, (_, index) => ({
        ...molecularEntry(`protein-${index}`, `Protein ${index}`, "protein"), visible: true,
      }));
      const project = molecularProject(entries);
      for (const entry of entries) {
        const projection = proteinProjection();
        projection.entry_id = entry.id;
        projection.artifact_id = entry.current_artifact_id!;
        client.setQueryData(structureQueryKey(project.id, entry.id, entry.current_artifact_id), projection);
      }
      let entryIdReads = 0;
      for (const entry of entries) {
        const id = entry.id;
        Object.defineProperty(entry, "id", { enumerable: true, get: () => { entryIdReads++; return id; } });
      }
      trackedProperties = 0;
      render(selectionTask(project, client));
      await act(async () => { await Promise.resolve(); });
      expect(screen.getByRole("dialog", { name: "Selection tools" })).toBeVisible();
      const summary = screen.getByLabelText("Current selection summary");
      expect(summary).toHaveTextContent(`Atoms${count}`); expect(summary).toHaveTextContent(`Residues${count}`);
      expect(summary).toHaveTextContent(`Chains${count}`); expect(summary).toHaveTextContent(`Structures${count}`);
      const observed = client.getQueryCache().findAll({ queryKey: ["structure", project.id] });
      expect(observed).toHaveLength(count);
      // The retained task reads exact current cache facts without one observer per entry.
      expect(observed.every(query => query.getObserversCount() === 0)).toBe(true);
      samples.push({ entries: count, trackedProperties, entryIdReads });
      cleanup();
      client.clear();
    }
    expect(fetch).not.toHaveBeenCalled();
    console.info("Inspector projection work", JSON.stringify(samples));
    for (const sample of samples) {
      expect(sample.trackedProperties, JSON.stringify(samples)).toBeLessThanOrEqual(sample.entries * 16);
      expect(sample.entryIdReads, JSON.stringify(samples)).toBeLessThanOrEqual(sample.entries * 30);
    }
  } finally { Object.defineProperty(QueryObserver.prototype, "trackProp", originalDescriptor); }
}, 20_000);

function measuredProject(id: string, artifact = "current-hidden") {
  const entry = { ...molecularEntry("hidden", "Hidden protein", "protein"), visible: true, current_artifact_id: artifact };
  const project = { ...molecularProject([entry]), id };
  project.measurements = [{ id: "saved", name: "Saved distance", kind: "distance", visible: true,
    atom_references: [1, 2].map(atom_id => ({ structure_id: entry.id, atom_id })), warnings: [],
    created_at: project.created_at, modified_at: project.modified_at }];
  return project;
}

function projection(artifact: string, distance: number) {
  const value = proteinProjection();
  value.entry_id = "hidden"; value.artifact_id = artifact;
  value.structure.atoms[0] = { ...value.structure.atoms[0], coordinates: [0, 0, 0] };
  value.structure.atoms[1] = { ...value.structure.atoms[1], coordinates: [0, 0, distance] };
  return value;
}

function queryClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(client); return client;
}



it("keeps included-source seed, completion, retained-data failure and recovery notifications", async () => {
  const client = queryClient(), project = measuredProject("project-a", "old");
  client.setQueryData(structureQueryKey(project.id, "hidden", "old"), projection("old", 3));
  const fetch = vi.spyOn(globalThis, "fetch");
  let release!: (response: Response) => void;
  fetch.mockImplementation(() => new Promise(resolve => { release = resolve; }));
  const view = render(measurementWorkspace(project, client));
  await openSavedMeasurement();
  expect(savedValue()).toHaveTextContent("3.00 Å");
  const next = measuredProject(project.id, "new"), key = structureQueryKey(project.id, "hidden", "new");
  const seed = { ...projection("new", 5), projection_state: "coordinate-seed" as const };
  act(() => { client.setQueryData(key, seed); });
  view.rerender(measurementWorkspace(next, client));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(savedValue()).toHaveTextContent("Unavailable");
  const complete = projection("new", 5);
  await act(async () => { release(new Response(JSON.stringify(complete), { status: 200 })); await Promise.resolve(); });
  await waitFor(() => expect(savedValue()).toHaveTextContent("5.00 Å"));
  fetch.mockRejectedValue(new Error("Physical source unavailable"));
  await act(async () => { await client.refetchQueries({ queryKey: key, exact: true }); });
  expect(client.getQueryData(key)).toEqual(complete);
  await waitFor(() => expect(savedValue()).toHaveTextContent("Unavailable"));
  act(() => { client.setQueryData(key, complete); });
  await waitFor(() => expect(savedValue()).toHaveTextContent("5.00 Å"));
});

it("rejects held prior-project work through project ABA and entry removal", async () => {
  const client = queryClient(), first = measuredProject("project-a", "old");
  let release!: (response: Response) => void;
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(resolve => { release = resolve; }));
  const view = render(measurementWorkspace(first, client));
  await openSavedMeasurement();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(savedValue()).toHaveTextContent("Unavailable");
  const second = measuredProject("project-b", "other");
  client.setQueryData(structureQueryKey(second.id, "hidden", "other"), projection("other", 7));
  view.rerender(measurementWorkspace(second, client));
  await openSavedMeasurement();
  await waitFor(() => expect(savedValue()).toHaveTextContent("7.00 Å"));
  const returned = measuredProject(first.id, "new");
  client.setQueryData(structureQueryKey(returned.id, "hidden", "new"), projection("new", 9));
  view.rerender(measurementWorkspace(returned, client));
  await openSavedMeasurement();
  await waitFor(() => expect(savedValue()).toHaveTextContent("9.00 Å"));
  await act(async () => { release(new Response(JSON.stringify(projection("old", 3)), { status: 200 })); await Promise.resolve(); });
  expect(savedValue()).toHaveTextContent("9.00 Å");
  expect(client.getQueryData(structureQueryKey(first.id, "hidden", "old"))).toBeUndefined();
  view.rerender(measurementWorkspace({ ...returned, entries: [] }, client));
  await waitFor(() => expect(savedValue()).toHaveTextContent("Unavailable"));
  expect(screen.getByText("Import a structure to view ligand information.")).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1);
});


it("keeps duplicate labels separate and releases replaced saved-measurement source observers", async () => {
  const client = queryClient(), project = measuredProject("duplicate-labels", "first-current");
  const second = { ...project.entries[0], id: "second", current_artifact_id: "second-current" };
  project.entries.push(second);
  project.measurements.push({ ...project.measurements[0], id: "other",
    atom_references: [1, 2].map(atom_id => ({ structure_id: second.id, atom_id })) });
  client.setQueryData(structureQueryKey(project.id, "hidden", "first-current"), projection("first-current", 3));
  client.setQueryData(structureQueryKey(project.id, second.id, "second-current"), { ...projection("second-current", 7), entry_id: second.id });
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected molecular read"));
  const view = render(measurementWorkspace(project, client)), user = userEvent.setup();
  await openSavedMeasurement("Saved distance (saved)");
  const firstValue = () => screen.getByRole("button", { name: "Inspect measurement Saved distance (saved)" });
  const secondValue = () => screen.getByRole("button", { name: "Inspect measurement Saved distance (other)" });
  await waitFor(() => expect(firstValue()).toHaveTextContent("3.00 Å"));
  await user.click(secondValue());
  await waitFor(() => expect(secondValue()).toHaveTextContent("7.00 Å"));
  const observers = (entryId: string, artifact: string) => client.getQueryCache()
    .find({ queryKey: structureQueryKey(project.id, entryId, artifact), exact: true })?.getObserversCount() ?? 0;
  expect(observers("hidden", "first-current")).toBe(0);
  expect(observers(second.id, "second-current")).toBe(1);
  const replacement = { ...project, revision: project.revision + 1,
    entries: project.entries.map(entry => entry.id === second.id ? { ...entry, current_artifact_id: "replacement" } : entry) };
  act(() => { client.setQueryData(structureQueryKey(project.id, second.id, "replacement"), { ...projection("replacement", 9), entry_id: second.id }); });
  view.rerender(measurementWorkspace(replacement, client));
  await waitFor(() => expect(secondValue()).toHaveTextContent("9.00 Å"));
  expect(observers(second.id, "second-current")).toBe(0);
  expect(observers(second.id, "replacement")).toBe(1);
  expect(fetch).not.toHaveBeenCalled();
  expect(replacement.measurements.map(value => value.atom_references)).toEqual(project.measurements.map(value => value.atom_references));
});
