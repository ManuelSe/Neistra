import { Camera } from "lucide-react";
import { useState } from "react";
import type { TrajectoryDescriptor } from "../api/types";
import { IconButton } from "../components/IconButton";
import { Modal } from "../components/Modal";
import type { PlayerState } from "./player";

interface Props {
  source: TrajectoryDescriptor;
  state: PlayerState;
  basis: string;
  disabled: boolean;
  pause: () => void;
  extract: (index: number) => Promise<void>;
}

export function Snapshot({ source, state: { frame, pending }, basis, disabled, pause, extract }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ordinal = source.segments.findIndex(segment => segment.id === frame?.segment);
  async function submit(index: number) {
    setBusy(true);
    setError("");
    try {
      await extract(index);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not extract this frame.");
    } finally {
      setBusy(false);
    }
  }
  return <>
    <IconButton label="Extract frame" disabled={!frame || disabled} onClick={() => {
      pause();
      setError("");
      setOpen(true);
    }}><Camera size={16}/></IconButton>
    {open && frame && <Modal kind="prompt" open title="Extract frame" description="Create an independent editable structure."
      onOpenChange={value => { if (!busy) setOpen(value); }}>
      <div className="trajectory-transform">
        <strong>Recorded frame {frame.index + 1} · {frame.time_ps === null ? "Time unknown" :
          ((frame?.timing ?? source.timing) === "inferred" ? "≈" : "") + Number(frame.time_ps.toPrecision(8)) + " ps"}</strong>
        <span>Segment {ordinal + 1} · {source.segments[ordinal]?.name} · Frame {(frame.local ?? frame.index) + 1}</span>
        <span>Displayed · {basis}</span>
        <span>The copy includes all atoms without averaging, fitting, centering or periodic corrections.</span>
        {error && <span role="alert">{error}</span>}
        <div className="dialog-actions">
          <button type="button" className="secondary-button" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
          <button type="button" className="primary-button" onClick={() => void submit(frame.index)}
            disabled={disabled || pending !== null || busy || ordinal < 0}>{busy ? "Extracting…" : "Extract recorded frame"}</button>
        </div>
      </div>
    </Modal>}
  </>;
}
