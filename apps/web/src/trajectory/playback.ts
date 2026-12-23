import type { DisplaySettings } from "./display";

/** Zero-based recorded frame indices. FPS counts selected samples per wall second. */
export interface PlaybackSettings {
  frame: number;
  start: number;
  end: number;
  stride: number;
  fps: number;
  direction: 1 | -1;
  loop: "once" | "loop" | "pingpong";
  mode: "realtime" | "every";
  diagnostics: boolean;
  collapsed: boolean;
  display?: DisplaySettings;
  window?: number;
}

function lastOrdinal({ start, end, stride }: PlaybackSettings) {
  if (![start, end, stride].every(Number.isSafeInteger) || start < 0 || end < start ||
      end >= 4_194_304 || stride < 1 || stride > 4_194_304) {
    throw new RangeError("Check the first frame, last frame and step.");
  }
  return Math.floor((end - start) / stride);
}

export function lastFrame(settings: PlaybackSettings) {
  return settings.start + lastOrdinal(settings) * settings.stride;
}

/** A manual step always visits the adjacent grid sample, even from an exact off-grid seek. */
export function stepFrame(settings: PlaybackSettings, direction: 1 | -1) {
  const { frame, start, stride } = settings;
  const ordinal = (frame - start) / stride;
  const next = direction === 1 ? Math.floor(ordinal) + 1 : Math.ceil(ordinal) - 1;
  return start + stride * Math.max(0, Math.min(lastOrdinal(settings), next));
}

/** At most one draw is submitted. Its promise resolves when the viewer presents the sample. */
export function play(
  settings: PlaybackSettings,
  draw: (index: number, direction: 1 | -1) => Promise<boolean>,
  stopped: (reason?: unknown) => void,
): () => void {
  const { frame, start, stride, fps, direction, loop, mode } = settings;
  const last = lastOrdinal(settings);
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= 4_194_304 ||
      !Number.isFinite(fps) || fps < 0.1 || fps > 120) {
    throw new RangeError("Check the playback frame and speed.");
  }
  // Express the path in forward ordinals, then reflect for reverse playback.
  const position = (frame - start) / stride;
  const relative = direction === 1 ? position : last - position;
  const restart = relative < 0 || relative > last || (relative === last && loop === "once");
  const origin = restart ? 0 : Math.ceil(relative);
  const alreadyVisible = !restart && origin === relative;
  const period = 1000 / fps;
  const epoch = performance.now();
  let tick = alreadyVisible ? 1 : 0;
  let deadline = epoch + tick * period;
  let cancelled = false;
  let timer: number;

  function schedule() {
    timer = window.setTimeout(() => { void advance(); }, Math.max(0, deadline - performance.now()));
  }

  async function advance() {
    if (cancelled) return;
    const now = performance.now();
    if (mode === "realtime") tick = Math.max(tick, Math.floor((now - epoch) / period));
    const offset = origin + tick;
    let ordinal = Math.min(last, offset);
    let travel = direction;
    if (loop === "loop") ordinal = offset % (last + 1);
    if (loop === "pingpong" && last > 0) {
      const phase = offset % (2 * last);
      ordinal = phase <= last ? phase : 2 * last - phase;
      if (phase >= last) travel = direction === 1 ? -1 : 1;
    }
    const index = start + stride * (direction === 1 ? ordinal : last - ordinal);
    try {
      if (!(last === 0 && frame === start) && !await draw(index, travel)) return;
    } catch (error) {
      if (!cancelled) stopped(error);
      return;
    }
    if (cancelled) return;
    if (last === 0 || (loop === "once" && ordinal === last)) {
      stopped();
      return;
    }
    tick++;
    // Slow every-frame playback starts a new interval at each submission.
    // Real-time playback keeps the original clock through stalls and reversals.
    deadline = mode === "every" ? now + period : epoch + tick * period;
    schedule();
  }

  if (last === 0) deadline = epoch;
  schedule();
  return () => { cancelled = true; window.clearTimeout(timer); };
}
