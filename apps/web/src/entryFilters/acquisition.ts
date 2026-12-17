import { ApiError } from "../api/client";
import type { PropertyRequest } from "../ligandProperties/types";
import { RotatingBulkLease, type BulkLeaseApi, type BulkLeaseClock, type BulkLeaseOperation,
  type BulkLeaseSnapshot, type BulkLeaseWave } from "./bulkLease";
import type { MatrixAcquisitionCandidate, MatrixApplyResult, MatrixCapture, ProjectPropertyMatrix } from "./matrix";

export interface PropertyAcquisitionApi extends BulkLeaseApi {
  read(projectId: string, request: PropertyRequest, signal: AbortSignal): Promise<unknown>;
}
export interface PropertyAcquisitionBinding {
  readonly matrix: ProjectPropertyMatrix;
  /** This operation must retain its own canonical client, rather than dereference a later binding. */
  readonly refreshProject: (projectId: string, signal: AbortSignal) => Promise<void>;
}
export interface PropertyAcquisitionOptions {
  readonly api: PropertyAcquisitionApi;
  readonly clock: BulkLeaseClock;
  readonly admit: (candidates: readonly MatrixAcquisitionCandidate[]) => readonly string[];
  readonly pollMs: number;
  readonly releaseRetryMs: number;
}
export interface PropertyAcquisitionSnapshot {
  readonly revision: number;
  readonly active: boolean;
  readonly reading: boolean;
  readonly unsettledRows: number;
  readonly lease: BulkLeaseSnapshot;
  readonly reason: string | null;
}
type Stage = "unread" | "queued" | "reading" | "waiting" | "terminal";
interface Ledger { readonly attempt: object; stage: Stage }
interface Root { refreshed: boolean }
interface Group {
  readonly root: Root;
  readonly projectId: string;
  readonly descriptorIds: readonly string[];
  readonly sources: MatrixCapture["entries"];
  members: readonly MatrixAcquisitionCandidate[];
  dueAt: number;
  failed: boolean;
}
interface Node {
  readonly root: Root;
  readonly members: readonly MatrixAcquisitionCandidate[];
  readonly group: Group | null;
  readonly refreshFirst?: boolean;
  readonly refreshFrom?: Operation;
}
interface Operation {
  readonly binding: PropertyAcquisitionBinding;
  readonly generation: object;
  readonly members: readonly MatrixAcquisitionCandidate[];
  readonly capture: MatrixCapture;
  readonly group: Group | null;
  readonly root: Root;
}
interface ReadOperation {
  readonly binding: PropertyAcquisitionBinding;
  readonly generation: object;
  readonly abort: AbortController;
  readonly node: Node;
  started: Operation | null;
}
interface WaveOwner {
  readonly binding: PropertyAcquisitionBinding;
  readonly generation: object;
  readonly group: Group;
  readonly members: readonly MatrixAcquisitionCandidate[];
  readonly key: string;
}
interface AllocationBlock {
  readonly binding: PropertyAcquisitionBinding;
  readonly projectId: string | null;
  readonly members: readonly MatrixAcquisitionCandidate[];
}
interface RetryIntent {
  readonly binding: PropertyAcquisitionBinding;
  readonly generation: object;
  readonly projectId: string;
  readonly consumerId: string;
  readonly attempts: ReadonlyMap<string, object>;
}
const token = () => Object.freeze({});
const sourceConflict = (error: unknown) => error instanceof ApiError
  && error.status === 409 && error.code === "structure_artifact_conflict";
const reasonFor = (error: unknown) => error instanceof Error ? error.message : "Properties could not be loaded.";
function requestKey(projectId: string, request: PropertyRequest): string {
  return JSON.stringify([projectId, [...request.entries].sort((a, b) => a.entry_id < b.entry_id ? -1 : a.entry_id > b.entry_id ? 1 : 0)
    .map(source => [source.entry_id, source.source_artifact_id, source.instance_id, [...source.atom_ids].sort((a, b) => a - b)]),
    [...request.descriptor_ids].sort()]);
}
function request(capture: Pick<MatrixCapture, "entries" | "descriptorIds">, ids: readonly string[]): PropertyRequest {
  const selected = new Set(ids);
  const entries = capture.entries.filter(source => selected.has(source.entry_id)).map(source => {
    const copied = { ...source, atom_ids: [...source.atom_ids] };
    Object.freeze(copied.atom_ids); return Object.freeze(copied);
  });
  const descriptor_ids = [...capture.descriptorIds];
  Object.freeze(entries); Object.freeze(descriptor_ids);
  return Object.freeze({ entries, descriptor_ids });
}

/** Serial READ progression and one retained mutation slot. Scientific authority stays in the matrix. */
export class ProjectPropertyAcquisition {
  private readonly lease: RotatingBulkLease<Operation>;
  private readonly listeners = new Set<() => void>();
  private binding: PropertyAcquisitionBinding | null = null;
  private generation = token();
  private enabled = false;
  private releaseMatrix: (() => void) | null = null;
  private readonly ledger = new Map<string, Ledger>();
  private queue: Node[] = [];
  private groups: Group[] = [];
  private wave: WaveOwner | null = null;
  private reading: ReadOperation | null = null;
  private timer: unknown = null;
  private scheduled: object | null = null;
  private allocationBlock: AllocationBlock | null = null;
  private retryIntent: RetryIntent | null = null;
  private reason: string | null = null;
  private revision = 0;
  private snapshot: PropertyAcquisitionSnapshot;

  constructor(private readonly options: PropertyAcquisitionOptions) {
    if (!Number.isFinite(options.pollMs) || options.pollMs <= 0) throw new Error("Property polling delay must be positive and finite.");
    this.lease = new RotatingBulkLease({ api: options.api, clock: options.clock, releaseRetryMs: options.releaseRetryMs,
      onRequestStart: wave => this.startConsumer(wave),
      onResponse: (wave, operation, response) => this.consumerResponse(wave, operation, response),
      onError: (wave, operation, error, kind) => this.consumerError(wave, operation, error, kind) });
    this.lease.deactivate();
    this.snapshot = this.makeSnapshot();
    this.lease.subscribe(() => { this.changed(); this.wake(); });
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.snapshot;
  bind(binding: PropertyAcquisitionBinding | null): void {
    if (binding?.matrix === this.binding?.matrix && binding?.refreshProject === this.binding?.refreshProject) return;
    this.releaseMatrix?.(); this.releaseMatrix = null;
    this.retire();
    this.binding = binding ? Object.freeze({ matrix: binding.matrix, refreshProject: binding.refreshProject }) : null;
    this.allocationBlock = null; this.reason = null;
    if (this.enabled) this.observe();
    this.changed(); this.wake();
  }
  activate(): void {
    if (this.enabled) return;
    this.enabled = true; this.observe(); this.lease.activate(); this.changed(); this.wake();
  }
  deactivate(): void {
    if (!this.enabled) return;
    this.enabled = false;
    this.releaseMatrix?.(); this.releaseMatrix = null;
    this.retire(); this.lease.deactivate(); this.changed();
  }
  stop(): void {
    const binding = this.binding, generation = this.generation;
    binding?.matrix.stop();
    if (this.binding !== binding || this.generation !== generation) return;
    this.retire(); this.changed(); this.wake();
  }
  retry(): void {
    const binding = this.binding, generation = this.generation, knownLease = this.lease.getSnapshot().lease;
    const cohort = binding?.matrix.retry();
    // Matrix notifications can synchronously invoke a newer lifecycle action.
    if (this.binding !== binding || this.generation !== generation) return;
    const retiredGeneration = this.retire();
    if (this.binding !== binding || this.generation !== retiredGeneration) return;
    this.allocationBlock = null; this.reason = null;
    if (binding && this.binding === binding && cohort && knownLease && knownLease.projectId === cohort.projectId) {
      this.retryIntent = { binding, generation: this.generation, projectId: knownLease.projectId, consumerId: knownLease.consumerId,
        attempts: new Map(cohort.attempts.map(row => [row.entryId, row.attempt])) };
    }
    this.changed(); this.wake();
  }
  private observe() {
    this.releaseMatrix?.();
    this.releaseMatrix = this.binding?.matrix.subscribe(this.wake) ?? null;
  }
  private retire() {
    const generation = token();
    this.retryIntent = null;
    this.generation = generation; this.scheduled = null;
    this.reading?.abort.abort(); this.reading = null;
    this.stopTimer(); this.queue = []; this.groups = []; this.ledger.clear(); this.wave = null;
    this.lease.clear();
    return generation;
  }
  private makeSnapshot(): PropertyAcquisitionSnapshot {
    return Object.freeze({ revision: this.revision, active: this.enabled, reading: this.reading !== null,
      unsettledRows: [...this.ledger.values()].filter(value => value.stage !== "terminal").length,
      lease: this.lease.getSnapshot(), reason: this.reason });
  }
  private changed() { this.revision++; this.snapshot = this.makeSnapshot(); for (const listener of this.listeners) listener(); }
  private stopTimer() { if (this.timer !== null) this.options.clock.clearTimeout(this.timer); this.timer = null; }
  private wake = () => {
    if (!this.enabled || !this.binding || this.scheduled) return;
    const scheduled = token(); this.scheduled = scheduled;
    void Promise.resolve().then(() => {
      if (this.scheduled !== scheduled) return;
      this.scheduled = null;
      try { this.reconcile(); }
      catch (error) { this.reason = reasonFor(error); this.changed(); }
    });
  };
  private live(operation: Pick<Operation, "binding" | "generation">): boolean {
    return this.enabled && this.binding === operation.binding && this.generation === operation.generation;
  }
  private currentMembers(members: readonly MatrixAcquisitionCandidate[]): MatrixAcquisitionCandidate[] {
    const current = new Map(this.binding?.matrix.acquisitionCandidates().map(candidate => [candidate.entryId, candidate.attempt]));
    return members.filter(candidate => current.get(candidate.entryId) === candidate.attempt);
  }
  private deferredRetryAttempts(): ReadonlyMap<string, object> | undefined {
    const intent = this.retryIntent, knownLease = this.lease.getSnapshot().lease;
    if (!intent) return;
    if (!this.live(intent) || this.binding!.matrix.getSnapshot().projectId !== intent.projectId
      || knownLease?.projectId !== intent.projectId || knownLease.consumerId !== intent.consumerId) {
      this.retryIntent = null; return;
    }
    // Only the exact Retry cohort waits for the adapter's retirement proof.
    // Keep its bounded tokens when a DTO/registry is temporarily unavailable;
    // an empty candidate list does not prove supersession. New attempts cannot
    // match these tokens, including source and project membership ABA.
    return intent.attempts;
  }
  private reconcile() {
    if (!this.enabled || !this.binding) return;
    const candidates = this.binding.matrix.acquisitionCandidates(), current = new Map(candidates.map(row => [row.entryId, row.attempt]));
    for (const [id, value] of this.ledger) if (current.get(id) !== value.attempt) this.ledger.delete(id);
    for (const row of candidates) if (!this.ledger.has(row.entryId)) this.ledger.set(row.entryId, { attempt: row.attempt, stage: "unread" });
    if (this.reading && !this.currentMembers(this.reading.node.members).length) {
      // Departure, ABA or wholly superseded work must not hold the current READ
      // lane indefinitely. An independently current B keeps its existing capture.
      this.reading.abort.abort(); this.reading = null;
    }
    for (const group of this.groups) group.members = Object.freeze(group.members.filter(row => current.get(row.entryId) === row.attempt));
    this.groups = this.groups.filter(group => group.members.some(row => {
      const stage = this.ledger.get(row.entryId)?.stage;
      return stage !== undefined && stage !== "terminal" && stage !== "unread";
    }));
    this.selectWave();
    if (this.reading) { this.changed(); return; }
    this.stopTimer();
    let node = this.queue.shift();
    while (node) {
      const currentMembers = this.currentMembers(node.members);
      const unsettled = currentMembers.filter(row => this.ledger.get(row.entryId)?.stage !== "terminal");
      const members = node.group ? currentMembers : unsettled;
      if (unsettled.length) { this.dispatch({ ...node, members: Object.freeze(members) }); return; }
      node = this.queue.shift();
    }
    const active = this.wave && this.groups.includes(this.wave.group) ? this.wave.group : undefined;
    if (active && active.dueAt <= this.options.clock.now()) {
      this.dispatch({ root: active.root, members: active.members, group: active }); return;
    }
    const deferred = this.deferredRetryAttempts();
    const unread = candidates.filter(row => this.ledger.get(row.entryId)?.stage === "unread"
      && deferred?.get(row.entryId) !== row.attempt);
    if (unread.length) {
      const ids = this.options.admit(Object.freeze(unread)), byId = new Map(unread.map(row => [row.entryId, row]));
      if (!ids.length || new Set(ids).size !== ids.length || ids.some(id => !byId.has(id))) throw new Error("Admission must select a nonempty unique subset of current unread rows.");
      const members = Object.freeze(ids.map(id => byId.get(id)!));
      this.dispatch({ root: { refreshed: false }, members, group: null }); return;
    }
    if (active && Number.isFinite(active.dueAt)) this.timer = this.options.clock.setTimeout(() => { this.timer = null; this.wake(); },
      Math.max(0, active.dueAt - this.options.clock.now()));
    this.changed();
  }
  private selectWave() {
    const allocationBlocked = this.blockedAllocation();
    if (allocationBlocked) {
      for (const group of this.groups) this.failGroup(group, this.reason ?? "Bulk allocation is paused. Retry to update properties.");
      this.groups = [];
    }
    const group = this.groups[0];
    if (!group) {
      const wave = this.wave;
      const moreReads = this.reading !== null || this.queue.length > 0 || [...this.ledger.values()].some(row => row.stage === "unread");
      // Retain a successful completed body during continued READ progression so
      // the next wave can reuse this slot. Failed bodies must never be renewed.
      if (!allocationBlocked && moreReads && wave && !wave.group.failed && this.live(wave)
        && this.currentMembers(wave.members).length === wave.members.length) return;
      this.wave = null; this.lease.clear(); return;
    }
    const body = request({ entries: group.sources, descriptorIds: group.descriptorIds }, group.members.map(row => row.entryId));
    const key = requestKey(group.projectId, body);
    if (this.wave?.group === group && this.wave.key === key) return;
    this.wave = Object.freeze({ binding: this.binding!, generation: this.generation, group, members: group.members, key });
    this.lease.setWave(group.projectId, body);
  }
  private dispatch(node: Node) {
    const binding = this.binding!;
    const read: ReadOperation = { binding, generation: this.generation, abort: new AbortController(), node, started: null };
    this.reading = read;
    for (const row of node.members) {
      const value = this.ledger.get(row.entryId);
      if (value?.attempt === row.attempt && value.stage !== "terminal") value.stage = "reading";
    }
    this.changed(); void this.read(read);
  }
  private async read(read: ReadOperation): Promise<void> {
    try {
      if (read.node.refreshFirst && !read.node.root.refreshed) {
        read.node.root.refreshed = true;
        const projectId = read.node.refreshFrom?.capture.projectId;
        if (!projectId) return;
        await read.binding.refreshProject(projectId, read.abort.signal);
      }
      if (!this.live(read) || read.abort.signal.aborted) return;
      const members = Object.freeze(this.currentMembers(read.node.members));
      if (!members.length) return;
      const capture = read.binding.matrix.capture("read", members.map(row => row.entryId));
      if (!capture) throw new Error("Admission exceeds the current property request bounds.");
      read.started = { binding: read.binding, generation: read.generation, members, capture, root: read.node.root, group: read.node.group };
      const body = request(capture, members.map(row => row.entryId));
      const response = await this.options.api.read(capture.projectId, { ...body, scope: "project_filter" }, read.abort.signal);
      if (!this.live(read) || read.abort.signal.aborted) return;
      const result = read.binding.matrix.apply(capture, response);
      this.consumeRetirements(result);
      this.progress(read.started, result);
    } catch (error) {
      if (!this.live(read) || read.abort.signal.aborted || !this.currentMembers(read.node.members).length) return;
      const operation = read.started ?? read.node.refreshFrom ?? null;
      if (!read.started && read.node.refreshFirst) {
        this.failOperation(operation, read.node.members, error); return;
      }
      if (sourceConflict(error)) {
        if (!read.node.root.refreshed) {
          read.node.root.refreshed = true;
          try {
            const projectId = operation?.capture.projectId ?? read.binding.matrix.getSnapshot().projectId;
            if (!projectId) return;
            await read.binding.refreshProject(projectId, read.abort.signal);
            if (this.live(read) && !read.abort.signal.aborted) this.enqueue(read.node, this.currentMembers(read.node.members));
          } catch (refreshError) {
            if (this.live(read) && !read.abort.signal.aborted) this.failOperation(operation, read.node.members, refreshError);
          }
        } else if (read.node.members.length > 1) this.split(read.node, this.currentMembers(read.node.members));
        else this.failOperation(operation, read.node.members, error);
      } else this.failOperation(operation, read.node.members, error);
    } finally {
      if (this.reading === read) { this.reading = null; this.changed(); this.wake(); }
    }
  }
  private consumeRetirements(result: MatrixApplyResult) {
    for (const row of this.currentMembers(result.retiredAttempts)) this.ledger.set(row.entryId, { attempt: row.attempt, stage: "terminal" });
  }
  private progress(operation: Operation, result: MatrixApplyResult) {
    const members = this.currentMembers(operation.members);
    if (result.envelopeRejected) {
      if (operation.group) operation.group.failed = true;
      this.terminal(members); return;
    }
    const pending = new Set(result.pending), terminal = new Set([...result.readTerminal, ...result.malformed]), deferred = new Set(result.deferred);
    const waiting: MatrixAcquisitionCandidate[] = [], split: MatrixAcquisitionCandidate[] = [];
    for (const row of members) {
      const value = this.ledger.get(row.entryId);
      if (!value || value.attempt !== row.attempt || value.stage === "terminal") continue;
      if (terminal.has(row.entryId)) value.stage = "terminal";
      else if (deferred.has(row.entryId)) { value.stage = "queued"; split.push(row); }
      else if (pending.has(row.entryId)) { value.stage = "waiting"; waiting.push(row); }
      else value.stage = "terminal";
    }
    if (operation.group) {
      if (result.malformed.length) operation.group.failed = true;
      if (split.length) {
        operation.group.failed = true;
        this.groups = this.groups.filter(group => group !== operation.group);
        if (waiting.length) this.addGroup(operation, waiting);
      } else operation.group.dueAt = this.options.clock.now() + this.options.pollMs;
    } else if (waiting.length) this.addGroup(operation, waiting);
    if (split.length) this.split({ root: operation.root, members: split, group: null }, split);
  }
  private addGroup(operation: Operation, members: readonly MatrixAcquisitionCandidate[]) {
    const group: Group = { root: operation.root, projectId: operation.capture.projectId,
      sources: operation.capture.entries, descriptorIds: operation.capture.descriptorIds, members: Object.freeze([...members]), dueAt: Infinity, failed: false };
    if (this.blockedAllocation()) {
      // apply already consumed the READ ticket. Blocked-work feedback uses a
      // separate nonnumeric capture, after exact current attempt/body checks.
      this.failGroup(group, this.lease.getSnapshot().reason ?? this.reason ?? "Bulk allocation is paused. Retry to update properties.");
      return;
    }
    this.groups.push(group);
  }
  private blockedAllocation(): boolean {
    if (this.lease.getSnapshot().state === "allocation_uncertain") return true;
    const block = this.allocationBlock;
    if (!block || !this.binding) return false;
    const current = this.binding.matrix.acquisitionCandidates();
    if (block.binding !== this.binding || block.projectId !== this.binding.matrix.getSnapshot().projectId
      || current.length !== block.members.length || this.currentMembers(block.members).length !== block.members.length) {
      this.allocationBlock = null; return false;
    }
    return true;
  }
  private failGroup(group: Group, reason: string) {
    if (!this.binding || this.currentMembers(group.members).length !== group.members.length) return;
    const capture = this.binding.matrix.capture("consumer", group.members.map(row => row.entryId));
    const expected = request({ entries: group.sources, descriptorIds: group.descriptorIds }, group.members.map(row => row.entryId));
    if (!capture || requestKey(capture.projectId, request(capture, group.members.map(row => row.entryId))) !== requestKey(group.projectId, expected)) return;
    this.binding.matrix.fail(capture, reason); this.terminal(group.members);
  }
  private terminal(members: readonly MatrixAcquisitionCandidate[]) {
    for (const row of this.currentMembers(members)) {
      const value = this.ledger.get(row.entryId);
      if (value?.attempt === row.attempt) value.stage = "terminal";
    }
  }
  private failOperation(operation: Operation | null, members: readonly MatrixAcquisitionCandidate[], error: unknown) {
    this.reason = reasonFor(error);
    if (operation) {
      if (operation.group) operation.group.failed = true;
      operation.binding.matrix.fail(operation.capture, this.reason);
    }
    this.terminal(members);
  }
  private enqueue(node: Node, members: readonly MatrixAcquisitionCandidate[]) {
    if (!members.length) return;
    for (const row of members) {
      const value = this.ledger.get(row.entryId);
      if (value?.attempt === row.attempt && value.stage !== "terminal") value.stage = "queued";
    }
    this.queue.unshift({ ...node, members: Object.freeze([...members]) });
  }
  private split(node: Node, members: readonly MatrixAcquisitionCandidate[]) {
    if (node.group) { node.group.failed = true; this.groups = this.groups.filter(group => group !== node.group); }
    if (members.length <= 1) { this.enqueue({ ...node, group: null }, members); return; }
    const middle = Math.ceil(members.length / 2);
    this.enqueue({ root: node.root, members: [], group: null }, members.slice(middle));
    this.enqueue({ root: node.root, members: [], group: null }, members.slice(0, middle));
  }
  private waveMatches(wave: BulkLeaseWave): WaveOwner | null {
    const owner = this.wave;
    if (!owner || !this.live(owner) || owner.key !== requestKey(wave.projectId, wave.request)
      || this.currentMembers(owner.members).length !== owner.members.length) return null;
    return owner;
  }
  private startConsumer(wave: BulkLeaseWave): Operation {
    const owner = this.waveMatches(wave);
    if (!owner) throw new Error("The bulk property wave is no longer current.");
    const capture = owner.binding.matrix.capture("consumer", owner.members.map(row => row.entryId));
    if (!capture || requestKey(capture.projectId, request(capture, owner.members.map(row => row.entryId))) !== owner.key) {
      throw new Error("The bulk property wave could not be captured.");
    }
    // Demand can commit while its acknowledgement is still in flight. READ
    // progress is independent of that mutation, and renewal cannot postpone it.
    owner.group.dueAt = Math.min(owner.group.dueAt, this.options.clock.now() + this.options.pollMs);
    this.wake();
    return { binding: owner.binding, generation: owner.generation, members: owner.members,
      capture, group: owner.group, root: owner.group.root };
  }
  private consumerResponse(wave: BulkLeaseWave, operation: Operation, response: unknown) {
    const owner = this.waveMatches(wave);
    if (!owner || !this.consumerCurrent(owner, operation)) return;
    const result = operation.binding.matrix.apply(operation.capture, response);
    this.consumeRetirements(result);
    if (result.envelopeRejected) { owner.group.failed = true; this.terminal(operation.members); }
    else {
      if (result.malformed.length) owner.group.failed = true;
      this.terminal(operation.members.filter(row => result.malformed.includes(row.entryId)));
      if (result.pending.length || result.deferred.length) owner.group.dueAt = this.options.clock.now();
    }
    this.wake();
  }
  private consumerError(wave: BulkLeaseWave, operation: Operation | undefined, error: unknown, kind: BulkLeaseOperation) {
    if (kind === "release") return;
    const owner = this.waveMatches(wave);
    if (!owner || (operation && !this.consumerCurrent(owner, operation))) return;
    const started = operation ?? this.startConsumer(wave);
    if (kind === "allocate") this.allocationBlock = { binding: owner.binding, projectId: wave.projectId,
      members: Object.freeze([...owner.binding.matrix.acquisitionCandidates()]) };
    this.reason = reasonFor(error);
    if (kind === "demand" && sourceConflict(error)) {
      this.groups = this.groups.filter(group => group !== owner.group);
      this.wave = null; this.lease.clear();
      const members = this.currentMembers(owner.members), root = owner.group.root;
      if (!root.refreshed) this.enqueue({ root, members: [], group: null, refreshFirst: true, refreshFrom: started }, members);
      else if (members.length > 1) this.split({ root, members, group: null }, members);
      else this.failOperation(started, members, error);
    } else {
      owner.group.failed = true;
      started.binding.matrix.fail(started.capture, this.reason);
      this.terminal(started.members);
      this.wave = null; this.lease.clear();
    }
    this.wake();
  }
  private consumerCurrent(owner: WaveOwner, operation: Operation): boolean {
    return this.live(operation) && operation.group === owner.group
      && this.currentMembers(operation.members).length === operation.members.length
      && requestKey(operation.capture.projectId, request(operation.capture, operation.members.map(row => row.entryId))) === owner.key;
  }
}
