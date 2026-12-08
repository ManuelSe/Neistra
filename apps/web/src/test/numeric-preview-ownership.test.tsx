import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, type ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "../App";
import { projectApi, workspacePresentationApi } from "../api/client";
import type { WorkspaceCanvas } from "../components/WorkspaceCanvas";
import { movementPreview } from "../coordinates/interactiveTransform";
import { canonicalSelection } from "../selection/selection";
import { useSelectionStore } from "../store/selection";
import { useWorkspaceStore } from "../store/workspace";
import { useEditingStore } from "../store/editing";
import { useMinimizationStore } from "../minimization/store";
import { structureQueryKey } from "../structures/query";
import { molecularProject, proteinProjection } from "./molecular-fixtures";

const seen = vi.hoisted(() => ({ preview: vi.fn(), props: null as ComponentProps<typeof WorkspaceCanvas> | null }));
vi.mock("../components/WorkspaceCanvas", () => ({
  WorkspaceCanvas: function Canvas(props: ComponentProps<typeof WorkspaceCanvas>) {
    seen.preview(props.coordinatePreview); seen.props = props;
    const { onRenderedMovementAtoms } = props;
    useEffect(() => {
      onRenderedMovementAtoms?.(() => [{ structure_id: "protein", atom_id: 1 }]);
    }, [onRenderedMovementAtoms]);
    return <><output data-testid="phase">{props.movement?.state.phase}</output>
      <button onClick={() => props.movement?.start()}>Transform selection</button>
      <button onClick={() => props.movement?.cancel()}>Cancel movement</button>
      <button onClick={() => void props.minimization?.begin()}>Set up minimization</button>
      <button onClick={() => props.minimization?.dismiss()}>Dismiss minimization</button></>;
  },
}));
vi.mock("../components/LigandInformationPanel", () => ({ LigandInformationPanel: () => null }));
vi.mock("../components/LowerPanel", () => ({ LowerPanel: () => null }));

beforeEach(() => {
  vi.restoreAllMocks(); localStorage.clear(); seen.preview.mockClear(); seen.props = null;
  useSelectionStore.getState().setProject(null); useEditingStore.getState().setProject(null); useMinimizationStore.getState().setProject(null);
  vi.spyOn(workspacePresentationApi, "read").mockResolvedValue({ schema_version: 1, revision: 0, camera: null, updated_at: null });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); useMinimizationStore.getState().setProject(null); });

async function setup() {
  const project = molecularProject(), projection = proteinProjection();
  const original = structuredClone(projection);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(["project", project.id], project);
  useWorkspaceStore.setState({ activeProjectId: project.id, mobilePanel: null, theme: "light" });
  let finish!: () => void, reads = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(input => {
    const path = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url, "http://localhost").pathname;
    if (path.endsWith("/entries/protein/structure")) {
      reads++;
      return new Promise<Response>(resolve => { finish = () => resolve(Response.json(projection)); });
    }
    if (path.endsWith("/artifacts/current-protein")) return Promise.resolve(Response.json(projection.structure));
    return Promise.resolve(Response.json(path.endsWith(`/projects/${project.id}`) ? project
      : path === "/api/v1/projects" ? [{ ...project, entry_count: project.entries.length }] : []));
  });
  const commit = vi.spyOn(projectApi, "transformSelection");
  render(<QueryClientProvider client={client}><App /></QueryClientProvider>);
  await waitFor(() => expect(document.querySelector(".project-switcher-label")).toHaveTextContent(project.name));
  act(() => useSelectionStore.getState().replace(canonicalSelection([{ structure_id: "protein", atom_id: 1 }])));
  return { project, projection, original, client, commit, finish: () => finish(), reads: () => reads };
}

it("discards a cancelled delayed movement capture and permits a fresh proposal without mutating canonical coordinates", async () => {
  const f = await setup(), user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Transform selection" }));
  await waitFor(() => expect(f.reads()).toBe(1));
  expect(screen.getByTestId("phase")).toHaveTextContent("loading");
  await user.click(screen.getByRole("button", { name: "Cancel movement" }));
  await waitFor(() => expect(screen.getByTestId("phase")).toHaveTextContent("idle"));
  await act(async () => { f.finish(); await Promise.resolve(); });
  await waitFor(() => expect(f.client.getQueryData(structureQueryKey(f.project.id, "protein", "current-protein"))).toEqual(f.original));
  expect(seen.props!.movement!.state.capture).toBeNull();
  expect(seen.preview.mock.calls.every(([preview]) => preview == null)).toBe(true);

  await user.click(screen.getByRole("button", { name: "Transform selection" }));
  await waitFor(() => expect(screen.getByTestId("phase")).toHaveTextContent("active"));
  act(() => seen.props!.movement!.update({ rotation: [0, 0, 0, 1], translation: [1, 0, 0] }));
  const state = seen.props!.movement!.state;
  // This is the retained movement proposal model, not a removed Root preview hook.
  expect(movementPreview(state.capture!, state.pose)).toEqual([{ entry_id: "protein", artifact_id: "preview", atom_ids: [1], coordinates: [[1, 0, 0]] }]);
  expect(state.capture!.originals[0].coordinates).toEqual([[0, 0, 0]]);
  expect(f.projection).toEqual(f.original);
  expect(f.client.getQueryData(structureQueryKey(f.project.id, "protein", "current-protein"))).toEqual(f.original);
  await user.click(screen.getByRole("button", { name: "Cancel movement" }));
  expect(screen.getByTestId("phase")).toHaveTextContent("idle");
  expect(seen.props!.movement!.state.capture).toBeNull();
  expect(f.commit).not.toHaveBeenCalled();
  expect(f.client.getQueryData(["project", f.project.id])).toEqual(f.project);
  f.client.clear();
});

it("keeps genuine minimization ownership across rejected movement and a late cancelled movement source", async () => {
  const f = await setup(), user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Set up minimization" }));
  await waitFor(() => expect(useMinimizationStore.getState().loading).toBe(false));
  expect(useMinimizationStore.getState().open).toBe(true);
  expect(useMinimizationStore.getState().draft?.selection.atoms).toEqual([{ structure_id: "protein", atom_id: 1 }]);
  await user.click(screen.getByRole("button", { name: "Transform selection" }));
  expect(screen.getByTestId("phase")).toHaveTextContent("idle");
  expect(await screen.findByText("Finish or close the current minimization setup before starting another tool.")).toBeVisible();
  expect(f.reads()).toBe(0);
  expect(useMinimizationStore.getState().open).toBe(true);

  await user.click(screen.getByRole("button", { name: "Dismiss minimization" }));
  await user.click(screen.getByRole("button", { name: "Transform selection" }));
  await waitFor(() => expect(f.reads()).toBe(1));
  expect(screen.getByTestId("phase")).toHaveTextContent("loading");
  await user.click(screen.getByRole("button", { name: "Cancel movement" }));
  await user.click(screen.getByRole("button", { name: "Set up minimization" }));
  await waitFor(() => expect(useMinimizationStore.getState().loading).toBe(false));
  const generation = useMinimizationStore.getState().generation;
  expect(useMinimizationStore.getState().open).toBe(true);
  await act(async () => { f.finish(); await Promise.resolve(); });
  await waitFor(() => expect(f.client.getQueryData(structureQueryKey(f.project.id, "protein", "current-protein"))).toEqual(f.original));
  expect(screen.getByTestId("phase")).toHaveTextContent("idle");
  expect(seen.props!.movement!.state.capture).toBeNull();
  expect(useMinimizationStore.getState().generation).toBe(generation);
  expect(useMinimizationStore.getState().open).toBe(true);
  expect(seen.preview.mock.calls.every(([preview]) => preview == null)).toBe(true);
  expect(f.commit).not.toHaveBeenCalled();
  expect(f.client.getQueryData(["project", f.project.id])).toEqual(f.project);
  f.client.clear();
});
