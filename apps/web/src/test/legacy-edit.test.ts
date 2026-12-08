import { describe, expect, it, vi } from "vitest";
import type { LigandEditResult, Project, ProteinEditResult } from "../api/types";
import { captureLegacyEdit, LegacyEditController, parseNewLegacyEditIntent, type LegacyEditOutcome, type LegacyEditPorts } from "../editing/legacyEdit";
import { createLegacyEditJournal, legacyEditScope, type LegacyEditIntent, type LegacyEditJournalEnvelope, type LegacyEditJournalRecord, type LegacyJournalUncertainty } from "../editing/legacyEditJournal";
import { molecularProject } from "./molecular-fixtures";

function storage(initial: string | null = null) {
  let raw = initial;
  return { getItem: vi.fn((key: string) => { void key; return raw; }), setItem: vi.fn((key: string, value: string) => { void key; raw = value; }), raw: () => raw };
}
function deferred<T>() {
  let resolve!: (value: T) => void; let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject };
}
function result(project: Project, revision = project.revision + 1): LigandEditResult {
  return { project: { ...project, revision, entries: project.entries.map(entry => ({ ...entry, current_artifact_id: `after-${entry.id}-${revision}` })) }, warnings: [],
    report: { operation: "hydrogen.add", created_atom_ids: [9], created_bond_ids: [], deleted_atom_ids: [], deleted_bond_ids: [], changed_atom_ids: [], force_field: null, converged: null } };
}
function harness(initial: string | null = null) {
  const target = storage(initial); const journal = createLegacyEditJournal(target);
  let project = molecularProject(); let ticket: object = {}; let contextKey = "visit-1"; let modernBlocked = false;
  const ports: LegacyEditPorts = {
    readContext: id => project.id === id ? { project, contextKey } : null,
    isCurrent: (value, id) => value === ticket && id === project.id,
    assertWritable: (id, reservation) => { if (modernBlocked) throw new Error("Modern edit pending"); controller.assertWritable(id, reservation); },
    send: vi.fn(() => Promise.resolve(result(project))),
    acceptResult: vi.fn<LegacyEditPorts["acceptResult"]>((_capture, value) => { if (value.project.revision < project.revision) return false; project = value.project; return true; }),
    refreshContext: vi.fn(() => Promise.resolve({ project, contextKey })),
  };
  let sequence = 0; const controller = new LegacyEditController(journal, ports, () => `local-${++sequence}`);
  return { target, journal, ports, controller, get project() { return project; }, get ticket() { return ticket; },
    capture: () => captureLegacyEdit(project, "protein", { family: "ligand", edit: { operation: "hydrogen.add", atom_ids: null } }),
    setProject: (next: Project) => { project = next; }, retire: () => { ticket = {}; contextKey = `visit-${++sequence}`; },
    modern: (blocked: boolean) => { modernBlocked = blocked; } };
}
function record(project = molecularProject(), id = "old"): LegacyEditJournalRecord {
  return { version: 1, id, capture: captureLegacyEdit(project, "protein", { family: "ligand", edit: { operation: "hydrogen.add", atom_ids: null } }),
    outcome: "unknown", confirmation: null, acknowledged: null };
}
const encoded = (records: LegacyEditJournalRecord[]) => JSON.stringify({ schemaVersion: 1, records, uncertainty: null } satisfies LegacyEditJournalEnvelope);

describe("conservative legacy edit ownership", () => {
  it("persists exact may-have-dispatched intent before the sole HTTP call", async () => {
    const h = harness(); const capture = h.capture();
    h.ports.send = vi.fn(value => {
      expect(value).toEqual(capture); const read = h.journal.read(); expect(read.kind).toBe("ready");
      expect(read.kind === "ready" && read.envelope.records[0]).toMatchObject({ outcome: "unknown", capture });
      return Promise.resolve(result(h.project));
    });
    const outcome = await h.controller.submit(capture, h.ticket);
    expect(outcome).toMatchObject({ status: "confirmed", dispatched: true, canonicalAccepted: true, presentationCurrent: true, recoveryRetained: true });
    expect(h.ports.send).toHaveBeenCalledOnce(); expect(h.controller.snapshot(h.project.id).blocked).toBe(false);
    expect(h.target.raw()).not.toContain('"project":'); expect(h.target.raw()).not.toContain('"warnings":');
  });

  it.each(["denied", "quota", "missing", "substituted", "corrupt", "oversized"])("sends zero HTTP calls on %s journal failure", async kind => {
    const h = harness(kind === "corrupt" ? "{broken" : kind === "oversized" ? "x".repeat(1024 * 1024 + 1) : null);
    if (kind === "denied") h.target.getItem.mockImplementation(() => { throw new Error("Denied"); });
    if (kind === "quota") h.target.setItem.mockImplementation(() => { throw new Error("Quota"); });
    if (kind === "missing") h.target.setItem.mockImplementation(() => {});
    if (kind === "substituted") h.target.setItem.mockImplementation(() => { h.target.getItem.mockReturnValue('{"foreign":true}'); });
    expect((await h.controller.submit(h.capture(), h.ticket)).dispatched).toBe(false);
    expect(h.ports.send).not.toHaveBeenCalled();
  });

  it("reserves before admission callbacks can reenter submission", async () => {
    const h = harness(); const capture = h.capture(); let nested: Promise<LegacyEditOutcome> | undefined; let reentered = false;
    const barrier = h.ports.assertWritable;
    h.ports.assertWritable = (id, reservation) => { if (!reentered) { reentered = true; nested = h.controller.submit(capture, h.ticket); } barrier(id, reservation); };
    expect((await h.controller.submit(capture, h.ticket)).status).toBe("confirmed");
    expect(await nested).toMatchObject({ status: "refused", dispatched: false }); expect(h.ports.send).toHaveBeenCalledOnce();
  });

  it("requires the private exact reservation rather than a structurally similar self-exclusion", async () => {
    const h = harness(); const pending = deferred<unknown>(); h.ports.send = vi.fn(() => pending.promise);
    const running = h.controller.submit(h.capture(), h.ticket);
    expect(() => h.controller.assertWritable(h.project.id, {})).toThrow();
    pending.resolve(result(h.project)); await running;
  });

  it("composes modern and legacy write barriers in both directions", async () => {
    const h = harness(); h.modern(true);
    expect((await h.controller.submit(h.capture(), h.ticket)).dispatched).toBe(false); expect(h.ports.send).not.toHaveBeenCalled();
    h.modern(false); const pending = deferred<unknown>(); h.ports.send = vi.fn(() => pending.promise);
    const running = h.controller.submit(h.capture(), h.ticket);
    expect(() => h.ports.assertWritable(h.project.id)).toThrow();
    pending.reject(new Error("lost reply")); await running; expect(() => h.ports.assertWritable(h.project.id)).toThrow();
  });

  it("checks context again after write-ahead publication and durably records proven local no-dispatch", async () => {
    const h = harness(); let calls = 0; const barrier = h.ports.assertWritable;
    h.ports.assertWritable = (id, reservation) => { barrier(id, reservation); if (++calls === 2) h.retire(); };
    expect(await h.controller.submit(h.capture(), h.ticket)).toMatchObject({ status: "not-sent", dispatched: false });
    expect(h.ports.send).not.toHaveBeenCalled(); expect(h.controller.snapshot(h.project.id).records[0].outcome).toBe("not-sent");
  });

  it.each(["revision", "artifact", "lock", "removed", "ticket"])("rejects stale captured %s before HTTP", async change => {
    const h = harness(); const capture = h.capture(); const capturedTicket = h.ticket;
    if (change === "revision") h.setProject({ ...h.project, revision: 8 });
    if (change === "artifact") h.project.entries[0].current_artifact_id = "new";
    if (change === "lock") h.project.entries[0].locked = true;
    if (change === "removed") h.project.entries.splice(0, 1);
    if (change === "ticket") h.retire();
    expect((await h.controller.submit(capture, capturedTicket)).dispatched).toBe(false); expect(h.ports.send).not.toHaveBeenCalled();
  });

  it.each([new Error("network lost"), new DOMException("closed", "AbortError"), Object.assign(new Error("validation HTTP error"), { status: 422 })])("keeps transport/status errors unknown without replay %#", async error => {
    const h = harness(); h.ports.send = vi.fn(() => Promise.reject(error));
    expect(await h.controller.submit(h.capture(), h.ticket)).toMatchObject({ status: "unknown", dispatched: true });
    expect(h.controller.snapshot(h.project.id).records[0].outcome).toBe("unknown");
    expect(() => h.controller.assertWritable(h.project.id)).toThrow();
    const restored = new LegacyEditController(h.journal, h.ports); expect(restored.snapshot(h.project.id).blocked).toBe(true);
    expect(h.ports.send).toHaveBeenCalledOnce();
  });

  it.each([null, {}, { wrong: true }])("keeps missing or malformed direct result unknown %#", async reply => {
    const h = harness(); h.ports.send = vi.fn(() => Promise.resolve(reply));
    expect((await h.controller.submit(h.capture(), h.ticket)).status).toBe("unknown");
    expect(h.ports.acceptResult).not.toHaveBeenCalled();
  });

  it("rejects wrong project/operation results before canonical publication", async () => {
    for (const kind of ["project", "operation", "revision"] as const) {
      const h = harness(); const reply = result(h.project);
      if (kind === "project") reply.project.id = "foreign";
      if (kind === "operation") reply.report.operation = "atom.delete";
      if (kind === "revision") reply.project.revision = h.project.revision;
      h.ports.send = vi.fn(() => Promise.resolve(reply));
      expect((await h.controller.submit(h.capture(), h.ticket)).status).toBe("unknown"); expect(h.ports.acceptResult).not.toHaveBeenCalled();
    }
  });

  it("publishes a late canonical result after Close/ABA without acquiring the new presentation", async () => {
    const h = harness(); const capturedProject = h.project; const pending = deferred<unknown>(); h.ports.send = vi.fn(() => pending.promise);
    const running = h.controller.submit(h.capture(), h.ticket); h.retire(); h.retire();
    pending.resolve(result(capturedProject)); const outcome = await running;
    expect(outcome).toMatchObject({ status: "confirmed", canonicalAccepted: true, presentationCurrent: false });
    expect(h.ports.acceptResult).toHaveBeenCalledOnce(); expect(h.project.revision).toBe(3); expect(h.controller.snapshot(h.project.id).feedback).toBeNull();
  });

  it("confirms a superseded direct result without replacing newer canonical state or feedback", async () => {
    const h = harness(); const before = h.project; const pending = deferred<unknown>(); h.ports.send = vi.fn(() => pending.promise);
    const running = h.controller.submit(h.capture(), h.ticket); h.setProject({ ...h.project, revision: 10 });
    pending.resolve(result(before, 3));
    expect(await running).toMatchObject({ status: "confirmed", canonicalAccepted: false, presentationCurrent: false });
    expect(h.project.revision).toBe(10); expect(h.controller.snapshot(h.project.id).records[0].outcome).toBe("confirmed");
  });

  it("preserves canonical truth and the unknown barrier when confirmation storage fails", async () => {
    const h = harness(); const pending = deferred<unknown>(); h.ports.send = vi.fn(() => pending.promise);
    const running = h.controller.submit(h.capture(), h.ticket);
    h.target.setItem.mockImplementation(() => { throw new Error("quota after HTTP"); }); pending.resolve(result(h.project));
    expect(await running).toMatchObject({ status: "confirmed", canonicalAccepted: true, recoveryRetained: false });
    expect(h.project.revision).toBe(3); expect(h.controller.snapshot(h.project.id).records[0].outcome).toBe("unknown");
    expect(() => h.controller.assertWritable(h.project.id)).toThrow();
  });

  it("does not acknowledge a positively in-flight request", async () => {
    const h = harness(); const pending = deferred<unknown>(); h.ports.send = vi.fn(() => pending.promise);
    const running = h.controller.submit(h.capture(), h.ticket);
    expect(await h.controller.review(h.project.id, h.ticket)).toBeNull();
    expect(h.controller.acknowledgeRecovery(h.project.id, h.controller.recoveryOwner(h.project.id), h.ticket)).toBe(false);
    expect(h.ports.refreshContext).not.toHaveBeenCalled(); pending.reject(new Error("lost")); await running;
  });

  it("requires fresh project/history review, retains unknown claim, and never auto-resends", async () => {
    const h = harness(encoded([record()]));
    const review = await h.controller.review(h.project.id, h.ticket); expect(review).not.toBeNull();
    expect(review?.current).toMatchObject({ revision: 2, checkpointRevision: 1, undo: "Import structures", redo: null,
      targets: [{ entryId: "protein", artifactId: "current-protein", locked: false }] });
    expect(h.controller.acknowledgeRecovery(h.project.id, review!.owner, h.ticket)).toBe(true);
    expect(h.controller.snapshot(h.project.id).records[0]).toMatchObject({ outcome: "unknown", acknowledged: review!.current });
    expect(h.controller.snapshot(h.project.id).blocked).toBe(false); expect(h.ports.send).not.toHaveBeenCalled();
    const restored = new LegacyEditController(h.journal, h.ports); expect(restored.snapshot(h.project.id).blocked).toBe(false);
    expect((await h.controller.submit(h.capture(), h.ticket)).status).toBe("confirmed"); expect(h.ports.send).toHaveBeenCalledOnce();
  });

  it.each(["revision", "artifact", "lock", "history", "ticket", "owners"])("invalidates review on changed %s before acknowledgment", async change => {
    const h = harness(encoded([record()])); const review = await h.controller.review(h.project.id, h.ticket);
    if (change === "revision") h.setProject({ ...h.project, revision: 3 });
    if (change === "artifact") h.project.entries[0].current_artifact_id = "other";
    if (change === "lock") h.project.entries[0].locked = true;
    if (change === "history") h.project.history.undo_description = "Other operation";
    if (change === "ticket") h.retire();
    if (change === "owners") h.target.setItem("key", encoded([record(), record(h.project, "new") ]));
    expect(h.controller.acknowledgeRecovery(h.project.id, review!.owner, h.ticket)).toBe(false);
    expect(() => h.controller.assertWritable(h.project.id)).toThrow();
  });

  it.each(["write", "readback", "unavailable"])("keeps barrier when continuation persistence %s fails", async change => {
    const h = harness(encoded([record()])); const review = await h.controller.review(h.project.id, h.ticket);
    if (change === "write") h.target.setItem.mockImplementation(() => { throw new Error("quota"); });
    if (change === "readback") h.target.setItem.mockImplementation(() => {});
    if (change === "unavailable") h.target.getItem.mockImplementation(() => { throw new Error("denied"); });
    expect(h.controller.acknowledgeRecovery(h.project.id, review!.owner, h.ticket)).toBe(false); expect(() => h.controller.assertWritable(h.project.id)).toThrow();
  });

  it("keeps refresh failure and missing-target observations distinct from a receipt", async () => {
    const h = harness(encoded([record()])); h.ports.refreshContext = vi.fn(() => Promise.reject(new Error("offline")));
    expect(await h.controller.review(h.project.id, h.ticket)).toBeNull(); expect(h.controller.snapshot(h.project.id).blocked).toBe(true);
    h.project.entries.splice(0, 1); h.ports.refreshContext = vi.fn(() => Promise.resolve({ project: h.project, contextKey: "visit-1" }));
    const review = await h.controller.review(h.project.id, h.ticket); expect(review?.current.targets).toEqual([{ entryId: "protein", artifactId: null, locked: null }]);
    expect(h.controller.snapshot(h.project.id).records[0].outcome).toBe("unknown");
  });

  it("repairs corrupt information only through durable project-specific review while retaining valid claims", async () => {
    const raw = JSON.stringify({ schemaVersion: 1, records: [record(), { broken: true }], uncertainty: null }); const h = harness(raw);
    expect(h.target.raw()).toBe(raw); expect(h.controller.snapshot(h.project.id).blocked).toBe(true); expect(h.controller.snapshot("other").blocked).toBe(true);
    const review = await h.controller.review(h.project.id, h.ticket); expect(review).not.toBeNull();
    expect(h.controller.acknowledgeRecovery(h.project.id, review!.owner, h.ticket)).toBe(true);
    expect(h.controller.snapshot(h.project.id).records[0].outcome).toBe("unknown");
    const restored = new LegacyEditController(h.journal, h.ports);
    expect(restored.snapshot(h.project.id).blocked).toBe(false); expect(restored.snapshot("other").blocked).toBe(true);
    const read = h.journal.read(); expect(read.kind === "ready" && read.envelope.uncertainty?.outcome).toBe("unknown");
    expect(h.ports.send).not.toHaveBeenCalled();
  });

  it("refuses capacity without evicting or truncating any unknown claim", async () => {
    const originals = Array.from({ length: 64 }, (_, i) => record({ ...molecularProject(), id: `other-${i}` }, `unknown-${i}`));
    const h = harness(encoded(originals));
    expect((await h.controller.submit(h.capture(), h.ticket)).dispatched).toBe(false); expect(h.ports.send).not.toHaveBeenCalled();
    expect(h.target.raw()).toBe(encoded(originals));
  });

  it("merges newly discovered claims before writing rather than replacing their owner set", async () => {
    const h = harness(); const foreign = record({ ...molecularProject(), id: "another-project" }, "foreign");
    const barrier = h.ports.assertWritable; let changed = false;
    h.ports.assertWritable = (id, reservation) => { if (!changed) { changed = true; h.target.setItem("key", encoded([foreign])); } barrier(id, reservation); };
    expect((await h.controller.submit(h.capture(), h.ticket)).status).toBe("confirmed");
    const read = h.journal.read(); expect(read.kind === "ready" && read.envelope.records.find(row => row.id === "foreign")).toEqual(foreign);
  });

  it("retires cached feedback on a new presentation visit without another dispatch", async () => {
    const h = harness(); await h.controller.submit(h.capture(), h.ticket);
    expect(h.controller.snapshot(h.project.id).feedback).not.toBeNull();
    h.retire(); expect(h.controller.snapshot(h.project.id).feedback).toBeNull();
    expect(h.ports.send).toHaveBeenCalledOnce();
  });

  it("does not erase a newer retained unknown claim when an older reply arrives", async () => {
    const h = harness(); const oldProject = h.project; const old = deferred<unknown>(); h.ports.send = vi.fn(() => old.promise);
    const first = h.controller.submit(h.capture(), h.ticket);
    const next = deferred<unknown>(); const otherPorts: LegacyEditPorts = { ...h.ports, send: vi.fn(() => next.promise) };
    const restored = new LegacyEditController(h.journal, otherPorts, () => "newer-record");
    otherPorts.assertWritable = (id, reservation) => { restored.assertWritable(id, reservation); };
    const review = await restored.review(h.project.id, h.ticket);
    expect(restored.acknowledgeRecovery(h.project.id, review!.owner, h.ticket)).toBe(true);
    const newer = restored.submit(h.capture(), h.ticket);
    old.resolve(result(oldProject)); expect((await first).status).toBe("confirmed");
    const read = h.journal.read(); expect(read.kind === "ready" && read.envelope.records).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "newer-record", outcome: "unknown" }), expect.objectContaining({ outcome: "confirmed" }),
    ]));
    expect(restored.snapshot(h.project.id).pending).toBe(true);
    next.reject(new Error("newer reply lost")); expect((await newer).status).toBe("unknown");
  });

  it("rechecks current context after storage is reread for acknowledgment", async () => {
    const h = harness(encoded([record()])); const review = await h.controller.review(h.project.id, h.ticket);
    const read = h.target.getItem.getMockImplementation()!;
    h.target.getItem.mockImplementationOnce(value => { h.setProject({ ...h.project, revision: 4 }); return read(value); });
    expect(h.controller.acknowledgeRecovery(h.project.id, review!.owner, h.ticket)).toBe(false);
    expect(h.controller.snapshot(h.project.id).blocked).toBe(true);
  });

  it("does not replace oversized unrecoverable information with a smaller empty claim set", async () => {
    const raw = "x".repeat(1024 * 1024 + 1); const h = harness(raw);
    const review = await h.controller.review(h.project.id, h.ticket);
    expect(h.controller.acknowledgeRecovery(h.project.id, review!.owner, h.ticket)).toBe(false);
    expect(h.target.raw()).toBe(raw); expect(h.target.setItem).not.toHaveBeenCalled();
  });

  it("gates final feedback after notification reentry and later canonical supersession", async () => {
    const h = harness(); let closed = false;
    h.controller.subscribe(() => { if (!closed && !h.controller.snapshot(h.project.id).pending) { closed = true; h.retire(); } });
    expect(await h.controller.submit(h.capture(), h.ticket)).toMatchObject({ status: "confirmed", presentationCurrent: false });
    expect(h.controller.snapshot(h.project.id).feedback).toBeNull();
    const second = await h.controller.submit(h.capture(), h.ticket);
    expect(second).toMatchObject({ status: "confirmed", presentationCurrent: true });
    if (second.status === "confirmed") {
      expect(h.controller.isPresentationCurrent(second.recordId, h.ticket)).toBe(true);
      h.setProject({ ...h.project, revision: h.project.revision + 1 });
      expect(h.controller.isPresentationCurrent(second.recordId, h.ticket)).toBe(false);
      expect(h.controller.snapshot(h.project.id).feedback).toBeNull();
    }
  });

  it("dispatches and confirms the existing protein family with its complete direct report", async () => {
    const h = harness();
    const capture = captureLegacyEdit(h.project, "protein", { family: "protein", edit: { operation: "protein.hydrogen.add", residue_ids: [0, 3], ph: 0 } });
    const ligand = result(h.project);
    const reply: ProteinEditResult = { ...ligand, report: { ...ligand.report, operation: "protein.hydrogen.add",
      changed_residue_ids: [0, 3], deleted_residue_ids: [], changed_chain_ids: [], deleted_chain_ids: [] } };
    h.ports.send = vi.fn<LegacyEditPorts["send"]>(value => { expect(value.intent).toEqual(capture.intent); return Promise.resolve(reply); });
    expect(await h.controller.submit(capture, h.ticket)).toMatchObject({ status: "confirmed", recoveryRetained: true });
    expect(h.controller.snapshot(h.project.id).records[0].capture.intent).toEqual(capture.intent);
  });

  it("keeps actual direct-result warnings transient rather than persisting the project or warnings", async () => {
    const h = harness(); const reply = result(h.project);
    reply.warnings = [{ code: "synthetic-warning", message: "Synthetic placement warning for this response", severity: "warning", operation: "hydrogen.add", field: null, blocking: false }];
    h.ports.send = vi.fn(() => Promise.resolve(reply));
    expect((await h.controller.submit(h.capture(), h.ticket)).status).toBe("confirmed");
    expect(h.controller.snapshot(h.project.id).feedback?.result.warnings).toEqual(reply.warnings);
    expect(h.target.raw()).not.toContain(reply.warnings[0].message); expect(h.target.raw()).not.toContain('"warnings":');
  });

  it.each(["removed-target", "no-entries", "duplicate-target", "null-artifact", "empty-artifact", "blank-artifact", "same-artifact"])("keeps direct %s reply unknown and does not publish it", async kind => {
    const h = harness(); const reply = result(h.project);
    if (kind === "removed-target") reply.project.entries = reply.project.entries.filter(entry => entry.id !== "protein");
    if (kind === "no-entries") reply.project.entries = [];
    if (kind === "duplicate-target") reply.project.entries.push({ ...reply.project.entries[0] });
    if (kind === "null-artifact") reply.project.entries[0].current_artifact_id = null;
    if (kind === "empty-artifact") reply.project.entries[0].current_artifact_id = "";
    if (kind === "blank-artifact") reply.project.entries[0].current_artifact_id = "   ";
    if (kind === "same-artifact") reply.project.entries[0].current_artifact_id = h.project.entries[0].current_artifact_id;
    h.ports.send = vi.fn(() => Promise.resolve(reply));
    expect((await h.controller.submit(h.capture(), h.ticket)).status).toBe("unknown");
    expect(h.ports.acceptResult).not.toHaveBeenCalled(); expect(h.controller.snapshot(h.project.id).records[0].outcome).toBe("unknown");
  });

  const invalidNew: LegacyEditIntent[] = [
    { family: "ligand", edit: { operation: "coordinates.cleanup", force_field: "auto", max_iterations: 0, atom_ids: null } },
    { family: "ligand", edit: { operation: "coordinates.cleanup", force_field: "auto", max_iterations: 10001, atom_ids: null } },
    { family: "protein", edit: { operation: "protein.hydrogen.add", residue_ids: null, ph: -0.01 } },
    { family: "protein", edit: { operation: "protein.hydrogen.add", residue_ids: null, ph: 14.01 } },
    { family: "protein", edit: { operation: "protein.residue.renumber", chain_id: 0, start: 0, step: 0 } },
  ];
  it.each(invalidNew)("refuses new out-of-bound dispatch before HTTP while retaining historical unknown intent %#", async intent => {
    const h = harness(); const historical = structuredClone(record()); historical.capture.intent = intent; historical.capture.scope = legacyEditScope(intent);
    expect(parseNewLegacyEditIntent(intent)).toBeNull();
    expect((await h.controller.submit(historical.capture, h.ticket)).dispatched).toBe(false); expect(h.ports.send).not.toHaveBeenCalled();
    const restored = harness(encoded([historical]));
    expect(restored.controller.snapshot(restored.project.id).records[0].capture.intent).toEqual(intent);
    expect(restored.controller.snapshot(restored.project.id).blocked).toBe(true);
    restored.controller.reloadJournal(); expect(restored.ports.send).not.toHaveBeenCalled();
  });

  it.each([
    { family: "ligand", edit: { operation: "coordinates.cleanup", force_field: "auto", max_iterations: 1, atom_ids: null } },
    { family: "ligand", edit: { operation: "coordinates.cleanup", force_field: "mmff", max_iterations: 10000, atom_ids: [1] } },
    { family: "protein", edit: { operation: "protein.hydrogen.add", residue_ids: null, ph: 0 } },
    { family: "protein", edit: { operation: "protein.hydrogen.add", residue_ids: [0], ph: 14 } },
    { family: "protein", edit: { operation: "protein.residue.renumber", chain_id: 0, start: 0, step: -2 } },
  ] satisfies LegacyEditIntent[])("admits exact inclusive dispatch bounds and signed numbering %#", async intent => {
    const h = harness(); h.ports.send = vi.fn(() => Promise.reject(new Error("synthetic lost reply")));
    const capture = captureLegacyEdit(h.project, "protein", intent);
    expect((await h.controller.submit(capture, h.ticket)).status).toBe("unknown"); expect(h.ports.send).toHaveBeenCalledOnce();
  });

  const fallbackWarning = { code: "force_field_fallback", message: "Synthetic faithful fallback observation", severity: "info" as const,
    operation: "coordinates.cleanup", field: "force_field", blocking: false };
  const convergenceWarning = { code: "minimization_not_converged", message: "Synthetic faithful convergence observation", severity: "warning" as const,
    operation: "coordinates.cleanup", field: "coordinates", blocking: false };
  it.each([
    { requested: "auto", actual: "MMFF", converged: true, warnings: [] },
    { requested: "auto", actual: "UFF", converged: true, warnings: [fallbackWarning] },
    { requested: "auto", actual: "UFF", converged: false, warnings: [fallbackWarning, convergenceWarning] },
    { requested: "mmff", actual: "MMFF", converged: true, warnings: [] },
    { requested: "uff", actual: "UFF", converged: false, warnings: [convergenceWarning] },
  ] as const)("confirms faithful cleanup $requested/$actual with complete actual warnings", async value => {
    const h = harness(); const capture = captureLegacyEdit(h.project, "protein", { family: "ligand", edit: {
      operation: "coordinates.cleanup", force_field: value.requested, max_iterations: 100, atom_ids: null } });
    const reply = result(h.project); reply.report = { ...reply.report, operation: "coordinates.cleanup", force_field: value.actual, converged: value.converged };
    reply.warnings = [...value.warnings]; h.ports.send = vi.fn(() => Promise.resolve(reply));
    expect(await h.controller.submit(capture, h.ticket)).toMatchObject({ status: "confirmed", recoveryRetained: true });
    expect(h.controller.snapshot(h.project.id).feedback?.result.warnings).toEqual([...value.warnings]);
    expect(h.target.raw()).not.toContain("Synthetic faithful");
  });

  it.each(["null-method", "null-convergence", "wrong-mmff", "wrong-uff", "missing-fallback", "missing-convergence",
    "wrong-warning-operation", "wrong-warning-field", "wrong-warning-severity", "contradictory-fallback", "contradictory-convergence"])("keeps inconsistent cleanup %s reply unknown", async kind => {
    const h = harness();
    const requested = kind === "wrong-mmff" ? "mmff" : kind === "wrong-uff" ? "uff" : "auto";
    const capture = captureLegacyEdit(h.project, "protein", { family: "ligand", edit: { operation: "coordinates.cleanup", force_field: requested, max_iterations: 100, atom_ids: null } });
    const reply = result(h.project); reply.report = { ...reply.report, operation: "coordinates.cleanup", force_field: "UFF", converged: false };
    reply.warnings = [{ ...fallbackWarning }, { ...convergenceWarning }];
    if (kind === "null-method") reply.report.force_field = null;
    if (kind === "null-convergence") reply.report.converged = null;
    if (kind === "wrong-uff") reply.report.force_field = "MMFF";
    if (kind === "missing-fallback") reply.warnings.shift();
    if (kind === "missing-convergence") reply.warnings.pop();
    if (kind === "wrong-warning-operation") reply.warnings[0].operation = "hydrogen.add";
    if (kind === "wrong-warning-field") reply.warnings[0].field = "other";
    if (kind === "wrong-warning-severity") reply.warnings[0].severity = "warning";
    if (kind === "contradictory-fallback") reply.report.force_field = "MMFF";
    if (kind === "contradictory-convergence") reply.report.converged = true;
    h.ports.send = vi.fn(() => Promise.resolve(reply));
    expect((await h.controller.submit(capture, h.ticket)).status).toBe("unknown"); expect(h.ports.acceptResult).not.toHaveBeenCalled();
  });

  it.each(["corrupt-to-empty", "removed-marker", "different-marker"])("keeps observed unknown information sticky and reviewable after %s", async kind => {
    const marker: LegacyJournalUncertainty = { id: "persisted-marker", reason: "unreadable-legacy-edit-information", outcome: "unknown", acknowledgedProjects: [] };
    const h = harness(kind === "corrupt-to-empty" ? "{broken" : JSON.stringify({ schemaVersion: 1, records: [], uncertainty: marker }));
    const next = { schemaVersion: 1, records: [], uncertainty: kind === "different-marker" ? { ...marker, id: "other-marker" } : null };
    h.target.setItem("key", JSON.stringify(next)); h.controller.reloadJournal();
    expect(h.controller.snapshot(h.project.id).blocked).toBe(true); expect(h.controller.snapshot("other").blocked).toBe(true);
    const owner = h.controller.recoveryOwner(h.project.id); h.controller.reloadJournal();
    expect(h.controller.recoveryOwner(h.project.id)).toBe(owner);
    expect(() => h.controller.assertWritable(h.project.id)).toThrow(); expect(h.controller.recoveryOwner(h.project.id)).toBe(owner);
    const review = await h.controller.review(h.project.id, h.ticket); expect(review).not.toBeNull();
    expect(h.controller.acknowledgeRecovery(h.project.id, review!.owner, h.ticket)).toBe(true);
    expect(h.controller.snapshot(h.project.id).blocked).toBe(false); expect(h.controller.snapshot("other").blocked).toBe(true);
    h.controller.reloadJournal(); expect(h.controller.snapshot(h.project.id).blocked).toBe(false);
    const restored = new LegacyEditController(h.journal, h.ports); expect(restored.snapshot(h.project.id).blocked).toBe(false);
    expect(restored.snapshot("other").blocked).toBe(true); expect(h.ports.send).not.toHaveBeenCalled();
  });

  it("ordinary same-marker reads intersect acknowledgments and cannot grant newly added or changed reviews", () => {
    const reviewed = { revision: 2, checkpointRevision: 1, targets: [], undo: "Import structures", redo: null };
    const marker: LegacyJournalUncertainty = { id: "observed", reason: "unreadable-legacy-edit-information", outcome: "unknown",
      acknowledgedProjects: [{ projectId: "project-1", review: reviewed }] };
    const h = harness(JSON.stringify({ schemaVersion: 1, records: [], uncertainty: marker }));
    expect(h.controller.snapshot(h.project.id).blocked).toBe(false);
    h.target.setItem("key", JSON.stringify({ schemaVersion: 1, records: [], uncertainty: { ...marker,
      acknowledgedProjects: [...marker.acknowledgedProjects, { projectId: "other", review: reviewed }] } }));
    h.controller.reloadJournal(); expect(h.controller.snapshot(h.project.id).blocked).toBe(false); expect(h.controller.snapshot("other").blocked).toBe(true);
    h.target.setItem("key", JSON.stringify({ schemaVersion: 1, records: [], uncertainty: { ...marker,
      acknowledgedProjects: [{ projectId: h.project.id, review: { ...reviewed, revision: 3 } }] } }));
    h.controller.reloadJournal(); expect(h.controller.snapshot(h.project.id).blocked).toBe(true);
    h.target.setItem("key", JSON.stringify({ schemaVersion: 1, records: [], uncertainty: marker }));
    h.controller.reloadJournal(); expect(h.controller.snapshot(h.project.id).blocked).toBe(true);
  });

  it("a different marker cannot transfer prior or incoming project acknowledgments", async () => {
    const reviewed = { revision: 2, checkpointRevision: 1, targets: [], undo: "Import structures", redo: null };
    const marker: LegacyJournalUncertainty = { id: "first", reason: "unreadable-legacy-edit-information", outcome: "unknown",
      acknowledgedProjects: [{ projectId: "project-1", review: reviewed }] };
    const h = harness(JSON.stringify({ schemaVersion: 1, records: [], uncertainty: marker }));
    h.target.setItem("key", JSON.stringify({ schemaVersion: 1, records: [], uncertainty: { ...marker, id: "second" } }));
    h.controller.reloadJournal(); expect(h.controller.snapshot(h.project.id).blocked).toBe(true);
    const owner = h.controller.recoveryOwner(h.project.id); h.controller.reloadJournal(); expect(h.controller.recoveryOwner(h.project.id)).toBe(owner);
    const review = await h.controller.review(h.project.id, h.ticket);
    expect(h.controller.acknowledgeRecovery(h.project.id, review!.owner, h.ticket)).toBe(true);
    h.controller.reloadJournal(); expect(h.controller.snapshot(h.project.id).blocked).toBe(false);
  });

  it("contains UI listener exceptions without changing a confirmed applied result", async () => {
    const h = harness(); h.controller.subscribe(() => { throw new Error("UI failed"); });
    expect((await h.controller.submit(h.capture(), h.ticket)).status).toBe("confirmed"); expect(h.project.revision).toBe(3);
  });
});
