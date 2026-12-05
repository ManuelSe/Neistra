import * as Tooltip from "@radix-ui/react-tooltip";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import metadata from "../../../../tests/fixtures/profiles/registry.json";
import { EntryFilterControls } from "../components/EntryFilterControls";
import type { EntryFilterControlsProps } from "../components/EntryFilterControls";
import { addFilterRange, applyFilterPreset, browseFilterPreset, createFilterCriteria, editRangeDraft, setRangeEnabled } from "../entryFilters/criteria";
import type { EntryFilterUpdate } from "../entryFilters/session";
import { EntryFilterSession } from "../entryFilters/session";
import type { CriteriaTransition } from "../entryFilters/types";
import { parseProfileRegistry } from "../ligandProfiles/validate";

const registry = parseProfileRegistry(metadata);
const counts = { matching: 3, excluded: 2, pending: 1, unavailable: 4, total: 10 };
const descriptor = (id: string) => registry.descriptors.find(item => item.id === id)!;
const numericLabel = (id: string, side: "Min" | "Max") => `${descriptor(id).name} ${side}${descriptor(id).unit ? ` (${descriptor(id).unit})` : ""}`;
const profile = (id: string) => registry.profiles.find(item => item.id === id)!;
const applied = (id = "ro5") => applyFilterPreset(browseFilterPreset(createFilterCriteria(), id, registry).state, registry).state;
function custom(id: string, minimum: string, maximum = "") {
  const added = addFilterRange(createFilterCriteria(), id, registry).state;
  return setRangeEnabled(editRangeDraft(added, id, { minimum, maximum }).state, id, true).state;
}

function setup(initial = createFilterCriteria(), overrides: Partial<EntryFilterControlsProps> = {}) {
  const scopeOwner = new EntryFilterSession(); scopeOwner.activate("A");
  let criteria = initial, scope = {}, accepted = true;
  let transitionError: string | null = null;
  let currentOverrides = overrides;
  const updates: EntryFilterUpdate[] = [];
  const transition = (update: EntryFilterUpdate): CriteriaTransition | null => {
    updates.push(update);
    if (!accepted) return null;
    const next = update(criteria), result = "state" in next ? next : { state: next, ok: true, error: null };
    criteria = result.state;
    transitionError = result.error;
    view.rerender(tree());
    return result;
  };
  const tree = () => {
    const ticket = scopeOwner.capture();
    return <Tooltip.Provider><EntryFilterControls criteria={criteria} onTransition={transition} focusScope={scope}
      isCurrentScope={() => scopeOwner.isCurrent(ticket)} registry={registry} definitionsStatus="ready" counts={counts}
      updates={{ status: "idle" }} transitionError={transitionError} {...currentOverrides} /></Tooltip.Provider>;
  };
  const view = render(tree());
  return { ...view, state: () => criteria, updates,
    update: (patch: Partial<EntryFilterControlsProps>) => act(() => {
      currentOverrides = { ...currentOverrides, ...patch }; view.rerender(tree());
    }),
    nextVisit: () => act(() => {
      scopeOwner.observeProjectTransition("B"); scopeOwner.observeProjectTransition("A");
      scope = {}; criteria = createFilterCriteria(); transitionError = null; view.rerender(tree());
    }),
    rejectTransitions: () => { accepted = false; },
    open: () => userEvent.click(screen.getByRole("button", { name: /^Filters / })),
  };
}

/** Real criteria authority; its canonical transitions can deliberately precede replacement props. */
function setupSessionControls(initial = createFilterCriteria(), overrides: Partial<EntryFilterControlsProps> = {}) {
  const owner = new EntryFilterSession(); owner.activate("A"); owner.transition(owner.capture(), () => initial);
  let snapshot = owner.getSnapshot(), scope = {}, presentation = overrides;
  const renderCurrent = () => {
    const next = owner.getSnapshot();
    if (next.visit !== snapshot.visit || next.connection !== snapshot.connection) scope = {};
    snapshot = next; view.rerender(tree());
  };
  const tree = () => {
    const ticket = owner.capture(snapshot);
    return <Tooltip.Provider><EntryFilterControls criteria={snapshot.criteria} focusScope={scope}
      isCurrentScope={() => owner.isCurrent(ticket)} onTransition={update => {
        const result = owner.transition(ticket, update);
        if (result) renderCurrent();
        return result;
      }} registry={registry} definitionsStatus="ready" counts={counts} updates={{ status: "idle" }}
      transitionError={snapshot.error} {...presentation} /></Tooltip.Provider>;
  };
  const view = render(tree());
  return { ...view, owner, state: () => owner.getSnapshot().criteria,
    open: () => userEvent.click(screen.getByRole("button", { name: /^Filters / })),
    update: (patch: Partial<EntryFilterControlsProps>) => act(() => { presentation = { ...presentation, ...patch }; renderCurrent(); }),
    renderCurrent: () => act(renderCurrent),
    retireBeforeRender: (kind: "connection" | "connection replacement" | "project" | "project ABA") => {
      if (kind === "connection" || kind === "connection replacement") {
        owner.deactivate();
        if (kind === "connection replacement") owner.activate("A");
      }
      else {
        owner.observeProjectTransition("B");
        if (kind === "project ABA") owner.observeProjectTransition("A");
      }
    },
  };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function captureFrames() {
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { frames.push(callback); return frames.length; });
  return () => act(() => { frames.splice(0).forEach(callback => callback(0)); });
}

describe("controlled filter intent", () => {
  it("shares the exact raw comma-OR name string between quick search and Name, preserving a mid-string caret on arrivals", async () => {
    const app = setup(); await app.open();
    const search = screen.getByRole("searchbox", { name: "Search entry names" });
    const name = screen.getByRole("textbox", { name: "Name" });
    fireEvent.change(search, { target: { value: "  alpha, ,BETA,, " } });
    expect(name).toHaveValue("  alpha, ,BETA,, "); expect(app.state().name).toBe("  alpha, ,BETA,, ");
    expect(screen.getByRole("button", { name: "Filters 1" })).toBeInTheDocument();
    const field = name as HTMLInputElement;
    field.focus(); field.setSelectionRange(3, 3);
    const scroll = field.closest(".entry-filters-editor")!;
    scroll.scrollTop = 37;
    app.update({ counts: { matching: 5, excluded: 1, pending: 2, unavailable: 2, total: 10 }, updates: { status: "updating" } });
    expect(screen.getByRole("textbox", { name: "Name" })).toBe(field);
    expect(field).toHaveFocus(); expect(field.selectionStart).toBe(3); expect(scroll.scrollTop).toBe(37);
    fireEvent.change(name, { target: { value: " ,  , " } });
    expect(search).toHaveValue(" ,  , "); expect(screen.getByRole("button", { name: "Filters 0" })).toBeInTheDocument();
  });

  it("adds an empty disabled row, rejects empty enabling, retains invalid raw drafts and permits explicit disable", async () => {
    const app = setup(); await app.open();
    await userEvent.selectOptions(screen.getByLabelText("Add property"), "molecular_weight");
    const min = screen.getByRole("textbox", { name: numericLabel("molecular_weight", "Min") });
    expect(app.state().ranges[0]).toMatchObject({ enabled: false, minimum: null, maximum: null });
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    expect(screen.getByText("Set a limit to enable.")).toBeVisible();
    const enable = screen.getByRole("checkbox", { name: `Enable ${descriptor("molecular_weight").name}` });
    await userEvent.click(enable); expect(enable).not.toBeChecked();
    fireEvent.change(min, { target: { value: "3.141592653589793e2" } });
    expect(enable).not.toBeChecked(); await userEvent.click(enable); expect(enable).toBeChecked();
    const appliedRange = app.state().ranges[0];
    fireEvent.change(min, { target: { value: "1e-" } });
    expect(min).toHaveValue("1e-"); expect(min).toHaveAttribute("type", "text"); expect(min).toHaveAttribute("inputmode", "decimal");
    expect(app.state().ranges[0]).toBe(appliedRange);
    expect(screen.getByText(/Not applied:.*Last valid range remains applied/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Filters 1" })).toBeInTheDocument();
    await userEvent.click(enable); expect(enable).not.toBeChecked();
    expect(app.state().drafts.molecular_weight.minimum).toBe("1e-");
    expect(screen.getByRole("button", { name: "Filters 0" })).toBeInTheDocument();
  });

  it("keeps exact strict/fractional count thresholds through rendering and native slider changes, with no absent-bound thumb", async () => {
    const initial = editRangeDraft(custom("hbd", "2.125"), "hbd", { minimumInclusive: false }).state;
    const app = setup(initial); await app.open();
    const min = screen.getByRole("textbox", { name: numericLabel("hbd", "Min") });
    const slider = screen.getByRole("slider", { name: `${descriptor("hbd").name} Min slider` });
    expect(min).toHaveValue("2.125"); expect(slider).toHaveAttribute("step", "any"); expect(slider).toHaveValue("2.125");
    expect(screen.getByLabelText(`${descriptor("hbd").name} Min operator`)).toHaveValue("strict");
    expect(screen.queryByRole("slider", { name: `${descriptor("hbd").name} Max slider` })).not.toBeInTheDocument();
    expect(app.updates).toHaveLength(0);
    app.update({ counts: { matching: 1, excluded: 3, pending: 3, unavailable: 3, total: 10 } });
    expect(app.state().ranges[0].minimum).toEqual({ value: 2.125, inclusive: false });
    fireEvent.change(slider, { target: { value: "2.375" } });
    expect(app.state().ranges[0].minimum).toEqual({ value: 2.375, inclusive: false });
    expect(screen.getByRole("textbox", { name: numericLabel("hbd", "Min") })).toBe(min);
  });

  it("expands sliders for exact signed bounds and never substitutes zero for an empty or incomplete draft", async () => {
    const app = setup(custom("formal_charge", "-2.25", "2000.125")); await app.open();
    const max = screen.getByRole("slider", { name: `${descriptor("formal_charge").name} Max slider` });
    expect(max).toHaveAttribute("max", "2000.125");
    expect(app.state().ranges[0].minimum?.value).toBe(-2.25);
    const field = screen.getByRole("textbox", { name: numericLabel("formal_charge", "Min") });
    fireEvent.change(field, { target: { value: "-" } });
    expect(field).toHaveValue("-"); expect(app.state().ranges[0].minimum?.value).toBe(-2.25);
    fireEvent.change(field, { target: { value: "" } });
    expect(app.state().ranges[0].minimum).toBeNull();
    expect(screen.queryByRole("slider", { name: `${descriptor("formal_charge").name} Min slider` })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: numericLabel("formal_charge", "Max") }), { target: { value: "" } });
    expect(app.state().ranges[0].maximum?.value).toBe(2000.125);
    expect(screen.getByText(/Not applied:.*Last valid range remains applied/)).toBeVisible();
  });

  it("keeps browse, Apply, retained Reset, custom edits and eligibility removal distinct", async () => {
    const app = setup(applied("teague-lead-range")); await app.open();
    const original = app.state().ranges;
    await userEvent.selectOptions(screen.getByLabelText("Preset"), "veber");
    expect(app.state().ranges).toBe(original);
    expect(screen.getByText("Requires no formally charged atoms", { selector: "strong" })).toBeVisible();
    expect(screen.getByRole("button", { name: `Reset to ${profile("teague-lead-range").name}` })).toBeEnabled();
    fireEvent.change(screen.getByRole("textbox", { name: numericLabel("molecular_weight", "Max") }), { target: { value: "340.125" } });
    expect(screen.getByText("Custom ranges")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Remove preset eligibility condition" }));
    expect(app.state().domain).toBeNull();
    expect(app.state().ranges.find(range => range.descriptorId === "molecular_weight")!.maximum?.value).toBe(340.125);
    await userEvent.click(screen.getByRole("button", { name: `Reset to ${profile("teague-lead-range").name}` }));
    expect(app.state().domain?.condition).toBe("no_formally_charged_atoms");
    expect(app.state().browsedProfileId).toBe("veber");
    expect(app.state().ranges.find(range => range.descriptorId === "molecular_weight")!.maximum?.value).toBe(350);
    await userEvent.click(screen.getByRole("button", { name: "Apply preset" }));
    expect(app.state().appliedProfileId).toBe("veber"); expect(app.state().domain?.condition).toBe(profile("veber").source_domain);
  });

  it("counts only normalized name/type/enabled rows/domain and clears scoped filters while retaining independent type/sort", async () => {
    const app = setup({ ...applied(), name: " a, A, , ", type: "ligand", sort: "atoms" }); await app.open();
    expect(screen.getByRole("button", { name: `Filters ${2 + app.state().ranges.length + 1}` })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Add property"), "formal_charge");
    const active = 2 + applied().ranges.length + 1;
    expect(screen.getByRole("button", { name: `Filters ${active}` })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Preset"), "veber");
    expect(screen.getByRole("button", { name: `Filters ${active}` })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear property filters" }));
    expect(app.state()).toMatchObject({ name: " a, A, , ", type: "ligand", sort: "atoms", ranges: [], domain: null });
    expect(screen.getByRole("button", { name: "Filters 2" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear search and property filters" }));
    expect(app.state()).toMatchObject({ name: "", type: "ligand", sort: "atoms" });
    expect(screen.getByRole("button", { name: "Filters 1" })).toBeInTheDocument();
    expect(screen.getByText("Type remains Ligand when clearing filters.")).toBeVisible();
  });
});

describe("filter presentation and guarded DOM focus", () => {
  it.each(["connection", "connection replacement", "project", "project ABA"] as const)(
    "rejects a queued Add handoff after actual %s retirement before replacement props render", async retirement => {
      const flush = captureFrames();
      const app = setupSessionControls(); await app.open(); flush();
      await userEvent.selectOptions(screen.getByLabelText("Add property"), "molecular_weight");
      const chooser = screen.getByLabelText("Add property");
      const numeric = screen.getByRole("textbox", { name: numericLabel("molecular_weight", "Min") });
      expect(chooser).toHaveFocus();
      app.retireBeforeRender(retirement); flush();
      expect(chooser).toHaveFocus(); expect(numeric).not.toHaveFocus();
      expect(numeric).toHaveValue("");
    });

  it.each(["connection", "connection replacement", "project", "project ABA"] as const)(
    "rejects a queued terminal announcement after actual %s retirement before replacement props render", retirement => {
      const flush = captureFrames();
      const app = setupSessionControls(createFilterCriteria(), { updates: { status: "updating" } }); flush();
      const live = screen.getByRole("status"), before = live.textContent;
      app.update({ counts: { matching: 9, excluded: 1, pending: 0, unavailable: 0, total: 10 },
        updates: { status: "error", message: "Retired update failed" } });
      app.retireBeforeRender(retirement); flush();
      expect(live.textContent).toBe(before); expect(live).not.toHaveTextContent("Retired update failed");
      expect(screen.getByText("Retired update failed", { selector: ".entry-filters-update > span" })).toBeVisible();
    });

  it("publishes a valid replacement announcement through an already scheduled old-scope frame", () => {
    const flush = captureFrames();
    const app = setupSessionControls(createFilterCriteria(), { updates: { status: "updating" } }); flush();
    app.update({ updates: { status: "error", message: "Retired pending error" } });
    app.retireBeforeRender("connection replacement");
    app.update({ updates: { status: "idle", message: "Current scope update complete" },
      counts: { matching: 10, excluded: 0, pending: 0, unavailable: 0, total: 10 } });
    flush();
    expect(screen.getByRole("status")).toHaveTextContent("Current scope update complete");
    expect(screen.getByRole("status")).toHaveTextContent("10 matching");
    expect(screen.getByRole("status")).not.toHaveTextContent("Retired pending error");
  });

  it("rejects a retired already-dispatched pointer callback before it can displace a valid current announcement", async () => {
    const target: EventTarget = window;
    const flush = captureFrames(), registrations = vi.spyOn(target, "addEventListener");
    const app = setupSessionControls(custom("hbd", "2.125"), { updates: { status: "updating" } }); await app.open(); flush();
    const oldPointerUp = registrations.mock.calls.find(([type]) => type === "pointerup")?.[1];
    if (!oldPointerUp) throw new Error("Expected the mounted controls' pointer listener.");
    app.retireBeforeRender("connection replacement"); app.renderCurrent(); flush();
    const slider = screen.getByRole("slider", { name: `${descriptor("hbd").name} Min slider` }); slider.focus();
    fireEvent.pointerDown(slider);
    app.update({ updates: { status: "error", message: "Current scope update failed" } });
    act(() => {
      if (typeof oldPointerUp === "function") oldPointerUp(new Event("pointerup"));
      else oldPointerUp.handleEvent(new Event("pointerup"));
    });
    flush(); expect(screen.getByRole("status")).toHaveTextContent("Current scope update failed");
    expect(slider).toHaveFocus();
  });

  it.each(["pointerup", "pointercancel"] as const)(
    "keeps current drag announcements suppressed after a retired %s callback until current completion", async eventType => {
      const target: EventTarget = window;
      const flush = captureFrames(), registrations = vi.spyOn(target, "addEventListener");
      const app = setupSessionControls(custom("hbd", "2.125"), { updates: { status: "updating" } }); await app.open(); flush();
      const retiredListener = registrations.mock.calls.find(([type]) => type === eventType)?.[1];
      if (!retiredListener) throw new Error("Expected the mounted controls' pointer listener.");
      app.retireBeforeRender("connection replacement"); app.renderCurrent(); flush();
      const live = screen.getByRole("status"), baseline = live.textContent;
      const slider = screen.getByRole("slider", { name: `${descriptor("hbd").name} Min slider` }); slider.focus();
      fireEvent.pointerDown(slider);
      act(() => {
        if (typeof retiredListener === "function") retiredListener(new Event(eventType));
        else retiredListener.handleEvent(new Event(eventType));
      });
      app.update({ counts: { matching: 1, excluded: 4, pending: 1, unavailable: 4, total: 10 } }); flush();
      expect(live.textContent).toBe(baseline); expect(slider).toHaveFocus();
      fireEvent.pointerUp(window); flush();
      expect(live).toHaveTextContent("1 matching"); expect(live).toHaveTextContent("4 excluded");
    });

  it("keeps a legitimate handoff and completion announcement current across ordinary real-owner criteria/snapshot updates", async () => {
    const flush = captureFrames();
    const app = setupSessionControls({ ...createFilterCriteria(), name: "raw, Name" }, { updates: { status: "updating" } });
    await app.open(); flush();
    const before = app.owner.getSnapshot();
    await userEvent.selectOptions(screen.getByLabelText("Add property"), "molecular_weight");
    const accepted = app.state();
    app.update({ counts: { matching: 10, excluded: 0, pending: 0, unavailable: 0, total: 10 },
      updates: { status: "idle", message: "Current update complete" } }); flush();
    expect(app.owner.getSnapshot().visit).toBe(before.visit); expect(app.owner.getSnapshot().connection).toBe(before.connection);
    expect(app.state()).toBe(accepted);
    expect(screen.getByRole("textbox", { name: numericLabel("molecular_weight", "Min") })).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("Current update complete");
    expect(screen.getByRole("searchbox")).toHaveValue("raw, Name");
  });

  it("does not turn ordinary same-scope capability callback replacements into idle slider tick announcements", async () => {
    const flush = captureFrames();
    const app = setupSessionControls(custom("hbd", "2.125")); await app.open(); flush();
    const live = screen.getByRole("status"), baseline = live.textContent;
    const slider = screen.getByRole("slider", { name: `${descriptor("hbd").name} Min slider` }); slider.focus();
    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: "2.375" } });
    app.update({ counts: { matching: 1, excluded: 4, pending: 1, unavailable: 4, total: 10 } }); flush();
    expect(live.textContent).toBe(baseline);
    fireEvent.pointerUp(window); flush(); expect(live).toHaveTextContent("1 matching");
    expect(app.state().ranges[0].minimum).toEqual({ value: 2.375, inclusive: true });
  });

  it.each(["Add property", "Remove property", "Clear property filters", "Clear search and property filters"])(
    "preserves a newer same-visit search focus/caret after %s queues its handoff", async action => {
      const flush = captureFrames();
      const precise = editRangeDraft(custom("molecular_weight", "3.125"), "molecular_weight", { minimum: "3.125000" }).state;
      const app = setup({ ...precise, name: "raw, Name", type: "ligand", sort: "atoms" }); await app.open(); flush();
      if (action === "Add property") await userEvent.selectOptions(screen.getByLabelText("Add property"), "formal_charge");
      else if (action === "Remove property") await userEvent.click(screen.getByRole("button", { name: `Remove ${descriptor("molecular_weight").name}` }));
      else await userEvent.click(screen.getByRole("button", { name: action }));
      const accepted = app.state();
      const search = screen.getByRole<HTMLInputElement>("searchbox");
      const caret = Math.min(2, accepted.name.length);
      search.focus(); search.setSelectionRange(caret, caret); flush();
      expect(search).toHaveFocus(); expect(search.selectionStart).toBe(caret); expect(search).toHaveValue(accepted.name);
      expect(app.state()).toBe(accepted); expect(app.state()).toMatchObject({ type: "ligand", sort: "atoms" });
      if (action === "Add property") {
        expect(app.state().drafts.molecular_weight.minimum).toBe("3.125000");
        expect(app.state().ranges.find(range => range.descriptorId === "formal_charge")).toMatchObject({ enabled: false, minimum: null, maximum: null });
      } else expect(app.state().ranges).toHaveLength(0);
      expect(app.state().name).toBe(action === "Clear search and property filters" ? "" : "raw, Name");
    });

  it.each(["Clear property filters", "Clear search and property filters"])("preserves the normal focused %s handoff when no newer focus intervenes", async action => {
    const flush = captureFrames();
    const app = setup({ ...custom("molecular_weight", "3.125"), name: "raw, Name" }); await app.open(); flush();
    await userEvent.click(screen.getByRole("button", { name: action })); flush();
    expect(screen.getByLabelText("Add property")).toHaveFocus(); expect(app.state().ranges).toHaveLength(0);
    expect(app.state().name).toBe(action === "Clear property filters" ? "raw, Name" : "");
  });

  it("makes missing-definition bounds read-only and restores exact drafts, applied operators, enabled state and units without replacing numeric inputs", async () => {
    const flush = captureFrames();
    const exact = editRangeDraft(applied(), "molecular_weight", { maximum: "450.125000", maximumInclusive: false }).state;
    const initial = editRangeDraft(exact, "molecular_weight", { maximum: "1e-" }).state;
    const app = setup(initial); await app.open(); flush();
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: numericLabel("molecular_weight", "Max") });
    const row = field.closest("fieldset")!;
    field.focus(); field.setSelectionRange(2, 2);
    const criteria = app.state();
    app.update({ registry: null, definitionsStatus: "error" }); flush();
    expect(field).toBe(within(row).getByRole("textbox", { name: "molecular_weight Max" }));
    expect(field).toHaveAttribute("readonly"); expect(field).toHaveValue("1e-");
    expect(field).toHaveFocus(); expect(field.selectionStart).toBe(2);
    expect(field).toHaveAccessibleDescription(/Property definition unavailable/);
    expect(within(row).getByText(/Bounds are read-only until filter definitions return/)).toBeVisible();
    const operator = within(row).getByLabelText("molecular_weight Max operator");
    expect(operator).toBeDisabled(); expect(operator).toHaveValue("strict");
    expect(within(row).queryByRole("slider")).not.toBeInTheDocument();
    expect(within(row).getByText("Max slider unavailable — property definition unavailable.")).toBeVisible();
    expect(within(row).queryByText("No maximum")).not.toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Reset molecular_weight" })).toBeDisabled();
    fireEvent.change(field, { target: { value: "999" } });
    fireEvent.change(operator, { target: { value: "inclusive" } });
    expect(app.state()).toBe(criteria);
    expect(app.state().ranges.find(range => range.descriptorId === "molecular_weight")!.maximum).toEqual({ value: 450.125, inclusive: false });
    app.update({ registry, definitionsStatus: "ready" }); flush();
    expect(screen.getByRole("textbox", { name: numericLabel("molecular_weight", "Max") })).toBe(field);
    expect(field).not.toHaveAttribute("readonly"); expect(field).toHaveValue("1e-");
    expect(screen.getByLabelText(`${descriptor("molecular_weight").name} Max operator`)).toHaveValue("strict");
    expect(app.state()).toBe(criteria); expect(app.state().ranges.every(range => range.enabled)).toBe(true);
    const slider = screen.getByRole("slider", { name: `${descriptor("molecular_weight").name} Max slider` });
    expect(slider).toHaveValue("450.125"); expect(slider).toBeDisabled();
  });

  it("retains supplied qualified definitions and editable units during a definition refresh error", async () => {
    const app = setup(custom("molecular_weight", "300.125"), { definitionsStatus: "error", registry }); await app.open();
    const field = screen.getByRole("textbox", { name: numericLabel("molecular_weight", "Min") });
    expect(field).not.toHaveAttribute("readonly");
    expect(screen.getByLabelText(`${descriptor("molecular_weight").name} Min operator`)).toBeEnabled();
    fireEvent.change(field, { target: { value: "301.125" } });
    expect(app.state().ranges[0].minimum?.value).toBe(301.125);
  });

  it("recovers a focused operator to its read-only numeric field on metadata loss without stealing a newer focus choice", async () => {
    const flush = captureFrames();
    const app = setup(custom("molecular_weight", "300.125")); await app.open(); flush();
    const field = screen.getByRole("textbox", { name: numericLabel("molecular_weight", "Min") });
    screen.getByLabelText(`${descriptor("molecular_weight").name} Min operator`).focus();
    app.update({ registry: null, definitionsStatus: "loading" }); flush();
    expect(field).toHaveFocus(); expect(field).toHaveAttribute("readonly");
    app.update({ registry, definitionsStatus: "ready" }); flush();
    screen.getByLabelText(`${descriptor("molecular_weight").name} Max operator`).focus();
    app.update({ registry: null, definitionsStatus: "error" });
    const search = screen.getByRole("searchbox"); search.focus(); flush(); expect(search).toHaveFocus();
    app.update({ registry, definitionsStatus: "ready" }); flush();
    screen.getByLabelText(`${descriptor("molecular_weight").name} Min operator`).focus();
    app.update({ registry: null, definitionsStatus: "error" });
    app.nextVisit(); search.focus(); flush(); expect(search).toHaveFocus();
  });

  it.each(["slider", "reset"] as const)("recovers a focused %s to a copyable numeric field when its definition disappears", async control => {
    const flush = captureFrames();
    const app = setup(custom("molecular_weight", "300.125")); await app.open(); flush();
    const field = screen.getByRole("textbox", { name: numericLabel("molecular_weight", "Min") });
    (control === "slider" ? screen.getByRole("slider", { name: `${descriptor("molecular_weight").name} Min slider` })
      : screen.getByRole("button", { name: `Reset ${descriptor("molecular_weight").name}` })).focus();
    app.update({ registry: null, definitionsStatus: "error" }); flush();
    expect(field).toHaveFocus(); expect(field).toHaveAttribute("readonly");
    expect(app.state().ranges[0]).toMatchObject({ enabled: true, minimum: { value: 300.125, inclusive: true }, maximum: null });
  });

  it("keeps Disable and Remove available without metadata, blocks reenabling/reset and recovers focus to surviving controls", async () => {
    const flush = captureFrames();
    const app = setup(custom("molecular_weight", "300.125")); await app.open(); flush();
    app.update({ registry: null, definitionsStatus: "error" }); flush();
    const enable = screen.getByRole("checkbox", { name: "Enable molecular_weight" });
    expect(enable).toBeEnabled(); expect(enable).toBeChecked();
    const bounds = app.state().ranges[0];
    await userEvent.click(enable); flush();
    const disabledEnable = screen.getByRole("checkbox", { name: "Enable molecular_weight" });
    expect(disabledEnable).not.toBeChecked(); expect(disabledEnable).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "molecular_weight Min" })).toHaveFocus();
    await userEvent.click(disabledEnable);
    await userEvent.click(screen.getByRole("button", { name: "Reset molecular_weight" }));
    expect(app.state().ranges[0]).toMatchObject({ enabled: false, minimum: bounds.minimum, maximum: bounds.maximum });
    await userEvent.click(screen.getByRole("button", { name: "Remove molecular_weight" })); flush();
    expect(app.state().ranges).toHaveLength(0); expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus();
  });

  it("recovers initially disabled Enable focus on metadata loss without mutating criteria or overriding newer focus/visits", async () => {
    const flush = captureFrames();
    const app = setup(); await app.open();
    await userEvent.selectOptions(screen.getByLabelText("Add property"), "molecular_weight"); flush();
    const criteria = app.state();
    const field = screen.getByRole("textbox", { name: numericLabel("molecular_weight", "Min") });
    const enable = screen.getByRole("checkbox", { name: `Enable ${descriptor("molecular_weight").name}` });
    expect(enable).not.toBeChecked(); enable.focus();
    app.update({ registry: null, definitionsStatus: "loading" }); flush();
    expect(screen.getByRole("checkbox", { name: "Enable molecular_weight" })).toBeDisabled();
    expect(field).toHaveFocus(); expect(field).toHaveAttribute("readonly");
    expect(app.state()).toBe(criteria);
    expect(app.state().ranges[0]).toMatchObject({ enabled: false, minimum: null, maximum: null });
    app.update({ registry, definitionsStatus: "ready" }); flush();
    screen.getByRole("checkbox", { name: `Enable ${descriptor("molecular_weight").name}` }).focus();
    app.update({ registry: null, definitionsStatus: "error" });
    const search = screen.getByRole("searchbox"); search.focus(); flush(); expect(search).toHaveFocus();
    expect(app.state()).toBe(criteria);
    app.update({ registry, definitionsStatus: "ready" }); flush();
    screen.getByRole("checkbox", { name: `Enable ${descriptor("molecular_weight").name}` }).focus();
    app.update({ registry: null, definitionsStatus: "error" });
    app.nextVisit(); search.focus(); flush(); expect(search).toHaveFocus();
    expect(app.state().ranges).toHaveLength(0);
  });

  it.each(["Clear property filters", "Clear search and property filters"])("keeps %s usable with missing definitions and preserves independent type/sort", async action => {
    const flush = captureFrames();
    const app = setup({ ...applied(), name: "raw, Name", type: "ligand", sort: "atoms" }, { registry: null, definitionsStatus: "error" });
    await app.open(); flush();
    await userEvent.click(screen.getByRole("button", { name: action })); flush();
    expect(app.state()).toMatchObject({ ranges: [], domain: null, type: "ligand", sort: "atoms",
      name: action === "Clear property filters" ? "raw, Name" : "" });
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus();
  });

  it.each(["ready", "error"] as const)("recovers focus after eligibility removal with definitions %s, preserving numeric ranges", async definitionsStatus => {
    const flush = captureFrames();
    const app = setup(applied(), { definitionsStatus, registry: definitionsStatus === "ready" ? registry : null }); await app.open(); flush();
    const ranges = app.state().ranges;
    const remove = screen.getByRole("button", { name: "Remove preset eligibility condition" });
    await userEvent.click(remove); flush();
    expect(app.state().domain).toBeNull(); expect(app.state().ranges).toBe(ranges);
    expect(definitionsStatus === "ready" ? screen.getByLabelText("Preset") : screen.getByRole("textbox", { name: "Name" })).toHaveFocus();
    expect(remove).not.toBeInTheDocument();
  });

  it("does not recover eligibility focus for a rejected action or across a retired visit", async () => {
    const flush = captureFrames();
    const app = setup(applied()); await app.open(); flush();
    await userEvent.click(screen.getByRole("button", { name: "Remove preset eligibility condition" }));
    app.nextVisit();
    const search = screen.getByRole("searchbox"); search.focus(); flush(); expect(search).toHaveFocus();
    app.unmount();
    const rejected = setup(applied()); await rejected.open(); flush(); rejected.rejectTransitions();
    const remove = screen.getByRole("button", { name: "Remove preset eligibility condition" });
    await userEvent.click(remove); flush(); expect(remove).toHaveFocus(); expect(rejected.state().domain).not.toBeNull();
  });

  it("recovers a focused disappearing update action to its replacement or update status without changing criteria", () => {
    const flush = captureFrames();
    const app = setup(custom("hbd", "2.125"), { updates: { status: "updating" }, onStopUpdates: vi.fn(), onRetryUpdates: vi.fn() }); flush();
    const criteria = app.state();
    screen.getByRole("button", { name: "Stop updates" }).focus();
    app.update({ updates: { status: "stopped" } }); flush();
    expect(screen.getByRole("button", { name: "Retry updates" })).toHaveFocus();
    app.update({ updates: { status: "updating" } }); flush();
    expect(screen.getByRole("button", { name: "Stop updates" })).toHaveFocus();
    app.update({ updates: { status: "idle" } }); flush();
    expect(screen.getByText("Updates idle", { selector: ".entry-filters-update > span" })).toHaveFocus();
    expect(app.state()).toBe(criteria);
  });

  it("does not steal another control's focus on async update transitions or after a newer user choice", () => {
    const flush = captureFrames();
    const app = setup(createFilterCriteria(), { updates: { status: "updating" }, onStopUpdates: vi.fn(), onRetryUpdates: vi.fn() }); flush();
    const search = screen.getByRole("searchbox"); search.focus();
    app.update({ updates: { status: "stopped" } }); flush(); expect(search).toHaveFocus();
    screen.getByRole("button", { name: "Retry updates" }).focus();
    app.update({ updates: { status: "updating" } });
    search.focus(); flush(); expect(search).toHaveFocus();
    screen.getByRole("button", { name: "Stop updates" }).focus();
    app.update({ updates: { status: "stopped" } });
    app.nextVisit(); search.focus(); flush(); expect(search).toHaveFocus();
  });

  it("announces acquisition completion while search focus is parked, retaining its caret", () => {
    const flush = captureFrames();
    const app = setup({ ...createFilterCriteria(), name: "alpha,beta" }, { updates: { status: "updating" } }); flush();
    const search = screen.getByRole<HTMLInputElement>("searchbox");
    search.focus(); search.setSelectionRange(3, 3);
    app.update({ counts: { matching: 6, excluded: 4, pending: 0, unavailable: 0, total: 10 }, updates: { status: "idle", message: "Property update complete" } });
    flush();
    expect(screen.getByRole("status")).toHaveTextContent("Property update complete");
    expect(screen.getByRole("status")).toHaveTextContent("6 matching");
    expect(search).toHaveFocus(); expect(search.selectionStart).toBe(3);
  });

  it("coalesces count arrivals across pointer and keyboard slider gestures instead of announcing every tick", async () => {
    const flush = captureFrames();
    const app = setup(custom("hbd", "2.125"), { updates: { status: "updating" } }); await app.open(); flush();
    const slider = screen.getByRole("slider", { name: `${descriptor("hbd").name} Min slider` }); slider.focus();
    const live = screen.getByRole("status"), initial = live.textContent;
    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: "2.375" } });
    app.update({ counts: { matching: 2, excluded: 3, pending: 1, unavailable: 4, total: 10 } }); flush();
    expect(live.textContent).toBe(initial);
    fireEvent.change(slider, { target: { value: "2.625" } });
    app.update({ counts: { matching: 1, excluded: 4, pending: 1, unavailable: 4, total: 10 } }); flush();
    expect(live.textContent).toBe(initial);
    fireEvent.pointerUp(window); flush(); expect(live).toHaveTextContent("1 matching");
    const afterPointer = live.textContent;
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.change(slider, { target: { value: "2.875" } });
    app.update({ counts: { matching: 0, excluded: 5, pending: 1, unavailable: 4, total: 10 } }); flush();
    expect(live.textContent).toBe(afterPointer);
    fireEvent.keyUp(slider, { key: "ArrowRight" }); flush(); expect(live).toHaveTextContent("0 matching");
    expect(slider).toHaveFocus(); expect(app.state().ranges[0].minimum?.value).toBe(2.875);
  });

  it("associates and announces rejected Enable actions while retaining unchecked state and invalid drafts", async () => {
    const flush = captureFrames();
    const initial = addFilterRange(createFilterCriteria(), "hbd", registry).state;
    const app = setup(initial); await app.open(); flush();
    const enable = screen.getByRole("checkbox", { name: `Enable ${descriptor("hbd").name}` });
    await userEvent.click(enable); flush();
    expect(enable).not.toBeChecked(); expect(enable).toHaveFocus();
    expect(enable).toHaveAccessibleDescription(/Not applied: Set a limit to enable/);
    expect(screen.getByRole("status")).toHaveTextContent("Set a limit to enable.");
    const firstRejection = screen.getByRole("status").firstElementChild;
    await userEvent.click(enable); flush();
    expect(screen.getByRole("status")).toHaveTextContent("Set a limit to enable.");
    expect(screen.getByRole("status").firstElementChild).not.toBe(firstRejection);
    const raw = screen.getByRole("textbox", { name: numericLabel("hbd", "Min") });
    fireEvent.change(raw, { target: { value: "1e-" } });
    const ranges = app.state().ranges;
    await userEvent.click(enable); flush();
    expect(enable).not.toBeChecked(); expect(enable).toHaveFocus();
    expect(enable).toHaveAccessibleDescription(/Not applied: Enter a complete finite number/);
    expect(screen.getByRole("status")).toHaveTextContent("Enter a complete finite number.");
    expect(app.state().ranges).toBe(ranges); expect(raw).toHaveValue("1e-");
  });

  it("associates a failed retained-preset Reset with its controlled error and announces the rejection without changing ranges", async () => {
    const flush = captureFrames();
    const changedRegistry = parseProfileRegistry({ ...metadata, registry_version: "replacement-registry" });
    const app = setup(applied(), { registry: changedRegistry }); await app.open(); flush();
    const ranges = app.state().ranges;
    const reset = screen.getByRole("button", { name: `Reset to ${profile("ro5").name}` });
    await userEvent.click(reset); flush();
    expect(reset).toHaveFocus(); expect(reset).toHaveAccessibleDescription("Preset definition changed. Apply it again.");
    expect(screen.getByRole("status")).toHaveTextContent("Preset definition changed. Apply it again.");
    expect(app.state().ranges).toBe(ranges); expect(app.state().appliedProfileId).toBe("ro5");
  });

  it("announces a supplied transition error even while input focus remains parked", () => {
    const flush = captureFrames();
    const app = setup(); flush(); const search = screen.getByRole("searchbox"); search.focus();
    app.update({ transitionError: "Preset definition changed. Apply it again." }); flush();
    expect(screen.getByRole("status")).toHaveTextContent("Preset definition changed. Apply it again."); expect(search).toHaveFocus();
  });

  it("keeps name/type/sort usable during definition loading and errors with a distinct retry callback", async () => {
    const retry = vi.fn(), stop = vi.fn();
    const app = setup(createFilterCriteria(), { registry: null, definitionsStatus: "loading", onRetryDefinitions: retry, onStopUpdates: stop });
    await app.open(); expect(screen.getByText("Loading filter definitions…")).toBeVisible();
    expect(screen.getByLabelText("Preset")).toBeDisabled(); expect(screen.getByLabelText("Add property")).toBeDisabled();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "new name" } });
    await userEvent.selectOptions(screen.getByLabelText("Type"), "protein");
    await userEvent.selectOptions(screen.getByLabelText("Sort"), "modified");
    app.update({ definitionsStatus: "error", definitionsError: "Connection failed." });
    await userEvent.click(screen.getByRole("button", { name: "Retry filter definitions" }));
    expect(retry).toHaveBeenCalledOnce(); expect(stop).not.toHaveBeenCalled();
    expect(app.state()).toMatchObject({ name: "new name", type: "protein", sort: "modified" });
    await userEvent.click(screen.getByRole("button", { name: "Filters 2" }));
    expect(screen.getByText(/Filter definitions could not be loaded/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Retry filter definitions" })).toBeVisible();
  });

  it("renders supplied disjoint counts outside the editor and invokes only the supplied matrix actions", async () => {
    const stop = vi.fn(), retry = vi.fn();
    const app = setup(createFilterCriteria(), { updates: { status: "updating" }, onStopUpdates: stop, onRetryUpdates: retry, committedBasis: true });
    await app.open();
    const results = screen.getByLabelText("Filter results: 10 entries");
    expect(results.closest(".entry-filters-editor")).toBeNull();
    expect(within(results).getByText("Matching").nextElementSibling).toHaveTextContent("3");
    expect(within(results).getByText("Excluded").nextElementSibling).toHaveTextContent("2");
    expect(within(results).getByText("Pending").nextElementSibling).toHaveTextContent("1");
    expect(within(results).getByText("Unavailable").nextElementSibling).toHaveTextContent("4");
    expect(screen.getByText("Filters use committed structures during preview.")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Stop updates" }));
    expect(stop).toHaveBeenCalledOnce(); expect(app.updates).toHaveLength(0);
    app.update({ updates: { status: "stopped" } });
    await userEvent.click(screen.getByRole("button", { name: "Retry updates" }));
    expect(retry).toHaveBeenCalledOnce(); expect(app.updates).toHaveLength(0);
  });

  it("moves focus to a new numeric field, recovers to adjacent enable/Add after removal and returns to Filters on collapse", async () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { frames.push(callback); return frames.length; });
    const flush = () => act(() => { frames.splice(0).forEach(callback => callback(0)); });
    const app = setup(); await app.open();
    await userEvent.selectOptions(screen.getByLabelText("Add property"), "molecular_weight"); flush();
    expect(screen.getByRole("textbox", { name: numericLabel("molecular_weight", "Min") })).toHaveFocus();
    await userEvent.selectOptions(screen.getByLabelText("Add property"), "formal_charge"); flush();
    expect(screen.getByRole("textbox", { name: numericLabel("formal_charge", "Min") })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: `Remove ${descriptor("formal_charge").name}` })); flush();
    expect(screen.getByRole("checkbox", { name: `Enable ${descriptor("molecular_weight").name}` })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: `Remove ${descriptor("molecular_weight").name}` })); flush();
    expect(screen.getByLabelText("Add property")).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Filters 0" }));
    expect(screen.getByRole("button", { name: "Filters 0" })).toHaveFocus();
    expect(screen.queryByRole("combobox", { name: "Add property" })).not.toBeInTheDocument();
  });

  it("does not move focus for rejected transitions, retired visits or an unmounted editor", async () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { frames.push(callback); return frames.length; });
    const flush = () => act(() => { frames.splice(0).forEach(callback => callback(0)); });
    const app = setup(); await app.open(); flush();
    await userEvent.selectOptions(screen.getByLabelText("Add property"), "molecular_weight");
    app.nextVisit();
    const search = screen.getByRole("searchbox"); search.focus(); flush(); expect(search).toHaveFocus();
    app.rejectTransitions();
    await userEvent.selectOptions(screen.getByLabelText("Add property"), "formal_charge");
    search.focus(); flush(); expect(search).toHaveFocus(); expect(app.state().ranges).toHaveLength(0);
    app.unmount(); flush(); expect(document.activeElement).toBe(document.body);
    const replacement = setup(); await replacement.open();
    await userEvent.selectOptions(screen.getByLabelText("Add property"), "molecular_weight");
    replacement.unmount(); flush(); expect(document.activeElement).toBe(document.body);
  });

  it("does not focus a newly added field after its editor has been collapsed before the animation frame", async () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { frames.push(callback); return frames.length; });
    const app = setup(); await app.open();
    await userEvent.selectOptions(screen.getByLabelText("Add property"), "molecular_weight");
    const toggle = screen.getByRole("button", { name: "Filters 0" });
    await userEvent.click(toggle);
    act(() => { frames.splice(0).forEach(callback => callback(0)); });
    expect(toggle).toHaveFocus();
  });

  it("preserves the focused raw numeric DOM node/caret on asynchronous metadata/count arrivals", async () => {
    const initial = editRangeDraft(custom("molecular_weight", "1"), "molecular_weight", { minimum: "1e-" }).state;
    const app = setup(initial); await app.open();
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: numericLabel("molecular_weight", "Min") });
    field.focus(); field.setSelectionRange(2, 2);
    app.update({ registry: parseProfileRegistry(metadata), counts: { matching: 2, excluded: 2, pending: 0, unavailable: 6, total: 10 } });
    expect(screen.getByRole("textbox", { name: numericLabel("molecular_weight", "Min") })).toBe(field);
    expect(field).toHaveValue("1e-"); expect(field).toHaveFocus(); expect(field.selectionStart).toBe(2);
    expect(app.state().ranges[0].minimum?.value).toBe(1);
  });
});
