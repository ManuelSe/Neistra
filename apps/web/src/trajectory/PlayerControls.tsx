import { focusFoldedWindow } from "../components/workspaceToolFocus";
import * as Dialog from "@radix-ui/react-dialog";
import { DockHeading, WindowFrame } from "../components/WindowFrame";
import { ChevronDown, ChevronUp, FolderSearch, Pause, Play, RefreshCw, Settings2, SkipBack, SkipForward, StepBack, StepForward, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { TrajectoryDescriptor } from "../api/types";
import { IconButton } from "../components/IconButton";
import type { PlayerState } from "./player";
import type { RecordedFrame } from "./frameStream";
import { lastFrame, type PlaybackSettings } from "./playback";
import "./trajectoryDock.css";

interface Props {
  entryId?: string;
  averageProblem?: string;
  name: string;
  source: TrajectoryDescriptor;
  settings: PlaybackSettings;
  frame: RecordedFrame | null;
  pending: number | null;
  resolving?: boolean;
  playing: boolean;
  points?: PlayerState["points"];
  fast?: boolean;
  onFastChange?: (fast: boolean) => void;
  error: string;
  disabled: boolean;
  delivered: number;
  buffered: number;
  onPlay: () => void;
  onPause: () => void;
  onStep: (direction: 1 | -1) => void;
  onSeek: (index: number) => void;
  onTime: (ps: number) => void;
  onChange: (next: PlaybackSettings) => void;
  onRetry: () => void;
  onFiles: () => void;
  tools?: ReactNode;
  children?: ReactNode;
}

type Panel = "frame" | "time" | "settings";
const titles = { frame: "Jump to frame", time: "Jump to time", settings: "Playback settings" };

function PlayerPanel({ panel, anchor, close, player }: {
  panel: Panel; anchor: HTMLElement; close: () => void; player: Props;
}) {
  const { source, settings, frame } = player;
  const fallback = useRef<HTMLElement | null>(null);
  const [problem, setProblem] = useState("");
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!node) return;
    const position = () => {
      const rect = anchor.getBoundingClientRect();
      node.style.left = Math.max(8, Math.min(window.innerWidth - node.offsetWidth - 8, rect.right - node.offsetWidth)) + "px";
      node.style.top = Math.max(8, Math.min(window.innerHeight - node.offsetHeight - 8, rect.top - node.offsetHeight - 6)) + "px";
    };
    position();
    const resize = new ResizeObserver(position);
    resize.observe(node);
    window.addEventListener("resize", position);
    return () => { resize.disconnect(); window.removeEventListener("resize", position); };
  }, [anchor, node]);

  function submit(data: FormData) {
    if (panel === "frame") player.onSeek(Number(data.get("frame")) - 1);
    else if (panel === "time") player.onTime(Number(data.get("time")));
    else {
      const start = Number(data.get("start")) - 1, end = Number(data.get("end")) - 1;
      if (start > end) {
        setProblem("End frame must be at least the start frame.");
        return;
      }
      const windowSize = Number(data.get("window") ?? 1);
      if (windowSize !== (settings.window ?? 1) || (windowSize > 1 &&
        (start !== settings.start || end !== settings.end))) {
        // A new average disables the launcher while the frame is redrawn.
        fallback.current = anchor.closest<HTMLElement>(".trajectory-dock");
      }
      player.onFastChange?.(data.get("detail") === "points");
      player.onChange({ ...settings, start, end, stride: Number(data.get("stride")), fps: Number(data.get("fps")),
        direction: data.get("direction") === "1" ? 1 : -1,
        loop: data.get("loop") as PlaybackSettings["loop"], mode: data.get("mode") as PlaybackSettings["mode"],
        window: windowSize, diagnostics: data.has("diagnostics") });
    }
    close();
  }

  return <Dialog.Root open modal={false} onOpenChange={open => { if (!open) close(); }}>
    <Dialog.Portal><Dialog.Content aria-modal="false" className="trajectory-popup" ref={setNode} aria-describedby={undefined}
      onOpenAutoFocus={event => { event.preventDefault(); if (!focusFoldedWindow(event)) (event.target as HTMLElement).querySelector("input")?.focus(); }}
      onInteractOutside={event => { if (anchor.contains(event.target as Node) || (event.target instanceof Element && event.target.closest("[data-window-menu]"))) event.preventDefault(); }}
      onCloseAutoFocus={event => {
        event.preventDefault();
        if (document.activeElement !== document.body) return;
        (fallback.current ?? anchor).focus();
        if (document.activeElement === document.body) anchor.closest<HTMLElement>(".trajectory-dock")?.focus();
      }}>
      <WindowFrame kind={panel === "settings" ? "tool" : "prompt"} name={titles[panel]} headingClass="trajectory-popup-heading"
        title={<Dialog.Title>{titles[panel]}</Dialog.Title>} closeLabel="Close" onClose={close}>
      <form onSubmit={event => { event.preventDefault(); submit(new FormData(event.currentTarget)); }}>
        {panel === "settings" ? <>
          <label>Start frame<input name="start" type="number" min={1} max={source.frame_count} required defaultValue={settings.start + 1} /></label>
          <label>End frame<input name="end" type="number" min={1} max={source.frame_count} required defaultValue={settings.end + 1} /></label>
          <label>Step<input name="stride" type="number" min={1} max={4194304} required defaultValue={settings.stride} /></label>
          <label>Frames per second<input name="fps" type="number" min={0.1} max={120} step="any" required defaultValue={settings.fps} /></label>
          <label>Direction<select name="direction" defaultValue={settings.direction}>
            <option value="1">Forward</option><option value="-1">Reverse</option>
          </select></label>
          <label>Repeat<select name="loop" defaultValue={settings.loop}>
            <option value="once">Once</option><option value="loop">Loop</option><option value="pingpong">Ping-pong</option>
          </select></label>
          <label className="trajectory-wide">Playback mode<select name="mode" defaultValue={settings.mode}>
            <option value="realtime">Real time · allow skipped frames</option><option value="every">Every frame</option>
          </select></label>
          {player.onFastChange && <label className="trajectory-wide">During playback
            <select aria-label="During playback" name="detail" defaultValue={player.fast ? "points" : "full"}>
              <option value="full">Full styles</option><option value="points">Fast · atom points</option>
            </select>
            <small>Pause or seek to restore full styles.</small>
          </label>}
          <label className="trajectory-wide">Average frames
            <input name="window" type="number" disabled={!!player.averageProblem} step={2} min={1} max={33} required defaultValue={player.averageProblem ? 1 : settings.window ?? 1} />
            <small>{player.averageProblem
              ? "Averaging unavailable. " + player.averageProblem
              : "Use an odd window. 1 turns smoothing off. The window shrinks at boundaries."}</small>
            {frame?.box && <small>Periodic averages make molecules whole even with periodic display off.</small>}
          </label>
          <label className="trajectory-wide"><input type="checkbox" name="diagnostics" defaultChecked={settings.diagnostics} /> Show performance</label>
        </> : panel === "frame"
          ? <label className="trajectory-wide">Frame number<input type="number" name="frame" min={1} max={source.frame_count} required defaultValue={(frame?.index ?? settings.frame) + 1} /></label>
          : <label className="trajectory-wide">Time (ps)<input type="number" name="time" step="any" required defaultValue={frame?.time_ps ?? ""} /></label>}
        {problem && <span role="alert" className="trajectory-wide">{problem}</span>}
        <button className="primary-button trajectory-wide" disabled={player.disabled} type="submit">{panel === "settings" ? "Apply" : "Go"}</button>
      </form>
    </WindowFrame>
      </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}

export function PlayerControls(props: Props) {
  const { frame, source, pending, settings, playing, disabled, error, onPause, onSeek, onChange, onStep } = props;
  const [popup, setPopup] = useState<{ panel: Panel; anchor: HTMLElement }>();
  const index = frame?.index;
  const ps = frame?.time_ps;
  const timed = ps !== null && ps !== undefined;
  const blocked = disabled || index === undefined;
  const toggle = playing || props.resolving ? onPause : props.onPlay;
  const open = (panel: Panel, anchor: HTMLElement) => {
    onPause();
    setPopup(current => current?.panel === panel ? undefined : { panel, anchor });
  };
  function navigate(action: () => void) {
    onPause();
    action();
  }
  function keys(event: KeyboardEvent<HTMLElement>) {
    if (blocked || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      !event.currentTarget.contains(event.target as Node) || (event.target as HTMLElement).closest("input,select,textarea")) return;
    const actions: Record<string, () => void> = {
      ArrowLeft: () => navigate(() => onStep(-1)), ArrowRight: () => navigate(() => onStep(1)),
      Home: () => navigate(() => onSeek(settings.start)), End: () => navigate(() => onSeek(lastFrame(settings))),
    };
    if (event.target === event.currentTarget) actions[" "] = toggle;
    const action = actions[event.key];
    if (action) { event.preventDefault(); event.stopPropagation(); action(); }
  }
  return <section className="trajectory-dock" data-entry={props.entryId} aria-label="Trajectory player" onKeyDown={keys} tabIndex={0}>
    <DockHeading className="trajectory-bar">
      <IconButton label={settings.collapsed ? "Expand player" : "Collapse player"}
        onClick={() => onChange({ ...settings, collapsed: !settings.collapsed })}>
        {settings.collapsed ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </IconButton>
      <strong title={props.name}>{props.name}</strong>
      {(props.fast || props.points) && <span className="trajectory-points" role="status">
        {props.points === "starting" ? "Starting…" : props.points === "active" ? "Fast · points"
          : props.points === "failed" ? "Check style" : props.points === "restoring" ? "Restoring…" : "Full"}
      </span>}
      <div className="trajectory-transport">
        {!settings.collapsed && <>
          <IconButton label="First frame" disabled={blocked} onClick={() => navigate(() => onSeek(settings.start))}><SkipBack size={15}/></IconButton>
          <IconButton label="Previous frame" disabled={blocked} onClick={() => navigate(() => onStep(-1))}><StepBack size={16}/></IconButton>
        </>}
        <IconButton label={props.resolving ? "Cancel time jump" : playing ? "Pause" : "Play"} className="trajectory-play" disabled={!playing && blocked}
          aria-disabled={props.points === "restoring" || undefined}
          onClick={props.points === "restoring" ? undefined : toggle}>
          {props.resolving ? <X size={16}/> : playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" style={{ transform: settings.direction < 0 ? "scaleX(-1)" : undefined }}/>}
        </IconButton>
        {!settings.collapsed && <>
          <IconButton label="Next frame" disabled={blocked} onClick={() => navigate(() => onStep(1))}><StepForward size={16}/></IconButton>
          <IconButton label="Last frame" disabled={blocked} onClick={() => navigate(() => onSeek(lastFrame(settings)))}><SkipForward size={15}/></IconButton>
        </>}
      </div>
      {!settings.collapsed && <input className="trajectory-timeline" type="range" aria-label="Trajectory timeline"
        min={1} max={source.frame_count} value={(pending ?? index ?? settings.frame) + 1} disabled={blocked}
        onPointerDown={onPause} onChange={event => navigate(() => onSeek(Number(event.target.value) - 1))} />}
      <button className="trajectory-readout" type="button" aria-label={titles.frame} aria-haspopup="dialog" disabled={blocked}
        title={titles.frame} onClick={event => open("frame", event.currentTarget)}>
        {index === undefined ? "…" : index + 1} / {source.frame_count}
      </button>
      {!settings.collapsed && timed && <button type="button" className="trajectory-readout trajectory-time"
        disabled={blocked || source.duration_ps === null} title={titles.time} aria-label={titles.time} aria-haspopup="dialog"
        onClick={event => open("time", event.currentTarget)}>
        {(frame?.timing ?? source.timing) === "inferred" && "≈"}{Number((ps / 1000).toPrecision(6))} ns
      </button>}
      {!settings.collapsed && props.tools}
      <IconButton label={error ? "Locate file" : "Trajectory files"} onClick={() => navigate(props.onFiles)}>
        <FolderSearch size={16}/>
      </IconButton>
      <IconButton label={titles.settings} aria-haspopup="dialog" aria-expanded={popup?.panel === "settings"}
        disabled={disabled} onClick={event => open("settings", event.currentTarget)}><Settings2 size={16}/></IconButton>
    </DockHeading>
    {error ? <div className="trajectory-info"><span role="alert">{error}</span>
      <IconButton label={props.points === "failed" ? "Retry full styles" : "Retry frame"} onClick={props.onRetry}><RefreshCw size={16}/></IconButton></div>
      : props.resolving ? <div className="trajectory-buffer">Finding frame…</div>
      : pending !== null && <div className="trajectory-buffer">Buffering frame {pending + 1}</div>}
    {settings.diagnostics && !settings.collapsed && <div className="trajectory-info">
      {props.delivered.toFixed(1)} FPS · {source.atom_count.toLocaleString()} atoms · {props.buffered.toFixed(1)} s buffered
    </div>}
    {props.children}
    {popup && <PlayerPanel key={popup.panel} panel={popup.panel} anchor={popup.anchor} player={props} close={() => setPopup(undefined)} />}
  </section>;
}
