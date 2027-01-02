import { WindowFrame } from "./components/WindowFrame";
import { useAutomaticImports } from "./host/runQueries";
import type { RunDraft, RunNavigation } from "./host/InstalledSetup";
import { SequenceFitContext } from "./alignment/useSequenceFit";
import { AlignmentPreview, useAlignment } from "./alignment/workflow";
import { AlignmentContext, useAlignmentReference } from "./alignment/reference";
import { useRecordingSelections } from "./trajectory/selection";
import type { ChemistryAction } from "./components/ChemistryDetails";
import { includedEntry, workspaceEntries } from "./structures/workspace";
import { LigandIntentOwner, type LigandOwnerContext } from "./ligands/ownership";
import { completeLegacyLigands } from "./ligands/resolve";
import { LigandDesignationControls, type LigandDesignationControlsProps } from "./components/LigandDesignationControls";
import { useEntryFilters } from "./entryFilters/useEntryFilters";
import { createEntryDialogFocus, type EntryDialogFocusTicket } from "./entryFilters/entryDialogFocus";
import { LigandProperties } from "./components/LigandProperties";
import { LigandInformation } from "./components/LigandInformation";
import { InspectorPublications, inspectorQueryPublications } from "./components/inspectorPublications";
import { useDesignatedLigandContext } from "./ligands/presentation";
import { captureArtifactSource, getLigandInventoryOwner, ligandOperationSourceFailure } from "./ligands/inventoryQualification";
import { LigandPropertySession } from "./ligandProperties/session";
import { PropertyInputOwner, type PropertyOwnerContext } from "./ligandProperties/ownership";
import { PROPERTY_PREFERENCES_KEY, PROPERTY_REGISTRY_KEY, propertyInputKey } from "./ligandProperties/context";
import { useLigandProperties, usePropertySourceVerification } from "./ligandProperties/useProperties";
import { ProfileSelection } from "./ligandProfiles/context";
import { useLigandProfiles } from "./ligandProfiles/useProfiles";
import type { DescriptorRegistry, PropertyPreferences } from "./ligandProperties/types";
import { ligandApi } from "./ligands/api";
import { useLegacyLigandResolution } from "./ligands/useLegacyLigandResolution";
import { hydrogenAppearanceCommand } from "./selection/hydrogenAction";
import { selectionChannelAppearanceCommand } from "./selection/channelAppearanceAction";
import { MeasurementSession, type MeasurementPorts } from "./measurements/session";
import { measurementPreviewPaused } from "./measurements/preview";
import { createSurfaceManagerSession } from "./surfaces/surfaceManagerSession";
import { createdSurfaceIdentities } from "./surfaces/createdSurfaces";
import { seedCoordinateProjections } from "./coordinates/cache";
import { isCompleteProjection, structureQueryKey, structureQueryOptions } from "./structures/query";
import { captureProjectCommand, dispatchProjectCommand, type ProjectCommand } from "./coordinates/projectCommand";
import { usePresentation } from "./presentation/context";
import type { ResidueSelectionRequest, ViewerPick } from "./selection/gestures";
import { useMinimization } from "./minimization/useMinimization";
import { useMinimizationStore } from "./minimization/store";
import { QuickPublicationSession, type QuickPublicationAttempt } from "./minimization/publication";
import { createPublicationJournal } from "./minimization/publicationJournal";
import { manualModelEdit } from "./editing/manual";
import { NewMoleculeDialog, type NewMoleculeInput } from "./components/NewMoleculeDialog";
import type { HydrogenPolicy } from "./api/types";
import { surfacePruningWarnings } from "./selection/surfaceWarnings";
import { WorkspacePresentationController } from "./workspacePresentation/controller";
import { CameraRecovery } from "./components/CameraRecovery";
import { useEditingStore } from "./store/editing";
import { EditAttemptController, EditApplyError, editAttemptBlocksWrites, type EditReview } from "./editing/attempt";
import { createEditAttemptJournal } from "./editing/attemptJournal";
import { EditingTaskOwner, type EditingTaskTicket } from "./editing/taskOwner";
import { LegacyEditController, captureLegacyEdit, type LegacyEditPorts, type LegacyEditReservation } from "./editing/legacyEdit";
import { createLegacyEditJournal } from "./editing/legacyEditJournal";
import { assertLegacyTarget } from "./editing/qualifyLegacyTarget";
import { MoreEditingTools } from "./components/MoreEditingTools";
import { createMoreEditingDraft, editEntryName, type MoreEditingDraft } from "./components/moreEditingDraft";
import { LegacyEditStatus } from "./components/LegacyEditStatus";
import type { AdvancedEditingPresentation } from "./components/MolecularEditPanel";
import { assertSelectionTargetCurrent, type SelectionTargetCapture } from "./selection/capture";
import { wholeResidueSelection } from "./editing/residues";
import { SelectionOperationSession } from "./selection/operationSession";
import { createSelectionOperationCompute } from "./selection/computeOperation";
import { canonicalEntrySelection } from "./selection/entryOperand";
import { SelectionToolsTask } from "./components/SelectionToolsTask";
import { canUseWorkspaceToolCompanion, focusWorkspaceTool, viewerReturnTarget } from "./components/workspaceToolFocus";
import * as Tooltip from "@radix-ui/react-tooltip";
import { replaceEqualDeep, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { MutateOptions } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, History as HistoryIcon } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Panel,
  PanelGroup,
  PanelResizeHandle,
  type ImperativePanelHandle,
} from "react-resizable-panels";
import { ApiError, jobApi, projectApi, quickMinimizationApi, workspacePresentationApi } from "./api/client";
import type {
  Entry,
  AtomReference,
  CameraState,
  CoordinatePatch,
  LigandEdit,
  LigandEditResult,
  ProteinEditResult,
  Selection,
  SelectionEditAction,
  Measurement,
  ProteinEdit,
  Project,
  ProjectListItem,
  Scene,
  SelectionColorMode,
  SelectionMode,
  SelectionRepresentationStyle,
  SelectionRepresentationChannel,
  SelectionAppearanceChange,
  SelectionChannelAppearanceChange,
  HydrogenAppearanceChange,
  CapturedHydrogenTarget,
  StructureProjection,
  SurfaceCreateItem,
  SurfaceChange,
} from "./api/types";
import { LowerPanel } from "./components/LowerPanel";
import type { LowerPanelTab } from "./components/LowerPanel";
import { IconButton } from "./components/IconButton";
import { TrajectoryDialog } from "./trajectory/TrajectoryDialog";
import { ImportDialog } from "./components/ImportDialog";
import { ArchiveImportDialog } from "./components/ArchiveImportDialog";
import { Modal } from "./components/Modal";
import { ExportDialog } from "./components/ExportDialog";
import { GroupMembershipDialog, type GroupDialogRequest } from "./components/GroupMembershipDialog";
import { groupReturnFocus, type GroupScope } from "./groups/membership";
import { useGroupActionFocus } from "./groups/useGroupActionFocus";
import { useSequenceNavigationStore } from "./store/sequenceNavigation";
import { useNavigationStore } from "./store/navigation";
import { ProjectBrowser } from "./components/ProjectBrowser";
import { LigandInformationPanel } from "./components/LigandInformationPanel";
import { InspectorReadingSession } from "./components/inspectorReadingPosition";
import { containCompactPanelTab } from "./components/compactPanelKeyboard";
import { TopBar } from "./components/TopBar";
import { WorkspaceCanvas } from "./components/WorkspaceCanvas";
import { JobSubmitDialog } from "./components/JobSubmitDialog";
import { useMediaQuery } from "./hooks/useMediaQuery";
import {
  selectedEntryIds,
} from "./selection/selection";
import { useSelectionStore } from "./store/selection";
import { useWorkspaceStore } from "./store/workspace";
import { useInteractionStore } from "./store/interactions";
import { applyTheme } from "./theme";
import { useMovementSession } from "./coordinates/useMovementSession";
import { ApplicationNotice, type ApplicationNoticeValue } from "./components/ApplicationNotice";

type EntryDialog = { mode: "rename" | "delete"; entry: Entry; focus: EntryDialogFocusTicket } | null;
const minimizationExcludedNotice = "Minimization setup closed because an input was excluded. Start again with included entries.";

const mobilePanelLauncherLabels = {
  projects: "Project browser",
  information: "Ligand information",
  history: "History",
} as const;

function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : "The operation could not be completed.";
}

export default function App() {
  const [cameraPresentation] = useState(() => new WorkspacePresentationController({
    api: workspacePresentationApi,
    storage: { getItem: key => window.localStorage.getItem(key), setItem: (key, value) => window.localStorage.setItem(key, value) },
  }));
  useEffect(() => {
    cameraPresentation.start();
    const flush = () => { void cameraPresentation.flush({ keepalive: true }); };
    const visibility = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", visibility);
      cameraPresentation.stop();
    };
  }, [cameraPresentation]);
  const queryClient = useQueryClient();
  const entryDialogFocus = useMemo(() => createEntryDialogFocus({
    getWorkspaceProjectId: () => useWorkspaceStore.getState().activeProjectId,
    getCachedProject: projectId => queryClient.getQueryData<Project>(["project", projectId]),
  }), [queryClient]);
  const compact = useMediaQuery("(max-width: 840px)");
  const {
    theme,
    activeProjectId,
    projectVisit: workspaceVisit,
    horizontalLayout,
    verticalLayout,
    leftCollapsed,
    rightCollapsed,
    lowerCollapsed,
    mobilePanel,
    setTheme,
    setActiveProjectId,
    setHorizontalLayout,
    setVerticalLayout,
    setLeftCollapsed,
    setRightCollapsed,
    setLowerCollapsed,
    setMobilePanel,
  } = useWorkspaceStore();

  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [createMode, setCreateMode] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [entryDialog, setEntryDialog] = useState<EntryDialog>(null);
  const lastEntryDialogFocus = useRef<EntryDialogFocusTicket | null>(null);
  const entryDialogTicket = entryDialog?.focus ?? lastEntryDialogFocus.current;
  const closeEntryDialog = useCallback((ticket: EntryDialogFocusTicket | null) => {
    if (!ticket || !entryDialogFocus.close(ticket)) return;
    setEntryDialog(current => current?.focus === ticket ? null : current);
  }, [entryDialogFocus]);
  const [newMoleculeOpen, setNewMoleculeOpen] = useState(false);
  const importButton = useRef<HTMLButtonElement>(null);
  const [pairing, setPairing] = useState<{ projectId: string; entry?: Entry; files?: File[] }>();
  const [playerId, setPlayerId] = useState<string | null>();
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [archiveImportDialogOpen, setArchiveImportDialogOpen] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportEntry, setExportEntry] = useState<Entry | null>(null);
  const [runView, setRunView] = useState<{ project: string; id: string | null }>();
  const [runDraft, setRunDraft] = useState<{ project: string; draft: RunDraft }>();
  const [jobDialogOpen, setJobDialogOpen] = useState(false);
  const [lowerTab, setLowerTab] = useState<LowerPanelTab>("properties");
  const [entryName, setEntryName] = useState("");
  const [entryDescription, setEntryDescription] = useState("");
  const [groupDialog, setGroupDialog] = useState<GroupDialogRequest | null>(null);
  const [notice, setNotice] = useState<ApplicationNoticeValue | null>(null);
  const [editedThisSession, setEditedThisSession] = useState(false);
  const recoveryClassifiedProjects = useRef(new Set<string>());
  const [selectionOperations] = useState(() => new SelectionOperationSession({ readContext: () => {
    const workspace = useWorkspaceStore.getState(), selected = useSelectionStore.getState();
    return { activeProjectId: workspace.activeProjectId, workspaceVisit: workspace.projectVisit,
      selectionProjectId: selected.projectId, projectEpoch: selected.projectEpoch, selection: selected.selection,
      project: queryClient.getQueryData<Project>(["project", workspace.activeProjectId]) };
  } }));
  const selectionCompute = useMemo(() => createSelectionOperationCompute(queryClient), [queryClient]);
  const [selectionPresentation, setSelectionPresentation] = useState(() => {
    const workspace = useWorkspaceStore.getState();
    return { open: false, visit: { serial: 0, projectId: workspace.activeProjectId, workspaceVisit: workspace.projectVisit } };
  });
  const selectionPresentationRef = useRef(selectionPresentation);
  const selectionLauncher = useRef<HTMLElement | null>(null);
  const chemistryAction = useRef<ChemistryAction | null>(null);
  const openViewerMeasurements = useRef<((launcher: HTMLButtonElement) => void) | null>(null);
  const [moreEditing, setMoreEditing] = useState(() => ({ open: false, draft: createMoreEditingDraft() }));
  const moreEditingRef = useRef(moreEditing);
  const [editingTaskOwner] = useState(() => new EditingTaskOwner({
    readTask: () => {
      const state = moreEditingRef.current, draft = state.draft;
      return state.open ? JSON.stringify(["more", draft.category,
        draft.category === "molecule" ? draft.molecule.entryId : draft.protein.entryId]) : "basic";
    },
    onProjectTransition: () => {
      const next = { open: false, draft: createMoreEditingDraft() };
      moreEditingRef.current = next; setMoreEditing(next);
      useEditingStore.getState().setProject(useWorkspaceStore.getState().activeProjectId, true);
    },
  }));
  useLayoutEffect(() => { editingTaskOwner.activate(); return () => editingTaskOwner.deactivate(); }, [editingTaskOwner]);
  const editTicket = useSyncExternalStore(editingTaskOwner.subscribe, editingTaskOwner.snapshot);
  const editIsCurrent = useCallback(() => editingTaskOwner.isCurrent(editTicket), [editingTaskOwner, editTicket]);
  const changeMoreEditing = (open: boolean, draft = moreEditingRef.current.draft) => {
    const next = { open, draft }; moreEditingRef.current = next; setMoreEditing(next);
    editingTaskOwner.observeContext();
  };
  const [inspectorReadingSession] = useState(() => new InspectorReadingSession());
  const [selectionColorMode, setSelectionColorMode] =
    useState<SelectionColorMode>("carbon");
  const [coordinatePreview, setCoordinatePreviewState] =
    useState<CoordinatePatch | null>(null);
  const coordinatePreviewRef = useRef<CoordinatePatch | null>(null);
  const ligandOwnerPorts = useRef<(() => LigandOwnerContext) | null>(null);
  const [ligandOwner] = useState(() => new LigandIntentOwner(() => ligandOwnerPorts.current!()));
  const propertyOwnerPorts = useRef<(() => PropertyOwnerContext) | null>(null);
  const [propertyOwner] = useState(() => new PropertyInputOwner(() => propertyOwnerPorts.current!()));
  const [profileSelection] = useState(() => new ProfileSelection(queryClient));
  const [propertySession] = useState(() => new LigandPropertySession(target => propertyOwner.capture(target)));
  useEffect(() => { propertySession.activate(); return () => propertySession.deactivate(); }, [propertySession]);
  const ligandInventoryOwner = useMemo(() => getLigandInventoryOwner(queryClient), [queryClient]);
  const inspectorPublicationContext = useRef<{ projectId: string | null; entryId: string | null }>({ projectId: null, entryId: null });
  const [inspectorPublications] = useState(() => new InspectorPublications([propertySession.subscribe,
    inspectorQueryPublications(queryClient, () => inspectorPublicationContext.current),
  ]));
  const {
    selection,
    projectId: selectionProjectId,
    projectEpoch: selectionProjectEpoch,
    pickingGranularity,
    setProject: setSelectionProject,
    replace: replaceSelection,
    setPickingGranularity,
  } = useSelectionStore();
  const selectedRows = useNavigationStore(state => state.projectId === activeProjectId ? state.selectedRows : null);
  const selectionEntryIds = useMemo(() => selectedRows ?? selectedEntryIds(selection), [selection, selectedRows]);

  const leftRef = useRef<ImperativePanelHandle>(null);
  const rightRef = useRef<ImperativePanelHandle>(null);
  const lowerRef = useRef<ImperativePanelHandle>(null);
  const informationToggleRef = useRef<HTMLButtonElement>(null);
  const informationFocusRequest = useRef<{
    source: HTMLButtonElement;
    collapsed: boolean;
    visit: typeof workspaceVisit;
  } | null>(null);
  const mobilePanelRef = useRef<HTMLElement>(null);
  const mobilePanelTriggerRef = useRef<HTMLElement | null>(null);
  const mobileFocusGeneration = useRef(0);
  const renderedMovementAtoms = useRef<() => AtomReference[]>(() => []);

  const setDesktopInformationCollapsed = (collapsed: boolean) => {
    const panel = rightRef.current;
    if (!panel) return;
    const source = informationToggleRef.current;
    informationFocusRequest.current = source && source === document.activeElement
      ? { source, collapsed, visit: workspaceVisit }
      : null;
    if (collapsed) panel.collapse();
    else panel.expand();
    if (useWorkspaceStore.getState().rightCollapsed !== collapsed) informationFocusRequest.current = null;
  };

  useLayoutEffect(() => {
    const request = informationFocusRequest.current;
    informationFocusRequest.current = null;
    if (!request || compact || request.visit !== workspaceVisit || request.collapsed !== rightCollapsed) return;
    const target = informationToggleRef.current;
    const focused = document.activeElement;
    if (!target?.isConnected || target === request.source
      || (focused !== request.source && !(focused === document.body && !request.source.isConnected))) return;
    target.focus({ preventScroll: true });
  }, [compact, rightCollapsed, workspaceVisit]);

  const openMobilePanel = (panel: "projects" | "information" | "history") => {
    mobileFocusGeneration.current++;
    const active = document.activeElement;
    const label = mobilePanelLauncherLabels[panel];
    mobilePanelTriggerRef.current = active instanceof HTMLElement && active.matches("button:not(:disabled)")
      && !mobilePanelRef.current?.contains(active) ? active
      : document.querySelector<HTMLElement>(`button[aria-label="${label}"]`);
    setMobilePanel(panel);
  };

  const closeMobilePanel = () => {
    const workspace = useWorkspaceStore.getState();
    if (!mobilePanel || workspace.mobilePanel !== mobilePanel) return;
    const generation = ++mobileFocusGeneration.current, visit = workspace.projectVisit;
    const opener = mobilePanelTriggerRef.current, closingFocus = document.activeElement;
    const label = mobilePanelLauncherLabels[mobilePanel];
    setMobilePanel(null);
    requestAnimationFrame(() => {
      const current = useWorkspaceStore.getState(), focused = document.activeElement;
      const trigger = opener?.isConnected ? opener : document.querySelector<HTMLElement>(`button[aria-label="${label}"]`);
      if (generation !== mobileFocusGeneration.current || current.mobilePanel !== null || current.projectVisit !== visit
        || !trigger?.isConnected || trigger.matches(":disabled") || trigger.getAttribute("aria-disabled") === "true"
        || trigger.closest("[hidden], [inert]") || (focused !== closingFocus
          && !(focused === document.body && !closingFocus?.isConnected))) return;
      trigger.focus();
    });
  };

  useEffect(() => {
    if (!compact || !mobilePanel) return;
    const panel = mobilePanelRef.current;
    const openingFocus = document.activeElement;
    if (!panel || panel.contains(openingFocus)) return;
    let retired = false;
    const frame = requestAnimationFrame(() => {
      if (retired || !panel.isConnected || mobilePanelRef.current !== panel) return;
      const currentFocus = document.activeElement;
      if (currentFocus !== openingFocus
        && !(currentFocus === document.body && !openingFocus?.isConnected)) return;
      const firstAvailable = (selector: string) => Array.from(
        panel.querySelectorAll<HTMLElement>(selector),
      ).find(element => !element.matches(":disabled") && !element.closest("[hidden], [inert]"));
      const readingResumed = mobilePanel === "information"
        && !!panel.querySelector('.information-scroll[data-information-reading-resume="true"]');
      const preferred = mobilePanel === "information" ? readingResumed
        ? firstAvailable(".information-heading h2")
        : firstAvailable(".ligand-entry-choice select") ?? firstAvailable(".information-heading h2")
        : undefined;
      (preferred ?? firstAvailable(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
      ) ?? panel).focus({ preventScroll: readingResumed });
    });
    return () => {
      retired = true;
      cancelAnimationFrame(frame);
    };
  }, [compact, mobilePanel]);

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: projectApi.list,
    retry: false,
  });
  const projectQuery = useQuery({
    queryKey: ["project", activeProjectId],
    queryFn: ({ signal }) => projectApi.get(activeProjectId ?? "", signal),
    enabled: !!activeProjectId,
    staleTime: 0,
    retry: false,
    structuralSharing: (before: unknown, after: unknown) => {
      const current = before as Project | undefined, next = after as Project;
      if (current?.id === next.id && current.revision > next.revision) return current;
      return replaceEqualDeep(before, after);
    },
  });
  const project = projectQuery.data;
  useAutomaticImports(project);
  const activeTrajectory = playerId === undefined
    ? project?.entries.find(item => item.visible && item.trajectory)
    : includedEntry(project, playerId);
  const activeTrajectoryId = activeTrajectory?.trajectory ? activeTrajectory.id : undefined;
  useEffect(() => {
    if (playerId && project && !activeTrajectoryId) setPlayerId(null);
  }, [activeTrajectoryId, playerId, project]);
  const openTrajectoryFiles = useCallback((entry: Entry) => {
    if (!project) return;
    setMobilePanel(null);
    setPairing({ projectId: project.id, entry });
  }, [project, setMobilePanel]);
  const openTrajectory = useCallback((entry: Entry) => {
    setMobilePanel(null);
    setPlayerId(entry.id);
  }, [setMobilePanel]);
  const startPairing = (files: File[]) => {
    if (!project) return;
    setImportDialogOpen(false);
    setPairing({ projectId: project.id, files });
  };
  const measurementPorts = useRef<MeasurementPorts | null>(null);
  const [measurementSession] = useState(() => new MeasurementSession({
    context: () => measurementPorts.current!.context(),
    structures: references => measurementPorts.current!.structures(references),
    create: (capture, context) => measurementPorts.current!.create(capture, context),
  }));
  const setCoordinatePreview = useCallback((next: CoordinatePatch | null) => {
    if (next !== coordinatePreviewRef.current) ligandOwner.retire();
    coordinatePreviewRef.current = next;
    propertyOwner.observe();
    // Retire measurement owners before React can batch preview entry and Cancel.
    measurementSession.guardContext();
    setCoordinatePreviewState(next);
  }, [measurementSession, ligandOwner, propertyOwner]);
  const clearCoordinatePreview = useCallback(() => {
    setCoordinatePreview(null);
  }, [setCoordinatePreview]);
  const surfaceSession = useMemo(() => createSurfaceManagerSession(activeProjectId ?? ""), [activeProjectId]);
  const previousSurfaceSession = useRef(surfaceSession);
  useEffect(() => {
    const previous = previousSurfaceSession.current;
    previousSurfaceSession.current = surfaceSession;
    if (previous !== surfaceSession && previous.hasUnappliedDrafts()) {
      setNotice({ kind: "success", text: "Unapplied surface source changes were discarded when switching projects." });
    }
  }, [surfaceSession]);
  const presentation = usePresentation();
  useLayoutEffect(() => { presentation?.retire(); }, [presentation, activeProjectId]);
  useEffect(() => setNewMoleculeOpen(false), [project?.id]);

  useEffect(() => {
    setPairing(undefined);
    setPlayerId(undefined);
    useNavigationStore.getState().setProject(activeProjectId);
    useSequenceNavigationStore.getState().setProject(activeProjectId);
    useEditingStore.getState().setProject(activeProjectId);
    useMinimizationStore.getState().setProject(activeProjectId);
  }, [activeProjectId]);

  useEffect(() => {
    if (project) useNavigationStore.getState().reconcile(project.id, project.entries.map(entry => entry.id));
  }, [project]);
  const focusGroupAction = useGroupActionFocus(project, activeProjectId);

  useEffect(() => {
    setSelectionProject(project?.id ?? null);
    setGroupDialog(null);
  }, [project?.id, setSelectionProject]);
  useRecordingSelections(project, useCallback(() => setNotice({ kind: "error",
    text: "Could not synchronize trajectory selection. Reload the project to recover saved atom IDs." }), []));

  useLayoutEffect(() => {
    const prune = () => {
      const id = useWorkspaceStore.getState().activeProjectId;
      const current = queryClient.getQueryData<Project>(["project", id]);
      if (!current || current.id !== id) return;
      const excluded = new Set(current.entries.filter(entry => !entry.visible).map(entry => entry.id));
      if (useInteractionStore.getState().projectId === id) useInteractionStore.getState().retireExcluded(excluded);
      if (useMinimizationStore.getState().retireExcluded(current)) {
        setNotice({ kind: "error", text: minimizationExcludedNotice });
      }
      useSelectionStore.getState().reconcileAnchor(workspaceEntries(current.entries));
      editingTaskOwner.canonicalPrune(current, () => useWorkspaceStore.getState().activeProjectId === id
        && queryClient.getQueryData<Project>(["project", id]) === current);
    };
    prune();
    // Catch exclusion even if a rapid reinclusion is batched into the same render.
    return queryClient.getQueryCache().subscribe(event => {
      const key = event.query.queryKey as readonly unknown[];
      if (event.type === "updated" && event.action.type === "success"
        && key[0] === "project" && key[1] === useWorkspaceStore.getState().activeProjectId) prune();
    });
  }, [project, selection, editingTaskOwner, queryClient]);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (
      activeProjectId &&
      projectsQuery.data &&
      !projectsQuery.data.some((item) => item.id === activeProjectId)
    ) {
      setActiveProjectId(null);
    }
  }, [activeProjectId, projectsQuery.data, setActiveProjectId]);

  useEffect(() => {
    if (!project || recoveryClassifiedProjects.current.has(project.id)) return;
    recoveryClassifiedProjects.current.add(project.id);
    if (project.has_uncheckpointed_changes && !editedThisSession) {
      setNotice(current => current ?? { kind: "success", text: "Recovered locally stored changes." });
    }
  }, [editedThisSession, project]);

  const updateProjectCache = (next: Project) => {
    const previous = queryClient.getQueryData<Project>(["project", next.id]);
    if (previous && previous.revision > next.revision) return;
    seedCoordinateProjections(queryClient, previous, next);
    queryClient.setQueryData(["project", next.id], next);
    queryClient.setQueryData<ProjectListItem[]>(["projects"], (current = []) => {
      const summary: ProjectListItem = {
        id: next.id,
        name: next.name,
        description: next.description,
        revision: next.revision,
        checkpoint_revision: next.checkpoint_revision,
        has_uncheckpointed_changes: next.has_uncheckpointed_changes,
        entry_count: next.entries.length,
        created_at: next.created_at,
        modified_at: next.modified_at,
      };
      const existingIndex = current.findIndex((item) => item.id === next.id);
      if (existingIndex < 0) return [summary, ...current];
      return current.map((item, index) => (index === existingIndex ? summary : item));
    });
    void queryClient.invalidateQueries({ queryKey: ["projects"] });
  };

  const publicationPorts = useRef({
    acceptProject: (next: Project) => updateProjectCache(next),
    notice: (id: string, text: string, error: boolean, lifetime: ApplicationNoticeValue["lifetime"] = "persistent") => {
      if (id === useWorkspaceStore.getState().activeProjectId) {
        setNotice({ kind: error ? "error" : "success", text, lifetime });
      }
    },
  });
  publicationPorts.current = {
    acceptProject: next => {
      updateProjectCache(next);
      if (next.id === useWorkspaceStore.getState().activeProjectId) setEditedThisSession(true);
    },
    notice: (id, text, error, lifetime = "persistent") => {
      if (id === useWorkspaceStore.getState().activeProjectId) {
        setNotice({ kind: error ? "error" : "success", text, lifetime });
      }
    },
  };
  const [publication] = useState(() => new QuickPublicationSession({
    sendApply: attempt => quickMinimizationApi.apply(attempt.projectId, attempt.jobId,
      attempt.expectedRevision, attempt.proposalSha256),
    readProject: projectApi.get,
    readJob: jobApi.get,
    acceptProject: next => publicationPorts.current.acceptProject(next),
    notice: (id, text, error, lifetime) => publicationPorts.current.notice(id, text, error, lifetime),
  }, createPublicationJournal()));
  const publicationState = useSyncExternalStore(publication.subscribe,
    () => publication.snapshot(activeProjectId ?? ""));
  const [editAttempts] = useState(() => new EditAttemptController(createEditAttemptJournal()));
  const editAttempt = useSyncExternalStore(editAttempts.subscribe,
    () => editAttempts.snapshot(activeProjectId ?? ""));
  const legacyPorts = useRef<LegacyEditPorts | null>(null);
  const [legacyEdits] = useState(() => new LegacyEditController(createLegacyEditJournal(), {
    readContext: id => legacyPorts.current?.readContext(id) ?? null,
    isCurrent: (ticket, id) => legacyPorts.current?.isCurrent(ticket, id) ?? false,
    assertWritable: (id, reservation) => {
      if (!legacyPorts.current) throw new Error("The edit context is unavailable.");
      legacyPorts.current.assertWritable(id, reservation);
    },
    send: capture => {
      if (!legacyPorts.current) throw new Error("The edit context is unavailable.");
      return legacyPorts.current.send(capture);
    },
    acceptResult: (capture, result) => legacyPorts.current?.acceptResult(capture, result) ?? false,
    refreshContext: id => {
      if (!legacyPorts.current) throw new Error("The edit context is unavailable.");
      return legacyPorts.current.refreshContext(id);
    },
  }));
  const legacyEdit = useSyncExternalStore(legacyEdits.subscribe, () => legacyEdits.snapshot(activeProjectId ?? ""));
  const modernEditPresentation = useRef<{ ticket: EditingTaskTicket; attemptId: string | null;
    revision: number | null; artifactId: string | null; entryId: string } | null>(null);
  const editReviewContext = useRef<{ id: string; selection: Selection; epoch: number; key: string; ticket: EditingTaskTicket } | null>(null);
  const publicationBlocked = publicationState.phase !== "idle";
  const assertPublicationWritable = (id: string, reservation?: LegacyEditReservation) => {
    try { publication.assertWritable(id); editAttempts.assertWritable(id); legacyEdits.assertWritable(id, reservation); }
    catch (error) {
      if (id === useWorkspaceStore.getState().activeProjectId) {
        setNotice({ kind: "error", lifetime: "persistent", text: error instanceof Error
          ? error.message : "Reconcile quick minimization before changing this project." });
      }
      throw new ApiError(409, "quick_publication_busy", error instanceof Error
        ? error.message : "Reconcile quick minimization before changing this project.");
    }
  };
  legacyPorts.current = {
    readContext: id => {
      const current = queryClient.getQueryData<Project>(["project", id]);
      if (!current || current.id !== id) return null;
      const editing = useEditingStore.getState(), selected = useSelectionStore.getState();
      const more = moreEditingRef.current, draft = more.draft;
      return { project: current, contextKey: JSON.stringify([useWorkspaceStore.getState().activeProjectId,
        selected.projectId, selected.projectEpoch, editing.projectId, editing.open, editing.section,
        editing.targetEntryId, more.open, draft.category,
        draft.category === "molecule" ? draft.molecule.entryId : draft.protein.entryId]) };
    },
    isCurrent: (ticket, id) => {
      const current = editingTaskOwner.capture(); return current === ticket && current?.projectId === id;
    },
    assertWritable: assertPublicationWritable,
    send: capture => capture.intent.family === "ligand"
      ? projectApi.ligandEdit({ id: capture.projectId, revision: capture.expectedRevision }, capture.entryId, capture.intent.edit)
      : projectApi.proteinEdit({ id: capture.projectId, revision: capture.expectedRevision }, capture.entryId, capture.intent.edit),
    acceptResult: (capture, result) => {
      updateProjectCache(result.project);
      const winner = queryClient.getQueryData<Project>(["project", capture.projectId]);
      const resultArtifact = result.project.entries.find(entry => entry.id === capture.entryId)?.current_artifact_id;
      return winner?.revision === result.project.revision
        && winner.entries.find(entry => entry.id === capture.entryId)?.current_artifact_id === resultArtifact;
    },
    refreshContext: async id => {
      updateProjectCache(await projectApi.get(id));
      const context = legacyPorts.current?.readContext(id);
      if (!context) throw new Error("The captured project is unavailable.");
      return context;
    },
  };
  useLayoutEffect(() => {
    if (activeProjectId) void publication.attachProject(activeProjectId);
  }, [activeProjectId, publication]);

  const selectionTargetContext = () => {
    const current = useSelectionStore.getState(), active = useWorkspaceStore.getState().activeProjectId;
    return { activeProjectId: active, selectionProjectId: current.projectId, projectEpoch: current.projectEpoch,
      project: queryClient.getQueryData<Project>(["project", active]), selection: current.selection };
  };
  const [alignmentReserved, reserveAlignment] = useState(false);
  const { session: movementSession, workflow: movement } = useMovementSession({
    targetContext: selectionTargetContext,
    beforeStart: () => {
      if (alignmentReserved) throw new Error("Finish the alignment before moving a selection.");
      const reason = minimization.startReason();
      if (reason) throw new Error(reason);
      if (project) assertPublicationWritable(project.id);
      clearCoordinatePreview(); useMinimizationStore.getState().dismiss();
    },
    context: () => ({
      project: queryClient.getQueryData<Project>(["project", useWorkspaceStore.getState().activeProjectId]),
      selection: useSelectionStore.getState().selection,
    }),
    load: async (captured, ids) => new Map(await Promise.all(ids.map(async id => {
      const entry = includedEntry(captured, id);
      if (!entry?.current_artifact_id) throw new Error("A selected structure is unavailable.");
      const projection = await queryClient.fetchQuery(structureQueryOptions(captured.id, id, entry.current_artifact_id));
      return [id, projection] as const;
    }))),
    rendered: () => renderedMovementAtoms.current(),
    commit: (captured, transform) => {
      assertPublicationWritable(captured.id);
      return projectApi.transformSelection(captured, transform);
    },
    refresh: projectApi.get,
    accept: next => {
      updateProjectCache(next);
      if (next.id === useWorkspaceStore.getState().activeProjectId && next.structure_patches?.length) setEditedThisSession(true);
    },
    notice: (id, text, error, lifetime) => {
      if (id === useWorkspaceStore.getState().activeProjectId) setNotice({ kind: error ? "error" : "success", text, lifetime });
    },
  });
  const movementBlocked = ["submitting", "reconciling", "uncertain"].includes(movement.state.phase);

  useLayoutEffect(() => {
    selectionOperations.activate();
    const observeWorkspace = () => {
      const workspace = useWorkspaceStore.getState(), previous = selectionPresentationRef.current;
      if (previous.visit.projectId !== workspace.activeProjectId || previous.visit.workspaceVisit !== workspace.projectVisit) {
        const next = { open: false, visit: { serial: previous.visit.serial + 1,
          projectId: workspace.activeProjectId, workspaceVisit: workspace.projectVisit } };
        // Reserve the new presentation before retiring work whose abort listeners may reenter.
        selectionPresentationRef.current = next; setSelectionPresentation(next);
      }
      selectionOperations.observeProjectTransition(workspace.activeProjectId);
    };
    const stopWorkspace = useWorkspaceStore.subscribe(observeWorkspace);
    const stopCache = queryClient.getQueryCache().subscribe(event => {
      const key = event.query.queryKey as readonly unknown[];
      if (key[0] === "project" && key[1] === useWorkspaceStore.getState().activeProjectId) selectionOperations.observeContext();
    });
    const stopMovement = movementSession.subscribe(() => {
      if (movementSession.snapshot().phase !== "idle") selectionOperations.cancel();
    });
    observeWorkspace();
    return () => { stopWorkspace(); stopCache(); stopMovement(); selectionOperations.deactivate(); };
  }, [movementSession, queryClient, selectionOperations]);

  useEffect(() => useSelectionStore.subscribe(() => movementSession.guardContext()), [movementSession]);
  useEffect(() => useWorkspaceStore.subscribe((next, previous) => {
    if (next.activeProjectId !== previous.activeProjectId) {
      useInteractionStore.getState().setProject(next.activeProjectId);
      const phase = movementSession.snapshot().phase;
      movementSession.cancel(undefined, true);
      renderedMovementAtoms.current = () => [];
      clearCoordinatePreview();
      setNotice(phase === "active" || phase === "loading"
        ? { kind: "success", text: "Unapplied movement was discarded after changing projects." }
        : ["submitting", "reconciling", "uncertain"].includes(phase)
          ? { kind: "success", lifetime: "persistent", text: "Movement for the previous project may be pending. Reopen it to check its coordinates and history." }
          : null);
    }
  }), [movementSession, clearCoordinatePreview]);
  useEffect(() => { movementSession.guardContext(); }, [movementSession, project, selection]);
  useEffect(() => clearCoordinatePreview(), [clearCoordinatePreview, project?.id, project?.revision, selection]);

  const commandMutation = useMutation({
    mutationFn: (command: ProjectCommand) => dispatchProjectCommand(command, assertPublicationWritable),
    onMutate: (command: ProjectCommand) => {
      command.context?.assertDispatchable();
      assertPublicationWritable(command.projectId);
      if (command.projectId === useWorkspaceStore.getState().activeProjectId) {
        if (["submitting", "reconciling", "uncertain"].includes(movementSession.snapshot().phase)) throw new ApiError(409, "movement_busy", "Finish or reconcile the current movement before changing the project.");
        clearCoordinatePreview();
        const minimization = useMinimizationStore.getState();
        minimization.patch(minimization.generation, { preview: false });
        if (movementSession.snapshot().phase !== "idle") movementSession.cancel("Move selection was discarded before changing the project.");
      }
      return { projectId: command.projectId };
    },
    onSuccess: (next, command) => {
      const previous = queryClient.getQueryData<Project>(["project", next.id]);
      const superseded = previous !== undefined && previous.revision > next.revision;
      const warnings = previous && !superseded ? surfacePruningWarnings(previous, next) : [];
      const hadSetup = useMinimizationStore.getState().draft?.project.id === next.id;
      updateProjectCache(next);
      if (hadSetup && !useMinimizationStore.getState().draft) warnings.push(minimizationExcludedNotice);
      if (superseded || (command.context && !command.context.ownsFeedback())) return;
      if (useWorkspaceStore.getState().activeProjectId !== next.id) return;
      setEditedThisSession(true);
      if (command.feedback !== "quiet" || warnings.length) setNotice({ kind: "success", text: ["Change stored locally.", ...warnings].join(" "), lifetime: warnings.length ? "persistent" : "transient" });
    },
    onError: (error, command) => {
      if (error instanceof ApiError && error.code === "revision_conflict") {
        void queryClient.invalidateQueries({ queryKey: ["project", command.projectId] });
      }
      if (command.context && !command.context.ownsFeedback()) return;
      if (useWorkspaceStore.getState().activeProjectId !== command.projectId || command.feedback === "quiet") return;
      setNotice({ kind: "error", text: errorMessage(error) });
    },
  });
  type CommandOptions = MutateOptions<Project, Error, ProjectCommand, { projectId: string }>;
  const { mutate: dispatchCommand, mutateAsync: dispatchCommandAsync, isPending: projectMutationPending } = commandMutation;
  const mutateProject = useCallback((operation: () => Promise<Project>, options?: CommandOptions) => {
    if (project) dispatchCommand(captureProjectCommand(project.id, operation), options);
  }, [project, dispatchCommand]);
  const mutateProjectAsync = useCallback((operation: () => Promise<Project>, options?: CommandOptions) => project
    ? dispatchCommandAsync(captureProjectCommand(project.id, operation), options)
    : Promise.reject(new ApiError(409, "project_missing", "Open a project before editing.")), [project, dispatchCommandAsync]);
  const projectMutation = {
    ...commandMutation,
    mutate: mutateProject,
    mutateAsync: mutateProjectAsync,
  };

  const createMutation = useMutation({
    mutationFn: () => projectApi.create(newName.trim(), newDescription.trim() || null),
    onSuccess: (next) => {
      updateProjectCache(next);
      setActiveProjectId(next.id);
      setEditedThisSession(false);
      setProjectDialogOpen(false);
      setCreateMode(false);
      setNewName("");
      setNewDescription("");
      setNotice({ kind: "success", text: "Project created." });
    },
    onError: (error) => setNotice({ kind: "error", text: errorMessage(error) }),
  });

  const editingPending = useEditingStore(state => state.pending);
  const minimizationApplying = useMinimizationStore(state => state.applying);
  const editBlocked = editAttemptBlocksWrites(editAttempt);
  const otherBusy = projectMutation.isPending || createMutation.isPending || movementBlocked || editingPending || minimizationApplying || publicationBlocked || editBlocked || legacyEdit.blocked || legacyEdit.pending;
  const busy = otherBusy || alignmentReserved;
  const readBusy = alignmentReserved || projectMutation.isPending || createMutation.isPending || movementBlocked || editingPending || legacyEdit.pending || (minimizationApplying && !publicationBlocked);
  const inspectedId = useNavigationStore(state => state.projectId === activeProjectId ? state.inspectedEntryId : null);
  const ligandEntryId = includedEntry(project, inspectedId)?.id ?? null;
  const ligandEditingPreview = useEditingStore(state => !!state.placement?.result || !!state.rotationDraft);
  const ligandMinimizationPreview = useMinimizationStore(state => state.preview);
  const ligandPausedReason = alignmentReserved || coordinatePreview || ligandEditingPreview || ligandMinimizationPreview
    || movement.state.phase !== "idle" ? "Preview — values unavailable. Finish the current preview to change the ligand choice."
    : publicationBlocked || editBlocked ? "Reconcile the pending molecular change before choosing a ligand." : null;
  ligandOwnerPorts.current = () => {
    const active = useWorkspaceStore.getState().activeProjectId;
    const navigation = useNavigationStore.getState(), edit = useEditingStore.getState();
    const minimize = useMinimizationStore.getState(), move = movementSession.snapshot();
    return { activeProjectId: active, project: queryClient.getQueryData<Project>(["project", active]),
      inspectedEntryId: navigation.projectId === active ? navigation.inspectedEntryId : null,
      blocked: edit.pending || minimize.applying,
      paused: alignmentReserved || Boolean(coordinatePreviewRef.current)
        || Boolean(edit.projectId === active && (edit.placement?.result || edit.rotationDraft))
        || Boolean(minimize.projectId === active && (minimize.preview || minimize.applying))
        || Boolean(move.capture?.project.id === active && move.phase !== "idle")
        || publication.snapshot(active ?? "").phase !== "idle"
        || editAttemptBlocksWrites(editAttempts.snapshot(active ?? "")),
    };
  };
  const ligandEpoch = useSyncExternalStore(ligandOwner.subscribe, ligandOwner.snapshot);
  useLayoutEffect(() => {
    const guard = ligandOwner.observe;
    ligandOwner.activate();
    guard();
    const release = [useWorkspaceStore.subscribe(guard), useNavigationStore.subscribe(guard),
      useEditingStore.subscribe(guard), useMinimizationStore.subscribe(guard), movementSession.subscribe(guard),
      publication.subscribe(guard), editAttempts.subscribe(guard),
      queryClient.getQueryCache().subscribe(event => {
        const key = event.query.queryKey as readonly unknown[];
        if (key[0] === "project") guard();
      })];
    return () => { for (const stop of release) stop(); ligandOwner.deactivate(); };
  }, [ligandOwner, movementSession, publication, editAttempts, queryClient]);
  const ligandViewOwner = ligandOwner.capture(true);
  propertyOwnerPorts.current = () => {
    const active = useWorkspaceStore.getState().activeProjectId;
    const current = queryClient.getQueryData<Project>(["project", active]);
    const navigation = useNavigationStore.getState(), edit = useEditingStore.getState();
    const minimize = useMinimizationStore.getState(), move = movementSession.snapshot();
    const inspected = navigation.projectId === active ? navigation.inspectedEntryId : null;
    const entry = includedEntry(current, inspected);
    const registry = queryClient.getQueryState<DescriptorRegistry>(PROPERTY_REGISTRY_KEY);
    const preferences = queryClient.getQueryState<PropertyPreferences>(PROPERTY_PREFERENCES_KEY);
    return { activeProjectId: active, inspectedEntryId: entry?.id ?? null,
      sourceIdentity: active && entry ? { projectId: active, entryId: entry.id,
        currentArtifactId: entry.current_artifact_id, originalArtifactId: entry.original_artifact_id } : null,
      inputKey: propertyInputKey(active, entry, registry?.status === "success" ? registry.data : undefined,
        preferences?.status === "success" ? preferences.data : undefined,
        profileSelection.dependencies(registry?.status === "success" ? registry.data : undefined)),
      paused: alignmentReserved || Boolean(coordinatePreviewRef.current)
        || Boolean(edit.projectId === active && (edit.placement?.result || edit.rotationDraft))
        || Boolean(minimize.projectId === active && (minimize.preview || minimize.applying))
        || Boolean(move.capture?.project.id === active && move.phase !== "idle")
        || publication.snapshot(active ?? "").phase !== "idle"
        || editAttemptBlocksWrites(editAttempts.snapshot(active ?? "")),
    };
  };
  useLayoutEffect(() => {
    const guard = propertyOwner.observe;
    propertyOwner.activate(); guard();
    const release = [useWorkspaceStore.subscribe(guard), useNavigationStore.subscribe(guard),
      useEditingStore.subscribe(guard), useMinimizationStore.subscribe(guard), movementSession.subscribe(guard),
      publication.subscribe(guard), editAttempts.subscribe(guard),
      queryClient.getQueryCache().subscribe(event => {
        const key = event.query.queryKey as readonly unknown[];
        if (event.type === "updated" && key[0] === "project") guard();
      })];
    return () => { for (const stop of release) stop(); propertyOwner.deactivate(); };
  }, [propertyOwner, movementSession, publication, editAttempts, queryClient]);
  usePropertySourceVerification(ligandInventoryOwner, propertySession, propertyOwner);
  const profileState = useLigandProfiles(!!project, profileSelection, propertyOwner);
  const browserFilters = useEntryFilters({ project, inventory: ligandInventoryOwner, profiles: profileState,
    committedBasis: !!ligandPausedReason });
  const alignment = useAlignmentReference(project, workspaceVisit, browserFilters.controls.criteria.sort);
  const alignmentWorkflow = useAlignment(project, workspaceVisit, alignment, browserFilters.controls.criteria.sort, selection,
    mutateProjectAsync, editAttempts, owner => checkEdit(owner),
    () => { if (project) projectMutation.mutate(() => projectApi.undo(project)); },
    otherBusy || !!coordinatePreview || movement.state.phase !== "idle" || ligandEditingPreview || ligandMinimizationPreview, reserveAlignment);

  useLayoutEffect(() => {
    ligandOwner.observe();
    propertyOwner.observe();
  }, [alignmentReserved, ligandOwner, propertyOwner]);
  const propertyState = useLigandProperties({ project, entryId: ligandEntryId, pausedReason: ligandPausedReason,
    session: propertySession, owner: propertyOwner, profileSelection });
  const designatedContext = useDesignatedLigandContext({ project, entryId: ligandEntryId,
    pausedReason: ligandPausedReason, owner: ligandInventoryOwner,
    depiction: compact ? mobilePanel === "information" : !rightCollapsed });
  const inspectorReadingScope = JSON.stringify([activeProjectId, project?.id ?? null,
    ligandEntryId, designatedContext.entry?.current_artifact_id ?? null,
    designatedContext.entry?.ligand_designation.instance_id ?? null,
    designatedContext.entry?.ligand_designation.status ?? null]);
  useLayoutEffect(() => { inspectorReadingSession.enter(inspectorReadingScope); },
    [inspectorReadingSession, inspectorReadingScope]);
  const inspectorReadingContext = { session: inspectorReadingSession, scope: inspectorReadingScope,
    continuityKey: JSON.stringify([activeProjectId, project?.id ?? null, ligandEntryId,
      designatedContext.entry?.ligand_designation.instance_id ?? null,
      designatedContext.entry?.ligand_designation.status ?? null]),
    publications: inspectorPublications,
    isPending: () => {
      if (propertyState.pausedReason || designatedContext.pending) return true;
      if (propertyState.configurationError || propertyState.tooLarge || !propertyState.entry
        || propertyState.entry.ligand_designation.status !== "resolved") return false;
      if (!propertyState.registry || !propertyState.preferences) return true;
      const target = propertyState.target;
      return !!target && propertyState.owner.matches(target) && propertySession.view(target).status === "pending";
    } };
  inspectorPublicationContext.current = { projectId: project?.id ?? null, entryId: designatedContext.entry?.id ?? null };
  useLegacyLigandResolution({
    project, activeProjectId, priorityEntryId: ligandEntryId, openEpoch: ligandOwner.openVisit(),
    blocked: busy || !!ligandPausedReason,
    captureErrorOwner: () => ligandOwner.capture(false).ownsFeedback,
    resolve: (captured, entryIds) => {
      const owner = ligandOwner.capture(false);
      return completeLegacyLigands(captured, entryIds, {
        current: () => owner.ownsFeedback(),
        resolve: (source, ids) => {
          const projectId = source.id, revision = source.revision, requestedIds = [...ids];
          const sources = source.entries.filter(entry => requestedIds.includes(entry.id)).map(entry => captureArtifactSource(projectId, entry));
          const context = { ownsFeedback: owner.ownsFeedback,
            assertDispatchable: () => owner.assertDispatchable(source, ids) };
          context.assertDispatchable();
          return commandMutation.mutateAsync(captureProjectCommand(source.id,
            async () => {
              try { return await ligandApi.resolve(projectId, revision, requestedIds); }
              catch (error) {
                const proof = ligandOperationSourceFailure(error, sources, "resolve");
                if (proof) ligandInventoryOwner.recordSourceFailure(proof);
                throw error;
              }
            }, "quiet", context));
        },
        read: projectApi.get,
        accept: updateProjectCache,
      });
    },
    onError: (owner, error) => {
      if (owner === useWorkspaceStore.getState().activeProjectId) setNotice({ kind: "error", text: errorMessage(error) });
    },
  });
  const ligandActions: LigandDesignationControlsProps | undefined = project ? {
    project, entryId: ligandEntryId, ligandEpoch, inventoryOwner: ligandInventoryOwner, context: designatedContext,
    onInspectEntry: id => useNavigationStore.getState().inspect(project.id, id),
    onOpenChoices: () => measurementSession.cancelAcquisition("Atom picking stopped for ligand choice."),
    ownsContext: ligandViewOwner.ownsFeedback,
    pausedReason: ligandPausedReason, busy,
    onDesignate: async (entry, candidateKey, inputHash, ownsAttempt, action) => {
      const captured = project;
      const source = captureArtifactSource(captured.id, entry), revision = captured.revision;
      const context = { ownsFeedback: () => ligandViewOwner.ownsFeedback() && (!ownsAttempt || ownsAttempt()),
        assertDispatchable: () => {
          if (ownsAttempt && !ownsAttempt()) throw new ApiError(409, "ligand_context_changed", "The ligand choice was closed. Review the current choice before saving.");
          ligandViewOwner.assertDispatchable(captured, [entry.id]);
        } };
      context.assertDispatchable();
      if (busy) throw new ApiError(409, "ligand_context_changed", "Another change is being saved.");
      const next = await commandMutation.mutateAsync(captureProjectCommand(captured.id,
        async () => {
          try {
            return await ligandApi.designate(source.projectId, source.entryId, {
              expected_revision: revision, expected_artifact_id: source.currentArtifactId,
              ...action,
              ...(candidateKey ? { candidate_key: candidateKey, expected_input_hash: inputHash } : action ? {} : { clear: true }),
            });
          } catch (error) {
            const proof = ligandOperationSourceFailure(error, [source], candidateKey ? "use" : "clear");
            if (proof) ligandInventoryOwner.recordSourceFailure(proof);
            throw error;
          }
        }, undefined, context));
      const current = queryClient.getQueryData<Project>(["project", captured.id]);
      return !context.ownsFeedback() || (current && current.revision > next.revision) ? "superseded" : "current";
    },
  } : undefined;
  const ligandControls = project && ligandActions ? <LigandInformation scope={JSON.stringify([project.id, designatedContext.entry?.id ?? null])}
    publications={inspectorPublications} complex={designatedContext.entry?.structure_type === "complex"}>
    <LigandDesignationControls {...ligandActions} informationHeader
    onChemistry={(report, site, action, opener) => {
      if (!chemistryAction.current || !ligandViewOwner.ownsFeedback() || queryClient.getQueryData(["project", project.id]) !== project)
        return "Return to the current ligand and try again.";
      const error = chemistryAction.current(report, site, action, opener);
      if (!error && compact) closeMobilePanel();
      return error;
    }}
    outsideCurrentFilters={project.id === activeProjectId && !!designatedContext.entry
      && browserFilters.projection.rows.some(row => row.entry.id === designatedContext.entry!.id && row.bucket === "excluded")}
    onPublication={inspectorPublications.publish}
    /><LigandProperties state={propertyState} session={propertySession} profiles={profileState} anchored={false} showComparison /></LigandInformation>
    : <p className="empty-label">Open a project to inspect a ligand.</p>;

  measurementPorts.current = {
    context: () => {
      const active = useWorkspaceStore.getState().activeProjectId;
      const selectionState = useSelectionStore.getState();
      const edit = useEditingStore.getState(), minimize = useMinimizationStore.getState();
      const move = movementSession.snapshot();
      return {
        project: queryClient.getQueryData<Project>(["project", active]),
        activeProjectId: active, selectionProjectId: selectionState.projectId, projectEpoch: selectionState.projectEpoch,
        paused: measurementPreviewPaused({
          movement: Boolean(move.capture?.project.id === active && move.phase !== "idle"),
          coordinates: alignmentReserved || Boolean(coordinatePreviewRef.current),
          placement: Boolean(edit.projectId === active && edit.open && edit.placement),
          minimization: Boolean(minimize.projectId === active && (minimize.preview || minimize.applying)),
        }),
        busy,
      };
    },
    structures: references => {
      const active = useWorkspaceStore.getState().activeProjectId;
      const current = queryClient.getQueryData<Project>(["project", active]);
      return new Map([...new Set(references.map(ref => ref.structure_id))].flatMap(id => {
        const entry = includedEntry(current, id);
        if (!entry) return [];
        const key = structureQueryKey(active ?? "", id, entry?.current_artifact_id);
        const query = queryClient.getQueryState<StructureProjection>(key);
        return query?.status === "success" && isCompleteProjection(query.data, id, entry?.current_artifact_id)
          ? [[id, query.data.structure] as const] : [];
      }));
    },
    create: async (capture, context) => {
      const next = await commandMutation.mutateAsync(captureProjectCommand(capture.project.id,
        () => projectApi.createMeasurement(capture.project, capture.name, capture.kind, capture.references), "quiet", context));
      const current = queryClient.getQueryData<Project>(["project", next.id]);
      return current && current.revision > next.revision ? "superseded" : "current";
    },
  };
  useLayoutEffect(() => {
    const guard = () => measurementSession.guardContext();
    const release = [useWorkspaceStore.subscribe(guard), useSelectionStore.subscribe(guard),
      useEditingStore.subscribe(() => {
        if (useEditingStore.getState().open) measurementSession.cancelAcquisition("Atom picking stopped for editing.");
        guard();
      }), useMinimizationStore.subscribe(guard), movementSession.subscribe(() => {
        if (movementSession.snapshot().phase !== "idle") measurementSession.cancelAcquisition("Atom picking stopped for movement.");
        guard();
      }),
      queryClient.getQueryCache().subscribe(event => {
        const key = event.query.queryKey as readonly unknown[];
        if (key[0] === "project") guard();
      })];
    return () => { for (const stop of release) stop(); measurementSession.close(); };
  }, [measurementSession, movementSession, queryClient]);
  useLayoutEffect(() => { measurementSession.guardContext(); }, [measurementSession, project, activeProjectId, coordinatePreview, busy]);

  const moveMembership = useCallback((scope: GroupScope, groupId: string | null) => {
    if (!project || project.id !== scope.projectId || projectMutationPending) return;
    mutateProject(
      () => projectApi.updateGroupMembership({ ...project, revision: scope.revision }, scope.entryIds, groupId, scope.selection),
      { onSuccess: (next) => {
        if (useWorkspaceStore.getState().activeProjectId !== scope.projectId) return;
        setNotice({ kind: "success", text: next.revision === scope.revision ? "Group membership unchanged." : `Organized ${scope.entryIds.length} complete structures.` });
        focusGroupAction(scope, groupId, next.revision);
      } },
    );
  }, [project, projectMutationPending, mutateProject, focusGroupAction]);

  const entryActions = useMemo(() => ({
    onNewMolecule: () => { setMobilePanel(null); setNewMoleculeOpen(true); },
    onRename: (entry: Entry) => {
      if (!project) return;
      const focus = entryDialogFocus.capture({ projectId: project.id, entryId: entry.id, mode: "rename",
        isCurrentScope: browserFilters.controls.isCurrentScope });
      lastEntryDialogFocus.current = focus;
      setEntryName(entry.name);
      setEntryDescription(entry.description ?? "");
      setEntryDialog({ mode: "rename", entry, focus });
    },
    onDuplicate: (entry: Entry) => {
      if (project) mutateProject(() => projectApi.duplicateEntry(project, entry.id));
    },
    onVisibility: (entry: Entry) => {
      if (project)
        mutateProject(() =>
          projectApi.setEntryVisibility(project, entry.id, !entry.visible),
        );
    },
    onLock: (entry: Entry) => {
      if (project)
        mutateProject(() => projectApi.setEntryLock(project, entry.id, !entry.locked));
    },
    onIsolate: (entry: Entry) => {
      if (project) mutateProject(() => projectApi.isolateEntry(project, entry.id));
    },
    onGroup: (_entry: Entry, scope: GroupScope) => setGroupDialog({ mode: "create", scope }),
    onMoveGroup: (scope: GroupScope) => setGroupDialog({ mode: "move", scope }),
    onRemoveGroup: (scope: GroupScope) => moveMembership(scope, null),
    onMembershipMenuClose: (scope: GroupScope) => {
      if (useWorkspaceStore.getState().activeProjectId === scope.projectId) groupReturnFocus(scope, null)?.focus();
    },
    onMoveMembership: moveMembership,
    onDelete: (entry: Entry) => {
      if (!project) return;
      const focus = entryDialogFocus.capture({ projectId: project.id, entryId: entry.id, mode: "delete",
        isCurrentScope: browserFilters.controls.isCurrentScope });
      lastEntryDialogFocus.current = focus;
      setEntryDialog({ mode: "delete", entry, focus });
    },
    onExport: (entry: Entry) => {
      setExportEntry(entry);
      setExportDialogOpen(true);
    },
  }), [project, mutateProject, moveMembership, setMobilePanel, entryDialogFocus, browserFilters.controls.isCurrentScope]);

  const loadStructureProjections = useCallback(async (
    entryIds: Iterable<string>,
  ): Promise<Map<string, StructureProjection>> => {
    if (!project) return new Map();
    const requested = [...new Set(entryIds)];
    const assertCurrent = () => {
      if (useWorkspaceStore.getState().projectVisit !== workspaceVisit
        || queryClient.getQueryData<Project>(["project", project.id]) !== project
        || requested.some(id => !includedEntry(project, id))) {
        throw new Error("Workspace entries changed. Choose the current targets again.");
      }
    };
    assertCurrent();
    const loaded = await Promise.all(
      requested.map(async (entryId) => {
        const entry = includedEntry(project, entryId);
        if (!entry?.current_artifact_id) return null;
        const result = await queryClient.fetchQuery(structureQueryOptions(project.id, entry.id, entry.current_artifact_id));
        return [entry.id, result] as const;
      }),
    );
    assertCurrent();
    return new Map(loaded.filter((item): item is NonNullable<typeof item> => item !== null));
  }, [project, queryClient, workspaceVisit]);

  const minimization = useMinimization(project, selection,
    (operation, attempt?: QuickPublicationAttempt) => {
      if (!attempt) return projectMutation.mutateAsync(operation);
      if (attempt.projectId === useWorkspaceStore.getState().activeProjectId) {
        if (["submitting", "reconciling", "uncertain"].includes(movementSession.snapshot().phase)) {
          throw new ApiError(409, "movement_busy", "Finish or reconcile movement before applying minimization.");
        }
        clearCoordinatePreview();
        if (movementSession.snapshot().phase !== "idle") movementSession.cancel("Unapplied movement was discarded before minimization publication.");
      }
      assertPublicationWritable(attempt.projectId);
      return publication.start(attempt);
    },
    clearCoordinatePreview, setNotice, publication, selectionTargetContext, assertPublicationWritable);
  const inspectMinimization = (jobId: string) => {
    if (!project) return;
    setMobilePanel(null);
    minimization.inspect(jobId);
  };

  const selectEntries = useCallback((entries: Entry[], mode: SelectionMode) => {
    if (!project) return;
    const canonical = project, seed = selection, epoch = selectionProjectEpoch;
    const current = () => {
      const workspace = useWorkspaceStore.getState(), selectionState = useSelectionStore.getState();
      return workspace.activeProjectId === project.id && workspace.projectVisit === workspaceVisit
        && selectionProjectId === project.id && selectionState.projectId === selectionProjectId
        && selectionState.projectEpoch === epoch && selectionState.selection === seed
        && canonical.revision === project.revision
        && queryClient.getQueryData<Project>(["project", project.id]) === canonical;
    };
    if (!current() || !canonical) return;
    const ticket = selectionOperations.open(), retired = selectionOperations.snapshot();
    if (!ticket || retired.ticket !== ticket || retired.phase !== "idle" || !current()) return;
    const owns = () => selectionOperations.snapshot() === retired && current();
    try {
      const operand = canonicalEntrySelection(canonical, entries);
      useSelectionStore.getState().applyOwned(operand, mode, { isCurrent: owns, willPublish: () => {} });
    } catch (error) {
      if (owns()) setNotice({ kind: "error", text: error instanceof Error ? error.message : "Current structure membership is unavailable. Reload the project and select again." });
    }
  }, [project, workspaceVisit, selection, selectionProjectId, selectionProjectEpoch, queryClient, selectionOperations]);

  const applyResidueSelection = (request: ResidueSelectionRequest) => {
    const state = useSelectionStore.getState();
    if (useWorkspaceStore.getState().activeProjectId !== request.projectId
      || state.projectId !== request.projectId || state.projectEpoch !== request.projectEpoch) return;
    const current = queryClient.getQueryData<Project>(["project", request.projectId]);
    const entry = includedEntry(current, request.entryId);
    if (!entry || entry.current_artifact_id !== request.artifactId) return;
    const projection = queryClient.getQueryData<StructureProjection>(structureQueryKey(request.projectId, entry.id, request.artifactId));
    if (!isCompleteProjection(projection, entry.id, request.artifactId)) return;
    state.applyResidue(request, { projectId: request.projectId, artifactId: request.artifactId,
      source: { entryId: entry.id, normalized: projection.structure, hierarchy: projection.hierarchy } });
  };

  const applyViewerSelection = (operand: Selection, mode: SelectionMode, pick?: ViewerPick) => {
    const state = useSelectionStore.getState();
    if (!project || state.projectId !== project.id || useWorkspaceStore.getState().activeProjectId !== project.id) return;
    const current = queryClient.getQueryData<Project>(["project", project.id]);
    if (current !== project || [...selectedEntryIds(operand)].some(id => !includedEntry(current, id))) return;
    if (!pick) { state.apply(operand, mode); return; }
    const entryId = pick.atoms[0]?.structure_id;
    const entry = includedEntry(project, entryId);
    if (!entry?.current_artifact_id) return;
    const projection = queryClient.getQueryData<StructureProjection>(structureQueryKey(project.id, entry.id, entry.current_artifact_id));
    if (!isCompleteProjection(projection, entry.id, entry.current_artifact_id)) return;
    state.applyViewer(operand, mode, pick, { projectId: project.id, artifactId: entry.current_artifact_id,
      source: { entryId: entry.id, normalized: projection.structure, hierarchy: projection.hierarchy } });
  };

  const setHierarchyVisibility = (
    entry: Entry,
    key: keyof Omit<Entry["viewer_settings"]["components"], "hydrogens">,
  ) => {
    if (!project) return;
    projectMutation.mutate(() =>
      projectApi.updateViewerSettings(project, entry.id, {
        ...entry.viewer_settings,
        components: {
          ...entry.viewer_settings.components,
          [key]: !entry.viewer_settings.components[key],
        },
      }),
    );
  };

  const prepareEditingTarget = async (entryId: string, edit: LigandEdit | ProteinEdit) => {
    const ticket = editTicket;
    if (!project || !ticket || ticket.projectId !== project.id || !editingTaskOwner.isCurrent(ticket)) throw new Error("Open Edit for the current project.");
    const entry = includedEntry(project, entryId);
    if (!entry?.current_artifact_id) throw new Error("Load the current target before editing.");
    const projection = await queryClient.fetchQuery(structureQueryOptions(project.id, entryId, entry.current_artifact_id));
    const current = queryClient.getQueryData<Project>(["project", project.id]);
    if (!editingTaskOwner.isCurrent(ticket) || current?.revision !== project.revision
      || includedEntry(current, entryId)?.current_artifact_id !== entry.current_artifact_id) {
      throw new Error("The edit target changed; submit again for the current target.");
    }
    assertLegacyTarget(current, entryId, projection, edit);
    return { ticket, project: current, projection };
  };
  const submitLegacyEdit = async (entryId: string, intent: Parameters<typeof captureLegacyEdit>[2]) => {
    if (!project) throw new Error("No project is open.");
    const capture = captureLegacyEdit(project, entryId, intent);
    const prepared = await prepareEditingTarget(entryId, capture.intent.edit);
    const outcome = await legacyEdits.submit(capture, prepared.ticket);
    if (outcome.status !== "confirmed") throw new Error(outcome.message);
    if (legacyEdits.isPresentationCurrent(outcome.recordId, prepared.ticket)) {
      setEditedThisSession(true);
      if (legacyEdits.isPresentationCurrent(outcome.recordId, prepared.ticket)) {
        setNotice({ kind: "success", text: [`Edit stored. ${outcome.result.warnings.length} scientific warnings; see Edit details.`,
          ...surfacePruningWarnings(prepared.project, outcome.result.project)].join(" "),
          lifetime: outcome.result.warnings.length || surfacePruningWarnings(prepared.project, outcome.result.project).length ? "persistent" : "transient" });
      }
    }
    return outcome.result;
  };

  const advancedEditActions = {
    onLigandEdit: async (entryId: string, edit: LigandEdit): Promise<LigandEditResult> => {
      if (edit.operation === "hydrogen.add" || edit.operation === "hydrogen.remove" || edit.operation === "bond.rotate" || edit.operation === "coordinates.cleanup") {
        const result = await submitLegacyEdit(entryId, { family: "ligand", edit });
        if (!("force_field" in result.report)) throw new Error("The ligand completion report is unavailable.");
        return { ...result, report: result.report };
      }
      const capturedEdit = structuredClone(edit);
      const prepared = await prepareEditingTarget(entryId, capturedEdit);
      const direct = manualModelEdit(entryId, capturedEdit, prepared.projection.structure);
      if (!direct) throw new Error("Unsupported direct action.");
      if (!editingTaskOwner.isCurrent(prepared.ticket)) throw new Error("The edit target changed.");
      const result = await viewerActions.onEdit(entryId,
        prepared.projection.artifact_id, direct.selection, direct.action);
      return { ...result, report: { ...result.report, operation: capturedEdit.operation } };
    },
    onProteinEdit: async (entryId: string, edit: ProteinEdit): Promise<ProteinEditResult> => {
      const result = await submitLegacyEdit(entryId, { family: "protein", edit });
      if (!("changed_residue_ids" in result.report)) throw new Error("The protein completion report is unavailable.");
      return { ...result, report: result.report };
    },
  };

  const createMolecule = async (input: NewMoleculeInput, ownsResponse: () => boolean) => {
    if (!project) throw new Error("Open a project before creating a molecule.");
    assertPublicationWritable(project.id);
    const owner = project.id;
    const generation = useEditingStore.getState().generation;
    const captured = useSelectionStore.getState().selection;
    const result = await projectApi.createMolecule(project, input).catch((error: unknown) => {
      if (ownsResponse() && useWorkspaceStore.getState().activeProjectId === owner && useEditingStore.getState().generation === generation && error instanceof ApiError && error.code === "revision_conflict") {
        void queryClient.invalidateQueries({ queryKey: ["project", owner] });
      }
      throw error;
    });
    updateProjectCache(result.project);
    if (!ownsResponse() || useWorkspaceStore.getState().activeProjectId !== owner || useEditingStore.getState().generation !== generation) return;
    const latest = queryClient.getQueryData<Project>(["project", owner]);
    if (latest?.revision === result.project.revision && useSelectionStore.getState().selection === captured) {
      replaceSelection(result.selection_after);
      const editing = useEditingStore.getState();
      editing.setTargetEntryId(result.entry_id);
      editing.setSection("atoms"); editing.setFocusRequested(true); editing.setOpen(true);
      editing.setFocusNewMolecule({ entryId: result.entry_id, atomId: 1, selection: useSelectionStore.getState().selection });
    }
    setEditedThisSession(true); setNewMoleculeOpen(false);
    setNotice({ kind: "success",
      text: "Molecule created. Build with Add atom or Fragments in Edit." + (result.warnings.length ? " Review scientific warnings." : ""),
      lifetime: result.warnings.length ? "persistent" : "transient" });
  };

  const editReviewKey = (value: Project) => JSON.stringify([value.id, value.revision,
    value.entries.map(entry => [entry.id, entry.current_artifact_id, entry.locked, entry.visible])]);
  const editReviewIsCurrent = () => {
    const proof = editReviewContext.current, context = selectionTargetContext();
    return Boolean(proof && editingTaskOwner.isCurrent(proof.ticket) && editAttempts.recoveryOwner(context.activeProjectId ?? "") === proof.id
      && context.project && proof.epoch === context.projectEpoch && proof.selection === context.selection
      && context.activeProjectId === context.selectionProjectId && editReviewKey(context.project) === proof.key);
  };
  const checkEdit = async (owner: string, reviewed?: (value: Project) => void) => editAttempts.check(owner,
    identity => projectApi.editAttempt(owner, identity.id), async () => {
      const latest = await projectApi.get(owner); updateProjectCache(latest);
      // Observers may still be mounted for entries excluded by the refresh.
      const current = queryClient.getQueryData<Project>(["project", owner]);
      if (!current || editReviewKey(current) !== editReviewKey(latest)) throw new Error("Project changed — review again.");
      const included = new Map(latest.entries.filter(entry => entry.visible).map(entry => [entry.id, entry.current_artifact_id]));
      await queryClient.invalidateQueries({ queryKey: ["structure", owner], predicate: ({ queryKey }) =>
        typeof queryKey[2] === "string" && typeof queryKey[3] === "string" && included.get(queryKey[2]) === queryKey[3] });
      reviewed?.(latest);
    });
  const reviewEdit = async (acknowledge: boolean, ticket: EditingTaskTicket | null, recoveryOwner: string, priorReview: EditReview | undefined) => {
    if (!ticket || !editingTaskOwner.isCurrent(ticket)) return;
    const context = selectionTargetContext(), owner = ticket.projectId;
    if (context.activeProjectId !== owner || !context.project || editAttempts.recoveryOwner(owner) !== recoveryOwner) return;
    const before = editAttempts.snapshot(owner), identity = before.identity;
    if (before.review !== priorReview) return;
    if (!before.canReview) return;
    const changed = () => {
      if (editingTaskOwner.isCurrent(ticket)) editAttempts.reviewFailed(owner, recoveryOwner, "Project changed — review again.");
    };
    if (acknowledge && (!priorReview || !editReviewIsCurrent())) return changed();
    try {
      let reviewed: Project | undefined;
      await checkEdit(owner, value => { reviewed = value; });
      const status = editAttempts.snapshot(owner);
      if (!editingTaskOwner.isCurrent(ticket) || editAttempts.recoveryOwner(owner) !== recoveryOwner || !status.canReview) return;
      const latest = reviewed;
      if (!latest) return editAttempts.reviewFailed(owner, recoveryOwner, "The current project could not be reviewed. Editing remains paused.");
      const target = latest.entries.find(entry => entry.id === identity?.entryId);
      const key = editReviewKey(latest);
      const current = selectionTargetContext().project;
      if (!current || editReviewKey(current) !== key || (acknowledge && priorReview?.contextKey !== key)) {
        return changed();
      }
      if (target?.visible && target.current_artifact_id) {
        await queryClient.fetchQuery(structureQueryOptions(owner, target.id, target.current_artifact_id));
      }
      const now = selectionTargetContext();
      if (!editingTaskOwner.isCurrent(ticket) || now.activeProjectId !== owner || now.selectionProjectId !== owner || now.selection !== context.selection
        || now.projectEpoch !== context.projectEpoch || !now.project || editReviewKey(now.project) !== key) {
        return changed();
      }
      const review: EditReview = { revision: latest.revision, artifactId: target?.current_artifact_id ?? null,
        undo: latest.history.undo_description, redo: latest.history.redo_description, contextKey: key,
        ...(target && !target.visible ? { targetExcluded: true } : {}),
        ...(status.journalRecovery && !status.journalRecovery.acknowledged ? { identityUnavailable: true } : {}) };
      if (acknowledge && JSON.stringify(review) !== JSON.stringify(priorReview)) return changed();
      if (!editingTaskOwner.isCurrent(ticket)) return;
      editReviewContext.current = { id: recoveryOwner, selection: now.selection, epoch: now.projectEpoch, key: review.contextKey, ticket };
      editAttempts.setReview(owner, recoveryOwner, review);
      if (acknowledge && editingTaskOwner.isCurrent(ticket) && editAttempts.acknowledgeRecovery(owner, recoveryOwner, review)) {
        if (editingTaskOwner.isCurrent(ticket)) useEditingStore.getState().setPlacement(null);
        if (editingTaskOwner.isCurrent(ticket)) useEditingStore.getState().setRotationDraft(null);
      }
    } catch (error) { if (editingTaskOwner.isCurrent(ticket)) editAttempts.reviewFailed(owner, recoveryOwner, errorMessage(error)); }
  };
  const projects = projectsQuery.data ?? [];
  const measurementCommand = async (measurement: Measurement, operation: (captured: Project) => Promise<Project>, message: string) => {
    const captured = measurementPorts.current!.context().project;
    const scope = measurementSession.snapshot();
    const ownsFeedback = () => measurementSession.ownsSession(scope.session)
      && measurementSession.snapshot().generation === scope.generation && measurementSession.inspectionAvailable();
    if (!captured || !ownsFeedback()) throw new Error("Open the current measurement tool before changing measurements.");
    const context = {
      ownsFeedback,
      assertDispatchable: () => {
        const current = measurementPorts.current!.context().project;
        if (!ownsFeedback() || current?.revision !== captured.revision || !current.measurements.some(item => item.id === measurement.id)) {
          throw new Error("The measurement changed. Review its current record.");
        }
      },
    };
    try {
      const next = await commandMutation.mutateAsync(captureProjectCommand(captured.id, () => operation(captured), "quiet", context));
      const current = queryClient.getQueryData<Project>(["project", captured.id]);
      if (ownsFeedback() && (!current || current.revision <= next.revision)) measurementSession.notify(message, scope.session);
    } catch (error) {
      if (ownsFeedback()) measurementSession.notify(errorMessage(error), scope.session);
      throw error;
    }
  };

  const canUseSelectionTools = () => {
    const active = useWorkspaceStore.getState().activeProjectId;
    if (!project || active !== project.id || useSelectionStore.getState().projectId !== active
      || useWorkspaceStore.getState().projectVisit !== workspaceVisit) return false;
    if (movementSession.snapshot().phase !== "idle") {
      setNotice({ kind: "error", text: "Finish or cancel movement before changing selection." }); return false;
    }
    return true;
  };
  const beforeSelectionOperation = () => {
    if (!canUseSelectionTools()) return false;
    measurementSession.cancelAcquisition("Atom picking stopped for selection tools.");
    return true;
  };
  const openSelectionTools = (launcher?: HTMLButtonElement) => {
    if (launcher && !canUseWorkspaceToolCompanion(launcher)) return;
    if (!canUseSelectionTools()) return;
    if (selectionPresentationRef.current.open) {
      if (selectionPresentationRef.current.visit === selectionPresentation.visit) {
        focusWorkspaceTool(document, "selection");
      }
      return;
    }
    const workspace = useWorkspaceStore.getState(), previous = selectionPresentationRef.current;
    const next = { open: true, visit: { serial: previous.visit.serial + 1,
      projectId: workspace.activeProjectId, workspaceVisit: workspace.projectVisit } };
    selectionLauncher.current = launcher ?? document.querySelector<HTMLButtonElement>('button[aria-label="Selection tools"]');
    selectionPresentationRef.current = next; setSelectionPresentation(next);
    selectionOperations.open();
  };
  const closeSelectionTools = () => {
    if (selectionPresentationRef.current !== selectionPresentation) return;
    const next = { ...selectionPresentation, open: false };
    selectionPresentationRef.current = next; setSelectionPresentation(next);
  };
  const focusSelectionLauncher = (visit: object, open: boolean) => {
    const current = selectionPresentationRef.current, workspace = useWorkspaceStore.getState();
    if (current.open !== open || current.visit !== visit || current.visit.projectId !== workspace.activeProjectId
      || current.visit.workspaceVisit !== workspace.projectVisit) return;
    const target = [
      viewerReturnTarget(selectionLauncher.current),
      document.querySelector<HTMLButtonElement>('.viewer-header[data-tools-collapsed="true"] .viewer-tools-toggle'),
      document.querySelector<HTMLButtonElement>('button[aria-label="Selection tools"]'),
      document.querySelector<HTMLButtonElement>('button[aria-label="Projects"]')]
      .find(candidate => candidate?.isConnected && !candidate.matches(":disabled")
        && candidate.getAttribute("aria-disabled") !== "true" && !candidate.closest("[hidden], [inert]")
        && getComputedStyle(candidate).display !== "none");
    target?.focus({ preventScroll: true });
  };
  const returnSelectionFocus = (visit: object) => focusSelectionLauncher(visit, false);

  const modernFeedback = modernEditPresentation.current;
  const modernFeedbackCurrent = Boolean(modernFeedback && editingTaskOwner.isCurrent(modernFeedback.ticket)
    && modernFeedback.attemptId === editAttempt.identity?.id && modernFeedback.revision === project?.revision
    && project?.entries.find(entry => entry.id === modernFeedback.entryId)?.current_artifact_id === modernFeedback.artifactId);
  const presentedEditAttempt = { ...editAttempt, feedback: modernFeedbackCurrent ? editAttempt.feedback : undefined,
    canReview: Boolean(editTicket && editAttempt.canReview) };
  const renderedEditRecoveryOwner = editAttempts.recoveryOwner(activeProjectId ?? "");
  const viewerActions = {
    onSelectionTools: () => openSelectionTools(),
    onShowSelectionTools: openSelectionTools,
    selectionToolsOpen: selectionPresentation.open,
    openViewerMeasurements, chemistryAction,
    measurementSession,
    onUpdateMeasurement: (measurement: Measurement, name: string, visible: boolean) => measurementCommand(measurement,
      captured => projectApi.updateMeasurement(captured, measurement.id, name, visible), `Updated ${name}.`),
    onDeleteMeasurement: (measurement: Measurement) => measurementCommand(measurement,
      captured => projectApi.deleteMeasurement(captured, measurement.id), `Deleted ${measurement.name}.`),
    onGeometry: async (kind: "move" | "quick" | "advanced", capture: SelectionTargetCapture) => {
      const ticket = editTicket;
      if (!editingTaskOwner.isCurrent(ticket)) throw new Error("The Edit task changed. Open geometry again.");
      assertSelectionTargetCurrent(capture, selectionTargetContext());
      assertPublicationWritable(capture.projectId);
      if (movementSession.snapshot().phase !== "idle") throw new Error("Finish or cancel movement before opening another geometry tool.");
      const editorIntent = useEditingStore.getState();
      await Promise.all(Object.entries(capture.artifacts).map(([id, artifact]) => queryClient.fetchQuery(structureQueryOptions(capture.projectId, id, artifact))));
      assertSelectionTargetCurrent(capture, selectionTargetContext());
      const currentEditor = useEditingStore.getState();
      if (!editingTaskOwner.isCurrent(ticket) || !currentEditor.open || currentEditor.projectId !== editorIntent.projectId || currentEditor.generation !== editorIntent.generation
        || currentEditor.section !== editorIntent.section) throw new Error("The editor target changed or closed. Open geometry again for the current target.");
      assertPublicationWritable(capture.projectId);
      if (!editingTaskOwner.isCurrent(ticket)) throw new Error("The Edit task changed. Open geometry again.");
      if (kind === "move") {
        const reason = minimization.startReason(); if (reason) throw new Error(reason);
        movement.start(capture);
        return true;
      }
      if (movementSession.snapshot().phase !== "idle") throw new Error("Finish or cancel movement before opening minimization.");
      return minimization.configure(kind === "quick" ? "quick" : "amber", capture);
    },
    onRecoverResidue: (capture: SelectionTargetCapture) => {
      assertSelectionTargetCurrent(capture, selectionTargetContext());
      const id = Object.keys(capture.artifacts)[0];
      const projection = queryClient.getQueryData<StructureProjection>(structureQueryKey(capture.projectId, id, capture.artifacts[id]));
      if (!isCompleteProjection(projection, id, capture.artifacts[id])) throw new Error("Reload the current residue before expanding its selection.");
      const expanded = wholeResidueSelection(projection, capture.selection);
      if (!expanded) throw new Error("Select part of one standard amino-acid residue before expanding it.");
      useSelectionStore.getState().replace(expanded);
    },
    editAttempt: presentedEditAttempt,
    editReviewCurrent: editReviewIsCurrent(),
    onReviewEdit: () => reviewEdit(false, editTicket, renderedEditRecoveryOwner, editAttempt.review),
    onContinueEdit: () => reviewEdit(true, editTicket, renderedEditRecoveryOwner, editAttempt.review),
    onCheckEdit: async () => { if (project) await checkEdit(project.id); },
    onEdit: async (entryId: string, artifactId: string, operand: Selection, action: SelectionEditAction, hydrogenPolicy: HydrogenPolicy = action.operation.startsWith("hydrogens.") ? "preserve" : "automatic") => {
      if (!project) throw new Error("Open a project before editing.");
      const owner = project.id;
      const ticket = editTicket;
      if (!ticket || ticket.projectId !== owner || !editingTaskOwner.isCurrent(ticket)) throw new Error("Open Edit for the current project.");
      let dispatchedAttempt: string | null = null;
      const presentation = { ticket, attemptId: null as string | null, revision: null as number | null,
        artifactId: null as string | null, entryId };
      modernEditPresentation.current = presentation;
      const assertModernTarget = () => {
        const current = queryClient.getQueryData<Project>(["project", owner]);
        const target = includedEntry(current, entryId);
        if (!editingTaskOwner.isCurrent(ticket) || current?.revision !== project.revision
          || !target || target.locked || target.current_artifact_id !== artifactId) {
          throw new Error("The edit target changed; submit again for the current target.");
        }
      };
      try {
        assertModernTarget();
        assertPublicationWritable(project.id);
        const result = await editAttempts.submit({ projectId: owner, entryId, artifactId,
          expectedRevision: project.revision, operation: action.operation,
          targetLabel: project.entries.find(entry => entry.id === entryId)?.name ?? "Molecular target",
          kind: ["residue.mutate", "hydrogens.prepare", "fragment.replace", "atom.charge", "bond.create", "bond.order"].includes(action.operation) ? "selection" : "model",
        }, attemptId => {
          assertModernTarget();
          publication.assertWritable(project.id); legacyEdits.assertWritable(project.id);
          dispatchedAttempt = attemptId; presentation.attemptId = attemptId;
          const placement = useEditingStore.getState().placement;
          if (placement?.action === action) useEditingStore.getState().setPlacement({ ...placement, submittedAttemptId: attemptId });
          return projectApi.selectionEdit(project, entryId, artifactId, operand, action, hydrogenPolicy, attemptId);
        });
        if (result.applied !== false) updateProjectCache(result.project);
        presentation.revision = result.project.revision;
        presentation.artifactId = result.project.entries.find(entry => entry.id === entryId)?.current_artifact_id ?? null;
        const currentResult = () => (!dispatchedAttempt || editAttempts.owns(owner, dispatchedAttempt))
          && editingTaskOwner.isCurrent(ticket)
          && queryClient.getQueryData<Project>(["project", owner])?.revision === result.project.revision
          && queryClient.getQueryData<Project>(["project", owner])?.entries.find(entry => entry.id === entryId)?.current_artifact_id === presentation.artifactId;
        if (currentResult()) {
          if (result.applied !== false) {
            const published = editingTaskOwner.publishSelection(ticket, result.selection_after);
            if (published.current && !result.selection_after.atoms.length) editingTaskOwner.publishTarget(ticket, entryId);
          }
          if (currentResult()) {
            if (result.applied !== false) setEditedThisSession(true);
            if (currentResult()) {
              const pruning = surfacePruningWarnings(project, result.project);
              const message = result.applied === false ? "Hydrogen request made no changes; inspect the completion report."
                : result.warnings.length ? `Molecular edit stored. ${result.warnings.length} scientific warnings; see entry Details.`
                : "Molecular edit stored.";
              setNotice({ kind: "success", text: [message, ...pruning].join(" "),
                lifetime: result.applied === false || result.warnings.length || pruning.length ? "persistent" : "transient" });
            }
          }
        }
        return result;
      } catch (error) {
        if ((!dispatchedAttempt || editAttempts.owns(owner, dispatchedAttempt)) && editingTaskOwner.isCurrent(ticket)) {
          setNotice({ kind: "error", text: errorMessage(error) });
          void queryClient.invalidateQueries({ queryKey: ["project", owner] });
        }
        throw new EditApplyError(error, dispatchedAttempt);
      }
    },
    busy,
    selectionColorMode,
    onSelectionColorModeChange: setSelectionColorMode,
    coordinatePreview,
    minimization,
    movement,
    onRenderedMovementAtoms: (read: () => AtomReference[]) => { renderedMovementAtoms.current = read; },
    onExtractFrame: async (entryId: string, index: number, topology: string, segment: string) => {
      if (!project) return;
      await projectMutation.mutateAsync(() => projectApi.extractFrame(project, entryId, index, topology, segment));
    },
    onUpdateSettings: async (
      entryId: string,
      settings: Entry["viewer_settings"],
    ) => {
      if (!project) return;
      await projectMutation.mutateAsync(() =>
        projectApi.updateViewerSettings(project, entryId, settings),
      );
    },
    onCreateScene: async (name: string, camera: CameraState) => {
      if (!project) return;
      await projectMutation.mutateAsync(() =>
        projectApi.createScene(project, name, camera, selection),
      );
    },
    onApplyScene: async (scene: Scene) => {
      if (!project) return;
      const applied = await projectMutation.mutateAsync(() => projectApi.applyScene(project, scene));
      // The viewer checks camera intent before committing the paired selection.
      return () => {
        const workspace = useWorkspaceStore.getState();
        const state = useSelectionStore.getState();
        const current = queryClient.getQueryData<Project>(["project", applied.id]);
        if (workspace.activeProjectId !== applied.id || workspace.projectVisit !== workspaceVisit
          || state.projectId !== applied.id || current?.revision !== applied.revision) return false;
        const included = new Set(workspaceEntries(current.entries).map(entry => entry.id));
        state.apply({ ...scene.selection, atoms: scene.selection.atoms.filter(atom => included.has(atom.structure_id)) }, "replace");
        return true;
      };
    },
    onDeleteScene: async (scene: Scene) => {
      if (!project) return;
      await projectMutation.mutateAsync(() => projectApi.deleteScene(project, scene));
    },
    onLoadSelectionStructures: () =>
      loadStructureProjections(selectedEntryIds(selection)),
    onLoadPocketStructures: () => loadStructureProjections(project?.entries.filter(entry => entry.visible).map(entry => entry.id) ?? []),
    cameraPresentation,
    surfaceSession,
    onSurfaces: {
      create: async (items: SurfaceCreateItem[]) => {
        if (!project) throw new Error("Open a project before creating a surface.");
        const next = await commandMutation.mutateAsync(captureProjectCommand(project.id,
          () => projectApi.createSurfaceObjects(project, items), "quiet"));
        return createdSurfaceIdentities(project, next, items);
      },
      update: async (entryId: string, surfaceId: string, change: SurfaceChange) => {
        if (!project) throw new Error("Open a project before editing a surface.");
        await commandMutation.mutateAsync(captureProjectCommand(project.id,
          () => projectApi.updateSurfaceObject(project, entryId, surfaceId, change), "quiet"));
      },
      remove: async (entryId: string, surfaceId: string) => {
        if (!project) throw new Error("Open a project before removing a surface.");
        await commandMutation.mutateAsync(captureProjectCommand(project.id,
          () => projectApi.removeSurfaceObject(project, entryId, surfaceId), "quiet"));
      },
      refresh: async () => {
        if (!project) throw new Error("The surface project is no longer available.");
        const latest = await projectApi.get(project.id);
        updateProjectCache(latest);
        return workspaceEntries(latest.entries);
      },
    },
    onAppearance: async (change: SelectionAppearanceChange) => {
      if (!project) return;
      await projectMutation.mutateAsync(() => projectApi.updateSelectionAppearance(project, selection, change));
    },
    onChannelAppearance: async (change: SelectionChannelAppearanceChange) => {
      if (!project) throw new Error("Open a project before changing selection appearance.");
      const command = selectionChannelAppearanceCommand(project, selection, selectionProjectEpoch, change,
        selectionTargetContext, projectApi.updateSelectionChannelAppearance);
      await commandMutation.mutateAsync(command);
    },
    onHydrogenAppearance: async (change: HydrogenAppearanceChange, capture: CapturedHydrogenTarget) => {
      if (!project) throw new Error("Open a project before changing hydrogen visibility.");
      const command = hydrogenAppearanceCommand(project, change, capture, () => {
        const state = useSelectionStore.getState();
        return { activeProjectId: useWorkspaceStore.getState().activeProjectId,
          selectionProjectId: state.projectId, projectEpoch: state.projectEpoch, selection: state.selection,
          project: queryClient.getQueryData<Project>(["project", capture.projectId]) };
      }, projectApi.updateSelectionAppearance);
      await commandMutation.mutateAsync(command);
    },
    onExpandDistance: async (
      distance: number, granularity: "atom" | "residue", signal: AbortSignal,
    ) => {
      signal.throwIfAborted();
      if (!beforeSelectionOperation()) throw new Error("Open the current selection before expanding.");
      const ticket = selectionOperations.open(), opened = selectionOperations.snapshot();
      if (!ticket || opened.ticket !== ticket || opened.phase !== "idle") {
        throw new DOMException("A newer selection operation took over.", "AbortError");
      }
      signal.throwIfAborted();
      const generation = opened.generation + 1;
      const abort = () => {
        const current = selectionOperations.snapshot();
        if (current.ticket === ticket && current.generation === generation && current.phase === "running") selectionOperations.cancel();
      };
      signal.addEventListener("abort", abort, { once: true });
      try {
        signal.throwIfAborted();
        const outcome = await selectionOperations.run(ticket, { kind: "expand-distance", distance, granularity }, selectionCompute);
        if (outcome.status === "applied") return outcome.count;
        if (outcome.status === "failed") throw new Error(outcome.message);
        throw new DOMException("Distance expansion cancelled.", "AbortError");
      } finally { signal.removeEventListener("abort", abort); }
    },
    onSelectionStyle: async (
      action: "apply" | "reset",
      style?: SelectionRepresentationStyle,
      channel?: SelectionRepresentationChannel,
    ) => {
      if (!project) return;
      await projectMutation.mutateAsync(() =>
        projectApi.updateSelectionRepresentations(
          project,
          selection,
          action,
          style,
          channel,
        ),
      );
      setNotice({
        kind: "success",
        text:
          action === "reset"
            ? `Selection ${channel === "atomic" ? "atom detail" : channel === "polymer" ? "polymer representation" : "representations"} reset to entry defaults.`
            : "Selection representation applied.",
      });
    },
  };

  const moreTargetId = moreEditing.draft.category === "molecule" ? moreEditing.draft.molecule.entryId : moreEditing.draft.protein.entryId;
  const moreTarget = includedEntry(project, moreTargetId);
  const advancedEditing: AdvancedEditingPresentation = {
    open: moreEditing.open,
    content: project ? <MoreEditingTools project={project} selection={selection} draft={moreEditing.draft}
      onDraftChange={(draft: MoreEditingDraft) => {
        if (moreEditingRef.current.draft !== moreEditing.draft || !moreEditingRef.current.open
          || useWorkspaceStore.getState().activeProjectId !== project.id || !useEditingStore.getState().open) return;
        changeMoreEditing(true, draft);
      }} busy={busy} onBack={() => { if (editIsCurrent()) changeMoreEditing(false); }}
      onLigandEdit={advancedEditActions.onLigandEdit} onProteinEdit={advancedEditActions.onProteinEdit}
      isCurrent={editIsCurrent} /> : null,
    status: <>
      {project && !project.entries.length && !editTicket && (legacyEdit.blocked || editBlocked) ? <button type="button" onClick={() => {
        if (useWorkspaceStore.getState().activeProjectId === project.id
          && useEditingStore.getState().projectId === project.id) useEditingStore.getState().setOpen(true);
      }}>Open edit recovery</button> : null}
      <LegacyEditStatus snapshot={editTicket ? legacyEdit : { ...legacyEdit, canReview: false }} projectLabel={project?.name}
        onReload={() => legacyEdits.reloadJournal()}
        onReview={async () => {
          if (editTicket && editingTaskOwner.isCurrent(editTicket)) await legacyEdits.review(editTicket.projectId, editTicket);
        }}
        onContinue={() => {
          if (!editTicket || !editingTaskOwner.isCurrent(editTicket) || !legacyEdit.review) return;
          legacyEdits.acknowledgeRecovery(editTicket.projectId, legacyEdit.review.owner, editTicket);
        }} />
    </>,
    targetLabel: moreTarget && project ? editEntryName(moreTarget, project.entries) : "Choose a target",
    targetDescription: moreTarget ? `${moreTarget.atom_count} atoms · ${moreTarget.residue_count} residues` : "Choose the entry to edit",
    pending: legacyEdit.pending, blocked: legacyEdit.blocked,
    onOpen: () => { if (editIsCurrent()) changeMoreEditing(true); }, onIntent: () => { if (editIsCurrent()) editingTaskOwner.retireIntent(); },
    onEditorOpen: () => changeMoreEditing(false, createMoreEditingDraft()),
    onEditorClose: () => changeMoreEditing(false, createMoreEditingDraft()),
    isCurrent: editIsCurrent,
  };

  const runs: RunNavigation = {
    selected: runView && runView.project === project?.id ? runView.id : undefined,
    select: id => setRunView(project && id !== undefined ? {project: project.id, id} : undefined),
    reuse: draft => {
      if (!project) return;
      // Each invocation is a new request, including repeated copies of the same run.
      setRunDraft({ project: project.id, draft: { ...draft } });
      setMobilePanel(null);
      setJobDialogOpen(true);
    },
  };

  return (
    <Tooltip.Provider delayDuration={350}>
      <div className="app-shell">
        <TopBar importRef={importButton}
          project={project}
          theme={theme}
          busy={busy}
          readBusy={readBusy}
          compact={compact}
          onProjects={() => {
            setCreateMode(false);
            setProjectDialogOpen(true);
          }}
          onSave={() => {
            if (project) {
              projectMutation.mutate(() => projectApi.save(project), {
                onSuccess: () => {
                  setEditedThisSession(false);
                  setNotice({ kind: "success", text: "Checkpoint saved." });
                },
              });
            }
          }}
          onUndo={() => {
            if (project) projectMutation.mutate(() => projectApi.undo(project));
          }}
          onRedo={() => {
            if (project) projectMutation.mutate(() => projectApi.redo(project));
          }}
          onImport={() => setImportDialogOpen(true)}
          onExport={() => {
            setExportEntry(null);
            setExportDialogOpen(true);
          }}
          onJobs={() => {
            setLowerTab("jobs");
            setJobDialogOpen(true);
            if (compact) setMobilePanel(null);
            else lowerRef.current?.expand();
          }}
          onTheme={() => setTheme(theme === "light" ? "dark" : "light")}
          onMobilePanel={openMobilePanel}
        />

        <SelectionToolsTask key={selectionPresentation.visit.serial} session={selectionOperations} compute={selectionCompute}
          project={project} open={selectionPresentation.open} visit={selectionPresentation.visit}
          onClose={closeSelectionTools} beforeOperation={beforeSelectionOperation}
          onPicking={granularity => { measurementSession.cancelAcquisition(); setPickingGranularity(granularity); }}
          onShowMeasurements={project?.entries.some(entry => entry.visible && entry.current_artifact_id) ? launcher => {
            const current = selectionPresentationRef.current;
            if (current.open && current.visit === selectionPresentation.visit
              && current.visit.workspaceVisit === useWorkspaceStore.getState().projectVisit) openViewerMeasurements.current?.(launcher);
          } : undefined}
          onReturnFocus={returnSelectionFocus} onKeyboardExit={visit => focusSelectionLauncher(visit, true)} noticeVisible={Boolean(notice)} />
        <CameraRecovery cameraPresentation={cameraPresentation} />
        <ApplicationNotice notice={notice} setNotice={setNotice} reserveSelectionSpace={selectionPresentation.open} />

        {projectsQuery.isError || projectQuery.isError ? (
          <div className="api-failure" role="alert">
            <strong>Local API unavailable</strong>
            <span>{errorMessage(projectsQuery.error ?? projectQuery.error)}</span>
            <button
              type="button"
              onClick={() => {
                void projectsQuery.refetch();
                if (activeProjectId) void projectQuery.refetch();
              }}
            >
              Retry
            </button>
          </div>
        ) : null}

        <AlignmentContext value={alignmentWorkflow.controls}>
        <AlignmentPreview value={alignmentWorkflow.preview}>
        <SequenceFitContext value={alignmentWorkflow.sequenceFit}>
        {alignmentWorkflow.panel}
        {editAttempt.identity?.kind === "alignment" && editBlocked && !alignmentWorkflow.panel && !alignmentWorkflow.controls.ligandPanel && (
          <aside data-floating-panel className="alignment-panel" aria-label="Alignment recovery">
            <WindowFrame name="Alignment recovery" kind="prompt" closeLabel={null} headingClass="alignment-heading" title={
            <strong role="status">{editAttempt.phase === "unknown" ? "Alignment status unknown" : "Confirming alignment…"}</strong>}>
            <span>Check the outcome before another edit. Open Edit molecule to review unresolved changes.</span>
            <button disabled={editAttempt.phase === "reconciling"} onClick={() => void checkEdit(editAttempt.identity!.projectId)}>Check alignment status</button>
            </WindowFrame>
          </aside>
        )}
        <div className="workspace-root"
          onDragOver={event => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
          onDrop={event => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            const files = Array.from(event.dataTransfer.files);
            if (project && !busy && !publicationBlocked && !pairing &&
              files.some(file => /\.(xtc|dcd|prmtop)$/i.test(file.name))) startPairing(files);
          }}>
          {compact ? (
            <>
              <WorkspaceCanvas activeTrajectoryId={activeTrajectoryId} onTrajectoryFiles={openTrajectoryFiles}
                project={project}
                theme={theme}
                selection={selection}
                pickingGranularity={pickingGranularity}
                onPickingGranularity={granularity => { measurementSession.cancelAcquisition(); setPickingGranularity(granularity); }}
                onViewerSelection={applyViewerSelection}
                onSelectResidue={applyResidueSelection}
                loading={projectQuery.isLoading}
                onCreate={() => {
                  setCreateMode(true);
                  setProjectDialogOpen(true);
                }}
                onImport={() => setImportDialogOpen(true)}
                onNewMolecule={() => setNewMoleculeOpen(true)}
                advancedEditing={advancedEditing}
                {...viewerActions}
              />
              {mobilePanel ? (
                <>
                  <button
                    type="button"
                    className="mobile-scrim"
                    aria-label="Close panel"
                    onClick={closeMobilePanel}
                  />
                  <aside
                    ref={mobilePanelRef}
                    className={`mobile-panel ${mobilePanel}`}
                    role="dialog"
                    tabIndex={-1}
                    aria-modal="true"
                    aria-label={
                      mobilePanel === "projects"
                        ? "Project browser panel"
                        : mobilePanel === "information"
                          ? "Ligand information panel"
                          : "History and jobs panel"
                    }
                    onKeyDown={(event) => {
                      containCompactPanelTab(event);
                      if (event.key === "Escape" && event.target instanceof Element
                        && event.target.closest('[role="dialog"]') === event.currentTarget) {
                        event.preventDefault();
                        event.stopPropagation();
                        closeMobilePanel();
                      }
                    }}
                  >
                    {mobilePanel === "projects" ? (
                      <ProjectBrowser ligandActions={ligandActions} activeTrajectoryId={activeTrajectoryId}
                    onOpenTrajectory={openTrajectory} onTrajectoryFiles={openTrajectoryFiles}
                        filters={browserFilters}
                        busy={busy}
                        project={project}
                        selection={selection}
                        selectedEntryIds={selectionEntryIds}
                        onSelectEntries={selectEntries}
                        onSelectHierarchy={applyViewerSelection}
                        onSelectResidue={applyResidueSelection}
                        onHierarchyVisibility={setHierarchyVisibility}
                        {...entryActions}
                      />
                    ) : mobilePanel === "information" ? (
                      <LigandInformationPanel project={project} readingPosition={inspectorReadingContext} onClose={closeMobilePanel}>
                        {ligandControls}
                      </LigandInformationPanel>
                    ) : (
                      <LowerPanel
                        project={project}
                        assertWritable={assertPublicationWritable}
                        writeBlocked={publicationBlocked}
                        selection={selection}
                        onSelection={replaceSelection}
                        tab={lowerTab}
                        onTabChange={setLowerTab}
                        runs={runs}
                        onNewJob={() => { setMobilePanel(null); setJobDialogOpen(true); }}
                        onInspectMinimization={inspectMinimization}
                        onProjectUpdate={(next) => {
                          updateProjectCache(next);
                          setEditedThisSession(true);
                        }}
                        onNotice={(kind, text, lifetime) => setNotice({ kind, text, lifetime })}
                      />
                    )}
                  </aside>
                </>
              ) : null}
            </>
          ) : (
            <PanelGroup
              id="workspace-horizontal-panels"
              direction="horizontal"
              onLayout={setHorizontalLayout}
              className="horizontal-panels"
            >
              <Panel
                id="project-browser-panel"
                ref={leftRef}
                defaultSize={horizontalLayout[0]}
                minSize={15}
                maxSize={32}
                collapsible
                collapsedSize={3}
                onCollapse={() => setLeftCollapsed(true)}
                onExpand={() => setLeftCollapsed(false)}
              >
                {leftCollapsed ? (
                  <div className="collapsed-rail">
                    <IconButton
                      label="Expand project browser"
                      onClick={() => leftRef.current?.expand()}
                    >
                      <ChevronRight size={17} />
                    </IconButton>
                  </div>
                ) : (
                  <ProjectBrowser ligandActions={ligandActions} activeTrajectoryId={activeTrajectoryId}
                    onOpenTrajectory={openTrajectory} onTrajectoryFiles={openTrajectoryFiles}
                    filters={browserFilters}
                    busy={busy}
                    project={project}
                    selection={selection}
                    selectedEntryIds={selectionEntryIds}
                    onSelectEntries={selectEntries}
                    onSelectHierarchy={applyViewerSelection}
                        onSelectResidue={applyResidueSelection}
                    onHierarchyVisibility={setHierarchyVisibility}
                    onCollapse={() => leftRef.current?.collapse()}
                    {...entryActions}
                  />
                )}
              </Panel>
              <PanelResizeHandle
                id="project-browser-resize-handle"
                className="resize-handle horizontal"
                aria-label="Resize project browser"
              />
              <Panel id="workspace-center-panel" defaultSize={horizontalLayout[1]} minSize={34}>
                <PanelGroup
                  id="workspace-vertical-panels"
                  direction="vertical"
                  onLayout={setVerticalLayout}
                  className="vertical-panels"
                >
                  <Panel id="molecular-viewer-panel" defaultSize={verticalLayout[0]} minSize={45}>
                    <WorkspaceCanvas activeTrajectoryId={activeTrajectoryId} onTrajectoryFiles={openTrajectoryFiles}
                      project={project}
                      theme={theme}
                      selection={selection}
                      pickingGranularity={pickingGranularity}
                      onPickingGranularity={granularity => { measurementSession.cancelAcquisition(); setPickingGranularity(granularity); }}
                      onViewerSelection={applyViewerSelection}
                      onSelectResidue={applyResidueSelection}
                      loading={projectQuery.isLoading}
                      onCreate={() => {
                        setCreateMode(true);
                        setProjectDialogOpen(true);
                      }}
                      onImport={() => setImportDialogOpen(true)}
                onNewMolecule={() => setNewMoleculeOpen(true)}
                      advancedEditing={advancedEditing}
                {...viewerActions}
                    />
                  </Panel>
                  <PanelResizeHandle
                    id="lower-panel-resize-handle"
                    className="resize-handle vertical"
                    aria-label="Resize lower panel"
                  />
                  <Panel
                    id="lower-panel"
                    ref={lowerRef}
                    defaultSize={verticalLayout[1]}
                    minSize={16}
                    maxSize={45}
                    collapsible
                    collapsedSize={6}
                    onCollapse={() => setLowerCollapsed(true)}
                    onExpand={() => setLowerCollapsed(false)}
                  >
                    {lowerCollapsed ? (
                      <div className="collapsed-history">
                        <HistoryIcon size={15} />
                        <span>Properties / History / Jobs</span>
                        <IconButton
                          label="Expand history"
                          onClick={() => lowerRef.current?.expand()}
                        >
                          <ChevronLeft size={17} />
                        </IconButton>
                      </div>
                    ) : (
                      <LowerPanel
                        project={project}
                        assertWritable={assertPublicationWritable}
                        writeBlocked={publicationBlocked}
                        selection={selection}
                        onSelection={replaceSelection}
                        tab={lowerTab}
                        onTabChange={setLowerTab}
                        runs={runs}
                        onNewJob={() => setJobDialogOpen(true)}
                        onInspectMinimization={inspectMinimization}
                        onProjectUpdate={(next) => {
                          updateProjectCache(next);
                          setEditedThisSession(true);
                        }}
                        onNotice={(kind, text, lifetime) => setNotice({ kind, text, lifetime })}
                        onCollapse={() => lowerRef.current?.collapse()}
                      />
                    )}
                  </Panel>
                </PanelGroup>
              </Panel>
              <PanelResizeHandle
                id="information-resize-handle"
                className="resize-handle horizontal"
                aria-label="Resize ligand information"
              />
              <Panel
                id="information-panel"
                ref={rightRef}
                defaultSize={horizontalLayout[2]}
                minSize={17}
                maxSize={34}
                collapsible
                collapsedSize={3}
                onCollapse={() => setRightCollapsed(true)}
                onExpand={() => setRightCollapsed(false)}
              >
                {rightCollapsed ? (
                  <div className="collapsed-rail">
                    <div className="information-expand-layer">
                      <IconButton
                        ref={informationToggleRef}
                        label="Expand ligand information"
                        className="information-expand"
                        onClick={() => setDesktopInformationCollapsed(false)}
                      >
                        <ChevronLeft size={17} />
                      </IconButton>
                    </div>
                  </div>
                ) : (
                  <LigandInformationPanel project={project} readingPosition={inspectorReadingContext}
                    collapseRef={informationToggleRef} onCollapse={() => setDesktopInformationCollapsed(true)}>
                    {ligandControls}
                  </LigandInformationPanel>
                )}
              </Panel>
            </PanelGroup>
          )}
        </div>
        </SequenceFitContext>
        </AlignmentPreview>
        </AlignmentContext>
      </div>

      <Modal
        kind={createMode ? "prompt" : "configuration"}
        open={projectDialogOpen}
        onOpenChange={(open) => {
          setProjectDialogOpen(open);
          if (!open) setCreateMode(false);
        }}
        title={createMode ? "Create project" : "Projects"}
        description={createMode ? "Set a name for the local workspace." : undefined}
      >
        {createMode ? (
          <form
            className="dialog-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (newName.trim()) createMutation.mutate();
            }}
          >
            <label>
              Name
              <input
                autoFocus
                value={newName}
                maxLength={120}
                onChange={(event) => setNewName(event.target.value)}
                required
              />
            </label>
            <label>
              Description
              <textarea
                value={newDescription}
                maxLength={2000}
                rows={4}
                onChange={(event) => setNewDescription(event.target.value)}
              />
            </label>
            <div className="dialog-actions">
              <button type="button" className="secondary-button" onClick={() => setCreateMode(false)}>
                Back
              </button>
              <button
                type="submit"
                className="primary-button"
                disabled={!newName.trim() || createMutation.isPending}
              >
                Create project
              </button>
            </div>
          </form>
        ) : (
          <div className="project-list-dialog">
            <div className="project-list">
              {projects.length === 0 ? (
                <p className="empty-label">No projects</p>
              ) : (
                projects.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className={item.id === activeProjectId ? "active" : ""}
                    onClick={() => {
                      setActiveProjectId(item.id);
                      setEditedThisSession(false);
                      setProjectDialogOpen(false);
                    }}
                  >
                    <span>{item.name}</span>
                    <small>
                      {item.entry_count} structures
                      {item.has_uncheckpointed_changes ? " - unsaved" : ""}
                    </small>
                  </button>
                ))
              )}
            </div>
            <div className="project-list-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setProjectDialogOpen(false);
                  setArchiveImportDialogOpen(true);
                }}
              >
                Import project archive
              </button>
              <button type="button" className="primary-button" onClick={() => setCreateMode(true)}>
                Create project
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ArchiveImportDialog
        open={archiveImportDialogOpen}
        onOpenChange={setArchiveImportDialogOpen}
        onImported={(result) => {
          updateProjectCache(result.project);
          setActiveProjectId(result.project.id);
          setEditedThisSession(false);
          setNotice({ kind: "success", text: `Project "${result.project.name}" imported.` });
        }}
      />

      {project && newMoleculeOpen ? <NewMoleculeDialog key={project.id} open={newMoleculeOpen}
        onOpenChange={setNewMoleculeOpen} onCreate={createMolecule} /> : null}
      {project && pairing?.projectId === project.id ? <TrajectoryDialog
        project={project} entry={pairing.entry} files={pairing.files}
        returnFocus={pairing.entry ? undefined : () => importButton.current}
        assertWritable={assertPublicationWritable} writeBlocked={publicationBlocked}
        onClose={() => setPairing(undefined)}
        onImported={(next, entryId) => {
          updateProjectCache(next);
          if (next.id !== useWorkspaceStore.getState().activeProjectId) return;
          setEditedThisSession(true);
          setPairing(undefined);
          if (!pairing.entry) setPlayerId(entryId);
        }} /> : null}
      <ImportDialog
        onTrajectory={startPairing}
        open={importDialogOpen}
        project={project}
        assertWritable={assertPublicationWritable}
        writeBlocked={publicationBlocked}
        onOpenChange={setImportDialogOpen}
        onImported={(result) => {
          updateProjectCache(result.project);
          setEditedThisSession(true);
          setNotice({
            kind: "success",
            text: `${result.imported_entry_ids.length} ${
              result.imported_entry_ids.length === 1 ? "structure" : "structures"
            } imported${result.warnings.length > 0 ? ` with ${result.warnings.length} warnings` : ""}.`,
            lifetime: result.warnings.length ? "persistent" : "transient",
          });
        }}
      />

      <ExportDialog
        open={exportDialogOpen}
        project={project}
        initialEntry={exportEntry}
        selectedEntryIds={selectionEntryIds}
        onOpenChange={(open) => {
          setExportDialogOpen(open);
          if (!open) setExportEntry(null);
        }}
      />

      <JobSubmitDialog
        open={jobDialogOpen}
        project={project}
        initial={runDraft && runDraft.project === project?.id ? runDraft.draft : undefined}
        writeBlocked={publicationBlocked}
        onOpenChange={open => { setJobDialogOpen(open); if (!open) setRunDraft(undefined); }}
        onInstalled={id => {
          runs.select(id);
          setLowerTab("jobs");
          if (compact) openMobilePanel("history");
          else lowerRef.current?.expand();
        }}
        onSubmitted={(job) => {
          runs.select(undefined);
          queryClient.setQueryData(["job", job.id], job);
          void queryClient.invalidateQueries({ queryKey: ["jobs", job.project_id] });
          setLowerTab("jobs");
          if (compact) openMobilePanel("history");
          else lowerRef.current?.expand();
          setNotice({ kind: "success", text: "Job queued." });
        }}
      />

      {groupDialog && project && groupDialog.scope.projectId === project.id ? (
        <GroupMembershipDialog
          project={project} request={groupDialog} busy={busy}
          onClose={() => setGroupDialog(current => current === groupDialog ? null : current)}
          onSubmit={async (scope, target) => {
            if (project.id !== scope.projectId || projectMutation.isPending) return;
            const captured = { ...project, revision: scope.revision };
            const next = await projectMutation.mutateAsync(() =>
              "name" in target
                ? projectApi.createGroup(captured, target.name, scope.entryIds, scope.selection)
                : projectApi.updateGroupMembership(captured, scope.entryIds, target.groupId, scope.selection),
            );
            if (useWorkspaceStore.getState().activeProjectId !== scope.projectId) return;
            setNotice({ kind: "success", text: next.revision === scope.revision ? "Group membership unchanged." : `Organized ${scope.entryIds.length} complete structures.` });
          }}
        />
      ) : null}
      <Modal
        kind="prompt"
        key={entryDialogTicket?.id ?? "entry-dialog"}
        open={entryDialog !== null}
        onOpenChange={(open) => {
          if (!open) closeEntryDialog(entryDialogTicket);
        }}
        returnFocus={entryDialogTicket ? () => entryDialogFocus.resolve(entryDialogTicket) : undefined}
        title={
          entryDialog?.mode === "rename"
            ? "Rename structure"
            : "Delete structure"
        }
      >
        {entryDialog?.mode === "rename" ? (
          <form
            ref={node => { if (entryDialogTicket) entryDialogFocus.bindDialog(entryDialogTicket, node); }}
            className="dialog-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (project && entryName.trim()) {
                projectMutation.mutate(
                  () =>
                    projectApi.updateEntry(project, entryDialog.entry.id, {
                      name: entryName.trim(),
                      description: entryDescription.trim() || null,
                      user_metadata: entryDialog.entry.user_metadata,
                    }),
                  { onSuccess: () => closeEntryDialog(entryDialog.focus) },
                );
              }
            }}
          >
            <label>
              Name
              <input
                autoFocus
                value={entryName}
                maxLength={160}
                onChange={(event) => setEntryName(event.target.value)}
              />
            </label>
            <label>
              Description
              <textarea
                rows={4}
                value={entryDescription}
                maxLength={2000}
                onChange={(event) => setEntryDescription(event.target.value)}
              />
            </label>
            <div className="dialog-actions">
              <button type="button" className="secondary-button" onClick={() => closeEntryDialog(entryDialog.focus)}>
                Cancel
              </button>
              <button className="primary-button" type="submit" disabled={!entryName.trim() || busy}>
                Apply
              </button>
            </div>
          </form>
        ) : entryDialog ? (
          <div className="confirm-dialog" ref={node => { if (entryDialogTicket) entryDialogFocus.bindDialog(entryDialogTicket, node); }}>
            <p>
              Delete <strong>{entryDialog.entry.name}</strong> from this project?
            </p>
            <div className="dialog-actions">
              <button type="button" className="secondary-button" onClick={() => closeEntryDialog(entryDialog.focus)}>
                Cancel
              </button>
              <button
                type="button"
                className="danger-button"
                disabled={busy}
                onClick={() => {
                  if (project)
                    projectMutation.mutate(
                      () => projectApi.deleteEntry(project, entryDialog.entry.id),
                      { onSuccess: () => closeEntryDialog(entryDialog.focus) },
                    );
                }}
              >
                Delete
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </Tooltip.Provider>
  );
}
