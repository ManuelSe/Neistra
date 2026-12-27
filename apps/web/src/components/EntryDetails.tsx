import * as Dialog from "@radix-ui/react-dialog";
import { PanelPlacement } from "./PanelPlacement";
import { X } from "lucide-react";
import { useRef } from "react";
import type { Entry } from "../api/types";
import { IconButton } from "./IconButton";
import { useMediaQuery } from "../hooks/useMediaQuery";
import "./browser-details.css";

export function EntryDetails({ entry, onClose, onReturnFocus, onTrajectoryFiles }: {
  entry: Entry | undefined;
  onTrajectoryFiles?: (entry: Entry) => void;
  onClose: () => void;
  onReturnFocus: () => void;
}) {
  const content = useRef<HTMLDivElement>(null);
  const inDrawer = useMediaQuery("(max-width: 840px)");
  return <Dialog.Root modal={inDrawer} open={Boolean(entry)} onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal><Dialog.Content aria-modal={inDrawer} ref={content} className="dialog-content entry-details" aria-describedby={undefined}
      onInteractOutside={event => {
        if (!inDrawer && event.target instanceof Element && event.target.closest("[data-application-notice]")) event.preventDefault();
      }}
      onOpenAutoFocus={event => { event.preventDefault(); content.current?.focus(); }}
      onCloseAutoFocus={event => {
        event.preventDefault();
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && focused !== document.body && focused.isConnected
          && !focused.hasAttribute("data-radix-focus-guard") && !content.current?.contains(focused)) return;
        onReturnFocus();
      }}>
      <div className="dialog-heading"><Dialog.Title>Entry details</Dialog.Title>
        <PanelPlacement collapsible={!inDrawer} name="Entry details" />
        <Dialog.Close asChild><IconButton label="Close entry details"><X size={18} /></IconButton></Dialog.Close>
      </div>
      {entry ? <div className="entry-details-body" role="region" aria-label="Entry information" tabIndex={0}>
        <dl>
          <dt>Name</dt><dd>{entry.name}</dd>
          <dt>Description</dt><dd>{entry.description || "None"}</dd>
          {entry.trajectory ? <>
            <dt>Topology</dt><dd>{entry.trajectory.topology.name}</dd>
            <dt>Trajectory</dt><dd>{entry.trajectory.segments.map(segment => segment.name).join(", ")}</dd>
            <dt>Frames</dt><dd>{entry.trajectory.frame_count.toLocaleString()}</dd>
          </> : <>
            <dt>Original filename</dt><dd>{entry.original_filename ?? "Not available"}</dd>
            <dt>Format</dt><dd>{entry.source_format ?? "Not available"}</dd>
          </>}
          <dt>Structure type</dt><dd>{entry.structure_type}</dd>
          <dt>Atoms</dt><dd>{entry.atom_count}</dd>
          <dt>Status</dt><dd>{entry.dirty ? "Modified" : "Unmodified"}; {entry.locked ? "Locked" : "Unlocked"}; {entry.visible ? "Visible" : "Hidden"}</dd>
          <dt>Created</dt><dd>{entry.created_at}</dd>
          <dt>Modified</dt><dd>{entry.modified_at}</dd>
        </dl>
        {entry.trajectory && onTrajectoryFiles ? <button type="button" className="secondary-button"
          onClick={() => { onClose(); onTrajectoryFiles(entry); }}>Locate file</button> : null}
        <h3>Warnings ({entry.warnings.length})</h3>
        {entry.warnings.length ? <ul>{entry.warnings.map((warning, index) =>
          <li key={`${warning.code}:${index}`}>{warning.message}</li>)}</ul> : <p>No entry warnings.</p>}
      </div> : null}
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}
