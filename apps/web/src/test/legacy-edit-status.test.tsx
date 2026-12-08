import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LigandEditResult } from "../api/types";
import type { LegacyEditJournalRecord, LegacyEditSnapshot, LegacyPersistedReview } from "../editing/legacyEdit";
import { LegacyEditStatus, type LegacyEditStatusProps } from "../components/LegacyEditStatus";
import { molecularProject } from "./molecular-fixtures";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
function record(id = "local-record"): LegacyEditJournalRecord {
  return { version: 1, id, capture: { projectId: "captured-project", entryId: "entry-7", artifactId: "captured-artifact", expectedRevision: 0,
    targetLabel: "Duplicate (entry-7)", intent: { family: "ligand", edit: { operation: "hydrogen.remove", atom_ids: [3, 7] } }, scope: { kind: "atoms", ids: [3, 7] } },
    outcome: "unknown", confirmation: null, acknowledged: null };
}
function reviewed(): LegacyPersistedReview {
  return { revision: 0, checkpointRevision: 0, targets: [{ entryId: "entry-7", artifactId: "actual-current-artifact", locked: false }], undo: "Remove hydrogen", redo: null };
}
function snapshot(patch: Partial<LegacyEditSnapshot> = {}): LegacyEditSnapshot {
  return { records: [record()], pending: false, blocked: true, canReview: true, recovery: { kind: "ready", uncertainty: null }, review: null, error: null, feedback: null, ...patch };
}
function props(value = snapshot()): LegacyEditStatusProps {
  return { snapshot: value, onReview: vi.fn(() => Promise.resolve()), onContinue: vi.fn(), onReload: vi.fn(), projectLabel: "Current project" };
}
const reviewBinding = () => ({ owner: "captured-owner-set", contextKey: "current-context", current: reviewed() });

describe("controlled unreceipted edit status", () => {
  it("renders no status or actions for an idle empty snapshot", () => {
    const state = props(snapshot({ records: [], blocked: false, canReview: false, recovery: { kind: "absent", uncertainty: null } }));
    const view = render(<LegacyEditStatus {...state} />); expect(view.container).toBeEmptyDOMElement();
    expect(state.onReview).not.toHaveBeenCalled(); expect(state.onContinue).not.toHaveBeenCalled(); expect(state.onReload).not.toHaveBeenCalled();
  });

  it("shows unknown outcome without receipt checks, retry claims or automatic continuation", async () => {
    const state = props(), user = userEvent.setup(); render(<LegacyEditStatus {...state} />);
    expect(screen.getByRole("status")).toHaveTextContent("Status unknown");
    expect(screen.getByText(/It may still arrive/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /check|retry|not applied/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue from reviewed state" })).not.toBeInTheDocument();
    expect(state.onReview).not.toHaveBeenCalled(); expect(state.onContinue).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Review captured project/history" }));
    expect(state.onReview).toHaveBeenCalledOnce(); expect(state.onContinue).not.toHaveBeenCalled();
    expect(state.snapshot.records[0].outcome).toBe("unknown");
  });

  it("keeps pending application separate from review and continuation, with no inferred target", async () => {
    const state = props(snapshot({ pending: true, canReview: true, review: reviewBinding() })), user = userEvent.setup();
    const view = render(<LegacyEditStatus {...state} />);
    expect(screen.getByRole("status")).toHaveTextContent("Applying to Duplicate (entry-7)…");
    expect(screen.getByText("You can close this tool.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Review captured project/history" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Review captured project/history" }));
    expect(screen.queryByRole("button", { name: "Continue from reviewed state" })).not.toBeInTheDocument();
    expect(state.onReview).not.toHaveBeenCalled(); expect(state.onContinue).not.toHaveBeenCalled();
    state.snapshot = snapshot({ pending: true, records: [], canReview: false }); view.rerender(<LegacyEditStatus {...state} />);
    expect(screen.getByRole("status")).toHaveTextContent("Applying edit…");
    expect(screen.queryByText(/Applying to Duplicate/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reload recovery information" })); expect(state.onReload).not.toHaveBeenCalled();
  });

  it.each(["unavailable", "invalid"] as const)("shows %s recovery and calls only the explicit reload action", async kind => {
    const state = props(snapshot({ records: [], canReview: false, recovery: { kind, uncertainty: null }, error: "Recovery readback needs attention." })), user = userEvent.setup();
    render(<LegacyEditStatus {...state} />);
    expect(screen.getByRole("status")).toHaveTextContent("Status unknown");
    expect(screen.getByRole("alert")).toHaveTextContent("Recovery readback needs attention.");
    expect(screen.getByRole("button", { name: "Review current project/history" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Reload recovery information" }));
    expect(state.onReload).toHaveBeenCalledOnce(); expect(state.onReview).not.toHaveBeenCalled(); expect(state.onContinue).not.toHaveBeenCalled();
  });

  it("reviews current project/history honestly when earlier identity is unavailable", async () => {
    const state = props(snapshot({ records: [], recovery: { kind: "ready", uncertainty: { id: "unknown-information", reason: "unreadable-legacy-edit-information", outcome: "unknown", acknowledgedProjects: [] } } })), user = userEvent.setup();
    const view = render(<LegacyEditStatus {...state} />);
    expect(screen.getByText("Earlier edit identity is unavailable.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Review current project/history" }));
    expect(state.onReview).toHaveBeenCalledOnce(); expect(state.onContinue).not.toHaveBeenCalled();
    const review = reviewBinding(); review.current.targets = [];
    state.snapshot = { ...state.snapshot, review }; view.rerender(<LegacyEditStatus {...state} />);
    expect(screen.getByText(/No earlier target identity is available/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Continue from reviewed state" })).toBeEnabled();
  });

  it("shows exact reviewed revision, checkpoint, artifact, locks and history before a separate continuation", async () => {
    const state = props(snapshot({ review: reviewBinding() })), user = userEvent.setup();
    state.snapshot.review!.current.targets.push({ entryId: "missing-entry", artifactId: null, locked: null }, { entryId: "locked-entry", artifactId: "locked-artifact", locked: true });
    render(<LegacyEditStatus {...state} />);
    const review = screen.getByRole("region", { name: "Reviewed current project and history" });
    expect(review).toHaveTextContent("Reviewed revision 0 · checkpoint revision 0.");
    expect(review).toHaveTextContent("Current artifact: actual-current-artifact"); expect(review).toHaveTextContent("Unlocked.");
    expect(review).toHaveTextContent("Locked."); expect(review).toHaveTextContent("Lock state unavailable.");
    expect(review).toHaveTextContent("Target absent or current structure unavailable."); expect(review).toHaveTextContent("Next undo: Remove hydrogen. Next redo: None.");
    expect(review).toHaveTextContent("The earlier outcome remains unknown."); expect(state.onContinue).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Continue from reviewed state" }));
    expect(state.onContinue).toHaveBeenCalledOnce(); expect(state.onReview).not.toHaveBeenCalled();
    expect(state.snapshot.records[0].acknowledged).toBeNull();
  });

  it("retires a changed review instead of allowing a retained button to acknowledge new state", () => {
    const state = props(snapshot({ review: reviewBinding() })); const view = render(<LegacyEditStatus {...state} />);
    const old = screen.getByRole("button", { name: "Continue from reviewed state" });
    state.snapshot = { ...state.snapshot, review: null, error: "Project changed — review again." }; view.rerender(<LegacyEditStatus {...state} />);
    expect(screen.queryByRole("button", { name: "Continue from reviewed state" })).not.toBeInTheDocument();
    fireEvent.click(old); expect(state.onContinue).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Project changed — review again.");
  });

  it("keeps acknowledged unknown outcomes visible without recreating a blocking review", async () => {
    const retained = record(); retained.acknowledged = reviewed();
    const state = props(snapshot({ records: [retained], blocked: false, canReview: false })), user = userEvent.setup();
    render(<LegacyEditStatus {...state} />);
    expect(screen.getByRole("status")).toHaveTextContent("Earlier outcome remains unknown");
    expect(screen.queryByRole("button", { name: /Review.*history/ })).not.toBeInTheDocument();
    await user.click(screen.getByText("Earlier edit records (1)"));
    expect(await screen.findByText(/Reviewed continuation retained at revision 0/)).toBeVisible();
    expect(state.onContinue).not.toHaveBeenCalled();
  });

  it("shows locally proven not-submitted records without asserting a server not-applied outcome", async () => {
    const retained = record(); retained.outcome = "not-sent";
    const state = props(snapshot({ records: [retained], blocked: false, canReview: false })), user = userEvent.setup();
    render(<LegacyEditStatus {...state} />); await user.click(screen.getByText("Earlier edit records (1)"));
    expect(await screen.findByText("Not submitted.")).toBeVisible();
    expect(screen.queryByText(/Not applied/i)).not.toBeInTheDocument();
  });

  it("retains actual method, nonconvergence and complete warning messages across canonical feedback updates", async () => {
    const state = props(snapshot()), user = userEvent.setup(); const view = render(<LegacyEditStatus {...state} />);
    const project = { ...molecularProject([]), revision: 17 };
    const result: LigandEditResult = { project, report: { operation: "coordinates.cleanup", created_atom_ids: [], created_bond_ids: [], deleted_atom_ids: [], deleted_bond_ids: [], changed_atom_ids: [], force_field: "UFF", converged: false },
      warnings: [{ code: "cleanup_limit", operation: "coordinates.cleanup", field: null, severity: "warning", blocking: false, message: "Auto used UFF; the iteration limit was reached." }] };
    const confirmed = { ...record(), outcome: "confirmed" as const, confirmation: { revision: 17, artifactId: "new-artifact" } };
    state.snapshot = snapshot({ records: [confirmed], blocked: false, canReview: false, feedback: { recordId: confirmed.id, result } });
    view.rerender(<LegacyEditStatus {...state} />);
    const region = screen.getByRole("region", { name: "Confirmed captured edit result" });
    expect(region).toHaveTextContent("Confirmed revision 17."); expect(region).toHaveTextContent("UFF"); expect(region).toHaveTextContent("Not converged");
    await user.click(within(region).getByText("Warnings (1)"));
    expect(screen.getByText("Auto used UFF; the iteration limit was reached.")).toBeVisible();
    state.snapshot = { ...state.snapshot, records: [...state.snapshot.records] }; view.rerender(<LegacyEditStatus {...state} />);
    expect(screen.getByText("Auto used UFF; the iteration limit was reached.")).toBeVisible();
    expect(state.onReview).not.toHaveBeenCalled(); expect(state.onContinue).not.toHaveBeenCalled();
    result.report.force_field = null; result.report.converged = null; state.snapshot = { ...state.snapshot, feedback: { recordId: confirmed.id, result } };
    view.rerender(<LegacyEditStatus {...state} />); expect(within(region).getAllByText("Unavailable")).toHaveLength(2);
    expect(within(region).queryByText("Converged")).not.toBeInTheDocument();
  });

  it("lazily mounts every exact retained parameter only for an explicitly opened record", async () => {
    const retained = record(); const ids = Array.from({ length: 20000 }, (_, index) => index + 3);
    retained.capture.intent = { family: "ligand", edit: { operation: "bond.rotate", bond_id: 47, movable_atom_ids: ids, angle_degrees: -90 } };
    retained.capture.scope = { kind: "bond", bondId: 47, movableAtomIds: ids };
    const state = props(snapshot({ records: [retained] })), stringify = vi.spyOn(JSON, "stringify"), user = userEvent.setup();
    render(<LegacyEditStatus {...state} />);
    const serialized = () => stringify.mock.calls.filter(([value]) => value === retained.capture);
    expect(serialized()).toHaveLength(0); expect(screen.queryByText("Exact retained intent")).not.toBeInTheDocument();
    await user.click(screen.getByText("Earlier edit records (1)"));
    expect(await screen.findByText("Bond 47 · moving atoms (20000)")).toBeVisible(); expect(serialized()).toHaveLength(0);
    await user.click(screen.getByText("Exact retained intent"));
    const pre = await screen.findByLabelText(`Retained intent for ${retained.id}`);
    expect(JSON.parse(pre.textContent ?? "null")).toEqual(retained.capture); expect(serialized()).toHaveLength(1);
    await user.click(screen.getByText("Earlier edit records (1)"));
    await waitFor(() => expect(screen.queryByLabelText(`Retained intent for ${retained.id}`)).not.toBeInTheDocument());
    await user.click(screen.getByText("Earlier edit records (1)"));
    await screen.findByText("Exact retained intent"); expect(serialized()).toHaveLength(1);
    expect(screen.queryByLabelText(`Retained intent for ${retained.id}`)).not.toBeInTheDocument();
  });
});
