import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { molecularApi } from "../api/client";
import type { LigandEdit, LigandEditResult, NormalizedStructure, Project, ProteinEdit, ProteinEditResult, Selection, StructureProjection } from "../api/types";
import { MoreEditingTools } from "../components/MoreEditingTools";
import { createMoreEditingDraft, type MoreEditingDraft } from "../components/moreEditingDraft";
import { componentHierarchy, molecularEntry, molecularProject, proteinStructure } from "./molecular-fixtures";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const selection = (id: string, ids: number[]): Selection => ({ schema_version: 1, atoms: ids.map(atom_id => ({ structure_id: id, atom_id })), granularity: "atom", source: "inspector" });
type ProteinFixture = "complex" | "unsupported";
function source(protein: boolean, unknownOrder = false, proteinFixture?: ProteinFixture): NormalizedStructure {
  const template = proteinStructure();
  const complex = proteinFixture === "complex";
  const atomIds = complex ? [3, 7, 11, 20, 27] : [3, 7, 11, 20];
  return { ...template, structure_type: complex ? "complex" : protein ? "protein" : "ligand",
    chains: protein ? [{ id: 0, name: "A", entity_type: "polymer" }, { id: 12, name: "A", entity_type: "polymer" }] : [],
    residues: protein ? [{ ...template.residues[0], id: 0, chain_id: 0, author_number: 0, label_number: 0 }, {
      ...template.residues[1], id: 9, chain_id: 12, author_number: null, label_number: 17,
      name: complex ? "LIG" : proteinFixture === "unsupported" ? "MSE" : template.residues[1].name,
      component_type: complex ? "ligand" : "polymer",
    }] : [],
    atoms: atomIds.map((id, index) => {
      const element = (!protein && id === 20) || (protein && id === 7) || (complex && (id === 11 || id === 27)) ? "H" : "C";
      return { ...template.atoms[0], id, name: `${element}${id}`, element, formal_charge: 0, coordinates: [index, 0, 0], residue_id: !protein || id === 27 ? null : index < 2 ? 0 : 9 };
    }),
    bonds: [{ id: 31, atom_1_id: 3, atom_2_id: 7, order: 1, aromatic: false, stereo: null, inferred: false },
      { id: 47, atom_1_id: 7, atom_2_id: 11, order: unknownOrder ? null : 1, aromatic: false, stereo: null, inferred: unknownOrder },
      { id: 82, atom_1_id: 11, atom_2_id: 20, order: 1, aromatic: false, stereo: null, inferred: false }],
  };
}
function setup(options: { seed?: Selection; draft?: MoreEditingDraft; load?: (entry: string) => Promise<StructureProjection>; unknownOrder?: boolean; proteinFixture?: ProteinFixture } = {}) {
  const entrySource = (id: string) => source(id.startsWith("protein"), options.unknownOrder, id === "protein-a" ? options.proteinFixture : undefined);
  const entries = ["ligand-a", "ligand-b", "protein-a", "protein-b"].map(id => {
    const normalized = entrySource(id);
    return { ...molecularEntry(id, id.startsWith("ligand") ? "Duplicate" : "Protein", normalized.structure_type), visible: false, atom_ids: normalized.atoms.map(atom => atom.id), atom_count: normalized.atoms.length };
  });
  const project = molecularProject(entries);
  const payload = (id: string): StructureProjection => { const normalized = entrySource(id); return { entry_id: id, artifact_id: `current-${id}`, structure: normalized, hierarchy: componentHierarchy(normalized), viewer: { format: "sdf", data: "synthetic" } }; };
  const read = vi.spyOn(molecularApi, "structure").mockImplementation((_project, id) => options.load ? options.load(id) : Promise.resolve(payload(id)));
  const ligandResult = (edit: LigandEdit): LigandEditResult => ({ project, warnings: [], report: { operation: edit.operation, created_atom_ids: [], created_bond_ids: [], deleted_atom_ids: [], deleted_bond_ids: [], changed_atom_ids: [], force_field: null, converged: null } });
  const proteinResult = (edit: ProteinEdit): ProteinEditResult => ({ project, warnings: [], report: { operation: edit.operation, created_atom_ids: [], created_bond_ids: [], deleted_atom_ids: [], deleted_bond_ids: [], changed_atom_ids: [], changed_residue_ids: [], deleted_residue_ids: [], changed_chain_ids: [], deleted_chain_ids: [] } });
  const ligand = vi.fn<(entry: string, edit: LigandEdit) => Promise<LigandEditResult>>((_id, edit) => Promise.resolve(ligandResult(edit)));
  const protein = vi.fn<(entry: string, edit: ProteinEdit) => Promise<ProteinEditResult>>((_id, edit) => Promise.resolve(proteinResult(edit)));
  const onBack = vi.fn();
  let draft = options.draft ?? createMoreEditingDraft();
  const context: { project: Project; selection: Selection; isCurrent: () => boolean; mounted: boolean } = { project, selection: options.seed ?? selection("ligand-a", []), isCurrent: () => true, mounted: true };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  function Owner() {
    const [currentDraft, setDraft] = useState(draft);
    draft = currentDraft;
    return <QueryClientProvider client={client}>{context.mounted ? <MoreEditingTools project={context.project} selection={context.selection} draft={currentDraft}
      onDraftChange={next => { draft = next; setDraft(next); }} busy={false} onBack={onBack} onLigandEdit={ligand} onProteinEdit={protein}
      isCurrent={context.isCurrent} status={<p>Captured edit status</p>} /> : null}</QueryClientProvider>;
  }
  const view = render(<Owner />);
  return { read, ligand, protein, onBack, project, payload, ligandResult, proteinResult, context, client, draft: () => draft,
    update: (patch: Partial<typeof context>) => { Object.assign(context, patch); view.rerender(<Owner />); } };
}

describe("More editing tools in the existing Edit body", () => {
  it("opens without acquiring sources or picking a first entry; category changes stay inside the body", async () => {
    const f = setup(), user = userEvent.setup();
    expect(f.read).not.toHaveBeenCalled(); expect(screen.getByLabelText("Ligand")).toHaveValue("");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Protein" }));
    expect(screen.getByLabelText("Protein")).toHaveValue(""); expect(f.read).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Target amino acid")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back to Edit" })); expect(f.onBack).toHaveBeenCalledOnce();
    expect(screen.getByText("Captured edit status")).toBeVisible();
  });

  it("loads only the chosen current immutable projection and disambiguates duplicate names", async () => {
    const f = setup(), user = userEvent.setup();
    expect(screen.getByRole("option", { name: "Duplicate (ligand-a)" })).toHaveValue("ligand-a");
    await user.selectOptions(screen.getByLabelText("Ligand"), "ligand-b");
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    expect(f.read).toHaveBeenCalledOnce(); expect(f.read.mock.calls[0].slice(0, 3)).toEqual([f.project.id, "ligand-b", "current-ligand-b"]);
    expect(screen.getByLabelText("Existing bond")).toHaveValue(""); expect(screen.getByLabelText("Rotatable bond")).toHaveValue("");
  });

  it("publishes literal absolute XYZ and charge zero, preserving gapped IDs for bond actions", async () => {
    const f = setup({ seed: selection("ligand-a", [3]) }), user = userEvent.setup();
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    for (const [label, value] of [["X", "0"], ["Y", "-2.5"], ["Z", "3.25"], ["Charge", "0"]]) { await user.clear(screen.getByLabelText(label)); await user.type(screen.getByLabelText(label), value); }
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(f.ligand).toHaveBeenLastCalledWith("ligand-a", { operation: "atom.add", element: "C", formal_charge: 0, coordinates: [0, -2.5, 3.25] });
    await user.click(screen.getByRole("button", { name: "Apply charge" })); expect(f.ligand).toHaveBeenLastCalledWith("ligand-a", { operation: "atom.charge", atom_id: 3, formal_charge: 0 });
    await user.type(screen.getByLabelText("Atom A"), "3"); await user.type(screen.getByLabelText("Atom B"), "20"); await user.selectOptions(screen.getByLabelText("Order"), "2");
    await user.click(screen.getByRole("button", { name: "Add bond" })); expect(f.ligand).toHaveBeenLastCalledWith("ligand-a", { operation: "bond.add", atom_1_id: 3, atom_2_id: 20, order: 2 });
    await user.selectOptions(screen.getByLabelText("Existing bond"), "47"); await user.selectOptions(screen.getByLabelText("Order"), "3");
    await user.click(screen.getByRole("button", { name: "Apply order" })); expect(f.ligand).toHaveBeenLastCalledWith("ligand-a", { operation: "bond.order", bond_id: 47, order: 3 });
    await user.click(screen.getByRole("button", { name: "Delete bond" })); expect(f.ligand).toHaveBeenLastCalledWith("ligand-a", { operation: "bond.delete", bond_id: 47 });
  });

  it("requires explicit order assignment and separates creation from an existing bond", async () => {
    const f = setup({ seed: selection("ligand-a", [7, 11]), unknownOrder: true });
    const user = userEvent.setup();
    const existing = screen.getByLabelText("Existing bond");
    const order = screen.getByLabelText("Order");
    const create = screen.getByRole("button", { name: "Add bond" });
    const apply = screen.getByRole("button", { name: "Apply order" });
    await waitFor(() => expect(existing).toHaveValue("47"));
    expect(screen.getByRole("option", { name: /47: 7–11 · Unknown order/ })).toBeVisible();
    expect(order).toHaveValue("");
    expect(apply).toBeDisabled();
    await user.selectOptions(existing, "82");
    await user.selectOptions(existing, "47");
    expect(order).toHaveValue("");
    expect(apply).toBeDisabled();
    await user.selectOptions(order, "2");
    expect(create).toBeDisabled();
    expect(f.ligand).not.toHaveBeenCalled();
    await user.click(apply);
    expect(f.ligand).toHaveBeenCalledExactlyOnceWith(
      "ligand-a", { operation: "bond.order", bond_id: 47, order: 2 },
    );
  });

  it("keeps H and cleanup scope independent and retains exact ordered torsion parameters", async () => {
    const f = setup({ seed: selection("ligand-a", [11, 20]) }), user = userEvent.setup();
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    await user.click(within(screen.getByRole("group", { name: "Hydrogen removal scope" })).getByRole("button", { name: "Selected atoms (2)" }));
    expect(screen.getByText("Remove 1 explicit H.", { exact: true })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Remove H" })); expect(f.ligand).toHaveBeenLastCalledWith("ligand-a", { operation: "hydrogen.remove", atom_ids: [11, 20] });
    await user.click(screen.getByRole("button", { name: "Minimize coordinates" })); expect(f.ligand).toHaveBeenLastCalledWith("ligand-a", { operation: "coordinates.cleanup", force_field: "auto", max_iterations: 200, atom_ids: null });
    await user.click(within(screen.getByRole("group", { name: "Cleanup scope" })).getByRole("button", { name: "Selected atoms (2)" }));
    await user.selectOptions(screen.getByLabelText("Force field"), "mmff"); await user.clear(screen.getByLabelText("Max iterations")); await user.type(screen.getByLabelText("Max iterations"), "10000");
    await user.click(screen.getByRole("button", { name: "Minimize coordinates" })); expect(f.ligand).toHaveBeenLastCalledWith("ligand-a", { operation: "coordinates.cleanup", force_field: "mmff", max_iterations: 10000, atom_ids: [11, 20] });
    await user.selectOptions(screen.getByLabelText("Rotatable bond"), "47"); await user.clear(screen.getByLabelText("Angle (degrees)")); await user.type(screen.getByLabelText("Angle (degrees)"), "-90");
    expect(screen.getByText(/^Axis 7 → 11/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Rotate selected side" })); expect(f.ligand).toHaveBeenLastCalledWith("ligand-a", { operation: "bond.rotate", bond_id: 47, movable_atom_ids: [11, 20], angle_degrees: -90 });
  });

  it("refuses blank XYZ/charge/endpoints/angle, duplicate or stale endpoints and invalid cleanup iterations", async () => {
    const f = setup({ seed: selection("ligand-a", [11, 20]) }), user = userEvent.setup();
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    for (const label of ["X", "Charge"]) { await user.clear(screen.getByLabelText(label)); fireEvent.click(screen.getByRole("button", { name: "Add" })); await user.type(screen.getByLabelText(label), "0"); }
    expect(f.ligand).not.toHaveBeenCalled();
    for (const [a, b] of [["", "20"], ["3", "3"], ["3", "999"], ["3.5", "20"]]) {
      for (const [label, value] of [["Atom A", a], ["Atom B", b]]) { await user.clear(screen.getByLabelText(label)); if (value) await user.type(screen.getByLabelText(label), value); }
      expect(screen.getByRole("button", { name: "Add bond" })).toBeDisabled(); fireEvent.click(screen.getByRole("button", { name: "Add bond" }));
    }
    await user.clear(screen.getByLabelText("Angle (degrees)")); expect(screen.getByRole("button", { name: "Rotate selected side" })).toBeDisabled();
    for (const value of ["", "0", "10001", "2.5", "9007199254740992"]) { await user.clear(screen.getByLabelText("Max iterations")); if (value) await user.type(screen.getByLabelText("Max iterations"), value); expect(screen.getByRole("button", { name: "Minimize coordinates" })).toBeDisabled(); fireEvent.click(screen.getByRole("button", { name: "Minimize coordinates" })); }
    expect(f.ligand).not.toHaveBeenCalled();
  });

  it("never turns empty explicitly selected H or cleanup scopes into entire-entry commands", async () => {
    const f = setup(), user = userEvent.setup(); await user.selectOptions(screen.getByLabelText("Ligand"), "ligand-a");
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    for (const [group, action] of [["Hydrogen removal scope", "Remove H"], ["Cleanup scope", "Minimize coordinates"]]) {
      await user.click(within(screen.getByRole("group", { name: group })).getByRole("button", { name: "Selected atoms (0)" })); expect(screen.getByRole("button", { name: action })).toBeDisabled(); fireEvent.click(screen.getByRole("button", { name: action }));
    }
    expect(f.ligand).not.toHaveBeenCalled();
  });

  it("requires deliberate hierarchy choice, preserves author zero, pH zero and negative numbering steps", async () => {
    const draft = createMoreEditingDraft(); draft.category = "protein";
    const f = setup({ seed: selection("protein-a", [3, 7]), draft }), user = userEvent.setup();
    await waitFor(() => expect(screen.getByLabelText("Chain")).toHaveValue("0"));
    expect(screen.getByLabelText("Start")).toHaveValue(0); expect(screen.getByRole("option", { name: "A (chain 0)" })).toBeInTheDocument();
    await user.clear(screen.getByLabelText("Step")); await user.type(screen.getByLabelText("Step"), "-2"); await user.click(screen.getByRole("button", { name: "Renumber" }));
    expect(f.protein).toHaveBeenLastCalledWith("protein-a", { operation: "protein.residue.renumber", chain_id: 0, start: 0, step: -2 });
    await user.click(screen.getByRole("button", { name: "Selected residues (1)" })); await user.clear(screen.getByLabelText("Placement pH")); await user.type(screen.getByLabelText("Placement pH"), "0");
    await user.click(screen.getByRole("button", { name: "Add H" })); expect(f.protein).toHaveBeenLastCalledWith("protein-a", { operation: "protein.hydrogen.add", residue_ids: [0], ph: 0 });
    await user.click(screen.getByRole("button", { name: "Remove H" })); expect(f.protein).toHaveBeenLastCalledWith("protein-a", { operation: "protein.hydrogen.remove", residue_ids: [0] });
    await user.click(screen.getByRole("button", { name: "Entire entry" }));
    await user.click(screen.getByRole("button", { name: "Add H" })); expect(f.protein).toHaveBeenLastCalledWith("protein-a", { operation: "protein.hydrogen.add", residue_ids: null, ph: 0 });
    await user.selectOptions(screen.getByLabelText("Chain"), "12"); expect(screen.getByLabelText("Chain")).toHaveValue("12");
    await user.clear(screen.getByLabelText("New chain name")); await user.type(screen.getByLabelText("New chain name"), "Z");
    await user.click(screen.getByRole("button", { name: "Apply name" })); expect(f.protein).toHaveBeenLastCalledWith("protein-a", { operation: "protein.chain.rename", chain_id: 12, name: "Z" });
    expect(screen.getByLabelText("Chain")).toHaveValue("12");
  });

  it("shows different protein hydrogen scopes and rejects nonpolymer placement without narrowing", async () => {
    const draft = createMoreEditingDraft(); draft.category = "protein";
    const f = setup({ seed: selection("protein-a", [3, 20]), draft, proteinFixture: "complex" });
    const user = userEvent.setup();
    const add = screen.getByRole("button", { name: "Add H" });
    const remove = screen.getByRole("button", { name: "Remove H" });
    const scopes = within(screen.getByRole("group", { name: "Protein hydrogen scope" }));

    await waitFor(() => expect(add).toBeEnabled());
    expect(add).toHaveAccessibleDescription(/Add H targets 1 polymer residue/);
    expect(remove).toHaveAccessibleDescription("Remove 2 explicit H from 2 residues, including 1 H on nonpolymer residues.");
    await user.click(scopes.getByRole("button", { name: "Selected residues (2)" }));
    expect(add).toBeDisabled();
    expect(screen.getByText("To add H, select only polymer residues.")).toBeVisible();
    fireEvent.click(add);
    expect(f.protein).not.toHaveBeenCalled();
    await user.click(remove);
    expect(f.protein).toHaveBeenLastCalledWith("protein-a", { operation: "protein.hydrogen.remove", residue_ids: [0, 9] });

    f.update({ selection: selection("protein-a", [20]) });
    expect(add).toBeDisabled();
    expect(remove).toHaveAccessibleDescription("Remove 1 explicit H from 1 residue, including 1 H on nonpolymer residues.");
    await user.click(remove);
    expect(f.protein).toHaveBeenLastCalledWith("protein-a", { operation: "protein.hydrogen.remove", residue_ids: [9] });

    f.update({ selection: selection("protein-a", [27]) });
    expect(screen.getByText("Select atoms in the residues to edit.")).toBeVisible();
    expect(add).toBeDisabled(); expect(remove).toBeDisabled();
    await user.click(scopes.getByRole("button", { name: "Entire entry" }));
    expect(remove).toHaveAccessibleDescription("Remove 2 explicit H from 2 residues, including 1 H on nonpolymer residues.");
    await user.click(remove);
    expect(f.protein).toHaveBeenLastCalledWith("protein-a", { operation: "protein.hydrogen.remove", residue_ids: null });
    expect(f.protein).toHaveBeenCalledTimes(3);
  });

  it("blocks unsupported placement and empty removal scopes before dispatch", async () => {
    const draft = createMoreEditingDraft(); draft.category = "protein";
    const f = setup({ seed: selection("protein-a", [3]), draft, proteinFixture: "unsupported" });
    const user = userEvent.setup();
    const add = screen.getByRole("button", { name: "Add H" });
    const remove = screen.getByRole("button", { name: "Remove H" });

    await waitFor(() => expect(remove).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Selected residues (1)" }));
    expect(screen.getByText(/unsupported polymer residues \(MSE\)/)).toBeVisible();
    expect(add).toBeDisabled(); expect(remove).toBeEnabled();
    f.update({ selection: selection("protein-a", [11]) });
    expect(screen.getByText("This scope has no explicit H to remove.")).toBeVisible();
    expect(remove).toBeDisabled();
    fireEvent.click(add); fireEvent.click(remove);
    expect(f.protein).not.toHaveBeenCalled();
  });

  it("refuses stale selected atoms before residue derivation and rejects blank/out-of-range pH and numbering", async () => {
    const draft = createMoreEditingDraft(); draft.category = "protein"; draft.protein = { ...draft.protein, entryId: "protein-a", targetSeeded: true, hydrogenScope: "selection" };
    const f = setup({ seed: selection("protein-a", [3, 999]), draft }), user = userEvent.setup();
    await waitFor(() => expect(f.read).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByText(/Selected atoms are unavailable/)).toBeVisible());
    for (const action of ["Delete selected atoms", "Delete selected residues", "Add H", "Remove H"]) { expect(screen.getByRole("button", { name: action })).toBeDisabled(); fireEvent.click(screen.getByRole("button", { name: action })); }
    expect(f.protein).not.toHaveBeenCalled();
    f.update({ selection: selection("protein-a", [3]) });
    await user.selectOptions(screen.getByLabelText("Chain"), "0");
    for (const value of ["", "-1", "14.1"]) { await user.clear(screen.getByLabelText("Placement pH")); if (value) await user.type(screen.getByLabelText("Placement pH"), value); expect(screen.getByRole("button", { name: "Add H" })).toBeDisabled(); }
    for (const [label, value] of [["Start", ""], ["Start", "9007199254740992"], ["Step", "0"], ["Step", "1.5"]]) {
      if (label === "Step") {
        await user.clear(screen.getByLabelText("Start")); await user.type(screen.getByLabelText("Start"), "0");
        await user.clear(screen.getByLabelText("Step")); await user.type(screen.getByLabelText("Step"), "1");
        expect(screen.getByRole("button", { name: "Renumber" })).toBeEnabled();
      }
      await user.clear(screen.getByLabelText(label)); if (value) await user.type(screen.getByLabelText(label), value);
      expect(screen.getByRole("button", { name: "Renumber" })).toBeDisabled(); fireEvent.click(screen.getByRole("button", { name: "Renumber" }));
    }
    expect(f.protein).not.toHaveBeenCalled();
  });

  it("refuses singleton element and charge writes when only the projection retains the selected ID", async () => {
    const f = setup({ seed: selection("ligand-a", [3]) });
    await waitFor(() => expect(screen.getByRole("button", { name: "Apply charge" })).toBeEnabled());
    f.update({ project: { ...f.project, entries: f.project.entries.map(entry => entry.id === "ligand-a" ? { ...entry, atom_ids: [7, 11, 20], atom_count: 3 } : entry) } });
    expect(screen.getByText("Selected atoms are unavailable. Choose current atoms or clear the selection.")).toBeVisible();
    for (const name of ["Apply element", "Apply charge"]) {
      expect(screen.getByRole("button", { name })).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name }));
    }
    expect(f.ligand).not.toHaveBeenCalled();
    expect(f.read).toHaveBeenCalledOnce();
  });

  it("does not choose a first protein, chain or residue and never redirects a removed entry", async () => {
    const draft = createMoreEditingDraft(); draft.category = "protein";
    const f = setup({ draft }), user = userEvent.setup();
    expect(screen.getByLabelText("Protein")).toHaveValue(""); expect(f.read).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText("Protein"), "protein-a");
    await waitFor(() => expect(screen.getByText("4 atoms / 2 residues")).toBeVisible());
    expect(screen.getByLabelText("Chain")).toHaveValue(""); expect(screen.getByRole("button", { name: "Delete chain" })).toBeDisabled();
    f.update({ project: { ...f.project, entries: f.project.entries.filter(entry => entry.id !== "protein-a") } });
    expect(screen.getByLabelText("Protein")).toHaveValue(""); expect(f.read).toHaveBeenCalledOnce();
    expect(f.protein).not.toHaveBeenCalled();
  });

  it("preserves full controlled drafts and explicit targets across responsive remounts", async () => {
    const f = setup({ seed: selection("ligand-a", [3]) }), user = userEvent.setup();
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    await user.clear(screen.getByLabelText("X")); await user.type(screen.getByLabelText("X"), "9.5");
    await user.selectOptions(screen.getByLabelText("Existing bond"), "47"); await user.selectOptions(screen.getByLabelText("Rotatable bond"), "82");
    await user.click(within(screen.getByRole("group", { name: "Cleanup scope" })).getByRole("button", { name: "Selected atoms (1)" }));
    const before = structuredClone(f.draft()); f.update({ mounted: false }); f.update({ mounted: true });
    expect(f.draft()).toEqual(before); expect(screen.getByLabelText("X")).toHaveValue(9.5); expect(screen.getByLabelText("Existing bond")).toHaveValue("47"); expect(screen.getByLabelText("Rotatable bond")).toHaveValue("82");
    expect(f.read).toHaveBeenCalledOnce();
  });

  it("ignores held old feedback when a new visit supplies a new current guard", async () => {
    const f = setup({ seed: selection("ligand-a", [3]) }), user = userEvent.setup(); let owned = true;
    f.update({ isCurrent: () => owned });
    let complete!: (value: LigandEditResult) => void;
    f.ligand.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Add" })); owned = false; f.update({ isCurrent: () => true });
    const result = f.ligandResult({ operation: "hydrogen.remove", atom_ids: null }); result.warnings = [{ code: "retired", message: "Retired warning", severity: "warning", blocking: false, operation: "hydrogen.remove", field: null }];
    await act(async () => { complete(result); await Promise.resolve(); });
    expect(screen.queryByText("Retired warning")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
  });

  it.each(["artifact", "coordinate-seed"] as const)("keeps an unqualified %s projection unavailable without issuing a command", async kind => {
    let complete!: (value: StructureProjection) => void;
    const f = setup({ seed: selection("ligand-a", [3]), load: () => new Promise(resolve => { complete = resolve; }) });
    await waitFor(() => expect(f.read).toHaveBeenCalledOnce());
    await act(async () => { complete({ ...f.payload("ligand-a"), ...(kind === "artifact" ? { artifact_id: "old-artifact" } : { projection_state: "coordinate-seed" as const }) }); await Promise.resolve(); });
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    expect(f.ligand).not.toHaveBeenCalled();
  });

  it("retains actual cleanup method, fallback and nonconvergence warnings without inventing MMFF fallback", async () => {
    const f = setup({ seed: selection("ligand-a", [3]) }), user = userEvent.setup();
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    f.ligand.mockRejectedValueOnce(new Error("MMFF parameters unavailable."));
    await user.selectOptions(screen.getByLabelText("Force field"), "mmff");
    await user.click(screen.getByRole("button", { name: "Minimize coordinates" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("MMFF parameters unavailable.");
    expect(f.ligand).toHaveBeenCalledExactlyOnceWith("ligand-a", { operation: "coordinates.cleanup", force_field: "mmff", max_iterations: 200, atom_ids: null });
    const result = f.ligandResult({ operation: "coordinates.cleanup", force_field: "auto", max_iterations: 200, atom_ids: null });
    result.report.force_field = "UFF"; result.report.converged = false;
    result.warnings = [{ code: "fallback", message: "Auto used UFF; iteration limit reached.", severity: "warning", blocking: false, operation: "coordinates.cleanup", field: null }];
    f.ligand.mockResolvedValueOnce(result); await user.selectOptions(screen.getByLabelText("Force field"), "auto");
    await user.click(screen.getByRole("button", { name: "Minimize coordinates" }));
    expect(await screen.findByText("Auto used UFF; iteration limit reached.")).toBeVisible();
    expect(screen.getByText("coordinates.cleanup / UFF not converged")).toBeVisible();
  });

  it("keeps a failed source unavailable until explicit retry qualifies the same target", async () => {
    const f = setup({ seed: selection("ligand-a", [3]), load: () => Promise.reject(new Error("Unavailable source")) }), user = userEvent.setup();
    expect(await screen.findByRole("alert")).toHaveTextContent("The current target could not load.");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled(); expect(f.ligand).not.toHaveBeenCalled();
    f.read.mockResolvedValueOnce(f.payload("ligand-a"));
    await user.click(screen.getByRole("button", { name: "Retry target loading" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
    expect(f.read).toHaveBeenCalledTimes(2);
  });

  it("does not expose a first chain or a smaller residue operand for ambiguous and missing selection", async () => {
    const draft = createMoreEditingDraft(); draft.category = "protein";
    const f = setup({ draft, seed: { ...selection("protein-a", [3]), atoms: [{ structure_id: "protein-a", atom_id: 3 }, { structure_id: "protein-b", atom_id: 3 }] } }), user = userEvent.setup();
    expect(screen.getByLabelText("Protein")).toHaveValue(""); expect(f.read).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText("Protein"), "protein-a");
    await waitFor(() => expect(screen.getByLabelText("Chain")).toHaveValue("0"));
    await user.selectOptions(screen.getByLabelText("Chain"), "");
    expect(screen.getByLabelText("Chain")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Renumber" })).toBeDisabled();
  });

  it("suppresses a held protein failure across a replacement visit without stranding the new form", async () => {
    const draft = createMoreEditingDraft(); draft.category = "protein";
    const f = setup({ draft, seed: selection("protein-a", [3]) }), user = userEvent.setup(); let owned = true;
    f.update({ isCurrent: () => owned }); let reject!: (failure: Error) => void;
    f.protein.mockImplementationOnce(() => new Promise((_yes, no) => { reject = no; }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add H" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Add H" }));
    owned = false; f.update({ isCurrent: () => true });
    await act(async () => { reject(new Error("Retired protein failure")); await Promise.resolve(); });
    expect(screen.queryByText("Retired protein failure")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add H" })).toBeEnabled();
  });
});
