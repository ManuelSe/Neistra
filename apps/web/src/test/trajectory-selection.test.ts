import { afterEach, expect, test, vi } from "vitest";
import { canonicalSelection } from "../selection/selection";
import { useSelectionStore as store } from "../store/selection";
import { bindSelections, flushSelections } from "../trajectory/selection";

afterEach(() => { store.getState().setProject(null); vi.unstubAllGlobals(); });

test("reopens both independent selections then coalesces edits by recording even when leaving", async () => {
  const saved = new Map<string, number[]>([["first", [3]], ["second", [2]]]);
  const warn = vi.fn();
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    const entry = url.split("/").at(-2)!;
    if (typeof init.body === "string") saved.set(entry, (JSON.parse(init.body) as { atoms: number[] }).atoms);
    return Promise.resolve(Response.json({ atoms: saved.get(entry), revision: 1 }));
  });
  store.getState().setProject("work");
  const stop = bindSelections("work", [...saved.keys()], warn);
  await vi.waitFor(() => expect(store.getState().selection.atoms).toHaveLength(2));
  for (const atom_id of [1, 4, 7]) store.getState().replace(canonicalSelection([{ structure_id: "first", atom_id }]));
  stop();
  await flushSelections("work");
  expect(warn).not.toHaveBeenCalled();
  expect(saved.get("first")).toEqual([7]);
  expect(saved.get("second")).toEqual([]);
});

test("a selection made while opening wins over a late saved selection", async () => {
  const warn = vi.fn();
  const read = vi.fn((_url: string, init: RequestInit) =>
    Promise.resolve(Response.json({ atoms: init.body ? [] : [3], revision: 1 })));
  vi.stubGlobal("fetch", read);
  store.getState().setProject("new");
  const stop = bindSelections("new", ["recording"], warn);
  const selected = canonicalSelection([{ structure_id: "reference", atom_id: 4 }]);
  store.getState().replace(selected);
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  stop();
  expect(store.getState().selection).toEqual(selected);
  expect(warn).not.toHaveBeenCalled();
});
