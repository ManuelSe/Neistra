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
  await Promise.all([...pending].filter(([key]) => match(key)).map(([, promise]) => promise));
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

// Restore as one selection so a later user gesture always wins, even when
// several recording preferences arrive out of order.
export function bindSelections(project: string, entries: string[], warn: () => void) {
  const store = useSelectionStore;
  let closed = false;
  const before = store.getState().selection;
  const sources = entries.map(id => ({ id, url: prefix(project) + id + "/selection" }));
  let stop: (() => void) | undefined;
  void Promise.all(sources.map(async ({ id, url }) => {
    await pending.get(url);
    const saved = await request(url);
    return { id, url, saved, latest: saved.atoms };
  })).then(items => {
    const state = store.getState();
    if (closed || state.projectId !== project) return;
    for (const item of items) failed.delete(item.url);
    if (state.selection === before && !before.atoms.length) {
      const atoms = items.flatMap(({ saved, id }) => saved.atoms.map(atom_id => ({ atom_id, structure_id: id })));
      if (atoms.length) state.apply(canonicalSelection(atoms, "atom", "saved"), "replace");
    }
    const update = (selection: Selection) => {
      for (const item of items) {
        const { id, url } = item;
        item.latest = ids(selection, id);
        if (pending.has(url) || failed.has(url)) continue;
        const changed = () => item.latest.length !== item.saved.atoms.length ||
          item.latest.some((v, i) => v !== item.saved.atoms[i]);
        if (!changed()) continue;
        const drain = async () => {
          while (changed()) {
            const atoms = item.latest;
            const answer = await request(url, { revision: item.saved.revision, atoms });
            if (answer.atoms.length !== atoms.length || answer.atoms.some((id, i) => id !== atoms[i])) {
              throw Error("Unexpected selection response");
            }
            item.saved = answer;
          }
        };
        const task = drain().catch(() => {
          failed.add(url);
          if (!closed) warn();
        }).finally(() => pending.delete(url));
        pending.set(url, task);
      }
    };
    stop = store.subscribe((current, previous) => {
      if (current.projectId === project && current.selection !== previous.selection) update(current.selection);
    });
    update(store.getState().selection);
  }).catch(() => { if (!closed) warn(); });
  return () => { closed = true; stop?.(); };
}

export function useRecordingSelections(project: Project | undefined, warn: () => void) {
  const projectId = project?.id;
  const entries = JSON.stringify(project?.entries.filter(entry => entry.trajectory && entry.visible).map(e => e.id).sort() ?? []);
  useEffect(() => {
    if (projectId && entries !== "[]") return bindSelections(projectId, JSON.parse(entries) as string[], warn);
  }, [projectId, entries, warn]);
}
