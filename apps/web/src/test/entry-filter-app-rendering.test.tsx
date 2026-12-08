import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Profiler, type ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "../App";
import { projectApi, workspacePresentationApi } from "../api/client";
import type { IconButton } from "../components/IconButton";
import type * as IconModule from "../components/IconButton";
import { ligandProfileApi } from "../ligandProfiles/api";
import { parseProfileRegistry } from "../ligandProfiles/validate";
import { ligandPropertyApi } from "../ligandProperties/api";
import { useEditingStore } from "../store/editing";
import { useMinimizationStore } from "../minimization/store";
import { useNavigationStore } from "../store/navigation";
import { useSelectionStore } from "../store/selection";
import { useWorkspaceStore } from "../store/workspace";
import metadata from "../../../../tests/fixtures/profiles/registry.json";
import { molecularEntry, molecularProject } from "./molecular-fixtures";
import { propertyPreferences } from "./ligand-properties-fixtures";

const observed = vi.hoisted(() => ({ rowPresentations: 0,
  buttons: new Map<string, ComponentProps<typeof IconButton>>(),
  commits: [] as { phase: string; actualDurationMs: number }[] }));
// Keep the real button/tooltip subtree. Count its row launcher presentations
// without replacing the production App's callbacks with stable fixture functions.
vi.mock("../components/IconButton", async importOriginal => {
  const actual = await importOriginal<typeof IconModule>();
  return { IconButton: (props: ComponentProps<typeof IconButton>) => {
    if (props.label.startsWith("Actions for Capacity")) observed.rowPresentations++;
    observed.buttons.set(props.label, props);
    return <actual.IconButton {...props} />;
  } };
});
vi.mock("../components/WorkspaceCanvas", () => ({ WorkspaceCanvas: () => null }));
vi.mock("../components/LigandInformationPanel", () => ({ LigandInformationPanel: () => null }));
vi.mock("../components/LowerPanel", () => ({ LowerPanel: () => null }));

const clients: QueryClient[] = [];
beforeEach(() => {
  localStorage.clear(); vi.restoreAllMocks(); observed.rowPresentations = 0; observed.buttons.clear(); observed.commits = [];
  useWorkspaceStore.setState({ activeProjectId: null, mobilePanel: null, leftCollapsed: false, rightCollapsed: false });
  useSelectionStore.getState().setProject(null); useNavigationStore.getState().setProject(null);
  useEditingStore.getState().setProject(null); useMinimizationStore.getState().setProject(null);
});
afterEach(() => { cleanup(); clients.splice(0).forEach(client => client.clear()); vi.restoreAllMocks(); });
async function settle() { for (let index = 0; index < 150; index++) await Promise.resolve(); }

it("retains all1000 ordered rows while matching name prefixes avoid unchanged row presentation", async () => {
  const registry = parseProfileRegistry(metadata);
  const entries = Array.from({ length: 1000 }, (_, index) => {
    const entry = molecularEntry(`entry-${String(index).padStart(4, "0")}`, `Capacity ${String(index).padStart(4, "0")}`,
      "ligand", index % 5 === 4 ? null : `group-${index % 5}`);
    return { ...entry, visible: index === 0,
      ligand_designation: { ...entry.ligand_designation, status: "not_applicable" as const } };
  });
  const project = molecularProject(entries);
  project.groups = Array.from({ length: 5 }, (_, index) => ({ ...project.groups[0], id: `group-${index}`, name: `Group ${index}` }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } });
  clients.push(client); client.setQueryData(["project", project.id], project);
  vi.spyOn(projectApi, "get").mockResolvedValue(project);
  vi.spyOn(projectApi, "list").mockResolvedValue([{ ...project, entry_count: project.entries.length }]);
  vi.spyOn(workspacePresentationApi, "read").mockResolvedValue({ schema_version: 1, revision: 0, camera: null, updated_at: null });
  vi.spyOn(ligandProfileApi, "registry").mockResolvedValue(registry);
  vi.spyOn(ligandPropertyApi, "registry").mockResolvedValue({ ...registry.descriptor_method, definitions: [...registry.descriptors] });
  vi.spyOn(ligandPropertyApi, "preferences").mockResolvedValue(propertyPreferences);
  const read = vi.spyOn(ligandPropertyApi, "read"), allocate = vi.spyOn(ligandPropertyApi, "allocate");
  useWorkspaceStore.getState().setActiveProjectId(project.id);
  render(<QueryClientProvider client={client}><Profiler id="actual-App-browser" onRender={(_id, phase, actualDuration) => {
    observed.commits.push({ phase, actualDurationMs: actualDuration });
  }}><App /></Profiler></QueryClientProvider>);
  await waitFor(() => expect(document.querySelectorAll(".entry-row")).toHaveLength(1000)); await act(settle);
  const ids = () => Array.from(document.querySelectorAll<HTMLElement>(".entry-row")).map(row => row.dataset.entryId);
  const initialIds = ids(), expected = [...project.groups.map(group => entries.filter(entry => entry.group_id === group.id)),
    entries.filter(entry => entry.group_id === null)].flat().map(entry => entry.id);
  expect(initialIds).toEqual(expected);
  const input = screen.getByRole("searchbox", { name: "Search entry names" });
  input.focus(); await act(settle);
  const measurements: { name: string; presentations: number; elapsedMs: number; commits: typeof observed.commits }[] = [];
  for (const name of ["c", "ca", "cap", "capacity"]) {
    const before = observed.rowPresentations, offset = observed.commits.length, started = performance.now();
    fireEvent.change(input, { target: { value: name } }); await act(settle);
    measurements.push({ name, presentations: observed.rowPresentations - before, elapsedMs: performance.now() - started,
      commits: observed.commits.slice(offset) });
    expect(input).toHaveValue(name); expect(ids()).toEqual(initialIds);
  }
  // These are JSDOM/React mechanism observations, never native paint/host targets.
  console.info("App1000-row React mechanism", JSON.stringify({ measurements,
    mountedRows: ids().length, nodes: document.querySelectorAll("*").length, instrumentation: "same real App callbacks and actual icon/tooltip subtrees" }));
  expect(measurements.map(item => item.presentations)).toEqual([0, 0, 0, 0]);
  fireEvent.change(input, { target: { value: "Capacity 0000" } }); await act(settle);
  expect(ids()).toEqual([entries[0].id]); expect(input).toHaveFocus();
  expect(client.getQueryData(["project", project.id])).toEqual(project);
  expect(read).not.toHaveBeenCalled(); expect(allocate).not.toHaveBeenCalled();
}, 30_000);
