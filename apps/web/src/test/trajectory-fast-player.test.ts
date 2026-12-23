import { afterEach, expect, test, vi } from "vitest";
import type { TrajectoryDescriptor } from "../api/types";
import { initialPlayer, Player } from "../trajectory/player";
import type { RecordedFrame } from "../trajectory/frameStream";
import { FrameStream } from "../trajectory/frameStream";
import { ResumeWriter, flushPlayers } from "../trajectory/resume";

const file = { id: "segment", name: "run.xtc", sha256: "00", mode: "copy" as const, size: 1024 };
const source: TrajectoryDescriptor = {
  topology: { ...file, name: "run.pdb", id: "top" }, segments: [file],
  atom_count: 1, frame_count: 8, warnings: [], timing: "recorded", duration_ps: 7,
};

function gate() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { release, wait };
}

async function fixture() {
  vi.useFakeTimers();
  let state = initialPlayer(source.frame_count);
  const settings = { ...state.settings, fps: 10, end: 2, loop: "once" as const, mode: "every" as const };
  const save = vi.spyOn(ResumeWriter.prototype, "save").mockImplementation(() => {});
  vi.stubGlobal("fetch", () => Response.json({ revision: 1, settings }));
  const seek = vi.spyOn(FrameStream.prototype, "seek").mockImplementation(index => Promise.resolve<RecordedFrame>({
    index, xyz: new Float32Array([index, 0, 0]), topology: "top", segment: "segment",
    step: index, time_ps: index, box: null, warnings: [], access: "warm",
  }));
  const draw = vi.fn<(frame: RecordedFrame) => Promise<void>>().mockResolvedValue(undefined);
  const points = vi.fn<(owner: AbortSignal, enable: boolean) => Promise<void>>().mockResolvedValue(undefined);
  const player = new Player("preview", "entry", source, draw, next => { state = next; }, points);
  await player.open();
  expect(state.frame?.index).toBe(0);
  return { player, points, save, seek, draw, settings, get state() { return state; } };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("full playback bypasses preview and fast playback starts its clock after the switch", async () => {
  const f = await fixture();
  f.player.start();
  await vi.advanceTimersByTimeAsync(100);
  f.player.pause();
  expect(f.state.frame?.index).toBe(1);
  expect(f.points).not.toHaveBeenCalled();
  const enable = gate();
  f.points.mockReturnValueOnce(enable.wait);
  f.player.start(true);
  await vi.advanceTimersByTimeAsync(2000);
  expect(f.state.points).toBe("starting");
  expect(f.draw).toHaveBeenCalledTimes(2);
  enable.release();
  await vi.advanceTimersByTimeAsync(99);
  expect(f.state.points).toBe("active");
  await vi.advanceTimersByTimeAsync(1);
  expect(f.state).toMatchObject({ playing: false, points: undefined, frame: { index: 2 } });
  expect(f.points.mock.calls.map(([, enabled]) => enabled)).toEqual([true, false]);
  expect(f.save).toHaveBeenLastCalledWith({ ...f.settings, frame: 2 });
  expect(f.seek).toHaveBeenCalledTimes(3);
  f.player.close();
});

test("pause during activation cancels the pending clock and coalesces restoration", async () => {
  const f = await fixture();
  const enable = gate();
  f.points.mockReturnValueOnce(enable.wait).mockReturnValueOnce(enable.wait);
  f.player.start(true);
  f.player.pause();
  f.player.pause();
  f.player.start(true);
  expect(f.state.points).toBe("restoring");
  enable.release();
  await vi.advanceTimersByTimeAsync(500);
  expect(f.state).toMatchObject({ playing: false, points: undefined, frame: { index: 0 } });
  expect(f.points.mock.calls.map(([, enabled]) => enabled)).toEqual([true, false]);
  expect(f.draw).toHaveBeenCalledOnce();
  f.player.close();
});

test("only the latest manual target draws after a running draw and full restoration", async () => {
  const f = await fixture();
  const drawing = gate(), restoring = gate();
  f.draw.mockReturnValueOnce(drawing.wait);
  f.player.start(true);
  await vi.advanceTimersByTimeAsync(100);
  f.points.mockReturnValueOnce(restoring.wait);
  f.player.seek(3);
  f.player.seek(7);
  drawing.release();
  await vi.advanceTimersByTimeAsync(500);
  expect(f.state).toMatchObject({ points: "restoring", frame: { index: 1 } });
  restoring.release();
  await vi.advanceTimersByTimeAsync(500);
  expect(f.draw.mock.calls.map(([frame]) => frame.index)).toEqual([0, 1, 7]);
  expect(f.state).toMatchObject({ playing: false, points: undefined, frame: { index: 7 } });
  f.player.close();
});

test("archive export stops playback and waits for full styles on the same sample", async () => {
  const f = await fixture();
  f.player.start(true);
  await vi.advanceTimersByTimeAsync(100);
  const restoring = gate(), done = vi.fn();
  f.points.mockReturnValueOnce(restoring.wait);
  const flushed = flushPlayers("preview").then(done);
  await vi.advanceTimersByTimeAsync(500);
  expect(done).not.toHaveBeenCalled();
  expect(f.state.points).toBe("restoring");
  restoring.release();
  await flushed;
  expect(f.draw).toHaveBeenCalledTimes(2);
  expect(f.state.frame?.index).toBe(1);
  f.player.close();
});

test("failed restoration blocks a step until retry restores the last good sample", async () => {
  const f = await fixture();
  f.player.start(true);
  await vi.advanceTimersByTimeAsync(100);
  f.points.mockRejectedValueOnce(Error("Viewer busy"));
  f.player.step(1);
  await vi.advanceTimersByTimeAsync(500);
  expect(f.state.points).toBe("failed");
  expect(f.state.error).toMatch(/Viewer busy/);
  f.player.pause();
  await vi.advanceTimersByTimeAsync(500);
  expect(f.state).toMatchObject({ points: undefined, error: "", frame: { index: 1 } });
  expect(f.draw).toHaveBeenCalledTimes(2);
  f.player.close();
});

test("retirement retries failed restoration with the old visit owner", async () => {
  const f = await fixture();
  f.player.start(true);
  await vi.advanceTimersByTimeAsync(100);
  f.points.mockRejectedValueOnce(Error("Viewer busy"));
  f.player.close();
  await vi.advanceTimersByTimeAsync(500);
  const owner = f.points.mock.calls[0][0];
  expect(owner.aborted).toBe(true);
  expect(f.points.mock.calls).toEqual([[owner, true], [owner, false], [owner, false]]);
  expect(f.draw).toHaveBeenCalledTimes(2);
});

test.each(["enable", "draw"])("%s failure stops and restores without advancing", async operation => {
  const f = await fixture();
  if (operation === "enable") f.points.mockRejectedValueOnce(Error("Activation failed"));
  else f.draw.mockRejectedValueOnce(Error("Sample failed"));
  f.player.start(true);
  await vi.advanceTimersByTimeAsync(500);
  expect(f.state).toMatchObject({ playing: false, points: undefined, frame: { index: 0 } });
  expect(f.state.error).toMatch(/failed/);
  expect(f.points.mock.calls.map(([, enabled]) => enabled)).toEqual([true, false]);
  f.player.close();
});
