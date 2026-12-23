import { useSyncExternalStore } from "react";
import type { AtomReference, Entry, Point3D } from "../api/types";
import type { RecordedFrame } from "./frameStream";

interface Displayed {
  artifact: string;
  topology: string;
  segments: string[];
  frame: RecordedFrame;
  basis: string;
}

export type PresentedFrames = ReadonlyMap<string, Displayed | null>;
const frames = new Map<string, Displayed>();
const listeners = new Set<() => void>();
const key = (project: string, entry: string) => JSON.stringify([project, entry]);
let revision = 0;
function changed() {
  ++revision;
  for (const notify of listeners) notify();
}

export function publishFrame(projectId: string, entry: Entry, frame: RecordedFrame, basis: string) {
  const source = entry.trajectory;
  if (!source || !entry.current_artifact_id || !entry.visible || source.topology.id !== frame.topology ||
    !source.segments.some(segment => segment.id === frame.segment) || frame.xyz.length !== source.atom_count * 3) return;
  const previous = frames.get(key(projectId, entry.id));
  if (previous?.frame === frame && previous.basis === basis && previous.artifact === entry.current_artifact_id &&
    previous.segments.length === source.segments.length && previous.segments.every((id, i) => source.segments[i].id === id)) return;
  frames.set(key(projectId, entry.id), { artifact: entry.current_artifact_id, topology: frame.topology,
    segments: source.segments.map(segment => segment.id), frame, basis });
  changed();
}

export function retireFrame(projectId: string, entryId: string) {
  if (frames.delete(key(projectId, entryId))) changed();
}

/** A missing map entry is static. Null means a recording with no acknowledged current frame. */
export function presentedFrames(projectId: string, entries: readonly Entry[]): PresentedFrames {
  const result = new Map<string, Displayed | null>();
  for (const entry of entries) {
    const source = entry.trajectory;
    if (!source) continue;
    const sample = frames.get(key(projectId, entry.id));
    result.set(entry.id, sample && entry.visible && sample.artifact === entry.current_artifact_id &&
      sample.topology === source.topology.id && source.segments.length === sample.segments.length &&
      source.segments.every((segment, i) => segment.id === sample.segments[i]) ? sample : null);
  }
  return result;
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export function usePresentedFrames(projectId: string, entries: readonly Entry[], enabled: boolean) {
  useSyncExternalStore(subscribe, () => enabled ? revision : 0);
  return presentedFrames(projectId, entries);
}

export function displayPoint(display: PresentedFrames | undefined, entry: string, sourceIndex: number, fallback: Point3D): Point3D | null {
  const sample = display?.get(entry);
  if (sample === undefined) return fallback;
  const i = sourceIndex * 3;
  if (!sample || !Number.isSafeInteger(sourceIndex) || i < 0 || i + 2 >= sample.frame.xyz.length) return null;
  const { xyz } = sample.frame;
  return [xyz[i], xyz[i + 1], xyz[i + 2]];
}

export function basisLabel(display: PresentedFrames, targets: readonly (AtomReference | null)[]) {
  const labels: string[] = [];
  for (const id of new Set(targets.flatMap(ref => ref ? [ref.structure_id] : []))) {
    const sample = display.get(id);
    if (sample) labels.push(`${sample.basis} · frame ${sample.frame.index + 1}`);
  }
  return labels.length ? " · " + labels.join(" / ") : "";
}

const players = new Map<string, () => void>();

export function registerPlayback(projectId: string, pause: () => void) {
  players.set(projectId, pause);
  return () => {
    if (players.get(projectId) === pause) players.delete(projectId);
  };
}

export function pausePlayback(projectId: string) {
  players.get(projectId)?.();
}
