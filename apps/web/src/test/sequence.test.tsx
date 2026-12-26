import { SequenceFitContext } from "../alignment/useSequenceFit";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project, Selection } from "../api/types";
import { SequenceViewer } from "../components/SequenceViewer";
import { proteinSequenceRows } from "../selection/sequence";
import { useSequenceNavigationStore } from "../store/sequenceNavigation";
import { useWorkspaceStore } from "../store/workspace";
import { LigandInformationPanel } from "../components/LigandInformationPanel";
import { SelectionToolsTask } from "../components/SelectionToolsTask";
import { ViewerInformationStrip } from "../components/ViewerInformationStrip";
import { createSelectionOperationCompute } from "../selection/computeOperation";
import { SelectionOperationSession } from "../selection/operationSession";
import { structureQueryKey } from "../structures/query";
import { emptySelection } from "../selection/selection";
import type { ResidueSelectionRequest } from "../selection/gestures";
import { useSelectionStore } from "../store/selection";
import { molecularProject, proteinProjection } from "./molecular-fixtures";

const clients: QueryClient[] = [];
function wrapper(client: QueryClient) {
  clients.push(client);
  return function QueryWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

function useTaskSession(project: Project, initialSelection = emptySelection(), initiallyOpen = true) {
  const client = useQueryClient(), current = useRef(project); current.current = project;
  const [session] = useState(() => {
    client.setQueryData(["project", project.id], project);
    useSelectionStore.getState().setProject(project.id);
    useSelectionStore.getState().replace(initialSelection);
    const owner = new SelectionOperationSession({ readContext: () => ({ activeProjectId: current.current.id,
      project: client.getQueryData<Project>(["project", current.current.id]), selectionProjectId: useSelectionStore.getState().projectId,
      projectEpoch: useSelectionStore.getState().projectEpoch, selection: useSelectionStore.getState().selection }) });
    owner.activate(); if (initiallyOpen) owner.open(); return owner;
  });
  useLayoutEffect(() => { client.setQueryData(["project", project.id], project); session.observeContext(); }, [client, project, session]);
  useEffect(() => () => { session.dispose(); }, [session]);
  return { client, session };
}

function Harness({ initialSelection = emptySelection(), onSelectResidue, projection = proteinProjection() }: {
  initialSelection?: Selection; onSelectResidue?: (request: ResidueSelectionRequest) => void; projection?: ReturnType<typeof proteinProjection>;
} = {}) {
  const [project] = useState(molecularProject);
  const { client, session } = useTaskSession(project, initialSelection);
  const selection = useSelectionStore(state => state.selection);
  const [visit] = useState({});
  useLayoutEffect(() => { client.setQueryData(structureQueryKey(project.id, "protein", "current-protein"), projection); }, [client, project.id, projection]);
  useSequenceNavigationStore.getState().setProject(project.id);
  return <>
    <SequenceViewer projectId={project.id} rows={proteinSequenceRows({ entryId: "protein", normalized: projection.structure, hierarchy: projection.hierarchy }).map(row => ({ ...row, key: JSON.stringify(["protein", row.componentId, row.chainId]), entryId: "protein", entryName: "Receptor", artifactId: "current-protein", current: true }))}
      loading={false} failed={false} selection={selection} onHide={() => undefined}
      onSelectResidue={request => {
        if (onSelectResidue) onSelectResidue(request);
        else useSelectionStore.getState().applyResidue(request, { projectId: project.id, artifactId: "current-protein", source: { entryId: "protein", normalized: projection.structure, hierarchy: projection.hierarchy } });
      }} />
    <SelectionToolsTask session={session} compute={createSelectionOperationCompute(client)} project={project} open visit={visit}
      onClose={() => undefined} onPicking={value => useSelectionStore.getState().setPickingGranularity(value)} />
    <ViewerInformationStrip selection={selection} order={null} structures={new Map([["protein", projection.structure]])}
      entries={project.entries} hover={null} paused={false} onOrder={targets => { useSelectionStore.getState().setInspectionOrder(targets); }} />
  </>;
}

function InformationForProject({ project }: { project: Project }) {
  const { client, session } = useTaskSession(project, emptySelection(), false);
  const [open, setOpen] = useState(false), [visit] = useState({});
  return <>
    <LigandInformationPanel project={project}><p>Current ligand information</p></LigandInformationPanel>
    <button type="button" onClick={() => { session.open(); setOpen(true); }}>Selection tools</button>
    <SelectionToolsTask session={session} compute={createSelectionOperationCompute(client)} project={project} open={open} visit={visit}
      onClose={() => { setOpen(false); }} onPicking={value => useSelectionStore.getState().setPickingGranularity(value)} />
  </>;
}

describe("bidirectional sequence selection", () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(104);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(320);
    useWorkspaceStore.getState().setSequenceDisplay("expanded");
  });
  afterEach(() => {
    cleanup();
    clients.splice(0).forEach(client => client.clear());
    useWorkspaceStore.getState().setSequenceDisplay("expanded");
    useSequenceNavigationStore.getState().setProject(null);
    useSelectionStore.getState().setProject(null);
    vi.restoreAllMocks();
  });

  it("turns sequence residue clicks into the common selection and reflects them in summary", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const projection =
        url.includes("/protein/") ? proteinProjection() : {
          ...proteinProjection(),
          entry_id: "ligand",
          structure: {
            ...proteinProjection().structure,
            structure_type: "ligand" as const,
            chains: [],
            residues: [],
            atoms: [],
          },
        };
      return Promise.resolve(
        new Response(JSON.stringify(projection), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<Harness />, { wrapper: wrapper(client) });

    const residue = await screen.findByRole("button", { name: /GLY 10/ });
    await user.click(residue);
    expect(residue).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(residue, { metaKey: true });
    expect(residue).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(residue, { ctrlKey: true });
    expect(residue).toHaveAttribute("aria-pressed", "true");
    expect(useSelectionStore.getState().selection.source).toBe("sequence");
    expect(useSelectionStore.getState().selection.granularity).toBe("residue");
    await waitFor(() => {
      const summary = screen.getByLabelText("Current selection summary");
      expect(summary).toHaveTextContent("Atoms2");
      expect(summary).toHaveTextContent("Residues1");
      expect(summary).toHaveTextContent("Chains1");
      expect(summary).toHaveTextContent("Structures1");
    });
    const captured = useSelectionStore.getState().selection;
    for (const granularity of ["atom", "residue", "chain", "structure"] as const) {
      const choice = within(screen.getByRole("group", { name: "Viewer picking granularity" }))
        .getByRole("button", { name: granularity[0].toUpperCase() + granularity.slice(1) });
      await user.click(choice);
      expect(choice).toHaveAttribute("aria-pressed", "true");
      expect(useSelectionStore.getState().pickingGranularity).toBe(granularity);
      expect(useSelectionStore.getState().selection).toBe(captured);
    }
    await user.click(screen.getByRole("button", { name: "Atom details" }));
    const details = screen.getByRole("dialog", { name: "Atom details" });
    await user.selectOptions(within(details).getByLabelText("Selected atom"), JSON.stringify(["protein", 1]));
    expect(details).toHaveTextContent("Coordinates (Å)");
    expect(details).toHaveTextContent(proteinProjection().structure.atoms[0].coordinates.map(value => value.toFixed(3)).join(", "));
    expect(useSelectionStore.getState().selection).toBe(captured);

  });

  it("shows insertion codes and partial coverage and emits owned shared residue actions", async () => {
    const projection = proteinProjection();
    projection.structure.residues[0].insertion_code = "A";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(projection), {
      status: 200, headers: { "Content-Type": "application/json" },
    }));
    useSelectionStore.getState().setProject(molecularProject().id);
    const onSelectResidue = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<Harness initialSelection={{ schema_version: 1, granularity: "atom", source: "viewer",
      atoms: [{ structure_id: "protein", atom_id: 1 }] }} onSelectResidue={onSelectResidue} projection={projection} />, { wrapper: wrapper(client) });
    const residue = await screen.findByRole("button", { name: /GLY 10A/ });
    expect(residue).toHaveAttribute("aria-pressed", "mixed");
    expect(residue).toHaveAccessibleName(/chain A in Receptor/);
    fireEvent.click(residue, { shiftKey: true });
    expect(onSelectResidue).toHaveBeenLastCalledWith({ projectId: molecularProject().id,
      projectEpoch: useSelectionStore.getState().projectEpoch, entryId: "protein",
      artifactId: molecularProject().entries[0].current_artifact_id, residueId: 1,
      mode: "add", shift: true, source: "sequence" });
    fireEvent.click(residue, { ctrlKey: true, shiftKey: true });
    expect(onSelectResidue.mock.lastCall?.[0]).toMatchObject({ mode: "toggle", shift: true });
    fireEvent.click(residue, { altKey: true, ctrlKey: true });
    expect(onSelectResidue.mock.lastCall?.[0]).toMatchObject({ mode: "subtract", shift: false });
  });

  it("returns from automatic project details to selection after the first import", async () => {
    const project = molecularProject();
    const emptyProject = { ...project, entries: [] };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const fetch = vi.spyOn(globalThis, "fetch");
    const view = render(<InformationForProject project={emptyProject} />, { wrapper: wrapper(client) });
    expect(screen.getByText("Import a structure to view ligand information.")).toBeVisible();
    expect(screen.queryByLabelText("Name")).toBeNull();
    expect(screen.queryByRole("dialog", { name: "Selection tools" })).toBeNull();
    // Import no longer switches an information presenter into a hidden tool tab.
    view.rerender(<InformationForProject project={project} />);
    expect(screen.getByText("Current ligand information")).toBeVisible();
    expect(screen.queryByRole("dialog", { name: "Selection tools" })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    await userEvent.setup().click(screen.getByRole("button", { name: "Selection tools" }));
    expect(screen.getByRole("dialog", { name: "Selection tools" })).toBeVisible();
    expect(screen.getByLabelText("Current selection summary")).toHaveTextContent("Atoms0");
    expect(screen.getByText("Current ligand information")).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("moves residue focus without selecting and activates the focused residue with shared modifiers", async () => {
    const onSelectResidue = vi.fn();
    render(<Harness onSelectResidue={onSelectResidue} />, { wrapper: wrapper(new QueryClient()) });
    const first = await screen.findByRole("button", { name: /^GLY 10 ·/ });
    const last = screen.getByRole("button", { name: /^ALA 11 ·/ });
    first.focus(); fireEvent.keyDown(first, { key: "End" });
    await waitFor(() => expect(last).toHaveFocus());
    expect(onSelectResidue).not.toHaveBeenCalled();
    fireEvent.click(last, { shiftKey: true });
    expect(onSelectResidue).toHaveBeenLastCalledWith(expect.objectContaining({ residueId: 2, mode: "add", shift: true, source: "sequence" }));
    fireEvent.keyDown(last, { key: "Home" });
    await waitFor(() => expect(first).toHaveFocus());
  });

  it("collapses independently while retaining selection and the lower-panel preference", async () => {
    useWorkspaceStore.getState().setLowerCollapsed(true);
    const user = userEvent.setup();
    render(<Harness initialSelection={{ schema_version: 1, granularity: "residue", source: "viewer",
      atoms: [{ structure_id: "protein", atom_id: 1 }, { structure_id: "protein", atom_id: 2 }] }} />, { wrapper: wrapper(new QueryClient()) });
    await screen.findByRole("button", { name: /^GLY 10 ·/ });
    await user.click(screen.getByRole("button", { name: "Collapse sequences" }));
    expect(screen.queryByRole("button", { name: /^GLY 10 ·/ })).not.toBeInTheDocument();
    expect(useWorkspaceStore.getState().lowerCollapsed).toBe(true);
    await user.click(screen.getByRole("button", { name: "Expand sequences" }));
    expect(await screen.findByRole("button", { name: /^GLY 10 ·/ })).toHaveAttribute("aria-pressed", "true");
    expect(useWorkspaceStore.getState().lowerCollapsed).toBe(true);
    useWorkspaceStore.getState().setLowerCollapsed(false);
  });

  it("shows an updating projection without accepting stale residue actions", async () => {
    const projection = proteinProjection();
    const onSelectResidue = vi.fn();
    const rows = proteinSequenceRows({ entryId: "protein", normalized: projection.structure, hierarchy: projection.hierarchy })
      .map(row => ({ ...row, entryId: "protein", entryName: "Receptor", artifactId: "retired", current: false }));
    render(<SequenceViewer projectId="project" rows={rows} selection={emptySelection()} loading failed={false}
      onSelectResidue={onSelectResidue} onHide={() => undefined} />);
    const residue = await screen.findByRole("button", { name: /^GLY 10 ·/ });
    expect(residue).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(residue);
    expect(onSelectResidue).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Updating");
  });


  it("navigates observed residues across an aligned gap and exposes fit exclusions", () => {
    const projection = proteinProjection();
    const source = proteinSequenceRows({ entryId: "r", normalized: projection.structure, hierarchy: projection.hierarchy })[0];
    const row = { ...source, key: "r", entryId: "r", entryName: "Fixed", artifactId: "a", current: true };
    const [left, right] = row.residues;
    const inserted = { ...left, id: 88, insertion_code: "B" };
    const mobile = { ...row, key: "m", entryId: "m", entryName: "Moving", artifactId: "b",
      residues: [{ ...left, name: "SER" }, inserted, right] };
    const atom = row.residueAtoms.get(left.id)![0];
    const fit = { reference_id: "r", reference_artifact_id: "a", revision: 1, command_id: "fit",
      mobiles: [{ output_entry_id: "m", output_artifact_id: "b", fit: { method: "structure",
        mapping: [[left.id, left.id], [right.id, right.id]], atom_pairs: [[atom, atom]], fit: { retained: [] } } }] };
    const pick = vi.fn();
    useSequenceNavigationStore.getState().setProject("p");
    render(<SequenceFitContext value={{ fit, aligned: true, unavailable: false, switchMode: vi.fn() }}>
      <SequenceViewer projectId="p" rows={[row, mobile]} selection={emptySelection()} loading={false}
        failed={false} onSelectResidue={pick} onHide={vi.fn()} />
    </SequenceFitContext>);
    const gap = screen.getByTitle(/Gap ·/);
    expect(gap).toHaveAttribute("aria-hidden", "true");
    fireEvent.click(gap);
    expect(pick).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Moving · structure · Substitution · Fit excluded/ }))
      .toHaveAttribute("data-substitution", "true");
    const first = screen.getByRole("button", { name: /GLY 10 · .*Fixed/ });
    act(() => first.focus());
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(screen.getByRole("button", { name: /ALA 11 · .*Fixed/ })).toHaveFocus();
    expect(pick).not.toHaveBeenCalled();
  });

  it("does not reclaim outside focus when a previously focused residue disappears", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const projection = proteinProjection();
    const client = new QueryClient();
    const view = render(<Harness projection={projection} />, { wrapper: wrapper(client) });
    const residue = await screen.findByRole("button", { name: /^GLY 10 ·/ });
    act(() => residue.focus());
    act(() => residue.blur());
    expect(document.body).toHaveFocus();
    const updated = proteinProjection();
    updated.structure.residues = updated.structure.residues.filter(r => r.id !== 1);
    updated.structure.atoms = updated.structure.atoms.filter(a => a.residue_id !== 1);
    updated.structure.bonds = [];
    updated.hierarchy.components[0].residue_ids = [2];
    view.rerender(<Harness projection={updated} />);
    await screen.findByRole("button", { name: /^ALA 11 ·/ });
    expect(document.body).toHaveFocus();
    expect(screen.getByRole("button", { name: "Collapse sequences" })).not.toHaveFocus();
  });

  it.each([true, false])("returns last-chain focus to the header only when it owns focus (%s)", async ownsFocus => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const project = molecularProject();
    const projection = proteinProjection();
    useSequenceNavigationStore.getState().setProject(project.id);
    const rows = proteinSequenceRows({ entryId: "protein", normalized: projection.structure, hierarchy: projection.hierarchy })
      .map(row => ({ ...row, entryId: "protein", entryName: "Receptor", artifactId: "current", current: true }));
    const onSelectResidue = vi.fn();
    const props = { projectId: project.id, selection: emptySelection(), loading: false, failed: false,
      onSelectResidue, onHide: () => undefined };
    const view = render(<SequenceViewer {...props} rows={rows} />);
    const residue = await screen.findByRole("button", { name: /^GLY 10 ·/ });
    act(() => residue.focus());
    if (!ownsFocus) act(() => residue.blur());
    view.rerender(<SequenceViewer {...props} rows={[]} />);
    await waitFor(() => {
      if (ownsFocus) expect(screen.getByRole("button", { name: "Collapse sequences" })).toHaveFocus();
      else expect(document.body).toHaveFocus();
    });
    expect(useSequenceNavigationStore.getState().restoreFocus).toBe(false);
    expect(onSelectResidue).not.toHaveBeenCalled();
  });

  it("starts a new project at its own viewport before session-store reconciliation", async () => {
    const projection = proteinProjection();
    const [original] = proteinSequenceRows({ entryId: "protein", normalized: projection.structure, hierarchy: projection.hierarchy });
    const residues = Array.from({ length: 20 }, (_, index) => ({ ...original.residues[0], id: index + 1, author_number: index + 1 }));
    const rows = Array.from({ length: 4 }, (_, index) => ({ ...original, key: `row-${index}`, residues,
      entryId: "protein", entryName: "Receptor", artifactId: "current", current: true }));
    const navigation = useSequenceNavigationStore.getState();
    navigation.setProject("old-project");
    navigation.rememberScroll("old-project", 52);
    navigation.rememberRowScroll("old-project", "row-0", 400);
    render(<SequenceViewer projectId="new-project" rows={rows} selection={emptySelection()} loading={false} failed={false}
      onSelectResidue={() => undefined} onHide={() => undefined} />);
    await screen.findByRole("list", { name: "Displayed protein chains" });
    expect(screen.getByRole("list", { name: "Displayed protein chains" })).toHaveProperty("scrollTop", 0);
    expect(document.querySelector(".sequence-residue-scroll")).toHaveProperty("scrollLeft", 0);
    // App owns the session transition; rendering another project cannot retarget it.
    expect(useSequenceNavigationStore.getState().projectId).toBe("old-project");
  });
});
