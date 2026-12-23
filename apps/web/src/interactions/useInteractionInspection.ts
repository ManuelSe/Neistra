import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { AtomReference, Project, Selection, StructureProjection } from "../api/types";
import { workspaceEntries } from "../structures/workspace";
import { useInteractionStore } from "../store/interactions";
import type { MolecularViewer, ViewerStructure } from "../viewer/MolecularViewer";
import type { ViewerVisibilitySource } from "../viewer/componentVisibility";
import { filterInteractions, interactionVisibleAtomIds } from "./filter";
import type { InteractionCategoryView, InteractionContactDetails, InteractionPanelProps, InteractionStatusView } from "./panelModel";
import { createInteractionPresentationContext, groupInteractionWarnings, interactionMetrics, interactionParticipants, interactionRecordKey } from "./presentation";
import { defaultInteractionAppearance, interactionHasDisplayGeometry } from "./styles";
import { bindingSiteDistances, bindingSiteEnvironment, BindingSiteWorkLimitError, captureSelectionTarget, filterTargetInteractions,
  resolveBindingSiteTarget, validateSelectionTarget, DEFAULT_BINDING_SITE_RADIUS, type InteractionTarget } from "./target";
import { INTERACTION_KINDS, type InteractionChoices, type InteractionDisplayState } from "./types";
import { interactionKey, useInteractions } from "./useInteractions";

const ALL: InteractionTarget = { kind: "all" };
const DEFAULT_CHOICES: InteractionChoices = { types: [], intra: false, inter: true };
const DEFAULT_APPEARANCE = defaultInteractionAppearance();

export interface InteractionNativeState { viewer: MolecularViewer; state: InteractionDisplayState }
export interface InteractionRenderFailure { viewer: MolecularViewer; displayKey: string; message: string }
interface InspectionInput {
  project: Project;
  selection: Selection;
  inspectedEntryId: string | null;
  projections: ReadonlyMap<string, StructureProjection>;
  structures: ViewerStructure[];
  isolation: AtomReference[] | null;
  paused: boolean;
  busy: boolean;
  viewerReady: boolean;
  viewReady: boolean;
  viewError?: string | null;
  retryView?: () => void;
  viewer: RefObject<MolecularViewer | undefined>;
  native: InteractionNativeState | null;
  renderFailure: InteractionRenderFailure | null;
  onSelect: (atoms: AtomReference[]) => void;
}

/** Application-owned intent and evidence; the native receipt owns installed counts. */
export function useInteractionInspection(input: InspectionInput) {
  const { project, selection, inspectedEntryId, projections, structures, isolation, busy, viewerReady, viewReady, viewError, retryView, viewer, native, renderFailure, onSelect } = input;
  const queryClient = useQueryClient();
  const state = useInteractionStore();
  const own = state.projectId === project.id;
  const choices = own ? state.choices : DEFAULT_CHOICES;
  const { inter, intra } = choices;
  const show = own ? state.show : true;
  const mode = own ? state.targetMode : "all";
  const appearance = own ? state.appearance : DEFAULT_APPEARANCE;
  const radius = own ? state.bindingRadius : DEFAULT_BINDING_SITE_RADIUS;
  const included = useMemo(() => workspaceEntries(project.entries), [project.entries]);
  const moving = included.some(entry => !!entry.trajectory);
  const paused = moving || input.paused;
  const bindingEntryId = inspectedEntryId ?? state.bindingInspectedEntryId;
  useLayoutEffect(() => {
    const current = useInteractionStore.getState();
    if (current.projectId !== project.id) return;
    current.retireExcluded(new Set(project.entries.filter(entry => !entry.visible).map(entry => entry.id)));
  }, [project.id, project.entries, own]);
  // Navigation clears its entry on removal. A binding-site visit must keep
  // explaining that retired explicit choice until the user inspects another entry.
  useLayoutEffect(() => {
    const current = useInteractionStore.getState();
    if (mode !== "binding-site" || current.projectId !== project.id) return;
    if (inspectedEntryId && included.some(entry => entry.id === inspectedEntryId)) current.rememberBindingEntry(inspectedEntryId);
  }, [inspectedEntryId, included, mode, project.id]);
  const binding = useMemo(() => mode === "binding-site" ? resolveBindingSiteTarget(project.entries, projections, bindingEntryId) : null,
    [mode, project.entries, projections, bindingEntryId]);
  const selectionResolution = useMemo(() => mode === "selection" ? validateSelectionTarget(state.selectionTarget, project.entries) : null,
    [mode, state.selectionTarget, project.entries]);
  const target = mode === "all" ? ALL : mode === "selection" ? state.selectionTarget : binding?.target ?? null;
  const targetReady = mode === "all" || (mode === "selection" ? selectionResolution?.ready === true : binding?.status === "ready");
  const targetMessage = mode === "selection" && state.selectionExcluded
    ? "A captured entry was excluded. Update from an included selection."
    : binding?.message ?? selectionResolution?.message ?? null;
  const environment = useMemo(() => binding?.target && viewReady
    ? bindingSiteDistances(binding.target.heavyPoints, bindingSiteEnvironment(included, projections)) : null,
    [binding, viewReady, included, projections]);
  const targetScopeReady = targetReady && (mode !== "binding-site" || environment !== null);
  const targetKey = useMemo(() => JSON.stringify(target?.kind === "binding-site"
    ? [mode, target.entryId, target.artifactId, target.instanceId, target.atoms, radius]
    : [mode, target?.kind === "selection" ? target.atoms : null]), [mode, target, radius]);
  const inputs = included.filter(entry => entry.current_artifact_id)
    .map(entry => ({ entry_id: entry.id, artifact_id: entry.current_artifact_id! }));
  const analysis = useInteractions(project.id, inputs, paused, targetReady);
  const result = moving ? null : analysis.result;
  const [displayRetry, setDisplayRetry] = useState(0);
  const currentArtifacts = useMemo(() => JSON.stringify(included.map(entry => [entry.id, entry.current_artifact_id])), [included]);

  // Only current participants can contribute to contact details.
  const { records, filterFailure } = useMemo(() => {
    if (!result || !targetScopeReady || !target) return { records: [], filterFailure: null };
    const resultArtifacts = new Map(result.inputs.map(source => [source.entry_id, source.artifact_id]));
    const entries = new Map(included.map(entry => [entry.id, entry]));
    const current = result.records.filter(record => (record.scope === "inter" ? inter : intra)
      && record.participants.every(group => group.every(ref => {
        const entry = entries.get(ref.structure_id);
        return entry?.visible && resultArtifacts.get(ref.structure_id) === entry.current_artifact_id;
      })));
    try {
      return { records: filterTargetInteractions(current, target, environment ? { radius, distance: environment } : undefined), filterFailure: null };
    } catch (error) {
      if (!(error instanceof BindingSiteWorkLimitError)) throw error;
      return { records: [], filterFailure: error.message };
    }
  }, [result, targetScopeReady, included, inter, intra, target, environment, radius]);
  const scopedReady = targetScopeReady && !filterFailure;
  const resultIdentity = result && scopedReady ? JSON.stringify([interactionKey(project.id, result.inputs), currentArtifacts, targetKey]) : null;
  // Query containers and renderer wrappers can change during camera/receipt
  // updates. Retain only immutable visibility inputs, never old pocket/projection
  // resources, and compare every field the typed filter is allowed to consume.
  const visibilitySnapshot = useRef<readonly ViewerVisibilitySource[]>([]);
  if (visibilitySnapshot.current.length !== structures.length || structures.some((source, index) => {
    const previous = visibilitySnapshot.current[index];
    return !previous || source.entryId !== previous.entryId || source.normalized !== previous.normalized
      || source.hierarchy !== previous.hierarchy || source.settings !== previous.settings;
  })) visibilitySnapshot.current = structures.map(({ entryId, normalized, hierarchy, settings }) => ({ entryId, normalized, hierarchy, settings }));
  const visibilitySources = visibilitySnapshot.current;
  const hiddenBindingTarget = useMemo(() => {
    if (target?.kind !== "binding-site" || !viewReady) return false;
    const source = visibilitySources.find(structure => structure.entryId === target.entryId);
    if (!source) return false;
    const ids = interactionVisibleAtomIds(source, isolation);
    return target.atoms.every(atom => !ids.has(atom.atom_id));
  }, [target, viewReady, visibilitySources, isolation]);
  const displayRecords = useMemo(() => result && viewReady && !viewError && !paused && show
    ? filterInteractions(records, choices, visibilitySources, isolation) : [],
  [result, viewReady, viewError, paused, show, records, choices, visibilitySources, isolation]);
  const displayInputsKey = useMemo(() => JSON.stringify([project.id, resultIdentity, targetKey, choices, appearance, show, paused, viewReady, displayRetry, displayRecords]),
    [project.id, resultIdentity, targetKey, choices, appearance, show, paused, viewReady, displayRetry, displayRecords]);
  // Returning to a previous configuration requires a new installation receipt.
  const displayVisit = useRef({ inputs: displayInputsKey, generation: 0 });
  if (displayVisit.current.inputs !== displayInputsKey) {
    displayVisit.current = { inputs: displayInputsKey, generation: displayVisit.current.generation + 1 };
  }
  const displayKey = `${displayVisit.current.generation}:${displayInputsKey}`;
  const receipt = native && native.viewer === viewer.current && native.state.displayKey === displayKey ? native.state : null;
  const installed = !!result && scopedReady && receipt?.status === "ready" && viewerReady && viewReady && !viewError && !paused;
  const shownKeys = useMemo(() => new Set(installed ? receipt.installedRecordKeys : []), [installed, receipt]);
  const entries = useMemo(() => new Map(included.map(entry => [entry.id, entry])), [included]);
  const validAtomIds = useMemo(() => new Map(included.map(entry => [entry.id, new Set(entry.atom_ids)])), [included]);
  const analyzedArtifacts = useMemo(() => new Map(result?.inputs.map(source => [source.entry_id, source.artifact_id])), [result]);
  const keyedRecords = useMemo(() => records.map(record => [interactionRecordKey(record), record] as const), [records]);
  const recordMap = useMemo(() => new Map(keyedRecords.filter(([, record]) => choices.types.includes(record.kind))), [keyedRecords, choices.types]);
  const context = useMemo(() => createInteractionPresentationContext(included, projections), [included, projections]);
  const contacts = useMemo(() => [...recordMap].map(([key, record]) => {
    const metric = interactionMetrics(record)[0];
    return { key, kind: record.kind, summary: context.summarize(record),
      primaryMetric: metric ? `${metric.label}: ${metric.value.toFixed(2)} ${metric.unit}` : "Geometry unavailable" };
  }), [recordMap, context]);
  const warningGroups = useMemo(() => groupInteractionWarnings((result?.warnings ?? []).filter(warning => {
    const entry = entries.get(warning.entry_id);
    return entry?.visible && entry.current_artifact_id === analyzedArtifacts.get(warning.entry_id);
  })), [result, entries, analyzedArtifacts]);
  const actionUnavailable = moving ? "Exclude trajectories to inspect static interactions." : paused ? "Finish the coordinate preview before inspecting current contacts."
    : busy ? "Finish the current project change before selecting interaction atoms." : null;

  const contactVisit = useRef({ resultIdentity, recordMap });
  if (contactVisit.current.resultIdentity !== resultIdentity || contactVisit.current.recordMap !== recordMap) {
    contactVisit.current = { resultIdentity, recordMap };
  }
  const visit = contactVisit.current;
  const currentActions = useRef({ actionUnavailable, displayKey, installed, shownKeys });
  currentActions.current = { actionUnavailable, displayKey, installed, shownKeys };
  const ownsProject = () => useInteractionStore.getState().projectId === project.id;
  const ownsContactVisit = () => ownsProject() && useInteractionStore.getState().excludedEntries === state.excludedEntries && contactVisit.current === visit;
  const currentResult = () => ownsProject() && useInteractionStore.getState().cache?.result === result;
  const knownCurrentAtoms = (atoms: AtomReference[]) => atoms.length > 0 && atoms.every(ref =>
    entries.get(ref.structure_id)?.current_artifact_id === analyzedArtifacts.get(ref.structure_id)
      && validAtomIds.get(ref.structure_id)?.has(ref.atom_id));
  const currentAtoms = (atoms: AtomReference[]) => {
    if (!currentResult() || !result) return false;
    const currentProject = queryClient.getQueryData<Project>(["project", project.id]) ?? project;
    const artifacts = new Map(result.inputs.map(source => [source.entry_id, source.artifact_id]));
    const currentEntries = new Map(currentProject.entries.filter(entry => entry.visible).map(entry => [entry.id, entry]));
    const ids = new Map([...new Set(atoms.map(ref => ref.structure_id))].map(id => [id, new Set(currentEntries.get(id)?.atom_ids)]));
    return atoms.length > 0 && atoms.every(ref => {
      const entry = currentEntries.get(ref.structure_id);
      return entry && entry.current_artifact_id === artifacts.get(ref.structure_id)
        && ids.get(ref.structure_id)?.has(ref.atom_id);
    });
  };
  const inspectedKey = own && state.inspectedResultKey === resultIdentity && state.inspectedKey && recordMap.has(state.inspectedKey) ? state.inspectedKey : null;
  const inspectedRecord = inspectedKey ? recordMap.get(inspectedKey) : undefined;
  const rendererError = receipt?.status === "error" ? receipt.error ?? "Interaction rendering failed."
    : renderFailure && renderFailure.viewer === viewer.current && renderFailure.displayKey === displayKey ? renderFailure.message : null;
  const inspected: InteractionContactDetails | null = inspectedRecord && inspectedKey ? {
    key: inspectedKey, participants: context.describe(inspectedRecord), metrics: interactionMetrics(inspectedRecord), scope: inspectedRecord.scope,
    focusUnavailable: actionUnavailable ?? (!show ? "Show interactions before focusing a displayed contact." : rendererError ? "Interaction display is unavailable. Resolve the display error before focusing." : !installed ? "Wait for current interaction rendering." : !interactionHasDisplayGeometry(inspectedRecord) ? "This contact has coincident interaction endpoints; no marker can be drawn. Select its atoms to inspect the site." : shownKeys.has(inspectedKey) ? null
      : displayRecords.includes(inspectedRecord) ? "No marker was installed for this contact. Select its atoms to inspect the site."
      : "This contact's participants are hidden. Reveal them before focusing."),
    selectUnavailable: actionUnavailable ?? (!knownCurrentAtoms(interactionParticipants(inspectedRecord)) ? "These interaction atoms are no longer current." : null),
  } : null;
  useEffect(() => {
    if (own && state.inspectedKey && (state.inspectedResultKey !== resultIdentity || !recordMap.has(state.inspectedKey))) state.setInspectedKey(null);
  }, [own, state, resultIdentity, recordMap]);

  const counts = useMemo(() => {
    const counts = Object.fromEntries(INTERACTION_KINDS.map(kind => [kind, 0]));
    for (const record of records) counts[record.kind]++;
    return counts;
  }, [records]);
  const coverageForCurrentInputs = result?.inputs.length === inputs.length;
  const categories = Object.fromEntries(INTERACTION_KINDS.map(kind => [kind, {
    detected: result && scopedReady ? counts[kind] : null,
    shown: installed ? receipt.countsByKind[kind] : null,
    coverage: coverageForCurrentInputs ? result?.coverage[kind]?.status ?? null : null,
  }])) as Record<(typeof INTERACTION_KINDS)[number], InteractionCategoryView>;
  const partial = scopedReady && !!result && choices.types.some(kind => result.coverage[kind].status !== "complete");
  const allUnavailable = coverageForCurrentInputs && choices.types.length > 0
    && choices.types.every(kind => result?.coverage[kind].status === "unavailable");
  let status: InteractionStatusView;
  if (!show) status = { phase: "hidden", message: "Hidden · choices retained", partial };
  else if (!choices.types.length) status = { phase: "off", message: "Choose an interaction type", partial: false };
  else if (!choices.inter && !choices.intra) status = { phase: "off", message: "Choose Inter or Intra", partial };
  else if (moving) status = { phase: "paused", message: "Exclude trajectories for static interactions. Use Measurements for displayed contacts.", partial };
  else if (paused) status = { phase: "paused", message: "Paused during preview", partial };
  else if (viewError) status = { phase: "error", message: viewError, partial };
  else if (!targetReady) status = { phase: "target", message: targetMessage ?? "Update the interaction target.", partial };
  else if (!inputs.length) status = { phase: "target", message: "No visible inputs", partial };
  else if (analysis.error) status = { phase: "error", message: analysis.error, partial };
  else if (filterFailure) status = { phase: "error", message: filterFailure, partial };
  else if (!result) status = { phase: "loading", message: analysis.loading ? "Analyzing…" : "Waiting for analysis…", partial };
  else if (!viewReady) status = { phase: "rendering", message: "Waiting for current structures…", partial };
  else if (rendererError) status = { phase: "error", message: rendererError, partial };
  else if (!installed) status = { phase: "rendering", message: "Rendering…", partial };
  else {
    const shown = INTERACTION_KINDS.reduce((total, kind) => total + receipt.countsByKind[kind], 0);
    const detected = recordMap.size;
    let message = `${shown} shown · ${detected} detected`;
    if (allUnavailable) {
      message = choices.types.includes("clash") ? "Analysis unavailable" : "Chemistry unavailable";
      if (warningGroups.length) message += " · review warnings";
    } else {
      if (!detected) message = (partial ? "No contacts detected in assessed sites" : "No contacts detected for enabled types and scopes") + ` · ${message}`;
      if (partial) message += " · partial input coverage";
    }
    if (hiddenBindingTarget) message += " · designated ligand hidden. Reveal it in Components or clear isolation.";
    else if (detected > shown) {
      if (displayRecords.length < detected) message += " · participants hidden";
      if (displayRecords.length > shown) message += displayRecords.some(record => !interactionHasDisplayGeometry(record))
        ? " · coincident endpoints" : " · some markers unavailable";
    }
    status = { phase: "ready", message, partial };
  }

  const capturedSelection = useMemo(() => captureSelectionTarget(selection.atoms), [selection.atoms]);
  const selectionValid = useMemo(() => validateSelectionTarget(capturedSelection, project.entries).ready, [capturedSelection, project.entries]);
  const liveKey = useMemo(() => JSON.stringify(capturedSelection?.atoms ?? []), [capturedSelection]);
  const capturedKey = useMemo(() => JSON.stringify(state.selectionTarget?.atoms ?? []), [state.selectionTarget]);
  const selectionCount = state.selectionTarget?.atoms.length ?? 0;
  const targetLabel = mode === "all" ? "All visible" : mode === "binding-site" ? binding?.label ?? "No binding site"
    : selectionCount ? `${selectionCount} captured atom${selectionCount === 1 ? "" : "s"}` : "No captured selection";
  const captureCurrentSelection = () => {
    if (!ownsContactVisit() || !capturedSelection || currentActions.current.actionUnavailable) return false;
    const currentProject = queryClient.getQueryData<Project>(["project", project.id]) ?? project;
    if (!validateSelectionTarget(capturedSelection, currentProject.entries).ready) return false;
    state.captureTarget(capturedSelection);
    return true;
  };
  const panel: Omit<InteractionPanelProps, "open" | "onOpenChange" | "restoreFocus"> = {
    collapsed: own && state.collapsed, onCollapsedChange: value => { if (ownsProject()) state.setCollapsed(value); },
    show, onShowChange: value => { if (ownsProject()) state.setShow(value); }, choices,
    onToggleType: kind => { if (ownsProject()) state.toggleType(kind); },
    onToggleScope: scope => { if (ownsProject()) state.toggleScope(scope); },
    target: { mode, label: targetLabel, message: status.phase === "target" && status.message === targetMessage ? null : targetMessage, radius,
      canCaptureSelection: selectionValid && !actionUnavailable,
      captureUnavailable: actionUnavailable ?? (!selectionValid ? "Select current atoms to capture an interaction target." : null),
      selectionChanged: Boolean(state.selectionTarget && liveKey !== capturedKey),
      needsUpdate: state.selectionExcluded || Boolean(state.selectionTarget && selectionResolution && !selectionResolution.ready) },
    onTargetModeChange: next => {
      if (!ownsProject() || useInteractionStore.getState().targetMode === next) return;
      if (next === "selection" && captureCurrentSelection()) return;
      state.setTargetMode(next, next === "binding-site" && included.some(entry => entry.id === inspectedEntryId) ? inspectedEntryId : null);
    },
    onBindingRadiusChange: value => {
      if (ownsProject() && useInteractionStore.getState().targetMode === "binding-site") state.setBindingRadius(value);
    },
    onCaptureSelection: () => { if (useInteractionStore.getState().targetMode === "selection") captureCurrentSelection(); },
    categories, status, contacts, resultIdentity, inspectedKey, inspected,
    onInspectContact: key => { if (ownsContactVisit() && (key === null || recordMap.has(key))) state.setInspectedKey(key, resultIdentity ?? undefined); },
    warnings: warningGroups.map(group => ({ key: group.key, code: group.code, entryLabel: entries.get(group.entryId)?.name ?? group.entryId,
      message: group.message, knownAtomCount: group.atomIds.length, occurrences: group.occurrences,
      selectUnavailable: actionUnavailable ?? (!group.atomIds.length ? "No exact affected atom identities are available." : !knownCurrentAtoms(group.atomIds.map(atom_id => ({ structure_id: group.entryId, atom_id }))) ? "These warning sites are no longer current." : null) })),
    onFocusContact: key => {
      const record = recordMap.get(key);
      const current = currentActions.current;
      if (ownsContactVisit() && !current.actionUnavailable && current.displayKey === displayKey && show && current.installed
        && current.shownKeys.has(key) && record && interactionHasDisplayGeometry(record) && currentAtoms(interactionParticipants(record))) {
        viewer.current?.focusAtoms(interactionParticipants(record));
      }
    },
    onSelectContact: key => {
      const record = recordMap.get(key);
      if (ownsContactVisit() && !currentActions.current.actionUnavailable && record && currentAtoms(interactionParticipants(record))) {
        onSelect(interactionParticipants(record));
      }
    },
    onSelectWarning: key => {
      const group = warningGroups.find(value => value.key === key);
      const atoms = group?.atomIds.map(atom_id => ({ structure_id: group.entryId, atom_id })) ?? [];
      if (ownsContactVisit() && !currentActions.current.actionUnavailable && currentAtoms(atoms)) onSelect(atoms);
    },
    appearance, onAppearanceChange: (kind, patch) => { if (ownsProject()) state.changeAppearance(kind, patch); },
    onResetAppearance: kind => { if (ownsProject()) state.resetAppearance(kind); },
    onRetry: status.phase !== "error" ? undefined : viewError ? retryView : filterFailure ? undefined
      : analysis.error ? analysis.retry : rendererError ? () => setDisplayRetry(value => value + 1) : undefined,
    retryLabel: viewError ? "Retry structures" : analysis.error ? "Retry interaction analysis" : "Retry interaction display",
  };
  return { panel, displayKey, displayRecords, appearance, configured: choices.types.length > 0, show,
    launcherDescription: `${show && choices.types.length ? "Interactions enabled" : "Interactions hidden"} · ${status.message}` };
}
