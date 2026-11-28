import { QueryClient, replaceEqualDeep } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../api/types";
import { createEntryFilterProjectRefresh } from "../entryFilters/projectRefresh";
import { EntryFilterSession } from "../entryFilters/session";
import { setFilterName } from "../entryFilters/criteria";
import { useWorkspaceStore } from "../store/workspace";
import { propertyProject } from "./ligand-properties-fixtures";

const clients: QueryClient[] = [], releases: (() => void)[] = [];
afterEach(() => {
  releases.splice(0).reverse().forEach(release => release());
  clients.splice(0).forEach(client => client.clear());
  useWorkspaceStore.getState().setActiveProjectId(null); vi.restoreAllMocks();
});
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject };
}
function setup() {
  const initial = { ...propertyProject(), revision: 4 }, key = ["project", initial.id] as const;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }); clients.push(client);
  const sharing = vi.fn((before: unknown, after: unknown) => replaceEqualDeep(before, after));
  // initialData gives reset a real same-query/same-pointer/same-count ABA target.
  const query = client.getQueryCache().build<Project>(client, { queryKey: key, initialData: initial, structuralSharing: sharing });
  const owner = new EntryFilterSession(); owner.activate(initial.id); const ticket = owner.capture();
  useWorkspaceStore.getState().setActiveProjectId(initial.id);
  const pending = deferred<Project>(), read = vi.fn<(id: string, signal: AbortSignal) => Promise<Project>>(() => pending.promise);
  const refresh = createEntryFilterProjectRefresh({ client, owner, ticket, readProject: read });
  const abort = new AbortController(), events: string[] = [];
  releases.push(client.getQueryCache().subscribe(event => {
    if (event.type === "updated") events.push(`${JSON.stringify(event.query.queryKey)}:${event.action.type}`);
  }));
  const success = () => events.filter(event => event.endsWith(":success"));
  return { client, initial, key, query, sharing, owner, ticket, pending, read, refresh, abort, events, success,
    next: { ...structuredClone(initial), revision: initial.revision + 1, name: "Fresh canonical name" } };
}
function assertRefused(h: ReturnType<typeof setup>, successes: readonly string[], data: Project | undefined) {
  expect(h.client.getQueryData(h.key)).toBe(data); expect(h.success()).toEqual(successes);
}

describe("captured canonical filter project refresh", () => {
  it("publishes one current response, forwards its own signal and retains nested structural sharing", async () => {
    const h = setup(), summaries = [{ id: h.initial.id, name: "List remains owned elsewhere" }], geometry = { coordinates: [1, 2, 3] };
    h.client.setQueryData(["projects"], summaries); h.client.setQueryData(["geometry", h.initial.id], geometry);
    const list = h.client.getQueryCache().find({ queryKey: ["projects"], exact: true })!, before = h.query.state.dataUpdateCount;
    h.events.length = 0; const work = h.refresh(h.initial.id, h.abort.signal);
    expect(h.read).toHaveBeenCalledExactlyOnceWith(h.initial.id, h.abort.signal);
    h.pending.resolve(h.next); await work;
    const actual = h.client.getQueryData<Project>(h.key)!;
    expect(actual.name).toBe(h.next.name); expect(actual.entries).toBe(h.initial.entries);
    expect(h.query.state.dataUpdateCount).toBe(before + 1); expect(h.success()).toEqual([`${JSON.stringify(h.key)}:success`]);
    expect(h.query.options.structuralSharing).toBe(h.sharing); expect(h.sharing).toHaveBeenCalledTimes(1);
    expect(h.client.getQueryData(["projects"])).toBe(summaries); expect(list.state.isInvalidated).toBe(false);
    expect(h.client.getQueryData(["geometry", h.initial.id])).toBe(geometry);
  });

  it("permits current equal-revision responses and ordinary criteria edits without rebinding", async () => {
    const h = setup(), work = h.refresh(h.initial.id, h.abort.signal);
    h.owner.transition(h.ticket, latest => setFilterName(latest, "Different criteria"));
    h.pending.resolve({ ...h.next, revision: h.initial.revision }); await work;
    expect(h.client.getQueryData<Project>(h.key)?.name).toBe(h.next.name); expect(h.success()).toHaveLength(1);
  });

  for (const fault of ["lower revision", "wrong response project"] as const) {
    it(`refuses ${fault} without a success publication`, async () => {
      const h = setup(), work = h.refresh(h.initial.id, h.abort.signal);
      h.pending.resolve(fault === "lower revision" ? { ...h.next, revision: 3 } : { ...h.next, id: "other-project" });
      await work; assertRefused(h, [], h.initial);
    });
  }

  for (const write of ["same pointer", "equal revision", "newer revision"] as const) {
    it(`retires after an intervening ${write} cache publication`, async () => {
      const h = setup(), work = h.refresh(h.initial.id, h.abort.signal);
      const current = write === "same pointer" ? h.initial
        : { ...h.initial, name: "Intervening canonical edit", revision: write === "newer revision" ? 9 : h.initial.revision };
      h.client.setQueryData(h.key, current); const data = h.client.getQueryData<Project>(h.key), publications = [...h.success()];
      h.pending.resolve({ ...h.next, revision: 10 }); await work; assertRefused(h, publications, data);
    });
  }

  it("rejects exact same-count/same-pointer reset ABA", async () => {
    const h = setup(), count = h.query.state.dataUpdateCount, work = h.refresh(h.initial.id, h.abort.signal);
    h.query.reset(); expect(h.query.state.data).toBe(h.initial); expect(h.query.state.dataUpdateCount).toBe(count);
    h.pending.resolve(h.next); await work; assertRefused(h, [], h.initial);
  });

  it("rejects setState restoring an earlier data counter", async () => {
    const h = setup(), count = h.query.state.dataUpdateCount, work = h.refresh(h.initial.id, h.abort.signal);
    h.client.setQueryData(h.key, h.initial); h.query.setState({ dataUpdateCount: count });
    expect(h.query.state.dataUpdateCount).toBe(count); const publications = [...h.success()];
    h.pending.resolve(h.next); await work; assertRefused(h, publications, h.initial);
  });

  it("rejects a real shared-fetch cancellation revert with the same query/data/count", async () => {
    const h = setup(), shared = deferred<Project>(); let sharedSignal!: AbortSignal;
    const sharedWork = h.client.fetchQuery({ queryKey: h.key, staleTime: 0,
      queryFn: ({ signal }) => { sharedSignal = signal; return shared.promise; } });
    const observedShared = sharedWork.catch(() => undefined), count = h.query.state.dataUpdateCount;
    const work = h.refresh(h.initial.id, h.abort.signal);
    await h.client.cancelQueries({ queryKey: h.key, exact: true }, { revert: true }); await observedShared;
    expect(sharedSignal.aborted).toBe(true); expect(h.abort.signal.aborted).toBe(false);
    expect(h.query.state.dataUpdateCount).toBe(count); expect(h.query.state.data).toBe(h.initial);
    h.pending.resolve(h.next); await work; assertRefused(h, [], h.initial);
  });

  for (const recreate of [false, true]) {
    it(`does not publish into a ${recreate ? "removed/recreated" : "removed"} query`, async () => {
      const h = setup(), work = h.refresh(h.initial.id, h.abort.signal);
      h.client.removeQueries({ queryKey: h.key, exact: true });
      if (recreate) h.client.setQueryData(h.key, h.initial);
      const data = h.client.getQueryData<Project>(h.key), publications = [...h.success()];
      expect(h.client.getQueryCache().find({ queryKey: h.key, exact: true })).not.toBe(h.query);
      h.pending.resolve(h.next); await work; assertRefused(h, publications, data);
      if (!recreate) expect(h.client.getQueryCache().find({ queryKey: h.key, exact: true })).toBeUndefined();
    });
  }

  it("does not dispatch or recreate a query missing at request start", async () => {
    const h = setup(); h.client.removeQueries({ queryKey: h.key, exact: true });
    await h.refresh(h.initial.id, h.abort.signal);
    expect(h.read).not.toHaveBeenCalled(); expect(h.client.getQueryCache().getAll()).toEqual([]); expect(h.success()).toEqual([]);
  });

  for (const retirement of ["project ABA", "connection", "client replacement", "workspace without owner transition"] as const) {
    it(`rejects a held completion after ${retirement}`, async () => {
      const h = setup(), work = h.refresh(h.initial.id, h.abort.signal);
      if (retirement === "project ABA") {
        h.owner.observeProjectTransition("other-project"); h.owner.observeProjectTransition(h.initial.id);
      } else if (retirement === "connection") {
        h.owner.deactivate(); h.owner.activate(h.initial.id);
      } else if (retirement === "client replacement") {
        // The canonical bridge retires the old owner when replacing its client.
        h.owner.deactivate();
        const replacement = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } }); clients.push(replacement);
        replacement.setQueryData(h.key, h.initial);
      } else useWorkspaceStore.getState().setActiveProjectId("other-project");
      h.pending.resolve(h.next); await work; assertRefused(h, [], h.initial);
    });
  }

  it("never redirects the immutable callback through mutated options", async () => {
    const h = setup(), replacement = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } }); clients.push(replacement);
    const options: { client: QueryClient; owner: EntryFilterSession; ticket: typeof h.ticket;
      readProject: (id: string, signal: AbortSignal) => Promise<Project> } = {
      client: h.client, owner: h.owner, ticket: h.ticket, readProject: h.read };
    const refresh = createEntryFilterProjectRefresh(options);
    options.client = replacement; options.owner = new EntryFilterSession();
    options.readProject = vi.fn(() => Promise.reject(new Error("Replacement API must not run")));
    const work = refresh(h.initial.id, h.abort.signal); h.pending.resolve(h.next); await work;
    expect(h.read).toHaveBeenCalledOnce(); expect(replacement.getQueryCache().getAll()).toEqual([]);
    expect(h.client.getQueryData<Project>(h.key)?.name).toBe(h.next.name);
  });

  it("pre-abort and a mismatched requested project do not dispatch", async () => {
    const h = setup(); h.abort.abort(); await h.refresh(h.initial.id, h.abort.signal);
    await h.refresh("other-project", new AbortController().signal); expect(h.read).not.toHaveBeenCalled(); expect(h.success()).toEqual([]);
  });

  it("own abort suppresses a late response without cancelling another consumer's fetch", async () => {
    const h = setup(), shared = deferred<Project>(); let sharedSignal!: AbortSignal;
    const sharedWork = h.client.fetchQuery({ queryKey: h.key, staleTime: 0,
      queryFn: ({ signal }) => { sharedSignal = signal; return shared.promise; } });
    const work = h.refresh(h.initial.id, h.abort.signal); h.abort.abort();
    expect(sharedSignal.aborted).toBe(false); h.pending.resolve(h.next); await work; assertRefused(h, [], h.initial);
    shared.resolve({ ...h.next, name: "Independent shared fetch" }); await sharedWork;
    expect(h.client.getQueryData<Project>(h.key)?.name).toBe("Independent shared fetch");
  });

  it("releases its exact cache subscription on error and propagates the original failure", async () => {
    const h = setup(), cache = h.client.getQueryCache(), subscribe = cache.subscribe.bind(cache); let active = 0;
    vi.spyOn(cache, "subscribe").mockImplementation(listener => {
      active++; const release = subscribe(listener); return () => { active--; release(); };
    });
    const error = new Error("Actual GET failed"), work = h.refresh(h.initial.id, h.abort.signal);
    expect(active).toBe(1); h.pending.reject(error); await expect(work).rejects.toBe(error);
    expect(active).toBe(0); assertRefused(h, [], h.initial);
  });

  it("releases its subscription immediately on abort, even when the read ignores it until later", async () => {
    const h = setup(), cache = h.client.getQueryCache(), subscribe = cache.subscribe.bind(cache); let active = 0;
    vi.spyOn(cache, "subscribe").mockImplementation(listener => {
      active++; const release = subscribe(listener); return () => { active--; release(); };
    });
    const work = h.refresh(h.initial.id, h.abort.signal); expect(active).toBe(1);
    h.abort.abort(); expect(active).toBe(0); h.pending.resolve(h.next); await work;
    expect(active).toBe(0); assertRefused(h, [], h.initial);
  });
});
