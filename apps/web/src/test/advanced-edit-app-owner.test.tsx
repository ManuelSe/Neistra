import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Children, isValidElement, type ComponentProps, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { molecularApi, projectApi, workspacePresentationApi } from "../api/client";
import type { LigandEditResult, MolecularWarning, Project, SelectionEditResult, StructureProjection } from "../api/types";
import { MolecularEditPanel } from "../components/MolecularEditPanel";
import { LegacyEditStatus, type LegacyEditStatusProps } from "../components/LegacyEditStatus";
import type { MoreEditingToolsProps } from "../components/MoreEditingTools";
import type { WorkspaceCanvas } from "../components/WorkspaceCanvas";
import type { EditAttemptJournalEnvelope } from "../editing/attempt";
import { LEGACY_EDIT_JOURNAL_KEY, type LegacyEditJournalEnvelope } from "../editing/legacyEditJournal";
import { useMinimizationStore } from "../minimization/store";
import { canonicalSelection, emptySelection } from "../selection/selection";
import { captureHydrogenTarget } from "../selection/hydrogenAction";
import { useEditingStore } from "../store/editing";
import { useSelectionStore } from "../store/selection";
import { useWorkspaceStore } from "../store/workspace";
import { structureQueryKey } from "../structures/query";
import { componentHierarchy, molecularEntry, molecularProject, proteinStructure } from "./molecular-fixtures";

const observed = vi.hoisted(() => ({ canvas: null as ComponentProps<typeof WorkspaceCanvas> | null,
  geometry: null as Promise<boolean> | null, geometryCalls: vi.fn(), editorKey: 0 }));
vi.mock("../components/WorkspaceCanvas", () => ({
  WorkspaceCanvas: (props: ComponentProps<typeof WorkspaceCanvas>) => {
    observed.canvas = props;
    return props.project && props.onEdit ? <MolecularEditPanel key={observed.editorKey} project={props.project} selection={props.selection}
      busy={Boolean(props.busy)} unavailable={null} onOpen={() => true} onEdit={props.onEdit}
      attempt={props.editAttempt} onCheckEdit={props.onCheckEdit} onReviewEdit={props.onReviewEdit}
      onContinueEdit={props.onContinueEdit} editReviewCurrent={props.editReviewCurrent}
      advancedEditing={props.advancedEditing}
      onHydrogenAppearance={props.onHydrogenAppearance ? (change, target) => props.onHydrogenAppearance!(change,
        captureHydrogenTarget(props.project!, useSelectionStore.getState().projectEpoch, props.selection, target)) : undefined}
      onGeometry={props.onGeometry ? (kind, capture) => {
        observed.geometryCalls(kind, capture);
        const pending = props.onGeometry!(kind, capture); observed.geometry = pending; return pending;
      } : undefined} /> : null;
  },
}));
vi.mock("../components/LigandInformationPanel", () => ({ LigandInformationPanel: () => null }));
vi.mock("../components/LowerPanel", () => ({ LowerPanel: () => null }));
const clients: QueryClient[] = [];
const refs = (entryId: string, ids: number[]) => ids.map(atom_id => ({ structure_id: entryId, atom_id }));
const selection = (entryId: string, ids: number[]) => canonicalSelection(refs(entryId, ids), "atom", "viewer");
function deferred<T>() {
  let resolve!: (value: T) => void; let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject };
}

beforeEach(() => {
  vi.restoreAllMocks(); localStorage.clear(); sessionStorage.clear(); observed.canvas = null; observed.geometry = null; observed.geometryCalls.mockClear(); observed.editorKey = 0;
  useWorkspaceStore.setState({ activeProjectId: null, mobilePanel: null, theme: "light" });
  useEditingStore.getState().setProject(null);
  useEditingStore.setState({ open: false, pending: false, targetEntryId: null, placement: null, rotationDraft: null });
  useSelectionStore.setState({ projectId: null, projectEpoch: 0, selection: emptySelection(), rangeAnchor: null, inspectionOrder: null, pickingGranularity: "atom" });
  useMinimizationStore.getState().setProject(null);
  vi.spyOn(workspacePresentationApi, "read").mockResolvedValue({ schema_version: 1, revision: 0, camera: null, updated_at: null });
});
afterEach(() => {
  cleanup(); clients.splice(0).forEach(client => { client.clear(); });
  vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear();
});

function projection(entry: Project["entries"][number]): StructureProjection {
  const base = proteinStructure();
  const structure = { ...base, structure_type: "ligand" as const, chains: [], residues: [],
    atoms: entry.atom_ids.map((id, index) => ({ ...base.atoms[0], id, name: id === 7 ? "H7" : `C${id}`,
      element: id === 7 ? "H" : "C", residue_id: null, formal_charge: 0,
      coordinates: (id === 99 ? [0, -2.5, 3.25] : [[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]][[3, 7, 11, 20].indexOf(id)] ?? [index, 0, 0]) as [number, number, number] })),
    bonds: [{ id: 31, atom_1_id: 3, atom_2_id: 7, order: 1, aromatic: false, stereo: null, inferred: false },
      { id: 47, atom_1_id: 3, atom_2_id: 11, order: 1, aromatic: false, stereo: null, inferred: false }]
      .filter(bond => entry.atom_ids.includes(bond.atom_1_id) && entry.atom_ids.includes(bond.atom_2_id)),
    conformers: [], warnings: [...entry.warnings],
  };
  return { entry_id: entry.id, artifact_id: entry.current_artifact_id!, structure, hierarchy: componentHierarchy(structure), viewer: { format: "sdf", data: "synthetic qualified test projection" } };
}

async function setup(seed = [3, 7]) {
  const project = molecularProject(["ligand-a", "ligand-b"].map(id => ({ ...molecularEntry(id, "Repeated ligand", "ligand"),
    atom_ids: [3, 7, 11, 20], atom_count: 4, bond_count: 2 })));
  project.has_uncheckpointed_changes = false;
  const other: Project = { ...molecularProject([]), id: "other-project", name: "Other project", has_uncheckpointed_changes: false };
  const canonical = new Map([[project.id, project], [other.id, other]]);
  const sources = new Map<string, StructureProjection>();
  const query = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } });
  clients.push(query);
  const register = (value: Project) => {
    canonical.set(value.id, value);
    value.entries.forEach(entry => {
      const source = projection(entry); sources.set(`${value.id}/${entry.id}/${entry.current_artifact_id}`, source);
      query.setQueryData(structureQueryKey(value.id, entry.id, entry.current_artifact_id), source);
    });
  };
  register(project); register(other);
  query.setQueryData(["project", project.id], project); query.setQueryData(["project", other.id], other);
  const structure = vi.spyOn(molecularApi, "structure").mockImplementation((id, entry, artifact) => {
    const source = sources.get(`${id}/${entry}/${artifact}`);
    return source ? Promise.resolve(source) : Promise.reject(new Error("Synthetic current projection unavailable"));
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(input => {
    const path = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const match = [...canonical.values()].find(value => path.endsWith(`/projects/${value.id}`));
    return Promise.resolve(Response.json(match ?? (path === "/api/v1/projects"
      ? [...canonical.values()].map(value => ({ ...value, entry_count: value.entries.length })) : [])));
  });
  useWorkspaceStore.setState({ activeProjectId: project.id });
  const mount = () => render(<QueryClientProvider client={query}><App /></QueryClientProvider>);
  const view = mount();
  await waitFor(() => expect(useSelectionStore.getState().projectId).toBe(project.id));
  act(() => { useSelectionStore.getState().replace(selection("ligand-b", seed)); });
  const user = userEvent.setup();
  return { project, other, query, sources, structure, register, view, mount, user,
    remountEditor: () => { observed.editorKey++; view.rerender(<QueryClientProvider client={query}><App /></QueryClientProvider>); } };
}

async function openMore(user: ReturnType<typeof userEvent.setup>) {
  if (!screen.queryByRole("dialog", { name: "Edit molecule" })) await user.click(screen.getByRole("button", { name: "Edit molecule" }));
  await user.click(screen.getByRole("button", { name: "More editing tools" }));
  await waitFor(() => expect(screen.getByLabelText("Ligand")).toHaveValue("ligand-b"));
  await waitFor(() => expect(screen.getByRole("button", { name: "Minimize coordinates" })).toBeEnabled());
}
function updated(project: Project, ids = project.entries[1].atom_ids): Project {
  return { ...project, revision: project.revision + 1, has_uncheckpointed_changes: true,
    entries: project.entries.map(entry => entry.id === "ligand-b" ? { ...entry, current_artifact_id: `edited-${entry.id}-${project.revision + 1}`,
      atom_ids: [...ids], atom_count: ids.length, bond_count: [[3, 7], [3, 11]].filter(pair => pair.every(id => ids.includes(id))).length, dirty: true } : entry) };
}
function legacyResult(project: Project, operation: LigandEditResult["report"]["operation"] = "coordinates.cleanup", warnings: MolecularWarning[] = []): LigandEditResult {
  return { project, warnings, report: { operation, created_atom_ids: [], created_bond_ids: [], deleted_atom_ids: operation === "hydrogen.remove" ? [7] : [],
    deleted_bond_ids: operation === "hydrogen.remove" ? [31] : [], changed_atom_ids: operation === "hydrogen.remove" ? [] : project.entries[1].atom_ids, force_field: operation === "coordinates.cleanup" ? "UFF" : null,
    converged: operation === "coordinates.cleanup" ? false : null } };
}
const cleanupWarnings: MolecularWarning[] = [
  { code: "force_field_fallback", message: "Synthetic MMFF unavailable; cleanup used UFF.", severity: "info", operation: "coordinates.cleanup", field: "force_field", blocking: false },
  { code: "minimization_not_converged", message: "Synthetic UFF did not converge within the requested iterations.", severity: "warning", operation: "coordinates.cleanup", field: "coordinates", blocking: false },
];
function legacyStatus(): LegacyEditStatusProps {
  const status = observed.canvas!.advancedEditing!.status;
  if (!isValidElement<{ children?: ReactNode }>(status)) throw new Error("Shared captured edit status unavailable");
  const component = Children.toArray(status.props.children).find(child => isValidElement(child) && child.type === LegacyEditStatus);
  if (!isValidElement<LegacyEditStatusProps>(component)) throw new Error("Actual legacy status capability unavailable");
  return component.props;
}

describe("App-owned advanced editing vertical workflow", () => {
  it.each([false, true])("reviews an excluded unknown edit without reading its structure and rechecks inclusion on Continue (reinclude=%s)", async reinclude => {
    const key = "neistra.edit-attempts.v1";
    const identity = { id: "earlier-edit", projectId: "project-1", entryId: "ligand-b", expectedRevision: 1,
      artifactId: "current-ligand-b", kind: "selection", operation: "atom.charge.set", targetLabel: "Earlier ligand" };
    sessionStorage.setItem(key, JSON.stringify({ schemaVersion: 2, rows: [{ identity }] }));
    const f = await setup([]);
    const excluded = { ...f.project, revision: 3, entries: f.project.entries.map(entry => ({ ...entry, visible: entry.id !== identity.entryId })) };
    act(() => {
      f.register(excluded);
      f.query.setQueryData(["project", excluded.id], excluded);
    });
    await waitFor(() => expect(observed.canvas!.project!.revision).toBe(3));
    const send = vi.spyOn(projectApi, "selectionEdit");
    const receipt = vi.spyOn(projectApi, "editAttempt").mockRejectedValue(new Error("Receipt unavailable"));
    const fetchQuery = vi.spyOn(f.query, "fetchQuery");
    await f.user.click(screen.getByRole("button", { name: "Edit molecule" }));
    await f.user.click(screen.getByRole("button", { name: "Review current state" }));
    expect(await screen.findByText(/Earlier target is excluded/)).toBeVisible();
    expect(screen.queryByText(/Current structure verified|Earlier target is absent/)).not.toBeInTheDocument();
    const resume = screen.getByRole("button", { name: "Continue editing current state" });
    expect(resume).toBeEnabled();
    if (reinclude) f.register({ ...f.project, revision: 4 });
    await f.user.click(resume);
    await waitFor(() => expect(receipt).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(observed.canvas!.editAttempt!.phase).toBe("unknown"));
    const journal = () => (JSON.parse(sessionStorage.getItem(key)!) as EditAttemptJournalEnvelope).rows[0];
    if (reinclude) {
      expect(await screen.findByText(/Project changed — review again/)).toBeVisible();
      expect(journal().acknowledged).toBeUndefined();
    } else {
      await waitFor(() => expect(journal().acknowledged).toEqual({ revision: 3, artifactId: identity.artifactId }));
      expect(observed.canvas!.editAttempt!.canReview).toBe(false);
      expect(f.structure.mock.calls.some(([, entry]) => entry === identity.entryId)).toBe(false);
    }
    expect(fetchQuery.mock.calls.some(([options]) => options.queryKey[0] === "structure" && options.queryKey[2] === identity.entryId)).toBe(false);
    expect(journal().identity).toEqual(identity);
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses a retained More DOM handler before clearing a newer placement or rotation draft", async () => {
    const f = await setup([3]);
    await f.user.click(screen.getByRole("button", { name: "Edit molecule" }));
    const oldMore = screen.getByRole("button", { name: "More editing tools" });
    const placement = { id: "new-placement", context: "new-task", action: { operation: "atom.add" as const, element: "C", charge: 0, direction: 0 } };
    const rotationDraft = { context: "new-rotation", open: false, movingEndpointId: 3, angle: "-45" };
    act(() => {
      useEditingStore.getState().setOpen(false); useEditingStore.getState().setOpen(true);
      useEditingStore.setState({ placement, rotationDraft });
      fireEvent.click(oldMore);
      expect(useEditingStore.getState().placement).toBe(placement);
      expect(useEditingStore.getState().rotationDraft).toBe(rotationDraft);
      expect(observed.canvas!.advancedEditing!.open).toBe(false);
    });
    const currentMore = screen.getByRole("button", { name: "More editing tools" });
    act(() => {
      useEditingStore.setState({ placement, rotationDraft });
      fireEvent.click(currentMore);
      expect(useEditingStore.getState().placement).toBeNull(); expect(useEditingStore.getState().rotationDraft).toBeNull();
    });
    expect(screen.getByRole("region", { name: "More editing tools" })).toBeVisible();
  });

  it.each(["legacy-close", "legacy-ABA", "modern-close", "modern-ABA"] as const)("keeps newer recovery review and acknowledgment ownership after a held %s callback", async scenario => {
    const f = await setup([3]); await openMore(f.user);
    const modern = scenario.startsWith("modern");
    const send = modern ? vi.spyOn(projectApi, "selectionEdit").mockRejectedValue(new Error("Synthetic lost modern reply"))
      : vi.spyOn(projectApi, "ligandEdit").mockRejectedValue(new Error("Synthetic lost legacy reply"));
    await act(async () => {
      if (modern) await observed.canvas!.onEdit!("ligand-b", "current-ligand-b", selection("ligand-b", [3]), { operation: "atom.charge.set", charge: 1 }).catch(() => {});
      else {
        const content = observed.canvas!.advancedEditing!.content;
        if (!isValidElement<MoreEditingToolsProps>(content)) throw new Error("More capability unavailable");
        await content.props.onLigandEdit("ligand-b", { operation: "hydrogen.remove", atom_ids: null }).catch(() => {});
      }
    });
    expect(send).toHaveBeenCalledOnce();
    if (modern) vi.spyOn(projectApi, "editAttempt").mockImplementation((projectId, id) => Promise.resolve({ server_instance_id: "synthetic-server",
      attempt_id: id, project_id: projectId, entry_id: "ligand-b", kind: "model", expected_revision: 2, expected_artifact_id: "current-ligand-b",
      phase: "unknown", outcome: "unknown", committed_revision: null, committed_artifact_id: null, reason: null }));
    const readReview = () => modern ? observed.canvas!.editAttempt!.review : legacyStatus().snapshot.review;
    const review = () => modern ? observed.canvas!.onReviewEdit!() : legacyStatus().onReview();
    const continuation = () => modern ? observed.canvas!.onContinueEdit! : legacyStatus().onContinue;
    const retire = () => {
      if (scenario.endsWith("ABA")) { useWorkspaceStore.getState().setActiveProjectId(f.other.id); useWorkspaceStore.getState().setActiveProjectId(f.project.id); }
      else useEditingStore.getState().setOpen(false);
      useEditingStore.getState().setOpen(true);
    };
    const assertUnacknowledged = () => {
      if (modern) expect((JSON.parse(sessionStorage.getItem("neistra.edit-attempts.v1")!) as EditAttemptJournalEnvelope).rows.every(row => row.acknowledged === undefined)).toBe(true);
      else expect((JSON.parse(sessionStorage.getItem(LEGACY_EDIT_JOURNAL_KEY)!) as LegacyEditJournalEnvelope).records.every(record => record.acknowledged === null)).toBe(true);
    };
    const heldReview = deferred<Project>(); const get = vi.spyOn(projectApi, "get").mockResolvedValue(f.project).mockReturnValueOnce(heldReview.promise);
    let oldReview!: Promise<void>;
    act(() => { oldReview = review(); });
    await waitFor(() => expect(get).toHaveBeenCalledOnce());
    act(retire);
    await waitFor(() => expect(observed.canvas!.advancedEditing!.isCurrent()).toBe(true));
    await act(async () => { await review(); });
    const newerReview = readReview(); expect(newerReview).toBeTruthy(); assertUnacknowledged();
    await act(async () => { heldReview.resolve(f.project); await oldReview; });
    expect(readReview()).toBe(newerReview); assertUnacknowledged();

    const oldContinue = continuation();
    const heldContinue = deferred<Project>(); let oldContinuation: void | Promise<void>;
    if (modern) {
      get.mockReturnValueOnce(heldContinue.promise);
      act(() => { oldContinuation = oldContinue(); });
      await waitFor(() => expect(get).toHaveBeenCalledTimes(3));
    }
    act(retire);
    await waitFor(() => expect(observed.canvas!.advancedEditing!.isCurrent()).toBe(true));
    await act(async () => { await review(); });
    const latestReview = readReview(); expect(latestReview).toBeTruthy();
    await act(async () => {
      if (modern) { heldContinue.resolve(f.project); await oldContinuation; }
      else await oldContinue();
    });
    expect(readReview()).toBe(latestReview); assertUnacknowledged(); expect(send).toHaveBeenCalledOnce();
    await act(async () => { await continuation()(); });
    if (modern) expect((JSON.parse(sessionStorage.getItem("neistra.edit-attempts.v1")!) as EditAttemptJournalEnvelope).rows[0].acknowledged).toMatchObject({ revision: 2, artifactId: "current-ligand-b" });
    else expect((JSON.parse(sessionStorage.getItem(LEGACY_EDIT_JOURNAL_KEY)!) as LegacyEditJournalEnvelope).records[0].acknowledged).toMatchObject({ revision: 2 });
    expect(send).toHaveBeenCalledOnce();
  });

  it.each(["success", "failure"] as const)("ignores a retired hydrogen appearance %s while a newer task remains pending", async outcome => {
    const f = await setup([3]);
    const heldAppearance = deferred<Project>(); const heldEdit = deferred<SelectionEditResult>();
    const appearance = vi.spyOn(projectApi, "updateSelectionAppearance").mockReturnValue(heldAppearance.promise);
    const edit = vi.spyOn(projectApi, "selectionEdit").mockReturnValue(heldEdit.promise);
    await f.user.click(screen.getByRole("button", { name: "Edit molecule" }));
    const toggle = screen.getByRole("button", { name: "Show non-polar hydrogens" });
    await waitFor(() => expect(toggle).toHaveAttribute("aria-disabled", "false"));
    await f.user.click(toggle);
    await waitFor(() => expect(appearance).toHaveBeenCalledExactlyOnceWith(f.project,
      canonicalSelection(refs("ligand-b", [7]), "atom", "inspector"), { property: "nonpolar_hydrogens", action: "set", show: false }));
    await f.user.click(screen.getByRole("button", { name: "Close molecular editor" }));
    await f.user.click(screen.getByRole("button", { name: "Edit molecule" }));
    // Exercise a fresh App port while the older independently owned appearance request finishes.
    let newer!: Promise<unknown>;
    act(() => { newer = observed.canvas!.onEdit!("ligand-b", "current-ligand-b", selection("ligand-b", [3]),
      { operation: "atom.charge.set", charge: 1 }).catch((error: unknown) => error); });
    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    expect(observed.canvas!.editAttempt!.phase).toBe("submitting");
    await act(async () => {
      if (outcome === "success") {
        const next = { ...f.project, revision: 3, entries: f.project.entries.map(entry => entry.id !== "ligand-b" ? entry : {
          ...entry, viewer_settings: { ...entry.viewer_settings, selection_nonpolar_hydrogens: [{ atom_ids: [7], show: false }] },
        }) };
        f.register(next); heldAppearance.resolve(next);
      } else heldAppearance.reject(new Error("Synthetic old hydrogen visibility failure"));
      await heldAppearance.promise.catch(() => {});
    });
    await waitFor(() => expect(observed.canvas!.busy).toBe(true));
    expect(observed.canvas!.editAttempt!.phase).toBe("submitting");
    expect(screen.getByRole("dialog", { name: "Edit molecule" })).toBeVisible();
    expect(screen.queryByText("Selection hydrogen visibility stored.")).toBeNull();
    expect(screen.queryByText("Synthetic old hydrogen visibility failure")).toBeNull();
    expect(useSelectionStore.getState().selection.atoms).toEqual(refs("ligand-b", [3]));
    await act(async () => { heldEdit.reject(new Error("Synthetic newer response remains unknown")); await newer; });
    expect(observed.canvas!.editAttempt!.phase).toBe("unknown");
    expect(edit).toHaveBeenCalledOnce(); expect(appearance).toHaveBeenCalledOnce();
    expect(screen.queryByText("Selection hydrogen visibility stored.")).toBeNull();
  });

  it("admits the current aromatic bond toggle as an immediate authored action", async () => {
    const f = await setup([3, 11]);
    const modern = vi.spyOn(projectApi, "selectionEdit").mockRejectedValue(new Error("Synthetic lost aromatic reply"));
    const legacy = vi.spyOn(projectApi, "ligandEdit");
    await f.user.click(screen.getByRole("button", { name: "Edit molecule" }));
    await f.user.click(screen.getByRole("button", { name: /^Bonds$/ }));
    const aromatic = screen.getByRole("button", { name: "Aromatic bond" });
    await waitFor(() => expect(aromatic).toBeEnabled());
    expect(aromatic).toHaveAttribute("aria-pressed", "false");
    await f.user.click(aromatic);
    await waitFor(() => expect(modern).toHaveBeenCalledOnce());
    expect(modern.mock.calls[0].slice(0, 6)).toEqual([f.project, "ligand-b", "current-ligand-b",
      selection("ligand-b", [3, 11]), { operation: "bond.set", order: 1.5 }, "automatic"]);
    expect(observed.canvas!.editAttempt!.phase).toBe("unknown");
    expect((JSON.parse(sessionStorage.getItem("neistra.edit-attempts.v1")!) as EditAttemptJournalEnvelope).rows).toHaveLength(1);
    expect(legacy).not.toHaveBeenCalled(); expect(f.query.getQueryData(["project", f.project.id])).toEqual(f.project);
  });

  it("dispatches full cleanup intent to the captured duplicate-name entry and keeps shared scientific feedback after source replacement", async () => {
    const f = await setup(); const next = updated(f.project);
    next.entries[1] = { ...next.entries[1], warnings: [...cleanupWarnings] };
    const legacy = vi.spyOn(projectApi, "ligandEdit").mockImplementation(() => { f.register(next); return Promise.resolve(legacyResult(next, "coordinates.cleanup", cleanupWarnings)); });
    const protein = vi.spyOn(projectApi, "proteinEdit"); const modern = vi.spyOn(projectApi, "selectionEdit");
    await openMore(f.user);
    await f.user.clear(screen.getByLabelText("Max iterations")); await f.user.type(screen.getByLabelText("Max iterations"), "400");
    await f.user.click(screen.getByRole("button", { name: "Minimize coordinates" }));
    await waitFor(() => expect(legacy).toHaveBeenCalledExactlyOnceWith({ id: f.project.id, revision: f.project.revision }, "ligand-b",
      { operation: "coordinates.cleanup", force_field: "auto", max_iterations: 400, atom_ids: null }));
    const feedback = await screen.findByRole("region", { name: "Confirmed captured edit result" });
    expect(feedback).toHaveTextContent("coordinates.cleanup"); expect(feedback).toHaveTextContent("Confirmed revision 3");
    expect(within(feedback).getByText("UFF", { exact: true })).toBeVisible(); expect(within(feedback).getByText("Not converged", { exact: true })).toBeVisible();
    await f.user.click(within(feedback).getByText("Warnings (2)", { exact: true }));
    cleanupWarnings.forEach(warning => { expect(within(feedback).getByText(warning.message, { exact: true })).toBeVisible(); });
    await waitFor(() => expect(f.query.getQueryData<Project>(["project", f.project.id])?.revision).toBe(3));
    expect(useSelectionStore.getState().selection.atoms).toEqual(refs("ligand-b", [3, 7]));
    expect(f.query.getQueryData<Project>(["project", f.project.id])?.entries[1].original_artifact_id).toBe(f.project.entries[1].original_artifact_id);
    expect(protein).not.toHaveBeenCalled(); expect(modern).not.toHaveBeenCalled();
  });

  it("keeps shared confirmation after canonical pruning removes a deleted selected H", async () => {
    const f = await setup(); const next = updated(f.project, [3, 11, 20]);
    const legacy = vi.spyOn(projectApi, "ligandEdit").mockImplementation(() => { f.register(next); return Promise.resolve(legacyResult(next, "hydrogen.remove")); });
    await openMore(f.user);
    await f.user.click(within(screen.getByRole("group", { name: "Hydrogen removal scope" })).getByRole("button", { name: "Selected atoms (2)" }));
    await f.user.click(screen.getByRole("button", { name: "Remove H" }));
    await waitFor(() => expect(legacy).toHaveBeenCalledExactlyOnceWith({ id: f.project.id, revision: 2 }, "ligand-b", { operation: "hydrogen.remove", atom_ids: [3, 7] }));
    await waitFor(() => expect(useSelectionStore.getState().selection.atoms).toEqual(refs("ligand-b", [3])));
    expect(await screen.findByRole("region", { name: "Confirmed captured edit result" })).toHaveTextContent("hydrogen.remove");
    expect(screen.getByRole("dialog", { name: "Edit molecule" })).toBeVisible();
  });

  it.each(["close-reopen", "project-ABA"] as const)("accepts only captured canonical truth after held cleanup and %s, without restoring an old selection or feedback", async retirement => {
    const f = await setup(); const held = deferred<LigandEditResult>();
    const legacy = vi.spyOn(projectApi, "ligandEdit").mockReturnValue(held.promise);
    await openMore(f.user); await f.user.click(screen.getByRole("button", { name: "Minimize coordinates" }));
    await waitFor(() => expect(legacy).toHaveBeenCalledOnce());
    if (retirement === "close-reopen") await f.user.click(screen.getByRole("button", { name: "Close molecular editor" }));
    else {
      const epoch = useSelectionStore.getState().projectEpoch;
      act(() => { useWorkspaceStore.getState().setActiveProjectId(f.other.id); expect(useEditingStore.getState().open).toBe(false);
        useWorkspaceStore.getState().setActiveProjectId(f.project.id); });
      expect(useSelectionStore.getState().projectEpoch).toBe(epoch);
    }
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit molecule" })).toBeNull());
    const newer = selection("ligand-a", [11]); act(() => { useSelectionStore.getState().replace(newer); });
    await f.user.click(screen.getByRole("button", { name: "Edit molecule" }));
    expect(screen.getByLabelText("Captured edit status")).toHaveTextContent("Applying to Repeated ligand (ligand-b)");
    const next = updated(f.project); f.register(next);
    await act(async () => { held.resolve(legacyResult(next, "coordinates.cleanup", cleanupWarnings)); await held.promise; });
    await waitFor(() => expect(f.query.getQueryData<Project>(["project", f.project.id])?.revision).toBe(3));
    expect(useSelectionStore.getState().selection).toBe(newer);
    expect(screen.queryByRole("region", { name: "Confirmed captured edit result" })).toBeNull();
    expect(screen.queryByText(/^Edit stored\./)).toBeNull(); cleanupWarnings.forEach(warning => { expect(screen.queryByText(warning.message)).toBeNull(); });
    expect(f.query.getQueryData(["project", f.other.id])).toEqual(f.other); expect(legacy).toHaveBeenCalledOnce();
  });

  it("retains an unknown transport outcome through reload and blocks fresh UI dispatch without automatically replaying", async () => {
    const f = await setup(); const legacy = vi.spyOn(projectApi, "ligandEdit").mockRejectedValue(new Error("Synthetic lost acknowledgment"));
    await openMore(f.user); await f.user.click(screen.getByRole("button", { name: "Minimize coordinates" }));
    await waitFor(() => expect(screen.getByLabelText("Captured edit status")).toHaveTextContent("Status unknown"));
    expect(legacy).toHaveBeenCalledOnce();
    const retained = JSON.parse(sessionStorage.getItem(LEGACY_EDIT_JOURNAL_KEY)!) as LegacyEditJournalEnvelope;
    expect(retained.records).toHaveLength(1); expect(retained.records[0]).toMatchObject({ outcome: "unknown", capture: { projectId: f.project.id, entryId: "ligand-b",
      expectedRevision: 2, artifactId: "current-ligand-b", intent: { family: "ligand", edit: { operation: "coordinates.cleanup", max_iterations: 200 } } } });
    expect(screen.getByRole("button", { name: "Minimize coordinates" })).toBeDisabled();
    await f.user.click(screen.getByRole("button", { name: "Minimize coordinates" })); expect(legacy).toHaveBeenCalledOnce();
    f.view.unmount(); act(() => { useEditingStore.getState().setProject(null); }); f.mount();
    await waitFor(() => expect(useEditingStore.getState().projectId).toBe(f.project.id));
    await f.user.click(screen.getByRole("button", { name: "Edit molecule" }));
    expect(screen.getByLabelText("Captured edit status")).toHaveTextContent("Status unknown");
    await f.user.click(screen.getByRole("button", { name: "Reload recovery information" }));
    expect(legacy).toHaveBeenCalledOnce(); expect(screen.queryByRole("region", { name: "Confirmed captured edit result" })).toBeNull();
    expect(JSON.parse(sessionStorage.getItem(LEGACY_EDIT_JOURNAL_KEY)!) as LegacyEditJournalEnvelope).toEqual(retained);
  });

  it.each(["legacy-close", "legacy-selection", "modern-close", "modern-selection"] as const)("refuses a saved old %s callback before dispatch and accepts a separate fresh UI gesture", async scenario => {
    const f = await setup([3]); await openMore(f.user);
    const content = observed.canvas!.advancedEditing!.content;
    expect(isValidElement<MoreEditingToolsProps>(content)).toBe(true);
    if (!isValidElement<MoreEditingToolsProps>(content)) throw new Error("Actual More editing content was not passed by App");
    const oldLegacy = content.props.onLigandEdit;
    const oldModern = observed.canvas!.onEdit!;
    const next = updated(f.project);
    const legacy = vi.spyOn(projectApi, "ligandEdit").mockImplementation(() => {
      f.register(next); const reply = legacyResult(next); reply.report.force_field = "MMFF"; reply.report.converged = true;
      return Promise.resolve(reply);
    });
    const modern = vi.spyOn(projectApi, "selectionEdit").mockImplementation((_project, _entry, _artifact, _operand, action) => {
      f.register(next);
      return Promise.resolve({ project: next, selection_after: selection("ligand-b", [3]), warnings: [], replacements: {},
        report: { operation: action.operation, created_atom_ids: [], created_bond_ids: [], deleted_atom_ids: [], deleted_bond_ids: [],
          changed_atom_ids: [3], force_field: null, converged: null } });
    });
    let rejected: unknown = null;
    await act(async () => {
      if (scenario.endsWith("close")) { useEditingStore.getState().setOpen(false); useEditingStore.getState().setOpen(true); }
      else useSelectionStore.getState().replace(selection("ligand-b", [3]));
      try {
        if (scenario.startsWith("legacy")) await oldLegacy("ligand-b", { operation: "coordinates.cleanup", force_field: "auto", max_iterations: 200, atom_ids: null });
        else await oldModern("ligand-b", "current-ligand-b", selection("ligand-b", [3]), { operation: "atom.charge.set", charge: 1 });
      } catch (error) { rejected = error; }
    });
    expect(legacy).not.toHaveBeenCalled(); expect(modern).not.toHaveBeenCalled();
    expect(rejected).toBeInstanceOf(Error);
    expect(sessionStorage.getItem(LEGACY_EDIT_JOURNAL_KEY)).toBeNull(); expect(sessionStorage.getItem("neistra.edit-attempts.v1")).toBeNull();
    if (scenario.startsWith("legacy")) {
      await waitFor(() => expect(screen.getByRole("button", { name: "Minimize coordinates" })).toBeEnabled());
      await f.user.click(screen.getByRole("button", { name: "Minimize coordinates" }));
      await waitFor(() => expect(legacy).toHaveBeenCalledOnce()); expect(modern).not.toHaveBeenCalled();
    } else {
      await f.user.clear(screen.getByLabelText("Charge")); await f.user.type(screen.getByLabelText("Charge"), "1");
      await f.user.click(screen.getByRole("button", { name: "Apply charge" }));
      await waitFor(() => expect(modern).toHaveBeenCalledOnce()); expect(legacy).not.toHaveBeenCalled();
    }
    await waitFor(() => expect(f.query.getQueryData<Project>(["project", f.project.id])?.revision).toBe(3));
  });

  it("keeps a newly reopened Edit task when an older geometry handoff finishes loading", async () => {
    const f = await setup([3]);
    await f.user.click(screen.getByRole("button", { name: "Edit molecule" }));
    await f.user.click(screen.getByText("Geometry", { exact: true }));
    const key = structureQueryKey(f.project.id, "ligand-b", "current-ligand-b");
    const original = f.query.getQueryData<StructureProjection>(key)!; const held = deferred<StructureProjection>();
    f.structure.mockReturnValueOnce(held.promise);
    await act(async () => { await f.query.invalidateQueries({ queryKey: key, exact: true, refetchType: "none" }); });
    await f.user.click(screen.getByRole("button", { name: "Advanced minimization setup" }));
    await waitFor(() => expect(observed.geometryCalls).toHaveBeenCalledOnce());
    await waitFor(() => expect(f.structure).toHaveBeenCalledOnce());
    await f.user.click(screen.getByRole("button", { name: "Close molecular editor" }));
    await f.user.click(screen.getByRole("button", { name: "Edit molecule" }));
    expect(screen.getByRole("dialog", { name: "Edit molecule" })).toBeVisible();
    let rejected: unknown = null;
    await act(async () => {
      held.resolve(original);
      try { await observed.geometry; } catch (error) { rejected = error; }
    });
    expect(rejected).toBeInstanceOf(Error);
    expect(screen.getByRole("dialog", { name: "Edit molecule" })).toBeVisible();
    expect(useMinimizationStore.getState()).toMatchObject({ open: false, loading: false, draft: null });
    expect(screen.queryByText("The editor target changed or closed. Open geometry again for the current target.")).toBeNull();
    expect(useSelectionStore.getState().selection.atoms).toEqual(refs("ligand-b", [3]));
  });

  it("retains Basic details across presentation remount and resets them for a genuine project visit", async () => {
    const f = await setup([3]); const legacy = vi.spyOn(projectApi, "ligandEdit"); const modern = vi.spyOn(projectApi, "selectionEdit");
    await f.user.click(screen.getByRole("button", { name: "Edit molecule" }));
    await f.user.click(screen.getByText("Advanced atom details", { exact: true }));
    const originalInput = screen.getByLabelText("Element", { exact: true });
    await f.user.clear(originalInput); await f.user.type(originalInput, "Br");
    await f.user.clear(screen.getByLabelText("Absolute formal charge")); await f.user.type(screen.getByLabelText("Absolute formal charge"), "-2");
    const ownsPresentation = observed.canvas!.advancedEditing!.isCurrent;
    expect(ownsPresentation()).toBe(true);
    act(() => { f.remountEditor(); });
    expect(originalInput.isConnected).toBe(false);
    expect(screen.getByRole("dialog", { name: "Edit molecule" })).toBeVisible();
    await f.user.click(screen.getByText("Advanced atom details", { exact: true }));
    expect(screen.getByLabelText("Element", { exact: true })).toHaveValue("Br");
    expect(screen.getByLabelText("Absolute formal charge")).toHaveValue(-2);
    expect(ownsPresentation()).toBe(true); expect(legacy).not.toHaveBeenCalled(); expect(modern).not.toHaveBeenCalled();
    act(() => { useWorkspaceStore.getState().setActiveProjectId(f.other.id); useWorkspaceStore.getState().setActiveProjectId(f.project.id); });
    expect(useEditingStore.getState().open).toBe(false); expect(ownsPresentation()).toBe(false);
    await f.user.click(screen.getByRole("button", { name: "Edit molecule" }));
    await f.user.click(screen.getByText("Advanced atom details", { exact: true }));
    expect(screen.getByLabelText("Element", { exact: true })).toHaveValue("P"); expect(screen.getByLabelText("Absolute formal charge")).toHaveValue(0);
    expect(legacy).not.toHaveBeenCalled(); expect(modern).not.toHaveBeenCalled();
  });

  it.each(["atom", "bond"] as const)("keeps mapped %s edits on the modern receipt-backed path and honors complete selection_after", async kind => {
    const f = await setup(kind === "atom" ? [3] : [3, 11]); const after = selection("ligand-b", kind === "atom" ? [99] : [3, 11]);
    const next = updated(f.project, kind === "atom" ? [3, 7, 11, 20, 99] : [3, 7, 11, 20]);
    const modern = vi.spyOn(projectApi, "selectionEdit").mockImplementation((_project, _entry, _artifact, _operand, action, _policy, attemptId) => {
      const journal = JSON.parse(sessionStorage.getItem("neistra.edit-attempts.v1")!) as EditAttemptJournalEnvelope;
      expect(journal.rows.some(row => row.identity.id === attemptId && row.identity.projectId === f.project.id
        && row.identity.artifactId === "current-ligand-b" && row.identity.expectedRevision === 2
        && row.identity.entryId === "ligand-b" && row.identity.kind === "model" && row.identity.operation === action.operation)).toBe(true);
      const report: SelectionEditResult["report"] = { operation: action.operation, created_atom_ids: kind === "atom" ? [99] : [], created_bond_ids: [],
        deleted_atom_ids: [], deleted_bond_ids: [], changed_atom_ids: kind === "bond" ? [3, 11] : [], force_field: null, converged: null };
      f.register(next);
      if (kind === "bond") {
        const sourceKey = `${f.project.id}/ligand-b/${next.entries[1].current_artifact_id}`;
        const current = f.sources.get(sourceKey)!;
        const changed = { ...current, structure: { ...current.structure,
          bonds: current.structure.bonds.map(bond => bond.id === 47 ? { ...bond, order: 2 } : bond) } };
        f.sources.set(sourceKey, changed); f.query.setQueryData(structureQueryKey(f.project.id, "ligand-b", next.entries[1].current_artifact_id), changed);
      }
      return Promise.resolve({ project: next, selection_after: after, warnings: [], replacements: {}, report });
    });
    const legacy = vi.spyOn(projectApi, "ligandEdit"); const protein = vi.spyOn(projectApi, "proteinEdit");
    await openMore(f.user);
    if (kind === "atom") {
      for (const [label, value] of [["X", "0"], ["Y", "-2.5"], ["Z", "3.25"], ["Charge", "0"]]) {
        await f.user.clear(screen.getByLabelText(label)); await f.user.type(screen.getByLabelText(label), value);
      }
      await f.user.click(screen.getByRole("button", { name: /^Add$/ }));
    } else {
      await f.user.selectOptions(screen.getByLabelText("Existing bond"), "47"); await f.user.selectOptions(screen.getByLabelText("Order"), "2");
      await f.user.click(screen.getByRole("button", { name: "Apply order" }));
    }
    await waitFor(() => expect(modern).toHaveBeenCalledOnce());
    const args = modern.mock.calls[0]; expect(args[0]).toEqual(f.project); expect(args.slice(1, 3)).toEqual(["ligand-b", "current-ligand-b"]);
    expect(args[3]).toEqual({ schema_version: 1, atoms: kind === "atom" ? [] : refs("ligand-b", [3, 11]), granularity: "atom", source: "inspector" });
    expect(args[4]).toEqual(kind === "atom" ? { operation: "atom.add", element: "C", charge: 0, direction: 0, coordinates: [0, -2.5, 3.25] } : { operation: "bond.set", order: 2 });
    expect(args[5]).toBe("automatic"); expect(typeof args[6]).toBe("string"); expect(args[6]).not.toBe("");
    await waitFor(() => expect(useSelectionStore.getState().selection).toEqual(after));
    expect(f.query.getQueryData<Project>(["project", f.project.id])?.revision).toBe(3);
    expect(legacy).not.toHaveBeenCalled(); expect(protein).not.toHaveBeenCalled();
  });
});
