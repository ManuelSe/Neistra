import { readFold, saveFold } from "../store/windowPreferences";
import { WindowFrame } from "./WindowFrame";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronDown, ChevronUp, CircleStop, LoaderCircle, MousePointer2, Ruler } from "lucide-react";
import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import type { SelectionGranularity, SelectionMode } from "../api/types";
import type { PredicateField } from "../selection/selection";
import { deferWorkspaceToolEscape, eventDialog, ownsWorkspaceToolEscape, raiseWorkspaceTool, setWorkspaceToolViewport, workspaceToolTop } from "./workspaceToolFocus";
import "./selection-tools.css";

export interface SelectionToolsDraft {
  mode: SelectionMode;
  field: PredicateField;
  value: string;
  distance: string;
  distanceGranularity: "atom" | "residue";
}

export interface SelectionToolsProps {
  noticeVisible?: boolean;
  open: boolean;
  /** Transient task identity owned above responsive presentations. */
  visit: object;
  draft: SelectionToolsDraft;
  onDraftChange: (draft: SelectionToolsDraft) => void;
  counts: { atoms: number; residues: number | null; chains: number | null; structures: number };
  hasEntries: boolean;
  pickingGranularity: SelectionGranularity;
  onPicking: (granularity: SelectionGranularity) => void;
  busy: boolean;
  operationGeneration?: number;
  progress?: { stage: string; completed?: number; total?: number } | null;
  message?: string | null;
  error?: string | null;
  onClose: () => void;
  onCancel: () => void;
  onClear: () => void;
  onInvert: () => void;
  onExpand: (granularity: "residue" | "chain" | "structure") => void;
  onPredicate: (field: PredicateField, value: string, mode: SelectionMode) => void;
  onWithin: (distance: number, granularity: "atom" | "residue", mode: SelectionMode) => void;
  onShowMeasurements?: (launcher: HTMLButtonElement) => void;
  /** The caller must validate the captured visit before restoring its launcher. */
  onReturnFocus?: (visit: object) => void;
  /** Skip the primitive's invisible body-edge guard without closing this visit. */
  onKeyboardExit?: (visit: object) => void;
}

const MODES = ["replace", "add", "subtract", "toggle"] as const;
const GRANULARITIES = ["atom", "residue", "chain", "structure"] as const;
const FIELDS: { value: PredicateField; label: string }[] = [
  { value: "atom_name", label: "Atom name" },
  { value: "atom_index", label: "Atom index" },
  { value: "atom_reference", label: "Structure:atom reference" },
  { value: "element", label: "Element" },
  { value: "residue_name", label: "Residue name" },
  { value: "residue_number", label: "Residue number" },
  { value: "chain", label: "Chain" },
  { value: "structure", label: "Structure ID" },
];
const capitalized = (value: string) => value[0].toUpperCase() + value.slice(1);

/** Controlled presentation only; the application owns drafts and every operation. */
export function SelectionTools(props: SelectionToolsProps) {
  return <Dialog.Root open={props.open} modal={false} onOpenChange={open => {
    if (!open) props.onClose();
  }}>
    <Dialog.Portal><SelectionToolsContent {...props} /></Dialog.Portal>
  </Dialog.Root>;
}

function SelectionToolsContent(props: SelectionToolsProps) {
  const content = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const explicitClose = useRef<{ visit: object; focused: Element | null } | null>(null);
  const keyboardTraversal = useRef<object | null>(null);
  const clearance = useRef<{ visit: object; viewport: string; top: number } | null>(null);
  const operationControl = useRef<{ visit: object; generation: number | undefined; button: HTMLButtonElement | null } | null>(null);
  const cancelButton = useRef<HTMLButtonElement | null>(null);
  const retiredCancel = useRef<{ visit: object; button: HTMLButtonElement; origin: HTMLButtonElement | null } | null>(null);
  const [collapsed, setCollapsed] = useState(() => readFold("Selection tools"));
  const controlsId = useId();
  const expandedScroll = useRef(0);
  const { draft, counts, busy, onShowMeasurements } = props;
  const changeFold = (next: boolean) => {
    if (next && body.current) expandedScroll.current = body.current.scrollTop;
    saveFold("Selection tools", next);
    setCollapsed(next);
  };
  const collapseLabel = collapsed ? "Expand selection tools" : "Collapse selection tools";
  useLayoutEffect(() => {
    if (!collapsed && body.current) body.current.scrollTop = expandedScroll.current;
  }, [collapsed]);
  const setCancelButton = useCallback((node: HTMLButtonElement | null) => {
    const previous = cancelButton.current;
    if (!node && previous && previous.ownerDocument.activeElement === previous) {
      const operation = operationControl.current;
      const origin = operation?.visit === props.visit && operation.generation === props.operationGeneration ? operation.button : null;
      retiredCancel.current = { visit: props.visit, button: previous, origin };
    }
    cancelButton.current = node;
  }, [props.visit, props.operationGeneration]);
  useLayoutEffect(() => {
    const request = retiredCancel.current;
    retiredCancel.current = null;
    if (busy || !props.open || request?.visit !== props.visit || request.button.isConnected) return;
    const owner = request.button.ownerDocument;
    if (owner.activeElement !== owner.body) return;
    const origin = request.origin;
    if (origin?.isConnected && !origin.matches(":disabled") && !origin.closest("[hidden]") && content.current?.contains(origin)) origin.focus();
    else heading.current?.focus({ preventScroll: true });
  });
  const run = (button: HTMLButtonElement | null, action: () => void) => {
    const generation = props.operationGeneration === undefined ? undefined : props.operationGeneration + 1;
    operationControl.current = { visit: props.visit, generation, button };
    action();
  };
  const distance = Number(draft.distance);
  const validDistance = draft.distance.trim().length > 0 && Number.isFinite(distance) && distance >= 0;
  const canQuery = props.hasEntries && !busy && Boolean(draft.value.trim());
  const canWithin = props.hasEntries && counts.atoms > 0 && !busy && validDistance;
  const change = (patch: Partial<SelectionToolsDraft>) => props.onDraftChange({ ...draft, ...patch });
  const progress = props.progress;
  const knownCount = progress && Number.isSafeInteger(progress.completed) && Number.isSafeInteger(progress.total)
    && progress.completed! >= 0 && progress.total! >= progress.completed!;
  const status = busy ? `${progress?.stage ?? "Running selection operation…"}${knownCount ? ` ${progress.completed} of ${progress.total}` : ""}`
    : props.message ?? "";
  const close = () => {
    explicitClose.current = { visit: props.visit, focused: document.activeElement };
    props.onClose();
  };
  const position = useCallback(() => {
    const panel = content.current;
    if (!panel) return;
    const viewport = window.visualViewport;
    const width = viewport?.width ?? window.innerWidth;
    const height = viewport?.height ?? window.innerHeight;
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    const panelLeft = left + 8, panelWidth = Math.max(1, Math.min(360, width - 16));
    setWorkspaceToolViewport(panel, width);
    const baseline = top + workspaceToolTop(panel, panelLeft, panelWidth, top, height);
    const viewportKey = JSON.stringify([left, top, width, height]), visit = latest.current.visit;
    const previous = clearance.current;
    let panelTop = previous?.visit === visit && previous.viewport === viewportKey ? Math.max(baseline, previous.top) : baseline;
    const notice = document.querySelector<HTMLElement>("[data-application-notice]");
    if (notice) {
      const bounds = notice.getBoundingClientRect();
      if (bounds.width > 0 && bounds.height > 0 && bounds.right > panelLeft && bounds.left < panelLeft + panelWidth
        && bounds.bottom + 8 > baseline && bounds.top < top + height && bounds.bottom > top) {
        // Let the notice owner reduce its message region before preserving clearance.
        panelTop = Math.max(baseline, bounds.bottom + 8);
      }
    }
    clearance.current = { visit, viewport: viewportKey, top: panelTop };
    const values = { "--selection-tools-left": panelLeft, "--selection-tools-top": panelTop,
      "--selection-tools-width": panelWidth, "--selection-tools-height": Math.max(1, top + height - panelTop - 8) };
    for (const [name, value] of Object.entries(values)) {
      const next = `${value}px`;
      if (panel.style.getPropertyValue(name) !== next) panel.style.setProperty(name, next);
    }
  }, []);
  useLayoutEffect(() => { if (props.open) explicitClose.current = null; }, [props.open, props.visit]);
  useLayoutEffect(() => {
    if (!props.open) return;
    position();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(position);
    if (content.current) observer?.observe(content.current);
    const notice = document.querySelector<HTMLElement>("[data-application-notice]");
    if (notice) observer?.observe(notice);
    const panel = content.current;
    if (panel?.isConnected && panel.dataset.state === "open") panel.dispatchEvent(new Event("neistra:selection-tools-layout", { bubbles: true }));
    window.addEventListener("resize", position);
    window.visualViewport?.addEventListener("resize", position);
    window.visualViewport?.addEventListener("scroll", position);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("scroll", position);
    };
  }, [props.open, props.visit, props.noticeVisible, position]);
  return <Dialog.Content ref={content} className="dialog-content selection-tools" aria-modal="false" data-workspace-tool="selection"
    data-compact-panel={collapsed || undefined} data-selection-tools-collapsed={collapsed || undefined}
    onFocusCapture={event => raiseWorkspaceTool(event.currentTarget, event.target)}
    onKeyDown={event => {
      if (!ownsWorkspaceToolEscape(event.nativeEvent, event.currentTarget)) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }}
    onKeyDownCapture={event => {
      // Keep native Tab traversal; the primitive also loops nonmodal surfaces.
      // Coordinate future custom descendant Tab handlers with this boundary.
      if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (target instanceof Element && event.currentTarget.contains(target)
        && target.closest('[role="dialog"], [role="alertdialog"]') === event.currentTarget) {
        keyboardTraversal.current = props.visit;
        event.stopPropagation();
      }
    }}
    onBlurCapture={event => {
      const visit = keyboardTraversal.current;
      keyboardTraversal.current = null;
      if (visit !== props.visit || !props.open) return;
      if (event.relatedTarget instanceof HTMLElement && event.relatedTarget.hasAttribute("data-radix-focus-guard"))
        props.onKeyboardExit?.(visit);
    }}
    onOpenAutoFocus={event => { event.preventDefault(); position(); heading.current?.focus({ preventScroll: true }); }}
    onInteractOutside={event => { event.preventDefault(); }}
    onEscapeKeyDown={event => deferWorkspaceToolEscape(event, eventDialog(event, content.current))}
    onCloseAutoFocus={event => {
      event.preventDefault();
      const request = explicitClose.current;
      explicitClose.current = null;
      if (!request || latest.current.open) return;
      const active = document.activeElement;
      if (active !== request.focused && !(active === document.body && !request.focused?.isConnected)) return;
      latest.current.onReturnFocus?.(request.visit);
    }}>
    <WindowFrame name="Selection tools" kind="tool" headingClass="selection-tools-heading"
      title={<Dialog.Title ref={heading} tabIndex={-1}><MousePointer2 size={17} aria-hidden="true" />Selection tools</Dialog.Title>}
      onClose={close} closeLabel="Close selection tools"
      actions={onShowMeasurements ? <button type="button" className="selection-tools-icon workspace-tool-companion" aria-label="Show Measurements" title="Show Measurements"
        onClick={event => onShowMeasurements(event.currentTarget)}><Ruler size={18} aria-hidden="true" /></button> : null}
      compact={collapsed} onFoldChange={changeFold} collapse={<button type="button" className="selection-tools-icon" aria-expanded={!collapsed} aria-controls={controlsId}
        aria-label={collapseLabel} title={collapseLabel} onClick={() => changeFold(!collapsed)}>{collapsed ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronUp size={18} aria-hidden="true" />}</button>}>
    <div ref={body} className="selection-tools-body" id={controlsId} hidden={collapsed}>
      <Dialog.Description className="selection-tools-scope">Included workspace entries, including filtered and locked entries.</Dialog.Description>
      <dl className="selection-tools-counts" aria-label="Current selection summary">
        {([['Atoms', counts.atoms], ['Residues', counts.residues], ['Chains', counts.chains], ['Structures', counts.structures]] as const).map(([label, count]) =>
          <div key={label}><dt>{label}</dt><dd>{count === null ? <span aria-label="Unavailable">—</span> : count}</dd></div>)}
      </dl>
      <div className="selection-tools-actions">
        <button type="button" disabled={!busy && counts.atoms === 0} onClick={props.onClear}>Clear selection</button>
        <button type="button" disabled={!props.hasEntries || busy} onClick={event => run(event.currentTarget, props.onInvert)}>Invert selection</button>
      </div>
      <fieldset disabled={busy}><legend>Viewer pick</legend><div className="selection-tools-segments" role="group" aria-label="Viewer picking granularity">
        {GRANULARITIES.map(value => <button type="button" key={value} aria-pressed={props.pickingGranularity === value} onClick={() => props.onPicking(value)}>{capitalized(value)}</button>)}
      </div></fieldset>
      <fieldset disabled={busy || counts.atoms === 0}><legend>Expand current selection</legend><div className="selection-tools-actions">
        {(["residue", "chain", "structure"] as const).map(value => <button type="button" key={value} onClick={event => run(event.currentTarget, () => props.onExpand(value))}>To {value}</button>)}
      </div></fieldset>
      <fieldset disabled={busy}><legend>Operation mode</legend><div className="selection-tools-segments" role="group" aria-label="Selection operation mode">
        {MODES.map(mode => <button type="button" key={mode} aria-pressed={draft.mode === mode} onClick={() => change({ mode })}>{capitalized(mode)}</button>)}
      </div></fieldset>
      <form className="selection-tools-form" aria-label="Selection predicate" onSubmit={event => {
        event.preventDefault();
        if (canQuery) run(event.currentTarget.querySelector("button"), () => props.onPredicate(draft.field, draft.value, draft.mode));
      }}>
        <label>Select by<select disabled={busy} value={draft.field} onChange={event => change({ field: event.target.value as PredicateField })}>
          {FIELDS.map(field => <option key={field.value} value={field.value}>{field.label}</option>)}
        </select></label>
        <label>Value<input disabled={busy} value={draft.value} onChange={event => change({ value: event.target.value })} /></label>
        <button type="submit" disabled={!canQuery}>Apply query</button>
      </form>
      <form className="selection-tools-form" aria-label="Within distance selection" onSubmit={event => {
        event.preventDefault();
        if (canWithin) run(event.currentTarget.querySelector("button"), () => props.onWithin(distance, draft.distanceGranularity, draft.mode));
      }}>
        <label>Within (Å)<input type="number" min="0" step="any" disabled={busy} value={draft.distance}
          aria-invalid={!validDistance} onChange={event => change({ distance: event.target.value })} /></label>
        <label>Result<select disabled={busy} value={draft.distanceGranularity} onChange={event => change({ distanceGranularity: event.target.value as "atom" | "residue" })}>
          <option value="atom">Atoms</option><option value="residue">Residues</option>
        </select></label>
        {!validDistance ? <p className="selection-tools-hint">Enter a finite distance of 0 Å or more.</p> : null}
        {counts.atoms === 0 ? <p className="selection-tools-hint">Select atoms before running a distance query.</p> : null}
        <button type="submit" disabled={!canWithin}>Run distance selection</button>
      </form>
      {!props.hasEntries ? <p className="selection-tools-hint">Import an entry to use selection queries.</p> : null}
    </div>
    <div className="selection-tools-feedback" data-active={Boolean(status || props.error || busy)}
      style={busy ? { gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "center" } : undefined}>
      <div role="status" aria-live="polite" aria-atomic="true">{busy ? <LoaderCircle size={15} className="selection-tools-progress" aria-hidden="true" /> : null}<span>{status}</span></div>
      {props.error ? <p role="alert">{props.error}</p> : null}
      {busy ? <button ref={setCancelButton} type="button" onClick={props.onCancel}><CircleStop size={16} aria-hidden="true" />Cancel</button> : null}
    </div>
    </WindowFrame>
  </Dialog.Content>;
}
