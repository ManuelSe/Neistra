import { afterEach, expect, test, vi } from "vitest";
import type { TrajectoryDescriptor } from "../api/types";
import type { PlaybackSettings } from "../trajectory/playback";
import { initialPlayer, Player } from "../trajectory/player";
import { recorded } from "../trajectory/display";
import { ResumeWriter, flushPlayers } from "../trajectory/resume";

const file = { id: "segment", name: "run.xtc", sha256: "00", mode: "copy" as const, size: 1024 };
const source: TrajectoryDescriptor = {
  topology: { ...file, name: "run.pdb", id: "top" }, segments: [file],
  atom_count: 1, frame_count: 9, warnings: [], timing: "recorded", duration_ps: 8,
};

function packet(index: number) {
  const header = JSON.stringify({
    index, topology: "top", segment: "segment", warnings: [], access: "active",
    step: index, time_ps: index, box: null,
  });
  const padded = header.padEnd(Math.ceil(header.length / 4) * 4);
  const bytes = new ArrayBuffer(4 + padded.length + 12);
  new DataView(bytes).setUint32(0, padded.length, true);
  new Uint8Array(bytes, 4).set(new TextEncoder().encode(padded));
  new Float32Array(bytes, 4 + padded.length)[0] = index;
  return new Response(bytes);
}

function gate() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { release, wait };
}

interface Change { expected_revision: number; settings: PlaybackSettings }
function fixture(projectId: string) {
  let state = initialPlayer(source.frame_count);
  let snapshot = { revision: 4, settings: { ...state.settings, frame: 3 } };
  const writes: Change[] = [];
  const hooks = {
    time: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    fetchFrame: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    draw: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    save: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.includes("/time?")) { await hooks.time(); return Response.json({ index: 8 }); }
    if (url.endsWith("/presentation")) {
      if (init.method === "PUT") {
        if (typeof init.body !== "string") throw Error("Expected JSON settings");
        const change = JSON.parse(init.body) as Change;
        writes.push(change);
        await hooks.save();
        snapshot = { revision: snapshot.revision + 1, settings: change.settings };
      }
      return Response.json(snapshot);
    }
    const target = /\/frames\/(\d+)\?/.exec(url);
    if (!target) throw Error("Unexpected endpoint " + url);
    await hooks.fetchFrame();
    return packet(Number(target[1]));
  });
  const create = () => new Player(projectId, "entry", source, hooks.draw, update => { state = update; });
  return {
    ...hooks, player: create(), create, writes, flush: () => flushPlayers(projectId),
    get state() { return state; }, get snapshot() { return snapshot; },
  };
}

afterEach(() => vi.unstubAllGlobals());

test("pause during initial download waits for the restored frame and its draw", async () => {
  const f = fixture("restore");
  const download = gate(), draw = gate();
  f.fetchFrame.mockReturnValueOnce(download.wait);
  f.draw.mockReturnValueOnce(draw.wait);
  const opening = f.player.open();
  await vi.waitFor(() => expect(f.fetchFrame).toHaveBeenCalledOnce());
  f.player.pause();
  expect(f.state).toMatchObject({ disabled: true, frame: null, playing: false });
  download.release();
  await vi.waitFor(() => expect(f.draw).toHaveBeenCalledOnce());
  expect(f.state).toMatchObject({ disabled: true, frame: null });
  draw.release();
  await opening;
  expect(f.state).toMatchObject({ disabled: false, frame: { index: 3 }, playing: false });
  expect(f.writes).toEqual([]);
  f.player.close();
});

test("archive flush waits for an already submitted draw and its acknowledged write", async () => {
  const f = fixture("export");
  await f.player.open();
  const draw = gate(), save = gate();
  f.draw.mockReturnValueOnce(draw.wait);
  f.save.mockReturnValueOnce(save.wait);
  f.player.seek(6);
  await vi.waitFor(() => expect(f.draw).toHaveBeenCalledTimes(2));
  const finished = vi.fn();
  const exportReady = f.flush().then(finished);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(finished).not.toHaveBeenCalled();
  expect(f.state.frame?.index).toBe(3);
  draw.release();
  await vi.waitFor(() => expect(f.save).toHaveBeenCalledOnce());
  expect(finished).not.toHaveBeenCalled();
  expect(f.state.frame?.index).toBe(6);
  save.release();
  await exportReady;
  expect(f.snapshot).toMatchObject({ revision: 5, settings: { frame: 6 } });
  f.player.close();
});

test("a failed write after a switch blocks export and surfaces on reopen", async () => {
  const f = fixture("failure");
  await f.player.open();
  const save = gate();
  f.save.mockImplementationOnce(async () => { await save.wait; throw Error("Save failed"); });
  f.player.seek(7);
  await vi.waitFor(() => expect(f.save).toHaveBeenCalledOnce());
  f.player.close();
  save.release();
  await new Promise(resolve => setTimeout(resolve, 0));
  await expect(f.flush()).rejects.toThrow();
  await expect(flushPlayers("other-project")).resolves.toBeUndefined();
  // Removing the failed entry allows export. Undo brings its unresolved error back.
  await expect(flushPlayers("failure", new Set(["other"]))).resolves.toBeUndefined();
  await expect(flushPlayers("failure", new Set(["other", "entry"]))).rejects.toThrow();
  const reopened = f.create();
  await reopened.open();
  expect(f.state.error).toMatch(/lost|unsaved/i);
  expect(f.state.frame?.index).toBe(3);
  reopened.close();
});

test("coalesces later settings behind one outstanding revision", async () => {
  const f = fixture("coalesce");
  await f.player.open();
  const save = gate();
  f.save.mockReturnValueOnce(save.wait);
  f.player.configure({ ...f.state.settings, fps: 10 });
  await vi.waitFor(() => expect(f.save).toHaveBeenCalledOnce());
  for (const fps of [12, 15, 20]) f.player.configure({ ...f.state.settings, fps });
  await vi.waitFor(() => expect(f.save).toHaveBeenCalledOnce());
  save.release();
  await f.flush();
  expect(f.writes.map(w => [w.expected_revision, w.settings.fps])).toEqual([[4, 10], [5, 20]]);
  expect(f.snapshot).toMatchObject({ revision: 6, settings: { fps: 20 } });
  f.player.close();
});

test("large fit selections persist beyond the browser keepalive body limit", async () => {
  const settings = initialPlayer(9).settings;
  const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => Promise.resolve(Response.json({ revision: 1, settings })));
  vi.stubGlobal("fetch", fetcher);
  const writer = new ResumeWriter("fit", "entry", source, vi.fn(), () => Promise.resolve());
  await writer.read(new AbortController().signal);
  writer.save({ ...settings, display: { ...recorded, fit: "selection", fit_ids: Array.from({ length: 15000 }, (_, i) => i + 1) } });
  await flushPlayers("fit");
  expect(fetcher.mock.calls[1][1].keepalive).toBe(false);
  writer.close();
});

test.each([true, false])("a cancelled time lookup cannot supersede a newer step, error=%s", async error => {
  const f = fixture("time-" + error);
  await f.player.open();
  const lookup = gate();
  f.time.mockImplementationOnce(async () => {
    await lookup.wait;
    if (error) throw Error("Obsolete time lookup");
  });
  f.player.atTime(8);
  f.player.start();
  expect(f.state).toMatchObject({ resolving: true, playing: false });
  f.player.step(1);
  await vi.waitFor(() => expect(f.state.frame?.index).toBe(4));
  lookup.release();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(f.state).toMatchObject({ resolving: false, frame: { index: 4 }, error: "" });
  f.player.close();
});
