import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { AtomReference, Entry, StructureProjection } from "../api/types";
import { interactionApi } from "../api/client";
import { canonicalSelection } from "../selection/selection";
import { useInteractionStore } from "../store/interactions";
import { interactionParticipants, interactionRecordKey } from "../interactions/presentation";
import { captureSelectionTarget } from "../interactions/target";
import { INTERACTION_KINDS, type InteractionDisplayState, type InteractionRecord, type InteractionResult } from "../interactions/types";
import { useInteractionInspection, type InteractionNativeState } from "../interactions/useInteractionInspection";
import { interactionKey } from "../interactions/useInteractions";
import * as visibilityFilter from "../interactions/filter";
import type { MolecularViewer, ViewerStructure } from "../viewer/MolecularViewer";
import { componentHierarchy, molecularEntry, molecularProject, proteinStructure, viewerSettings } from "./molecular-fixtures";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const ref = (structure_id: string, atom_id: number): AtomReference => ({ structure_id, atom_id });
function fixture() {
  const entries = ["a", "b"].map(id => molecularEntry(id, `Entry ${id}`, "protein"));
  const project = molecularProject(entries);
  const projections = new Map(entries.map(entry => {
    const normalized = proteinStructure();
    normalized.residues = normalized.residues.map(residue => ({ ...residue, component_type: "ligand" }));
    const shift = entry.id === "b" ? 6 : 0;
    normalized.conformers = [{ id: 1, name: "Current", coordinates: normalized.atoms.map(({ coordinates: [x, y, z] }) => [x + shift, y, z]) }];
    return [entry.id, { entry_id: entry.id, artifact_id: entry.current_artifact_id!, structure: normalized,
      hierarchy: componentHierarchy(normalized), viewer: { format: "mmcif", data: "projection" } } satisfies StructureProjection] as const;
  }));
  const structures: ViewerStructure[] = entries.map(entry => ({ entryId: entry.id, label: entry.name,
    normalized: projections.get(entry.id)!.structure, hierarchy: projections.get(entry.id)!.hierarchy,
    projection: projections.get(entry.id)!.viewer, atomIds: entry.atom_ids, settings: viewerSettings() }));
  const records: InteractionRecord[] = [
    { kind: "hydrogen_bond", scope: "inter", participants: [[ref("a", 1), ref("a", 2)], [ref("b", 1)]], endpoints: [[0, 0, 0], [2, 0, 0]], geometry: { distance: 2, donor_acceptor_distance: 3, donor_angle: 180 } },
    { kind: "salt_bridge", scope: "inter", participants: [[ref("a", 3)], [ref("b", 2)]], endpoints: [[0, 0, 0], [4, 0, 0]], geometry: { distance: 3.5, charge_1: 1, charge_2: -1 } },
    { kind: "clash", scope: "intra", participants: [[ref("a", 1)], [ref("a", 3)]], endpoints: [[0, 0, 0], [1, 0, 0]], geometry: { distance: 1, overlap: 1.4 } },
  ];
  const inputs = entries.map(entry => ({ entry_id: entry.id, artifact_id: entry.current_artifact_id! }));
  const result: InteractionResult = { profile: "interaction-v1", frame: "workspace-cartesian", inputs, records,
    coverage: Object.fromEntries(INTERACTION_KINDS.map(kind => [kind, { status: "complete", assessed_atoms: 6, skipped_atoms: 0 }])) as InteractionResult["coverage"],
    warnings: [{ entry_id: "a", code: "explicit_hydrogens_required", message: "Prepare supplied H at the known donor.", atom_ids: [2] }], candidate_comparisons: 2 };
  const store = useInteractionStore.getState();
  store.setProject("reset"); store.setProject(project.id);
  store.toggleType("hydrogen_bond"); store.toggleType("salt_bridge"); store.publish(project.id, interactionKey(project.id, inputs), result);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(["project", project.id], project);
  const onSelect = vi.fn<(atoms: AtomReference[]) => void>();
  const focusAtoms = vi.fn<(atoms: AtomReference[]) => void>();
  const viewer = { current: { focusAtoms } as unknown as MolecularViewer };
  const props = { project, selection: canonicalSelection([]), inspectedEntryId: null as string | null, projections, structures, isolation: null,
    paused: false, busy: false, viewerReady: true, viewReady: true, viewError: null as string | null, retryView: vi.fn(), viewer,
    native: null as InteractionNativeState | null, renderFailure: null, onSelect };
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  const hook = renderHook(next => useInteractionInspection(next), { initialProps: props, wrapper });
  function acknowledge(shown = records.slice(0, 2), extra: Partial<InteractionDisplayState> = {}) {
    const state: InteractionDisplayState = { displayKey: hook.result.current.displayKey, sceneGeneration: 1, status: "ready",
      installedRecordKeys: shown.map(interactionRecordKey), countsByKind: Object.fromEntries(INTERACTION_KINDS.map(kind => [kind, shown.filter(record => record.kind === kind).length])) as InteractionDisplayState["countsByKind"], ...extra };
    props.native = { viewer: viewer.current, state }; hook.rerender({ ...props });
  }
  return { ...hook, props, records, analysisResult: result, store, queryClient, onSelect, focusAtoms, acknowledge };
}

it.each([
  ["unavailable", "Chemistry unavailable · review warnings"],
  ["partial", "No contacts detected in assessed sites"],
  ["complete", "No contacts detected for enabled types and scopes"],
] as const)("distinguishes %s input coverage after installation", (status, message) => {
  const h = fixture();
  const coverage = { ...h.analysisResult.coverage };
  for (const kind of ["hydrogen_bond", "salt_bridge"] as const) {
    const assessed = status === "complete" ? 6 : status === "partial" ? 3 : 0;
    coverage[kind] = { status, assessed_atoms: assessed, skipped_atoms: 6 - assessed };
  }
  act(() => h.store.publish(h.props.project.id, interactionKey(h.props.project.id, h.analysisResult.inputs),
    { ...h.analysisResult, coverage, records: [], warnings: status === "complete" ? [] : h.analysisResult.warnings }));
  expect(h.result.current.panel.status.phase).toBe("rendering");
  h.acknowledge([]);
  const panel = h.result.current.panel;
  expect(panel.status.message).toContain(message);
  if (status === "partial") expect(panel.status.message).toContain("partial input coverage");
  if (status === "unavailable") {
    expect(panel.status.message).not.toContain("0 detected");
    act(() => panel.onSelectWarning(panel.warnings[0].key));
    expect(h.onSelect).toHaveBeenCalledWith([ref("a", 2)]);
  }
});

it("reports shown records only from the matching final native receipt", () => {
  const h = fixture();
  expect(h.result.current.panel.status.phase).toBe("rendering");
  expect(h.result.current.panel.categories.salt_bridge).toMatchObject({ detected: 1, shown: null });
  h.acknowledge([h.records[0]]);
  expect(h.result.current.panel.status.message).toContain("1 shown · 2 detected");
  expect(h.result.current.panel.categories.salt_bridge.shown).toBe(0);
  expect(h.result.current.panel.categories.hydrogen_bond.shown).toBe(1);
  h.acknowledge([h.records[0]], { displayKey: "retired-key" });
  expect(h.result.current.panel.status.phase).toBe("rendering");
  h.props.native = { viewer: {} as MolecularViewer, state: { ...h.props.native!.state, displayKey: h.result.current.displayKey } };
  h.rerender({ ...h.props });
  expect(h.result.current.panel.categories.hydrogen_bond.shown).toBeNull();
});

it("reuses display work across native receipts and changing irrelevant renderer wrappers", () => {
  const filtering = vi.spyOn(visibilityFilter, "filterInteractions");
  const h = fixture(), records = h.result.current.displayRecords, key = h.result.current.displayKey;
  filtering.mockClear();
  h.props.structures = h.props.structures.map(source => ({ ...source, atomIds: [...source.atomIds],
    projection: { ...source.projection }, pockets: {} }));
  h.rerender({ ...h.props });
  h.acknowledge(); h.rerender({ ...h.props });
  expect(filtering).not.toHaveBeenCalled();
  expect(h.result.current.displayRecords).toBe(records);
  expect(h.result.current.displayKey).toBe(key);
  act(() => { h.result.current.panel.onAppearanceChange("hydrogen_bond", { width: 4 }); });
  expect(filtering).not.toHaveBeenCalled();
  expect(h.result.current.displayRecords).toBe(records);
  expect(h.result.current.displayKey).not.toBe(key);
  h.props.structures = h.props.structures.map((source, index) => index ? source : { ...source,
    settings: { ...source.settings, components: { ...source.settings.components, ligands: false } } });
  h.rerender({ ...h.props });
  expect(filtering).toHaveBeenCalledOnce();
  expect(h.result.current.displayRecords).toHaveLength(0);
  expect(Object.keys(filtering.mock.calls[0][2][0]).sort()).toEqual(["entryId", "hierarchy", "normalized", "settings"]);
});

it.each(["entryId", "normalized", "hierarchy", "settings"] as const)("invalidates the display when the consumed %s source changes", field => {
  const filtering = vi.spyOn(visibilityFilter, "filterInteractions");
  const h = fixture(), before = h.result.current.displayRecords;
  filtering.mockClear();
  h.props.structures = h.props.structures.map((source, index) => index ? source : {
    ...source, [field]: field === "entryId" ? "replacement-entry" : { ...source[field] },
  });
  h.rerender({ ...h.props });
  expect(filtering).toHaveBeenCalledOnce();
  expect(h.result.current.displayRecords).not.toBe(before);
});

it("retires shown counts and Focus during a native source failure without repeating chemistry", () => {
  const analyze = vi.spyOn(interactionApi, "analyze");
  const h = fixture(), key = interactionRecordKey(h.records[0]);
  h.acknowledge([h.records[0]]);
  act(() => { h.result.current.panel.onInspectContact(key); });
  expect(h.result.current.panel.inspected?.focusUnavailable).toBeNull();
  h.acknowledge([], { status: "error", error: "The molecular scene is unavailable. Reload the structures before displaying interactions." });
  expect(h.result.current.panel.status.phase).toBe("error");
  expect(h.result.current.panel.status.message).toContain("molecular scene is unavailable");
  expect(h.result.current.panel.categories.hydrogen_bond.shown).toBeNull();
  expect(h.result.current.panel.inspected?.focusUnavailable).toContain("display is unavailable");
  act(() => { h.result.current.panel.onFocusContact(key); });
  expect(h.focusAtoms).not.toHaveBeenCalled();
  const failedKey = h.result.current.displayKey;
  expect(h.result.current.panel.retryLabel).toBe("Retry interaction display");
  act(() => { h.result.current.panel.onRetry?.(); });
  expect(h.result.current.displayKey).not.toBe(failedKey);
  expect(h.result.current.panel.categories.hydrogen_bond.shown).toBeNull();
  expect(analyze).not.toHaveBeenCalled();
  expect(h.onSelect).not.toHaveBeenCalled();
  h.acknowledge([h.records[0]]);
  expect(h.result.current.panel.status.phase).toBe("ready");
  expect(h.result.current.panel.inspected?.focusUnavailable).toBeNull();
});

it("explains coincident marker endpoints while keeping detected participants selectable", () => {
  const h = fixture();
  const coincident: InteractionRecord = { ...h.records[0], kind: "pi_pi", endpoints: [[0, 0, 0], [0, 0, 0]], geometry: { distance: 0, plane_angle: 0, offset_1: 0, offset_2: 0 } };
  act(() => {
    h.store.toggleType("pi_pi");
    h.store.publish(h.props.project.id, interactionKey(h.props.project.id, h.analysisResult.inputs), { ...h.analysisResult, records: [coincident] });
  });
  const key = interactionRecordKey(coincident);
  h.acknowledge([]);
  act(() => { h.result.current.panel.onInspectContact(key); });
  expect(h.result.current.panel.categories.pi_pi).toMatchObject({ detected: 1, shown: 0 });
  expect(h.result.current.panel.inspected?.focusUnavailable).toContain("coincident interaction endpoints");
  expect(h.result.current.panel.inspected?.selectUnavailable).toBeNull();
  expect(h.result.current.panel.status.message).toContain("coincident endpoints");
  expect(h.result.current.panel.status.message).not.toContain("participants hidden");
  act(() => { h.result.current.panel.onFocusContact(key); h.result.current.panel.onSelectContact(key); });
  expect(h.focusAtoms).not.toHaveBeenCalled();
  expect(h.onSelect).toHaveBeenCalledWith(interactionParticipants(coincident));
});

it("captures a partial donor group on mode entry and updates only on a deliberate selection action", () => {
  const h = fixture();
  h.props.selection = canonicalSelection([ref("a", 1)]); h.rerender({ ...h.props });
  act(() => { h.result.current.panel.onTargetModeChange("selection"); });
  expect(h.result.current.panel.contacts).toHaveLength(1);
  const key = h.result.current.panel.contacts[0].key;
  h.acknowledge([h.records[0]]);
  act(() => { h.result.current.panel.onInspectContact(key); });
  expect(h.result.current.panel.inspected?.focusUnavailable).toBeNull();
  act(() => { h.result.current.panel.onFocusContact(key); h.result.current.panel.onSelectContact(key); });
  expect(h.focusAtoms).toHaveBeenCalledWith(interactionParticipants(h.records[0]));
  expect(h.onSelect).toHaveBeenCalledWith([ref("a", 1), ref("a", 2), ref("b", 1)]);
  h.props.selection = canonicalSelection([ref("a", 3)]); h.rerender({ ...h.props });
  expect(h.result.current.panel.contacts.map(row => row.key)).toEqual([key]);
  expect(useInteractionStore.getState().selectionTarget?.atoms).toEqual([ref("a", 1)]);
  expect(h.result.current.panel.target.selectionChanged).toBe(true);
  act(() => { h.result.current.panel.onCaptureSelection(); });
  expect(useInteractionStore.getState().selectionTarget?.atoms).toEqual([ref("a", 3)]);
  expect(h.result.current.panel.contacts.map(row => row.kind)).toEqual(["salt_bridge"]);
  expect(h.result.current.panel.inspected).toBeNull();
});

it("retains visibility choices and appearance without repeating cached chemistry", () => {
  const analyze = vi.spyOn(interactionApi, "analyze");
  const h = fixture(), before = JSON.stringify(h.props.project), cached = useInteractionStore.getState().cache;
  act(() => { h.result.current.panel.onAppearanceChange("hydrogen_bond", { color: "#abcdef", width: 4 }); h.result.current.panel.onShowChange(false); });
  expect(h.result.current.panel.status.message).toBe("Hidden · choices retained");
  expect(h.result.current.displayRecords).toHaveLength(0);
  act(() => { h.result.current.panel.onShowChange(true); });
  expect(h.result.current.panel.choices.types).toEqual(["hydrogen_bond", "salt_bridge"]);
  expect(h.result.current.panel.appearance.hydrogen_bond).toEqual({ color: "#abcdef", width: 4 });
  expect(useInteractionStore.getState().cache).toBe(cached);
  expect(analyze).not.toHaveBeenCalled();
  expect(JSON.stringify(h.props.project)).toBe(before);
});

it("retires inspected evidence on a new artifact even when structural record keys repeat", () => {
  const h = fixture(), key = interactionRecordKey(h.records[0]);
  act(() => { h.result.current.panel.onInspectContact(key); });
  expect(h.result.current.panel.inspected).not.toBeNull();
  const oldSelect = h.result.current.panel.onSelectContact;
  const project = { ...h.props.project, entries: h.props.project.entries.map(entry => entry.id === "a" ? { ...entry, current_artifact_id: "new-a" } : entry) };
  h.queryClient.setQueryData(["project", project.id], project);
  act(() => { oldSelect(key); });
  expect(h.onSelect).not.toHaveBeenCalled();
  h.props.project = project; h.rerender({ ...h.props });
  expect(h.result.current.panel.inspected).toBeNull();
  expect(h.result.current.panel.resultIdentity).toBeNull();
});

function designate(entry: Entry, atom_ids: number[]): Entry {
  return { ...entry, ligand_designation: { ...entry.ligand_designation, status: "resolved", instance_id: `instance-${entry.id}`,
    source_artifact_id: entry.current_artifact_id, atom_ids } };
}

it("uses the existing designation and retires the old marker/inspection on a radius change without new analysis", () => {
  const analyze = vi.spyOn(interactionApi, "analyze");
  const h = fixture(), key = interactionRecordKey(h.records[0]);
  h.props.project = { ...h.props.project, entries: h.props.project.entries.map(entry => entry.id === "a" ? designate(entry, [1, 2]) : entry) };
  h.props.inspectedEntryId = "a";
  h.queryClient.setQueryData(["project", h.props.project.id], h.props.project);
  h.rerender({ ...h.props });
  const before = JSON.stringify(h.props.project);
  act(() => { h.result.current.panel.onTargetModeChange("binding-site"); });
  expect(h.result.current.panel.target).toMatchObject({ mode: "binding-site", radius: 5, label: "Entry a · GLY 10 · chain A" });
  expect(h.result.current.panel.contacts.map(row => row.key)).toEqual([key]);
  h.acknowledge([h.records[0]]);
  act(() => { h.result.current.panel.onInspectContact(key); });
  const oldKey = h.result.current.displayKey;
  const oldReceipt = h.props.native;
  const oldActions = h.result.current.panel;
  expect(oldActions.inspected?.focusUnavailable).toBeNull();
  act(() => { h.result.current.panel.onBindingRadiusChange(4.999); });
  expect(h.result.current.displayKey).not.toBe(oldKey);
  expect(h.result.current.panel.inspected).toBeNull();
  expect(h.result.current.panel.categories.hydrogen_bond).toMatchObject({ shown: null, detected: 0 });
  act(() => { oldActions.onFocusContact(key); oldActions.onSelectContact(key); });
  expect(h.focusAtoms).not.toHaveBeenCalled();
  expect(h.onSelect).not.toHaveBeenCalled();
  h.acknowledge([]);
  expect(h.result.current.panel.status.message).toContain("No contacts detected");
  act(() => { h.result.current.panel.onBindingRadiusChange(5); });
  expect(h.result.current.panel.contacts.map(row => row.key)).toEqual([key]);
  expect(h.result.current.displayKey).not.toBe(oldKey);
  expect(h.result.current.panel.inspected).toBeNull();
  h.props.native = oldReceipt;
  h.rerender({ ...h.props });
  expect(h.result.current.panel.categories.hydrogen_bond.shown).toBeNull();
  expect(analyze).not.toHaveBeenCalled();
  expect(JSON.stringify(h.props.project)).toBe(before);
});

it("reports which visibility control can restore a hidden designated ligand", () => {
  const h = fixture();
  h.props.project = { ...h.props.project, entries: h.props.project.entries.map(entry => entry.id === "a" ? designate(entry, [1, 2]) : entry) };
  h.props.inspectedEntryId = "a";
  h.queryClient.setQueryData(["project", h.props.project.id], h.props.project);
  h.rerender({ ...h.props });
  act(() => { h.result.current.panel.onTargetModeChange("binding-site"); });
  h.acknowledge([h.records[0]]);
  h.props.structures = h.props.structures.map(source => source.entryId === "a" ? {
    ...source, settings: { ...source.settings, components: { ...source.settings.components, ligands: false } },
  } : source);
  h.rerender({ ...h.props }); h.acknowledge([]);
  expect(h.result.current.panel.status.message).toContain("0 shown · 1 detected");
  expect(h.result.current.panel.status.message).toContain("Reveal it in Components or clear isolation.");
});

it("offers structure recovery on a known projection failure and retires the receipt", () => {
  const h = fixture();
  h.acknowledge();
  h.props.viewReady = false;
  h.props.viewError = "A visible structure could not be loaded.";
  h.rerender({ ...h.props });
  expect(h.result.current.panel.status).toMatchObject({ phase: "error", message: h.props.viewError });
  expect(h.result.current.panel.categories.hydrogen_bond.shown).toBeNull();
  expect(h.result.current.panel.retryLabel).toBe("Retry structures");
  h.result.current.panel.onRetry?.();
  expect(h.props.retryView).toHaveBeenCalledOnce();
});

it("separates hidden participants from exclusion and retires stale superset records", () => {
  const h = fixture();
  h.props.structures = h.props.structures.map(source => source.entryId === "b" ? {
    ...source, settings: { ...source.settings, components: { ...source.settings.components, ligands: false } },
  } : source);
  h.rerender({ ...h.props }); h.acknowledge([]);
  expect(h.result.current.panel.status.message).toContain("0 shown · 2 detected");
  expect(h.result.current.panel.status.message).toContain("participants hidden");
  h.props.project = { ...h.props.project, entries: h.props.project.entries.map(entry => entry.id === "b" ? { ...entry, visible: false } : entry) };
  h.props.structures = h.props.structures.filter(source => source.entryId !== "b");
  h.rerender({ ...h.props }); h.acknowledge([]);
  expect(h.result.current.panel.status.phase).toBe("loading");
  expect(h.result.current.panel.categories.hydrogen_bond.detected).toBeNull();
  expect(h.result.current.panel.warnings).toEqual([]);
  expect(h.result.current.panel.categories.hydrogen_bond.coverage).toBeNull();
  h.props.project = { ...h.props.project, entries: h.props.project.entries.map(entry => entry.id === "b" ? { ...entry, current_artifact_id: "changed-hidden" } : entry) };
  h.rerender({ ...h.props }); h.acknowledge([]);
  expect(h.result.current.panel.status.phase).toBe("loading");
});

it("selects exact known warning IDs and refuses late actions against newer canonical state", () => {
  const h = fixture(), key = h.result.current.panel.warnings[0].key;
  act(() => { h.result.current.panel.onSelectWarning(key); });
  expect(h.onSelect).toHaveBeenCalledExactlyOnceWith([ref("a", 2)]);
  const project = { ...h.props.project, entries: h.props.project.entries.map(entry => entry.id === "a" ? { ...entry, atom_ids: [1, 3] } : entry) };
  h.queryClient.setQueryData(["project", project.id], project);
  act(() => { h.result.current.panel.onSelectWarning(key); });
  expect(h.onSelect).toHaveBeenCalledTimes(1);
});

it("does not expose stale Focus/Select actions during previews and independent scope changes", () => {
  const h = fixture(), key = interactionRecordKey(h.records[0]);
  h.acknowledge(); act(() => { h.result.current.panel.onInspectContact(key); });
  h.props.paused = true; h.rerender({ ...h.props });
  expect(h.result.current.panel.status.message).toBe("Paused during preview");
  expect(h.result.current.panel.inspected?.focusUnavailable).toContain("preview");
  act(() => { h.result.current.panel.onFocusContact(key); h.result.current.panel.onSelectContact(key); });
  expect(h.focusAtoms).not.toHaveBeenCalled(); expect(h.onSelect).not.toHaveBeenCalled();
  h.props.paused = false; h.rerender({ ...h.props });
  act(() => { h.result.current.panel.onToggleScope("inter"); });
  expect(h.result.current.panel.status.message).toBe("Choose Inter or Intra");
  expect(h.result.current.panel.inspected).toBeNull();
});

it("resets all transient controls on project change while same-project remount retains intent", () => {
  const h = fixture();
  act(() => { h.store.captureTarget(captureSelectionTarget([ref("a", 1)])!); h.store.setShow(false); h.store.setCollapsed(true); h.store.changeAppearance("clash", { width: 6 }); });
  h.unmount();
  h.store.setProject(h.props.project.id);
  expect(useInteractionStore.getState()).toMatchObject({ show: false, collapsed: true, targetMode: "selection" });
  h.store.setProject("another-project");
  expect(useInteractionStore.getState()).toMatchObject({ show: true, collapsed: false, targetMode: "all", inspectedKey: null, inspectedResultKey: null, selectionTarget: null, bindingInspectedEntryId: null, bindingRadius: 5, cache: null, choices: { types: [], inter: true, intra: false } });
  expect(useInteractionStore.getState().appearance.clash.width).toBe(2.5);
});

it("ignores excluded inspection when a sole included designation remains", () => {
  const h = fixture();
  h.props.project = { ...h.props.project, entries: h.props.project.entries.map(entry => designate(entry, [1, 2])) };
  h.rerender({ ...h.props });
  act(() => { h.result.current.panel.onTargetModeChange("binding-site"); });
  expect(h.result.current.panel.status.message).toMatch(/Inspect an entry/);
  h.props.inspectedEntryId = "a";
  h.rerender({ ...h.props });
  expect(h.result.current.panel.target.label).toContain("Entry a");
  h.props.project = { ...h.props.project, entries: h.props.project.entries.map(entry => entry.id === "a" ? { ...entry, visible: false } : entry) };
  h.rerender({ ...h.props });
  expect(h.result.current.panel.target.label).toContain("Entry b");
  expect(h.result.current.panel.contacts).toHaveLength(0);
  h.props.project = { ...h.props.project, entries: h.props.project.entries.filter(entry => entry.id !== "a") };
  h.props.inspectedEntryId = null;
  h.rerender({ ...h.props });
  expect(h.result.current.panel.target.label).toContain("Entry b");
  expect(h.result.current.panel.contacts).toHaveLength(0);
  expect(useInteractionStore.getState().bindingInspectedEntryId).toBeNull();
  h.props.inspectedEntryId = "b";
  h.rerender({ ...h.props });
  expect(h.result.current.panel.target.label).toContain("Entry b");
});

it("retires a whole captured target on exclusion and requires deliberate recapture", () => {
  const h = fixture();
  h.props.selection = canonicalSelection([ref("a", 1), ref("b", 2)]);
  h.rerender({ ...h.props });
  act(() => h.result.current.panel.onTargetModeChange("selection"));
  expect(useInteractionStore.getState().selectionTarget?.atoms).toHaveLength(2);
  const both = h.props.project;
  h.props.project = { ...both, entries: both.entries.map(entry => entry.id === "b" ? { ...entry, visible: false } : entry) };
  h.props.selection = canonicalSelection([ref("a", 1)]);
  h.rerender({ ...h.props });
  expect(h.result.current.panel.status.message).toMatch(/excluded/);
  expect(useInteractionStore.getState().selectionTarget).toBeNull();
  h.props.project = both;
  h.rerender({ ...h.props });
  expect(h.result.current.panel.target.needsUpdate).toBe(true);
  act(() => h.result.current.panel.onCaptureSelection());
  expect(useInteractionStore.getState().selectionTarget?.atoms).toEqual([ref("a", 1)]);
  expect(h.result.current.panel.target.needsUpdate).toBe(false);
});

it("retires cached artifact interactions while a recording is included", () => {
  const h = fixture();
  h.acknowledge();
  expect(h.result.current.displayRecords.length).toBeGreaterThan(0);
  const topology = { id: "top", name: "p.pdb", size: 123, sha256: "", mode: "copy" as const };
  const entries = h.props.project.entries.map(entry => ({ ...entry, trajectory: {
    topology, segments: [{ ...topology, id: "seg" }], atom_count: 3, frame_count: 10,
    duration_ps: 9, timing: "recorded" as const, warnings: [],
  } }));
  h.rerender({ ...h.props, project: { ...h.props.project, entries } });
  expect(h.result.current.panel.status.message).toContain("Measurements");
  expect(h.result.current.displayRecords).toEqual([]);
  expect(h.result.current.panel.contacts).toEqual([]);
});
