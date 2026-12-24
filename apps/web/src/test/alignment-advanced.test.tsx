import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Advanced, type Draft } from "../alignment/Advanced";
import type { AlignmentControls } from "../alignment/reference";
import { useSelectionStore } from "../store/selection";
import { useWorkspaceStore } from "../store/workspace";
import { structureQueryKey } from "../structures/query";
import { molecularEntry, proteinProjection } from "./molecular-fixtures";

function setup() {
  const client = new QueryClient();
  const entries = ["A", "B", "C"].map(id => molecularEntry(id, id, "protein"));
  const controls: AlignmentControls = { entries, labels: new Map(entries.map(e => [e.id, e.name])),
    reference: entries[0], mobileIds: ["B", "C"], pin: vi.fn(), pinned: false,
    fallback: false, dismissFallback: vi.fn(), unavailable: null };
  useWorkspaceStore.getState().setActiveProjectId("p");
  useSelectionStore.getState().setProject("p");
  for (const e of entries) {
    const data = proteinProjection();
    if (e.id === "A") data.hierarchy.components.push({ ...data.hierarchy.components[0],
      id: "btn", display_label: "BTN 20", category: "ligand", residue_ids: [20] });
    client.setQueryData(structureQueryKey("p", e.id, e.current_artifact_id),
      { ...data, entry_id: e.id, artifact_id: e.current_artifact_id });
  }
  let current: Draft = { reference_id: "A", mobile_ids: ["B", "C"], copies: false, options: {
    region: "whole", method: "auto", anchors: "ca", cutoff: null, ids: [], ligand_id: null,
    radius: 5, pairs: {}, overrides: {},
  } };
  function Wrapper() {
    const [value, setValue] = useState(current);
    return <Advanced value={value} onChange={next => { current = next; setValue(next); }}
      controls={controls} disabled={false} />;
  }
  render(<QueryClientProvider client={client}><Wrapper /></QueryClientProvider>);
  return () => current;
}

afterEach(() => {
  cleanup();
  useSelectionStore.getState().setProject(null);
  useWorkspaceStore.getState().setActiveProjectId(null);
});

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
function click(label: string) {
  fireEvent.click(screen.getByLabelText(label));
}

it("narrows mobiles, edits fit options and clears incompatible mappings on reference change", () => {
  const read = setup();
  click("C");
  change("Matching", "structure");
  fireEvent.click(screen.getByText("Fit settings"));
  change("Fit atoms", "backbone");
  click("Reject outliers");
  change("Cutoff (Å)", "2.5");
  click("Create aligned copies");
  change("Protein chain A · 1", "component-polymer");
  expect(read()).toMatchObject({ mobile_ids: ["B"], copies: true, options: {
    method: "structure", anchors: "backbone", cutoff: 2.5,
    overrides: { B: { "component-polymer": "component-polymer" } },
  } });
  change("Fit region", "pocket");
  change("Radius (Å)", "6.5");
  expect(read().options).toMatchObject({ radius: 6.5, region: "pocket", ligand_id: "btn" });
  change("Reference", "B");
  expect(read()).toMatchObject({ reference_id: "B", mobile_ids: ["A"],
    options: { overrides: {}, ligand_id: null, region: "whole" } });
  change("Fit region", "pocket");
  expect(screen.getByRole("alert")).toHaveTextContent("bound ligand");
  change("Reference", "C");
  expect(read().mobile_ids).toEqual(["A"]);
});

it("captures protein IDs in the reference frame and uses observed domain order", () => {
  const read = setup();
  change("Fit region", "chain");
  expect(read().options.ids).toEqual([1, 2]);
  change("Fit region", "domain");
  change("From", "1");
  expect(read().options.ids).toEqual([2]);
  change("Fit region", "atoms");
  expect(read().options.ids).toEqual([]);
  fireEvent.click(screen.getByText("Use current selection"));
  const selection = useSelectionStore.getState().selection;
  const atoms = [{ structure_id: "A", atom_id: 2 }, { structure_id: "B", atom_id: 3 }];
  useSelectionStore.getState().replace({ ...selection, atoms });
  fireEvent.click(screen.getByText("Use current selection"));
  expect(read().options.ids).toEqual([2]);
  change("Fit region", "residues");
  expect(read().options.ids).toEqual([1]);
});

it("keeps pairs one-to-one and ordered per mobile and resets when the pair type changes", () => {
  const read = setup();
  click("C");
  change("Fit region", "manual-atoms");
  for (const [a, b] of [["1", "3"], ["2", "2"]]) {
    change("Reference atom", a);
    change("Mobile atom", b);
    fireEvent.click(screen.getByText("Add pair"));
  }
  expect(read().options.pairs.B).toEqual([[1, 3], [2, 2]]);
  click("Move pair 2 up");
  expect(read().options.pairs.B).toEqual([[2, 2], [1, 3]]);
  click("Remove pair 2");
  expect(read().options.pairs.B).toEqual([[2, 2]]);
  change("Fit region", "manual-residues");
  expect(read().options.pairs).toEqual({});
  change("Reference residue", "2");
  change("Mobile residue", "1");
  fireEvent.click(screen.getByText("Add pair"));
  expect(read().options.pairs.B).toEqual([[2, 1]]);
});
