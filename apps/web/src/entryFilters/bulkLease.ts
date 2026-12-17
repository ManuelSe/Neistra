import { ApiError } from "../api/client";
import type { PropertyDemand, PropertyRequest } from "../ligandProperties/types";

export type BulkLeaseState = "idle" | "allocating" | "active" | "releasing" | "release_uncertain" | "allocation_uncertain";
export type BulkLeaseOperation = "allocate" | "demand" | "release";
export interface BulkLeaseWave {
  readonly projectId: string;
  readonly request: PropertyRequest;
  readonly token: object;
}
export interface BulkLeaseApi {
  allocate(projectId: string): Promise<unknown>;
  demand(projectId: string, consumerId: string, body: PropertyDemand): Promise<unknown>;
  release(projectId: string, consumerId: string, sequence: number): Promise<unknown>;
}
export interface BulkLeaseClock {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}
export interface BulkLeaseOptions<T> {
  readonly api: BulkLeaseApi;
  readonly clock?: BulkLeaseClock;
  readonly releaseRetryMs?: number;
  readonly onRequestStart: (wave: BulkLeaseWave) => T;
  readonly onResponse: (wave: BulkLeaseWave, capture: T, response: unknown) => void;
  readonly onError?: (wave: BulkLeaseWave, capture: T | undefined, error: unknown, operation: BulkLeaseOperation) => void;
}
export interface BulkLeaseSnapshot {
  readonly revision: number;
  readonly state: BulkLeaseState;
  readonly wave: BulkLeaseWave | null;
  readonly mutation: BulkLeaseOperation | null;
  readonly lease: { readonly projectId: string; readonly consumerId: string; readonly sequence: number;
    readonly expiresAt: number | null; readonly extensionUnconfirmed: boolean } | null;
  readonly error: unknown;
  readonly reason: string | null;
}
interface Lease {
  projectId: string; id: string; sequence: number; expiresAt: number | null;
  unconfirmedSequence: number | null;
  lastWave: BulkLeaseWave | null; demandSequence: number | null; renewAt: number;
  releaseSequence: number | null; releaseRetryAt: number; releaseUncertain: boolean;
}
const RENEW_MS = 20_000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const token = () => Object.freeze({});
const clock: BulkLeaseClock = { now: () => Date.now(), setTimeout: (callback, delay) => globalThis.setTimeout(callback, delay),
  clearTimeout: handle => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>) };

/** Canonical transport identity only; scientific qualification belongs to the caller. */
function copyRequest(request: PropertyRequest): PropertyRequest {
  const entries = request.entries.map(source => {
    const copied = { entry_id: source.entry_id, source_artifact_id: source.source_artifact_id,
      instance_id: source.instance_id, atom_ids: [...source.atom_ids].sort((left, right) => left - right) };
    Object.freeze(copied.atom_ids); return Object.freeze(copied);
  }).sort((left, right) => left.entry_id < right.entry_id ? -1 : left.entry_id > right.entry_id ? 1 : 0);
  const descriptor_ids = [...request.descriptor_ids].sort();
  Object.freeze(entries); Object.freeze(descriptor_ids);
  return Object.freeze({ entries, descriptor_ids });
}
function metadata(value: unknown, projectId: string, id: string | null, sequence: number): { id: string; expiresAt: number } {
  if (!record(value) || value.project_id !== projectId || typeof value.consumer_id !== "string" || !uuid.test(value.consumer_id)
    || (id !== null && value.consumer_id !== id) || value.sequence !== sequence
    || typeof value.expires_at !== "string" || !Number.isFinite(Date.parse(value.expires_at))
    || (id === null && (!Array.isArray(value.entries) || value.entries.length !== 0))) {
    throw new Error("Bulk property lease metadata could not be confirmed.");
  }
  return { id: value.consumer_id, expiresAt: Date.parse(value.expires_at) };
}
function released(value: unknown, id: string, sequence: number): boolean {
  return record(value) && value.consumer_id === id && value.sequence === sequence && value.released === true;
}
function projectAbsent(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404 && error.code === "project_not_found";
}

/** One serialized mutation slot across visits; it never owns READs or molecular facts. */
export class RotatingBulkLease<T> {
  private readonly clock: BulkLeaseClock;
  private readonly releaseRetryMs: number;
  private readonly listeners = new Set<() => void>();
  private desired: BulkLeaseWave | null = null;
  private desiredKey = "";
  private scope = token();
  private lease: Lease | null = null;
  private enabled = true;
  private quarantine = false;
  private blockedWave: BulkLeaseWave | null = null;
  private releaseWanted = false;
  private mutation: BulkLeaseOperation | null = null;
  private pumping = false;
  private pending = false;
  private timer: unknown = null;
  private error: unknown = null;
  private revision = 0;
  private snapshot: BulkLeaseSnapshot = Object.freeze({ revision: 0, state: "idle", wave: null, mutation: null,
    lease: null, error: null, reason: null });

  constructor(private readonly options: BulkLeaseOptions<T>) {
    this.clock = options.clock ?? clock;
    this.releaseRetryMs = options.releaseRetryMs ?? 1_000;
    if (!Number.isFinite(this.releaseRetryMs) || this.releaseRetryMs <= 0) throw new Error("Release retry delay must be positive and finite.");
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.snapshot;

  setWave(projectId: string, request: PropertyRequest): void {
    const copied = copyRequest(request), key = JSON.stringify([projectId, copied]);
    if (key === this.desiredKey && this.desired) return;
    if (projectId !== this.desired?.projectId) this.scope = token();
    this.desired = Object.freeze({ projectId, request: copied, token: token() }); this.desiredKey = key;
    this.blockedWave = null;
    if (!this.quarantine && !this.lease?.releaseUncertain) this.error = null;
    this.changed(); this.pump();
  }
  retryWave(): void {
    if (!this.desired) return;
    this.desired = Object.freeze({ ...this.desired, token: token() }); this.blockedWave = null;
    if (this.lease) this.lease.releaseRetryAt = this.clock.now();
    if (!this.quarantine) this.error = null;
    this.changed(); this.pump();
  }
  clear(): void {
    if (!this.desired) return;
    this.desired = null; this.desiredKey = ""; this.scope = token(); this.blockedWave = null;
    this.releaseWanted = !!this.lease;
    this.stopTimer(); this.changed(); this.pump();
  }
  activate(): void {
    if (this.enabled) return;
    this.enabled = true; this.changed(); this.pump();
  }
  deactivate(): void {
    if (!this.enabled) return;
    this.enabled = false; this.scope = token();
    if (this.desired) this.desired = Object.freeze({ ...this.desired, token: token() });
    this.releaseWanted = !!this.lease;
    this.stopTimer(); this.changed(); this.pump();
  }
  private owns(wave: BulkLeaseWave) { return this.enabled && this.desired === wave; }
  private changed() {
    const lease = this.lease;
    const retiring = !!lease && (this.releaseWanted || !this.enabled || !this.desired || this.desired.projectId !== lease.projectId);
    const state: BulkLeaseState = this.quarantine ? "allocation_uncertain" : this.mutation === "allocate" ? "allocating"
      : retiring ? lease.releaseUncertain && this.mutation !== "release" ? "release_uncertain" : "releasing"
      : lease ? "active" : "idle";
    this.snapshot = Object.freeze({ revision: ++this.revision, state, wave: this.desired, mutation: this.mutation,
      lease: lease ? Object.freeze({ projectId: lease.projectId, consumerId: lease.id, sequence: lease.sequence,
        expiresAt: lease.expiresAt, extensionUnconfirmed: lease.expiresAt === null }) : null,
      error: this.error, reason: state === "allocation_uncertain"
        ? "Allocation outcome is unknown. Reload the session to recover; automatic allocation is paused."
        : state === "release_uncertain" ? "Release is unconfirmed; this consumer slot remains occupied."
          : this.error instanceof Error ? this.error.message : this.error === null ? null : "Bulk property request could not be confirmed." });
    for (const listener of this.listeners) listener();
  }
  private stopTimer() { if (this.timer !== null) this.clock.clearTimeout(this.timer); this.timer = null; }
  private schedule(at: number) {
    this.stopTimer();
    this.timer = this.clock.setTimeout(() => { this.timer = null; this.pump(); }, Math.max(0, at - this.clock.now()));
  }
  private fail(wave: BulkLeaseWave | null, capture: T | undefined, error: unknown, operation: BulkLeaseOperation) {
    this.error = error;
    if (wave && this.owns(wave)) {
      try { this.options.onError?.(wave, capture, error, operation); }
      catch { /* Feedback callbacks cannot invalidate acknowledged lease metadata. */ }
    }
    this.changed();
  }
  private pump() {
    this.pending = true;
    if (this.pumping) return;
    this.pumping = true;
    void this.run().finally(() => {
      this.pumping = false;
      if (this.pending) this.pump();
    });
  }
  private async run(): Promise<void> {
    while (true) {
      this.pending = false;
      const lease = this.lease, wave = this.desired;
      if (lease && (this.releaseWanted || !this.enabled || !wave || wave.projectId !== lease.projectId)) {
        this.releaseWanted = true;
        if (lease.expiresAt !== null && lease.expiresAt <= this.clock.now()) {
          this.stopTimer(); this.lease = null; this.releaseWanted = false; this.error = null; this.changed(); continue;
        }
        if (lease.releaseRetryAt > this.clock.now()) {
          this.schedule(Math.min(lease.releaseRetryAt, lease.expiresAt ?? Infinity)); return;
        }
        if (!await this.release(lease)) return;
        continue;
      }
      if (!this.enabled || !wave || this.quarantine || wave === this.blockedWave) { this.stopTimer(); return; }
      if (!lease) { if (!await this.allocate(wave)) return; continue; }
      if (lease.lastWave !== wave || lease.renewAt <= this.clock.now()) {
        await this.demand(lease, wave);
        continue;
      }
      this.schedule(lease.renewAt); return;
    }
  }
  private async allocate(wave: BulkLeaseWave): Promise<boolean> {
    const scope = this.scope;
    this.stopTimer(); this.mutation = "allocate"; this.changed();
    try {
      const response = await this.options.api.allocate(wave.projectId);
      const known = metadata(response, wave.projectId, null, 0);
      this.lease = { projectId: wave.projectId, id: known.id, sequence: 0, expiresAt: known.expiresAt,
        unconfirmedSequence: null,
        lastWave: null, demandSequence: null, renewAt: 0, releaseSequence: null, releaseRetryAt: 0, releaseUncertain: false };
      this.releaseWanted = scope !== this.scope || !this.enabled || !this.desired || this.desired.projectId !== wave.projectId;
      this.error = null;
      return true;
    } catch (error) {
      // Both documented refusals occur before allocating a consumer ID.
      const noCommit = projectAbsent(error)
        || error instanceof ApiError && error.status === 503 && error.code === "property_capacity_unavailable";
      if (noCommit) this.blockedWave = wave; else this.quarantine = true;
      this.fail(wave, undefined, error, "allocate");
      return noCommit && !!this.desired && this.desired !== wave;
    } finally { this.mutation = null; this.changed(); }
  }
  private async demand(lease: Lease, wave: BulkLeaseWave): Promise<void> {
    let capture: T;
    try { capture = this.options.onRequestStart(wave); }
    catch (error) {
      this.blockedWave = wave; this.releaseWanted = true; this.fail(wave, undefined, error, "demand"); return;
    }
    if (!this.owns(wave)) return;
    const sequence = lease.lastWave === wave && lease.demandSequence !== null ? lease.demandSequence : ++lease.sequence;
    if (!Number.isSafeInteger(sequence)) throw new Error("Bulk lease sequence cannot be represented exactly.");
    lease.lastWave = wave; lease.demandSequence = sequence; lease.renewAt = this.clock.now() + RENEW_MS;
    // An issued PUT may extend the server lease even when its response is lost.
    const previousExpiry = lease.expiresAt;
    lease.expiresAt = null;
    this.stopTimer(); this.mutation = "demand"; this.changed();
    let dispatched = false;
    try {
      if (!this.owns(wave)) { lease.expiresAt = previousExpiry; return; }
      const body = Object.freeze({ entries: wave.request.entries, descriptor_ids: wave.request.descriptor_ids, sequence, scope: "project_filter" as const, active_entry_id: null });
      dispatched = true;
      const response = await this.options.api.demand(lease.projectId, lease.id, body);
      const known = metadata(response, lease.projectId, lease.id, sequence);
      // An older lost PUT at this same sequence can still arrive after this ACK.
      // Only a higher acknowledged sequence prevents that request extending expiry.
      if (lease.unconfirmedSequence === null || sequence > lease.unconfirmedSequence) {
        lease.unconfirmedSequence = null; lease.expiresAt = known.expiresAt;
      }
      this.error = null;
      if (this.owns(wave)) {
        try { this.options.onResponse(wave, capture, response); }
        catch (error) { this.fail(wave, capture, error, "demand"); }
      }
    } catch (error) {
      if (dispatched) lease.unconfirmedSequence = Math.max(lease.unconfirmedSequence ?? 0, sequence);
      if (error instanceof ApiError && error.status === 409 && error.code === "property_consumer_expired") {
        this.releaseWanted = true; this.blockedWave = wave;
      }
      this.fail(wave, capture, error, "demand");
    }
    finally { this.mutation = null; this.changed(); }
  }
  private async release(lease: Lease): Promise<boolean> {
    // Reserve once above every issued PUT. All retries repeat this exact DELETE.
    lease.releaseSequence ??= ++lease.sequence;
    if (!Number.isSafeInteger(lease.releaseSequence)) throw new Error("Bulk release sequence cannot be represented exactly.");
    this.stopTimer(); this.mutation = "release"; this.changed();
    try {
      const response = await this.options.api.release(lease.projectId, lease.id, lease.releaseSequence);
      if (!released(response, lease.id, lease.releaseSequence)) throw new Error("Bulk property release was not acknowledged.");
      this.lease = null; this.releaseWanted = false; this.error = null;
      return true;
    } catch (error) {
      if (projectAbsent(error)) {
        // The consumer's project FK cascades deletion; exact project absence is
        // proof of this slot's removal, independent of an unconfirmed PUT expiry.
        this.lease = null; this.releaseWanted = false; this.error = null;
        return true;
      }
      lease.releaseUncertain = true; lease.releaseRetryAt = this.clock.now() + this.releaseRetryMs;
      this.fail(lease.lastWave, undefined, error, "release");
      this.schedule(Math.min(lease.releaseRetryAt, lease.expiresAt ?? Infinity));
      return false;
    } finally { this.mutation = null; this.changed(); }
  }
}
