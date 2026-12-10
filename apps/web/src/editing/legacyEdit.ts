import type { LigandEditResult, MolecularWarning, Project, ProteinEditResult } from "../api/types";
import { legacyEditScope, legacyJournalEncodedBytes, LEGACY_EDIT_MAX_BYTES, LEGACY_EDIT_MAX_RECORDS,
  parseLegacyEditCapture, parseLegacyEditIntent, type LegacyEditCapture, type LegacyEditIntent,
  type LegacyEditJournal, type LegacyEditJournalEnvelope, type LegacyEditJournalRead,
  type LegacyEditJournalRecord, type LegacyJournalUncertainty, type LegacyPersistedReview } from "./legacyEditJournal";
export type { LegacyEditCapture, LegacyEditIntent, LegacyEditJournal, LegacyEditJournalRecord, LegacyPersistedReview } from "./legacyEditJournal";

export interface LegacyEditContext { project: Project; contextKey: string }
/** This opaque object is provided only to the combined dispatch barrier. */
export type LegacyEditReservation = Readonly<object>;
export interface LegacyEditPorts {
  readContext: (projectId: string) => LegacyEditContext | null;
  isCurrent: (ticket: object, projectId: string) => boolean;
  assertWritable: (projectId: string, reservation?: LegacyEditReservation) => void;
  send: (capture: Readonly<LegacyEditCapture>) => Promise<unknown>;
  acceptResult: (capture: Readonly<LegacyEditCapture>, result: LigandEditResult | ProteinEditResult) => boolean;
  refreshContext: (projectId: string) => Promise<LegacyEditContext>;
}
export interface LegacyRecoveryReview {
  owner: string; contextKey: string; current: LegacyPersistedReview;
}
export interface LegacyEditSnapshot {
  records: readonly LegacyEditJournalRecord[];
  pending: boolean; blocked: boolean; canReview: boolean;
  recovery: { kind: LegacyEditJournalRead["kind"]; uncertainty: LegacyJournalUncertainty | null };
  review: LegacyRecoveryReview | null; error: string | null;
  feedback: { recordId: string; result: LigandEditResult | ProteinEditResult } | null;
}
export type LegacyEditOutcome =
  | { status: "refused"; dispatched: false; message: string; recoveryRetained: boolean }
  | { status: "not-sent"; dispatched: false; recordId: string; message: string }
  | { status: "unknown"; dispatched: true; recordId: string; message: string }
  | { status: "confirmed"; dispatched: true; recordId: string; result: LigandEditResult | ProteinEditResult;
      canonicalAccepted: boolean; presentationCurrent: boolean; recoveryRetained: boolean };
interface LiveEdit { reservation: LegacyEditReservation; id: string | null; dispatched: boolean; ticket: object }
interface ReviewBinding { ticket: object; review: LegacyRecoveryReview }
const message = (error: unknown): string => error instanceof Error ? error.message : "Legacy edit status could not be confirmed.";
const key = (value: unknown): string => JSON.stringify(value);
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

/** New admission uses current API bounds; recovery keeps earlier closed intent verbatim. */
export function parseNewLegacyEditIntent(value: unknown): LegacyEditIntent | null {
  const intent = parseLegacyEditIntent(value); if (!intent) return null;
  const edit = intent.edit;
  if (Object.values(edit).some(value => Array.isArray(value)
    && (!value.length || new Set(value as number[]).size !== value.length))) return null;
  if (intent.family === "ligand" && intent.edit.operation === "coordinates.cleanup"
    && (intent.edit.max_iterations < 1 || intent.edit.max_iterations > 10_000)) return null;
  if (intent.family === "protein") {
    if (intent.edit.operation === "protein.hydrogen.add" && (intent.edit.ph < 0 || intent.edit.ph > 14)) return null;
    if (intent.edit.operation === "protein.residue.renumber" && intent.edit.step === 0) return null;
  }
  return intent;
}

export function captureLegacyEdit(project: Project, entryId: string, value: LegacyEditIntent): Readonly<LegacyEditCapture> {
  const intent = parseNewLegacyEditIntent(value);
  const entry = project.entries.find(entry => entry.id === entryId);
  if (!intent) throw new Error("This operation does not use legacy edit dispatch or its parameters are invalid.");
  if (!entry?.current_artifact_id) throw new Error("The current target structure is unavailable.");
  if (entry.locked) throw new Error("Unlock the target before editing it.");
  const capture = parseLegacyEditCapture({ projectId: project.id, entryId, artifactId: entry.current_artifact_id,
    expectedRevision: project.revision, targetLabel: `${entry.name} (${entry.id})`, intent, scope: legacyEditScope(intent) });
  if (!capture) throw new Error("The legacy edit target or parameters are invalid.");
  return freeze(capture);
}

function projectKey(context: LegacyEditContext): string {
  const project = context.project;
  return key({ contextKey: context.contextKey, projectId: project.id, revision: project.revision,
    checkpointRevision: project.checkpoint_revision, history: project.history,
    entries: project.entries.map(entry => ({ entryId: entry.id, artifactId: entry.current_artifact_id, locked: entry.locked, atomIds: entry.atom_ids })) });
}
function warning(value: unknown): value is MolecularWarning {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return typeof row.code === "string" && typeof row.message === "string" && typeof row.operation === "string"
    && typeof row.severity === "string" && ["info", "warning", "error"].includes(row.severity) && (row.field === null || typeof row.field === "string") && typeof row.blocking === "boolean";
}
function validateResult(capture: LegacyEditCapture, value: unknown): LigandEditResult | ProteinEditResult {
  if (!value || typeof value !== "object") throw new Error("The legacy edit reply is missing.");
  const row = value as Record<string, unknown>;
  const project = row.project as Project | undefined;
  const report = row.report as Record<string, unknown> | undefined;
  if (!project || project.schema_version !== 3 || project.id !== capture.projectId
    || !Number.isSafeInteger(project.revision) || project.revision <= capture.expectedRevision
    || !Array.isArray(project.entries) || !project.history || !Number.isSafeInteger(project.checkpoint_revision)
    || !Array.isArray(row.warnings) || !row.warnings.every(warning)
    || !report || report.operation !== capture.intent.edit.operation) throw new Error("The legacy edit reply does not confirm the captured project and operation.");
  const optionalText = (value: unknown) => value === null || typeof value === "string";
  const count = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0;
  if (typeof project.name !== "string" || !optionalText(project.description)
    || typeof project.created_at !== "string" || typeof project.modified_at !== "string"
    || typeof project.has_uncheckpointed_changes !== "boolean"
    || !["groups", "saved_selections", "measurements", "scenes", "structure_patches", "topology_patches"]
      .every(name => Array.isArray((project as unknown as Record<string, unknown>)[name]))
    || typeof project.history.can_undo !== "boolean" || typeof project.history.can_redo !== "boolean"
    || !optionalText(project.history.undo_description) || !optionalText(project.history.redo_description)
    || !count(project.history.retained_commands) || !count(project.history.limit)) {
    throw new Error("The returned project or history summary is incomplete.");
  }
  const arrays = ["created_atom_ids", "created_bond_ids", "deleted_atom_ids", "deleted_bond_ids", "changed_atom_ids",
    ...(capture.intent.family === "protein" ? ["changed_residue_ids", "deleted_residue_ids", "changed_chain_ids", "deleted_chain_ids"] : [])];
  if (!arrays.every(name => Array.isArray(report[name]) && (report[name] as unknown[]).every(Number.isSafeInteger))) throw new Error("The legacy edit report is incomplete.");
  if (capture.intent.family === "ligand" && (![null, "MMFF", "UFF"].includes(report.force_field as string | null)
    || (report.converged !== null && typeof report.converged !== "boolean"))) throw new Error("The legacy ligand report is incomplete.");
  if (capture.intent.family === "ligand" && capture.intent.edit.operation === "coordinates.cleanup") {
    const actual = report.force_field;
    const converged = report.converged;
    const requested = capture.intent.edit.force_field;
    if ((actual !== "MMFF" && actual !== "UFF") || typeof converged !== "boolean"
      || (requested === "mmff" && actual !== "MMFF") || (requested === "uff" && actual !== "UFF")) {
      throw new Error("The cleanup reply does not identify the requested force field and convergence.");
    }
    const warnings = row.warnings;
    const has = (code: string, field: string, severity: MolecularWarning["severity"]) => warnings.some(value =>
      value.code === code && value.operation === "coordinates.cleanup" && value.field === field
      && value.severity === severity && !value.blocking);
    const hasCode = (code: string) => warnings.some(value => value.code === code && value.operation === "coordinates.cleanup");
    const fallback = requested === "auto" && actual === "UFF";
    if ((fallback && !has("force_field_fallback", "force_field", "info"))
      || (!fallback && hasCode("force_field_fallback"))
      || (!converged && !has("minimization_not_converged", "coordinates", "warning"))
      || (converged && hasCode("minimization_not_converged"))) {
      throw new Error("The cleanup warnings do not match the reported method and convergence.");
    }
  }
  const entryIds = new Set<string>();
  for (const entry of project.entries) {
    if (!entry || typeof entry.id !== "string" || !entry.id || entryIds.has(entry.id)
      || (entry.current_artifact_id !== null && (typeof entry.current_artifact_id !== "string" || !entry.current_artifact_id))
      || typeof entry.name !== "string" || typeof entry.locked !== "boolean" || typeof entry.visible !== "boolean"
      || typeof entry.dirty !== "boolean" || !entry.viewer_settings || !entry.ligand_designation
      || ![entry.atom_count, entry.bond_count, entry.residue_count, entry.conformer_count].every(count)
      || ![entry.warnings, entry.job_links, entry.generated_results].every(Array.isArray)
      || !Array.isArray(entry.atom_ids) || !entry.atom_ids.every(Number.isSafeInteger)) throw new Error("The returned project target information is invalid.");
    entryIds.add(entry.id);
  }
  const targets = project.entries.filter(entry => entry.id === capture.entryId);
  const artifactId = targets[0]?.current_artifact_id;
  if (targets.length !== 1 || typeof artifactId !== "string" || !artifactId.trim() || artifactId === capture.artifactId) {
    throw new Error("The direct legacy reply does not contain the captured target with a changed current artifact.");
  }
  return value as LigandEditResult | ProteinEditResult;
}

/** Session recovery for unreceipted requests; local IDs never authorize replay. */
export class LegacyEditController {
  private records = new Map<string, LegacyEditJournalRecord>();
  private live = new Map<string, LiveEdit>();
  private uncertainty: LegacyJournalUncertainty | null = null;
  private journalKind: LegacyEditJournalRead["kind"] = "absent";
  private uncertaintySource: { kind: "invalid" | "marker" | "missing"; value: string | null } | null = null;
  private listeners = new Set<() => void>();
  private views = new Map<string, LegacyEditSnapshot>();
  private reviews = new Map<string, ReviewBinding>();
  private errors = new Map<string, string>();
  private feedback = new Map<string, { recordId: string; result: LigandEditResult | ProteinEditResult; ticket: object; revision: number; artifactId: string | null }>();

  constructor(private readonly journal: LegacyEditJournal, private readonly ports: LegacyEditPorts,
    private readonly uuid: () => string = () => crypto.randomUUID()) { this.adopt(this.read()); }

  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  snapshot = (projectId: string): LegacyEditSnapshot => {
    const prior = this.views.get(projectId);
    const cachedBinding = this.reviews.get(projectId);
    const currentReview = cachedBinding && this.reviewCurrent(projectId, cachedBinding) ? cachedBinding.review : null;
    const cachedFeedback = this.feedback.get(projectId);
    const feedbackCurrent = Boolean(cachedFeedback && this.isPresentationCurrent(cachedFeedback.recordId, cachedFeedback.ticket));
    if (prior && prior.review === currentReview && Boolean(prior.feedback) === feedbackCurrent) return prior;
    const records = [...this.records.values()].filter(record => record.capture.projectId === projectId);
    const pending = this.live.has(projectId);
    const binding = this.reviews.get(projectId);
    const review = binding && this.reviewCurrent(projectId, binding) ? binding.review : null;
    const feedback = this.feedback.get(projectId);
    const result = Object.freeze({ records: Object.freeze(records), pending, blocked: this.blocks(projectId),
      canReview: this.journalKind !== "unavailable" && !pending && this.blocks(projectId),
      recovery: Object.freeze({ kind: this.journalKind, uncertainty: this.uncertainty }), review,
      error: this.errors.get(projectId) ?? null,
      feedback: feedback && this.isPresentationCurrent(feedback.recordId, feedback.ticket) ? { recordId: feedback.recordId, result: feedback.result } : null });
    this.views.set(projectId, result); return result;
  };

  reloadJournal(): void { this.adopt(this.read()); this.notify(); }

  /** The exclusion is useful only for its exact private live reservation. */
  assertWritable(projectId: string, reservation?: LegacyEditReservation): void {
    this.adopt(this.read());
    if (this.blocks(projectId, reservation)) throw new Error("Review the pending or unknown legacy edit before changing this project.");
  }

  /** Recheck this immediately before any selection, notice, focus or draft publication. */
  isPresentationCurrent(recordId: string, ticket: object): boolean {
    const record = this.records.get(recordId); if (!record) return false;
    const projectId = record.capture.projectId;
    const feedback = this.feedback.get(projectId);
    if (!feedback || feedback.recordId !== recordId || feedback.ticket !== ticket || !this.presentationCurrent(ticket, projectId)) return false;
    try {
      const context = this.ports.readContext(projectId);
      return Boolean(context && context.project.id === projectId && context.project.revision === feedback.revision
        && (context.project.entries.find(entry => entry.id === record.capture.entryId)?.current_artifact_id ?? null) === feedback.artifactId);
    } catch { return false; }
  }

  recoveryOwner(projectId: string): string {
    return key({ records: [...this.records.values()].filter(record => record.capture.projectId === projectId),
      uncertainty: this.uncertainty, kind: this.journalKind === "invalid" ? "invalid" : this.journalKind === "unavailable" ? "unavailable" : "readable" });
  }

  async submit(input: Readonly<LegacyEditCapture>, ticket: object): Promise<LegacyEditOutcome> {
    const projectId = input.projectId;
    if (this.live.has(projectId)) return { status: "refused", dispatched: false, message: "A legacy edit is already pending.", recoveryRetained: true };
    const live: LiveEdit = { reservation: Object.freeze({}), id: null, dispatched: false, ticket };
    this.live.set(projectId, live); this.feedback.delete(projectId); this.errors.delete(projectId); this.reviews.delete(projectId); this.views.clear();
    let claim: LegacyEditJournalRecord | null = null;
    let retained = false;
    let confirmationOutcome: Extract<LegacyEditOutcome, { status: "confirmed" }> | null = null;
    try {
      const capture = parseLegacyEditCapture(input);
      if (!capture || !parseNewLegacyEditIntent(capture.intent)) throw new Error("The exact legacy edit intent or current dispatch parameters are invalid.");
      freeze(capture);
      this.assertWritable(projectId, live.reservation);
      this.ports.assertWritable(projectId, live.reservation);
      this.assertContext(capture, ticket);
      const id = this.uuid();
      if (!id || this.records.has(id)) throw new Error("A unique local legacy record could not be reserved.");
      live.id = id;
      claim = freeze({ version: 1, id, capture, outcome: "unknown", confirmation: null, acknowledged: null });
      this.persist([claim]); retained = true;
      // No notification, await, draft action or focus action may enter this gap.
      this.assertWritable(projectId, live.reservation);
      this.ports.assertWritable(projectId, live.reservation);
      this.assertContext(capture, ticket);
      live.dispatched = true;
      let pending: Promise<unknown>;
      try { pending = this.ports.send(capture); }
      catch (error) { pending = Promise.reject(error instanceof Error ? error : new Error(message(error))); }
      this.notify();
      try {
        const result = validateResult(capture, await pending);
        const revision = result.project.revision;
        const artifactId = result.project.entries.find(entry => entry.id === capture.entryId)?.current_artifact_id ?? null;
        let canonicalAccepted = false;
        try { canonicalAccepted = this.ports.acceptResult(capture, result); }
        catch (error) { throw new Error(`The direct reply arrived, but canonical publication needs review: ${message(error)}`); }
        const confirmed: LegacyEditJournalRecord = { ...claim, outcome: "confirmed", acknowledged: null,
          confirmation: { revision, artifactId } };
        let recoveryRetained = false;
        try { this.persist([confirmed]); recoveryRetained = true; this.errors.delete(projectId); }
        catch { this.errors.set(projectId, "The edit returned a confirmed result, but recovery information could not be retained. Review before another write."); }
        const presentationCurrent = canonicalAccepted && this.presentationCurrent(ticket, projectId);
        if (presentationCurrent) this.feedback.set(projectId, { recordId: id, result, ticket, revision, artifactId });
        confirmationOutcome = { status: "confirmed", dispatched: true, recordId: id, result, canonicalAccepted, presentationCurrent, recoveryRetained };
        return confirmationOutcome;
      } catch (error) {
        const description = `${message(error)} Status remains unknown; do not repeat this command.`;
        this.errors.set(projectId, description);
        return { status: "unknown", dispatched: true, recordId: id, message: description };
      }
    } catch (error) {
      const description = message(error);
      if (claim && retained && !live.dispatched) {
        try {
          this.persist([{ ...claim, outcome: "not-sent", confirmation: null, acknowledged: null }]);
          this.errors.set(projectId, description);
          return { status: "not-sent", dispatched: false, recordId: claim.id, message: description };
        } catch { /* Keep the conservative claim when its local disposition is not retained. */ }
      }
      this.errors.set(projectId, description);
      return { status: "refused", dispatched: false, message: description, recoveryRetained: false };
    } finally {
      if (this.live.get(projectId) === live) this.live.delete(projectId);
      this.notify();
      if (confirmationOutcome) confirmationOutcome.presentationCurrent = this.isPresentationCurrent(confirmationOutcome.recordId, ticket);
    }
  }

  async review(projectId: string, ticket: object): Promise<LegacyRecoveryReview | null> {
    this.adopt(this.read()); this.reviews.delete(projectId);
    if (this.live.has(projectId) || this.journalKind === "unavailable" || !this.presentationCurrent(ticket, projectId)) { this.notify(); return null; }
    const owner = this.recoveryOwner(projectId);
    try {
      const refreshed = await this.ports.refreshContext(projectId);
      this.adopt(this.read());
      const context = this.ports.readContext(projectId);
      if (!context || refreshed.project.id !== projectId || context.project.id !== projectId
        || projectKey(context) !== projectKey(refreshed) || this.recoveryOwner(projectId) !== owner
        || this.live.has(projectId) || !this.presentationCurrent(ticket, projectId)) { this.notify(); return null; }
      const ids = new Set([...this.records.values()].filter(record => record.capture.projectId === projectId).map(record => record.capture.entryId));
      const current: LegacyPersistedReview = { revision: context.project.revision, checkpointRevision: context.project.checkpoint_revision,
        targets: [...ids].map(entryId => { const entry = context.project.entries.find(entry => entry.id === entryId);
          return { entryId, artifactId: entry?.current_artifact_id ?? null, locked: entry?.locked ?? null }; }),
        undo: context.project.history.undo_description, redo: context.project.history.redo_description };
      const review = freeze({ owner, contextKey: projectKey(context), current });
      this.reviews.set(projectId, { ticket, review }); this.errors.delete(projectId); this.notify();
      return this.reviewCurrent(projectId, { ticket, review }) ? review : null;
    } catch (error) { this.errors.set(projectId, `Current project refresh failed. ${message(error)} Outcome remains unknown.`); this.notify(); return null; }
  }

  acknowledgeRecovery(projectId: string, owner: string, ticket: object): boolean {
    const binding = this.reviews.get(projectId);
    if (!binding || binding.ticket !== ticket || binding.review.owner !== owner || !this.reviewCurrent(projectId, binding)) return false;
    this.adopt(this.read());
    if (!this.reviewCurrent(projectId, binding)) { this.notify(); return false; }
    const acknowledged = binding.review.current;
    const records = [...this.records.values()].filter(record => record.capture.projectId === projectId && record.outcome === "unknown")
      .map(record => ({ ...record, acknowledged }));
    const uncertainty = this.uncertainty ? { ...this.uncertainty, acknowledgedProjects: [
      ...this.uncertainty.acknowledgedProjects.filter(value => value.projectId !== projectId), { projectId, review: acknowledged },
    ].slice(-LEGACY_EDIT_MAX_RECORDS) } : null;
    try {
      this.persist(records, uncertainty, true, { projectId, owner, binding });
      this.reviews.delete(projectId); this.errors.delete(projectId); this.notify(); return true;
    } catch {
      this.errors.set(projectId, "Could not retain reviewed continuation. Editing remains paused."); this.notify(); return false;
    }
  }

  private presentationCurrent(ticket: object, projectId: string): boolean {
    try { return this.ports.isCurrent(ticket, projectId); } catch { return false; }
  }

  private assertContext(capture: LegacyEditCapture, ticket: object): void {
    const context = this.ports.readContext(capture.projectId);
    const entry = context?.project.entries.find(entry => entry.id === capture.entryId);
    if (!this.presentationCurrent(ticket, capture.projectId) || context?.project.id !== capture.projectId
      || context.project.revision !== capture.expectedRevision || !entry || entry.locked
      || entry.current_artifact_id !== capture.artifactId) throw new Error("The captured target context changed before dispatch.");
    const selected = capture.scope.kind === "atoms" ? capture.scope.ids : capture.scope.kind === "bond" ? capture.scope.movableAtomIds : null;
    if (selected) { const current = new Set(entry.atom_ids); if (selected.some(id => !current.has(id))) throw new Error("The selected atom scope is no longer current."); }
  }

  private reviewCurrent(projectId: string, binding: ReviewBinding): boolean {
    if (this.live.has(projectId) || this.journalKind === "unavailable" || !this.presentationCurrent(binding.ticket, projectId)
      || this.recoveryOwner(projectId) !== binding.review.owner) return false;
    const context = this.ports.readContext(projectId);
    return Boolean(context && context.project.id === projectId && projectKey(context) === binding.review.contextKey);
  }

  private blocks(projectId: string, reservation?: LegacyEditReservation): boolean {
    const live = this.live.get(projectId);
    const own = live && reservation === live.reservation ? live : null;
    return this.journalKind === "unavailable" || this.journalKind === "invalid"
      || Boolean(this.uncertainty && !this.uncertainty.acknowledgedProjects.some(value => value.projectId === projectId))
      || Boolean(live && !own)
      || [...this.records.values()].some(record => record.capture.projectId === projectId && record.id !== own?.id
        && record.outcome === "unknown" && !record.acknowledged);
  }

  private read(): LegacyEditJournalRead { try { return this.journal.read(); } catch { return { kind: "unavailable" }; } }

  private adopt(read: LegacyEditJournalRead): void {
    let collided = false;
    if (read.kind === "ready" || read.kind === "invalid") {
      const records = read.kind === "ready" ? read.envelope.records : read.records;
      for (const record of records) {
        const prior = this.records.get(record.id);
        if (prior && key(prior.capture) !== key(record.capture)) {
          collided = true;
          const existing = [...this.records.values()].find(value => key(value.capture) === key(record.capture));
          let id = existing?.id ?? `${record.id}~recovered`;
          while (!existing && this.records.has(id)) id += "~recovered";
          this.records.set(id, freeze({ ...record, id, outcome: "unknown", confirmation: null, acknowledged: null }));
          continue;
        }
        this.records.set(record.id, freeze(record));
      }
    }
    if (read.kind !== "unavailable") {
      const incoming = read.kind === "ready" && !collided ? read.envelope.uncertainty : null;
      const source = read.kind === "invalid" || collided
        ? { kind: "invalid" as const, value: read.raw }
        : incoming ? { kind: "marker" as const, value: incoming.id }
          : { kind: "missing" as const, value: null };
      if (!this.uncertainty) {
        if (incoming) this.uncertainty = freeze(incoming);
        else if (source.kind === "invalid" || (read.kind === "absent" && this.records.size)) {
          this.uncertainty = freeze({ id: this.uuid(), reason: "unreadable-legacy-edit-information", outcome: "unknown", acknowledgedProjects: [] });
        }
      } else if (incoming?.id === this.uncertainty.id) {
        // Reads may revoke acknowledgments, but only a verified explicit write may grant them.
        this.uncertainty = freeze({ ...this.uncertainty, acknowledgedProjects: this.uncertainty.acknowledgedProjects.filter(value =>
          incoming.acknowledgedProjects.some(candidate => candidate.projectId === value.projectId && key(candidate.review) === key(value.review))) });
      } else if (this.uncertaintySource?.kind !== source.kind || this.uncertaintySource.value !== source.value) {
        // A new source represents the union of all observed unknown information.
        // Rotate once, then keep repeated identical reads stable for explicit review.
        this.uncertainty = freeze({ id: this.uuid(), reason: "unreadable-legacy-edit-information", outcome: "unknown", acknowledgedProjects: [] });
      } else if (this.uncertainty.acknowledgedProjects.length) {
        this.uncertainty = freeze({ ...this.uncertainty, acknowledgedProjects: [] });
      }
      this.uncertaintySource = source;
    }
    this.journalKind = collided ? "invalid" : read.kind;
    this.views.clear();
  }

  private persist(overrides: readonly LegacyEditJournalRecord[], uncertainty?: LegacyJournalUncertainty | null,
    repair = false, review?: { projectId: string; owner: string; binding: ReviewBinding }): void {
    const read = this.read(); this.adopt(read);
    if (read.kind === "unavailable" || (this.journalKind === "invalid" && !repair)) throw new Error("Legacy recovery storage needs review.");
    if (repair && read.kind === "invalid" && legacyJournalEncodedBytes(read.raw) > LEGACY_EDIT_MAX_BYTES) {
      throw new Error("Oversized recovery information must be preserved; a bounded repair cannot retain its claims.");
    }
    if (review && (this.recoveryOwner(review.projectId) !== review.owner || !this.reviewCurrent(review.projectId, review.binding))) throw new Error("The recovery review changed.");
    const merged = new Map(this.records);
    for (const record of overrides) {
      const prior = merged.get(record.id);
      if (prior && key(prior.capture) !== key(record.capture)) throw new Error("A legacy recovery owner changed.");
      merged.set(record.id, record);
    }
    const envelope: LegacyEditJournalEnvelope = { schemaVersion: 1, records: [...merged.values()], uncertainty: uncertainty === undefined ? this.uncertainty : uncertainty };
    while (envelope.records.length > LEGACY_EDIT_MAX_RECORDS || legacyJournalEncodedBytes(key(envelope)) > LEGACY_EDIT_MAX_BYTES) {
      const removable = envelope.records.findIndex(record => record.outcome !== "unknown" && !overrides.some(value => value.id === record.id));
      if (removable < 0) throw new Error("Legacy recovery capacity is full; no unresolved claim can be removed.");
      envelope.records.splice(removable, 1);
    }
    try { this.journal.write(read.raw, envelope); }
    catch (error) {
      this.journalKind = "unavailable"; this.views.clear();
      throw error;
    }
    this.records = new Map(envelope.records.map(record => [record.id, freeze(record)]));
    this.uncertainty = envelope.uncertainty ? freeze(envelope.uncertainty) : null;
    this.journalKind = "ready";
    this.uncertaintySource = envelope.uncertainty ? { kind: "marker", value: envelope.uncertainty.id } : { kind: "missing", value: null };
    this.views.clear();
  }

  private notify(): void {
    this.views.clear();
    for (const listener of [...this.listeners]) {
      try { listener(); } catch { /* UI observer failures cannot alter canonical edit truth. */ }
    }
  }
}
