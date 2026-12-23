import { usePresentedFrames, basisLabel } from "../trajectory/presented";
import { workspaceEntries } from "../structures/workspace";
import { useQueries, useQueryClient, type Query } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type RefObject } from "react";
import type { AtomReference, Measurement, Project, StructureProjection } from "../api/types";
import type { MeasurementSession } from "../measurements/session";
import { measurementCoordinates, measurementValue } from "../measurements/geometry";
import { inspectMeasurementDraft } from "../selection/inspection";
import { canonicalSelection } from "../selection/selection";
import { useNavigationStore } from "../store/navigation";
import { useWorkspaceStore } from "../store/workspace";
import { isCompleteProjection, structureQueryKey, structureQueryOptions } from "../structures/query";
import type { MolecularViewer, ViewerMeasurementTarget } from "../viewer/MolecularViewer";
import { MeasurementTool } from "./MeasurementTool";
import { MeasurementContacts } from "./MeasurementContacts";
import { ViewerInspection } from "./ViewerInspection";

function measurementStructureOptions(projectId: string, entryId: string, artifactId: string | null | undefined) {
  const options = structureQueryOptions(projectId, entryId, artifactId);
  return { ...options, staleTime: (source: Query<StructureProjection, Error, StructureProjection, ReturnType<typeof structureQueryKey>>) => {
    if (source.state.status === "error") return 0;
    const lifetime = options.staleTime;
    return typeof lifetime === "function" ? lifetime(source) : lifetime ?? 0;
  } };
}

type InspectionProps = ComponentProps<typeof ViewerInspection>;
export interface ViewerMeasurementsProps {
  session: MeasurementSession;
  project: Project;
  inspection: InspectionProps;
  sceneAvailable: boolean;
  canvasHost?: RefObject<HTMLDivElement | null>;
  busy: boolean;
  onUpdate: (measurement: Measurement, name: string, visible: boolean) => Promise<void>;
  onDelete: (measurement: Measurement) => Promise<void>;
  onSelect: (references: AtomReference[]) => void;
  onReturnFocus: () => void;
  onShowSelectionTools?: (launcher: HTMLButtonElement) => void;
}

/** Local draft renders never rebuild the enclosing molecular scene. */
export function ViewerMeasurements({ session, project, inspection, sceneAvailable, canvasHost, busy, onUpdate, onDelete, onSelect, onReturnFocus, onShowSelectionTools }: ViewerMeasurementsProps) {
  const draft = useSyncExternalStore(session.subscribe, session.snapshot);
  const scope = draft.session;
  const display = usePresentedFrames(project.id, project.entries, draft.open);
  const workspaceVisit = useWorkspaceStore(state => state.projectVisit);
  const closeFocus = useRef<{ session: number; workspaceVisit: typeof workspaceVisit } | null>(null);
  const canvasPress = useRef<{
    host: HTMLDivElement; viewer: MolecularViewer; session: number; workspaceVisit: typeof workspaceVisit; retainedToolFocus: Element | null;
  } | null>(null);
  const query = useQueryClient();
  const [expandedState, updateExpanded] = useState<{ session: number; id: string | null }>({ session: draft.session, id: null });
  const [contactsState, updateContacts] = useState({ session: draft.session, open: false });
  const contactScope = useRef<AbortController | null>(null);
  const [chooserState, updateChooser] = useState<{ session: number; id: string | null }>({ session: draft.session, id: null });
  const expandedId = expandedState.session === draft.session ? expandedState.id : null;
  const contactsOpen = contactsState.session === draft.session && contactsState.open;
  const chooserEntry = chooserState.session === draft.session ? chooserState.id : null;
  const setExpandedId = (id: string | null) => { if (session.ownsSession(scope)) updateExpanded({ session: scope, id }); };
  const setContactsOpen = (open: boolean) => {
    if (!session.ownsSession(scope)) return;
    contactScope.current?.abort();
    contactScope.current = open ? new AbortController() : null;
    updateContacts({ session: draft.session, open });
  };
  const scopedExpanded = draft.open ? project.measurements.find(item => item.id === expandedId) : undefined;
  const eligible = useMemo(() => workspaceEntries(project.entries), [project.entries]);
  const entries = useMemo(() => new Map(eligible.map(entry => [entry.id, entry])), [eligible]);
  const draftIds = draft.open ? [...new Set([
    ...draft.slots.flatMap((ref, index) => ref && !(chooserEntry && index === draft.activeSlot) ? [ref.structure_id] : []),
    ...(chooserEntry ? [chooserEntry] : []),
  ])].slice(0, 4) : [];
  const expandedIds = scopedExpanded ? [...new Set(scopedExpanded.atom_references.map(ref => ref.structure_id))].slice(0, 4) : [];
  const draftEntries = draftIds.flatMap(id => { const entry = entries.get(id); return entry?.current_artifact_id ? [entry] : []; });
  const expandedEntries = expandedIds.flatMap(id => { const entry = entries.get(id); return entry?.current_artifact_id ? [entry] : []; });
  // The pinned query observer retains removed trailing entries. Fixed disabled
  // unique slots release the actual source observers on shrink and close.
  const draftQueries = useQueries({ queries: Array.from({ length: 4 }, (_, slot) => {
    const entry = draftEntries[slot];
    return entry ? measurementStructureOptions(project.id, entry.id, entry.current_artifact_id)
      : measurementStructureOptions(project.id, "", `measurement-draft-unused-${slot}`);
  }) });
  const expandedQueries = useQueries({ queries: Array.from({ length: 4 }, (_, slot) => {
    const entry = expandedEntries[slot];
    return entry ? measurementStructureOptions(project.id, entry.id, entry.current_artifact_id)
      : measurementStructureOptions(project.id, "", `measurement-expanded-unused-${slot}`);
  }) });
  const structures = new Map(inspection.structures);
  for (const [sources, queries] of [[draftEntries, draftQueries], [expandedEntries, expandedQueries]] as const) {
    sources.forEach((entry, index) => {
      const result = queries[index];
      if (!result.isError && !result.isPlaceholderData && isCompleteProjection(result.data, entry.id, entry.current_artifact_id)) structures.set(entry.id, result.data.structure);
      else structures.delete(entry.id);
    });
  }
  // The temporarily unobserved correction source may still be a current immutable cache hit.
  for (const ref of draft.slots) {
    if (!ref || structures.has(ref.structure_id)) continue;
    const entry = entries.get(ref.structure_id);
    const cached = query.getQueryState<StructureProjection>(structureQueryKey(project.id, ref.structure_id, entry?.current_artifact_id));
    if (cached?.status === "success" && isCompleteProjection(cached.data, ref.structure_id, entry?.current_artifact_id)) structures.set(ref.structure_id, cached.data.structure);
  }
  const basisStructures = new Map(structures);
  draft.slots.forEach((ref, index) => { if (ref && entries.get(ref.structure_id)?.current_artifact_id !== draft.artifacts[index]) basisStructures.delete(ref.structure_id); });
  const basis = draft.open && draft.acquiring ? { kind: draft.kind, slots: draft.slots, structures: basisStructures } : undefined;
  const markerInputs = useRef({ basis, basisStructures });
  markerInputs.current = { basis, basisStructures };
  const geometry = inspectMeasurementDraft(draft.kind, draft.slots, basisStructures, inspection.paused, display);
  const value = geometry.status === "ready" ? geometry.value ?? null : null;
  const latest = useRef({ inspection, project, sceneAvailable });
  latest.current = { inspection, project, sceneAvailable };
  const leaseOwner = useRef<object | null>(null);
  const viewer = inspection.viewer;
  useEffect(() => { if (!draft.open || !draft.acquiring) canvasPress.current = null; }, [draft.open, draft.acquiring]);

  useEffect(() => {
    if (!draft.open || !draft.acquiring || inspection.paused || !sceneAvailable || !viewer) return;
    if (!viewer.acquireAtomPickLease) { session.cancelAcquisition("Choose targets by name; this viewer does not support atom acquisition."); return; }
    const owner = {}; leaseOwner.current = owner;
    const current = () => leaseOwner.current === owner && latest.current.inspection.viewer === viewer
      && !latest.current.inspection.paused && latest.current.sceneAvailable
      && useWorkspaceStore.getState().projectVisit === workspaceVisit
      && session.ownsAcquisition(draft.session, draft.generation);
    const release = viewer.acquireAtomPickLease({ owner, isCurrent: current,
      onPick: event => {
        if (!current()) return;
        const now = latest.current;
        const entry = now.project.entries.find(entry => entry.visible && entry.id === event.reference.structure_id);
        const source = now.inspection.sources.find(source => source.entryId === event.reference.structure_id);
        if (!entry?.visible || entry.current_artifact_id !== event.source.artifactId || source?.normalized !== event.source.normalized
          || source.settings !== event.source.settings) return;
        const sourceQuery = query.getQueryState<StructureProjection>(structureQueryKey(now.project.id, entry.id, entry.current_artifact_id));
        if (sourceQuery?.status !== "success" || !isCompleteProjection(sourceQuery.data, entry.id, entry.current_artifact_id)
          || sourceQuery.data.structure !== event.source.normalized
          || measurementCoordinates([event.reference], new Map([[entry.id, event.source.normalized]])).status !== "ready") return;
        session.choose(event.reference, entry.current_artifact_id);
      },
      onRetire: reason => {
        if (leaseOwner.current !== owner) return;
        leaseOwner.current = null;
        // Responsive renderer retirement releases its lease without discarding
        // the application-owned acquisition intent for the replacement renderer.
        if (reason === "disposed" || useWorkspaceStore.getState().projectVisit !== workspaceVisit) return;
        const state = session.snapshot();
        if (state.open && state.acquiring
          && state.session === draft.session && state.generation === draft.generation) session.cancelAcquisition(
          reason === "source" ? "Atom picking stopped after the structure changed."
            : reason === "preview" ? "Measurements are paused during preview."
              : "Atom picking stopped. Choose a target to continue.");
      },
    });
    const host = canvasHost?.current;
    const document = host?.ownerDocument;
    const view = document?.defaultView;
    const isCanvas = (target: EventTarget | null) => target instanceof Element && target.matches("canvas") && host?.contains(target);
    const collapsedSelection = '[data-workspace-tool="selection"][data-state="open"][data-selection-tools-collapsed]';
    const pointerDown = (event: PointerEvent) => {
      canvasPress.current = null;
      if (!host || !event.isTrusted || !current() || !isCanvas(event.target)) return;
      // The renderer consumes touchstart and the browser can retain a collapsed tool's focus.
      const focused = document?.activeElement;
      const retainedToolFocus = event.pointerType === "touch" && focused?.closest(collapsedSelection) ? focused : null;
      canvasPress.current = { host, viewer, session: draft.session, workspaceVisit, retainedToolFocus };
    };
    const focusIn = (event: FocusEvent) => {
      if (event.target !== document?.body && !isCanvas(event.target)) canvasPress.current = null;
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") { canvasPress.current = null; return; }
      if (!host || !document || canvasHost?.current !== host || !current()
        || event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229
        || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.target !== document.activeElement) return;
      const press = canvasPress.current;
      const retainedTouchFocus = event.target === press?.retainedToolFocus
        && event.target instanceof Element && event.target.closest(collapsedSelection);
      const currentCanvasPress = (event.target === document.body || retainedTouchFocus) && press?.host === host
        && press.viewer === viewer && press.workspaceVisit === workspaceVisit && press.session === draft.session;
      if ((!isCanvas(event.target) && !currentCanvasPress) || host.parentElement?.querySelector("[data-movement-canvas]")
        || document.querySelector(':is([role="dialog"], [role="alertdialog"]):not([aria-modal="false"]):not([aria-hidden="true"])')) return;
      // Capture before Radix sends Escape to the most recently opened layer.
      event.preventDefault();
      event.stopPropagation();
      canvasPress.current = null;
      session.cancelAcquisition();
    };
    view?.addEventListener("pointerdown", pointerDown, true);
    view?.addEventListener("focusin", focusIn, true);
    view?.addEventListener("keydown", keyDown, true);
    return () => {
      view?.removeEventListener("pointerdown", pointerDown, true);
      view?.removeEventListener("focusin", focusIn, true);
      view?.removeEventListener("keydown", keyDown, true);
      if (leaseOwner.current === owner) leaseOwner.current = null;
      release();
    };
  }, [session, viewer, draft.open, draft.acquiring, draft.session, draft.generation, inspection.paused, sceneAvailable, query, canvasHost, workspaceVisit]);

  useEffect(() => {
    const { basis, basisStructures } = markerInputs.current;
    const targets: ViewerMeasurementTarget[] = [];
    if (basis && !inspection.paused && sceneAvailable) draft.slots.forEach((reference, index) => {
      if (!reference) return;
      const source = inspection.sources.find(source => source.entryId === reference.structure_id);
      if (source && source.artifactId === draft.artifacts[index] && source.normalized === basisStructures.get(reference.structure_id)
        && measurementCoordinates([reference], basisStructures).status === "ready") targets.push({ reference, index: index + 1, source });
    });
    void viewer?.setMeasurementTargets?.(targets).catch(() => { session.notify("Measurement targets could not be displayed.", draft.session); });
  }, [viewer, draft.slots, draft.artifacts, draft.session, draft.open, draft.acquiring, inspection.paused, inspection.sources, sceneAvailable, session]);
  useEffect(() => () => { void viewer?.setMeasurementTargets?.([]).catch(() => undefined); }, [viewer]);

  const drawable = useMemo(() => {
    const visible = new Set(inspection.sources.map(source => source.entryId));
    return new Set(sceneAvailable && !inspection.paused ? viewer?.getRenderedAtomReferences()
      .filter(ref => visible.has(ref.structure_id)).map(ref => JSON.stringify([ref.structure_id, ref.atom_id])) : []);
  }, [viewer, sceneAvailable, inspection.paused, inspection.sources]);
  const canFocus = (measurement: Measurement) => !inspection.paused && measurementValue(measurement.kind, measurement.atom_references, structures, display) !== null
    && measurement.atom_references.every(ref => drawable.has(JSON.stringify([ref.structure_id, ref.atom_id])));
  let expandedInspection = scopedExpanded
    ? inspectMeasurementDraft(scopedExpanded.kind, scopedExpanded.atom_references, structures, inspection.paused, display) : null;
  if (scopedExpanded && expandedInspection?.status !== "ready" && !inspection.paused) {
    const missingEntries = scopedExpanded.atom_references.some(ref => !entries.has(ref.structure_id));
    const missingArtifact = scopedExpanded.atom_references.some(ref => !entries.get(ref.structure_id)?.current_artifact_id);
    const missingSources = [...new Set(scopedExpanded.atom_references.filter(ref => !structures.has(ref.structure_id)).map(ref => ref.structure_id))];
    const states = missingSources.map(id => query.getQueryState<StructureProjection>(structureQueryKey(project.id, id, entries.get(id)?.current_artifact_id)));
    const excluded = scopedExpanded.atom_references.some(ref => project.entries.some(entry => entry.id === ref.structure_id && !entry.visible));
    const reason = excluded ? "Include all target entries to inspect this measurement."
      : missingEntries ? "A target structure is no longer available."
      : missingArtifact ? "A target structure has no current atom information."
        : states.some(state => state?.fetchStatus === "fetching" || state?.status === "pending") ? "Loading current target atom information…"
          : states.some(state => state?.status === "error") ? "Target atom information could not be loaded. Close and reopen this record to retry."
            : missingSources.length ? "Current target atom information is unavailable." : null;
    if (reason) expandedInspection = { status: "unavailable", kind: scopedExpanded.kind,
      targets: scopedExpanded.atom_references.map(reference => ({ ...reference })), reason };
  }
  const savedValues = new Map(project.measurements.map(measurement => [measurement.id, inspection.paused ? null : measurementValue(measurement.kind, measurement.atom_references, structures, display)]));
  if (scopedExpanded && expandedInspection) savedValues.set(scopedExpanded.id,
    expandedInspection.status === "ready" ? expandedInspection.value ?? null : null);
  const chooserChanged = useCallback((id: string | null) => { if (session.ownsSession(scope)) updateChooser({ session: scope, id }); }, [scope, session]);
  const preferredEntryId = useNavigationStore(state => state.projectId === project.id ? state.inspectedEntryId : null);
  const load = async (id: string) => {
    const context = latest.current.project;
    const entry = context.entries.find(entry => entry.visible && entry.id === id);
    if (!session.ownsSession(scope) || !entry?.current_artifact_id) throw new Error("This entry has no current molecular artifact.");
    await query.fetchQuery(measurementStructureOptions(context.id, id, entry.current_artifact_id));
    if (!session.ownsSession(scope) || latest.current.project.entries.find(item => item.visible && item.id === id)?.current_artifact_id !== entry.current_artifact_id) throw new Error("The target changed. Choose its current atoms.");
  };
  return <>
    <ViewerInspection {...inspection} structures={structures} measurementBasis={basis} />
    <MeasurementTool coordinateBasis={refs => basisLabel(display, refs)} draft={draft} entries={eligible} structures={structures} selection={inspection.selection} inspectionOrder={inspection.order}
      paused={inspection.paused} busy={busy} value={value} unavailableReason={geometry.reason ?? null}
      onClose={() => {
        if (!session.ownsSession(scope) || useWorkspaceStore.getState().projectVisit !== workspaceVisit) return;
        closeFocus.current = { session: scope, workspaceVisit };
        session.close();
      }}
      onCancelAcquisition={() => { if (session.ownsSession(scope)) session.cancelAcquisition(); }}
      onKind={kind => { if (session.ownsSession(scope)) session.setKind(kind); }} onActiveSlot={index => { if (session.ownsSession(scope)) session.activate(index); }}
      onRemove={index => { if (session.ownsSession(scope)) session.remove(index); }} onChooseTarget={ref => {
        if (!session.ownsSession(scope)) return false;
        const accepted = session.choose(ref);
        if (!accepted) session.notify("Choose a different current atom.", scope);
        return accepted;
      }} onUseSelection={refs => { if (session.ownsSession(scope)) session.useSelection(refs); }}
      onName={name => { if (session.ownsSession(scope)) session.setName(name); }} onReset={() => { if (session.ownsSession(scope)) session.reset(); }}
      onSave={() => { if (session.ownsSession(scope)) void session.save(); }}
      onPickInViewer={() => {
        if (!session.ownsSession(scope) || !session.inspectionAvailable()) return;
        // Retire secondary actions before publishing compact presentation state.
        setContactsOpen(false); setExpandedId(null); updateChooser({ session: scope, id: null });
        session.pickInViewer();
      }}
      onReviewTargets={() => { if (session.ownsSession(scope)) session.reviewTargets(); }}
      measurements={project.measurements} savedValues={savedValues} expandedInspection={expandedInspection} expandedId={scopedExpanded?.id ?? null} onExpand={setExpandedId}
      onUpdate={(measurement, name, visible) => { if (session.ownsSession(scope)) void onUpdate(measurement, name, visible).catch(() => undefined); }}
      onDelete={measurement => { if (session.ownsSession(scope)) void onDelete(measurement).catch(() => undefined); }}
      onSelectParticipants={measurement => {
        if (!session.ownsSession(scope) || !session.inspectionAvailable()) return;
        if (!measurement.atom_references.every(ref => entries.get(ref.structure_id)?.atom_ids.includes(ref.atom_id))) {
          session.notify("Some participants are no longer available.", scope); return;
        }
        session.cancelAcquisition(); onSelect(measurement.atom_references);
      }} canFocus={canFocus}
      onFocusParticipants={measurement => {
        if (!session.ownsSession(scope) || !canFocus(measurement)) return;
        const rendered = new Set(viewer?.getRenderedAtomReferences().map(ref => JSON.stringify([ref.structure_id, ref.atom_id])));
        if (measurement.atom_references.every(ref => rendered.has(JSON.stringify([ref.structure_id, ref.atom_id])))) viewer?.focusAtoms(measurement.atom_references);
      }}
      onLoadEntry={load} onChooserEntryChange={chooserChanged} contactsOpen={draft.open && contactsOpen} onContactsOpenChange={setContactsOpen}
      onShowSelectionTools={onShowSelectionTools ? launcher => {
        if (session.ownsSession(scope) && useWorkspaceStore.getState().projectVisit === workspaceVisit) onShowSelectionTools(launcher);
      } : undefined}
      contactsContent={<MeasurementContacts key={scope} project={project} session={session} preferredEntryId={preferredEntryId} paused={inspection.paused}
        openSignal={contactScope.current?.signal}
        onSelect={references => { session.cancelAcquisition(); onSelect(canonicalSelection(references, "atom", "inspector").atoms); }} />}
      onReturnFocus={() => {
        const receipt = closeFocus.current;
        if (receipt?.session !== scope) return;
        closeFocus.current = null;
        const workspace = useWorkspaceStore.getState();
        if (workspace.projectVisit === receipt.workspaceVisit && workspace.activeProjectId === project.id
          && latest.current.project.id === project.id && session.snapshot().session === scope + 1) onReturnFocus();
      }} />
  </>;
}
