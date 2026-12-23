import { recorded } from "../trajectory/display";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { TrajectoryDescriptor } from "../api/types";
import { FrameStream } from "../trajectory/frameStream";

const file = { id: "traj", mode: "copy" as const, size: 10, name: "x.xtc", sha256: "abc" };
const source: TrajectoryDescriptor = {
  topology: { ...file, id: "top", name: "x.pdb" }, segments: [file], atom_count: 2,
  frame_count: 2000, timing: "recorded", duration_ps: 1999, warnings: [],
};

function reply(index: number, segment = "traj") {
  const header = new TextEncoder().encode(JSON.stringify({
    index, topology: "top", segment, time_ps: index, step: index, warnings: [],
    box: [1, 0, 0, 0, 1, 0, 0, 0, 1], access: "warm",
  }));
  const size = Math.ceil(header.length / 4) * 4;
  const data = new ArrayBuffer(4 + size + 24);
  new DataView(data).setUint32(0, size, true);
  new Uint8Array(data, 4, size).fill(32).set(header);
  new Float32Array(data, 4 + size).set([index, 0, 0, 1, 1, 1]);
  return new Response(data);
}
const frame = (url: string) => Number(url.split("?")[0].split("/").pop());

afterEach(() => vi.unstubAllGlobals());

describe("recorded frame window", () => {
  test("reads endpoints and prefetches consecutive neighbors then reverse stride", async () => {
    const requests = vi.fn((url: string) => Promise.resolve(reply(frame(url))));
    vi.stubGlobal("fetch", requests);
    const stream = new FrameStream("p", "e", source);
    const last = await stream.seek(1999, { stride: -5, radius: 1, ahead: 2 });
    expect(last.xyz[0]).toBe(1999);
    expect(last.box?.[4]).toBe(1);
    await vi.waitFor(() => expect(stream.stats.transfers).toBe(0));
    expect(requests.mock.calls.map(([url]) => frame(url))).toEqual([1999, 1998, 1994, 1989]);
    expect(requests.mock.calls[0][0]).toBe("/api/v1/projects/p/trajectories/e/frames/1999?topology=top&segment=traj");
    expect((await stream.seek(1994, { ahead: 0 })).time_ps).toBe(1994);
    expect(requests).toHaveBeenCalledTimes(4);
    await stream.seek(0, { stride: 3, ahead: 2 });
    await vi.waitFor(() => expect(stream.stats.transfers).toBe(0));
    expect(requests.mock.calls.slice(4).map(([url]) => frame(url))).toEqual([0, 3, 6]);
    await expect(stream.seek(2000)).rejects.toThrow(RangeError);
  });

  test("evicts by backing buffer bytes during extended playback", async () => {
    const requests = vi.fn((url: string) => Promise.resolve(reply(frame(url))));
    vi.stubGlobal("fetch", requests);
    const stream = new FrameStream("p", "e", source, { maxBytes: 500 });
    for (let i = 0; i < 2000; i++) {
      const sample = await stream.seek(i, { ahead: 0 });
      expect(sample.xyz[0]).toBe(i);
      expect(stream.stats.bytes).toBeLessThanOrEqual(500);
    }
    expect(stream.stats.frames).toBe(Math.floor(500 / (await reply(1999).arrayBuffer()).byteLength));
    await stream.seek(0, { ahead: 0 });
    expect(requests).toHaveBeenCalledTimes(2001);
    stream.dispose();
    expect(stream.stats.bytes).toBe(0);
    await expect(stream.seek(0)).rejects.toMatchObject({ name: "AbortError" });
  });

  test("keeps two occupied slots even when aborted transfers resolve late", async () => {
    const pending: { signal: AbortSignal; finish: () => void }[] = [];
    vi.stubGlobal("fetch", (url: string, { signal }: RequestInit) => new Promise(resolve => {
      pending.push({ signal: signal!, finish: () => resolve(reply(frame(url))) });
    }));
    const onBuffering = vi.fn();
    const stream = new FrameStream("p", "e", source, { onBuffering });
    const stale = stream.seek(5);
    const reverse = stream.seek(40, { stride: -3 });
    const current = stream.seek(5, { ahead: 0 });
    await Promise.all([stale, reverse].map(p => expect(p).rejects.toMatchObject({ name: "AbortError" })));
    expect(pending).toHaveLength(2);
    expect(pending.every(p => p.signal.aborted)).toBe(true);
    pending.forEach(p => p.finish());
    await vi.waitFor(() => expect(pending).toHaveLength(3));
    expect(stream.stats.frames).toBe(0);
    pending[2].finish();
    expect((await current).index).toBe(5);
    expect(onBuffering.mock.calls).toEqual([[5], [40], [5], [null]]);
    const switched = stream.seek(10, { stride: -2 });
    stream.dispose();
    await expect(switched).rejects.toMatchObject({ name: "AbortError" });
    pending.slice(3).forEach(p => p.finish());
    await vi.waitFor(() => expect(stream.stats.transfers).toBe(0));
    expect(stream.stats.frames).toBe(0);
  });

  test("retries transport and malformed sample errors without publishing them", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ detail: { message: "Locate file" } }, { status: 409 }))
      .mockResolvedValueOnce(reply(0, "other"))
      .mockResolvedValueOnce(new Response(new ArrayBuffer(3)))
      .mockResolvedValueOnce(reply(0)));
    const stream = new FrameStream("p", "e", source);
    for (const message of ["Locate file", "Invalid trajectory", "Invalid trajectory"]) {
      await expect(stream.seek(0, { ahead: 0 })).rejects.toThrow(message);
      expect(stream.stats.frames).toBe(0);
    }
    expect((await stream.seek(0, { ahead: 0 })).index).toBe(0);
  });
});

test("changing display invalidates recorded and derived buffers independently", async () => {
  const requests = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(() => Promise.resolve(reply(1)));
  vi.stubGlobal("fetch", requests);
  const stream = new FrameStream("p", "e", source);
  await stream.seek(1, { ahead: 0 });
  stream.setDisplay({ ...recorded, center: "system" });
  await stream.seek(1, { ahead: 0 });
  stream.setDisplay(recorded);
  await stream.seek(1, { ahead: 0 });
  expect(requests.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual(["GET", "POST", "GET"]);
  expect(requests.mock.calls[1][0]).toContain("/frames/1/display?");
});
