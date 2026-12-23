import { hasDisplay, type DisplaySettings } from "./display";
import type { TrajectoryDescriptor } from "../api/types";

/** Borrowed immutable coordinates in original atom order (Å). Copy before transforming. */
export interface RecordedFrame {
  readonly index: number;
  readonly local?: number;
  readonly topology: string;
  readonly segment: string;
  readonly timing?: TrajectoryDescriptor["timing"];
  readonly time_ps: number | null;
  readonly step: number | null;
  readonly box: readonly number[] | null;
  readonly effective?: number;
  readonly origin?: readonly number[] | null;
  readonly warnings: readonly string[];
  readonly access: "cold" | "warm" | "active";
  readonly xyz: Float32Array;
}

export interface FrameWindow {
  /** Signed playback step. Neighbors always use consecutive samples. */
  stride?: number;
  ahead?: number;
  radius?: number;
}

interface Demand {
  index: number;
  resolve: (sample: RecordedFrame) => void;
  reject: (reason: unknown) => void;
}

interface Options {
  maxBytes?: number;
  onBuffering?: (index: number | null) => void;
}

const cancelled = () => new DOMException("Frame request superseded", "AbortError");
const invalid = () => new Error("Invalid trajectory response. Retry or reopen the recording.");
const maxHeader = 64 * 1024;

function decode(data: ArrayBuffer, index: number, source: TrajectoryDescriptor): RecordedFrame {
  if (data.byteLength < 4) throw invalid();
  const length = new DataView(data).getUint32(0, true);
  if (length % 4 || length > maxHeader || 4 + length + source.atom_count * 12 !== data.byteLength) {
    throw invalid();
  }
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))) as Omit<RecordedFrame, "xyz">;
  let ordinal = 0;
  let local = index;
  for (const count of source.segment_frames ?? []) {
    if (local < count) break;
    local -= count;
    ordinal++;
  }
  if (!header || header.index !== index || header.topology !== source.topology.id ||
    header.segment !== source.segments[ordinal]?.id ||
    (source.segments.length > 1 && header.local !== local) ||
    !(header.time_ps === null || Number.isFinite(header.time_ps)) ||
    !(header.step === null || Number.isSafeInteger(header.step)) ||
    !(header.box === null || (Array.isArray(header.box) && header.box.length === 9 &&
      header.box.every(Number.isFinite))) ||
    !(header.effective === undefined || (Number.isInteger(header.effective) && header.effective > 0 &&
      header.effective <= 33 && header.effective % 2 === 1)) ||
    !(header.origin == null || (header.box && Array.isArray(header.origin) &&
      header.origin.length === 3 && header.origin.every(Number.isFinite))) ||
    !Array.isArray(header.warnings) || !header.warnings.every((item: unknown) => typeof item === "string") ||
    !["cold", "warm", "active"].includes(header.access)) throw invalid();

  const xyz = new Float32Array(data, 4 + length);
  for (let i = 0; i < xyz.length; i++) if (!Number.isFinite(xyz[i])) throw invalid();
  return { ...header, xyz };
}

/**
 * One stream per entry and source revision. At most one foreground promise,
 * two outstanding transfers (including aborts) and one replaceable lookahead.
 * Call dispose on source change. A new seek also retries failed downloads.
 */
export class FrameStream {
  private readonly cache = new Map<number, RecordedFrame>();
  private readonly active = new Map<number, AbortController>();
  private readonly url: string;
  private readonly query: string;
  private readonly limit: number;
  private bytes = 0;
  private queued: number[] = [];
  private demand?: Demand;
  private closed = false;
  private display?: string;

  constructor(projectId: string, entryId: string, private readonly source: TrajectoryDescriptor,
    private readonly options: Options = {}) {
    this.limit = options.maxBytes ?? 64 * 1024 ** 2;
    if (!Number.isSafeInteger(this.limit) || this.limit < 0) throw new RangeError("Invalid frame cache size");
    this.url = `/api/v1/projects/${encodeURIComponent(projectId)}/trajectories/${encodeURIComponent(entryId)}/frames/`;
    this.query = new URLSearchParams({ topology: source.topology.id, segment: source.binding || source.segments[0].id }).toString();
  }

  setDisplay(settings?: DisplaySettings, window = 1, start = 0, end = this.source.frame_count - 1) {
    const next = window > 1 ? JSON.stringify({ ...settings, window, start, end })
      : hasDisplay(settings) ? JSON.stringify(settings) : undefined;
    if (this.display === next) return;
    this.cancel();
    this.cache.clear();
    this.bytes = 0;
    this.display = next;
  }

  buffered(index: number, stride: number, fps: number) {
    let count = 0;
    while (count < this.cache.size && this.cache.has(index + stride * (count + 1))) count++;
    return count / fps;
  }

  get stats() {
    return { bytes: this.bytes, frames: this.cache.size, transfers: this.active.size, queued: this.queued.length };
  }

  async seek(index: number, { stride = 1, ahead = 3, radius = 0 }: FrameWindow = {}): Promise<RecordedFrame> {
    if (this.closed) throw cancelled();
    const valid = (n: number) => Number.isSafeInteger(n) && n >= 0 && n < this.source.frame_count;
    if (!valid(index) || !Number.isSafeInteger(stride) || !stride ||
      !Number.isSafeInteger(ahead) || ahead < 0 || !Number.isSafeInteger(radius) || radius < 0) {
      throw new RangeError("Invalid trajectory window");
    }
    const desired = new Set([index]);
    for (let i = 1; i <= Math.min(radius, 16); i++) {
      if (valid(index - i)) desired.add(index - i);
      if (valid(index + i)) desired.add(index + i);
    }
    for (let i = 1; i <= Math.min(ahead, 16); i++) {
      const next = index + stride * i;
      if (valid(next)) desired.add(next);
    }
    for (const [i, controller] of this.active) if (!desired.has(i)) controller.abort();
    this.queued = [...desired].filter(i => !this.cache.has(i));
    this.demand?.reject(cancelled());
    this.demand = undefined;
    const hit = this.cache.get(index);
    if (hit) {
      this.cache.delete(index);
      this.cache.set(index, hit);
      this.options.onBuffering?.(null);
      this.pump();
      return hit;
    }
    return new Promise((resolve, reject) => {
      this.demand = { index, resolve, reject };
      this.options.onBuffering?.(index);
      this.pump();
    });
  }

  cancel() {
    this.queued = [];
    for (const controller of this.active.values()) controller.abort();
    this.demand?.reject(cancelled());
    this.demand = undefined;
    this.options.onBuffering?.(null);
  }

  dispose() {
    this.closed = true;
    this.cache.clear();
    this.bytes = 0;
    this.cancel();
  }

  private pump() {
    while (this.active.size < 2 && this.queued.length) {
      const index = this.queued[0];
      const existing = this.active.get(index);
      // A new request for an aborted transfer must wait for the old slot to clear.
      if (existing?.signal.aborted) return;
      this.queued.shift();
      if (existing) continue;
      const controller = new AbortController();
      this.active.set(index, controller);
      void this.transfer(index, controller.signal);
    }
  }

  private async transfer(index: number, signal: AbortSignal) {
    try {
      const url = this.url + index + (this.display ? "/display" : "") + "?" + this.query;
      const response = await fetch(url, { signal, cache: "no-store",
        ...(this.display ? { method: "POST", headers: { "Content-Type": "application/json" }, body: this.display } : {}),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null) as { detail?: { message?: string } } | null;
        throw new Error(error?.detail?.message ?? "Cannot load frame. Retry or locate the source.");
      }
      const length = Number(response.headers.get("content-length"));
      if (length > 4 + maxHeader + this.source.atom_count * 12) {
        await response.body?.cancel();
        throw invalid();
      }
      const data = await response.arrayBuffer();
      if (signal.aborted) return;
      const sample = decode(data, index, this.source);
      this.remember(sample);
      if (this.demand?.index === index) {
        this.demand.resolve(sample);
        this.demand = undefined;
        this.options.onBuffering?.(null);
      }
    } catch (error) {
      // A failed speculative read can be retried when it becomes the target.
      if (!signal.aborted && this.demand?.index === index) {
        this.demand.reject(error);
        this.demand = undefined;
        this.options.onBuffering?.(null);
      }
    } finally {
      this.active.delete(index);
      this.queued = this.queued.filter(i => i !== index || signal.aborted);
      this.pump();
    }
  }

  private remember(sample: RecordedFrame) {
    const size = sample.xyz.buffer.byteLength;
    if (size > this.limit) return;
    for (const [key, old] of this.cache) {
      if (this.bytes + size <= this.limit && this.cache.size < 256) break;
      this.cache.delete(key);
      this.bytes -= old.xyz.buffer.byteLength;
    }
    this.cache.set(sample.index, sample);
    this.bytes += size;
  }
}
