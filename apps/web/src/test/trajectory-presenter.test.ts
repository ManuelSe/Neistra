import { describe, expect, test, vi } from "vitest";
import type { RecordedFrame } from "../trajectory/frameStream";
import { FramePresenter } from "../trajectory/presenter";

function gate() {
  let open!: () => void;
  const wait = new Promise<void>(resolve => { open = resolve; });
  return { open, wait };
}

function frame(index: number): RecordedFrame {
  return { index, xyz: new Float32Array([index, 0, 0]), access: "warm", step: index,
    time_ps: index, warnings: [], topology: "top", segment: "a", box: null };
}

function fixture() {
  const stream = {
    seek: vi.fn((index: number) => Promise.resolve(frame(index))), cancel: vi.fn(), dispose: vi.fn(),
  };
  const render = vi.fn<(sample: RecordedFrame) => Promise<void>>(() => Promise.resolve());
  const publish = vi.fn<(sample: RecordedFrame) => void>();
  const player = new FramePresenter(stream, render, publish);
  return { player, stream, render, publish };
}

describe("trajectory presentation", () => {
  test("supersedes a buffered seek even if the download ignores cancellation", async () => {
    const { player, stream, render, publish } = fixture();
    const delayed = gate();
    stream.seek.mockImplementationOnce(async i => { await delayed.wait; return frame(i); });
    const first = player.seek(3);
    expect(player.pending).toBe(3);
    const second = player.seek(8);
    expect(await first).toBeNull();
    expect(await second).toEqual(frame(8));
    delayed.open();
    await delayed.wait;
    expect(render).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith(player.presented);
    expect(player.presented?.index).toBe(8);
    expect(player.busy).toBe(false);
  });

  test("retains one ready frame during a slow draw and acknowledges actual draws in order", async () => {
    const { player, render, publish } = fixture();
    const slow = gate();
    render.mockReturnValueOnce(slow.wait);
    const first = player.seek(0);
    await Promise.resolve();
    for (let i = 1; i < 1000; i++) {
      void player.seek(i);
      await Promise.resolve();
    }
    const last = player.seek(1000);
    expect(player.pending).toBe(1000);
    expect(render).toHaveBeenCalledTimes(1);
    expect(player.presented).toBeNull();
    slow.open();
    expect(await first).toEqual(frame(0));
    expect(await last).toEqual(frame(1000));
    expect(render).toHaveBeenCalledTimes(2);
    expect(publish.mock.calls.map(([sample]) => sample.index)).toEqual([0, 1000]);
  });

  test("pause cancels waiting targets and lets the submitted sample settle", async () => {
    const { player, render, stream } = fixture();
    const slow = gate();
    render.mockReturnValueOnce(slow.wait);
    const first = player.seek(3);
    await Promise.resolve();
    const next = player.seek(6);
    player.pause();
    expect(await next).toBeNull();
    expect(stream.cancel).toHaveBeenCalledTimes(1);
    expect(player.pending).toBe(3);
    slow.open();
    expect(await first).toEqual(frame(3));
    expect(player.presented?.index).toBe(3);
    expect(player.pending).toBeNull();
    expect(await player.seek(4)).toEqual(frame(4));
  });

  test("retries failures with the original window and preserves the previous presentation", async () => {
    const { player, stream, render, publish } = fixture();
    await player.seek(9);
    const window = { stride: -2 };
    stream.seek.mockRejectedValueOnce(new Error("decode"));
    await expect(player.seek(7, window)).rejects.toThrow("decode");
    window.stride = 1;
    render.mockRejectedValueOnce(new Error("context lost"));
    await expect(player.retry()).rejects.toThrow("context lost");
    expect(player.presented?.index).toBe(9);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(await player.retry()).toEqual(frame(7));
    expect(stream.seek).toHaveBeenLastCalledWith(7, { stride: -2 });
    stream.seek.mockResolvedValueOnce(frame(99));
    await expect(player.seek(1)).rejects.toThrow("Unexpected trajectory frame");
    expect(player.presented?.index).toBe(7);
  });

  test("dispose waits even when renderer teardown starts synchronously", async () => {
    const { player, render, publish } = fixture();
    const slow = gate();
    const drained = vi.fn();
    render.mockImplementationOnce(() => {
      void player.dispose().then(drained);
      return slow.wait;
    });
    const result = player.seek(5);
    await Promise.resolve();
    await Promise.resolve();
    expect(drained).not.toHaveBeenCalled();
    slow.open();
    expect(await result).toBeNull();
    await player.dispose();
    expect(drained).toHaveBeenCalledTimes(1);
    expect(publish).not.toHaveBeenCalled();
  });

  test("a remount drains the old scene and suppresses late presentation and errors", async () => {
    const { player, stream, render, publish } = fixture();
    const slow = gate();
    render.mockImplementationOnce(async () => { await slow.wait; throw new Error("gone"); });
    const first = player.seek(4);
    await Promise.resolve();
    const queued = player.seek(5);
    const drained = vi.fn();
    const disposed = player.dispose().then(drained);
    expect(await queued).toBeNull();
    expect(drained).not.toHaveBeenCalled();
    slow.open();
    await disposed;
    expect(await first).toBeNull();
    expect(await player.retry()).toBeNull();
    await player.dispose();
    expect(stream.dispose).toHaveBeenCalledTimes(1);
    expect(publish).not.toHaveBeenCalled();
    expect(render).toHaveBeenCalledTimes(1);
    expect(player.presented).toBeNull();
    expect(player.busy).toBe(false);
  });
});
