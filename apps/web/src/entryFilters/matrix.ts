import type { Entry, Project } from "../api/types";
import type { InventoryVerificationFailure, VerifiedSourceFailure } from "../ligands/inventoryQualification";
import { sameVerifiedArtifactSource } from "../ligands/inventoryQualification";
import { mergeCompactPropertyCoverage, removeCompactPropertyCells,
  type CompactPropertyCoverage } from "../ligandProperties/coverage";
import { capturePropertyBasis, propertySourceIdentity, qualifyPropertyAggregate, samePropertySource,
  validPropertySource, type PropertyQualificationBasis } from "../ligandProperties/qualification";
import { propertySource } from "../ligandProperties/session";
import type { DescriptorRegistry, PropertySource } from "../ligandProperties/types";
import type { FilterCell, GuardedEntryFacts } from "./types";

export interface MatrixContext {
  readonly activeProjectId: string | null;
  readonly project: Pick<Project, "id" | "entries"> | undefined;
  readonly registry: DescriptorRegistry | undefined;
  readonly descriptorIds: readonly string[];
}
export interface MatrixCapture {
  readonly kind: "read" | "consumer";
  readonly projectId: string;
  readonly entries: readonly PropertySource[];
  readonly descriptorIds: readonly string[];
}
export interface MatrixApplyResult {
  readonly envelopeRejected: boolean;
  readonly accepted: readonly string[];
  readonly stale: readonly string[];
  readonly malformed: readonly string[];
  readonly retired: readonly string[];
  readonly deferred: readonly string[];
}
export interface MatrixSnapshot {
  readonly projectId: string | null;
  readonly revision: number;
  readonly acquisitionRevision: number;
  readonly pausedRows: number;
  readonly facts: ReadonlyMap<string, GuardedEntryFacts>;
}
interface RowBasis {
  readonly source: PropertySource | null;
  readonly originalArtifactId: string | null;
  readonly ineligibleKey: string;
  readonly reason: string | null;
}
interface Row {
  readonly entryId: string;
  readonly basis: RowBasis;
  readonly method: string;
  readonly epoch: object;
  failure: object;
  paused: boolean;
  coverage: CompactPropertyCoverage | null;
  readonly local: Map<string, Exclude<FilterCell, { state: "ready" }>>;
  fallback: "pending" | "unavailable";
  reason: string | null;
}
interface CapturedRow {
  readonly entryId: string;
  readonly epoch: object;
  readonly failure: object;
  readonly basis: PropertyQualificationBasis;
}
interface Authority {
  readonly visit: object;
  readonly connection: object;
  readonly work: object;
  readonly rows: readonly CapturedRow[];
}
const token = () => Object.freeze({});
const stoppedReason = "Update stopped";
const emptyResult = (envelopeRejected = false): MatrixApplyResult => ({ envelopeRejected,
  accepted: [], stale: [], malformed: [], retired: [], deferred: [] });

function methodKey(registry: DescriptorRegistry): string {
  return JSON.stringify([registry.implementation_version, registry.policy_version, registry.library_version,
    registry.definitions.map(item => [item.id, item.order, item.value_type, item.depends_on, item.unit, item.method,
      item.implementation_version, item.policy_version, item.library_version])]);
}
function rowBasis(entry: Entry): RowBasis {
  const proposed = propertySource(entry), source = validPropertySource(proposed) ? proposed : null;
  const captured = source ? { ...source, atom_ids: [...source.atom_ids] } : null;
  if (captured) { Object.freeze(captured.atom_ids); Object.freeze(captured); }
  return { source: captured, originalArtifactId: entry.original_artifact_id,
    ineligibleKey: JSON.stringify([entry.current_artifact_id, entry.original_artifact_id, entry.ligand_designation.status,
      entry.ligand_designation.instance_id, entry.ligand_designation.source_artifact_id,
      entry.ligand_designation.atom_ids.length]),
    reason: captured ? null : entry.ligand_designation.atom_ids.length > 16_384
      ? "Ligand exceeds the property source atom limit." : "Choose a resolved ligand to update properties." };
}
function sameBasis(left: RowBasis, right: RowBasis): boolean {
  return left.originalArtifactId === right.originalArtifactId && (left.source && right.source
    ? samePropertySource(left.source, right.source) : left.source === right.source && left.ineligibleKey === right.ineligibleKey);
}

/** Project-session scientific authority. No transport, predicate or viewer ownership. */
export class ProjectPropertyMatrix {
  private projectId: string | null;
  private visit = token();
  private connection = token();
  private work = token();
  private enabled = true;
  private readonly rows = new Map<string, Row>();
  private readonly captures = new WeakMap<MatrixCapture, Authority>();
  private readonly listeners = new Set<() => void>();
  private descriptors: readonly string[] = [];
  private method = "";
  private revision = 0;
  private acquisitionRevision = 0;
  private contextAvailable = false;
  private pendingNotification = false;
  private cached: MatrixSnapshot | null = null;

  constructor(private readonly readContext: () => MatrixContext,
    private readonly publishPhysicalFailure: (failure: VerifiedSourceFailure) => void) {
    this.projectId = readContext().activeProjectId;
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private changed(acquisition = false) {
    this.revision++;
    if (acquisition) this.acquisitionRevision++;
    this.cached = null; this.pendingNotification = true;
  }
  private flush() {
    if (!this.pendingNotification) return;
    this.pendingNotification = false;
    for (const listener of this.listeners) listener();
  }
  private enterProject(projectId: string | null): boolean {
    if (this.projectId === projectId) return false;
    this.projectId = projectId; this.visit = token(); this.work = token();
    this.rows.clear(); this.descriptors = []; this.method = "";
    this.changed(true); return true;
  }
  /** Call synchronously from actual workspace transitions, including batched A→B→A. */
  observeProjectTransition = (projectId: string | null) => {
    if (!this.enterProject(projectId)) return;
    this.refresh(); this.flush();
  };
  activate = () => {
    if (!this.enabled) { this.enabled = true; this.connection = token(); }
    this.reconcile();
  };
  deactivate = () => { this.enabled = false; this.connection = token(); this.work = token(); };

  private refresh(): MatrixContext {
    const context = this.readContext();
    if (context.activeProjectId !== this.projectId) this.enterProject(context.activeProjectId);
    const available = !!context.registry && !!context.project && context.project.id === this.projectId;
    if (available !== this.contextAvailable) { this.contextAvailable = available; this.changed(true); }
    if (!context.registry || !context.project || context.project.id !== this.projectId) return context;
    const method = methodKey(context.registry), requested = new Set(context.descriptorIds);
    const descriptors = [...context.registry.definitions].sort((a, b) => a.order - b.order)
      .filter(item => requested.has(item.id)).map(item => item.id);
    if (requested.size !== descriptors.length) throw new Error("Unknown matrix descriptor dependency.");
    if (method !== this.method || JSON.stringify(descriptors) !== JSON.stringify(this.descriptors)) {
      this.method = method; this.descriptors = Object.freeze(descriptors); this.changed(true);
    }
    const currentIds = new Set<string>();
    for (const entry of context.project.entries) {
      if (currentIds.has(entry.id)) throw new Error("Duplicate matrix entry identity.");
      currentIds.add(entry.id);
      const previous = this.rows.get(entry.id), basis = rowBasis(entry);
      if (previous && previous.method === method && sameBasis(previous.basis, basis)) continue;
      const sameSource = !!previous && sameBasis(previous.basis, basis);
      this.rows.set(entry.id, { entryId: entry.id, basis, method, epoch: token(), failure: token(),
        paused: sameSource ? previous.paused : false, coverage: null, local: new Map(),
        fallback: basis.source ? "pending" : "unavailable", reason: basis.reason });
      this.changed(true);
    }
    for (const id of this.rows.keys()) if (!currentIds.has(id)) { this.rows.delete(id); this.changed(true); }
    return context;
  }
  reconcile = () => { this.refresh(); this.flush(); };

  private facts(row: Row): GuardedEntryFacts {
    if (!row.basis.source) return Object.freeze({ state: "unavailable", reason: row.basis.reason! });
    if (!row.coverage) return row.paused || row.fallback === "unavailable"
      ? Object.freeze({ state: "unavailable", reason: row.paused ? stoppedReason : row.reason ?? "Properties unavailable." })
      : Object.freeze({ state: "pending", reason: row.reason ?? "Properties pending." });
    const cells = new Map<string, FilterCell>([...row.local].map(([id, cell]) => [id,
      row.paused && cell.state === "pending" ? Object.freeze({ state: "unavailable", reason: stoppedReason }) : cell]));
    for (const value of row.coverage.values) cells.set(value.descriptor_id, value.status === "ready"
      ? Object.freeze({ state: "ready", value: value.value! })
      : Object.freeze({ state: "unavailable", reason: value.reason! }));
    return Object.freeze({ state: "current", cells, modelStatus: row.coverage.cohort.model_status,
      containsFormallyChargedAtoms: row.coverage.cohort.contains_formally_charged_atoms,
      missing: row.paused ? "unavailable" : row.fallback, reason: row.paused ? stoppedReason : row.reason });
  }
  getSnapshot = (): MatrixSnapshot => {
    const context = this.refresh();
    if (!context.project || context.project.id !== this.projectId || !context.registry) {
      // No cached DTO or former method can qualify a view while its current basis is unknown.
      return this.unknownSnapshot();
    }
    if (!this.cached) this.cached = Object.freeze({ projectId: this.projectId, revision: this.revision,
      acquisitionRevision: this.acquisitionRevision, pausedRows: [...this.rows.values()].filter(row => row.paused).length,
      facts: new Map([...this.rows].map(([id, row]) => [id, this.facts(row)])) });
    return this.cached;
  };
  private unknown: MatrixSnapshot | null = null;
  private unknownSnapshot(): MatrixSnapshot {
    if (!this.unknown || this.unknown.projectId !== this.projectId || this.unknown.revision !== this.revision) {
      this.unknown = Object.freeze({ projectId: this.projectId, revision: this.revision,
        acquisitionRevision: this.acquisitionRevision, pausedRows: 0, facts: new Map<string, GuardedEntryFacts>() });
    }
    return this.unknown;
  }

  /** Admission remains a separate, measured policy; these are current eligible rows only. */
  acquisitionCandidates(): readonly { readonly entryId: string; readonly atomCount: number }[] {
    const context = this.refresh();
    if (!this.enabled || !context.project || context.project.id !== this.projectId || !context.registry || !this.descriptors.length) return [];
    return [...this.rows.values()].filter(row => row.basis.source && !row.paused).map(row => ({
      entryId: row.entryId, atomCount: row.basis.source!.atom_ids.length }));
  }
  capture(kind: MatrixCapture["kind"], entryIds: readonly string[]): MatrixCapture | null {
    const context = this.refresh(), registry = context.registry;
    if (!this.enabled || !context.project || context.project.id !== this.projectId || !registry || !this.projectId
      || !this.descriptors.length || !entryIds.length || entryIds.length > 200 || new Set(entryIds).size !== entryIds.length) return null;
    const rows: CapturedRow[] = [];
    let atoms = 0;
    for (const id of entryIds) {
      const row = this.rows.get(id);
      if (!row?.basis.source || row.paused) return null;
      atoms += row.basis.source.atom_ids.length;
      if (atoms > 65_536) return null;
      rows.push({ entryId: id, epoch: row.epoch, failure: row.failure,
        basis: capturePropertyBasis(this.projectId, row.basis.source, row.basis.originalArtifactId, this.descriptors, registry) });
    }
    const capture = Object.freeze({ kind, projectId: this.projectId,
      entries: Object.freeze(rows.map(row => row.basis.source)), descriptorIds: this.descriptors });
    this.captures.set(capture, { visit: this.visit, connection: this.connection, work: this.work, rows });
    return capture;
  }
  private current(authority: Authority, captured: CapturedRow): Row | null {
    const context = this.refresh(), row = this.rows.get(captured.entryId);
    return this.enabled && context.project?.id === this.projectId && !!context.registry
      && authority.visit === this.visit && authority.connection === this.connection && authority.work === this.work
      && row && !row.paused && row.epoch === captured.epoch && row.failure === captured.failure ? row : null;
  }
  /** Canonical retirement remains effective even while acquisition is stopped. */
  invalidateSource = (failure: InventoryVerificationFailure) => {
    this.refresh();
    for (const row of this.rows.values()) {
      if (!row.basis.source || !sameVerifiedArtifactSource(propertySourceIdentity({ projectId: this.projectId!,
        source: row.basis.source, originalArtifactId: row.basis.originalArtifactId }), failure.source)) continue;
      row.failure = failure.token; row.coverage = null; row.local.clear();
      row.fallback = "unavailable"; row.reason = failure.reason;
      this.changed(true);
    }
    this.flush();
  };

  apply(capture: MatrixCapture, response: unknown): MatrixApplyResult {
    const authority = this.captures.get(capture);
    if (!authority) return emptyResult(true);
    this.captures.delete(capture);
    const qualified = qualifyPropertyAggregate(response, authority.rows.map(row => row.basis));
    if (!qualified.ok) { this.failRows(authority, "Property response could not be qualified."); return emptyResult(true); }
    const accepted: string[] = [], stale: string[] = [], malformed: string[] = [], retired: string[] = [], deferred: string[] = [];
    // Publish every current physical fact before accepting any independently healthy row.
    qualified.rows.forEach((result, index) => {
      const captured = authority.rows[index];
      if (result.ok && result.physicalFailure && this.current(authority, captured)) {
        const row = this.current(authority, captured)!;
        try { this.publishPhysicalFailure(result.physicalFailure); }
        finally {
          // The canonical bridge normally supplies its token synchronously. A
          // missing acknowledgement cannot leave this owner's known-bad cells live.
          if (this.current(authority, captured) === row) this.invalidateSource({ ...result.physicalFailure, token: token() });
        }
        retired.push(captured.entryId);
      }
    });
    qualified.rows.forEach((result, index) => {
      const captured = authority.rows[index], row = this.current(authority, captured);
      if (!row || (result.ok && result.physicalFailure)) { stale.push(captured.entryId); return; }
      if (!result.ok) { malformed.push(captured.entryId); this.failRow(row, captured, "Property response could not be qualified."); return; }
      const current = result.current;
      if (current.read_constraint) {
        deferred.push(captured.entryId);
        this.failRow(row, captured, "Source verification requires a smaller batch.", "pending");
        return;
      }
      if (capture.kind === "consumer") {
        // A consumer can report readiness but cannot create cells or recover failures.
        row.reason = "Verifying current properties…";
        this.changed(); accepted.push(captured.entryId); return;
      }
      if (current.report && (current.status === "ready" || current.status === "pending")) {
        const merged = mergeCompactPropertyCoverage(row.coverage, current.report, captured.basis.registry);
        if (!merged.ok) { malformed.push(captured.entryId); this.failRow(row, captured, "Property coverage could not be qualified."); return; }
        if (!merged.reusedCohort) row.local.clear();
        row.coverage = merged.coverage;
        const covered = new Set(row.coverage.values.map(value => value.descriptor_id));
        for (const id of covered) row.local.delete(id);
        for (const id of captured.basis.descriptorIds) if (!covered.has(id)) {
          row.local.set(id, { state: "pending", reason: "Properties pending." });
        }
        row.fallback = "pending"; row.reason = current.status === "pending" ? "Properties pending." : null;
      } else if (current.status === "pending") {
        this.failRow(row, captured, "Properties pending.", "pending");
      } else {
        row.coverage = removeCompactPropertyCells(row.coverage, captured.basis.descriptorIds);
        for (const id of captured.basis.descriptorIds) row.local.set(id, { state: "unavailable",
          reason: current.reason ?? "Required properties unavailable." });
        row.fallback = "unavailable"; row.reason = current.reason ?? "Required properties unavailable.";
      }
      accepted.push(captured.entryId); this.changed();
    });
    this.flush();
    return Object.freeze({ envelopeRejected: false, accepted: Object.freeze(accepted), stale: Object.freeze(stale),
      malformed: Object.freeze(malformed), retired: Object.freeze(retired), deferred: Object.freeze(deferred) });
  }
  private failRow(row: Row, captured: CapturedRow, reason: string, state: "pending" | "unavailable" = "unavailable") {
    const covered = new Set(row.coverage?.values.map(value => value.descriptor_id));
    for (const id of captured.basis.descriptorIds) if (!covered.has(id)) row.local.set(id, { state, reason });
    row.fallback = state; row.reason = reason; this.changed();
  }
  private failRows(authority: Authority, reason: string) {
    for (const captured of authority.rows) {
      const row = this.current(authority, captured);
      if (row) this.failRow(row, captured, reason);
    }
    this.flush();
  }
  fail(capture: MatrixCapture, reason: string) {
    const authority = this.captures.get(capture);
    if (!authority) return;
    this.captures.delete(capture); this.failRows(authority, reason);
  }
  stop = () => {
    this.refresh(); this.work = token();
    for (const row of this.rows.values()) row.paused = true;
    this.changed(true); this.flush();
  };
  retry = () => {
    this.refresh(); this.work = token();
    for (const row of this.rows.values()) {
      row.paused = false; row.local.clear(); row.fallback = row.basis.source ? "pending" : "unavailable";
      row.reason = row.basis.reason;
    }
    this.changed(true); this.flush();
  };
}
