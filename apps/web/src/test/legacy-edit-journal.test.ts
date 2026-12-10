import { describe, expect, it, vi } from "vitest";
import { captureLegacyEdit, parseNewLegacyEditIntent } from "../editing/legacyEdit";
import { createLegacyEditJournal, LEGACY_EDIT_JOURNAL_KEY, LEGACY_EDIT_MAX_BYTES, legacyJournalEncodedBytes, legacyEditScope,
  parseLegacyEditIntent, type LegacyEditIntent, type LegacyEditJournalEnvelope, type LegacyEditJournalRecord } from "../editing/legacyEditJournal";
import { molecularProject } from "./molecular-fixtures";

export function legacyStorage(initial: string | null = null) {
  let raw = initial;
  return { getItem: vi.fn((key: string) => { void key; return raw; }), setItem: vi.fn((key: string, value: string) => { void key; raw = value; }), raw: () => raw };
}
const intents: LegacyEditIntent[] = [
  { family: "ligand", edit: { operation: "hydrogen.add", atom_ids: null } },
  { family: "ligand", edit: { operation: "hydrogen.remove", atom_ids: [0, 3, 1] } },
  { family: "ligand", edit: { operation: "bond.rotate", bond_id: 0, movable_atom_ids: [3, 0, 1], angle_degrees: -35.5 } },
  { family: "ligand", edit: { operation: "coordinates.cleanup", force_field: "auto", max_iterations: 1, atom_ids: null } },
  { family: "protein", edit: { operation: "protein.atom.delete", atom_ids: [0, 2] } },
  { family: "protein", edit: { operation: "protein.residue.delete", residue_ids: [0, 2] } },
  { family: "protein", edit: { operation: "protein.chain.delete", chain_ids: [0, 2] } },
  { family: "protein", edit: { operation: "protein.water.delete" } },
  { family: "protein", edit: { operation: "protein.ion.delete" } },
  { family: "protein", edit: { operation: "protein.chain.rename", chain_id: 0, name: "" } },
  { family: "protein", edit: { operation: "protein.residue.renumber", chain_id: 0, start: 0, step: -2 } },
  { family: "protein", edit: { operation: "protein.residue.mutate", residue_id: 0, target_name: "GLY" } },
  { family: "protein", edit: { operation: "protein.hydrogen.add", residue_ids: null, ph: 0 } },
  { family: "protein", edit: { operation: "protein.hydrogen.remove", residue_ids: [3, 0, 1] } },
];
export function legacyRecord(id = "record-1", intent: LegacyEditIntent = intents[0]): LegacyEditJournalRecord {
  const project = molecularProject(); project.entries[0].atom_ids = [0, 1, 2, 3];
  return { version: 1, id, capture: captureLegacyEdit(project, "protein", intent), outcome: "unknown", confirmation: null, acknowledged: null };
}
const envelope = (records: LegacyEditJournalRecord[]): LegacyEditJournalEnvelope => ({ schemaVersion: 1, records, uncertainty: null });

describe("closed legacy edit session journal", () => {
  it.each(intents)("round-trips exact $edit.operation scope and parameters", intent => {
    const storage = legacyStorage(); const journal = createLegacyEditJournal(storage); const original = legacyRecord("exact", intent);
    journal.write(null, envelope([original]));
    const read = journal.read(); expect(read.kind).toBe("ready");
    expect(read.kind === "ready" && read.envelope.records).toEqual([original]);
    expect(storage.setItem.mock.calls[0][0]).toBe(LEGACY_EDIT_JOURNAL_KEY);
  });
  it("keeps selected versus all, ordered movable IDs, signed and zero-valued parameters", () => {
    expect(legacyRecord().capture.scope).toEqual({ kind: "all" });
    expect(legacyRecord("selected", intents[1]).capture.scope).toEqual({ kind: "atoms", ids: [0, 3, 1] });
    expect(legacyRecord("rotation", intents[2]).capture.scope).toEqual({ kind: "bond", bondId: 0, movableAtomIds: [3, 0, 1] });
  });
  it.each([
    { family: "ligand", edit: { operation: "atom.delete", atom_ids: [1] } },
    { family: "ligand", edit: { operation: "hydrogen.add", atom_ids: [] } },
    { family: "ligand", edit: { operation: "coordinates.cleanup", force_field: "auto", max_iterations: 10, atom_ids: [] } },
    { family: "ligand", edit: { operation: "bond.rotate", bond_id: 1, movable_atom_ids: [1, 1], angle_degrees: 20 } },
    { family: "ligand", edit: { operation: "bond.rotate", bond_id: 1, movable_atom_ids: [1], angle_degrees: NaN } },
    { family: "protein", edit: { operation: "protein.hydrogen.add", residue_ids: [1], ph: Infinity } },
    { family: "protein", edit: { operation: "protein.residue.renumber", chain_id: 0, start: 0.5, step: 1 } },
    { family: "protein", edit: { operation: "protein.water.delete", extra: true } },
    { family: "protein", edit: { operation: "protein.residue.mutate", residue_id: 1, target_name: "UNK" } },
    { family: "other", edit: { operation: "protein.water.delete" } },
  ])("refuses new unsupported, ambiguous or nonfinite intent %#", value => { expect(parseNewLegacyEditIntent(value)).toBeNull(); });
  it.each(["get", "set", "missing", "substituted"])("requires exact durable readback with %s failure", failure => {
    const storage = legacyStorage(); const journal = createLegacyEditJournal(storage);
    if (failure === "get") storage.getItem.mockImplementation(() => { throw new Error("denied"); });
    if (failure === "set") storage.setItem.mockImplementation(() => { throw new Error("quota"); });
    if (failure === "missing") storage.setItem.mockImplementation(() => {});
    if (failure === "substituted") storage.setItem.mockImplementation(() => { storage.getItem.mockReturnValue('{"substituted":true}'); });
    expect(() => journal.write(null, envelope([legacyRecord()]))).toThrow();
  });
  it("compares retained owners before replacing storage", () => {
    const storage = legacyStorage("existing");
    expect(() => createLegacyEditJournal(storage).write(null, envelope([legacyRecord()]))).toThrow(/owners changed/);
    expect(storage.setItem).not.toHaveBeenCalled(); expect(storage.raw()).toBe("existing");
  });
  it("enforces actual encoded bytes before storage writes, including multibyte labels", () => {
    const record = structuredClone(legacyRecord()); record.capture.targetLabel = "世".repeat(400_000);
    const value = JSON.stringify(envelope([record])); expect(value.length).toBeLessThan(LEGACY_EDIT_MAX_BYTES);
    expect(legacyJournalEncodedBytes(value)).toBeGreaterThan(LEGACY_EDIT_MAX_BYTES);
    const storage = legacyStorage(); expect(() => createLegacyEditJournal(storage).write(null, envelope([record]))).toThrow(/one MiB/);
    expect(storage.setItem).not.toHaveBeenCalled();
  });
  it("refuses more than64 records without removing unresolved claims", () => {
    const storage = legacyStorage();
    expect(() => createLegacyEditJournal(storage).write(null, envelope(Array.from({ length: 65 }, (_, i) => legacyRecord(`record-${i}`))))).toThrow();
    expect(storage.setItem).not.toHaveBeenCalled();
  });
  it("recovers valid claims from an invalid envelope without trusting malformed acknowledgments", () => {
    const original = legacyRecord();
    const storage = legacyStorage(JSON.stringify({ schemaVersion: 1, records: [original, { ...legacyRecord("salvaged"), acknowledged: { broken: true } }, { broken: true }], uncertainty: null }));
    const read = createLegacyEditJournal(storage).read(); expect(read.kind).toBe("invalid");
    expect(read.kind === "invalid" && read.records).toEqual([original, legacyRecord("salvaged")]);
    expect(storage.setItem).not.toHaveBeenCalled();
  });
  it("treats duplicate JSON keys and unknown envelope fields as corrupt information", () => {
    const raw = JSON.stringify(envelope([legacyRecord()]));
    for (const value of [raw.slice(0, -1) + ',"records":[]}', raw.slice(0, -1) + ',"extra":true}']) {
      const read = createLegacyEditJournal(legacyStorage(value)).read();
      expect(read.kind).toBe("invalid");
      expect(read.kind === "invalid" && read.records[0].capture).toEqual(legacyRecord().capture);
    }
  });
  it("retains the complete30000-atom selected intent within the engineering bound", () => {
    const project = molecularProject(); const ids = Array.from({ length: 30000 }, (_, i) => i * 3);
    project.entries[0].atom_ids = ids;
    const capture = captureLegacyEdit(project, "protein", { family: "ligand", edit: { operation: "hydrogen.remove", atom_ids: ids } });
    const original: LegacyEditJournalRecord = { ...legacyRecord(), capture };
    const storage = legacyStorage(); const journal = createLegacyEditJournal(storage);
    journal.write(null, envelope([original]));
    const read = journal.read(); expect(read.kind === "ready" && read.envelope.records[0].capture).toEqual(capture);
    expect(legacyJournalEncodedBytes(storage.raw()!)).toBeLessThan(LEGACY_EDIT_MAX_BYTES);
  });
  it.each([
    { family: "ligand", edit: { operation: "coordinates.cleanup", force_field: "auto", max_iterations: 0, atom_ids: null } },
    { family: "ligand", edit: { operation: "coordinates.cleanup", force_field: "auto", max_iterations: 10001, atom_ids: null } },
    { family: "protein", edit: { operation: "protein.hydrogen.add", residue_ids: null, ph: -1 } },
    { family: "protein", edit: { operation: "protein.hydrogen.add", residue_ids: null, ph: 15 } },
    { family: "protein", edit: { operation: "protein.residue.renumber", chain_id: 0, start: 0, step: 0 } },
    { family: "ligand", edit: { operation: "hydrogen.remove", atom_ids: [] } },
    { family: "ligand", edit: { operation: "bond.rotate", bond_id: 0, movable_atom_ids: [3, 3, 1], angle_degrees: -35 } },
  ] satisfies LegacyEditIntent[])("retains closed historical invalid-looking intent without making it newly dispatchable %#", intent => {
    expect(parseLegacyEditIntent(intent)).toEqual(intent); expect(parseNewLegacyEditIntent(intent)).toBeNull();
    const historical = structuredClone(legacyRecord()); historical.capture.intent = intent;
    historical.capture.scope = legacyEditScope(intent);
    const storage = legacyStorage(JSON.stringify(envelope([historical]))); const read = createLegacyEditJournal(storage).read();
    expect(read.kind).toBe("ready"); expect(read.kind === "ready" && read.envelope.records[0].capture.intent).toEqual(intent);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("restores malformed old confirmation identities as unknown claims with intact intent", () => {
    for (const artifactId of [null, "", "current-protein"]) {
      const historical = { ...legacyRecord(), outcome: "confirmed", confirmation: { revision: 3, artifactId } };
      const read = createLegacyEditJournal(legacyStorage(JSON.stringify(envelope([historical as LegacyEditJournalRecord])))).read();
      expect(read.kind).toBe("invalid"); expect(read.kind === "invalid" && read.records[0]).toMatchObject({ outcome: "unknown", capture: historical.capture });
    }
  });
  it("keeps valid duplicate-ID claims as separate conservative local recovery records", () => {
    const first = legacyRecord(); const second = legacyRecord(first.id, intents[1]);
    const read = createLegacyEditJournal(legacyStorage(JSON.stringify(envelope([first, second])))).read();
    expect(read.kind).toBe("invalid");
    if (read.kind === "invalid") { expect(read.records).toHaveLength(2); expect(read.records[1].capture).toEqual(second.capture); expect(read.records[1].id).not.toBe(first.id); }
  });
});
