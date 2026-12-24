import { Snapshot } from "./Snapshot";
import { availability, inspectTopology } from "./availability";
import { Visibility } from "./Visibility";
import type { NormalizedStructure, ViewerSettings } from "../api/types";
import { publishFrame, registerPlayback, retireFrame } from "./presented";
import type { PlayerState } from "./player";
import type { PlaybackSettings } from "./playback";
import { TransformControls } from "./TransformControls";
import { recorded, hasDisplay } from "./display";
import type { RecordedFrame } from "./frameStream";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Entry, Project, TrajectoryDescriptor } from "../api/types";
import type { MolecularViewer } from "../viewer/MolecularViewer";
import { initialPlayer, Player } from "./player";
import { PlayerControls } from "./PlayerControls";
import "./trajectoryDock.css";

interface DockProps {
  onExtractFrame?: (entryId: string, index: number, topology: string, segment: string) => Promise<void>;
  structure?: NormalizedStructure;
  onSettings?: (entryId: string, settings: ViewerSettings) => Promise<void>;
  selected: number[];
  project: Project;
  entryId: string;
  viewer: MolecularViewer | undefined;
  ready: boolean;
  onFiles?: (entry: Entry) => void;
}

function cell(frame: RecordedFrame) {
  return frame.box && frame.origin ? { box: frame.box, origin: frame.origin } : undefined;
}

function label(state: PlayerState) {
  const effective = state.frame?.effective ?? 1;
  if (effective > 1) return `Average of ${effective} frames`;
  const view = state.settings.display;
  return view && (view.center !== "off" || view.pbc !== "off" || view.fit !== "off") ? "Transformed" : "Recorded";
}

function binding(entry: Entry) {
  return [entry.id, entry.current_artifact_id, entry.trajectory?.topology.id,
    ...entry.trajectory?.segments.map(item => item.id) ?? []].join("/");
}

export function TrajectoryDock(props: DockProps) {
  const { project, viewer, ready, entryId } = props;
  const entry = project.entries.find(item => item.id === entryId && item.visible);
  const registrations = useRef(new Map<string, string>());
  useEffect(() => {
    const live = registrations.current;
    return () => {
      for (const id of live.keys()) retireFrame(project.id, id);
      live.clear();
    };
  }, [project.id, viewer]);
  const restored = useRef(new Set<string>());
  const [failures, setFailures] = useState<Entry[]>([]);
  const mark = useCallback((key: string) => restored.current.add(key), []);
  useEffect(() => { restored.current.clear(); }, [viewer]);
  useEffect(() => {
    const visible = project.entries.filter(item => item.trajectory && item.visible);
    const keys = new Set(visible.map(binding));
    for (const [id, key] of registrations.current) {
      if (!keys.has(key)) {
        retireFrame(project.id, id);
        registrations.current.delete(id);
      }
    }
    for (const item of visible) registrations.current.set(item.id, binding(item));
    for (const key of restored.current) if (!keys.has(key)) restored.current.delete(key);
    if (!ready || !viewer?.presentTrajectoryFrame) return;

    // Restore one inactive recording at a time. Only the active entry retains a stream.
    let closed = false;
    let restoring: Player | undefined;
    async function restore(target: MolecularViewer) {
      const failed: Entry[] = [];
      for (const item of visible) {
        const key = binding(item);
        const artifact = item.current_artifact_id;
        if (item.id === entryId || restored.current.has(key) || !artifact || !item.trajectory) continue;
        let success = false;
        restoring = new Player(project.id, item.id, item.trajectory,
          (frame, signal) => target.presentTrajectoryFrame!(item.id, artifact, frame.xyz, cell(frame), signal),
          next => {
            success = !!next.frame && !next.error;
            if (!closed && next.frame) publishFrame(project.id, item, next.frame, label(next));
          });
        await restoring.open();
        restoring.close();
        if (closed) return;
        if (success) mark(key);
        else failed.push(item);
      }
      if (!closed) setFailures(failed);
    }
    void restore(viewer);
    return () => { closed = true; restoring?.close(); };
  }, [project.id, project.entries, viewer, ready, entryId, mark]);
  return <>
    {failures.filter(item => item.id !== entryId).map(item =>
      <button key={item.id} className="secondary-button" onClick={() => props.onFiles?.(item)}>
        {item.name} · Resume unavailable · Locate file
      </button>)}
    {entry?.trajectory && entry.current_artifact_id && <ActiveTrajectory key={binding(entry)} {...props}
      mark={mark} entry={entry} source={entry.trajectory} artifact={entry.current_artifact_id} />}
  </>;
}

function ActiveTrajectory({ onExtractFrame, structure, onSettings, selected, project, entry, entryId, viewer, ready, artifact, source, onFiles, mark }:
  DockProps & { entry: Entry; source: TrajectoryDescriptor; artifact: string; mark: (key: string) => void }) {
  const key = binding(entry);
  const [state, setState] = useState(() => initialPlayer(source.frame_count));
  const [retry, setRetry] = useState(0);
  const [fast, setFast] = useState(false);
  const ref = useRef<Player | null>(null);
  const [recording] = useState(source);
  const [identity] = useState(entry);
  const [restore, setRestore] = useState<PlaybackSettings>();
  const projectId = project.id;
  useLayoutEffect(() => {
    if (!ready || !viewer?.presentTrajectoryFrame) return;
    const player = new Player(projectId, entryId, recording,
      (frame, signal) => viewer.presentTrajectoryFrame!(entryId, artifact, frame.xyz, cell(frame), signal),
      next => {
        if (ref.current !== player) return;
        if (next.frame) {
          mark(key);
          publishFrame(projectId, identity, next.frame, label(next));
        }
        setState(next);
      }, viewer.setTrajectoryPoints
        ? (owner, enabled) => viewer.setTrajectoryPoints!(entryId, artifact, owner, enabled)
        : undefined);
    ref.current = player;
    void player.open();
    const stop = () => player.pause();
    const unregister = registerPlayback(projectId, stop);
    const visibility = () => { if (document.hidden) stop(); };
    window.addEventListener("pagehide", stop);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      unregister();
      window.removeEventListener("pagehide", stop);
      document.removeEventListener("visibilitychange", visibility);
      ref.current = null;
      player.close();
    };
  }, [ready, viewer, projectId, entryId, recording, artifact, retry, key, mark, identity]);

  const disabled = !ready || state.disabled || state.points === "failed";
  const pdb = source.topology.name.toLowerCase().endsWith(".pdb");
  const facts = useMemo(() => structure && inspectTopology(structure, pdb), [structure, pdb]);
  const limits = availability(facts, state.frame);
  return <PlayerControls {...state} averageProblem={limits.average} entryId={entryId} name={entry.name} source={source} disabled={disabled}
    tools={<>
      {onExtractFrame && <Snapshot source={source} state={state} basis={label(state)}
        disabled={disabled} pause={() => ref.current?.pause()}
        extract={index => onExtractFrame(entryId, index, source.topology.id, source.binding || source.segments[0].id)} />}
      <Visibility entry={entry} structure={structure} onSettings={onSettings} disabled={disabled}
      pause={() => ref.current?.pause()} /><TransformControls limits={limits} value={state.settings.display ?? recorded} count={source.frame_count}
      current={state.settings.frame} selection={selected} disabled={disabled}
      pause={() => ref.current?.pause()} apply={display => void ref.current?.transform(display)} /></>}
    fast={fast} onFastChange={viewer?.setTrajectoryPoints ? setFast : undefined}
    onPlay={() => ref.current?.start(fast)} onPause={() => ref.current?.pause()}
    onSeek={index => ref.current?.seek(index)} onStep={direction => ref.current?.step(direction)}
    onTime={ps => ref.current?.atTime(ps)} onChange={next => ref.current?.configure(next)}
    onRetry={() => state.points === "failed" ? ref.current?.pause() : setRetry(n => n + 1)}
    onFiles={() => { ref.current?.pause(); onFiles?.(entry); }}>
    {state.frame && ((state.settings.window ?? 1) > 1 || hasDisplay(state.settings.display) || restore) &&
      <div className="trajectory-info">
        <strong>{label(state)}</strong>
        {(state.settings.window ?? 1) > (state.frame.effective ?? 1) && <span>Window reduced at boundary</span>}
        {(state.settings.window ?? 1) > 1 || hasDisplay(state.settings.display)
          ? <button className="secondary-button" disabled={disabled} onClick={() => {
            setRestore(state.settings);
            ref.current?.configure({ ...state.settings, window: 1, display: recorded });
          }}>Show recorded frame</button>
          : restore && <button className="secondary-button" disabled={disabled} onClick={() => {
            ref.current?.configure({ ...state.settings, window: restore.window, display: restore.display });
            setRestore(undefined);
          }}>Restore display</button>}
      </div>}
    {state.frame && source.segments.length > 1 && <div className="trajectory-info">
      Segment {source.segments.findIndex(s => s.id === state.frame?.segment) + 1} · {source.segments.find(s => s.id === state.frame?.segment)?.name}
      {" · "}Frame {(state.frame.local ?? state.frame.index) + 1}
    </div>}
    {state.frame?.warnings.map(warning => <div className="trajectory-info" key={warning}>{warning}</div>)}
    {state.error && !state.frame && (hasDisplay(state.settings.display) || (state.settings.window ?? 1) > 1) &&
      <button className="secondary-button" onClick={() => ref.current?.configure({ ...state.settings, window: 1, display: recorded })}>Show recorded frame</button>}
  </PlayerControls>;
}
