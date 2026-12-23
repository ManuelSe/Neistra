import { useCallback, useEffect, useRef, useState } from "react";
import type { Entry, Project, TrajectoryDescriptor } from "../api/types";
import type { MolecularViewer } from "../viewer/MolecularViewer";
import { initialPlayer, Player } from "./player";
import { PlayerControls } from "./PlayerControls";
import "./trajectoryDock.css";

interface DockProps {
  project: Project;
  entryId: string;
  viewer: MolecularViewer | undefined;
  ready: boolean;
  onFiles?: (entry: Entry) => void;
}

function binding(entry: Entry) {
  return [entry.id, entry.current_artifact_id, entry.trajectory?.topology.id,
    ...entry.trajectory?.segments.map(item => item.id) ?? []].join("/");
}

export function TrajectoryDock(props: DockProps) {
  const { project, viewer, ready, entryId } = props;
  const entry = project.entries.find(item => item.id === entryId && item.visible);
  const restored = useRef(new Set<string>());
  const [failures, setFailures] = useState<Entry[]>([]);
  const mark = useCallback((key: string) => restored.current.add(key), []);
  useEffect(() => { restored.current.clear(); }, [viewer]);
  useEffect(() => {
    const visible = project.entries.filter(item => item.trajectory && item.visible);
    const keys = new Set(visible.map(binding));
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
          frame => target.presentTrajectoryFrame!(item.id, artifact, frame.xyz),
          next => { success = !!next.frame && !next.error; });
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

function ActiveTrajectory({ project, entry, entryId, viewer, ready, artifact, source, onFiles, mark }:
  DockProps & { entry: Entry; source: TrajectoryDescriptor; artifact: string; mark: (key: string) => void }) {
  const key = binding(entry);
  const [state, setState] = useState(() => initialPlayer(source.frame_count));
  const [retry, setRetry] = useState(0);
  const ref = useRef<Player | null>(null);
  const [recording] = useState(source);
  const projectId = project.id;
  useEffect(() => {
    if (!ready || !viewer?.presentTrajectoryFrame) return;
    const player = new Player(projectId, entryId, recording,
      frame => viewer.presentTrajectoryFrame!(entryId, artifact, frame.xyz),
      next => {
        if (ref.current !== player) return;
        if (next.frame) mark(key);
        setState(next);
      });
    ref.current = player;
    void player.open();
    const stop = () => player.pause();
    const visibility = () => { if (document.hidden) stop(); };
    window.addEventListener("pagehide", stop);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("pagehide", stop);
      document.removeEventListener("visibilitychange", visibility);
      ref.current = null;
      player.close();
    };
  }, [ready, viewer, projectId, entryId, recording, artifact, retry, key, mark]);

  return <PlayerControls {...state} name={entry.name} source={source} disabled={!ready || state.disabled}
    onPlay={() => ref.current?.start()} onPause={() => ref.current?.pause()}
    onSeek={index => ref.current?.seek(index)} onStep={direction => ref.current?.step(direction)}
    onTime={ps => ref.current?.atTime(ps)} onChange={next => ref.current?.configure(next)}
    onRetry={() => setRetry(n => n + 1)}
    onFiles={() => { ref.current?.pause(); onFiles?.(entry); }} />;
}
