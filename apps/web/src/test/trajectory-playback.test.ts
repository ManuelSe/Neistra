import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { lastFrame, play, stepFrame, type PlaybackSettings } from "../trajectory/playback";

const settings: PlaybackSettings = {
  frame: 2, start: 2, end: 9, stride: 3, fps: 10, direction: 1, loop: "loop", mode: "every",
  diagnostics: false, collapsed: false,
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test("exact manual seeks remain independent of a start-anchored stride", () => {
  expect(lastFrame(settings)).toBe(8);
  for (const [frame, previous, next] of [[0,2,2], [2,2,5], [4,2,5], [5,2,8], [8,5,8], [9,8,8]]) {
    expect(stepFrame({ ...settings, frame }, -1)).toBe(previous);
    expect(stepFrame({ ...settings, frame }, 1)).toBe(next);
  }
});

test("rejects invalid bounds, step and rate before submission", () => {
  for (const change of [{ start: -1 }, { end: 1 }, { end: 3.5 }, { stride: 0 }, { stride: 1.5 },
    { stride: 4194305 }, { fps: NaN }, { fps: 0 }, { fps: 121 }]) {
    expect(() => play({ ...settings, ...change }, vi.fn(), vi.fn())).toThrow(RangeError);
  }
});

test.each<[Partial<PlaybackSettings>, number[]]>([
  [{}, [5,8,2,5]],
  [{ direction: -1, frame: 9 }, [8,5,2,8,5]],
  [{ loop: "pingpong" }, [5,8,5,2]],
  [{ loop: "pingpong", direction: -1, frame: 8 }, [5,2,5,8]],
  [{ loop: "once", frame: 0 }, [2,5,8]],
  [{ loop: "once", direction: -1 }, [8,5,2]],
  [{ loop: "once", frame: 4 }, [5,8]],
])("visits the selected grid for %o", async (change, expected) => {
  const visited: number[] = [];
  const stopped = vi.fn();
  const cancel = play({ ...settings, ...change }, index => {
    visited.push(index);
    return Promise.resolve(true);
  }, stopped);
  await vi.advanceTimersByTimeAsync(410);
  cancel();
  await vi.advanceTimersByTimeAsync(300);
  expect(visited).toEqual(expected);
  expect(stopped).toHaveBeenCalledTimes(change.loop === "once" ? 1 : 0);
});

test("a single sample settles without redisplaying the same endpoint", async () => {
  const draw = vi.fn().mockResolvedValue(true);
  const stopped = vi.fn();
  play({ ...settings, end: 2, frame: 4, loop: "pingpong" }, draw, stopped);
  await vi.advanceTimersByTimeAsync(500);
  expect(draw).toHaveBeenCalledExactlyOnceWith(2, 1);
  expect(stopped).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

test.each(["every", "realtime"] as const)("slow draws in %s never overlap", async mode => {
  const visited: number[] = [];
  const cancel = play({ ...settings, mode, stride: 1 }, index => {
    visited.push(index);
    return new Promise(resolve => setTimeout(() => resolve(true), 350));
  }, vi.fn());
  await vi.advanceTimersByTimeAsync(449);
  expect(visited).toEqual([3]);
  await vi.advanceTimersByTimeAsync(10);
  expect(visited).toEqual([3, mode === "every" ? 4 : 6]);
  cancel();
  await vi.advanceTimersByTimeAsync(500);
  expect(visited).toHaveLength(2);
});

test("a failed draw stops once and superseded draws retire silently", async () => {
  const stopped = vi.fn();
  const failure = new Error("unavailable");
  play(settings, () => Promise.reject(failure), stopped);
  play(settings, () => Promise.resolve(false), stopped);
  const cancel = play(settings, () => Promise.reject(failure), stopped);
  cancel();
  await vi.advanceTimersByTimeAsync(500);
  expect(stopped).toHaveBeenCalledExactlyOnceWith(failure);
  expect(vi.getTimerCount()).toBe(0);
});
