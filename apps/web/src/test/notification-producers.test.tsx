import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { isValidElement, type ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "../App";
import { molecularApi, projectApi } from "../api/client";
import type { ImportResult, MolecularWarning, Project, StructureProjection } from "../api/types";
import type { JobsPanel } from "../components/JobsPanel";
import type { MoreEditingToolsProps } from "../components/MoreEditingTools";
import type { LigandInformationPanel } from "../components/LigandInformationPanel";
import type { WorkspaceCanvas } from "../components/WorkspaceCanvas";
import { canonicalSelection, emptySelection } from "../selection/selection";
import { useEditingStore } from "../store/editing";
import { useSelectionStore } from "../store/selection";
import { useWorkspaceStore } from "../store/workspace";
import { structureQueryKey } from "../structures/query";
import { componentHierarchy, molecularEntry, molecularProject, proteinStructure } from "./molecular-fixtures";

// Exercise App's real result handlers; child panels and backend transport are boundaries.
const callbacks = vi.hoisted(() => ({
  information: null as Parameters<typeof LigandInformationPanel>[0] | null,
  canvas: null as ComponentProps<typeof WorkspaceCanvas> | null,
  jobNotice: null as ComponentProps<typeof JobsPanel>["onNotice"] | null,
  imported: null as ((result: ImportResult) => void) | null,
}));
vi.mock("../components/WorkspaceCanvas", () => ({
  WorkspaceCanvas: (props: ComponentProps<typeof WorkspaceCanvas>) => { callbacks.canvas = props; return null; },
}));
vi.mock("../components/LigandInformationPanel", () => ({
  LigandInformationPanel: (props: Parameters<typeof LigandInformationPanel>[0]) => { callbacks.information = props; return null; },
}));
vi.mock("../components/JobsPanel", () => ({
  JobsPanel: (props: ComponentProps<typeof JobsPanel>) => { callbacks.jobNotice = props.onNotice; return null; },
}));
vi.mock("../components/ImportDialog", () => ({
  ImportDialog: (props: { onImported: (result: ImportResult) => void }) => { callbacks.imported = props.onImported; return null; },
}));

const clients: QueryClient[] = [];
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); vi.restoreAllMocks();
  callbacks.information = null; callbacks.canvas = null; callbacks.imported = null; callbacks.jobNotice = null;
  useWorkspaceStore.setState({ activeProjectId: null, mobilePanel: null });
  useEditingStore.getState().setProject(null, true);
  useSelectionStore.setState({ projectId: null, projectEpoch: 0, selection: emptySelection(), rangeAnchor: null, inspectionOrder: null });
});
afterEach(() => { cleanup(); clients.splice(0).forEach(client => { client.clear(); }); vi.useRealTimers(); sessionStorage.clear(); });

it.each(["import", "ligand", "protein", "compact", "create", "job"] as const)("classifies %s results from structured warnings, independently of success styling", async kind => {
  const entry = molecularEntry("entry", "Captured target", kind === "protein" ? "protein" : "ligand");
  const source = proteinStructure();
  if (kind !== "protein") {
    source.structure_type = "ligand"; source.residues = []; source.chains = [];
    source.atoms = source.atoms.slice(0, kind === "ligand" ? 3 : 1).map((atom, index) => ({
      ...atom, residue_id: null, ...(index > 0 ? { element: "H", name: `H${index}` } : {}),
    }));
  }
  entry.atom_ids = source.atoms.map(atom => atom.id); entry.atom_count = source.atoms.length; entry.bond_count = 0;
  const project = molecularProject([entry]); let current = project;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }); clients.push(client);
  const register = (value: Project) => {
    current = value;
    const structure = kind === "ligand" ? { ...source,
      atoms: source.atoms.filter(atom => value.entries[0].atom_ids.includes(atom.id)),
    } : source;
    const projection: StructureProjection = { entry_id: entry.id, artifact_id: value.entries[0].current_artifact_id!,
      structure, hierarchy: componentHierarchy(structure), viewer: { format: "sdf", data: "synthetic notification target" } };
    client.setQueryData(structureQueryKey(value.id, entry.id, projection.artifact_id), projection);
    return projection;
  };
  register(project); client.setQueryData(["project", project.id], project);
  vi.spyOn(molecularApi, "structure").mockImplementation((_id, target, artifact) => {
    const projection = client.getQueryData<StructureProjection>(structureQueryKey(project.id, target, artifact));
    return projection ? Promise.resolve(projection) : Promise.reject(new Error("Synthetic target missing"));
  });
  useWorkspaceStore.setState({ activeProjectId: project.id, mobilePanel: null });
  vi.spyOn(globalThis, "fetch").mockImplementation(input => {
    const path = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (path === "/api/v1/workspace/presentation") return Promise.resolve(new Response(JSON.stringify({
      schema_version: 1, revision: 0, camera: null, updated_at: null,
    }), { headers: { "Content-Type": "application/json" } }));
    return Promise.resolve(new Response(JSON.stringify(
      path.endsWith(`/projects/${project.id}`) ? current : [{ ...current, entry_count: 1 }],
    ), { headers: { "Content-Type": "application/json" } }));
  });
  render(<QueryClientProvider client={client}><App /></QueryClientProvider>);
  await waitFor(() => expect(callbacks.information?.project?.id).toBe(project.id));
  await waitFor(() => expect(useSelectionStore.getState().projectId).toBe(project.id));
  if (kind === "job") {
    fireEvent.click(screen.getByRole("tab", { name: "Jobs" }));
  } else if (kind !== "import" && kind !== "create") {
    act(() => {
      useSelectionStore.getState().replace(canonicalSelection([{ structure_id: entry.id, atom_id: 1 }], "atom", "viewer"));
      useEditingStore.getState().setOpen(true);
    });
    await waitFor(() => expect(callbacks.canvas?.advancedEditing?.isCurrent()).toBe(true));
    act(() => { callbacks.canvas!.advancedEditing!.onOpen(); });
    await waitFor(() => expect(callbacks.canvas?.advancedEditing?.open).toBe(true));
  }
  vi.useFakeTimers();

  const emit = async (warnings: MolecularWarning[]) => {
    if (kind === "create") act(() => callbacks.canvas!.onNewMolecule!());
    await act(async () => publish(warnings));
  };
  const publish = async (warnings: MolecularWarning[]) => {
    const removedHydrogen = kind === "ligand"
      ? source.atoms.find(atom => atom.element === "H" && current.entries[0].atom_ids.includes(atom.id))
      : undefined;
    const next: Project = { ...current, revision: current.revision + 1,
      entries: current.entries.map(value => {
        const atomIds = value.atom_ids.filter(id => id !== removedHydrogen?.id);
        return { ...value, current_artifact_id: `notification-result-${current.revision + 1}`,
          atom_ids: atomIds, atom_count: atomIds.length };
      }) };
    if (kind === "import") {
      register(next); callbacks.imported!({ project: next, warnings, imported_entry_ids: ["entry"] });
    } else if (kind === "job") {
      callbacks.jobNotice!("success", warnings.length ? "Job result warning" : "Job result imported.",
        warnings.length ? "persistent" : "transient");
    } else if (kind === "create") {
      vi.spyOn(projectApi, "createMolecule").mockImplementation(() => {
        register(next);
        return Promise.resolve({ project: next, entry_id: entry.id, warnings,
          selection_after: canonicalSelection([{ structure_id: entry.id, atom_id: 1 }], "atom", "viewer") });
      });
      fireEvent.click(screen.getByRole("button", { name: "Create molecule" }));
    } else if (kind === "compact") {
      const selection = useSelectionStore.getState().selection;
      vi.spyOn(projectApi, "selectionEdit").mockImplementation(() => {
        register(next);
        return Promise.resolve({ project: next, warnings, selection_after: selection, replacements: {}, report: {
          operation: "atom.charge", created_atom_ids: [], created_bond_ids: [], deleted_atom_ids: [],
          deleted_bond_ids: [], changed_atom_ids: [1], force_field: null, converged: null,
        } });
      });
      await callbacks.canvas!.onEdit!(entry.id, current.entries[0].current_artifact_id!, selection,
        { operation: "atom.charge", delta: 1 });
    } else if (kind === "ligand") {
      if (!removedHydrogen) throw new Error("Expected a remaining explicit hydrogen in the notification fixture");
      const edit = { operation: "hydrogen.remove", atom_ids: [removedHydrogen.id] } as const;
      vi.spyOn(projectApi, "ligandEdit").mockImplementation((captured, entryId, payload) => {
        expect(captured).toEqual({ id: current.id, revision: current.revision });
        expect(entryId).toBe(entry.id);
        expect(payload).toEqual(edit);
        register(next);
        return Promise.resolve({ project: next, warnings, report: {
          operation: "hydrogen.remove", created_atom_ids: [], created_bond_ids: [], deleted_atom_ids: [removedHydrogen.id],
          deleted_bond_ids: [], changed_atom_ids: [], force_field: null, converged: null,
        } });
      });
      const content = callbacks.canvas!.advancedEditing!.content;
      if (!isValidElement<MoreEditingToolsProps>(content)) throw new Error("Current More editing capability unavailable");
      expect(content.props.isCurrent?.()).toBe(true);
      await content.props.onLigandEdit(entry.id, { operation: "hydrogen.remove", atom_ids: [...edit.atom_ids] });
    } else {
      vi.spyOn(projectApi, "proteinEdit").mockImplementation(captured => {
        expect(captured).toEqual({ id: current.id, revision: current.revision }); register(next);
        return Promise.resolve({ project: next, warnings, report: {
        operation: "protein.hydrogen.remove", created_atom_ids: [], created_bond_ids: [], deleted_atom_ids: [],
        deleted_bond_ids: [], changed_atom_ids: [], changed_residue_ids: [], deleted_residue_ids: [],
        changed_chain_ids: [], deleted_chain_ids: [],
      } }); });
      const content = callbacks.canvas!.advancedEditing!.content;
      if (!isValidElement<MoreEditingToolsProps>(content)) throw new Error("Current More editing capability unavailable");
      expect(content.props.isCurrent?.()).toBe(true);
      await content.props.onProteinEdit("entry", { operation: "protein.hydrogen.remove", residue_ids: null });
    }
  };
  await emit([{ code: "uncertain_chemistry", message: "Check chemistry.", severity: "warning", operation: "test", field: null, blocking: false }]);
  const noticeStatus = () => screen.queryAllByRole("status").find(node => node.classList.contains("notice")) ?? null;
  expect(noticeStatus()).toHaveTextContent(/warning/);
  await act(() => vi.advanceTimersByTime(60_000));
  expect(noticeStatus()).toBeInTheDocument();
  await emit([]);
  await act(() => vi.advanceTimersByTime(9_999));
  expect(noticeStatus()).toBeInTheDocument();
  await act(() => vi.advanceTimersByTime(1));
  expect(noticeStatus()).not.toBeInTheDocument();
});
