import { ChevronDown, RotateCcw, Search, SlidersHorizontal, Square, X } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { StructureType } from "../api/types";
import { addFilterRange, applyFilterPreset, browseFilterPreset, clearNameAndPropertyCriteria,
  clearPropertyCriteria, editRangeDraft, filterPlotDomain, normalizeNameTerms, removeFilterDomain,
  removeFilterRange, resetFilterPreset, resetFilterRange, setFilterName, setRangeEnabled } from "../entryFilters/criteria";
import type { EntryFilterUpdate } from "../entryFilters/session";
import type { CriteriaTransition, EntrySort, FilterCriteria, FilterProjection, FilterRange, RangeDraft } from "../entryFilters/types";
import type { ProfileFilterBound, ProfileRegistry } from "../ligandProfiles/types";
import type { DescriptorDefinition } from "../ligandProperties/types";
import { IconButton } from "./IconButton";
import "./entry-filter-controls.css";

export interface EntryFilterControlsProps {
  readonly criteria: FilterCriteria;
  /** Render-bound session action. A retired visit/connection must return null. */
  readonly onTransition: (update: EntryFilterUpdate) => CriteriaTransition | null;
  /** Opaque session visit/connection scope; never use the project ID alone (ABA). */
  readonly focusScope: object;
  /** Render-captured capability that synchronously rejects retired project/connection work.
   * Ordinary criteria/snapshot changes must keep this scope valid. Called outside rendering. */
  readonly isCurrentScope: () => boolean;
  /** Parsed metadata only. Existing metadata may remain visible during a refresh. */
  readonly registry: ProfileRegistry | null;
  readonly definitionsStatus: "ready" | "loading" | "error";
  readonly definitionsError?: string | null;
  readonly onRetryDefinitions?: () => void;
  /** The criteria session's latest action error, including a changed preset definition. */
  readonly transitionError?: string | null;
  readonly counts: FilterProjection["counts"];
  readonly updates: { readonly status: "idle" | "updating" | "stopped" | "error"; readonly message?: string };
  readonly onStopUpdates?: () => void;
  readonly onRetryUpdates?: () => void;
  readonly committedBasis?: boolean;
}

const categories = [
  ["composition", "Composition"], ["polarity", "Polarity"],
  ["lipophilicity", "Lipophilicity"], ["flexibility", "Flexibility and rings"],
] as const;
const types: readonly (StructureType | "all")[] = ["all", "protein", "ligand", "complex", "solvent", "unknown"];
const sorts: readonly [EntrySort, string][] = [["name", "Name"], ["type", "Type"], ["atoms", "Atom count"], ["modified", "Modified"]];
const titleCase = (value: string) => value[0].toUpperCase() + value.slice(1);
const interval = (range: FilterRange) => [
  range.minimum ? `${range.minimum.inclusive ? "≥" : ">"} ${range.minimum.value}` : null,
  range.maximum ? `${range.maximum.inclusive ? "≤" : "<"} ${range.maximum.value}` : null,
].filter(Boolean).join("; ") || "No limits";
const focusable = (element: HTMLElement | null | undefined): element is HTMLElement =>
  !!element?.isConnected && !element.closest("[hidden]") && !element.matches(":disabled");

/** Controlled view only. Acquisition, projection and criteria lifetime belong to the App owner. */
export function EntryFilterControls(props: EntryFilterControlsProps) {
  const { criteria, registry, definitionsStatus, counts, focusScope, isCurrentScope, onTransition } = props;
  const [expanded, setExpanded] = useState(false);
  const [announcement, setAnnouncement] = useState({ text: "", sequence: 0 });
  const id = useId();
  const root = useRef<HTMLElement>(null), toggle = useRef<HTMLButtonElement>(null);
  const chooser = useRef<HTMLSelectElement>(null), editor = useRef<HTMLDivElement>(null);
  const presetChoice = useRef<HTMLSelectElement>(null), nameField = useRef<HTMLInputElement>(null);
  const updateAction = useRef<HTMLButtonElement>(null), updateStatus = useRef<HTMLSpanElement>(null);
  const scope = useRef(focusScope), summary = useRef("");
  const interaction = useRef({ keys: new Set<string>(), dragging: false, composing: false });
  const announcementFrame = useRef<number | null>(null);
  const pendingAnnouncement = useRef<{ text: string; scope: object; root: HTMLElement | null;
    isCurrentScope: () => boolean; priority: number; repeat: boolean } | null>(null);
  const previousError = useRef<{ scope: object; error: string | null | undefined } | null>(null);
  const previousUpdate = useRef<{ scope: object; status: EntryFilterControlsProps["updates"]["status"]; text: string } | null>(null);
  const fields = useRef(new Map<string, HTMLInputElement>());
  const enables = useRef(new Map<string, HTMLInputElement>());
  const activeCount = Number(normalizeNameTerms(criteria.name).length > 0) + Number(criteria.type !== "all")
    + criteria.ranges.filter(range => range.enabled).length + Number(criteria.domain !== null);
  const updateText = props.updates.message ?? ({ idle: "Updates idle", updating: "Updating properties…",
    stopped: "Update stopped", error: "Properties could not be updated" } as const)[props.updates.status];
  const countText = `${counts.matching} matching, ${counts.excluded} excluded, ${counts.pending} pending, ${counts.unavailable} unavailable. ${counts.total} entries.`;
  const announcementText = `${countText} ${updateText}`;
  useLayoutEffect(() => { scope.current = focusScope; summary.current = announcementText; }, [focusScope, announcementText]);
  useLayoutEffect(() => { interaction.current = { keys: new Set(), dragging: false, composing: false }; }, [focusScope]);
  // One animation-frame announcement, with discrete rejections taking priority over counts.
  const queueAnnouncement = useCallback((text: string, priority = 0, repeat = false) => {
    const capturedIsCurrentScope = isCurrentScope, mountedRoot = root.current;
    if (!capturedIsCurrentScope() || !mountedRoot?.isConnected) return;
    const previous = pendingAnnouncement.current;
    if (previous?.scope === focusScope && previous.root === mountedRoot && previous.isCurrentScope()
      && previous.priority > priority) return;
    pendingAnnouncement.current = { text, scope: focusScope, root: mountedRoot, isCurrentScope: capturedIsCurrentScope, priority, repeat };
    if (announcementFrame.current !== null) return;
    announcementFrame.current = requestAnimationFrame(() => {
      announcementFrame.current = null;
      const pending = pendingAnnouncement.current;
      pendingAnnouncement.current = null;
      if (!pending || pending.scope !== scope.current || root.current !== pending.root
        || !pending.root?.isConnected || !pending.isCurrentScope()) return;
      setAnnouncement(current => !pending.repeat && current.text === pending.text ? current
        : { text: pending.text, sequence: current.sequence + 1 });
    });
  }, [focusScope, isCurrentScope]);
  const editing = () => interaction.current.dragging || interaction.current.composing || interaction.current.keys.size > 0;
  useEffect(() => {
    const activity = interaction.current;
    if (!activity.dragging && !activity.composing && !activity.keys.size) queueAnnouncement(announcementText);
  }, [announcementText, queueAnnouncement]);
  useEffect(() => {
    const previous = previousError.current;
    previousError.current = { scope: focusScope, error: props.transitionError };
    if (props.transitionError && (!previous || previous.scope !== focusScope || previous.error !== props.transitionError)) {
      queueAnnouncement(props.transitionError, 2);
    }
  }, [props.transitionError, focusScope, queueAnnouncement]);
  useEffect(() => {
    const previous = previousUpdate.current;
    previousUpdate.current = { scope: focusScope, status: props.updates.status, text: updateText };
    if (props.updates.status !== "updating" && (!previous || previous.scope !== focusScope
      || previous.status !== props.updates.status || previous.text !== updateText)) queueAnnouncement(summary.current, 1);
  }, [props.updates.status, updateText, focusScope, queueAnnouncement]);
  useEffect(() => {
    const capturedScope = focusScope, capturedIsCurrentScope = isCurrentScope, mountedRoot = root.current;
    const finishPointer = () => {
      if (!capturedIsCurrentScope() || scope.current !== capturedScope || root.current !== mountedRoot
        || !mountedRoot?.isConnected || !interaction.current.dragging) return;
      interaction.current.dragging = false;
      queueAnnouncement(summary.current);
    };
    window.addEventListener("pointerup", finishPointer);
    window.addEventListener("pointercancel", finishPointer);
    return () => { window.removeEventListener("pointerup", finishPointer); window.removeEventListener("pointercancel", finishPointer); };
  }, [queueAnnouncement, focusScope, isCurrentScope]);
  useEffect(() => () => {
    if (announcementFrame.current !== null) cancelAnimationFrame(announcementFrame.current);
    announcementFrame.current = null; pendingAnnouncement.current = null;
  }, []);
  const announceSettled = () => { if (!editing()) queueAnnouncement(summary.current); };
  const performAction: EntryFilterControlsProps["onTransition"] = update => {
    const result = onTransition(update);
    if (result && !result.ok && result.error) queueAnnouncement(result.error, 2, true);
    return result;
  };
  const deferFocus = (target: () => HTMLElement | null | undefined, stillOwned: () => boolean) => {
    const mountedRoot = root.current, capturedScope = focusScope, capturedIsCurrentScope = isCurrentScope;
    if (!capturedIsCurrentScope() || !mountedRoot?.isConnected) return;
    requestAnimationFrame(() => {
      if (root.current !== mountedRoot || !mountedRoot.isConnected || scope.current !== capturedScope
        || !capturedIsCurrentScope() || !stillOwned()) return;
      const element = target();
      if (focusable(element) && mountedRoot.contains(element) && capturedIsCurrentScope() && stillOwned()) element.focus();
    });
  };
  const fallbackFocus = () => [presetChoice.current, chooser.current, nameField.current, toggle.current].find(focusable);
  const descriptors = registry?.descriptors ?? [];
  const available = descriptors.filter(definition => !criteria.ranges.some(range => range.descriptorId === definition.id));
  const browsed = registry?.profiles.find(profile => profile.id === criteria.browsedProfileId);
  const profileName = (profileId: string) => registry?.profiles.find(profile => profile.id === profileId)?.name ?? profileId;
  const removeRow = (descriptorId: string) => {
    const control = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focused = control?.closest("[data-filter-property]")?.getAttribute("data-filter-property") === descriptorId;
    const index = criteria.ranges.findIndex(range => range.descriptorId === descriptorId);
    const result = onTransition(latest => removeFilterRange(latest, descriptorId));
    if (focused && control && result?.ok) {
      const adjacent = result.state.ranges[Math.min(index, result.state.ranges.length - 1)]?.descriptorId;
      deferFocus(() => [adjacent ? enables.current.get(adjacent) : null, chooser.current, fallbackFocus()].find(focusable),
        () => document.activeElement === control || (!control.isConnected && document.activeElement === document.body));
    }
  };
  return <section ref={root} className="entry-filters" aria-label="Entry filters"
    onKeyDownCapture={event => {
      if (!(event.target instanceof HTMLInputElement) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key.length === 1 || ["Backspace", "Delete", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) {
        interaction.current.keys.add(event.key);
      }
    }}
    onKeyUpCapture={event => { interaction.current.keys.delete(event.key); announceSettled(); }}
    onPointerDownCapture={event => { if (event.target instanceof HTMLInputElement && event.target.type === "range") interaction.current.dragging = true; }}
    onCompositionStartCapture={() => { interaction.current.composing = true; }}
    onCompositionEndCapture={() => { interaction.current.composing = false; announceSettled(); }}
    onBlurCapture={() => { interaction.current.keys.clear(); interaction.current.composing = false; announceSettled(); }}>
    <div className="entry-filters-quick">
      <label className="entry-filters-search"><Search size={14} aria-hidden="true" />
        <span className="entry-filters-sr">Search entry names</span>
        <input type="search" value={criteria.name} placeholder="Search names…" aria-describedby={`${id}-name-help`}
          onChange={event => { const raw = event.target.value; onTransition(latest => setFilterName(latest, raw)); }} />
      </label>
      <button ref={toggle} type="button" className="entry-filters-toggle" aria-expanded={expanded} aria-controls={`${id}-editor`}
        onClick={() => {
          if (expanded && editor.current?.contains(document.activeElement)) toggle.current?.focus();
          setExpanded(value => !value);
        }}><SlidersHorizontal size={14} aria-hidden="true" /><span>Filters {activeCount}</span>
        <ChevronDown size={13} aria-hidden="true" className={expanded ? "entry-filters-chevron-open" : ""} /></button>
    </div>
    <p id={`${id}-name-help`} className="entry-filters-help">Current names; commas match any term.</p>
    <div className="entry-filters-scope">
      <label>Type<select value={criteria.type} onChange={event => {
        const type = event.target.value as FilterCriteria["type"]; onTransition(latest => Object.freeze({ ...latest, type }));
      }}>{types.map(type => <option key={type} value={type}>{titleCase(type)}</option>)}</select></label>
      <label>Sort<select value={criteria.sort} onChange={event => {
        const sort = event.target.value as EntrySort; onTransition(latest => Object.freeze({ ...latest, sort }));
      }}>{sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    </div>
    <div id={`${id}-editor`} ref={editor} className="entry-filters-editor" hidden={!expanded}>
      <label className="entry-filters-name">Name<input ref={nameField} type="text" value={criteria.name} aria-describedby={`${id}-name-help`}
        onChange={event => { const raw = event.target.value; onTransition(latest => setFilterName(latest, raw)); }} /></label>
      <div className="entry-filters-preset">
        <label>Preset<select ref={presetChoice} value={criteria.browsedProfileId ?? ""} disabled={!registry || definitionsStatus !== "ready"}
          onChange={event => { const profileId = event.target.value || null;
            if (registry) onTransition(latest => browseFilterPreset(latest, profileId, registry));
          }}><option value="">Choose a preset…</option>{registry?.profiles.map(profile =>
            <option key={profile.id} value={profile.id} disabled={profile.availability !== "available"}>{profile.name}{profile.availability !== "available" ? " — unavailable" : ""}</option>)}</select></label>
        {browsed ? <details className="entry-filters-preview"><summary>Preview {browsed.name}</summary>
          <p>{browsed.description}</p>
          <ul>{browsed.default_filter_ranges.map(range => {
            const definition = descriptors.find(item => item.id === range.descriptor_id);
            return <li key={range.descriptor_id}>{definition?.name ?? range.descriptor_id}: {interval({ descriptorId: range.descriptor_id, enabled: true, ...range })}
              {definition?.unit ? ` ${definition.unit}` : ""}</li>;
          })}</ul>
          <p>{browsed.source_domain === "no_formally_charged_atoms" ? "Requires no formally charged atoms" : "Requires qualified representation"}</p>
          <p>Preview only. Apply preset to replace property filters.</p>
        </details> : null}
        <div className="entry-filters-actions">
          <button type="button" disabled={!registry || !browsed || definitionsStatus !== "ready"} aria-describedby={props.transitionError ? `${id}-action-error` : undefined}
            onClick={() => { if (registry) performAction(latest => applyFilterPreset(latest, registry)); }}>Apply preset</button>
          <button type="button" disabled={!registry || !criteria.resetPreset || definitionsStatus !== "ready"}
            aria-describedby={props.transitionError ? `${id}-action-error` : undefined}
            onClick={() => { if (registry) performAction(latest => resetFilterPreset(latest, registry)); }}>
            <RotateCcw size={13} aria-hidden="true" />{criteria.resetPreset ? `Reset to ${profileName(criteria.resetPreset.profileId)}` : "Reset preset"}</button>
        </div>
        <p className="entry-filters-help">{criteria.appliedProfileId ? `Applied: ${profileName(criteria.appliedProfileId)}` : "Custom ranges"}</p>
      </div>
      {criteria.domain ? <div className="entry-filters-domain">
        <strong>{criteria.domain.condition === "no_formally_charged_atoms" ? "Requires no formally charged atoms" : "Requires qualified representation"}</strong>
        <button type="button" title="Remove preset eligibility condition" onClick={event => {
          const removed = event.currentTarget, ownedFocus = document.activeElement === removed;
          const result = performAction(removeFilterDomain);
          if (ownedFocus && result?.ok && result.state.domain === null) deferFocus(fallbackFocus,
            () => document.activeElement === document.body || document.activeElement === removed);
        }}>
          <X size={13} aria-hidden="true" />Remove preset eligibility condition</button>
        <details><summary>Eligibility help</summary><p>Keeps numeric ranges. Required source and property qualification still applies.</p></details>
      </div> : null}
      <div className="entry-filters-properties">{criteria.ranges.map(range => {
        const definition = descriptors.find(item => item.id === range.descriptorId);
        return <RangeControls key={range.descriptorId} range={range} draft={criteria.drafts[range.descriptorId]}
          definition={definition} onTransition={onTransition} onAction={performAction} onRemove={() => removeRow(range.descriptorId)}
          onFocusedControlRemoval={(target, removed) => deferFocus(target,
            () => document.activeElement === document.body || document.activeElement === removed)}
          inputRef={element => { if (element) fields.current.set(range.descriptorId, element); else fields.current.delete(range.descriptorId); }}
          enableRef={element => { if (element) enables.current.set(range.descriptorId, element); else enables.current.delete(range.descriptorId); }}
          onSlideEnd={announceSettled} />;
      })}</div>
      <label className="entry-filters-add">Add property<select ref={chooser} value="" disabled={!registry || !available.length || definitionsStatus !== "ready"}
        onChange={event => {
          const descriptorId = event.target.value, control = event.currentTarget, ownedFocus = document.activeElement === control;
          if (!registry || !descriptorId) return;
          const result = onTransition(latest => addFilterRange(latest, descriptorId, registry));
          if (result?.ok && ownedFocus) deferFocus(() => fields.current.get(descriptorId),
            () => document.activeElement === control || (!focusable(control) && document.activeElement === document.body));
        }}><option value="">{available.length ? "Choose a property…" : "No additional properties"}</option>
        {categories.map(([category, label]) => <optgroup key={category} label={label}>{available.filter(item => item.category === category)
          .sort((left, right) => left.order - right.order).map(item => <option key={item.id} value={item.id}>{item.name}{item.unit ? ` (${item.unit})` : ""}</option>)}</optgroup>)}
      </select></label>
      <div className="entry-filters-actions entry-filters-clear">
        <button type="button" onClick={event => {
          const control = event.currentTarget, ownedFocus = document.activeElement === control;
          const result = onTransition(clearPropertyCriteria);
          if (result?.ok && ownedFocus) deferFocus(() => focusable(chooser.current) ? chooser.current : fallbackFocus(),
            () => document.activeElement === control || (!control.isConnected && document.activeElement === document.body));
        }}>Clear property filters</button>
        <button type="button" onClick={event => {
          const control = event.currentTarget, ownedFocus = document.activeElement === control;
          const result = onTransition(clearNameAndPropertyCriteria);
          if (result?.ok && ownedFocus) deferFocus(() => focusable(chooser.current) ? chooser.current : fallbackFocus(),
            () => document.activeElement === control || (!control.isConnected && document.activeElement === document.body));
        }}>Clear search and property filters</button>
      </div>
      {criteria.type !== "all" ? <p className="entry-filters-help">Type remains {titleCase(criteria.type)} when clearing filters.</p> : null}
    </div>
    <div className="entry-filters-summary" aria-label={`Filter results: ${counts.total} entries`}>
      {definitionsStatus === "loading" ? <p className="entry-filters-help">Loading filter definitions…</p> : null}
      {definitionsStatus === "error" ? <div className="entry-filters-definition-error">
        <p>Filter definitions could not be loaded.{props.definitionsError ? ` ${props.definitionsError}` : ""}</p>
        {props.onRetryDefinitions ? <button type="button" onClick={props.onRetryDefinitions}>Retry filter definitions</button> : null}
      </div> : null}
      {props.transitionError ? <p id={`${id}-action-error`} className="entry-filters-definition-error">{props.transitionError}</p> : null}
      <dl>{([ ["matching", "Matching"], ["excluded", "Excluded"], ["pending", "Pending"], ["unavailable", "Unavailable"] ] as const)
        .map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{counts[key]}</dd></div>)}</dl>
      <div className="entry-filters-update"><span ref={updateStatus} tabIndex={-1}>{updateText}</span>
        {props.updates.status === "updating" && props.onStopUpdates ? <UpdateAction key="stop" buttonRef={updateAction}
          onFocusedRemoval={removed => deferFocus(() => updateAction.current ?? updateStatus.current,
            () => document.activeElement === document.body || document.activeElement === removed)} onAction={props.onStopUpdates} kind="stop" /> : null}
        {(props.updates.status === "stopped" || props.updates.status === "error") && props.onRetryUpdates ? <UpdateAction key="retry" buttonRef={updateAction}
          onFocusedRemoval={removed => deferFocus(() => updateAction.current ?? updateStatus.current,
            () => document.activeElement === document.body || document.activeElement === removed)} onAction={props.onRetryUpdates} kind="retry" /> : null}
      </div>
      {props.committedBasis ? <p className="entry-filters-help">Filters use committed structures during preview.</p> : null}
    </div>
    <span className="entry-filters-sr" role="status" aria-live="polite" aria-atomic="true"><span key={announcement.sequence}>{announcement.text}</span></span>
  </section>;
}

function UpdateAction({ buttonRef, onFocusedRemoval, onAction, kind }: {
  buttonRef: { current: HTMLButtonElement | null }; onFocusedRemoval: (removed: HTMLButtonElement) => void; onAction: () => void; kind: "stop" | "retry";
}) {
  const node = useRef<HTMLButtonElement>(null), removal = useRef(onFocusedRemoval);
  useLayoutEffect(() => { removal.current = onFocusedRemoval; });
  // This component's layout cleanup precedes removal of its own host button.
  // Capture actual focus here, while it still exists, rather than guessing after removal.
  useLayoutEffect(() => () => {
    if (node.current && document.activeElement === node.current) removal.current(node.current);
  }, []);
  return <button type="button" ref={element => { node.current = element; buttonRef.current = element; }} onClick={onAction}>
    {kind === "stop" ? <Square size={12} aria-hidden="true" /> : <RotateCcw size={12} aria-hidden="true" />}
    {kind === "stop" ? "Stop updates" : "Retry updates"}
  </button>;
}

function RangeOperator({ name, label, minimum, inclusive, available, feedbackId, onChange, onFocusedRemoval }: {
  name: string; label: string; minimum: boolean; inclusive: boolean; available: boolean; feedbackId: string;
  onChange: (inclusive: boolean) => void; onFocusedRemoval: (removed: HTMLSelectElement) => void;
}) {
  const node = useRef<HTMLSelectElement>(null), removal = useRef(onFocusedRemoval);
  useLayoutEffect(() => { removal.current = onFocusedRemoval; });
  // The availability key replaces this operator before its focused host is removed.
  useLayoutEffect(() => () => {
    if (node.current && document.activeElement === node.current) removal.current(node.current);
  }, []);
  return <select ref={node} aria-label={`${name} ${label} operator`} disabled={!available} aria-describedby={feedbackId}
    value={inclusive ? "inclusive" : "strict"} onChange={event => { if (available) onChange(event.target.value === "inclusive"); }}>
    <option value="inclusive">{minimum ? "≥" : "≤"}</option><option value="strict">{minimum ? ">" : "<"}</option>
  </select>;
}

function RangeReset({ name, available, feedbackId, onAction, onFocusedRemoval }: {
  name: string; available: boolean; feedbackId: string; onAction: () => void; onFocusedRemoval: (removed: HTMLButtonElement) => void;
}) {
  const node = useRef<HTMLButtonElement>(null), removal = useRef(onFocusedRemoval);
  useLayoutEffect(() => { removal.current = onFocusedRemoval; });
  useLayoutEffect(() => () => {
    if (node.current && document.activeElement === node.current) removal.current(node.current);
  }, []);
  return <IconButton ref={node} label={`Reset ${name}`} disabled={!available} aria-describedby={feedbackId}
    onClick={() => { if (available) onAction(); }}><RotateCcw size={13} aria-hidden="true" /></IconButton>;
}

function RangeSlider({ definition, label, minimum, bound, domain, invalid, onChange, onSlideEnd, onFocusedRemoval }: {
  definition: DescriptorDefinition; label: string; minimum: boolean; bound: ProfileFilterBound; domain: readonly [number, number];
  invalid: boolean; onChange: (raw: string) => void; onSlideEnd: () => void; onFocusedRemoval: (removed: HTMLInputElement) => void;
}) {
  const node = useRef<HTMLInputElement>(null), removal = useRef(onFocusedRemoval);
  useLayoutEffect(() => { removal.current = onFocusedRemoval; });
  useLayoutEffect(() => () => {
    if (node.current && document.activeElement === node.current) removal.current(node.current);
  }, []);
  return <label className="entry-filter-slider">{label} slider
    <input ref={node} type="range" aria-label={`${definition.name} ${label} slider`} min={domain[0]} max={domain[1]} step="any"
      value={bound.value} disabled={invalid} aria-valuetext={`${bound.inclusive ? minimum ? "At least" : "At most" : minimum ? "Greater than" : "Less than"} ${bound.value}${definition.unit ? ` ${definition.unit}` : ""}`}
      onChange={event => onChange(event.target.value)} onPointerUp={onSlideEnd} onKeyUp={onSlideEnd} />
  </label>;
}

function RangeEnable({ name, enabled, disabled, feedbackId, enableRef, onChange, onFocusedRemoval }: {
  name: string; enabled: boolean; disabled: boolean; feedbackId: string;
  enableRef: (element: HTMLInputElement | null) => void; onChange: (enabled: boolean) => void;
  onFocusedRemoval: (removed: HTMLInputElement) => void;
}) {
  const node = useRef<HTMLInputElement>(null), removal = useRef(onFocusedRemoval);
  useLayoutEffect(() => { removal.current = onFocusedRemoval; });
  // Keyed availability changes capture focused Enable before its host becomes unavailable.
  useLayoutEffect(() => () => {
    if (node.current && document.activeElement === node.current) removal.current(node.current);
  }, []);
  return <label className="entry-filter-enable"><input ref={element => { node.current = element; enableRef(element); }}
    type="checkbox" checked={enabled} disabled={disabled} aria-describedby={feedbackId}
    onChange={event => { if (!disabled) onChange(event.target.checked); }} />Enable {name}</label>;
}

function RangeControls({ range, draft, definition, onTransition, onAction, onRemove, inputRef, enableRef, onSlideEnd, onFocusedControlRemoval }: {
  range: FilterRange; draft: RangeDraft; definition: DescriptorDefinition | undefined;
  onTransition: EntryFilterControlsProps["onTransition"]; onRemove: () => void;
  onAction: EntryFilterControlsProps["onTransition"];
  inputRef: (element: HTMLInputElement | null) => void; enableRef: (element: HTMLInputElement | null) => void;
  onSlideEnd: () => void;
  onFocusedControlRemoval: (target: () => HTMLElement | null | undefined, removed: HTMLElement) => void;
}) {
  const id = useId(), name = definition?.name ?? range.descriptorId;
  const numericFields = useRef(new Map<"minimum" | "maximum", HTMLInputElement>());
  const domain = definition ? filterPlotDomain(definition, range) : null;
  const error = draft.error;
  const feedback = `${id}-feedback${definition ? "" : ` ${id}-definition-unavailable`}`;
  return <fieldset className="entry-filter-row" data-filter-property={range.descriptorId}>
    <legend>{name}{definition?.unit ? <span className="entry-filters-unit"> ({definition.unit})</span> : null}</legend>
    {!definition ? <p id={`${id}-definition-unavailable`} className="entry-filter-definition-unavailable">
      Property definition unavailable. Bounds are read-only until filter definitions return. Applied limits are retained.
    </p> : null}
    <div className="entry-filter-row-heading">
      <RangeEnable key={!definition && !range.enabled ? "unavailable" : "available"} name={name} enabled={range.enabled}
        disabled={!definition && !range.enabled} feedbackId={feedback} enableRef={enableRef}
        onFocusedRemoval={removed => onFocusedControlRemoval(() => numericFields.current.get("minimum"), removed)}
        onChange={enabled => {
          if (!definition && enabled) return;
          onAction(latest => setRangeEnabled(latest, range.descriptorId, enabled));
        }} />
      <div className="entry-filters-actions">
        <RangeReset key={definition ? "available" : "unavailable"} name={name} available={!!definition} feedbackId={feedback}
          onFocusedRemoval={removed => onFocusedControlRemoval(() => numericFields.current.get("minimum"), removed)}
          onAction={() => onAction(latest => resetFilterRange(latest, range.descriptorId))} />
        <IconButton label={`Remove ${name}`} onClick={onRemove}><X size={13} aria-hidden="true" /></IconButton>
      </div>
    </div>
    <div className="entry-filter-bounds">{(["minimum", "maximum"] as const).map((side, index) => {
      const minimum = side === "minimum", label = minimum ? "Min" : "Max";
      const inclusive = minimum ? "minimumInclusive" : "maximumInclusive";
      const applied = range[side];
      return <div className="entry-filter-bound" key={side}>
        <label htmlFor={`${id}-${side}`}>{label}{definition?.unit ? ` (${definition.unit})` : ""}</label>
        <div className="entry-filter-number">
          <RangeOperator key={definition ? "available" : "unavailable"} name={name} label={label} minimum={minimum}
            inclusive={draft[inclusive]} available={!!definition} feedbackId={feedback}
            onFocusedRemoval={removed => onFocusedControlRemoval(() => numericFields.current.get(side), removed)}
            onChange={value => {
              onTransition(latest => editRangeDraft(latest, range.descriptorId, { [inclusive]: value }));
            }} />
          <input id={`${id}-${side}`} ref={element => {
            if (element) numericFields.current.set(side, element); else numericFields.current.delete(side);
            if (index === 0) inputRef(element);
          }} type="text" inputMode="decimal" readOnly={!definition}
            aria-label={`${name} ${label}${definition?.unit ? ` (${definition.unit})` : ""}`} value={draft[side]}
            aria-invalid={!!error} aria-describedby={feedback}
            onChange={event => { if (!definition) return; const raw = event.target.value; onTransition(latest => editRangeDraft(latest, range.descriptorId, { [side]: raw })); }} />
        </div>
        {applied && domain && definition ? <RangeSlider definition={definition} label={label} minimum={minimum} bound={applied} domain={domain} invalid={!!error}
          onChange={raw => onTransition(latest => editRangeDraft(latest, range.descriptorId, { [side]: raw }))}
          onFocusedRemoval={removed => onFocusedControlRemoval(() => numericFields.current.get(side), removed)} onSlideEnd={onSlideEnd} />
          : <span className="entry-filters-help entry-filter-no-bound">{applied ? `${label} slider unavailable — property definition unavailable.` : `No ${side}`}</span>}
      </div>;
    })}</div>
    <p id={`${id}-feedback`} className={error ? "entry-filter-feedback entry-filter-invalid" : "entry-filter-feedback"}>
      {error ? <>Not applied: {error}{range.enabled ? ` Last valid range remains applied: ${interval(range)}${definition?.unit ? ` ${definition.unit}` : ""}.` : " Range is disabled."}</>
        : !range.minimum && !range.maximum ? "Set a limit to enable." : range.enabled ? `Applied: ${interval(range)}` : "Disabled — enable to apply this range."}
    </p>
    {definition ? <details className="entry-filter-help"><summary>About {name}</summary><p>{definition.description}</p></details> : null}
  </fieldset>;
}
