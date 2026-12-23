import type { DisplaySettings } from "./display";
import type { TrajectoryDescriptor } from "../api/types";
import { FrameStream, type RecordedFrame } from "./frameStream";
import { play, stepFrame, type PlaybackSettings } from "./playback";
import { FramePresenter } from "./presenter";
import { ResumeWriter } from "./resume";

export interface PlayerState {
  settings: PlaybackSettings;
  frame: RecordedFrame | null;
  pending: number | null;
  resolving?: boolean;
  playing: boolean;
  points?: "starting" | "active" | "restoring" | "failed";
  delivered: number;
  buffered: number;
  error: string;
  disabled: boolean;
}

export function initialPlayer(count: number): PlayerState {
  return {
    settings: { frame: 0, start: 0, end: count - 1, stride: 1, fps: 24, direction: 1,
      loop: "loop", mode: "realtime", diagnostics: false, collapsed: false },
    frame: null, pending: null, playing: false, delivered: 0, buffered: 0, error: "", disabled: true,
  };
}

/** One mounted player. The only source of displayed frame numbers is a completed draw. */
export class Player {
  private state: PlayerState;
  private readonly stream: FrameStream;
  private readonly presenter: FramePresenter;
  private readonly writer: ResumeWriter;
  private readonly lifetime = new AbortController();
  private timeRequest?: AbortController;
  private stop?: () => void;
  private draws: number[] = [];
  private serial = 0;
  private intent = 0;
  private restoring?: Promise<boolean>;
  private saveError = "";
  private applying?: PlaybackSettings;

  constructor(projectId: string, entryId: string, source: TrajectoryDescriptor,
    render: (frame: RecordedFrame, signal: AbortSignal) => Promise<void>,
    private readonly publish: (state: PlayerState) => void,
    private readonly setPoints?: (owner: AbortSignal, enabled: boolean) => Promise<void>) {
    this.state = initialPlayer(source.frame_count);
    this.writer = new ResumeWriter(projectId, entryId, source, reason => {
      this.saveError = "Player settings unsaved. " + message(reason);
      this.pause();
    }, async () => {
      this.pause();
      if (this.restoring && !await this.restoring) throw Error("Could not restore full trajectory styles.");
      await this.presenter.settledDraw();
    });
    this.stream = new FrameStream(projectId, entryId, source);
    this.presenter = new FramePresenter(this.stream, frame => render(frame, this.lifetime.signal), frame => {
      const settings = { ...(this.applying ?? this.state.settings), frame: frame.index };
      const now = performance.now();
      this.draws = [...this.draws.filter(t => t > now - 1000), now];
      const span = now - this.draws[0];
      const delivered = span > 0 ? (this.draws.length - 1) * 1000 / span : 0;
      const buffered = this.stream.buffered(frame.index, settings.direction * settings.stride, settings.fps);
      this.update({ frame, settings, delivered, buffered, error: "" });
      if (!this.state.playing) this.writer.save(settings);
    });
  }

  private update(patch: Partial<PlayerState>) {
    if (this.lifetime.signal.aborted) return;
    this.state = { ...this.state, ...patch };
    this.publish(this.saveError ? { ...this.state, error: this.saveError } : this.state);
  }

  async open() {
    this.update({ disabled: true });
    try {
      const settings = await this.writer.read(this.lifetime.signal);
      if (this.lifetime.signal.aborted) return;
      this.basis(settings);
      this.update({ settings });
      if (!await this.draw(settings.frame, settings.direction)) return;
      this.update({ disabled: false });
    } catch (error) {
      this.update({ error: message(error), disabled: true });
    }
  }

  private async draw(index: number, direction: 1 | -1) {
    const ticket = ++this.serial;
    this.update({ pending: index, error: "" });
    try {
      return !!await this.presenter.seek(index, {
        stride: this.state.settings.stride * direction, ahead: this.state.playing ? 4 : 0,
      });
    } finally {
      if (ticket === this.serial) this.update({ pending: null });
    }
  }

  start(fast = false) {
    if (this.state.disabled || this.state.resolving || this.state.playing || this.state.points ||
        this.state.pending !== null || this.lifetime.signal.aborted) return;
    const intent = ++this.intent;
    if (fast && this.setPoints) {
      this.update({ playing: true, points: "starting", error: "" });
      void this.setPoints(this.lifetime.signal, true).then(() => {
        if (intent !== this.intent) return;
        this.update({ points: "active" });
        this.run();
      }, reason => {
        if (intent !== this.intent) return;
        this.pause();
        this.update({ error: "Fast display unavailable. Choose Full styles. " + message(reason) });
      });
    } else {
      this.update({ playing: true, error: "" });
      this.run();
    }
  }

  private run() {
    this.draws = [];
    this.stop = play(this.state.settings, (index, direction) => this.draw(index, direction), reason => {
      this.pause();
      if (reason) this.update({ error: message(reason) });
    });
  }

  pause() {
    ++this.intent;
    this.stop?.();
    this.stop = undefined;
    this.timeRequest?.abort();
    if (!this.state.disabled) this.presenter.pause();
    this.update({ playing: false, resolving: false, pending: this.presenter.pending });
    // Queue behind an already submitted draw or point switch. Never re-fetch
    // or count the restoration of the installed sample as another frame.
    if (this.state.points && this.setPoints && !this.restoring) {
      const retry = this.state.points === "failed";
      this.update({ points: "restoring", ...(retry && { error: "" }) });
      this.restoring = this.setPoints(this.lifetime.signal, false).then(() => {
        this.restoring = undefined;
        this.update({ points: undefined });
        return true;
      }, reason => {
        this.restoring = undefined;
        this.update({ points: "failed", error: "Could not restore full styles. " + message(reason) });
        return false;
      });
    }
    if (this.state.frame) this.writer.save(this.state.settings);
  }

  seek(index: number) {
    this.pause();
    const intent = this.intent;
    const submit = () => this.draw(index, this.state.settings.direction).catch(reason => this.update({ error: message(reason) }));
    if (this.restoring) {
      void this.restoring.then(restored => {
        if (restored && intent === this.intent) void submit();
      });
    } else void submit();
  }

  step(direction: 1 | -1) {
    this.seek(stepFrame(this.state.settings, direction));
  }

  atTime(ps: number) {
    this.pause();
    const request = this.timeRequest = new AbortController();
    this.update({ resolving: true, error: "" });
    void this.writer.time(ps, request.signal).then(index => {
      if (!request.signal.aborted) this.seek(index);
    }).catch(reason => {
      if (!request.signal.aborted) this.update({ resolving: false, error: message(reason) });
    });
  }

  private basis(settings: PlaybackSettings) {
    this.stream.setDisplay(settings.display, settings.window, settings.start, settings.end);
  }

  transform(display: DisplaySettings) {
    return this.apply({ ...this.state.settings, display });
  }

  private async apply(next: PlaybackSettings) {
    if (this.applying || this.state.pending !== null && this.state.disabled) return;
    this.pause();
    this.update({ disabled: true });
    if (this.restoring && !await this.restoring) {
      this.update({ disabled: !this.state.frame });
      return;
    }
    await this.presenter.settledDraw();
    if (this.lifetime.signal.aborted) return;
    const previous = this.state.settings;
    this.applying = { ...next, frame: previous.frame };
    this.basis(this.applying);
    try {
      if (!await this.draw(previous.frame, previous.direction)) this.basis(previous);
    } catch (error) {
      this.basis(previous);
      this.update({ error: message(error) });
    } finally {
      this.applying = undefined;
      this.update({ disabled: !this.state.frame });
    }
  }

  configure(next: PlaybackSettings) {
    const old = this.state.settings;
    if (old.display !== next.display || (old.window ?? 1) !== (next.window ?? 1) ||
        ((next.window ?? 1) > 1 && (old.start !== next.start || old.end !== next.end))) {
      void this.apply(next);
      return;
    }
    this.pause();
    const settings = { ...next, frame: this.state.settings.frame };
    this.update({ settings });
    this.writer.save(settings);
  }

  close() {
    this.pause();
    this.lifetime.abort();
    // If a transient draw failure outlives this dock there is no retry button.
    // Retry once under this visit's owner so a replacement player is untouched.
    if (this.restoring) void this.restoring.then(async restored => {
      if (!restored) await this.setPoints?.(this.lifetime.signal, false)
        .catch(reason => console.warn("Could not restore full trajectory styles.", reason));
    });
    this.writer.close();
    void this.presenter.dispose();
  }
}

function message(reason: unknown) {
  return reason instanceof Error ? reason.message : "Unable to load this frame. Retry.";
}
