import { describe, expect, it, vi } from "vitest";
import metadata from "../../../../tests/fixtures/profiles/registry.json";
import { addFilterRange, applyFilterPreset, browseFilterPreset, editRangeDraft, setFilterName, setRangeEnabled } from "../entryFilters/criteria";
import { EntryFilterSession } from "../entryFilters/session";
import type { CriteriaTransition, FilterCriteria } from "../entryFilters/types";
import { parseProfileRegistry } from "../ligandProfiles/validate";

const registry = parseProfileRegistry(metadata);
function state(result: CriteriaTransition): FilterCriteria {
  expect(result.ok).toBe(true); return result.state;
}
function session(projectId: string | null = "A") {
  const owner = new EntryFilterSession(); owner.activate(projectId); return owner;
}

describe("ephemeral current project filter criteria", () => {
  it("checks lifetime without publishing and keeps ordinary edits distinct from retirement", () => {
    const owner = session(), ticket = owner.capture(), listener = vi.fn();
    owner.subscribe(listener);
    const before = owner.getSnapshot();
    for (let count = 0; count < 10; count++) expect(owner.isCurrent(ticket)).toBe(true);
    expect(owner.getSnapshot()).toBe(before); expect(listener).not.toHaveBeenCalled();
    owner.transition(ticket, latest => setFilterName(latest, "Ordinary edit"));
    expect(owner.isCurrent(ticket)).toBe(true);
    const edited = owner.getSnapshot(); listener.mockClear();
    expect(owner.isCurrent(ticket)).toBe(true); expect(owner.getSnapshot()).toBe(edited);
    expect(listener).not.toHaveBeenCalled();
    owner.deactivate(); expect(owner.isCurrent(ticket)).toBe(false);
    owner.activate("A"); expect(owner.isCurrent(ticket)).toBe(false);
    const reconnected = owner.capture(); expect(owner.isCurrent(reconnected)).toBe(true);
    owner.observeProjectTransition("B"); owner.observeProjectTransition("A");
    expect(owner.isCurrent(reconnected)).toBe(false);
    expect(owner.isCurrent(session().capture())).toBe(false);
    owner.observeProjectTransition(null); expect(owner.isCurrent(owner.capture())).toBe(false);
  });

  it("returns a cached pure snapshot and captures immutable tickets without publication", () => {
    const owner = new EntryFilterSession(), listener = vi.fn();
    owner.subscribe(listener);
    const before = owner.getSnapshot(), ticket = owner.capture(before);
    for (let count = 0; count < 10; count++) {
      expect(owner.getSnapshot()).toBe(before); owner.capture(before);
    }
    expect(listener).not.toHaveBeenCalled(); expect(Object.isFrozen(before)).toBe(true);
    expect(Object.isFrozen(ticket)).toBe(true); expect(before.revision).toBe(0);
    owner.activate("A");
    expect(listener).toHaveBeenCalledTimes(1); expect(owner.getSnapshot()).not.toBe(before);
    expect(owner.getSnapshot().revision).toBe(1);
    const update = vi.fn((latest: FilterCriteria) => setFilterName(latest, "obsolete"));
    expect(owner.transition(ticket, update)).toBeNull(); expect(update).not.toHaveBeenCalled();
  });

  it("publishes once for a change and keeps no-op snapshots stable", () => {
    const owner = session(), listener = vi.fn(), ticket = owner.capture();
    const release = owner.subscribe(listener);
    const before = owner.getSnapshot();
    owner.observeProjectTransition("A"); owner.activate("A");
    owner.transition(ticket, latest => latest);
    expect(owner.getSnapshot()).toBe(before); expect(listener).not.toHaveBeenCalled();
    owner.transition(ticket, latest => setFilterName(latest, "  alpha, Beta "));
    expect(owner.getSnapshot().criteria.name).toBe("  alpha, Beta "); expect(listener).toHaveBeenCalledTimes(1);
    release(); owner.transition(ticket, latest => setFilterName(latest, "later"));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("applies an old render's valid ticket to latest criteria rather than its old state", () => {
    const owner = session(), rendered = owner.getSnapshot(), ticket = owner.capture(rendered);
    owner.transition(ticket, latest => setFilterName(latest, "Alpha"));
    owner.transition(ticket, latest => Object.freeze({ ...latest, type: "ligand", sort: "atoms" }));
    const current = owner.getSnapshot();
    expect(current.criteria).toMatchObject({ name: "Alpha", type: "ligand", sort: "atoms" });
    expect(current.criteria.ranges).toBe(rendered.criteria.ranges);
    expect(current.criteria.drafts).toBe(rendered.criteria.drafts);
    expect(current.visit).toBe(rendered.visit); expect(current.connection).toBe(rendered.connection);
  });

  it("observes each actual A B A transition without retaining per-project history", () => {
    const owner = session(), first = owner.getSnapshot(), ticket = owner.capture(first), seen: string[] = [];
    owner.transition(ticket, latest => setFilterName(latest, "Alpha"));
    owner.subscribe(() => { seen.push(owner.getSnapshot().projectId!); });
    owner.observeProjectTransition("B");
    owner.transition(owner.capture(), latest => setFilterName(latest, "Beta"));
    owner.observeProjectTransition("A");
    expect(seen).toEqual(["B", "B", "A"]);
    expect(owner.getSnapshot().criteria.name).toBe(""); expect(owner.getSnapshot().visit).not.toBe(first.visit);
    const update = vi.fn((latest: FilterCriteria) => setFilterName(latest, "Late Alpha"));
    const current = owner.getSnapshot();
    expect(owner.transition(ticket, update)).toBeNull(); expect(update).not.toHaveBeenCalled();
    expect(owner.getSnapshot()).toBe(current);
  });

  it("resets on close/reopen and rejects actions without a project", () => {
    const owner = session(), old = owner.capture();
    owner.transition(old, latest => setFilterName(latest, "Before close"));
    owner.observeProjectTransition(null);
    expect(owner.getSnapshot().criteria.name).toBe("");
    expect(owner.transition(owner.capture(), latest => setFilterName(latest, "No project"))).toBeNull();
    owner.observeProjectTransition("A");
    expect(owner.getSnapshot().criteria.name).toBe("");
    expect(owner.transition(old, latest => setFilterName(latest, "Old visit"))).toBeNull();
  });

  it("preserves name, preset, drafts, type and sort across same-project reconnect", () => {
    const owner = session(), ticket = owner.capture();
    owner.transition(ticket, latest => Object.freeze({ ...latest, name: "Alpha", type: "protein", sort: "modified" }));
    owner.transition(ticket, latest => browseFilterPreset(latest, "teague-lead-range", registry));
    owner.transition(ticket, latest => applyFilterPreset(latest, registry));
    owner.transition(ticket, latest => editRangeDraft(latest, "molecular_weight", { maximum: "1e" }));
    const before = owner.getSnapshot();
    owner.deactivate();
    expect(owner.getSnapshot().criteria).toBe(before.criteria);
    expect(owner.transition(ticket, latest => setFilterName(latest, "Disconnected"))).toBeNull();
    owner.activate("A");
    const after = owner.getSnapshot();
    expect(after.criteria).toBe(before.criteria); expect(after.error).toBe(before.error);
    expect(after.visit).toBe(before.visit); expect(after.connection).not.toBe(before.connection);
    expect(owner.transition(ticket, latest => setFilterName(latest, "Before reconnect"))).toBeNull();
    expect(after.criteria).toMatchObject({ name: "Alpha", type: "protein", sort: "modified", browsedProfileId: "teague-lead-range" });
    expect(after.criteria.drafts.molecular_weight.maximum).toBe("1e");
  });

  it("resets criteria and transient errors when activation finds another project", () => {
    const owner = session(), ticket = owner.capture();
    owner.transition(ticket, latest => addFilterRange(latest, "unknown", registry));
    expect(owner.getSnapshot().error).toBe("Unknown property.");
    owner.deactivate(); owner.activate("B");
    expect(owner.getSnapshot()).toMatchObject({ projectId: "B", error: null });
    expect(owner.getSnapshot().criteria.name).toBe(""); expect(owner.getSnapshot().criteria.ranges).toEqual([]);
  });

  it("publishes invalid drafts and their error while keeping the last valid applied bound", () => {
    const owner = session(), ticket = owner.capture();
    owner.transition(ticket, latest => addFilterRange(latest, "molecular_weight", registry));
    owner.transition(ticket, latest => editRangeDraft(latest, "molecular_weight", { maximum: "400" }));
    owner.transition(ticket, latest => setRangeEnabled(latest, "molecular_weight", true));
    const valid = owner.getSnapshot(), listener = vi.fn(); owner.subscribe(listener);
    const invalid = owner.transition(ticket, latest => editRangeDraft(latest, "molecular_weight", { maximum: "1e" }));
    expect(invalid?.ok).toBe(false); expect(invalid?.error).toBeTruthy();
    expect(owner.getSnapshot().criteria).toBe(invalid?.state);
    expect(owner.getSnapshot().criteria.ranges).toBe(valid.criteria.ranges);
    expect(owner.getSnapshot().criteria.ranges[0]).toMatchObject({ enabled: true, maximum: { value: 400, inclusive: true } });
    expect(owner.getSnapshot().criteria.drafts.molecular_weight.maximum).toBe("1e");
    expect(owner.getSnapshot().error).toBe(invalid?.error); expect(listener).toHaveBeenCalledTimes(1);
    owner.transition(ticket, latest => editRangeDraft(latest, "molecular_weight", { maximum: "350" }));
    expect(owner.getSnapshot().error).toBeNull();
    expect(owner.getSnapshot().criteria.ranges[0].maximum?.value).toBe(350);
  });

  it("publishes an action error even when the pure helper retains the same criteria", () => {
    const owner = session(), ticket = owner.capture(), before = owner.getSnapshot(), listener = vi.fn();
    owner.subscribe(listener);
    const rejected = owner.transition(ticket, latest => applyFilterPreset(latest, registry));
    expect(rejected?.ok).toBe(false); expect(owner.getSnapshot().criteria).toBe(before.criteria);
    expect(owner.getSnapshot().error).toBe("Choose an available preset."); expect(listener).toHaveBeenCalledTimes(1);
  });

  it("rejects another owner's tickets and cannot revive a snapshot captured before reconnect", () => {
    const owner = session(), other = session(), rendered = owner.getSnapshot();
    expect(owner.transition(other.capture(), latest => setFilterName(latest, "Foreign"))).toBeNull();
    owner.deactivate(); owner.activate("A");
    const lateCaptured = owner.capture(rendered);
    expect(owner.transition(lateCaptured, latest => setFilterName(latest, "Late capture"))).toBeNull();
    expect(owner.getSnapshot().criteria.name).toBe("");
  });

  it("does not overwrite reentrant project or criteria transitions", () => {
    const owner = session(), ticket = owner.capture();
    expect(owner.transition(ticket, latest => {
      owner.observeProjectTransition("B"); return setFilterName(latest, "A after B");
    })).toBeNull();
    expect(owner.getSnapshot()).toMatchObject({ projectId: "B", criteria: { name: "" } });
    const current = owner.capture();
    expect(owner.transition(current, latest => {
      owner.transition(current, next => Object.freeze({ ...next, sort: "atoms" }));
      return setFilterName(latest, "Outer stale state");
    })).toBeNull();
    expect(owner.getSnapshot().criteria).toMatchObject({ sort: "atoms", name: "" });
  });

  it("keeps retained preset ownership in existing pure transitions", () => {
    const owner = session(), ticket = owner.capture();
    owner.transition(ticket, latest => applyFilterPreset(state(browseFilterPreset(latest, "ro5", registry)), registry));
    const before = owner.getSnapshot();
    owner.transition(ticket, latest => setFilterName(latest, "Preserve definitions"));
    expect(owner.getSnapshot().criteria.resetPreset).toBe(before.criteria.resetPreset);
    expect(owner.getSnapshot().criteria.ranges).toBe(before.criteria.ranges);
  });
});
