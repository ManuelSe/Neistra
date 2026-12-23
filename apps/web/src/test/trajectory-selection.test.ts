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

test("including a recording never publishes stale workspace IDs over another tab's newer selection", async () => {
  const warn = vi.fn();
  const writes = vi.fn();
  let remote = { atoms: [1], revision: 1 };
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    if (init.method === "PUT") writes(url, init.body);
    return Promise.resolve(Response.json(url.endsWith("/r/selection") ? remote : { atoms: [], revision: 0 }));
  });
  store.getState().setProject("tabs");
  const leave = bindSelections("tabs", ["r"], warn);
  await flushSelections("tabs");
  expect(store.getState().selection.atoms).toEqual([{ structure_id: "r", atom_id: 1 }]);
  remote = { atoms: [2], revision: 2 };
  leave();
  const stop = bindSelections("tabs", ["r", "other"], warn);
  await flushSelections("tabs");
  store.getState().apply(canonicalSelection([{ structure_id: "static", atom_id: 7 }]), "add");
  await flushSelections("tabs");
  stop();
  expect(writes).not.toHaveBeenCalled();
  expect(warn).not.toHaveBeenCalled();
});

test("archive waits for a delayed read and then for the gesture's write", async () => {
  const warn = vi.fn();
  let read!: (response: Response) => void;
  let write!: (response: Response) => void;
  const initial = new Promise<Response>(resolve => { read = resolve; });
  const saved = new Promise<Response>(resolve => { write = resolve; });
  const send = vi.fn((_url: string, init: RequestInit) => init.method === "PUT" ? saved : initial);
  vi.stubGlobal("fetch", send);
  store.getState().setProject("delayed");
  const stop = bindSelections("delayed", ["r"], warn);
  store.getState().replace(canonicalSelection([{ structure_id: "r", atom_id: 5 }]));
  const done = vi.fn();
  const exportReady = flushSelections("delayed").then(done);
  await flushSelections("delayed", new Set(["other"]));
  expect(done).not.toHaveBeenCalled();
  read(Response.json({ atoms: [2], revision: 8 }));
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1][1].body).toBe(JSON.stringify({ revision: 8, atoms: [5] }));
  expect(done).not.toHaveBeenCalled();
  write(Response.json({ atoms: [5], revision: 9 }));
  await exportReady;
  stop();
  expect(done).toHaveBeenCalledTimes(1);
  expect(warn).not.toHaveBeenCalled();
});

test("archive fails if the revision for an early gesture could not be loaded", async () => {
  const warn = vi.fn();
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 503 })));
  store.getState().setProject("unavailable");
  const stop = bindSelections("unavailable", ["r"], warn);
  store.getState().replace(canonicalSelection([{ structure_id: "r", atom_id: 6 }]));
  await expect(flushSelections("unavailable")).rejects.toThrow("Unsaved trajectory selection");
  await flushSelections("unavailable", new Set(["other"]));
  stop();
  expect(warn).toHaveBeenCalledTimes(1);
});
