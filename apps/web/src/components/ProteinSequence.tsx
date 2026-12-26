import * as Tooltip from "@radix-ui/react-tooltip";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import { useImperativeHandle, type Ref, useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Selection } from "../api/types";
import { membershipSelectedState } from "../selection/componentMembership";
import { residueLabel, residuePosition, type ResidueSelectionRequest } from "../selection/gestures";
import { selectionMode } from "../selection/selection";
import { residueCode, type ProteinSequenceRow } from "../selection/sequence";
import { useSelectionStore } from "../store/selection";
import { sequenceScroll, useSequenceNavigationStore, type SequenceFocus } from "../store/sequenceNavigation";

export interface SequenceRow extends ProteinSequenceRow {
  alignment?: { block?: string; columns: number[]; width: number; labels: string[]; groups: (string | null)[]; substitutions: boolean[]; reference: boolean };
  entryId: string;
  entryName: string;
  artifactId: string;
  current: boolean;
}
export type RevealResidue = (focus: SequenceFocus) => void;
interface ProteinSequenceProps {
  revealRef?: Ref<RevealResidue>;
  projectId: string;
  rows: SequenceRow[];
  selection: Selection;
  onSelectResidue?: (request: ResidueSelectionRequest) => void;
  onFocusFallback: () => void;
  height: number;
  rowHeight: number;
}
type FocusRequest = SequenceFocus & { restore?: boolean };
const STRIDE = 44;
const LABEL_WIDTH = 112;
const EMPTY_IDS = new Set<number>();

function ResidueRow({ row, projectId, selected, active, request, columns, reveal, onFocus, onNavigate, onSelectResidue }: {
  row: SequenceRow; projectId: string; selected: Set<number>; active: SequenceFocus | null;
  request: FocusRequest | null; columns: number[]; reveal: (column: number) => void;
  onFocus: (focus: SequenceFocus) => void;
  onNavigate: (rowKey: string, residueIndex: number, direction: number) => void;
  onSelectResidue?: (request: ResidueSelectionRequest) => void;
}) {
  const projectEpoch = useSelectionStore(state => state.projectEpoch);
  const nodes = useRef(new Map<number, HTMLButtonElement>());
  const activeIndex = active?.rowKey === row.key ? row.residues.findIndex(residue => residue.id === active.residueId) : -1;
  const requestIndex = request?.rowKey === row.key ? row.residues.findIndex(residue => residue.id === request.residueId) : -1;
  const alignment = row.alignment;
  const positions = useMemo(() => alignment && new Map(alignment.columns.map((column, i) => [column, i])), [alignment]);
  const activeColumn = alignment?.columns[activeIndex] ?? activeIndex;
  // Pin only this row’s roving tab stop outside the visible column window.
  const items = activeIndex >= 0 && !columns.includes(activeColumn)
    ? [...columns, activeColumn].sort((a, b) => a - b) : columns;
  useLayoutEffect(() => {
    if (requestIndex < 0) return;
    // Responsive remounts restore the saved viewport independently of focus.
    if (!request?.restore) reveal(alignment?.columns[requestIndex] ?? requestIndex);
    nodes.current.get(row.residues[requestIndex].id)?.focus({ preventScroll: true });
  }, [requestIndex, request?.restore, row.residues, reveal, alignment]);
  const move = (event: KeyboardEvent, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let target = index;
    if (event.key === "ArrowRight") target++;
    else if (event.key === "ArrowLeft") target--;
    else if (event.key === "Home") target = 0;
    else if (event.key === "End") target = row.residues.length - 1;
    else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault(); onNavigate(row.key, index, event.key === "ArrowUp" ? -1 : 1); return;
    } else return;
    event.preventDefault();
    const residue = row.residues[Math.max(0, Math.min(row.residues.length - 1, target))];
    onNavigate(row.key, row.residues.indexOf(residue), 0);
  };
  const context = `chain ${row.chainName} in ${row.entryName}${row.qualifier}`;
  return <div className="sequence-chain-row" data-sequence-row={row.key} data-reference={alignment?.reference} aria-busy={!row.current}>
    <div className="sequence-chain-name" style={{ width: LABEL_WIDTH }} title={`${row.entryName} · chain ${row.chainName}${row.qualifier}`}>
      <span>{row.entryName}</span><small>{alignment?.reference && "Ref · "}Chain {row.chainName}{row.qualifier}</small>
    </div>
    <div className="sequence-residues" role="list" aria-label={`Residues · ${context}`}>
        {items.map(column => {
          const index = positions ? positions.get(column) : column;
          const style = { width: STRIDE, transform: `translateX(${column * STRIDE}px)` };
          if (index === undefined) return alignment && column < alignment.width
            ? <span key={`gap-${column}`} className="sequence-residue-item sequence-gap" style={style}
                aria-hidden="true" title="Gap · no corresponding observed residue">–</span> : null;
          const residue = row.residues[index];
          if (!residue) return null;
          const coverage = membershipSelectedState(row.residueAtoms.get(residue.id) ?? [], selected);
          const status = alignment?.labels[index];
          const label = [residueLabel(residue), context, status].filter(Boolean).join(" · ");
          return <div role="listitem" key={residue.id} aria-posinset={index + 1} aria-setsize={row.residues.length}
            className="sequence-residue-item" style={style}>
            <Tooltip.Root><Tooltip.Trigger asChild>
              <button ref={node => { if (node) nodes.current.set(residue.id, node); else nodes.current.delete(residue.id); }}
                type="button" className="sequence-residue" data-residue-id={residue.id}
                data-substitution={alignment?.substitutions[index]}
                data-unmapped={alignment && !alignment.groups[index]}
                data-excluded={status?.includes("Fit excluded")}
                tabIndex={index === activeIndex ? 0 : -1} aria-pressed={coverage}
                aria-label={label} aria-disabled={!row.current || !onSelectResidue}
                onFocus={() => onFocus({ rowKey: row.key, residueId: residue.id })}
                onKeyDown={event => move(event, index)} onClick={event => {
                  if (!row.current) return;
                  onSelectResidue?.({ projectId, projectEpoch, entryId: row.entryId, artifactId: row.artifactId,
                    residueId: residue.id, source: "sequence", mode: selectionMode(event.nativeEvent), shift: event.shiftKey });
                }}><span>{residueCode(residue)}</span><small>{residuePosition(residue)}</small></button>
            </Tooltip.Trigger><Tooltip.Portal><Tooltip.Content className="tooltip viewer-toolbar-tooltip" sideOffset={5}>
              {label}{!row.current ? " · updating sequence" : ""}<Tooltip.Arrow className="tooltip-arrow" />
            </Tooltip.Content></Tooltip.Portal></Tooltip.Root>
          </div>;
        })}
    </div>
  </div>;
}

export function ProteinSequence({ revealRef, projectId, rows, selection, onSelectResidue, onFocusFallback, height, rowHeight }: ProteinSequenceProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const ownsFocus = useRef(false);
  const lastOwnedFocus = useRef<SequenceFocus | null>(null);
  const focus = useSequenceNavigationStore(state => state.projectId === projectId ? state.focus : null);
  const [request, setRequest] = useState<FocusRequest | null>(null);
  const active = useMemo(() => focus && rows.some(row => row.key === focus.rowKey && row.residues.some(r => r.id === focus.residueId))
    ? focus : rows[0]?.residues[0] ? { rowKey: rows[0].key, residueId: rows[0].residues[0].id } : null, [focus, rows]);
  const activeIndex = rows.findIndex(row => row.key === active?.rowKey);
  const getItemKey = useCallback((index: number) => rows[index].key, [rows]);
  const rangeExtractor = useCallback((range: Parameters<typeof defaultRangeExtractor>[0]) =>
    [...new Set([...defaultRangeExtractor(range), ...(activeIndex >= 0 ? [activeIndex] : [])])].sort((a, b) => a - b), [activeIndex]);
  const virtualizer = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight, getItemKey, overscan: 4, rangeExtractor,
    initialRect: { width: 640, height: rowHeight * 3 },
    initialOffset: () => sequenceScroll(projectId),
  });
  const columnCount = rows.reduce((count, row) => Math.max(count, row.alignment?.width ?? row.residues.length), 0);
  const mode = rows[0]?.alignment ? "alignment" : "sequence";
  const horizontal = useVirtualizer({
    horizontal: true, count: columnCount, getScrollElement: () => scroller.current,
    estimateSize: () => STRIDE, paddingStart: LABEL_WIDTH, scrollPaddingStart: LABEL_WIDTH,
    initialRect: { width: 320, height }, overscan: 8,
    initialOffset: () => sequenceScroll(projectId, mode),
  });
  const columns = horizontal.getVirtualItems().map(item => item.index);
  const reveal = useCallback((column: number) => {
    const element = scroller.current;
    if (!element) return;
    const start = column * STRIDE;
    const end = start + STRIDE + LABEL_WIDTH - element.clientWidth;
    element.scrollLeft = Math.min(start, Math.max(element.scrollLeft, end));
    // A breakpoint may remount the viewport before its scroll event arrives.
    useSequenceNavigationStore.getState().rememberRowScroll(projectId, mode, element.scrollLeft);
  }, [mode, projectId]);
  const selected = useMemo(() => {
    const result = new Map<string, Set<number>>();
    for (const atom of selection.atoms) {
      const ids = result.get(atom.structure_id) ?? new Set<number>();
      ids.add(atom.atom_id); result.set(atom.structure_id, ids);
    }
    return result;
  }, [selection.atoms]);
  useLayoutEffect(() => { virtualizer.measure(); }, [rowHeight, virtualizer]);
  useLayoutEffect(() => {
    const element = scroller.current;
    const navigation = useSequenceNavigationStore.getState();
    if (navigation.projectId === projectId && navigation.restoreFocus) {
      navigation.setRestoreFocus(projectId, false);
      if (document.hasFocus() && document.activeElement === document.body && navigation.focus) {
        setRequest({ ...navigation.focus, restore: true });
      }
    }
    return () => {
      if (element?.contains(document.activeElement)) {
        useSequenceNavigationStore.getState().setRestoreFocus(projectId, true);
      }
    };
  }, [projectId]);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element) element.scrollTop = Math.min(sequenceScroll(projectId),
      Math.max(0, rows.length * rowHeight - element.clientHeight));
  }, [projectId, rows.length, rowHeight]);
  // The browser clamps offsets during layout, before it delivers scroll
  // events. A temporary full-width viewport must not replace the user's
  // intended position while side panels are mounting.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let width = element.clientWidth;
    let applied = 0;
    const restore = () => {
      width = element.clientWidth;
      element.scrollLeft = sequenceScroll(projectId, mode);
      applied = element.scrollLeft;
    };
    const remember = () => {
      if (element.clientWidth !== width) {
        restore();
      } else if (element.scrollLeft !== applied) {
        applied = element.scrollLeft;
        useSequenceNavigationStore.getState().rememberRowScroll(projectId, mode, applied);
      }
    };
    restore();
    const observer = new ResizeObserver(restore);
    observer.observe(element);
    element.addEventListener("scroll", remember);
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", remember);
    };
  }, [projectId, columnCount, mode]);
  useLayoutEffect(() => {
    const previous = lastOwnedFocus.current;
    const removed = previous && !rows.some(row => row.key === previous.rowKey && row.residues.some(r => r.id === previous.residueId));
    if (!removed) return;
    lastOwnedFocus.current = null;
    useSequenceNavigationStore.getState().rememberFocus(projectId, active);
    if (ownsFocus.current && document.hasFocus()) {
      if (active) { setRequest(active); virtualizer.scrollToIndex(Math.max(0, activeIndex), { align: "auto" }); }
      else onFocusFallback();
    }
  }, [rows, projectId, active, activeIndex, virtualizer, onFocusFallback]);
  const focusResidue = (target: SequenceFocus) => {
    lastOwnedFocus.current = target;
    useSequenceNavigationStore.getState().rememberFocus(projectId, target);
  };
  useImperativeHandle(revealRef, () => target => {
    const index = rows.findIndex(row => row.key === target.rowKey);
    if (index < 0) return;
    focusResidue(target);
    setRequest(target);
    virtualizer.scrollToIndex(index, { align: "auto" });
  });
  const navigate = (rowKey: string, residueIndex: number, direction: number) => {
    const index = Math.max(0, Math.min(rows.length - 1, rows.findIndex(row => row.key === rowKey) + direction));
    const row = rows[index];
    const source = rows.find(item => item.key === rowKey);
    const column = source?.alignment?.columns[residueIndex];
    if (direction && column !== undefined && row.alignment?.block === source?.alignment?.block && row.alignment) {
      const cols = row.alignment.columns;
      const next = cols.findIndex(value => value >= column);
      residueIndex = next < 0 ? cols.length - 1 : next;
    }
    const residue = row?.residues[Math.min(residueIndex, row.residues.length - 1)];
    if (!residue) return;
    const target = { rowKey: row.key, residueId: residue.id };
    focusResidue(target); setRequest(target); virtualizer.scrollToIndex(index, { align: "auto" });
  };
  return <div ref={scroller} className="sequence-chain-scroll sequence-residue-scroll" role="list" aria-label="Displayed protein chains"
    style={{ height, scrollPaddingLeft: LABEL_WIDTH }}
    onFocusCapture={() => { ownsFocus.current = true; }} onBlurCapture={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
        ownsFocus.current = false; setRequest(null);
      }
    }} onScroll={event => {
      const navigation = useSequenceNavigationStore.getState();
      navigation.rememberScroll(projectId, event.currentTarget.scrollTop);
    }}>
    <div className="sequence-chain-window" style={{ height: virtualizer.getTotalSize(), width: horizontal.getTotalSize() }}>
      {virtualizer.getVirtualItems().map(item => {
        const row = rows[item.index];
        return <div key={row.key} role="listitem" aria-posinset={item.index + 1} aria-setsize={rows.length}
          className="sequence-chain-item" style={{ height: rowHeight, transform: `translateY(${item.start}px)` }}>
          <ResidueRow row={row} projectId={projectId} selected={selected.get(row.entryId) ?? EMPTY_IDS}
            active={active} request={request} columns={columns} reveal={reveal} onFocus={target => { focusResidue(target); setRequest(null); }} onNavigate={navigate} onSelectResidue={onSelectResidue} />
        </div>;
      })}
    </div>
  </div>;
}
