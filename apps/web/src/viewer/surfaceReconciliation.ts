import type { SurfaceIdentity, SurfaceObject } from "../api/types";
import type { ViewerStructure } from "./MolecularViewer";

export const surfaceIdentityKey = (identity: SurfaceIdentity) => JSON.stringify([identity.entryId, identity.surfaceId]);
export const surfaceDefinitionKey = (source: ViewerStructure, surface: SurfaceObject) =>
  JSON.stringify([surface.source, source.pockets?.[surface.id] ?? null]);

interface EntrySnapshot {
  entryId: string;
  label: string;
  normalized: ViewerStructure["normalized"];
  hierarchy: ViewerStructure["hierarchy"];
  projection: ViewerStructure["projection"];
  atomIds: number[];
  settings: string;
  nonLocalSettings: string;
  surfaces: Map<string, { definition: string; appearance: string; visible: boolean; name: string }>;
}
export interface SurfaceSyncSnapshot { isolation: string; entries: EntrySnapshot[] }

/** Only display definitions are serialized; molecular data retains immutable identity. */
export function captureSurfaceSync(sources: readonly ViewerStructure[], isolation: unknown): SurfaceSyncSnapshot {
  return { isolation: JSON.stringify(isolation), entries: sources.map(source => {
    const { surface_objects: surfaces, ...settings } = source.settings;
    const { representations, components, labels, selection_colors, selection_nonpolar_hydrogens } = settings;
    return { entryId: source.entryId, label: source.label, normalized: source.normalized,
      hierarchy: source.hierarchy, projection: { ...source.projection }, atomIds: [...source.atomIds],
      settings: JSON.stringify(settings),
      nonLocalSettings: JSON.stringify([representations, components, labels, selection_colors, selection_nonpolar_hydrogens]),
      surfaces: new Map(surfaces.map(surface => [surface.id, {
        definition: surfaceDefinitionKey(source, surface), appearance: JSON.stringify(surface.appearance),
        visible: surface.visible, name: surface.name,
      }])) };
  }) };
}

function comparable(previous: SurfaceSyncSnapshot | undefined, next: SurfaceSyncSnapshot): previous is SurfaceSyncSnapshot {
  return Boolean(previous && previous.isolation === next.isolation && previous.entries.length === next.entries.length);
}

function sameMolecule(a: EntrySnapshot, b: EntrySnapshot): boolean {
  return a.entryId === b.entryId && a.label === b.label && a.normalized === b.normalized && a.hierarchy === b.hierarchy
    && a.projection.format === b.projection.format && a.projection.data === b.projection.data
    && a.atomIds.length === b.atomIds.length && a.atomIds.every((id, index) => id === b.atomIds[index]);
}

function surfaceChanges(a: EntrySnapshot, b: EntrySnapshot): SurfaceIdentity[] {
  return [...new Set([...a.surfaces.keys(), ...b.surfaces.keys()])].flatMap(id => {
    const old = a.surfaces.get(id), current = b.surfaces.get(id);
    return !old || !current || old.definition !== current.definition || old.appearance !== current.appearance
      || old.visible !== current.visible || old.name !== current.name ? [{ entryId: b.entryId, surfaceId: id }] : [];
  });
}

/** Undefined requires the existing conservative molecular rebuild. */
export function surfaceSyncChanges(previous: SurfaceSyncSnapshot | undefined, next: SurfaceSyncSnapshot): SurfaceIdentity[] | undefined {
  if (!comparable(previous, next)) return undefined;
  const changes: SurfaceIdentity[] = [];
  for (let index = 0; index < next.entries.length; index++) {
    const a = previous.entries[index], b = next.entries[index];
    if (!sameMolecule(a, b) || a.settings !== b.settings) return undefined;
    changes.push(...surfaceChanges(a, b));
  }
  return changes;
}

/** Local channels replace ordinary display components while retaining molecular and surface owners. */
export function localChannelSyncChanges(previous: SurfaceSyncSnapshot | undefined, next: SurfaceSyncSnapshot): Set<string> | undefined {
  if (!comparable(previous, next)) return undefined;
  const changes = new Set<string>();
  for (let index = 0; index < next.entries.length; index++) {
    const a = previous.entries[index], b = next.entries[index];
    if (!sameMolecule(a, b) || a.nonLocalSettings !== b.nonLocalSettings || surfaceChanges(a, b).length) return undefined;
    if (a.settings !== b.settings) changes.add(b.entryId);
  }
  return changes;
}

/** One running update and one replaceable latest intent per surface object. */
export class SurfaceUpdateQueue {
  private tasks = new Map<string, { latest?: () => Promise<void>; promise: Promise<void> }>();
  private disposed = false;
  request(key: string, update: () => Promise<void>): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const previous = this.tasks.get(key);
    if (previous) { previous.latest = update; return previous.promise; }
    const task: { latest?: () => Promise<void>; promise: Promise<void> } = { latest: update, promise: Promise.resolve() };
    this.tasks.set(key, task);
    task.promise = Promise.resolve().then(async () => {
      let failure: { error: unknown } | undefined;
      try {
        while (!this.disposed && task.latest) {
          const latest = task.latest; task.latest = undefined;
          try { await latest(); failure = undefined; }
          catch (error) { failure = { error }; }
        }
        if (failure) throw failure.error;
      } finally {
        if (this.tasks.get(key) === task) this.tasks.delete(key);
      }
    });
    return task.promise;
  }
  dispose() { this.disposed = true; for (const task of this.tasks.values()) task.latest = undefined; this.tasks.clear(); }
}
