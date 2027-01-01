import { DockHeading } from "./WindowFrame";
import { shallow } from "zustand/shallow";
import { selectedResidues, selectionIndex } from "../alignment/selectedResidues";
import { SequenceFitContext } from "../alignment/useSequenceFit";
import { alignedRows } from "../alignment/sequence";
import * as Tooltip from "@radix-ui/react-tooltip";
import { LocateFixed, Link2, AlignStartVertical, ListOrdered, Info, TriangleAlert, ChevronDown, ChevronUp, GripHorizontal, X } from "lucide-react";
import { useContext, useMemo, useId, useLayoutEffect, useRef, useState } from "react";
import { useMediaQuery } from "../hooks/useMediaQuery";
import type { Selection } from "../api/types";
import type { ResidueSelectionRequest } from "../selection/gestures";
import { useWorkspaceStore } from "../store/workspace";
import { useSequenceNavigationStore } from "../store/sequenceNavigation";
import { IconButton } from "./IconButton";
import { ProteinSequence, type RevealResidue, type SequenceRow } from "./ProteinSequence";

export function SequenceViewer({ projectId, rows: supplied, selection, loading, failed, onSelectResidue, onAdd, onHide }: {
  projectId: string; rows: SequenceRow[]; selection: Selection; loading: boolean; failed: boolean;
  onSelectResidue?: (request: ResidueSelectionRequest) => void;
  onAdd?: (selection: Selection) => void;
  onHide: () => void;
}) {
  const display = useWorkspaceStore(state => state.sequenceDisplay);
  // Query observers materialize new wrappers during unrelated viewer updates.
  // Compare every row field, retaining the immutable membership references.
  const previous = useRef(supplied);
  const sequences = previous.current.length === supplied.length &&
    supplied.every((row, i) => shallow(row, previous.current[i])) ? previous.current : supplied;
  useLayoutEffect(() => { previous.current = sequences; }, [sequences]);
  const keyId = useId();
  const session = useContext(SequenceFitContext);
  const fit = session?.fit;
  const projection = useMemo(() => fit && display === "expanded" ? alignedRows(sequences, fit) : null,
    [display, sequences, fit]);
  const aligned = Boolean(session?.aligned && projection?.rows.length);
  const rows = aligned && projection ? projection.rows : sequences;
  const reveal = useRef<RevealResidue>(null);
  const index = useMemo(() => selectionIndex(display === "expanded" ? rows : []), [display, rows]);
  const selected = useMemo(() => selectedResidues(index, selection), [index, selection]);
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
      <DockHeading ref={header} className="sequence-header">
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
        <small className={rows.length ? "sequence-count" : undefined}>{rows.length ? `${rows.length} ${rows.length === 1 ? "chain" : "chains"}`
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
        {expanded && selected.first && <IconButton label="Reveal selected residue" tooltipClassName="viewer-toolbar-tooltip"
          onClick={() => { if (selected.first) reveal.current?.(selected.first); }}><LocateFixed size={16}/></IconButton>}
        {expanded && aligned && <IconButton label="Add counterparts" tooltipClassName="viewer-toolbar-tooltip sequence-legend"
          aria-disabled={!selected.available || !onAdd}
          tooltip={!selected.first ? "Select a displayed residue first." : !selected.available
            ? "No additional uniquely mapped residues are available."
            : "Add mapped counterparts across displayed structures." + (selected.skipped ? " Unpaired residues will be skipped." : "")}
          onClick={() => { if (selected.available) onAdd?.(selected.operand()); }}><Link2 size={16}/></IconButton>}
        {expanded && (aligned || warnings.length > 0) && <>
          <IconButton label={warnings.length ? "Alignment warning" : "Alignment key"}
            popoverTarget={keyId} tooltipClassName="viewer-toolbar-tooltip">
            {warnings.length ? <TriangleAlert size={16}/> : <Info size={16}/>}
          </IconButton>
          <div popover="auto" id={keyId} className="sequence-key" role="region" aria-label="Alignment details">
            {warnings.map(message => <p key={message}>{message}</p>)}
            {aligned && <>
              <strong>Last confirmed protein alignment</strong>
              <p>Compare each chain with its Ref row. Separate insertions occupy their own columns.</p>
              <dl>
                <dt>Dash</dt><dd>Gap in observed correspondence</dd>
                <dt>Dotted</dt><dd>Unmapped residue</dd>
                <dt>Underline</dt><dd>Substitution</dd>
                <dt>×</dt><dd>Excluded from fit</dd>
              </dl>
              <p>Focus a residue for fit details. Missing coordinates cannot establish loop length.</p>
            </>}
            <button type="button" popoverTarget={keyId} popoverTargetAction="hide">Close</button>
          </div>
        </>}
        <IconButton label="Hide sequences" tooltipClassName="viewer-toolbar-tooltip" onClick={onHide}><X size={15} /></IconButton>
      </DockHeading>
      <div id={contentId} className="sequence-content" hidden={!expanded}>
        {expanded && rows.length ? <ProteinSequence revealRef={reveal} key={aligned ? "alignment" : "sequence"} height={height} rowHeight={rowHeight} projectId={projectId} rows={rows} selection={selection}
          onSelectResidue={onSelectResidue} onFocusFallback={() => toggle.current?.focus({ preventScroll: true })} /> : null}
      </div>
    </section>
  </Tooltip.Provider>;
}
