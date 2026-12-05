/* eslint-disable react-refresh/only-export-components -- Imperative development harness, not an application refresh boundary. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { apiRequest } from "../api/client";
import type { Project } from "../api/types";
import { ProjectPropertyAcquisition } from "../entryFilters/acquisition";
import type { BulkLeaseClock, BulkLeaseOperation, BulkLeaseState } from "../entryFilters/bulkLease";
import type { ProjectPropertyMatrix } from "../entryFilters/matrix";
import { useProjectPropertyMatrix } from "../entryFilters/useProjectPropertyMatrix";
import { getLigandInventoryOwner, type LigandInventoryOwner } from "../ligands/inventoryQualification";
import { ligandPropertyApi } from "../ligandProperties/api";
import { PROPERTY_REGISTRY_KEY } from "../ligandProperties/context";
import type { DescriptorRegistry, LigandPropertyApi } from "../ligandProperties/types";
import { useWorkspaceStore } from "../store/workspace";
import { readHarnessCell } from "./entryFilterHarnessReadout";

export interface ExperimentalEntryFilterPolicy {
  readonly maxEntries: number;
  readonly maxAtoms: number;
  readonly pollMs: number;
  readonly releaseRetryMs: number;
  /** A bounded test wait, never evidence that a server lease expired. */
  readonly disposeTimeoutMs: number;
}
export interface EntryFilterHarnessOptions {
  readonly experimental: ExperimentalEntryFilterPolicy;
  readonly descriptorIds: readonly string[];
  readonly selectedIds?: readonly string[];
}
/** Explicit unit-test entry only. The native installer always uses public transport. */
export interface EntryFilterHarnessTestPorts {
  readonly client?: QueryClient;
  readonly properties: LigandPropertyApi;
  readonly getProject: (projectId: string, signal: AbortSignal) => Promise<Project>;
  readonly clock?: BulkLeaseClock;
}
export interface ProjectPublicationTicket {
  readonly projectId: string;
  readonly signal: AbortSignal;
}
export interface ProjectPublication {
  readonly status: "published" | "retained_newer" | "retained_equal";
  readonly projectId: string;
  readonly incomingRevision: number;
  readonly canonicalRevision: number;
}
/** One bounded attempt diagnostic, never proof of DTO origin or scientific qualification. */
export interface ProjectPublicationAttempt {
  readonly outcome: ProjectPublication["status"] | "retired" | "rejected" | "failed";
  readonly suppliedProjectId: string | null;
  readonly suppliedRevision: number | null;
  readonly capturedProjectId: string | null;
  readonly canonicalRevision: number | null;
  readonly reason: "unknown_or_consumed_ticket" | "retired_authority" | "invalid_project" | "invalid_cache" | "publication_failed" | null;
}
export interface HarnessRetirement {
  readonly status: "confirmed" | "uncertain" | "incomplete";
  readonly state: BulkLeaseState;
  readonly mutation: BulkLeaseOperation | null;
  readonly consumerId: string | null;
  readonly sequence: number | null;
  readonly retained: boolean;
  readonly reason: string | null;
}
export interface EntryFilterHarnessInspection {
  readonly phase: string;
  readonly projectId: string | null;
  readonly canonicalRevision: number | null;
  readonly publicationSerial: number;
  readonly lastPublicationAttempt: ProjectPublicationAttempt | null;
  readonly experimental: ExperimentalEntryFilterPolicy;
  readonly presenterGeneration: number;
  readonly matrixRevision: number | null;
  readonly rows: number;
  readonly active: boolean;
  readonly reading: boolean;
  readonly unsettledRows: number;
  readonly acquisitionReason: string | null;
  readonly lease: { readonly state: BulkLeaseState; readonly mutation: BulkLeaseOperation | null;
    readonly consumerId: string | null; readonly sequence: number | null; readonly waveEntries: number };
  readonly selected: readonly { readonly entryId: string; readonly state: string; readonly reason: string | null;
    readonly values: readonly { readonly descriptorId: string; readonly state: string; readonly value: number | null }[] }[];
}
export interface EntryFilterAcquisitionHarness {
  openProject(projectId: string): Promise<ProjectPublication>;
  captureVisit(): ProjectPublicationTicket;
  publishProject(ticket: ProjectPublicationTicket, actualProject: Project): ProjectPublication;
  setDependencies(descriptorIds: readonly string[]): void;
  activate(): void;
  deactivate(): void;
  stop(): void;
  retry(): void;
  remountPresenter(): void;
  inspect(selectedIds?: readonly string[]): EntryFilterHarnessInspection;
  dispose(): Promise<HarnessRetirement>;
}
interface PublicationAuthority {
  readonly client: QueryClient;
  readonly visit: object;
  readonly abort: AbortController;
  readonly serial: number;
  readonly data: Project | undefined;
  readonly releaseExternal: () => void;
}
interface HarnessView {
  readonly descriptorIds: readonly string[];
  readonly presenterGeneration: number;
  readonly phase: string;
}
const token = () => Object.freeze({});
// Output bound for this diagnostic page, unrelated to chemistry or API admission limits.
const MAX_SELECTED_OBSERVATIONS = 16;
const browserClock: BulkLeaseClock = { now: () => Date.now(),
  setTimeout: (callback, delay) => globalThis.setTimeout(callback, delay),
  clearTimeout: handle => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>) };
const actualPorts: EntryFilterHarnessTestPorts = { properties: ligandPropertyApi,
  getProject: (projectId, signal) => apiRequest<Project>(`/api/v1/projects/${encodeURIComponent(projectId)}`, { signal }) };
const aborted = () => new DOMException("Project publication belongs to a retired visit or binding.", "AbortError");
// Oversized IDs are omitted from diagnostics, without imposing a project/API limit.
const diagnosticId = (value: unknown): string | null => typeof value === "string" && value.length > 0 && value.length <= 256 ? value : null;
const diagnosticRevision = (value: unknown): number | null => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
function validateProject(project: Project, projectId: string) {
  if (!project || project.id !== projectId || !Number.isSafeInteger(project.revision) || project.revision < 0) {
    throw new TypeError("Public project identity or integer revision differs from its captured request.");
  }
}
function selected(ids: readonly string[]): readonly string[] {
  if (ids.length > MAX_SELECTED_OBSERVATIONS) throw new Error("Select at most 16 entries for compact harness observations.");
  return Object.freeze([...new Set(ids)]);
}

class HarnessRuntime {
  readonly client: QueryClient;
  readonly inventory: LigandInventoryOwner;
  readonly controller: ProjectPropertyAcquisition;
  readonly facade: EntryFilterAcquisitionHarness;
  readonly policy: ExperimentalEntryFilterPolicy;
  readonly selectedIds: readonly string[];
  private readonly clock: BulkLeaseClock;
  private readonly ports: EntryFilterHarnessTestPorts;
  private readonly previousProjectId = useWorkspaceStore.getState().activeProjectId;
  private readonly listeners = new Set<() => void>();
  private readonly tickets = new WeakMap<ProjectPublicationTicket, PublicationAuthority>();
  private readonly requests = new Set<AbortController>();
  private readonly registryAbort = new AbortController();
  private readonly releaseWorkspace: () => void;
  private publicationVisit = token();
  private publicationSerial = 0;
  private lastPublicationAttempt: ProjectPublicationAttempt | null = null;
  private view: HarnessView;
  private root: Root | null = null;
  private renderFailure: Error | null = null;
  private matrix: ProjectPropertyMatrix | null = null;
  private alive = true;
  private ready = false;
  private active = true;
  private settingWorkspace = false;
  private ownedProjectId: string | null = null;
  private restoreWorkspace = false;
  private retirement: Promise<HarnessRetirement> | null = null;
  private confirmed: HarnessRetirement | null = null;

  constructor(options: EntryFilterHarnessOptions, ports: EntryFilterHarnessTestPorts) {
    this.ports = Object.freeze({ ...ports, properties: Object.freeze({ ...ports.properties }) });
    this.policy = Object.freeze({ ...options.experimental });
    for (const name of ["maxEntries", "maxAtoms", "pollMs", "releaseRetryMs", "disposeTimeoutMs"] as const) {
      const value = this.policy[name];
      if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`Experimental ${name} must be a positive safe integer.`);
    }
    if (this.policy.maxEntries > 200 || this.policy.maxAtoms > 65_536) throw new Error("Experimental caps exceed existing property request bounds.");
    this.selectedIds = selected(options.selectedIds ?? []);
    this.view = Object.freeze({ descriptorIds: Object.freeze([...new Set(options.descriptorIds)].sort()), presenterGeneration: 0, phase: "mounting" });
    this.client = ports.client ?? new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    this.clock = ports.clock ?? browserClock;
    // This subscription precedes registry/project GETs and controller activation.
    this.releaseWorkspace = useWorkspaceStore.subscribe((next, previous) => {
      if (next.activeProjectId === previous.activeProjectId) return;
      this.publicationVisit = token();
      if (!this.settingWorkspace) this.restoreWorkspace = false;
      for (const request of this.requests) request.abort();
      this.requests.clear();
    });
    this.inventory = getLigandInventoryOwner(this.client);
    this.controller = new ProjectPropertyAcquisition({ api: this.ports.properties, clock: this.clock,
      pollMs: this.policy.pollMs, releaseRetryMs: this.policy.releaseRetryMs,
      admit: candidates => {
        const ids: string[] = []; let atoms = 0;
        for (const row of candidates) {
          if (ids.length >= this.policy.maxEntries || atoms + row.atomCount > this.policy.maxAtoms) break;
          ids.push(row.entryId); atoms += row.atomCount;
        }
        return ids;
      } });
    const facade: EntryFilterAcquisitionHarness = { openProject: projectId => this.openProject(projectId), captureVisit: () => this.capture(),
      publishProject: (ticket, project) => this.publishProject(ticket, project), setDependencies: ids => this.setDependencies(ids),
      activate: () => { this.requireLive(); this.active = true; if (this.ready) this.controller.activate(); },
      deactivate: () => { this.requireLive(); this.active = false; this.controller.deactivate(); },
      stop: () => { this.requireLive(); this.controller.stop(); }, retry: () => { this.requireLive(); this.controller.retry(); },
      remountPresenter: () => { this.requireLive(); this.publishView({ presenterGeneration: this.view.presenterGeneration + 1 }); },
      inspect: ids => this.inspect(ids), dispose: () => this.dispose() };
    this.facade = Object.freeze(facade);
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getView = () => this.view;
  private publishView(change: Partial<HarnessView>) {
    this.view = Object.freeze({ ...this.view, ...change }); for (const listener of this.listeners) listener();
  }
  private requireLive() { if (!this.alive) throw aborted(); }
  attach(matrix: ProjectPropertyMatrix) {
    if (!this.alive) return;
    this.matrix = matrix;
    this.controller.bind({ matrix, refreshProject: this.refreshProject });
    if (this.ready && this.active) this.controller.activate();
  }
  async mount(target: HTMLElement) {
    this.root = createRoot(target, { onUncaughtError: error => {
      this.renderFailure = error instanceof Error ? error : new Error("Entry filter probe rendering failed.", { cause: error });
      void this.dispose();
    } });
    flushSync(() => { this.root!.render(<QueryClientProvider client={this.client}><HarnessBridge runtime={this} /></QueryClientProvider>); });
    if (this.renderFailure) throw this.renderFailure;
    const registry = await this.ports.properties.registry(this.registryAbort.signal);
    this.requireLive();
    if (this.view.descriptorIds.some(id => !registry.definitions.some(definition => definition.id === id))) throw new Error("Choose installed descriptor IDs.");
    this.client.setQueryData(PROPERTY_REGISTRY_KEY, () => {
      this.requireLive(); if (this.registryAbort.signal.aborted) throw aborted(); return registry;
    });
    this.setDependencies(this.view.descriptorIds);
    this.ready = true; this.publishView({ phase: "mounted" });
    if (this.active) this.controller.activate();
  }
  private capture(external?: AbortSignal): ProjectPublicationTicket {
    this.requireLive();
    const projectId = useWorkspaceStore.getState().activeProjectId;
    if (!projectId) throw new DOMException("Open a project before capturing a publication.", "InvalidStateError");
    const abort = new AbortController(), cancel = () => abort.abort();
    external?.addEventListener("abort", cancel, { once: true });
    if (external?.aborted) abort.abort();
    const ticket = Object.freeze({ projectId, signal: abort.signal });
    this.tickets.set(ticket, { client: this.client, visit: this.publicationVisit, abort,
      serial: this.publicationSerial, data: this.client.getQueryData<Project>(["project", projectId]),
      releaseExternal: () => external?.removeEventListener("abort", cancel) });
    this.requests.add(abort); return ticket;
  }
  private authority(ticket: ProjectPublicationTicket): PublicationAuthority {
    const authority = this.tickets.get(ticket);
    if (!authority || !this.alive || authority.client !== this.client || authority.abort.signal.aborted
      || authority.visit !== this.publicationVisit || useWorkspaceStore.getState().activeProjectId !== ticket.projectId) throw aborted();
    return authority;
  }
  private finish(ticket: ProjectPublicationTicket) {
    const authority = this.tickets.get(ticket);
    if (authority) { authority.releaseExternal(); this.requests.delete(authority.abort); this.tickets.delete(ticket); }
  }
  private publishProject(ticket: ProjectPublicationTicket, project: Project): ProjectPublication {
    const known = this.tickets.get(ticket);
    // Copy only checked scalars. Full actual response bodies belong to external test evidence.
    const suppliedProjectId = diagnosticId(project?.id), suppliedRevision = diagnosticRevision(project?.revision);
    const capturedProjectId = known ? diagnosticId(ticket.projectId) : null;
    let outcome: ProjectPublicationAttempt["outcome"] = "rejected";
    let reason: ProjectPublicationAttempt["reason"] = "unknown_or_consumed_ticket";
    try {
      if (!known) throw aborted();
      outcome = "retired"; reason = "retired_authority";
      const authority = this.authority(ticket);
      outcome = "rejected"; reason = "invalid_project";
      validateProject(project, ticket.projectId);
      let status: ProjectPublication["status"] = "published";
      outcome = "failed"; reason = "publication_failed";
      const canonical = this.client.setQueryData<Project>(["project", ticket.projectId], current => {
        outcome = "retired"; reason = "retired_authority";
        this.authority(ticket); // Same one-use ticket remains valid through this internal guard.
        outcome = "rejected"; reason = "invalid_cache";
        if (current) {
          validateProject(current, ticket.projectId);
        }
        outcome = "failed"; reason = "publication_failed";
        if (current) {
          if (current.revision > project.revision) { status = "retained_newer"; return current; }
          if (current.revision === project.revision && (authority.serial !== this.publicationSerial || current !== authority.data)) {
            status = "retained_equal"; return current;
          }
        }
        const owned = structuredClone(project);
        this.publicationSerial++; return owned;
      });
      if (!canonical) throw new Error("Canonical project publication was not retained.");
      this.lastPublicationAttempt = Object.freeze({ outcome: status, suppliedProjectId, suppliedRevision, capturedProjectId,
        canonicalRevision: diagnosticRevision(canonical.revision), reason: null });
      return Object.freeze({ status, projectId: ticket.projectId, incomingRevision: project.revision, canonicalRevision: canonical.revision });
    } catch (error) {
      this.lastPublicationAttempt = Object.freeze({ outcome, suppliedProjectId, suppliedRevision, capturedProjectId,
        canonicalRevision: null, reason });
      throw error;
    } finally { this.finish(ticket); }
  }
  private async fetchProject(ticket: ProjectPublicationTicket): Promise<ProjectPublication> {
    let project: Project;
    try { project = await this.ports.getProject(ticket.projectId, ticket.signal); }
    catch (error) { this.finish(ticket); throw error; }
    return this.publishProject(ticket, project);
  }
  private async openProject(projectId: string): Promise<ProjectPublication> {
    this.requireLive();
    if (typeof projectId !== "string" || !projectId) throw new TypeError("Choose a nonempty project ID.");
    this.settingWorkspace = true;
    try { useWorkspaceStore.getState().setActiveProjectId(projectId); }
    finally { this.settingWorkspace = false; }
    this.ownedProjectId = projectId; this.restoreWorkspace = true;
    return this.fetchProject(this.capture());
  }
  private refreshProject = async (projectId: string, signal: AbortSignal): Promise<void> => {
    if (useWorkspaceStore.getState().activeProjectId !== projectId) throw aborted();
    await this.fetchProject(this.capture(signal));
  };
  private setDependencies(ids: readonly string[]) {
    this.requireLive();
    const registry = this.client.getQueryData<DescriptorRegistry>(PROPERTY_REGISTRY_KEY);
    if (!registry || ids.some(id => !registry.definitions.some(definition => definition.id === id))) throw new Error("Choose installed descriptor IDs.");
    const descriptorIds = Object.freeze([...new Set(ids)].sort());
    if (JSON.stringify(descriptorIds) !== JSON.stringify(this.view.descriptorIds)) this.publishView({ descriptorIds });
  }
  inspect(ids: readonly string[] = []): EntryFilterHarnessInspection {
    const chosen = selected(ids), projectId = useWorkspaceStore.getState().activeProjectId;
    const project = projectId ? this.client.getQueryData<Project>(["project", projectId]) : undefined;
    const matrix = this.matrix?.getSnapshot(), acquisition = this.controller.getSnapshot(), lease = acquisition.lease;
    return { phase: this.view.phase, projectId, canonicalRevision: project?.revision ?? null, publicationSerial: this.publicationSerial,
      lastPublicationAttempt: this.lastPublicationAttempt,
      experimental: this.policy, presenterGeneration: this.view.presenterGeneration, matrixRevision: matrix?.revision ?? null,
      rows: matrix?.facts.size ?? 0, active: acquisition.active, reading: acquisition.reading, unsettledRows: acquisition.unsettledRows, acquisitionReason: acquisition.reason,
      lease: { state: lease.state, mutation: lease.mutation, consumerId: lease.lease?.consumerId ?? null,
        sequence: lease.lease?.sequence ?? null, waveEntries: lease.wave?.request.entries.length ?? 0 },
      selected: chosen.map(entryId => {
        const facts = matrix?.facts.get(entryId);
        return { entryId, state: facts?.state ?? "unknown", reason: facts && "reason" in facts ? facts.reason : null,
          values: this.view.descriptorIds.map(descriptorId => readHarnessCell(facts, descriptorId)) };
      }) };
  }
  private async waitForRetirement(): Promise<HarnessRetirement> {
    return new Promise(resolve => {
      let release = () => {}, timer: unknown = null, settled = false;
      const finish = (status: HarnessRetirement["status"]) => {
        if (settled) return; settled = true;
        release(); if (timer !== null) this.clock.clearTimeout(timer);
        const state = this.controller.getSnapshot().lease;
        resolve({ status, state: state.state, mutation: state.mutation, consumerId: state.lease?.consumerId ?? null,
          sequence: state.lease?.sequence ?? null, retained: status !== "confirmed", reason: state.reason });
      };
      const check = () => {
        const state = this.controller.getSnapshot().lease;
        if (state.state === "idle" && state.lease === null && state.mutation === null) finish("confirmed");
        else if (state.state === "allocation_uncertain" && state.mutation === null) finish("uncertain");
      };
      release = this.controller.subscribe(check);
      timer = this.clock.setTimeout(() => {
        const state = this.controller.getSnapshot().lease;
        finish(state.state === "allocation_uncertain" || state.state === "release_uncertain" ? "uncertain" : "incomplete");
      }, this.policy.disposeTimeoutMs);
      check();
    });
  }
  async dispose(): Promise<HarnessRetirement> {
    if (this.confirmed) return this.confirmed;
    if (this.retirement) return this.retirement;
    if (this.alive) {
      this.alive = false; this.publicationVisit = token(); this.registryAbort.abort();
      for (const request of this.requests) request.abort(); this.requests.clear();
      this.controller.bind(null); this.controller.deactivate(); this.publishView({ phase: "retiring" });
    }
    this.retirement = this.waitForRetirement().then(result => {
      if (result.status === "confirmed") {
        this.root?.unmount(); this.root = null; this.matrix = null;
        this.client.clear(); this.inventory.deactivate(); this.releaseWorkspace();
        if (this.restoreWorkspace && useWorkspaceStore.getState().activeProjectId === this.ownedProjectId) {
          useWorkspaceStore.getState().setActiveProjectId(this.previousProjectId);
        }
        this.confirmed = result;
      }
      this.publishView({ phase: result.status }); this.retirement = null;
      return result;
    });
    return this.retirement;
  }
}

function HarnessBridge({ runtime }: { runtime: HarnessRuntime }) {
  const view = useSyncExternalStore(runtime.subscribe, runtime.getView);
  const bridge = useProjectPropertyMatrix(view.descriptorIds, runtime.inventory);
  useSyncExternalStore(runtime.controller.subscribe, runtime.controller.getSnapshot);
  useLayoutEffect(() => { runtime.attach(bridge.matrix); }, [runtime, bridge.matrix]);
  return <HarnessPresenter key={view.presenterGeneration} runtime={runtime} />;
}
function HarnessPresenter({ runtime }: { runtime: HarnessRuntime }) {
  const snapshot = runtime.inspect(runtime.selectedIds);
  return <section aria-label="Experimental entry property acquisition">
    <p>Experimental admission: {snapshot.experimental.maxEntries} entries / {snapshot.experimental.maxAtoms} atoms;
      poll {snapshot.experimental.pollMs} ms; release retry {snapshot.experimental.releaseRetryMs} ms;
      retirement wait {snapshot.experimental.disposeTimeoutMs} ms (test wait only).</p>
    <p role="status">{snapshot.phase}; project {snapshot.projectId ?? "none"}; rows {snapshot.rows}; unsettled {snapshot.unsettledRows}; lease {snapshot.lease.state}</p>
    {snapshot.selected.map(row => <p key={row.entryId} data-entry-id={row.entryId}>{row.entryId}: {row.state};
      {row.values.map(value => <span key={value.descriptorId}> {value.descriptorId}: {value.value ?? value.state}</span>)}</p>)}
  </section>;
}

export class EntryFilterHarnessMountError extends Error {
  constructor(readonly original: unknown, readonly retirement: HarnessRetirement, readonly retained: EntryFilterAcquisitionHarness | null) {
    super("Entry property harness mount failed; its bounded retirement result is retained."); this.name = "EntryFilterHarnessMountError";
  }
}
export async function mountEntryFilterAcquisitionHarness(target: HTMLElement, options: EntryFilterHarnessOptions,
  testPorts: EntryFilterHarnessTestPorts = actualPorts): Promise<EntryFilterAcquisitionHarness> {
  if (!import.meta.env.DEV) throw new Error("Entry property acquisition harness is development-only.");
  const runtime = new HarnessRuntime(options, testPorts);
  try { await runtime.mount(target); return runtime.facade; }
  catch (error) {
    const result = await runtime.dispose();
    throw new EntryFilterHarnessMountError(error, result, result.retained ? runtime.facade : null);
  }
}
declare global {
  interface Window {
    entryFilterAcquisitionTest?: {
      readonly current: EntryFilterAcquisitionHarness | null;
      mount(targetId: string, options: EntryFilterHarnessOptions): Promise<void>;
    };
  }
}
export function installEntryFilterAcquisitionHarness(): void {
  if (!import.meta.env.DEV) throw new Error("Entry property acquisition harness is development-only.");
  let current: EntryFilterAcquisitionHarness | null = null, mounting = false;
  window.entryFilterAcquisitionTest = {
    get current() { return current; },
    async mount(targetId, options) {
      if (current?.inspect().phase === "confirmed") current = null;
      if (mounting || current) throw new Error("Retire the existing harness before creating another binding.");
      const target = document.getElementById(targetId);
      if (!target) throw new Error("Harness target does not exist.");
      mounting = true;
      try { current = await mountEntryFilterAcquisitionHarness(target, options); }
      catch (error) { if (error instanceof EntryFilterHarnessMountError) current = error.retained; throw error; }
      finally { mounting = false; }
    },
  };
}
