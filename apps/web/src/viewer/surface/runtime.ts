import { SurfaceCalculator } from "./client";
import { surfaceAdmission } from "./geometry";
import { SURFACE_LIMITS, surfaceKey, type SurfaceChannel, type SurfaceGeometry, type SurfaceInput } from "./protocol";

export interface SurfaceStatus {
  entryId: string;
  channel: SurfaceChannel;
  surfaceId: string;
  label: string;
  state: "queued" | "rendering" | "ready" | "cancelled" | "fallback" | "hidden" | "paused" | "empty";
  message: string;
}
interface Request {
  key: string;
  controller: AbortController;
  geometry?: SurfaceGeometry;
  displayBytes: number;
  status: SurfaceStatus;
  notify: (geometry?: SurfaceGeometry) => void;
}

/** Transient, viewer-owned geometry; saved membership is never mutated here. */
export class SurfaceRuntime {
  private requests = new Map<string, Request>();
  private listeners = new Set<(statuses: SurfaceStatus[]) => void>();
  constructor(private calculator = new SurfaceCalculator()) {}

  subscribe(listener: (statuses: SurfaceStatus[]) => void) {
    this.listeners.add(listener);
    listener(this.statuses());
    return () => { this.listeners.delete(listener); };
  }
  statuses() { return [...this.requests.values()].map((request) => request.status); }
  updateLabel(entryId: string, channel: SurfaceChannel, surfaceId: string, label: string): void {
    const request = this.requests.get(surfaceKey(entryId, channel, surfaceId));
    if (!request || request.status.channel !== channel || request.status.label === label) return;
    request.status = { ...request.status, label };
    this.emit();
  }
  retain(entries: ReadonlySet<string>) {
    for (const [key, request] of this.requests) if (!entries.has(key)) this.remove(request.status.entryId, request.status.channel, request.status.surfaceId);
  }
  remove(entryId: string, channel: SurfaceChannel, surfaceId: string = channel) {
    const id = surfaceKey(entryId, channel, surfaceId);
    const request = this.requests.get(id);
    this.requests.delete(id);
    request?.controller.abort();
    this.emit();
  }
  cancel(entryId: string, channel: SurfaceChannel, surfaceId: string = channel) {
    const id = surfaceKey(entryId, channel, surfaceId);
    const request = this.requests.get(id);
    if (!request || !["queued", "rendering"].includes(request.status.state)) return;
    request.controller.abort();
    request.geometry = undefined;
    request.displayBytes = 0;
    request.status = { ...request.status, state: "cancelled", message: channel === "pocket" ? "Cancelled · definition kept." : `Cancelled · lines shown. ${channel === "entry" ? "Definition" : "Membership"} kept.` };
    request.notify();
    this.emit();
  }
  fail(entryId: string, channel: SurfaceChannel, message: string, linesShown = true, surfaceId: string = channel, keepGeometry = false) {
    const id = surfaceKey(entryId, channel, surfaceId);
    const request = this.requests.get(id);
    if (!request) return;
    request.controller.abort();
    if (!keepGeometry) request.geometry = undefined;
    request.displayBytes = 0;
    request.status = { ...request.status, state: "fallback", message: `${message}${linesShown && channel !== "pocket" ? " Lines shown." : ""} ${channel === "fragment" ? "Membership" : "Definition"} kept.` };
    this.emit();
  }
  request(entryId: string, channel: SurfaceChannel, label: string, dependencyKey: string, createInput: (() => SurfaceInput) | null,
    notify: (geometry?: SurfaceGeometry) => void, unavailable?: string, surfaceId: string = channel) {
    const id = surfaceKey(entryId, channel, surfaceId);
    // Revision + effective membership identifies geometry. Input allocation is lazy:
    // cached color-only rebuilds neither serialize coordinates nor extract atoms.
    const key = JSON.stringify([channel, dependencyKey, unavailable, Boolean(createInput)]);
    const previous = this.requests.get(id);
    if (previous?.key === key) {
      previous.notify = notify;
      previous.status.label = label;
      if (previous.geometry && !previous.controller.signal.aborted) {
        previous.status = { ...previous.status, state: "rendering", message: "Preparing display" };
        notify(previous.geometry);
      } else if (!["queued", "rendering"].includes(previous.status.state)) notify();
      this.emit();
      return;
    }
    this.remove(entryId, channel, surfaceId);
    const request: Request = { key, controller: new AbortController(), notify, displayBytes: 0,
      status: { entryId, channel, surfaceId, label, state: createInput ? "queued" : "hidden", message: createInput ? "Queued" : "Hidden by visibility filters" } };
    this.requests.set(id, request);
    this.emit();
    if (!createInput) {
      if (unavailable) { this.fail(entryId, channel, unavailable, true, surfaceId); notify(); }
      return;
    }
    if (unavailable) {
      this.fail(entryId, channel, unavailable, true, surfaceId); notify();
      return;
    }
    void this.calculator.compute(() => {
      request.controller.signal.throwIfAborted();
      const input = createInput();
      if (input.kind !== channel || (channel === "pocket") !== Boolean(input.pocket)) throw new Error("Surface channel/profile mismatch.");
      surfaceAdmission(input);
      return input;
    }, request.controller.signal, (message) => {
      if (this.requests.get(id) !== request || request.controller.signal.aborted || request.geometry) return;
      request.status = { ...request.status, state: "rendering", message };
      this.emit();
    }).then((geometry) => {
      if (this.requests.get(id) !== request || request.controller.signal.aborted) return;
      const retained = this.retainedBytes();
      if (retained + geometry.evidence.meshBytes + (channel === "pocket" ? geometry.indices.byteLength : 0) > SURFACE_LIMITS.retainedBytes) throw new Error("Viewer surface memory limit reached.");
      request.geometry = geometry;
      request.status = { ...request.status, state: "rendering", message: "Preparing display" };
      request.notify(geometry);
      this.emit();
    }).catch((error: unknown) => {
      if (this.requests.get(id) !== request || request.controller.signal.aborted) return;
      this.fail(entryId, channel, error instanceof Error ? error.message : "Surface rendering failed.", true, surfaceId);
      request.notify();
    });
  }
  /** Guard both sides of asynchronous display work against cancellation or replacement. */
  canDisplay(entryId: string, channel: SurfaceChannel, surfaceId: string, geometry: SurfaceGeometry): boolean {
    const request = this.requests.get(surfaceKey(entryId, channel, surfaceId));
    return Boolean(request && request.status.channel === channel && !request.controller.signal.aborted && request.geometry === geometry);
  }
  markPreparing(entryId: string, channel: SurfaceChannel, surfaceId: string, geometry: SurfaceGeometry): boolean {
    const request = this.requests.get(surfaceKey(entryId, channel, surfaceId));
    if (!request || !this.canDisplay(entryId, channel, surfaceId, geometry)) return false;
    request.status = { ...request.status, state: "rendering", message: "Preparing display" };
    this.emit();
    return true;
  }
  /** Acknowledge only the current calculation after its display has been installed. */
  markDisplayed(entryId: string, channel: SurfaceChannel, surfaceId: string, geometry: SurfaceGeometry, hiddenReason?: string): boolean {
    const request = this.requests.get(surfaceKey(entryId, channel, surfaceId));
    if (!request || !this.canDisplay(entryId, channel, surfaceId, geometry)) return false;
    const empty = channel === "pocket" && !geometry.indices.length;
    if (!geometry.indices.length && !empty) return false;
    request.status = { ...request.status,
      state: empty ? "empty" : hiddenReason ? "hidden" : "ready",
      message: empty ? geometry.evidence.pocketProfile === "pocket-v2"
        ? "No ligand-facing wall within this radius. Check seed position or increase radius. Definition kept."
        : "No protein surface within this radius. Definition kept." : hiddenReason ?? `${geometry.atomIds.length.toLocaleString()} atoms · ready` };
    this.emit();
    return true;
  }
  /** Explain an intentionally inactive request without treating it as a failure. */
  markHidden(entryId: string, channel: SurfaceChannel, surfaceId: string, message: string, state: "hidden" | "paused" = "hidden"): boolean {
    const request = this.requests.get(surfaceKey(entryId, channel, surfaceId));
    if (!request || request.status.channel !== channel || request.controller.signal.aborted
      || request.geometry || request.status.state !== "hidden") return false;
    request.status = { ...request.status, state, message };
    this.emit();
    return true;
  }
  /** Reserve auxiliary display arrays before allocation, separately from calculation buffers. */
  reserveDisplayBytes(entryId: string, channel: SurfaceChannel, bytes: number, surfaceId: string = channel) {
    const request = this.requests.get(surfaceKey(entryId, channel, surfaceId));
    if (!request || request.status.channel !== channel || request.controller.signal.aborted) throw new Error("Surface request is no longer current.");
    if (!Number.isSafeInteger(bytes) || bytes < 0 || this.retainedBytes() - request.displayBytes + bytes > SURFACE_LIMITS.retainedBytes) {
      throw new Error("Viewer surface memory limit reached.");
    }
    request.displayBytes = bytes;
  }
  private retainedBytes() {
    return [...this.requests.values()].reduce((sum, value) => sum + value.displayBytes +
      (value.geometry ? value.geometry.evidence.meshBytes + (value.status.channel === "pocket" ? value.geometry.indices.byteLength : 0) : 0), 0);
  }
  dispose() { this.retain(new Set()); this.calculator.dispose(); this.listeners.clear(); }
  private emit() { for (const listener of this.listeners) listener(this.statuses()); }
}
