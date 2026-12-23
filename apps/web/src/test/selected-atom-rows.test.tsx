import { present, recordingEntry } from "./trajectoryDisplayFixture";
import { retireFrame } from "../trajectory/presented";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Entry, NormalizedStructure, Selection, StructureProjection } from "../api/types";
import { molecularApi } from "../api/client";
import { LowerPanel } from "../components/LowerPanel";
import { currentEntryIndex, selectedAtomRows } from "../components/selectedAtomRows";
import { structureQueryKey } from "../structures/query";
import { molecularEntry, molecularProject, proteinStructure } from "./molecular-fixtures";

// Declared synthetic facts only; these tests make no chemistry/preparation claim.
function source(): NormalizedStructure {
  const base = proteinStructure();
  const atoms = [
    { ...base.atoms[0], id: 7, name: "Alpha", element: "C", residue_id: 0,
      coordinates: [1.23456, -0, -2] as [number, number, number], formal_charge: 0 },
    { ...base.atoms[1], id: 9001, name: "Orphan", residue_id: null, formal_charge: null },
  ];
  return { ...base, atoms, bonds: [], chains: [{ id: 0, name: "", entity_type: "polymer" }],
    residues: [{ ...base.residues[0], id: 0, chain_id: 0, name: "GLY", author_number: 0, label_number: 17 }],
    active_conformer_id: 0, conformers: [{ id: 0, name: "Declared coordinates", coordinates: atoms.map(atom => atom.coordinates) }] };
}
function entry(id: string, structure = source()): Entry {
  return { ...molecularEntry(id, `Entry ${id}`, "protein"), atom_ids: structure.atoms.map(atom => atom.id),
    atom_count: structure.atoms.length, residue_count: structure.residues.length, bond_count: 0 };
}
const selected = (...pairs: [string, number][]): Selection => ({ schema_version: 1,
  atoms: pairs.map(([structure_id, atom_id]) => ({ structure_id, atom_id })), granularity: "atom", source: "inspector" });
function frozen<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) frozen(child);
    Object.freeze(value);
  }
  return value;
}
const clients: QueryClient[] = [];
afterEach(() => { cleanup(); for (const client of clients.splice(0)) client.clear(); vi.restoreAllMocks(); });

describe("selected-atom row facts", () => {
  it("preserves qualified order and gapped/shared local IDs without deduplicating references", () => {
    const a = source(), b = source(); b.atoms[0] = { ...b.atoms[0], name: "Beta", formal_charge: -1, coordinates: [8, 9, 10] };
    const entries = currentEntryIndex([entry("A", a), entry("B", b)]);
    const selection = selected(["B", 7], ["A", 9001], ["A", 7], ["B", 7]);
    const rows = selectedAtomRows(selection, entries, new Map([["A", a], ["B", b]]));
    expect(rows.map(row => `${row.reference.structure_id}:${row.atom.id}`)).toEqual(["B:7", "A:9001", "A:7", "B:7"]);
    expect(rows.map(row => row.atom.name)).toEqual(["Beta", "Orphan", "Alpha", "Beta"]);
    expect(rows[0].atom.coordinates).toEqual([8, 9, 10]); expect(rows[2].atom.coordinates).toEqual([1.23456, -0, -2]);
    expect(rows[0].entry.name).toBe("Entry B"); expect(rows[2].entry.name).toBe("Entry A");
  });

  it("preserves first entry, atom, residue and chain records when invalid duplicate IDs exist", () => {
    const structure = source(), first = entry("A", structure);
    structure.atoms.push({ ...structure.atoms[0], name: "Wrong atom" });
    structure.residues.push({ ...structure.residues[0], name: "Wrong residue" });
    structure.chains.push({ ...structure.chains[0], name: "Wrong chain" });
    const row = selectedAtomRows(selected(["A", 7]), currentEntryIndex([first, { ...first, name: "Wrong entry" }]), new Map([["A", structure]]))[0];
    expect(row.entry).toBe(first); expect(row.atom).toBe(structure.atoms[0]);
    expect(row.residue).toBe(structure.residues[0]); expect(row.chain).toBe(structure.chains[0]);
  });

  it("omits missing entries/atoms while retaining orphan and missing residue/chain placeholders", () => {
    const structure = source();
    structure.atoms.push({ ...structure.atoms[0], id: 42, residue_id: 88 }, { ...structure.atoms[0], id: 99, residue_id: 1 });
    structure.residues.push({ ...structure.residues[0], id: 1, chain_id: 999 });
    const rows = selectedAtomRows(selected(["missing", 7], ["A", 123], ["A", 9001], ["A", 42], ["A", 99]),
      currentEntryIndex([entry("A", structure)]), new Map([["A", structure]]));
    expect(rows.map(row => row.atom.id)).toEqual([9001, 42, 99]);
    expect(rows[0].residue).toBeUndefined(); expect(rows[1].residue).toBeUndefined();
    expect(rows[2].residue?.id).toBe(1); expect(rows.every(row => row.chain === undefined)).toBe(true);
    expect(selectedAtomRows(selected(["A", 7]), currentEntryIndex([entry("A")]), new Map())).toEqual([]);
  });

  it("uses current entry metadata and replaced molecular facts on every call", () => {
    const a = source(), original = entry("A", a), selection = selected(["A", 7]);
    const first = selectedAtomRows(selection, currentEntryIndex([original]), new Map([["A", a]]))[0];
    const replacement = { ...a, atoms: [{ ...a.atoms[0], name: "New facts", coordinates: [4, 5, 6] as [number, number, number] }] };
    const renamed = { ...original, name: "Renamed", current_artifact_id: "next" };
    const next = selectedAtomRows(selection, currentEntryIndex([renamed]), new Map([["A", replacement]]))[0];
    expect(first.atom.name).toBe("Alpha"); expect(next.atom.name).toBe("New facts");
    expect(next.atom.coordinates).toEqual([4, 5, 6]); expect(next.entry.name).toBe("Renamed");
    expect(selectedAtomRows(selection, currentEntryIndex([]), new Map([["A", a]]))).toEqual([]);
    // Mutable interfaces do not create a hidden cross-call cache assumption.
    a.atoms = [{ ...a.atoms[0], name: "Fresh array" }];
    expect(selectedAtomRows(selection, currentEntryIndex([original]), new Map([["A", a]]))[0].atom.name).toBe("Fresh array");
  });

  it("shares one source within a derivation without sharing entry metadata or mutating frozen inputs", () => {
    const structure = frozen(source()), entries = frozen([entry("A", structure), entry("B", structure)]);
    const selection = frozen(selected(["B", 7], ["A", 7], ["A", 9001]));
    const before = JSON.stringify({ structure, entries, selection });
    const rows = selectedAtomRows(selection, currentEntryIndex(entries), new Map([["A", structure], ["B", structure]]));
    expect(rows[0].atom).toBe(structure.atoms[0]); expect(rows[1].atom).toBe(structure.atoms[0]);
    expect(rows[0].entry).toBe(entries[1]); expect(rows[1].entry).toBe(entries[0]);
    expect(rows[0].residue?.author_number).toBe(0); expect(rows[0].atom.formal_charge).toBe(0);
    expect(Object.is(rows[0].atom.coordinates[1], -0)).toBe(true);
    expect(JSON.stringify({ structure, entries, selection })).toBe(before);
  });
});

function projection(e: Entry, structure = source()): StructureProjection {
  return { entry_id: e.id, artifact_id: e.current_artifact_id!, structure,
    hierarchy: { schema_version: 1, components: [], warnings: [] }, viewer: { format: "pdb", data: "synthetic only" } };
}
function clientFor(e: Entry, data: StructureProjection) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); clients.push(client);
  client.setQueryData(structureQueryKey("project-1", e.id, e.current_artifact_id), data);
  return client;
}
function panel(client: QueryClient, e: Entry, selection: Selection, onSelection = vi.fn()) {
  return <QueryClientProvider client={client}><LowerPanel project={molecularProject([e])} selection={selection}
    onSelection={onSelection} tab="properties" onTabChange={vi.fn()} onNewJob={vi.fn()}
    onProjectUpdate={vi.fn()} onNotice={vi.fn()} /></QueryClientProvider>;
}

describe("selected-atom table integration", () => {
  it("keeps zero, placeholders, coordinate formatting and canonical singleton row clicks", () => {
    const e = entry("A"), data = projection(e), client = clientFor(e, data), clicked = vi.fn();
    const read = vi.spyOn(molecularApi, "structure").mockRejectedValue(new Error("Unexpected synthetic read"));
    render(panel(client, e, selected(["A", 7], ["A", 9001]), clicked));
    const region = screen.getByRole("region", { name: "Selected atom properties" });
    const rows = within(region).getAllByRole("row").slice(1);
    expect(within(rows[0]).getAllByRole("cell").map(cell => cell.textContent)).toEqual([
      "Entry A", "7", "Alpha", "C", "GLY 0", "-", "0", "1.235", "0.000", "-2.000",
    ]);
    expect(within(rows[1]).getAllByRole("cell").slice(4, 7).map(cell => cell.textContent)).toEqual(["-", "-", "-"]);
    fireEvent.click(rows[0]);
    expect(clicked).toHaveBeenCalledWith({ schema_version: 1, atoms: [{ structure_id: "A", atom_id: 7 }], granularity: "atom", source: "inspector" });
    expect(read).not.toHaveBeenCalled(); expect(data.structure.atoms[0].coordinates).toEqual([1.23456, -0, -2]);
  });

  it.each(["stale-artifact", "coordinate-seed"] as const)("keeps %s rows ineligible", async kind => {
    const e = entry("A"), data = projection(e);
    if (kind === "stale-artifact") data.artifact_id = "old"; else data.projection_state = "coordinate-seed";
    const client = clientFor(e, data);
    vi.spyOn(molecularApi, "structure").mockRejectedValue(new Error("Synthetic source unavailable"));
    render(panel(client, e, selected(["A", 7])));
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Selected atom properties" })).getAllByRole("row")).toHaveLength(1);
  });

  it.each(["source fact", "warning"])("shows unavailable coordinates when marked by a %s", marker => {
    const e = entry("A"), data = projection(e);
    if (marker === "source fact") Object.assign(data.structure, { source: { facts: { missing_coordinates: true } } });
    else data.structure.warnings.push({ code: "missing_coordinates", message: "Positions unavailable",
      severity: "warning", operation: "hydrogen.add", field: "coordinates", blocking: false });
    data.structure.atoms[0].coordinates = [0, 0, 0];
    render(panel(clientFor(e, data), e, selected(["A", 7])));
    const region = screen.getByRole("region", { name: "Selected atom properties" });
    const row = within(region).getAllByRole("row")[1];
    expect(within(row).getAllByRole("cell").slice(-3).map(cell => cell.textContent)).toEqual(["-", "-", "-"]);
  });

  it("updates rows for current-artifact replacement and entry renaming", () => {
    const e = entry("A"), client = clientFor(e, projection(e));
    vi.spyOn(molecularApi, "structure").mockRejectedValue(new Error("Unexpected synthetic read"));
    const rendered = render(panel(client, e, selected(["A", 7])));
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    const nextEntry = { ...e, name: "Current name", current_artifact_id: "next" }, next = source();
    next.atoms[0] = { ...next.atoms[0], name: "Current atom", coordinates: [8, 9, 10] };
    client.setQueryData(structureQueryKey("project-1", e.id, "next"), projection(nextEntry, next));
    rendered.rerender(panel(client, nextEntry, selected(["A", 7])));
    expect(screen.queryByText("Alpha")).not.toBeInTheDocument(); expect(screen.getByText("Current atom")).toBeInTheDocument();
    expect(screen.getByText("Current name")).toBeInTheDocument(); expect(screen.getByText("8.000")).toBeInTheDocument();
  });

  it("retains the empty-selection presentation", () => {
    const e = entry("A"), client = clientFor(e, projection(e));
    render(panel(client, e, selected()));
    expect(screen.getByText("Select atoms to inspect their properties.")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Selected atom properties" })).getAllByRole("row")).toHaveLength(1);
  });
});

it.each([false, true])("retires the last excluded properties observer even with another selection (%s)", async keepFirst => {
  const a = entry("A"), b = entry("B");
  const client = clientFor(a, projection(a));
  const key = structureQueryKey("project-1", b.id, b.current_artifact_id);
  client.setQueryData(key, projection(b));
  const read = vi.spyOn(molecularApi, "structure").mockRejectedValue(new Error("Unexpected read"));
  const before = keepFirst ? selected(["A", 7], ["B", 7]) : selected(["B", 7]);
  const after = keepFirst ? selected(["A", 7]) : selected();
  const view = (visible: boolean, selection: Selection) => <QueryClientProvider client={client}><LowerPanel
    project={molecularProject([a, { ...b, visible }])} selection={selection} onSelection={vi.fn()}
    tab="properties" onTabChange={vi.fn()} onNewJob={vi.fn()} onProjectUpdate={vi.fn()} onNotice={vi.fn()} />
  </QueryClientProvider>;
  const rendered = render(view(true, before));
  const query = client.getQueryCache().find({ queryKey: key })!;
  expect(query.getObserversCount()).toBe(1);
  rendered.rerender(view(false, after));
  expect(query.getObserversCount()).toBe(0);
  rendered.rerender(view(false, before));
  expect(query.getObserversCount()).toBe(0);
  expect(screen.queryByText("Entry B")).not.toBeInTheDocument();
  await act(() => client.invalidateQueries({ queryKey: key }));
  expect(read).not.toHaveBeenCalled();
});

it("shows acknowledged coordinates and basis in Properties without falling back to frame one", () => {
  const e = recordingEntry(entry("A"));
  render(panel(clientFor(e, projection(e)), e, selected(["A", 7])));
  expect(screen.getByText(/Frame unavailable/)).toBeDefined();
  expect(screen.queryByText("1.235")).toBeNull();
  act(() => present(e, 3));
  expect(screen.getByText("30.000")).toBeDefined();
  expect(screen.getByText(/Average · frame 4/)).toBeDefined();
  act(() => retireFrame("project-1", e.id));
  expect(screen.queryByText("30.000")).toBeNull();
});
