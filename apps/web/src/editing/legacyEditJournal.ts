import type { LigandEdit, ProteinEdit } from "../api/types";

export const LEGACY_EDIT_JOURNAL_KEY = "neistra.legacy-edits.v1";
export const LEGACY_EDIT_MAX_BYTES = 1024 * 1024;
export const LEGACY_EDIT_MAX_RECORDS = 64;
export type LegacyLigandEdit = Extract<LigandEdit, { operation: "hydrogen.add" | "hydrogen.remove" | "bond.rotate" | "coordinates.cleanup" }>;
export type LegacyEditIntent = { family: "ligand"; edit: LegacyLigandEdit } | { family: "protein"; edit: ProteinEdit };
export type LegacyEditScope = { kind: "all" } | { kind: "atoms"; ids: number[] } | { kind: "residues"; ids: number[] }
  | { kind: "chains"; ids: number[] } | { kind: "bond"; bondId: number; movableAtomIds: number[] };
export interface LegacyEditCapture {
  projectId: string; entryId: string; artifactId: string; expectedRevision: number; targetLabel: string;
  intent: LegacyEditIntent; scope: LegacyEditScope;
}
export interface LegacyPersistedReview {
  revision: number; checkpointRevision: number;
  targets: { entryId: string; artifactId: string | null; locked: boolean | null }[];
  undo: string | null; redo: string | null;
}
export interface LegacyEditJournalRecord {
  version: 1; id: string; capture: LegacyEditCapture; outcome: "unknown" | "not-sent" | "confirmed";
  confirmation: { revision: number; artifactId: string | null } | null;
  acknowledged: LegacyPersistedReview | null;
}
export interface LegacyJournalUncertainty {
  id: string; reason: "unreadable-legacy-edit-information"; outcome: "unknown";
  acknowledgedProjects: { projectId: string; review: LegacyPersistedReview }[];
}
export interface LegacyEditJournalEnvelope {
  schemaVersion: 1; records: LegacyEditJournalRecord[]; uncertainty: LegacyJournalUncertainty | null;
}
export type LegacyEditJournalRead = { kind: "absent"; raw: null }
  | { kind: "ready"; raw: string; envelope: LegacyEditJournalEnvelope }
  | { kind: "invalid"; raw: string; records: LegacyEditJournalRecord[] }
  | { kind: "unavailable" };
export interface LegacyEditJournal {
  read(): LegacyEditJournalRead;
  /** Synchronous compare/write/exact-byte-readback. Never replaces a changed owner set. */
  write(expectedRaw: string | null, envelope: LegacyEditJournalEnvelope): void;
}

type Row = Record<string, unknown>;
function object(value: unknown): Row | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Object.values(descriptors).some(descriptor => !("value" in descriptor))) return null;
  return value as Row;
}
function closed(value: unknown, keys: readonly string[]): Row | null {
  const row = object(value);
  return row && Object.keys(row).length === keys.length && keys.every(key => Object.hasOwn(row, key)) ? row : null;
}
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const integer = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value);
const revision = (value: unknown): value is number => integer(value) && value >= 0;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nullableText = (value: unknown): value is string | null => value === null || text(value);
function ids(value: unknown): value is number[] {
  return Array.isArray(value) && value.every(integer);
}
const nullableIds = (value: unknown): value is number[] | null => value === null || ids(value);
const aminoAcids = new Set(["ALA", "ARG", "ASN", "ASP", "CYS", "GLN", "GLU", "GLY", "HIS", "ILE", "LEU", "LYS", "MET", "PHE", "PRO", "SER", "THR", "TRP", "TYR", "VAL"]);

export function parseLegacyEditIntent(value: unknown): LegacyEditIntent | null {
  const intent = closed(value, ["family", "edit"]); if (!intent) return null;
  const edit = object(intent.edit); if (!edit || typeof edit.operation !== "string") return null;
  const exact = (...keys: string[]) => closed(edit, ["operation", ...keys]) !== null;
  let valid = false;
  if (intent.family === "ligand") {
    switch (edit.operation) {
      case "hydrogen.add": case "hydrogen.remove": valid = exact("atom_ids") && nullableIds(edit.atom_ids); break;
      case "bond.rotate": valid = exact("bond_id", "movable_atom_ids", "angle_degrees")
        && integer(edit.bond_id) && ids(edit.movable_atom_ids) && finite(edit.angle_degrees); break;
      case "coordinates.cleanup": valid = exact("force_field", "max_iterations", "atom_ids")
        && typeof edit.force_field === "string" && ["auto", "mmff", "uff"].includes(edit.force_field) && integer(edit.max_iterations)
        && nullableIds(edit.atom_ids); break;
    }
  } else if (intent.family === "protein") {
    switch (edit.operation) {
      case "protein.atom.delete": valid = exact("atom_ids") && ids(edit.atom_ids); break;
      case "protein.residue.delete": valid = exact("residue_ids") && ids(edit.residue_ids); break;
      case "protein.chain.delete": valid = exact("chain_ids") && ids(edit.chain_ids); break;
      case "protein.water.delete": case "protein.ion.delete": valid = exact(); break;
      case "protein.chain.rename": valid = exact("chain_id", "name") && integer(edit.chain_id) && typeof edit.name === "string"; break;
      case "protein.residue.renumber": valid = exact("chain_id", "start", "step") && integer(edit.chain_id) && integer(edit.start) && integer(edit.step); break;
      case "protein.residue.mutate": valid = exact("residue_id", "target_name") && integer(edit.residue_id)
        && typeof edit.target_name === "string" && aminoAcids.has(edit.target_name); break;
      case "protein.hydrogen.add": valid = exact("residue_ids", "ph") && nullableIds(edit.residue_ids) && finite(edit.ph); break;
      case "protein.hydrogen.remove": valid = exact("residue_ids") && nullableIds(edit.residue_ids); break;
    }
  }
  return valid ? structuredClone(intent) as LegacyEditIntent : null;
}

export function legacyEditScope(intent: LegacyEditIntent): LegacyEditScope {
  if (intent.family === "ligand") {
    const edit = intent.edit;
    if (edit.operation === "bond.rotate") return { kind: "bond", bondId: edit.bond_id, movableAtomIds: [...edit.movable_atom_ids] };
    return edit.atom_ids === null ? { kind: "all" } : { kind: "atoms", ids: [...edit.atom_ids] };
  }
  const edit = intent.edit;
  switch (edit.operation) {
    case "protein.atom.delete": return { kind: "atoms", ids: [...edit.atom_ids] };
    case "protein.residue.delete": return { kind: "residues", ids: [...edit.residue_ids] };
    case "protein.chain.delete": return { kind: "chains", ids: [...edit.chain_ids] };
    case "protein.chain.rename": case "protein.residue.renumber": return { kind: "chains", ids: [edit.chain_id] };
    case "protein.residue.mutate": return { kind: "residues", ids: [edit.residue_id] };
    case "protein.hydrogen.add": case "protein.hydrogen.remove":
      return edit.residue_ids === null ? { kind: "all" } : { kind: "residues", ids: [...edit.residue_ids] };
    default: return { kind: "all" };
  }
}

export function parseLegacyEditCapture(value: unknown): LegacyEditCapture | null {
  const row = closed(value, ["projectId", "entryId", "artifactId", "expectedRevision", "targetLabel", "intent", "scope"]);
  if (!row || ![row.projectId, row.entryId, row.artifactId, row.targetLabel].every(text) || !revision(row.expectedRevision)) return null;
  const intent = parseLegacyEditIntent(row.intent); if (!intent) return null;
  const scope = legacyEditScope(intent);
  const supplied = object(row.scope);
  if (!supplied || !closed(supplied, Object.keys(scope)) || JSON.stringify(Object.fromEntries(Object.keys(scope).map(key => [key, supplied[key]]))) !== JSON.stringify(scope)) return null;
  return { projectId: row.projectId as string, entryId: row.entryId as string, artifactId: row.artifactId as string,
    expectedRevision: row.expectedRevision, targetLabel: row.targetLabel as string, intent, scope };
}

export function parseLegacyReview(value: unknown): LegacyPersistedReview | null {
  const row = closed(value, ["revision", "checkpointRevision", "targets", "undo", "redo"]);
  if (!row || !revision(row.revision) || !revision(row.checkpointRevision) || !Array.isArray(row.targets)
    || row.targets.length > LEGACY_EDIT_MAX_RECORDS
    || (row.undo !== null && typeof row.undo !== "string") || (row.redo !== null && typeof row.redo !== "string")) return null;
  const targets: LegacyPersistedReview["targets"] = [];
  for (const value of row.targets) {
    const target = closed(value, ["entryId", "artifactId", "locked"]);
    if (!target || !text(target.entryId) || !nullableText(target.artifactId)
      || (target.locked !== null && typeof target.locked !== "boolean") || targets.some(prior => prior.entryId === target.entryId)) return null;
    targets.push({ entryId: target.entryId, artifactId: target.artifactId, locked: target.locked });
  }
  return { revision: row.revision, checkpointRevision: row.checkpointRevision, targets, undo: row.undo, redo: row.redo };
}

function parseRecord(value: unknown): LegacyEditJournalRecord | null {
  const row = closed(value, ["version", "id", "capture", "outcome", "confirmation", "acknowledged"]);
  if (!row || row.version !== 1 || !text(row.id)) return null;
  const capture = parseLegacyEditCapture(row.capture); if (!capture) return null;
  const acknowledged = row.acknowledged === null ? null : parseLegacyReview(row.acknowledged);
  if (row.acknowledged !== null && !acknowledged) return null;
  if (row.outcome === "unknown" && row.confirmation === null) return { version: 1, id: row.id, capture, outcome: row.outcome, confirmation: null, acknowledged };
  if (row.outcome === "not-sent" && row.confirmation === null && acknowledged === null) return { version: 1, id: row.id, capture, outcome: row.outcome, confirmation: null, acknowledged: null };
  const confirmation = closed(row.confirmation, ["revision", "artifactId"]);
  if (row.outcome === "confirmed" && acknowledged === null && confirmation && revision(confirmation.revision)
    && confirmation.revision > capture.expectedRevision && text(confirmation.artifactId)
    && confirmation.artifactId.trim().length > 0 && confirmation.artifactId !== capture.artifactId) {
    return { version: 1, id: row.id, capture, outcome: row.outcome, confirmation: { revision: confirmation.revision, artifactId: confirmation.artifactId }, acknowledged: null };
  }
  return null;
}

function salvageRecord(value: unknown): LegacyEditJournalRecord | null {
  const row = object(value); if (!row || !text(row.id)) return null;
  const capture = parseLegacyEditCapture(row.capture); if (!capture) return null;
  return { version: 1, id: row.id, capture, outcome: "unknown", confirmation: null, acknowledged: null };
}

function parseUncertainty(value: unknown): LegacyJournalUncertainty | null {
  const row = closed(value, ["id", "reason", "outcome", "acknowledgedProjects"]);
  if (!row || !text(row.id) || row.reason !== "unreadable-legacy-edit-information" || row.outcome !== "unknown"
    || !Array.isArray(row.acknowledgedProjects) || row.acknowledgedProjects.length > LEGACY_EDIT_MAX_RECORDS) return null;
  const acknowledgedProjects: LegacyJournalUncertainty["acknowledgedProjects"] = [];
  for (const value of row.acknowledgedProjects) {
    const acknowledgment = closed(value, ["projectId", "review"]);
    if (!acknowledgment || !text(acknowledgment.projectId) || acknowledgedProjects.some(prior => prior.projectId === acknowledgment.projectId)) return null;
    const review = parseLegacyReview(acknowledgment.review); if (!review) return null;
    acknowledgedProjects.push({ projectId: acknowledgment.projectId, review });
  }
  return { id: row.id, reason: row.reason, outcome: row.outcome, acknowledgedProjects };
}

export function parseLegacyJournalEnvelope(value: unknown): LegacyEditJournalEnvelope | null {
  const row = closed(value, ["schemaVersion", "records", "uncertainty"]);
  if (!row || row.schemaVersion !== 1 || !Array.isArray(row.records) || row.records.length > LEGACY_EDIT_MAX_RECORDS) return null;
  const records = row.records.map(parseRecord);
  if (records.some(record => !record) || new Set(records.map(record => record!.id)).size !== records.length) return null;
  const uncertainty = row.uncertainty === null ? null : parseUncertainty(row.uncertainty);
  if (row.uncertainty !== null && !uncertainty) return null;
  return { schemaVersion: 1, records: records as LegacyEditJournalRecord[], uncertainty };
}

/** JSON.parse alone silently discards duplicate fields, including earlier claims. */
function inspectJsonFields(raw: string): { unique: boolean; records: unknown[] } {
  let at = 0; let depth = 0; let unique = true;
  const records: unknown[] = [];
  const space = () => { while (/\s/.test(raw[at] ?? "") && at < raw.length) at++; };
  const string = (): string => {
    const start = at++;
    while (at < raw.length) {
      const char = raw[at++];
      if (char === "\\") at++;
      else if (char === '"') return JSON.parse(raw.slice(start, at)) as string;
    }
    throw new Error("Incomplete JSON string");
  };
  const value = (): void => {
    space();
    if (raw[at] === "{") {
      at++; depth++; space(); const keys = new Set<string>();
      if (raw[at] === "}") { at++; depth--; return; }
      while (at < raw.length) {
        if (raw[at] !== '"') throw new Error("Object key required");
        const key = string(); if (keys.has(key)) unique = false; keys.add(key);
        space(); if (raw[at++] !== ":") throw new Error("Missing colon");
        const start = at; value();
        if (depth === 1 && key === "records") {
          const parsed: unknown = JSON.parse(raw.slice(start, at));
          if (Array.isArray(parsed)) records.push(...parsed as unknown[]);
        }
        space(); const next = raw[at++]; if (next === "}") { depth--; return; }
        if (next !== ",") throw new Error("Missing comma"); space();
      }
    } else if (raw[at] === "[") {
      at++; depth++; space(); if (raw[at] === "]") { at++; depth--; return; }
      while (at < raw.length) {
        value(); space(); const next = raw[at++]; if (next === "]") { depth--; return; }
        if (next !== ",") throw new Error("Missing array comma");
      }
    } else if (raw[at] === '"') { string(); return; }
    else {
      const token = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(raw.slice(at));
      if (!token) throw new Error("Invalid JSON value"); at += token[0].length; return;
    }
    throw new Error("Incomplete JSON container");
  };
  try { value(); space(); return { unique: unique && at === raw.length, records }; }
  catch { return { unique: false, records }; }
}

export const legacyJournalEncodedBytes = (value: string): number => new TextEncoder().encode(value).byteLength;
export function createLegacyEditJournal(providedStorage?: Pick<Storage, "getItem" | "setItem"> | null): LegacyEditJournal {
  const storage = () => providedStorage === undefined ? window.sessionStorage : providedStorage;
  return {
    read: () => {
      let raw: string | null;
      try { const target = storage(); if (!target) return { kind: "unavailable" }; raw = target.getItem(LEGACY_EDIT_JOURNAL_KEY); }
      catch { return { kind: "unavailable" }; }
      if (raw === null) return { kind: "absent", raw };
      if (legacyJournalEncodedBytes(raw) > LEGACY_EDIT_MAX_BYTES) return { kind: "invalid", raw, records: [] };
      let value: unknown; try { value = JSON.parse(raw); } catch { return { kind: "invalid", raw, records: [] }; }
      const envelope = parseLegacyJournalEnvelope(value);
      const inspection = inspectJsonFields(raw);
      if (envelope && inspection.unique) return { kind: "ready", raw, envelope };
      const candidate = object(value);
      const rows: unknown[] = inspection.records.length ? inspection.records
        : Array.isArray(candidate?.records) ? candidate.records as unknown[] : [];
      const records: LegacyEditJournalRecord[] = [];
      for (const value of rows) {
        const record = parseRecord(value) ?? salvageRecord(value); if (!record) continue;
        let id = record.id;
        while (records.some(prior => prior.id === id)) id += "~recovered";
        records.push(id === record.id ? record : { ...record, id, outcome: "unknown", confirmation: null, acknowledged: null });
      }
      return { kind: "invalid", raw, records };
    },
    write: (expectedRaw, envelope) => {
      const valid = parseLegacyJournalEnvelope(envelope); if (!valid) throw new Error("Legacy recovery information is invalid.");
      const next = JSON.stringify(valid);
      if (legacyJournalEncodedBytes(next) > LEGACY_EDIT_MAX_BYTES) throw new Error("Legacy recovery information exceeds one MiB.");
      const target = storage(); if (!target) throw new Error("Session recovery storage is unavailable.");
      if (target.getItem(LEGACY_EDIT_JOURNAL_KEY) !== expectedRaw) throw new Error("Legacy recovery owners changed before publication.");
      target.setItem(LEGACY_EDIT_JOURNAL_KEY, next);
      if (target.getItem(LEGACY_EDIT_JOURNAL_KEY) !== next) throw new Error("Exact legacy recovery readback failed.");
    },
  };
}
