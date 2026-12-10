import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Project, StructureProjection } from "../api/types";
import { LigandInformationPanel } from "../components/LigandInformationPanel";
import { ViewerMeasurements } from "../components/ViewerMeasurements";
import { MeasurementSession } from "../measurements/session";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as Tooltip from "@radix-ui/react-tooltip";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

const clients: QueryClient[] = [];
afterEach(() => { cleanup(); clients.splice(0).forEach(client => client.clear()); vi.restoreAllMocks(); });

it("makes the retained inspector measurement unavailable after a failed current-source recheck", async () => {
  const source = proteinProjection();
  source.structure.atoms[0] = { ...source.structure.atoms[0], coordinates: [0, 0, 0] };
  source.structure.atoms[1] = { ...source.structure.atoms[1], coordinates: [0, 0, 3] };
  const project = molecularProject([molecularEntry("protein", "Protein", "protein")]);
  project.measurements = [{ id: "saved", name: "Saved distance", kind: "distance", visible: true,
    atom_references: [1, 2].map(atom_id => ({ structure_id: "protein", atom_id })), warnings: [],
    created_at: project.created_at, modified_at: project.modified_at }];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const key = structureQueryKey(project.id, "protein", project.entries[0].current_artifact_id);
  client.setQueryData(key, source);
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Current coordinates unavailable"));
  render(measurementWorkspace(project, client));
  await openSavedMeasurement();
  await waitFor(() => expect(savedValue()).toHaveTextContent("3.00 Å"));
  await act(async () => { await client.refetchQueries({ queryKey: key, exact: true }); });
  expect(client.getQueryState(key)?.status).toBe("error");
  expect(client.getQueryData(key)).toBe(source);
  await waitFor(() => expect(savedValue()).toHaveTextContent("Unavailable"));
  expect(project.measurements).toHaveLength(1);
  act(() => { client.setQueryData(key, { ...source }); });
  await waitFor(() => expect(savedValue()).toHaveTextContent("3.00 Å"));
});
