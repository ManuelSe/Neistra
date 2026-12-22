import { Film, FolderSearch, RefreshCw, StepBack, StepForward } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Entry, Project, TrajectoryDescriptor } from "../api/types";
import type { MolecularViewer } from "../viewer/MolecularViewer";
import { IconButton } from "../components/IconButton";
import { FrameStream } from "./frameStream";
import { FramePresenter } from "./presenter";
import "./trajectoryDock.css";

interface DockProps {
  project: Project;
  entryId: string;
  viewer: MolecularViewer | undefined;
  ready: boolean;
  onFiles?: (entry: Entry) => void;
}

export function TrajectoryDock(props: DockProps) {
  const positions = useRef(new Map<string, number>());
  const entry = props.project.entries.find(item => item.id === props.entryId && item.visible);
  if (!entry?.trajectory || !entry.current_artifact_id) return null;
  return <ActiveTrajectory key={[entry.id, entry.trajectory.topology.id, ...entry.trajectory.segments.map(item => item.id)].join("/")}
    {...props} entry={entry} source={entry.trajectory} artifact={entry.current_artifact_id} positions={positions.current} />;
}

function ActiveTrajectory({ project, entry, entryId, viewer, ready, artifact, source, onFiles, positions }:
  DockProps & { entry: Entry; source: TrajectoryDescriptor; artifact: string; positions: Map<string, number> }) {
  const [index, setIndex] = useState<number>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState(0);
  const presenter = useRef<FramePresenter | null>(null);
  const [recording] = useState(source);
  const projectId = project.id;
  useEffect(() => {
    if (!ready || !viewer?.presentTrajectoryFrame) return;
    const stream = new FrameStream(projectId, entryId, recording, {
      onBuffering: target => setPending(target !== null),
    });
    const player = new FramePresenter(stream, frame => viewer.presentTrajectoryFrame!(entryId, artifact, frame.xyz),
      frame => {
        positions.set(entryId, frame.index);
        setIndex(frame.index);
        setError("");
      });
    presenter.current = player;
    void player.seek(positions.get(entryId) ?? 0, { ahead: 0 }).catch((reason: unknown) => {
      if (presenter.current === player) setError(reason instanceof Error ? reason.message : "Could not show the frame.");
    });
    return () => { presenter.current = null; void player.dispose(); };
  }, [ready, viewer, projectId, entryId, recording, artifact, retry, positions]);

  const step = (delta: number) => {
    if (index === undefined) return;
    void presenter.current?.seek(index + delta, { stride: delta }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not show the frame."));
  };
  return <section aria-label="Trajectory player" className="trajectory-dock">
    <Film size={15} />
    <strong title={entry.name}>{entry.name}</strong>
    {error ? <>
      <span role="alert">{error}</span>
      <IconButton label="Retry frame" onClick={() => setRetry(n => n + 1)}><RefreshCw size={16}/></IconButton>
    </> : <>
      <IconButton label="Previous frame" disabled={!ready || !index || pending} onClick={() => step(-1)}><StepBack size={16}/></IconButton>
      <span>{index === undefined ? "…" : index + 1} / {source.frame_count}</span>
      <IconButton label="Next frame" disabled={!ready || index === undefined || index + 1 >= source.frame_count || pending}
        onClick={() => step(1)}><StepForward size={16}/></IconButton>
    </>}
    <IconButton label={error ? "Locate file" : "Trajectory files"} onClick={() => onFiles?.(entry)}>
      <FolderSearch size={16}/>
    </IconButton>
  </section>;
}
