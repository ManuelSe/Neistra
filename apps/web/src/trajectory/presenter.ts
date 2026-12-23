import type { FrameStream, FrameWindow, RecordedFrame } from "./frameStream";

type Source = Pick<FrameStream, "seek" | "cancel" | "dispose">;
type Target = { index: number; window: FrameWindow };
type Result = RecordedFrame | null;
interface Job extends Target {
  frame?: RecordedFrame;
  resolve: (result: Result) => void;
  reject: (error: unknown) => void;
}

/**
 * Own one source for one viewer mount. Each new seek replaces the undrawn
 * target, including any pending download. An in-progress draw owns the scene
 * until render acknowledges presentation or restores the previous scene on
 * failure. Await each seek for every-frame playback or exact steps.
 */
export class FramePresenter {
  private next?: Job;
  private drawing?: Job;
  private lastTarget?: Target;
  private visible: Result = null;
  private closed = false;
  private settled = Promise.resolve();

  constructor(
    private readonly source: Source,
    private readonly render: (frame: RecordedFrame) => Promise<void>,
    private readonly onPresented: (frame: RecordedFrame) => void,
  ) {}

  get presented() { return this.visible; }
  get pending() { return this.next?.index ?? this.drawing?.index ?? null; }
  get busy() { return this.pending !== null; }

  /** Resolves null for superseded requests. Decode and draw errors reject. */
  seek(index: number, window: FrameWindow = {}): Promise<Result> {
    if (this.closed) return Promise.resolve(null);
    this.next?.resolve(null);
    const target = { index, window: { ...window } };
    this.lastTarget = target;
    return new Promise((resolve, reject) => {
      const job = { ...target, resolve, reject };
      this.next = job;
      void this.load(job);
    });
  }

  retry() {
    const target = this.lastTarget;
    return target ? this.seek(target.index, target.window) : Promise.resolve(null);
  }

  /** A draw already submitted can still advance the paused frame. */
  pause() {
    if (this.closed) return;
    this.next?.resolve(null);
    this.next = undefined;
    this.source.cancel();
  }

  settledDraw() { return this.settled; }

  /** Suppress late acknowledgements immediately. Await before reusing the renderer. */
  dispose(): Promise<void> {
    if (!this.closed) {
      this.closed = true;
      this.next?.resolve(null);
      this.next = undefined;
      this.visible = null;
      this.source.dispose();
    }
    return this.settled;
  }

  private async load(job: Job) {
    try {
      const frame = await this.source.seek(job.index, job.window);
      if (this.next !== job) return;
      if (frame.index !== job.index) throw new Error("Unexpected trajectory frame.");
      job.frame = frame;
      this.submit();
    } catch (error) {
      if (this.next !== job) return;
      this.next = undefined;
      job.reject(error);
    }
  }

  private submit() {
    const job = this.next;
    if (this.drawing || !job?.frame) return;
    this.next = undefined;
    this.drawing = job;
    // A renderer may synchronously trigger a remount before returning its promise.
    let settle!: () => void;
    this.settled = new Promise(resolve => { settle = resolve; });
    void this.draw(job, job.frame).then(settle);
  }

  private async draw(job: Job, frame: RecordedFrame) {
    try {
      await this.render(frame);
      if (!this.closed) {
        this.visible = frame;
        this.onPresented(frame);
      }
      job.resolve(this.closed ? null : frame);
    } catch (error) {
      if (this.closed) job.resolve(null);
      else job.reject(error);
    } finally {
      this.drawing = undefined;
      this.submit();
    }
  }
}
