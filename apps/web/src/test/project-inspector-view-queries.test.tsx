import userEvent from "@testing-library/user-event";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Project, StructureProjection } from "../api/types";
import { LigandInformationPanel } from "../components/LigandInformationPanel";
import { ViewerMeasurements } from "../components/ViewerMeasurements";
import { MeasurementSession } from "../measurements/session";
import * as Tooltip from "@radix-ui/react-tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { emptySelection } from "../selection/selection";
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

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("preserves exact-source qualification and deferred reads across ligand/tools visits", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const entry = { ...molecularEntry("hidden", "Hidden protein", "protein"), visible: false, current_artifact_id: "current" };
  const project = molecularProject([entry]);
  project.measurements = [{ id: "saved", name: "Saved distance", kind: "distance", visible: true,
    atom_references: [1, 2].map(atom_id => ({ structure_id: entry.id, atom_id })), warnings: [],
    created_at: project.created_at, modified_at: project.modified_at }];
  const complete = proteinProjection();
  complete.entry_id = entry.id; complete.artifact_id = entry.current_artifact_id;
  complete.structure.atoms[0] = { ...complete.structure.atoms[0], coordinates: [0, 0, 0] };
  complete.structure.atoms[1] = { ...complete.structure.atoms[1], coordinates: [0, 0, 5] };
  const key = structureQueryKey(project.id, entry.id, entry.current_artifact_id);
  client.setQueryData(key, { ...complete, projection_state: "coordinate-seed" as const });
  let release!: (response: Response) => void;
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(resolve => { release = resolve; }));
  const tree = (information = "Ligand information body") => measurementWorkspace(project, client, information);
  const rendered = render(tree());
  try {
    await act(async () => { await Promise.resolve(); });
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText("Ligand information body")).toBeVisible();
    await openSavedMeasurement();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(fetch.mock.calls[0][0]).toBe(`/api/v1/projects/${project.id}/entries/${entry.id}/structure?expected_artifact_id=${entry.current_artifact_id}`);
    expect(savedValue()).toHaveTextContent("Unavailable");
    await act(async () => { release(new Response(JSON.stringify(complete), { status: 200 })); await Promise.resolve(); });
    await waitFor(() => expect(savedValue()).toHaveTextContent("5.00 Å"));
    fetch.mockRejectedValue(new Error("Source read failed"));
    await act(async () => { await client.refetchQueries({ queryKey: key, exact: true }); });
    expect(client.getQueryData(key)).toEqual(complete);
    await waitFor(() => expect(savedValue()).toHaveTextContent("Unavailable"));
    // Information visits are independent; they cannot reopen or requalify the tool source.
    rendered.rerender(tree("Another ligand information visit"));
    expect(screen.getByRole("dialog", { name: "Measurements" })).toBeVisible();
    expect(savedValue()).toHaveTextContent("Unavailable");
    expect(fetch).toHaveBeenCalledTimes(2);
    fetch.mockImplementation(() => new Promise(resolve => { release = resolve; }));
    let recovery!: Promise<void>;
    act(() => { recovery = client.refetchQueries({ queryKey: key, exact: true }); });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    rendered.rerender(tree("Third information visit"));
    expect(savedValue()).toHaveTextContent("Unavailable");
    await act(async () => { release(new Response(JSON.stringify(complete), { status: 200 })); await recovery; });
    await waitFor(() => expect(savedValue()).toHaveTextContent("5.00 Å"));
    expect(fetch).toHaveBeenCalledTimes(3);
  } finally { client.clear(); }
});
