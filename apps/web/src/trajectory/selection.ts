import { useEffect } from "react";
import type { Project, Selection } from "../api/types";
import { canonicalSelection } from "../selection/selection";
import { useSelectionStore } from "../store/selection";

interface Saved { revision: number; atoms: number[] }
const pending = new Map<string, Promise<void>>();
const failed = new Set<string>();
const prefix = (project: string) => "/api/v1/projects/" + project + "/trajectories/";

export async function flushSelections(project: string, entries?: ReadonlySet<string>) {
  const root = prefix(project);
  const match = (url: string) => url.startsWith(root) && (!entries || entries.has(url.slice(root.length).split("/")[0]));
  while ([...pending.keys()].some(match)) {
    await Promise.all([...pending].filter(([key]) => match(key)).map(([, promise]) => promise));
  }
  if ([...failed].some(match)) throw Error("Unsaved trajectory selection.");
}

async function request(url: string, next?: Saved): Promise<Saved> {
  const body = next && JSON.stringify(next);
  const response = await fetch(url, body ? {
    method: "PUT", headers: { "Content-Type": "application/json" }, body, keepalive: body.length < 48000,
  } : { cache: "no-store" });
  if (!response.ok) throw Error("Selection unavailable");
  return await response.json() as Saved;
}

function ids(selection: Selection, entry: string) {
  return selection.atoms.filter(ref => ref.structure_id === entry).map(ref => ref.atom_id).sort((a, b) => a - b);
}

function equal(left: number[], right: number[]) {
  return left.length === right.length && left.every((id, i) => id === right[i]);
}

interface Binding {
  id: string;
  url: string;
  saved?: Saved;
  latest?: number[];
  writing?: boolean;
}

// Serialize initial reads and writes per entry, even across React effect lifetimes.
// Each queued task stays visible to archive export until it settles.
function enqueue(url: string, run: () => Promise<void>, report: () => void) {
  const previous = pending.get(url) ?? Promise.resolve();
  const task = previous.then(run).catch(() => {
    failed.add(url);
    report();
  }).finally(() => {
    if (pending.get(url) === task) pending.delete(url);
  });
  pending.set(url, task);
  return task;
}

export function bindSelections(project: string, entries: string[], warn: () => void) {
  const store = useSelectionStore;
  let closed = false;
  let restoring = false;
  const before = store.getState().selection;
  const items: Binding[] = entries.map(id => ({ id, url: prefix(project) + id + "/selection" }));
  const report = () => { if (!closed) warn(); };
  const reads = items.map(item => enqueue(item.url, async () => {
    item.saved = await request(item.url);
    failed.delete(item.url);
  }, report));

  // Membership changes and unrelated selections are not edits to an existing
  // recording. Only a local gesture can supply a new write target.
  const stop = store.subscribe((current, previous) => {
    if (restoring || current.projectId !== project || current.selection === previous.selection) return;
    for (const item of items) {
      const next = ids(current.selection, item.id);
      if (equal(next, ids(previous.selection, item.id)) &&
          (before.atoms.length || item.latest || restoringComplete)) continue;
      item.latest = next;
      if (item.writing) continue;
      item.writing = true;
      void enqueue(item.url, async () => {
        if (!item.saved || failed.has(item.url)) return;
        while (item.latest && !equal(item.latest, item.saved.atoms)) {
          const atoms = item.latest;
          const answer = await request(item.url, { revision: item.saved.revision, atoms });
          if (!equal(answer.atoms, atoms)) throw Error("Unexpected selection response");
          item.saved = answer;
        }
        item.writing = false;
      }, report);
    }
  });

  let restoringComplete = false;
  void Promise.all(reads).then(() => {
    restoringComplete = true;
    const state = store.getState();
    if (closed || state.projectId !== project || state.selection !== before || before.atoms.length) return;
    const atoms = items.flatMap(({ saved, id }) =>
      saved?.atoms.map(atom_id => ({ atom_id, structure_id: id })) ?? []);
    if (atoms.length) {
      restoring = true;
      try { state.apply(canonicalSelection(atoms, "atom", "saved"), "replace"); }
      finally { restoring = false; }
    }
  });
  return () => { closed = true; stop(); };
}

export function useRecordingSelections(project: Project | undefined, warn: () => void) {
  const projectId = project?.id;
  const entries = JSON.stringify(project?.entries.filter(entry => entry.trajectory && entry.visible).map(e => e.id).sort() ?? []);
  useEffect(() => {
    if (projectId && entries !== "[]") return bindSelections(projectId, JSON.parse(entries) as string[], warn);
  }, [projectId, entries, warn]);
}
