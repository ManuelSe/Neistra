import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { ApiError, interactionApi } from "../api/client";
import { useInteractionStore } from "../store/interactions";
import { interactionKey, useInteractions } from "../interactions/useInteractions";
import { interactionLines } from "../viewer/interactionGeometry";
import type { InteractionKind, InteractionRecord, InteractionResult } from "../interactions/types";
import { filterInteractions } from "../interactions/filter";
import { componentHierarchy, proteinStructure, viewerSettings } from "./molecular-fixtures";

const clash: InteractionRecord = { kind: "clash", scope: "inter", participants: [[{ structure_id: "a", atom_id: 1 }], [{ structure_id: "b", atom_id: 1 }]], endpoints: [[0, 0, 0], [2, 0, 0]], geometry: { distance: 2, overlap: 1.4 } };
describe("interaction session and geometry", () => {
  beforeEach(() => useInteractionStore.getState().setProject(`reset-${Math.random()}`));
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
  it("retains choices on renderer remount, resets on project change and has independent scopes", () => {
    const store = useInteractionStore.getState();
    store.setProject("a"); store.toggleType("clash"); store.toggleScope("intra");
    store.setProject("a");
    expect(useInteractionStore.getState().choices).toEqual({ types: ["clash"], intra: true, inter: true });
    store.toggleScope("inter");
    expect(useInteractionStore.getState().choices.inter).toBe(false);
    store.setProject("b");
    expect(useInteractionStore.getState().choices).toEqual({ types: [], intra: false, inter: true });
  });
  it("keys only immutable inputs and profile, irrespective of entry order", () => {
    const a = { entry_id: "a", artifact_id: "1" }, b = { entry_id: "b", artifact_id: "2" };
    expect(interactionKey("project", [a, b])).toBe(interactionKey("project", [b, a]));
    expect(interactionKey("other", [a])).not.toBe(interactionKey("project", [a]));
  });
  it("builds batched line geometry with distinct patterns", () => {
    expect(interactionLines([clash]).lineCount).toBeGreaterThan(0);
    expect(interactionLines([{ ...clash, kind: "hydrogen_bond" }]).lineCount).toBeGreaterThan(interactionLines([clash]).lineCount);
    expect(interactionLines([]).lineCount).toBe(0);
  });
  it("suppresses a hydrogen bond when its explicit polar H or acceptor is hidden", () => {
    const base = proteinStructure();
    const atoms = base.atoms.slice(0, 3).map((atom, index) => ({ ...atom, element: index === 0 ? "H" : index === 1 ? "N" : "O" }));
    const structure = { ...base, atoms, bonds: [{ id: 1, atom_1_id: atoms[0].id, atom_2_id: atoms[1].id, order: 1, aromatic: false, stereo: null, inferred: false }] };
    const settings = viewerSettings();
    const viewer = { entryId: "a", label: "A", normalized: structure, atomIds: atoms.map(atom => atom.id), hierarchy: componentHierarchy(structure), settings, projection: { format: "mmcif" as const, data: "", warnings: [] } };
    const bond: InteractionRecord = { ...clash, kind: "hydrogen_bond", participants: [[{ structure_id: "a", atom_id: atoms[0].id }, { structure_id: "a", atom_id: atoms[1].id }], [{ structure_id: "a", atom_id: atoms[2].id }]] };
    const choices = { types: ["hydrogen_bond" as const], intra: true, inter: true };
    expect(filterInteractions([bond], choices, [viewer], null)).toHaveLength(1);
    settings.components.hydrogens = false;
    expect(filterInteractions([bond], choices, [viewer], null)).toHaveLength(0);
    settings.components.hydrogens = true;
    settings.selection_hidden_atoms = [atoms[2].id];
    expect(filterInteractions([bond], choices, [viewer], null)).toHaveLength(0);
    settings.selection_hidden_atoms = [];
    const ring: InteractionRecord = { ...bond, kind: "pi_pi", participants: [atoms.map(atom => ({ structure_id: "a", atom_id: atom.id }))] };
    expect(filterInteractions([ring], { ...choices, types: ["pi_pi"] }, [viewer], null)).toHaveLength(1);
    expect(filterInteractions([ring], { ...choices, types: ["pi_pi"] }, [viewer], [{ structure_id: "a", atom_id: atoms[0].id }])).toHaveLength(0);
  });
  it("debounces input changes, rejects obsolete responses, pauses and restores cached results", async () => {
    vi.useFakeTimers();
    const coverage = Object.fromEntries(["clash", "hydrogen_bond", "hydrophobic", "pi_pi", "cation_pi", "salt_bridge"].map(kind => [kind, { status: "complete", assessed_atoms: 2, skipped_atoms: 0 }])) as InteractionResult["coverage"];
    const makeResult = (artifact: string): InteractionResult => ({ profile: "interaction-v1", frame: "workspace-cartesian", inputs: [{ entry_id: "a", artifact_id: artifact }], records: [clash], coverage, warnings: [], candidate_comparisons: 1 });
    let first!: (result: InteractionResult) => void, second!: (result: InteractionResult) => void;
    const api = vi.spyOn(interactionApi, "analyze").mockImplementationOnce(() => new Promise(resolve => { first = resolve; })).mockImplementationOnce(() => new Promise(resolve => { second = resolve; }));
    useInteractionStore.getState().setProject("a"); useInteractionStore.getState().toggleType("clash");
    const hook = renderHook(({ artifact, paused }) => useInteractions("a", [{ entry_id: "a", artifact_id: artifact }], paused), { initialProps: { artifact: "1", paused: false } });
    await act(() => vi.advanceTimersByTimeAsync(249)); expect(api).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1)); expect(api).toHaveBeenCalledTimes(1);
    hook.rerender({ artifact: "2", paused: false });
    expect(api.mock.calls[0][2].aborted).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(250));
    await act(async () => { first(makeResult("1")); await Promise.resolve(); });
    expect(hook.result.current.result).toBeNull();
    await act(async () => { second(makeResult("2")); await Promise.resolve(); });
    expect(hook.result.current.result?.inputs[0].artifact_id).toBe("2");
    hook.rerender({ artifact: "2", paused: true }); hook.rerender({ artifact: "2", paused: false });
    await act(() => vi.advanceTimersByTimeAsync(300)); expect(api).toHaveBeenCalledTimes(2);
    act(() => useInteractionStore.getState().toggleType("pi_pi" as InteractionKind));
    expect(api).toHaveBeenCalledTimes(2);
    hook.unmount();
    const remount = renderHook(() => useInteractions("a", [{ entry_id: "a", artifact_id: "2" }], false));
    expect(remount.result.current.result?.inputs[0].artifact_id).toBe("2");
    expect(api).toHaveBeenCalledTimes(2);
  });

  it.each(["current", "excluded", "conflict"])("bounds recovery after an in-flight revision change (%s)", async outcome => {
    vi.useFakeTimers();
    const inputs = [{ entry_id: "a", artifact_id: "1" }];
    const assessed = { status: "complete", assessed_atoms: 1, skipped_atoms: 0 } as const;
    const result: InteractionResult = {
      profile: "interaction-v1", frame: "workspace-cartesian", inputs, records: [], warnings: [], candidate_comparisons: 0,
      coverage: { clash: assessed, hydrogen_bond: assessed, hydrophobic: assessed,
        pi_pi: assessed, cation_pi: assessed, salt_bridge: assessed },
    };
    const store = useInteractionStore.getState();
    store.setProject("p"); store.toggleType("clash");
    const stale = new ApiError(409, "stale_interaction_input", "Refresh inputs");
    const api = vi.spyOn(interactionApi, "analyze").mockRejectedValueOnce(stale);
    if (outcome === "conflict") api.mockRejectedValue(stale);
    else api.mockResolvedValue(result);
    const hook = renderHook(() => useInteractions("p", inputs, false));
    await act(() => vi.advanceTimersByTimeAsync(250));
    expect(api).toHaveBeenCalledTimes(1);
    expect(hook.result.current.result).toBeNull();
    if (outcome === "excluded") act(() => store.retireExcluded(new Set(["a"])));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(api).toHaveBeenCalledTimes(outcome === "excluded" ? 1 : 2);
    expect(hook.result.current.result).toBe(outcome === "current" ? result : null);
    if (outcome === "conflict") expect(hook.result.current.error).toBe("Refresh inputs");
  });

  it("rejects a late response across exclusion and reinclusion batched before render", async () => {
    vi.useFakeTimers();
    const inputs = [{ entry_id: "a", artifact_id: "1" }, { entry_id: "b", artifact_id: "2" }];
    const result = { inputs, records: [clash] } as InteractionResult;
    const store = useInteractionStore.getState();
    store.setProject("p"); store.toggleType("clash");
    let resolve!: (result: InteractionResult) => void;
    const api = vi.spyOn(interactionApi, "analyze").mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValue(result);
    const hook = renderHook(() => useInteractions("p", inputs, false));
    await act(() => vi.advanceTimersByTimeAsync(250));
    await act(async () => {
      store.retireExcluded(new Set(["b"]));
      store.retireExcluded(new Set());
      resolve(result);
      await Promise.resolve();
    });
    expect(hook.result.current.result).toBeNull();
    expect(hook.result.current.loading).toBe(false);
    expect(api.mock.calls[0][2].aborted).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(250));
    expect(api).toHaveBeenCalledTimes(2);
    expect(hook.result.current.result).toBe(result);
  });

  it("retires supersets, rejects stale requests across reinclusion and retains current display choices", async () => {
    vi.useFakeTimers();
    const inputs = [{ entry_id: "a", artifact_id: "1" }, { entry_id: "b", artifact_id: "2" }];
    const result = { inputs, records: [clash] } as InteractionResult;
    const store = useInteractionStore.getState();
    store.setProject("p"); store.toggleType("clash"); store.publish("p", interactionKey("p", inputs), result);
    let resolve!: (result: InteractionResult) => void;
    const api = vi.spyOn(interactionApi, "analyze").mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValue(result);
    const hook = renderHook(({ visible }) => useInteractions("p", visible, false), { initialProps: { visible: inputs } });
    hook.rerender({ visible: [inputs[0]] });
    expect(hook.result.current.result).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(250));
    expect(api).toHaveBeenCalledWith("p", [inputs[0]], expect.any(AbortSignal));
    hook.rerender({ visible: inputs });
    expect(api.mock.calls[0][2].aborted).toBe(true);
    await act(async () => { resolve({ ...result, inputs: [inputs[0]] }); await Promise.resolve(); });
    expect(hook.result.current.result).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(250));
    expect(hook.result.current.result).toBe(result);
    hook.rerender({ visible: [] });
    expect(hook.result.current.result).toBeNull();
    expect(hook.result.current.choices.types).toEqual(["clash"]);
    await act(() => vi.advanceTimersByTimeAsync(250));
    expect(api).toHaveBeenCalledTimes(2);
  });
});


describe("additive type and molecule-scope filtering", () => {
  it("preserves exact record identities for all 64 type subsets and four scope combinations", () => {
    const kinds: InteractionKind[] = ["hydrogen_bond", "hydrophobic", "pi_pi", "cation_pi", "salt_bridge", "clash"];
    const normalized = proteinStructure();
    const structures = ["a", "b"].map(entryId => ({ entryId, label: entryId, normalized,
      atomIds: normalized.atoms.map(atom => atom.id), hierarchy: componentHierarchy(normalized),
      settings: viewerSettings(), projection: { format: "mmcif" as const, data: "", warnings: [] } }));
    const records = kinds.flatMap(kind => (["intra", "inter"] as const).map(scope => ({
      ...clash, kind, scope, participants: [[{ structure_id: "a", atom_id: 1 }],
        [{ structure_id: scope === "intra" ? "a" : "b", atom_id: 2 }]],
    })));
    for (let mask = 0; mask < 64; mask++) for (let scopes = 0; scopes < 4; scopes++) {
      const types = kinds.filter((_, bit) => Boolean(mask & 1 << bit));
      const choices = { types, intra: Boolean(scopes & 1), inter: Boolean(scopes & 2) };
      const visible = filterInteractions(records, choices, structures, null);
      const expected = types.flatMap(kind => [
        ...(choices.intra ? [`${kind}:intra`] : []), ...(choices.inter ? [`${kind}:inter`] : []),
      ]);
      expect(visible.map(record => `${record.kind}:${record.scope}`)).toEqual(expected);
      expect(visible.every(record => records.includes(record))).toBe(true);
    }
  });
});
