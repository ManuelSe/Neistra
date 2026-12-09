import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SelectionTools, type SelectionToolsDraft, type SelectionToolsProps } from "../components/SelectionTools";

const initialResizeObserver = globalThis.ResizeObserver;

afterEach(() => { cleanup(); document.querySelectorAll("[data-application-notice]").forEach(node => node.remove()); vi.restoreAllMocks(); vi.unstubAllGlobals(); globalThis.ResizeObserver = initialResizeObserver; });
function props(): SelectionToolsProps {
  return { open: true, visit: {}, draft: { mode: "replace", field: "atom_name", value: "CA", distance: "4", distanceGranularity: "atom" },
    onDraftChange: vi.fn(), counts: { atoms: 3, residues: null, chains: null, structures: 1 }, hasEntries: true,
    pickingGranularity: "atom", onPicking: vi.fn(), busy: false, onClose: vi.fn(), onCancel: vi.fn(), onClear: vi.fn(), onInvert: vi.fn(),
    onExpand: vi.fn(), onPredicate: vi.fn(), onWithin: vi.fn(), onReturnFocus: vi.fn() };
}
function Controlled({ state }: { state: SelectionToolsProps }) {
  const [draft, setDraft] = useState(state.draft);
  return <SelectionTools {...state} draft={draft} onDraftChange={next => { state.onDraftChange(next); setDraft(next); }} />;
}

describe("controlled selection tools", () => {
  it("keeps notice clearance, focused draft and viewport bounds through notice growth and removal", () => {
    const observers: { callback: ResizeObserverCallback; targets: Set<Element>; observer: ResizeObserver }[] = [];
    globalThis.ResizeObserver = class implements ResizeObserver {
      targets = new Set<Element>();
      constructor(callback: ResizeObserverCallback) { observers.push({ callback, targets: this.targets, observer: this }); }
      observe(target: Element) { this.targets.add(target); }
      unobserve(target: Element) { this.targets.delete(target); }
      disconnect() { this.targets.clear(); }
    };
    const viewport = Object.assign(new EventTarget(), { width: 320, height: 360, offsetLeft: 12, offsetTop: 20 });
    vi.stubGlobal("visualViewport", viewport);
    const notice = document.createElement("div"); notice.dataset.applicationNotice = ""; document.body.append(notice);
    let noticeBottom = 156;
    vi.spyOn(notice, "getBoundingClientRect").mockImplementation(() => new DOMRect(24, 80, 280, noticeBottom - 80));
    const state = { ...props(), noticeVisible: true }, view = render(<SelectionTools {...state} />);
    const panel = screen.getByRole("dialog", { name: "Selection tools" }), input = screen.getByLabelText("Value");
    expect(panel.style.getPropertyValue("--selection-tools-top")).toBe("164px");
    expect(panel.style.getPropertyValue("--selection-tools-height")).toBe("208px");
    expect(observers.some(observer => observer.targets.has(notice))).toBe(true);
    act(() => input.focus());
    noticeBottom = 200;
    act(() => { for (const item of observers) if (item.targets.has(notice)) item.callback([], item.observer); });
    expect(panel.style.getPropertyValue("--selection-tools-top")).toBe("208px");
    expect(panel.style.getPropertyValue("--selection-tools-height")).toBe("164px");
    notice.remove(); view.rerender(<SelectionTools {...state} noticeVisible={false} />);
    expect(panel.style.getPropertyValue("--selection-tools-top")).toBe("208px");
    expect(input).toHaveFocus(); expect(input).toHaveValue("CA");
    expect(state.onClose).not.toHaveBeenCalled(); expect(state.onDraftChange).not.toHaveBeenCalled();
    act(() => { viewport.height = 320; viewport.dispatchEvent(new Event("resize")); });
    expect(panel.style.getPropertyValue("--selection-tools-top")).toBe("92px");
    expect(panel.style.getPropertyValue("--selection-tools-height")).toBe("240px");
    view.unmount(); expect(observers.every(observer => observer.targets.size === 0)).toBe(true);
  });

  it("leaves a nonintersecting desktop notice readable without moving the tool and announces the actual open content", () => {
    vi.stubGlobal("visualViewport", Object.assign(new EventTarget(), { width: 1280, height: 800, offsetLeft: 0, offsetTop: 0 }));
    const notice = document.createElement("div"); notice.dataset.applicationNotice = ""; document.body.append(notice);
    vi.spyOn(notice, "getBoundingClientRect").mockReturnValue(new DOMRect(500, 60, 560, 100));
    const announcements: Event[] = [], listener = (event: Event) => { announcements.push(event); };
    document.addEventListener("neistra:selection-tools-layout", listener);
    try {
      const state = props(); render(<SelectionTools {...state} noticeVisible />);
      const panel = screen.getByRole("dialog", { name: "Selection tools" });
      expect(panel.style.getPropertyValue("--selection-tools-top")).toBe("72px");
      expect(announcements.some(event => event.target === panel)).toBe(true);
      expect(panel).toHaveAttribute("data-state", "open"); expect(panel.isConnected).toBe(true);
      expect(notice.isConnected).toBe(true); expect(state.onClose).not.toHaveBeenCalled();
    } finally { document.removeEventListener("neistra:selection-tools-layout", listener); notice.remove(); }
  });

  it("opens a named nonmodal surface with heading focus and explicitly unavailable counts", async () => {
    const state = props(); render(<SelectionTools {...state} />);
    const panel = screen.getByRole("dialog", { name: "Selection tools" });
    expect(panel).toHaveAttribute("aria-modal", "false");
    await waitFor(() => expect(screen.getByRole("heading", { name: "Selection tools" })).toHaveFocus());
    expect(screen.getByText("All project entries, including hidden, filtered and locked entries.")).toBeVisible();
    expect(screen.getAllByLabelText("Unavailable")).toHaveLength(2);
    expect(screen.queryByText("Saved selections")).not.toBeInTheDocument();
    expect(state.onPredicate).not.toHaveBeenCalled(); expect(state.onWithin).not.toHaveBeenCalled();
  });

  it("keeps the body position and draft when the tool is collapsed and expanded", async () => {
    const state = props(), user = userEvent.setup();
    render(<SelectionTools {...state} />);
    const collapse = screen.getByRole("button", { name: "Collapse selection tools" });
    const body = document.getElementById(collapse.getAttribute("aria-controls")!)!;
    body.scrollTop = 137;
    await user.click(collapse);
    expect(body).not.toBeVisible();
    const expand = screen.getByRole("button", { name: "Expand selection tools" });
    expect(expand).toHaveFocus();
    body.scrollTop = 0; // A hidden scroll container has no rendered overflow.
    await user.keyboard("{Enter}");
    expect(body).toBeVisible();
    expect(collapse).toHaveFocus();
    expect(body.scrollTop).toBe(137);
    expect(screen.getByLabelText("Value")).toHaveValue("CA");
    expect(state.onClose).not.toHaveBeenCalled();
    expect(state.onCancel).not.toHaveBeenCalled();
  });

  it.each(["replace", "add", "subtract", "toggle"] as const)("dispatches the exact %s predicate operand without resetting the controlled draft", async mode => {
    const state = props(), user = userEvent.setup(); state.draft = { ...state.draft, mode, value: "  C A  " };
    render(<SelectionTools {...state} />);
    expect(screen.getByRole("button", { name: mode[0].toUpperCase() + mode.slice(1) })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Apply query" }));
    expect(state.onPredicate).toHaveBeenCalledExactlyOnceWith("atom_name", "  C A  ", mode);
    expect(screen.getByLabelText("Value")).toHaveValue("  C A  ");
    expect(state.onClose).not.toHaveBeenCalled();
  });

  it("exposes every predicate and forwards current field/mode changes through its draft owner", async () => {
    const state = props(), user = userEvent.setup(); render(<Controlled state={state} />);
    const fields = screen.getByLabelText("Select by");
    expect(within(fields).getAllByRole("option")).toHaveLength(8);
    for (const field of ["atom_name", "atom_index", "atom_reference", "element", "residue_name", "residue_number", "chain", "structure"]) {
      await user.selectOptions(fields, field);
      await user.click(screen.getByRole("button", { name: "Apply query" }));
      expect(state.onPredicate).toHaveBeenLastCalledWith(field, "CA", "replace");
    }
    await user.click(screen.getByRole("button", { name: "Toggle" }));
    await user.clear(screen.getByLabelText("Value")); await user.type(screen.getByLabelText("Value"), "0");
    await user.click(screen.getByRole("button", { name: "Apply query" }));
    expect(state.onPredicate).toHaveBeenLastCalledWith("structure", "0", "toggle");
    expect(state.onDraftChange).toHaveBeenLastCalledWith({ ...state.draft, field: "structure", mode: "toggle", value: "0" });
  });

  it("leaves picking and Clear/Invert/expansion actions with their exact typed callbacks", async () => {
    const state = props(), user = userEvent.setup(); render(<SelectionTools {...state} />);
    const picking = screen.getByRole("group", { name: "Viewer picking granularity" });
    for (const granularity of ["atom", "residue", "chain", "structure"] as const) {
      await user.click(within(picking).getByRole("button", { name: granularity[0].toUpperCase() + granularity.slice(1) }));
      expect(state.onPicking).toHaveBeenLastCalledWith(granularity);
    }
    await user.click(screen.getByRole("button", { name: "Clear selection" }));
    await user.click(screen.getByRole("button", { name: "Invert selection" }));
    for (const granularity of ["residue", "chain", "structure"] as const) {
      await user.click(screen.getByRole("button", { name: `To ${granularity}` })); expect(state.onExpand).toHaveBeenLastCalledWith(granularity);
    }
    expect(state.onClear).toHaveBeenCalledOnce(); expect(state.onInvert).toHaveBeenCalledOnce();
  });

  it("accepts explicit zero and keeps atom/residue within results distinct from expansion", async () => {
    const state = props(), user = userEvent.setup(); state.draft = { ...state.draft, distance: "0", mode: "subtract" };
    render(<Controlled state={state} />);
    await user.click(screen.getByRole("button", { name: "Run distance selection" }));
    expect(state.onWithin).toHaveBeenLastCalledWith(0, "atom", "subtract");
    await user.selectOptions(screen.getByLabelText("Result"), "residue");
    await user.click(screen.getByRole("button", { name: "Run distance selection" }));
    expect(state.onWithin).toHaveBeenLastCalledWith(0, "residue", "subtract");
    expect(state.onExpand).not.toHaveBeenCalled();
  });

  it.each(["", " ", "-0.1", "Infinity", "NaN", "1e309"])("refuses invalid distance %j without issuing a partial request", raw => {
    const state = props(); state.draft = { ...state.draft, distance: raw };
    render(<SelectionTools {...state} />);
    expect(screen.getByRole("button", { name: "Run distance selection" })).toBeDisabled();
    fireEvent.submit(screen.getByRole("form", { name: "Within distance selection" }));
    expect(state.onWithin).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Within (Å)")).toHaveAttribute("aria-invalid", "true");
  });

  it("refuses empty predicate, empty spatial seed and empty project prerequisites", () => {
    const state = props(); state.draft = { ...state.draft, value: "  " }; state.counts = { atoms: 0, residues: 0, chains: 0, structures: 0 }; state.hasEntries = false;
    render(<SelectionTools {...state} />);
    for (const name of ["Apply query", "Run distance selection", "Invert selection", "To residue", "To chain", "To structure"]) expect(screen.getByRole("button", { name })).toBeDisabled();
    fireEvent.submit(screen.getByRole("form", { name: "Selection predicate" }));
    fireEvent.submit(screen.getByRole("form", { name: "Within distance selection" }));
    expect(state.onPredicate).not.toHaveBeenCalled(); expect(state.onWithin).not.toHaveBeenCalled();
    expect(screen.getByText("Import an entry to use selection queries.")).toBeVisible();
  });

  it("keeps Cancel, Close and Clear available during current work and renders truthful stage counts", async () => {
    const state = props(), user = userEvent.setup(); state.busy = true; state.counts.atoms = 0;
    state.progress = { stage: "Loading selection inputs…", completed: 8, total: 20 };
    render(<SelectionTools {...state} />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading selection inputs… 8 of 20");
    for (const name of ["Apply query", "Run distance selection", "Invert selection", "To residue", "Toggle"]) expect(screen.getByRole("button", { name })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Clear selection" }));
    await user.click(screen.getByRole("button", { name: "Close selection tools" }));
    expect(state.onCancel).toHaveBeenCalledOnce(); expect(state.onClear).toHaveBeenCalledOnce(); expect(state.onClose).toHaveBeenCalledOnce();
  });

  it("reports unknown stage totals without inventing a percentage and replaces feedback from current props", () => {
    const state = props(); state.busy = true; state.progress = { stage: "Computing selection…" };
    const view = render(<SelectionTools {...state} />);
    expect(screen.getByRole("status")).toHaveTextContent("Computing selection…");
    expect(screen.getByRole("status")).not.toHaveTextContent("%");
    state.busy = false; state.progress = null; state.message = "Selection unchanged."; state.error = "A required entry could not load.";
    view.rerender(<SelectionTools {...state} />);
    expect(screen.getByRole("status")).toHaveTextContent("Selection unchanged.");
    expect(screen.getByRole("alert")).toHaveTextContent("A required entry could not load.");
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
  });

  it("allows outside canvas interaction and keeps Escape with the focused dialog", async () => {
    const state = props(), user = userEvent.setup();
    render(<><button>Canvas action</button><section role="dialog" aria-label="Other tool"><button>Other tool field</button></section><SelectionTools {...state} /></>);
    await user.click(screen.getByRole("button", { name: "Canvas action" }));
    expect(screen.getByRole("button", { name: "Canvas action" })).toHaveFocus();
    expect(state.onClose).not.toHaveBeenCalled();
    await user.keyboard("{Escape}"); expect(state.onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Other tool field" }));
    await user.keyboard("{Escape}"); expect(state.onClose).not.toHaveBeenCalled();
    act(() => screen.getByRole("heading", { name: "Selection tools" }).focus());
    await user.keyboard("{Escape}"); expect(state.onClose).toHaveBeenCalledOnce();
  });

  it("returns explicit close focus only through the captured visit callback", async () => {
    const state = props(), user = userEvent.setup();
    const view = render(<SelectionTools {...state} />);
    await user.click(screen.getByRole("button", { name: "Close selection tools" }));
    state.open = false; view.rerender(<SelectionTools {...state} />);
    await waitFor(() => expect(state.onReturnFocus).toHaveBeenCalledExactlyOnceWith(state.visit));
  });

  it("does not return focus for external retirement or after a later workspace focus choice", async () => {
    const state = props(), user = userEvent.setup();
    const view = render(<><button>New workspace choice</button><SelectionTools {...state} /></>);
    await user.click(screen.getByRole("button", { name: "Close selection tools" }));
    act(() => screen.getByRole("button", { name: "New workspace choice" }).focus());
    state.open = false; view.rerender(<><button>New workspace choice</button><SelectionTools {...state} /></>);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Selection tools" })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "New workspace choice" })).toHaveFocus(); expect(state.onReturnFocus).not.toHaveBeenCalled();
    state.open = true; state.visit = {}; view.rerender(<SelectionTools {...state} />);
    state.open = false; view.rerender(<SelectionTools {...state} />);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Selection tools" })).not.toBeInTheDocument());
    expect(state.onReturnFocus).not.toHaveBeenCalled();
  });

  it("retains parent-owned draft and counts across presentation remount without querying", () => {
    const state = props(); const draft: SelectionToolsDraft = { mode: "toggle", field: "atom_reference", value: "entry:7", distance: "0", distanceGranularity: "residue" };
    state.draft = Object.freeze(draft); const first = render(<SelectionTools {...state} />); first.unmount();
    render(<SelectionTools {...state} />);
    expect(screen.getByLabelText("Value")).toHaveValue("entry:7"); expect(screen.getByLabelText("Within (Å)")).toHaveValue(0);
    expect(screen.getByLabelText("Result")).toHaveValue("residue"); expect(screen.getByRole("button", { name: "Toggle" })).toHaveAttribute("aria-pressed", "true");
    expect(state.onDraftChange).not.toHaveBeenCalled(); expect(state.onPredicate).not.toHaveBeenCalled(); expect(state.onWithin).not.toHaveBeenCalled();
  });
});
