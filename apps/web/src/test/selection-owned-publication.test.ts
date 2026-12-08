import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Selection, SelectionMode } from "../api/types";
import { canonicalSelection } from "../selection/selection";
import { useSelectionStore, type OwnedSelectionPublication } from "../store/selection";

const refs = (...ids: number[]) => ids.map(atom_id => ({ structure_id: "protein", atom_id }));
const selected = (...ids: number[]) => canonicalSelection(refs(...ids));
function reset() {
  useSelectionStore.setState({ projectId: "project", projectEpoch: 7, selection: selected(1, 2, 3),
    inspectionOrder: refs(3, 1, 2), rangeAnchor: { projectId: "project", artifactId: "artifact",
      entryId: "protein", componentId: "component-polymer", chainId: 0, residueId: 0, atomIds: [1, 2] } });
}

describe("owned central selection publication", () => {
  beforeEach(reset);
  it.each<SelectionMode>(["replace", "add", "subtract", "toggle"])("shares ordinary %s reduction and inspection order", mode => {
    const operand = selected(2, 3);
    useSelectionStore.getState().apply(operand, mode);
    const ordinary = useSelectionStore.getState();
    const expected = { selection: ordinary.selection, rangeAnchor: ordinary.rangeAnchor, inspectionOrder: ordinary.inspectionOrder };
    reset();
    let recorded: Selection | undefined;
    const accepted = useSelectionStore.getState().applyOwned(operand, mode, {
      isCurrent: () => true, willPublish: value => { recorded = value; },
    });
    const actual = useSelectionStore.getState();
    expect(accepted).toBe(true);
    expect({ selection: actual.selection, rangeAnchor: actual.rangeAnchor, inspectionOrder: actual.inspectionOrder }).toEqual(expected);
    expect(actual.selection).toBe(recorded);
  });

  it("refuses without changing selection, anchor, inspection order or notifying", () => {
    const original = useSelectionStore.getState();
    const notify = vi.fn(); const record = vi.fn();
    const off = useSelectionStore.subscribe(notify);
    expect(original.applyOwned(selected(3), "replace", { isCurrent: () => false, willPublish: record })).toBe(false);
    off();
    expect(useSelectionStore.getState()).toBe(original);
    expect(record).not.toHaveBeenCalled(); expect(notify).not.toHaveBeenCalled();
  });

  it("records the exact selection before the first external listener", () => {
    let recorded: Selection | null = null;
    let observed: Selection | null = null;
    const off = useSelectionStore.subscribe(() => {
      observed = useSelectionStore.getState().selection;
      expect(observed).toBe(recorded);
    });
    const capability: OwnedSelectionPublication = Object.freeze({ isCurrent: () => true,
      willPublish: (value: Selection) => { recorded = value; } });
    expect(useSelectionStore.getState().applyOwned(selected(2), "replace", capability)).toBe(true);
    off(); expect(observed).not.toBeNull();
  });

  it("accepts empty whole-operand toggle even when the selection identity stays equal", () => {
    const original = useSelectionStore.getState().selection;
    let recorded: Selection | null = null;
    expect(useSelectionStore.getState().applyOwned(selected(), "toggle", {
      isCurrent: () => true, willPublish: value => { recorded = value; },
    })).toBe(true);
    expect(recorded).toBe(original); expect(useSelectionStore.getState().selection).toBe(original);
    expect(useSelectionStore.getState().inspectionOrder).toEqual(refs(3, 1, 2));
  });
});
