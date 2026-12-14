import { Eye, EyeOff, Info, RotateCcw } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { ChangeHydrogenTarget, ChangeSelectionAppearance, ChangeSelectionChannelAppearance, Entry, Selection, SelectionColorMode, SelectionDisplayChannel, SelectionRepresentationStyle, SelectionRepresentationChannel, StructureProjection } from "../api/types";
import type { ExpandSelection } from "../selection/expansion";
import { polymerStyleUnavailableReason } from "../viewer/selectionStyleEligibility";
import { atomicRepresentationStyles, polymerRepresentationStyles } from "../viewer/settings";
import { SelectionPalette } from "./SelectionPalette";
import { SelectionColorControls } from "./SelectionColorControls";
import { SelectionChannelAppearanceControls } from "./SelectionChannelAppearanceControls";
import { SelectionHydrogenControls } from "./SelectionHydrogenControls";
import { SelectionExpansion } from "./SelectionExpansion";
import { RepresentationGlyph } from "./RepresentationGlyph";
import { completeResidueStyleSelection, representationLabels as LABELS, selectionChannelState } from "../viewer/selectionStyleState";

const channelNames = { atomic: "Atom detail", polymer: "Polymer" } as const;

interface SelectionStyleDialogProps {
  open: boolean;
  restoreFocus?: boolean;
  selection: Selection;
  entries: Entry[];
  structures: ReadonlyMap<string, StructureProjection>;
  projectRevision?: number;
  isolation?: Selection["atoms"] | null;
  eligibilityBusy: boolean;
  eligibilityError?: string | null;
  busy: boolean;
  selectionColorMode: SelectionColorMode;
  onSelectionColorModeChange: (mode: SelectionColorMode) => void;
  onOpenChange: (open: boolean) => void;
  onExpandDistance?: ExpandSelection;
  onExpandResidues?: (selection: Selection) => void;
  onAtomVisibility?: (action: "hide" | "show") => Promise<void>;
  onManageSurfaces?: () => void;
  onCreateSurface?: () => void;
  onAppearance?: ChangeSelectionAppearance;
  onChannelAppearance?: ChangeSelectionChannelAppearance;
  onHydrogenAppearance?: ChangeHydrogenTarget;
  onAction: (action: "apply" | "reset", style?: SelectionRepresentationStyle, channel?: SelectionRepresentationChannel) => Promise<void>;
}

export function SelectionStyleDialog(props: SelectionStyleDialogProps) {
  return <SelectionPalette open={props.open} onOpenChange={props.onOpenChange}
    count={props.selection.atoms.length} restoreFocus={props.restoreFocus}>
    {props.open ? <SelectionStyleContent {...props} /> : null}
  </SelectionPalette>;
}

function SelectionStyleContent({ selection, entries, structures, projectRevision, isolation, eligibilityBusy,
  eligibilityError, busy, selectionColorMode, onSelectionColorModeChange, onAction, onExpandDistance,
  onExpandResidues, onAppearance, onChannelAppearance, onHydrogenAppearance, onCreateSurface,
  onAtomVisibility, onManageSurfaces }: SelectionStyleDialogProps) {
  const [pendingAction, setPendingAction] = useState<{ channel?: SelectionDisplayChannel } | null>(null);
  const pending = pendingAction !== null;
  const locked = useRef(false);
  const [message, setMessage] = useState<{
    text: string; failed: boolean; context: string; channel?: SelectionDisplayChannel;
  } | null>(null);
  const context = useMemo(() => JSON.stringify([selection.atoms, entries.map(entry => [entry.id, entry.current_artifact_id])]), [selection, entries]);
  const appearanceContext = `${projectRevision ?? ""}:${context}`;
  const entryCount = new Set(selection.atoms.map((atom) => atom.structure_id)).size;
  const disabled = busy || pending || !selection.atoms.length;
  const polymerReason = eligibilityBusy ? "Checking complete-residue compatibility"
    : eligibilityError ?? polymerStyleUnavailableReason(selection, structures);
  const residueExpansion = useMemo(() => eligibilityBusy || eligibilityError ? null
    : completeResidueStyleSelection(selection, structures), [eligibilityBusy, eligibilityError, selection, structures]);
  const states = useMemo(() => ({
    atomic: selectionChannelState(selection, entries, "atomic", structures, isolation),
    polymer: selectionChannelState(selection, entries, "polymer", structures, isolation),
  }), [selection, entries, structures, isolation]);
  const memberships = useMemo(() => new Map(entries.map((entry) => [entry.id,
    new Map(entry.viewer_settings.selection_representations.map((item) =>
      [item.style, new Set(item.atom_ids)] as const)),
  ])), [entries]);
  const surfaceCount = entries.reduce((sum, entry) => sum + entry.viewer_settings.surface_objects.length, 0);
  const assigned = (style: SelectionRepresentationStyle) => {
    const count = selection.atoms.filter((atom) => memberships.get(atom.structure_id)?.get(style)?.has(atom.atom_id)).length;
    return count === 0 ? false : count === selection.atoms.length ? true : "mixed" as const;
  };
  const perform = async (operation: () => Promise<void>, success: string, {
    preserveFocus = false, channel,
  }: { preserveFocus?: boolean; channel?: SelectionDisplayChannel } = {}) => {
    if (disabled || locked.current) return false;
    locked.current = true;
    // Disabling a focused button otherwise moves browser focus to the document.
    if (!preserveFocus && document.activeElement instanceof HTMLElement) {
      document.activeElement.closest<HTMLElement>(".selection-palette")?.focus();
    }
    setPendingAction({ channel });
    setMessage(null);
    try {
      await operation();
      setMessage({ text: success, failed: false, context, channel });
      return true;
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "Selection change failed. Try again.",
        failed: true, context, channel });
      return false;
    } finally { locked.current = false; setPendingAction(null); }
  };
  const appearance: ChangeSelectionAppearance = async (change) => {
    await perform(() => onAppearance!(change), change.property === "color"
      ? `Selection color ${change.action === "reset" ? "reset" : "applied"}.` : "Selection hydrogen visibility stored.");
  };
  const hydrogenAppearance: ChangeHydrogenTarget = async (change, target) => {
    await perform(() => onHydrogenAppearance!(change, target), "Selection hydrogen visibility stored.",
      { preserveFocus: true });
  };
  const unavailable = (channel: SelectionDisplayChannel) => channel === "polymer" && polymerReason !== null;
  const reset = (channel: SelectionDisplayChannel) => perform(
    () => onChannelAppearance ? onChannelAppearance({ channel, reset: true }) : onAction("reset", undefined, channel),
    channel === "atomic" ? "Atom detail reset to entry defaults." : "Polymer representation reset to entry defaults.",
    { channel: onChannelAppearance ? channel : undefined },
  );
  const setVisibility = (channel: SelectionDisplayChannel, visibility: "hide" | "show") => perform(
    () => onChannelAppearance ? onChannelAppearance({ channel, visibility }) : onAtomVisibility!(visibility),
    visibility === "hide" ? `${channelNames[channel]} hidden.` : `${channelNames[channel]} follows configured visibility.`,
    { channel: onChannelAppearance ? channel : undefined },
  );
  const renderVisibility = (channel: SelectionDisplayChannel) => {
    const show = states[channel].locallyHidden === "all";
    const mixed = states[channel].locallyHidden === "mixed";
    const Icon = show ? Eye : EyeOff;
    return <button type="button" className="selection-style-option" data-mixed={mixed || undefined}
      aria-label={`${show ? "Show" : "Hide"} ${channelNames[channel].toLowerCase()}${mixed ? " (mixed visibility)" : ""}`}
      aria-describedby={unavailable(channel) ? "selection-polymer-reason" : undefined}
      disabled={disabled || unavailable(channel) || (!onChannelAppearance && !onAtomVisibility)}
      onClick={() => void setVisibility(channel, show ? "show" : "hide")}>
      <Icon size={channel === "atomic" ? 25 : 18} aria-hidden="true" />
      <span>{show ? "Show" : "Hide"}</span>
      {mixed ? <span className="selection-mixed-mark" aria-hidden="true">−</span> : null}
    </button>;
  };
  const renderFeedback = (channel?: SelectionDisplayChannel) => {
    const applying = pendingAction !== null && pendingAction.channel === channel;
    const feedback = message && message.channel === channel && (message.failed || message.context === context)
      ? message : null;
    return <div className="selection-feedback" aria-busy={channel === undefined ? applying : undefined}>
      {applying ? <p role="status">Applying…</p> : feedback ? <p role={feedback.failed ? "alert" : "status"}>
        {feedback.context !== context ? "Previous selection: " : ""}{feedback.text}
      </p> : null}
    </div>;
  };
  const renderLocalAppearance = (channel: SelectionDisplayChannel) => onChannelAppearance
    ? <div className="selection-local-controls">
      <SelectionChannelAppearanceControls name={channelNames[channel]} state={states[channel]}
        selection={selection} context={appearanceContext} busy={disabled}
        unavailable={!selection.atoms.length || unavailable(channel)}
        feedback={renderFeedback(channel)}
        onApply={change => perform(() => onChannelAppearance({ channel, appearance: change }),
          `${channelNames[channel]} appearance applied.`, { channel, preserveFocus: true })} />
      {states[channel].locallyHidden === "mixed" ? <button type="button" className="selection-reset selection-show-mixed"
        aria-label={`Show ${channelNames[channel].toLowerCase()}`}
        disabled={disabled || unavailable(channel)} onClick={() => void setVisibility(channel, "show")}>
        <Eye size={14} aria-hidden="true" /> Show
      </button> : null}
    </div> : null;
  const renderStyle = (style: SelectionRepresentationStyle, reason: string | null) => <button
    key={style} type="button" className="selection-style-option" aria-label={LABELS[style]} aria-pressed={assigned(style)}
    disabled={disabled || reason !== null} aria-describedby={reason ? "selection-polymer-reason" : undefined}
    onClick={() => void perform(() => onAction("apply", style), `Applied ${LABELS[style]}.`)}>
    <RepresentationGlyph style={style} /><span>{style === "ball-and-stick" ? "Ball & stick" : LABELS[style]}</span>
    {assigned(style) === "mixed" ? <span className="selection-mixed-mark" aria-hidden="true">−</span> : null}
  </button>;
  return <div className="selection-style-dialog">
    <div className="selection-section-heading"><span>Representation</span>
      <button type="button" className="selection-reset" aria-label="Reset representation"
        disabled={disabled} onClick={() => void perform(() => onAction("reset"), "Reset representation to entry defaults.")}>
        <RotateCcw size={13} aria-hidden="true" /> Reset
      </button>
    </div>
    <fieldset className="selection-style-group" aria-label="Atom detail">
      <legend className="selection-channel-legend"><span className="selection-channel-heading"><span>Atom detail</span><span className="selection-channel-summary" aria-label="Atom detail state">{states.atomic.representation}</span>
        <button type="button" className="selection-reset" aria-label="Reset atom detail" disabled={disabled}
          onClick={() => void reset("atomic")}>
          <RotateCcw size={13} aria-hidden="true" /> Reset
        </button>
      </span></legend>
      <div className="selection-style-grid">{atomicRepresentationStyles.map((style) => renderStyle(style, null))}
        {renderVisibility("atomic")}
      </div>
      {renderLocalAppearance("atomic")}
    </fieldset>
    {onHydrogenAppearance ? <SelectionHydrogenControls selection={selection} entries={entries}
      structures={structures} loading={eligibilityBusy} error={eligibilityError} busy={disabled}
      onChange={hydrogenAppearance} /> : null}
    <fieldset className="selection-style-group" aria-label="Polymer">
      <legend className="selection-channel-legend"><span className="selection-channel-heading"><span>Polymer</span><span className="selection-channel-summary" aria-label="Polymer state">{states.polymer.representation}</span>
        <button type="button" className="selection-reset" aria-label="Reset polymer representation"
          aria-describedby={onChannelAppearance && polymerReason ? "selection-polymer-reason" : undefined}
          disabled={disabled || Boolean(onChannelAppearance && polymerReason)}
          onClick={() => void reset("polymer")}>
          <RotateCcw size={13} aria-hidden="true" /> Reset
        </button>
      </span></legend>
      <div className="selection-style-grid polymer" data-local-controls={Boolean(onChannelAppearance) || undefined}>
        {polymerRepresentationStyles.map((style) => renderStyle(style, polymerReason))}
        {onChannelAppearance ? renderVisibility("polymer") : null}
      </div>
      {renderLocalAppearance("polymer")}
      {residueExpansion && onExpandResidues ? <div className="selection-residue-recovery">
        <p className="selection-channel-summary">Expand to {residueExpansion.selection.atoms.length} atoms in {residueExpansion.residueCount} {residueExpansion.residueCount === 1 ? "residue" : "residues"}.</p>
        <button type="button" disabled={disabled} onClick={() => onExpandResidues(residueExpansion.selection)}>Expand to complete residues</button>
      </div> : null}
      {polymerReason && !eligibilityError ? <details className="selection-help">
        <summary>Why unavailable?</summary><p id="selection-polymer-reason">{polymerReason}</p>
      </details> : null}
    </fieldset>
    {eligibilityError ? <p role="alert" id="selection-polymer-reason">{eligibilityError}</p> : null}
    {onCreateSurface ? <div className="selection-surface-controls" role="group" aria-label="Surface">
      <span><strong>Surface</strong><br /><span>{surfaceCount} saved</span></span>
      <button type="button" aria-label="Create surface" disabled={busy || pending}
        onClick={onCreateSurface}>Create</button>
      <button type="button" aria-label={`Manage surfaces (${surfaceCount})`} disabled={busy || pending}
        onClick={onManageSurfaces}>Manage</button>
      <details className="selection-help surface-help"><summary aria-label="About surfaces"><Info size={16} aria-hidden="true" /></summary>
          <p>A fragment surface uses only captured atoms. Cut boundaries can create artificial faces.
            Selection changes do not retarget saved surfaces. Atomic and polymer styles remain independent.</p>
        </details>
    </div> : null}
    {onAppearance ? <SelectionColorControls selection={selection} entries={entries} busy={disabled}
      mode={selectionColorMode} onModeChange={onSelectionColorModeChange} onChange={appearance} /> : null}
    {onExpandDistance ? <details className="selection-disclosure"><summary>Expand by distance</summary>
      <SelectionExpansion expand={onExpandDistance} disabled={disabled} contextKey={context}
        onMessage={(text, failed) => setMessage(text ? { text, failed, context } : null)} />
    </details> : null}
    <details className="selection-help"><summary>Selection help</summary>
      <p>{entryCount} {entryCount === 1 ? "entry" : "entries"}. Entry representations remain the default.
        Styles and local visibility apply to their channel. A dash indicates mixed assignments.
        Show restores that channel’s configured visibility. Reset in a channel restores its inherited style and appearance.
        The top Reset restores both representation styles. Quick colors, hydrogens and surfaces have separate controls.</p>
    </details>
    {renderFeedback()}
  </div>;
}
