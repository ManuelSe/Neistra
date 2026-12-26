import { SequenceFitContext } from "../alignment/useSequenceFit";
import { alignedRows } from "../alignment/sequence";
import * as Tooltip from "@radix-ui/react-tooltip";
import { AlignStartVertical, ListOrdered, Info, TriangleAlert, ChevronDown, ChevronUp, GripHorizontal, X } from "lucide-react";
import { useContext, useMemo, useId, useLayoutEffect, useRef, useState } from "react";
import { useMediaQuery } from "../hooks/useMediaQuery";
import type { Selection } from "../api/types";
import type { ResidueSelectionRequest } from "../selection/gestures";
import { useWorkspaceStore } from "../store/workspace";
import { useSequenceNavigationStore } from "../store/sequenceNavigation";
import { IconButton } from "./IconButton";
import { ProteinSequence, type SequenceRow } from "./ProteinSequence";

export function SequenceViewer({ projectId, rows: sequences, selection, loading, failed, onSelectResidue, onHide }: {
  projectId: string; rows: SequenceRow[]; selection: Selection; loading: boolean; failed: boolean;
  onSelectResidue?: (request: ResidueSelectionRequest) => void;
  onHide: () => void;
}) {
  const display = useWorkspaceStore(state => state.sequenceDisplay);
  const session = useContext(SequenceFitContext);
  const fit = session?.fit;
  const projection = useMemo(() => fit && display === "expanded" ? alignedRows(sequences, fit) : null,
    [display, sequences, fit]);
  const aligned = Boolean(session?.aligned && projection?.rows.length);
  const rows = aligned && projection ? projection.rows : sequences;
  const warnings = session?.unavailable ? ["Alignment history unavailable."] : projection?.warnings ?? [];
  const setDisplay = useWorkspaceStore(state => state.setSequenceDisplay);
  const toggle = useRef<HTMLButtonElement>(null);
  const contentId = useId();
  const coarse = useMediaQuery("(any-pointer: coarse), (max-width: 840px)");
  const rowHeight = coarse ? 48 : 40;
  const preferred = useSequenceNavigationStore(state => state.projectId === projectId ? state.preferredHeight : null);
  const resize = useSequenceNavigationStore(state => state.resize);
  const header = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; start: number } | null>(null);
  const [available, setAvailable] = useState(Infinity);
  useLayoutEffect(() => {
    const bar = header.current;
    const workspace = bar?.parentElement?.parentElement;
    if (!bar || !workspace || display !== "expanded") return;
    const measure = () => setAvailable(Math.max(0, Math.floor(workspace.clientHeight / 3) - bar.offsetHeight - 1));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(workspace);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [display]);
  const maximum = Math.min(available, rows.length * rowHeight);
  const minimum = Math.min(maximum, rowHeight);
  const clamp = (height: number) => Math.max(minimum, Math.min(maximum, height));
  const height = clamp(preferred ?? rowHeight * 3);
  useLayoutEffect(() => {
    const navigation = useSequenceNavigationStore.getState();
    if (navigation.projectId !== projectId) return;
    const restore = navigation.restoreFocus;
    if (!rows.length) {
      navigation.rememberFocus(projectId, null);
      navigation.reconcile(projectId, []);
    }
    if (display === "expanded" && rows.length || !restore) return;
    navigation.setRestoreFocus(projectId, false);
    // Child unmount retains owned responsive focus. If no list remains, the
    // surviving header owns that fallback, without reclaiming outside focus.
    if (document.hasFocus() && document.activeElement === document.body) {
      toggle.current?.focus({ preventScroll: true });
    }
  }, [display, projectId, rows.length]);
  if (display === "hidden") return null;
  const expanded = display === "expanded";
  return <Tooltip.Provider delayDuration={350}>
    <section className="sequence-viewer" aria-label="Protein sequence viewer" data-display={display}>
      <div ref={header} className="sequence-header">
        <IconButton ref={toggle} label={expanded ? "Collapse sequences" : "Expand sequences"}
          aria-expanded={expanded} aria-controls={contentId} tooltipClassName="viewer-toolbar-tooltip"
          onClick={() => setDisplay(expanded ? "collapsed" : "expanded")}>
          {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </IconButton>
        {expanded && session && projection?.rows.length ? <div className="sequence-modes">
          <button type="button" aria-label="Sequence" title="Sequence" aria-pressed={!aligned}
            onClick={() => session.switchMode(false)}><ListOrdered size={16}/><span>Sequence</span></button>
          <button type="button" aria-label="Alignment" title="Alignment" aria-pressed={aligned}
            onClick={() => session.switchMode(true)}><AlignStartVertical size={16}/><span>Alignment</span></button>
        </div> : <span className="sequence-heading">Sequence</span>}
        <small>{rows.length ? `${rows.length} ${rows.length === 1 ? "chain" : "chains"}`
          : loading ? "Loading sequences…" : failed ? "Sequence unavailable · see viewer" : "No displayed protein chains"}</small>
        {rows.length && (loading || failed) ? <small role="status">{failed ? "Some sequences unavailable · see viewer" : "Updating…"}</small> : null}
        {expanded && maximum > minimum && <div role="separator" className="sequence-resize" tabIndex={0}
          aria-label="Resize sequence viewer" aria-controls={contentId} aria-orientation="horizontal"
          aria-valuemin={minimum} aria-valuemax={maximum} aria-valuenow={height} aria-valuetext={`${height} pixels`}
          title="Resize sequences · Drag or use ↑ and ↓ · Double-click to reset"
          onDoubleClick={() => resize(projectId, null)}
          onKeyDown={event => {
            const target = event.key === "ArrowUp" ? height + rowHeight : event.key === "ArrowDown" ? height - rowHeight
              : event.key === "Home" ? minimum : event.key === "End" ? maximum : undefined;
            if (target === undefined) return;
            event.preventDefault();
            resize(projectId, clamp(target));
          }}
          onPointerDown={event => {
            if (event.button !== 0 || !event.isPrimary) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { y: event.clientY, start: height };
          }}
          onPointerMove={event => {
            if (drag.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
              resize(projectId, clamp(Math.round(drag.current.start + drag.current.y - event.clientY)));
            }
          }}
          onLostPointerCapture={() => { drag.current = null; }}>
          <GripHorizontal size={16} aria-hidden />
        </div>}
        {expanded && (aligned || warnings.length > 0) && <IconButton
          label={warnings.length ? "Alignment warning" : "Alignment key"}
          tooltip={[...warnings, ...(aligned ? [
            "Dash · gap in observed correspondence. Dotted · unmapped. Underline · substitution. Cross · excluded from fit.",
            "Focus a residue for its source and fit details. Missing coordinates cannot establish loop length.",
          ] : [])].join(" ")} tooltipClassName="viewer-toolbar-tooltip sequence-legend">
          {warnings.length ? <TriangleAlert size={16}/> : <Info size={16}/>}
        </IconButton>}
        <IconButton label="Hide sequences" tooltipClassName="viewer-toolbar-tooltip" onClick={onHide}><X size={15} /></IconButton>
      </div>
      <div id={contentId} className="sequence-content" hidden={!expanded}>
        {expanded && rows.length ? <ProteinSequence key={aligned ? "alignment" : "sequence"} height={height} rowHeight={rowHeight} projectId={projectId} rows={rows} selection={selection}
          onSelectResidue={onSelectResidue} onFocusFallback={() => toggle.current?.focus({ preventScroll: true })} /> : null}
      </div>
    </section>
  </Tooltip.Provider>;
}
