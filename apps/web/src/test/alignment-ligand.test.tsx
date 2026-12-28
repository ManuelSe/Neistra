import * as Tooltip from "@radix-ui/react-tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LigandPanel } from "../alignment/LigandPanel";
import { useAlignment } from "../alignment/workflow";
import { type AlignmentControls } from "../alignment/reference";
import { chooseMobiles, chooseReference, ligandDraft, ligandRequest, type AtomPair } from "../alignment/ligand";
import type { Project } from "../api/types";
import { ligandApi } from "../ligands/api";
import { POLICY } from "../ligands/presentation";
import { EditAttemptController } from "../editing/attempt";
import { useWorkspaceStore } from "../store/workspace";
import type { AtomPickLeaseRequest, MolecularViewer, ViewerMeasurementTarget, ViewerStructure } from "../viewer/MolecularViewer";
import { componentHierarchy, molecularEntry, molecularProject, proteinStructure } from "./molecular-fixtures";

const a = molecularEntry("a", "Anchor", "ligand");
const b = molecularEntry("b", "Pose", "ligand");
const c = molecularEntry("c", "Pose", "ligand");
const bound = molecularEntry("p", "Bound", "complex");
const hidden = { ...molecularEntry("x", "Excluded", "ligand"), visible: false };
const button = (name: string) => screen.getByRole("button", { name });
const select = (name: string, value: string) => fireEvent.change(screen.getByRole("combobox", { name }), { target: { value } });

function setup(entries = [a,b,c,hidden]) {
  const project = molecularProject(entries);
  useWorkspaceStore.getState().setActiveProjectId(project.id);
  const client = new QueryClient();
  const reserve = vi.fn();
  const attempts = new EditAttemptController();
  const protein: AlignmentControls = { entries: [], labels: new Map(), reference: null, mobileIds: [], pin: vi.fn(),
    pinned: false, fallback: false, dismissFallback: vi.fn(), unavailable: "Include at least two protein structures to align." };
  let lease: AtomPickLeaseRequest | undefined;
  const release = vi.fn();
  const marks = vi.fn<NonNullable<MolecularViewer["setAlignmentTargets"]>>().mockResolvedValue();
  const acquire = vi.fn((request: AtomPickLeaseRequest) => { lease = request; return release; });
  const viewer = { acquireAtomPickLease: acquire, setAlignmentTargets: marks } as unknown as MolecularViewer;
  const sources = entries.map<ViewerStructure>(entry => {
    const normalized = proteinStructure();
    if (entry.structure_type === "complex") normalized.residues[0].component_type = "ligand";
    normalized.atoms[2].coordinates = [1,1,0];
    normalized.atoms.push({ ...normalized.atoms[0], id: 4, name: "H4", element: "H" });
    return { entryId: entry.id, artifactId: entry.current_artifact_id!, label: entry.name,
      normalized, atomIds: normalized.atoms.map(atom => atom.id), hierarchy: componentHierarchy(normalized),
      projection: { format: "mol", data: "" }, settings: entry.viewer_settings };
  });
  const scene = { viewer, ready: true, sources, releaseMeasurements: vi.fn() };
  function Harness({ value }: { value: Project }) {
    const visit = useWorkspaceStore(state => state.projectVisit);
    const session = useAlignment(value, visit, protein, "name",
      { schema_version: 1, atoms: [], granularity: "atom", source: "viewer" },
      run => run(), attempts, vi.fn(), vi.fn(), false, reserve);
    const state = session.controls.ligandPanel;
    return <>
      <button onClick={session.controls.onLigand}>Launch</button>
      {state && <LigandPanel project={value} state={state} scene={scene}/>}
    </>;
  }

  const view = (value: Project) => <QueryClientProvider client={client}><Tooltip.Provider>
    <Harness value={value}/>
  </Tooltip.Provider></QueryClientProvider>;
  const { rerender } = render(view(project));
  fireEvent.click(button("Launch"));
  return {
    changeProject: () => rerender(view({ ...project, revision: project.revision + 1 })),
    reserve, release, marks,
    pick: (id: string, atom: number) => act(() => {
      if (!lease?.isCurrent()) throw new Error("Inactive lease");
      lease.onPick({ reference: { structure_id: id, atom_id: atom }, source: sources.find(s => s.entryId === id)!,
        sceneGeneration: 1, sourceOperation: 1 });
    }),
  };
}

afterEach(() => {
  cleanup();
  useWorkspaceStore.getState().setActiveProjectId(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("never promotes an embedded reference to mobile, and sends only active mappings", () => {
  const entries = [a, b, c, bound];
  const draft = ligandDraft(entries);
  const pairs: Record<string, AtomPair[]> = { b: [[1,2]], c: [[2,1]] };
  draft.options.pairs = pairs;
  expect(ligandRequest(draft).options.pairs).toEqual({});
  expect(chooseMobiles(draft, ["c"]).options.pairs).toEqual({ c: [[2,1]] });
  const target = chooseReference(draft, bound.id, entries);
  expect(target.mobile_ids).toEqual(["a","b","c"]);
  expect(target.options.pairs).toEqual({});
  expect(chooseReference(target, c.id, entries).mobile_ids).toEqual(["a","b"]);
});

it("lets the user pick roles independently of the protein prerequisites and disambiguates duplicates", () => {
  const { pick, release } = setup();
  expect(screen.queryByText("Excluded")).toBeNull();
  expect(screen.getByLabelText("Pose · entry 1")).toBeChecked();
  fireEvent.click(button("Pick mobile"));
  const grip = button("Move Ligand Superposition");
  grip.focus();
  fireEvent.click(grip);
  expect(grip).toHaveAttribute("aria-expanded", "true");
  fireEvent.keyDown(grip, { key: "Escape" });
  expect(grip).toHaveAttribute("aria-expanded", "false");
  fireEvent.keyDown(grip, { key: "ArrowLeft" });
  expect(screen.getByRole("complementary", { name: "Ligand Superposition" })).toHaveAttribute("data-placed");
  fireEvent.click(button("Collapse Ligand Superposition"));
  fireEvent.click(button("Expand Ligand Superposition"));
  fireEvent.keyDown(grip, { key: "Home" });
  expect(release).not.toHaveBeenCalled();
  pick("a",1);
  expect(screen.getByRole("alert")).toHaveTextContent("standalone mobile");
  pick("b",1);
  expect(screen.getByLabelText("Pose · entry 1")).not.toBeChecked();
  fireEvent.click(button("Pick reference"));
  pick("c",2);
  expect(screen.getByRole("combobox", { name: "Reference" })).toHaveValue("c");
  expect(screen.getByLabelText("Anchor")).toBeChecked();
  expect(release).toHaveBeenCalledTimes(2);
});

it("resolves a residue pick to its exact embedded instance without repeating the location", async () => {
  const candidates = vi.spyOn(ligandApi, "candidates").mockResolvedValue({
    project_id: "project-1", entry_id: bound.id, artifact_id: bound.current_artifact_id,
    designation: bound.ligand_designation, input_hash: "verified", resolver_version: POLICY,
    total: 1, offset: 0, limit: 12, view: "all", selectable_candidate_keys: ["btn"],
    designated_candidate: null, warnings: [],
    candidates: [{
      candidate_key: "btn", atom_ids: [1,2], residue_ids: [1], component_ids: ["component-residue-1"],
      label: "BTN 301 · chain A", locations: [{ residue_id: 1, residue_name: "BTN", chain_id: 1, chain_name: "A",
        author_number: 301, insertion_code: null, source_entity_id: null, source_asym_id: null }],
      boundary_status: "source_instance", potential_ligand: true, reason_codes: [], provenance: [],
      heavy_atom_count: 2, formal_charge: 0, formula: null, molecular_weight: null, chemistry_status: "unavailable",
      chemistry_reason: null, chemical_input_hash: null, occurrence_count: null, occurrence_basis: null, occurrence_reason: null,
    }],
  });
  const { pick } = setup([a,b,bound]);
  fireEvent.click(button("Pick reference"));
  pick("p", 2);
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Reference ligand" })).toHaveValue("btn"));
  expect(candidates.mock.calls[0][5]).toBe("component-residue-1");
  expect(screen.getByRole("option", { name: "BTN 301 · chain A · #1" })).toBeVisible();
  expect(button("Preview")).toBeEnabled();
});

it("warns about locked in-place edits and lets the user select copies", () => {
  setup([a,{ ...b, locked: true }]);
  expect(button("Preview")).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("locked");
  fireEvent.click(screen.getByLabelText("Create aligned copies"));
  expect(button("Preview")).toBeEnabled();
});

it("releases a pending preview on a new revision and ignores the late response", async () => {
  const { reserve, changeProject } = setup([a,b]);
  let resolve!: (response: Response) => void;
  const request = vi.fn<typeof fetch>(() => new Promise(done => { resolve = done; }));
  vi.stubGlobal("fetch", request);
  fireEvent.click(button("Preview"));
  expect(reserve).toHaveBeenLastCalledWith(true);
  const init = request.mock.calls[0][1]!;
  if (typeof init.body !== "string") throw new Error("Expected a JSON alignment request");
  expect(JSON.parse(init.body)).toMatchObject({ expected_revision: 2, mobile_ids: ["b"],
    options: { method: "automatic", kind: "ligand", flexible: false, samples: 8 } });
  changeProject();
  expect(init.signal?.aborted).toBe(true);
  await act(async () => {
    resolve(Response.json({ reports: {}, errors: { b: "Late result" }, patches: [] }));
    await Promise.resolve();
  });
  expect(screen.queryByRole("complementary")).toBeNull();
  expect(reserve).toHaveBeenLastCalledWith(false);
});

it("keeps separate mappings and numbered markers, rejecting invalid picks without advancing", async () => {
  const { pick, marks, release } = setup();
  select("Method", "manual");
  fireEvent.click(button("Pick pairs"));
  pick("b",1);
  expect(screen.getByRole("alert")).toHaveTextContent("Choose an atom in Anchor");
  pick("a",4);
  expect(screen.getByRole("alert")).toHaveTextContent("heavy atom");
  pick("a",1); pick("b",3);
  pick("a",1);
  expect(screen.getByRole("alert")).toHaveTextContent("already paired");
  pick("a",2); pick("b",2);
  pick("a",3); pick("b",1);
  const last = () => marks.mock.calls.at(-1)![0].map((t: ViewerMeasurementTarget) =>
    [t.reference.structure_id, t.reference.atom_id, t.index]);
  expect(last()).toEqual([["a",1,1],["b",3,1],["a",2,2],["b",2,2],["a",3,3],["b",1,3]]);
  fireEvent.keyDown(window, { key: "Escape" });
  expect(release).toHaveBeenCalledOnce();
  expect(button("Preview")).toBeDisabled();
  select("Active mobile", "c");
  expect(last()).toEqual([]);
  select("Reference atom", "1"); select("Mobile atom", "1"); fireEvent.click(button("Add pair"));
  expect(last()).toEqual([["a",1,1],["c",1,1]]);
  select("Active mobile", "b");
  fireEvent.click(button("Remove pair 2"));
  expect(last()).toEqual([["a",1,1],["b",3,1],["a",3,2],["b",1,2]]);
  fireEvent.click(button("Edit pair 2")); select("Mobile atom", "2"); fireEvent.click(button("Save pair 2"));
  expect(last().at(-1)).toEqual(["b",2,2]);
  select("Reference", "b");
  expect(screen.getByRole("option", { name: "Anchor · 0 pairs" })).toBeVisible();
  expect(last()).toEqual([]);
  fireEvent.click(button("Cancel"));
  await waitFor(() => expect(screen.queryByRole("complementary")).toBeNull());
});
