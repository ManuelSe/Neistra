import * as Tooltip from "@radix-ui/react-tooltip";
import { createRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { projectApi } from "../api/client";
import type { ChemistryReport, ChemistrySite, StructureProjection } from "../api/types";
import type { ChemistryAction } from "../components/ChemistryDetails";
import { MolecularEditPanel } from "../components/MolecularEditPanel";
import { LigandDesignationControls } from "../components/LigandDesignationControls";
import { useSelectionStore } from "../store/selection";
import { useEditingStore } from "../store/editing";
import { molecularEntry, molecularProject, proteinProjection } from "./molecular-fixtures";
import { canonicalSelection } from "../selection/selection";

const entry = molecularEntry("ligand", "Ethanol", "ligand");
entry.ligand_designation = { ...entry.ligand_designation, status: "resolved", instance_id: "ethanol",
  source_artifact_id: entry.current_artifact_id, atom_ids: [2, 1] };
const project = molecularProject([entry]);
const charge: ChemistrySite = { atom_ids: [1], bond_id: null, field: "formal_charge", value: 0, source: "valence",
  reason: "Supported by local bonds.", label: "C1", overridden: false, editable: true };
const order: ChemistrySite = { ...charge, atom_ids: [1, 2], bond_id: 7, field: "order", value: 1, source: "explicit",
  reason: "User choice.", label: "C1–C2", overridden: true };
const report: ChemistryReport = { entry_id: entry.id, revision: project.revision, artifact_id: entry.current_artifact_id!,
  atom_ids: [1, 2], instance_id: "ethanol", sites: [charge, order], total: 2 };
const fixture = proteinProjection();
const projection: StructureProjection = {
  ...fixture,
  entry_id: entry.id, artifact_id: report.artifact_id, structure: { ...fixture.structure, structure_type: "ligand", chains: [], residues: [],
    atoms: [1, 2].map(id => ({ ...fixture.structure.atoms[0], id, name: `C${id}`, element: "C", formal_charge: 0, residue_id: null })),
    bonds: [{ id: 7, atom_1_id: 1, atom_2_id: 2, order: 1, aromatic: false, inferred: false, stereo: null }] },
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useEditingStore.getState().setProject(null);
  useSelectionStore.getState().setProject(null);
});

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["structure", project.id, entry.id, report.artifact_id], projection);
  useSelectionStore.getState().setProject(project.id);
  useEditingStore.getState().setProject(project.id);
  const action = createRef<ChemistryAction>();
  const edit = vi.fn().mockResolvedValue({ project, warnings: [] });
  const locate = vi.fn().mockReturnValue(null);
  const read = vi.spyOn(projectApi, "chemistry").mockImplementation((_project, _entry, _artifact, instance, ids) =>
    Promise.resolve(instance ? report : { ...report, instance_id: null, atom_ids: ids, sites: [ids.length === 1 ? charge : order], total: 1 }));
  function Panels() {
    const selection = useSelectionStore(state => state.selection);
    return <>
      <LigandDesignationControls project={project} entryId={entry.id} informationHeader busy={false} pausedReason={null}
        onInspectEntry={vi.fn()} onDesignate={vi.fn()} onChemistry={(...args) => action.current!(...args)} />
      <MolecularEditPanel project={project} selection={selection} busy={false} unavailable={null} onEdit={edit}
        chemistryAction={action} onSelectSite={atoms => useSelectionStore.getState().replace(canonicalSelection(atoms))}
        onLocateSite={locate} />
    </>;
  }
  render(<QueryClientProvider client={client}><Tooltip.Provider><Panels /></Tooltip.Provider></QueryClientProvider>);
  return { user: userEvent.setup(), read, edit, locate };
}

it("loads the active instance on demand, frames without selecting and confirms inferred zero with the keyboard", async () => {
  const { user, read, edit, locate } = setup();
  expect(read).not.toHaveBeenCalled();
  await user.click(screen.getByText("Chemistry"));
  await user.click(await screen.findByRole("button", { name: "Locate C1" }));
  expect(locate).toHaveBeenCalledWith([{ structure_id: entry.id, atom_id: 1 }]);
  expect(useSelectionStore.getState().selection.atoms).toEqual([]);
  const opener = screen.getByRole("button", { name: "Edit charge for C1" });
  opener.focus();
  await user.keyboard("{Enter}");
  expect(screen.getByLabelText("Absolute formal charge")).toHaveFocus();
  expect(edit).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Assign charge" }));
  expect(edit).toHaveBeenCalledWith(entry.id, report.artifact_id, useSelectionStore.getState().selection,
    { operation: "atom.charge.set", charge: 0 }, "automatic");
  await user.keyboard("{Escape}");
  expect(opener).toHaveFocus();
});

it("resets a pinned order on its two real atoms independently of setting unknown", async () => {
  const { user, edit } = setup();
  await user.click(screen.getByText("Chemistry"));
  await user.click(await screen.findByRole("button", { name: "Edit order for C1–C2" }));
  expect(screen.getByLabelText("Assign bond order")).toHaveFocus();
  await user.click(await screen.findByRole("button", { name: "Use automatic" }));
  expect(edit).toHaveBeenCalledWith(entry.id, report.artifact_id, useSelectionStore.getState().selection,
    { operation: "bond.set", order: null, automatic: true }, "automatic");
});

it("rejects stale membership and supports retry", async () => {
  const { user, read } = setup();
  read.mockResolvedValueOnce({ ...report, atom_ids: [1, 3] });
  await user.click(screen.getByText("Chemistry"));
  await user.click(await screen.findByRole("button", { name: "Retry chemistry" }));
  await screen.findByRole("button", { name: "Edit charge for C1" });
});

it("keeps an explicit unknown separate from reset and does not inspect larger selections", async () => {
  const { user, read, edit } = setup();
  await user.click(screen.getByRole("button", { name: "Edit molecule" }));
  const select = (ids: number[]) => act(() => useSelectionStore.getState().replace(canonicalSelection(
    ids.map(atom_id => ({ structure_id: entry.id, atom_id })))));
  select([1, 2, 3]);
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce({ ...report, atom_ids: [1], instance_id: null,
    sites: [{ ...charge, source: "explicit", overridden: true, value: null }] });
  select([1]);
  await user.click(screen.getByText("Advanced atom details"));
  await waitFor(() => expect(screen.getByRole("button", { name: "Set charge unknown" })).toBeDisabled());
  await user.click(screen.getByRole("button", { name: "Use automatic" }));
  expect(edit).toHaveBeenCalledWith(entry.id, report.artifact_id, useSelectionStore.getState().selection,
    { operation: "atom.charge.set", charge: null, automatic: true }, "automatic");
});

it("finds a late charge by atom label and keeps calculation-only attachments read-only", async () => {
  const { user, read } = setup();
  const sites: ChemistrySite[] = [
    ...Array.from({ length: 15 }, (_, i) => ({ ...order, label: `C${i}-C${i+1}`, bond_id: i + 1 })),
    { ...charge, label: "H181", source: "template" },
    { ...order, field: "boundary", label: "C7-N1", source: "capped", atom_ids: [2, 12], editable: false, overridden: false },
  ];
  read.mockResolvedValueOnce({ ...report, sites, total: sites.length });
  await user.click(screen.getByText("Chemistry"));
  const input = await screen.findByRole("searchbox", { name: "Filter chemistry sites" });
  await user.type(input, "h181");
  expect(screen.getByRole("button", { name: "Edit charge for H181" })).toBeEnabled();
  await user.clear(input);
  await user.type(input, "12");
  expect(screen.getByRole("button", { name: "Locate C7-N1" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Edit order for C7-N1" })).toBeNull();
});
