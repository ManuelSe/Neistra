import { DockHeading } from "./WindowFrame";
import { AlignmentContext } from "../alignment/reference";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  AlertTriangle,
  Info,
  ListTree,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  FileOutput,
  Film,
  FolderPlus,
  FlaskConical,
  MousePointer2,
  Focus,
  GripVertical,
  Lock,
  LockOpen,
  Pencil,
  Pin,
  PinOff,
  Trash2,
} from "lucide-react";
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type {
  Entry,
  Project,
  Selection,
  SelectionMode,
  ViewerSettings,
} from "../api/types";
import { groupLabels, groupScopeSummary, type GroupScope } from "../groups/membership";
import { useGroupDrag } from "../groups/useGroupDrag";
import type { DragEvent } from "react";
import { emptySelection, selectionMode } from "../selection/selection";
import { IconButton } from "./IconButton";
import type { ResidueSelectionRequest } from "../selection/gestures";
import { LigandDesignationControls, type LigandDesignationControlsProps, type ComponentChooser } from "./LigandDesignationControls";
import { StructureHierarchy } from "./StructureHierarchy";
import { EntryDetails } from "./EntryDetails";
import { useNavigationStore } from "../store/navigation";
import { useWorkspaceStore } from "../store/workspace";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { Panel, PanelGroup, PanelResizeHandle, type ImperativePanelHandle } from "react-resizable-panels";
import type { FilterProjection } from "../entryFilters/types";
import { EntryFilterControls, type EntryFilterControlsProps } from "./EntryFilterControls";

export interface ProjectBrowserFilters {
  readonly projection: FilterProjection;
  readonly controls: Omit<EntryFilterControlsProps, "counts">;
}

interface ProjectBrowserProps {
  activeTrajectoryId?: string;
  onOpenTrajectory?: (entry: Entry) => void;
  onTrajectoryFiles?: (entry: Entry) => void;
  ligandActions?: LigandDesignationControlsProps;
  filters: ProjectBrowserFilters;
  project: Project | undefined;
  selection?: Selection;
  selectedEntryIds?: Set<string>;
  onSelectEntries?: (entries: Entry[], mode: SelectionMode) => void;
  onSelectResidue?: (request: ResidueSelectionRequest) => void;
  onSelectHierarchy?: (selection: Selection, mode: SelectionMode) => void;
  onHierarchyVisibility?: (
    entry: Entry,
    key: keyof Omit<ViewerSettings["components"], "hydrogens">,
  ) => void;
  onCollapse?: () => void;
  onNewMolecule?: () => void;
  onRename: (entry: Entry) => void;
  onDuplicate: (entry: Entry) => void;
  onVisibility: (entry: Entry) => void;
  onLock: (entry: Entry) => void;
  onIsolate: (entry: Entry) => void;
  onGroup: (entry: Entry, scope: GroupScope) => void;
  onMoveGroup?: (scope: GroupScope) => void;
  onRemoveGroup?: (scope: GroupScope) => void;
  onMembershipMenuClose?: (scope: GroupScope) => void;
  busy?: boolean;
  onMoveMembership?: (scope: GroupScope, groupId: string | null) => void;
  onDelete: (entry: Entry) => void;
  onExport: (entry: Entry) => void;
}

type BrowserActions = Omit<
  ProjectBrowserProps,
  | "project"
  | "filters"
  | "selection"
  | "selectedEntryIds"
  | "onSelectEntries"
  | "onSelectHierarchy"
  | "onSelectResidue"
  | "onHierarchyVisibility"
  | "onCollapse"
  | "onMoveMembership"
>;

interface RowScopeBasis {
  readonly projectId: string;
  readonly revision: number;
  readonly selectedEntryIds: readonly string[];
  readonly selection: Omit<Selection, "atoms"> & { readonly atoms: readonly Readonly<Selection["atoms"][number]>[] };
}

const EntryRow = memo(function EntryRow({
  entry,
  alignmentName,
  referenceMode,
  pin,
  selected,
  moleculeSelected,
  onSelectEntries,
  onRename,
  onDuplicate,
  onVisibility,
  onLock,
  activeTrajectoryId,
  onOpenTrajectory,
  onTrajectoryFiles,
  onIsolate,
  onGroup,
  onMoveGroup,
  onRemoveGroup,
  onMembershipMenuClose,
  busy,
  scopeBasis,
  inCanonicalSelection,
  hiddenCount,
  canUngroup,
  onDragStart,
  onDragEnd,
  onDelete,
  onExport,
  inspected,
  onInspect,
  onDetails,
}: BrowserActions & {
  entry: Entry;
  alignmentName?: string;
  referenceMode?: "automatic" | "pinned";
  pin?: (id: string | null) => void;
  selected: boolean;
  moleculeSelected: boolean;
  inspected: boolean;
  onInspect: (entry: Entry, explicit?: boolean) => void;
  onDetails: (entry: Entry) => void;
  scopeBasis: RowScopeBasis;
  inCanonicalSelection: boolean;
  hiddenCount: number;
  canUngroup: boolean;
  onDragStart?: (scope: GroupScope, event: DragEvent) => void;
  onDragEnd?: () => void;
  onSelectEntries?: (entries: Entry[], mode: SelectionMode) => void;
}) {
  const pinAction = referenceMode === "pinned" ? "Use automatic alignment reference" : "Pin as alignment reference";
  const pinLabel = referenceMode
    ? `${alignmentName} is the current alignment reference (${referenceMode}). ${pinAction}`
    : `Pin ${alignmentName} as alignment reference`;
  const togglePin = () => pin?.(referenceMode === "pinned" ? null : entry.id);
  const membershipMenuScope = useRef<GroupScope | null>(null);
  const openingDetails = useRef(false);
  const entryIds = inCanonicalSelection ? scopeBasis.selectedEntryIds : [entry.id];
  const scopeSummary = groupScopeSummary({ entryIds: [...entryIds], hiddenCount });
  const captureScope = (): GroupScope => ({ projectId: scopeBasis.projectId, revision: scopeBasis.revision,
    originEntryId: entry.id, entryIds: [...entryIds], hiddenCount,
    selection: { ...scopeBasis.selection, atoms: scopeBasis.selection.atoms.map(atom => ({ ...atom })) } });
  return (
    <div
      className={`entry-row ${entry.visible ? "" : "entry-hidden"} ${selected ? "selected" : ""}`}
      data-entry-id={entry.id}
      data-inspected={inspected || undefined}
    >
      {onDragStart ? <span className="entry-drag-handle" draggable={!busy}
        aria-hidden="true" title={`Drag ${entry.name} to a group`}
        onDragStart={event => onDragStart(captureScope(), event)} onDragEnd={onDragEnd}><GripVertical size={14} /></span> : null}
      <IconButton className="entry-select" label={`Select atoms in ${entry.name}`}
        disabled={!entry.visible || !entry.current_artifact_id} aria-pressed={moleculeSelected}
        onClick={event => { onInspect(entry); onSelectEntries?.([entry], selectionMode(event.nativeEvent)); }}>
        <MousePointer2 size={15} fill={moleculeSelected ? "currentColor" : "none"} aria-hidden="true" />
      </IconButton>
      <button
        type="button"
        className="entry-name"
        aria-pressed={selected}
        onClick={event => useNavigationStore.getState().selectRow(
          scopeBasis.projectId, entry.id, selectionMode(event.nativeEvent), scopeBasis.selectedEntryIds,
        )}
      >
        <span className="entry-copy">
          <span>{entry.name}</span>

        </span>
        {entry.warnings.length ? <span className="entry-warning"><AlertTriangle size={13} aria-hidden="true" /><span className="sr-only">{entry.warnings.length} warnings; open Details for messages</span></span> : null}
        {entry.dirty ? <span className="entry-dirty"><span className="sr-only">Modified</span></span> : null}
      </button>
      <div className="entry-actions">
        {alignmentName && pin ? <IconButton className="alignment-pin" label={pinLabel} tooltipClassName="viewer-toolbar-tooltip"
          aria-pressed={Boolean(referenceMode)} onClick={togglePin}>
          <Pin size={14} fill={referenceMode === "pinned" ? "currentColor" : "none"} />
        </IconButton> : null}
        <IconButton
          label={entry.visible ? `Hide ${entry.name}` : `Show ${entry.name}`}
          onClick={() => onVisibility(entry)}
        >
          {entry.visible ? <Eye size={15} /> : <EyeOff size={15} />}
        </IconButton>
        {entry.trajectory ? <IconButton
          label={`Open player for ${entry.name}`}
          tooltip={entry.visible ? `Open player for ${entry.name}` : "Show the trajectory first"}
          aria-description={entry.visible ? undefined : "Show the trajectory first"}
          aria-pressed={activeTrajectoryId === entry.id}
          disabled={!entry.visible || !onOpenTrajectory}
          onClick={() => onOpenTrajectory?.(entry)}
        >
          <Film size={15} color={activeTrajectoryId === entry.id ? "var(--accent-strong)" : undefined}
            strokeWidth={activeTrajectoryId === entry.id ? 3 : 2} />
        </IconButton> : <IconButton
          label={entry.locked ? `Unlock ${entry.name}` : `Lock ${entry.name}`}
          onClick={() => onLock(entry)}
        >
          {entry.locked ? <Lock size={15} /> : <LockOpen size={15} />}
        </IconButton>}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <IconButton className="entry-menu-trigger" label={`Actions for ${entry.name}`}>
              <Ellipsis size={16} />
            </IconButton>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="dropdown-content" sideOffset={5} align="end" tabIndex={0}
              onCloseAutoFocus={event => {
                if (openingDetails.current) { openingDetails.current = false; event.preventDefault(); return; }
                const scope = membershipMenuScope.current;
                if (!scope || !onMembershipMenuClose) return;
                membershipMenuScope.current = null;
                // Membership may remount this row before the menu focus scope
                // tears down. Resolve its replacement after that teardown.
                event.preventDefault();
                onMembershipMenuClose(scope);
              }}>
              <DropdownMenu.Item className="dropdown-item" onSelect={() => { openingDetails.current = true; onInspect(entry, true); }}>
                <ListTree size={15} /> Components
              </DropdownMenu.Item>
              <DropdownMenu.Item className="dropdown-item" onSelect={() => { openingDetails.current = true; onDetails(entry); }}>
                <Info size={15} /> Details
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="dropdown-separator" />
              <DropdownMenu.Item className="dropdown-item" onSelect={() => onRename(entry)}>
                <Pencil size={15} /> Rename
              </DropdownMenu.Item>
              <DropdownMenu.Item className="dropdown-item" onSelect={() => onDuplicate(entry)}>
                <Copy size={15} /> Duplicate
              </DropdownMenu.Item>
              {alignmentName && pin ? <DropdownMenu.Item className="dropdown-item" onSelect={togglePin}>
                {referenceMode === "pinned" ? <PinOff size={15} /> : <Pin size={15} />} {pinAction}
              </DropdownMenu.Item> : null}
              <DropdownMenu.Item className="dropdown-item" onSelect={() => onIsolate(entry)}>
                <Focus size={15} /> Isolate
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="dropdown-separator" />
              <DropdownMenu.Label className="group-scope-label">{scopeSummary}</DropdownMenu.Label>
              {onMoveGroup ? <DropdownMenu.Item className="dropdown-item" disabled={busy} onSelect={() => onMoveGroup(captureScope())}>
                <FolderPlus size={15} /> Move to group…
              </DropdownMenu.Item> : null}
              {canUngroup && onRemoveGroup ? <DropdownMenu.Item className="dropdown-item" disabled={busy} onSelect={() => {
                const scope = captureScope();
                membershipMenuScope.current = scope;
                onRemoveGroup(scope);
              }}>
                Remove from group
              </DropdownMenu.Item> : null}
              <DropdownMenu.Item className="dropdown-item" disabled={busy} onSelect={() => onGroup(entry, captureScope())}>
                <FolderPlus size={15} /> Add to new group
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="dropdown-separator" />
              {entry.trajectory ? <DropdownMenu.Item className="dropdown-item" disabled={busy || !onTrajectoryFiles}
                onSelect={() => { openingDetails.current = true; onTrajectoryFiles?.(entry); }}>
                <Film size={15} /> Trajectory files…
              </DropdownMenu.Item> : <DropdownMenu.Item className="dropdown-item" onSelect={() => onExport(entry)}>
                <FileOutput size={15} /> Export
              </DropdownMenu.Item>}
              {!entry.trajectory && entry.original_artifact_id ? (
                <DropdownMenu.Item className="dropdown-item" asChild>
                  <a href={`/api/v1/artifacts/${entry.original_artifact_id}`} download>
                    <Download size={15} /> Download original
                  </a>
                </DropdownMenu.Item>
              ) : null}
              <DropdownMenu.Separator className="dropdown-separator" />
              <DropdownMenu.Item
                className="dropdown-item danger"
                onSelect={() => onDelete(entry)}
              >
                <Trash2 size={15} /> Delete
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </div>
  );
});

export function ProjectBrowser({
  ligandActions,
  project,
  filters,
  selection = emptySelection(),
  selectedEntryIds = new Set(),
  onSelectEntries,
  onSelectResidue,
  onSelectHierarchy = () => undefined,
  onHierarchyVisibility = () => undefined,
  onCollapse,
  onMoveMembership,
  ...actions
}: ProjectBrowserProps) {
  const alignment = useContext(AlignmentContext);
  const compact = useMediaQuery("(max-width: 840px)");
  const coarse = useMediaQuery("(any-pointer: coarse), (max-width: 840px)");
  const browserRoot = useRef<HTMLElement>(null);
  const [componentContentMinimum, setComponentContentMinimum] = useState(64);
  const [paneGeometry, setPaneGeometry] = useState({
    entryPercent: 30, componentPercent: 25, collapsedPercent: 7,
    stackMinimum: 0, entryMinimum: 0, componentMinimum: 64,
    editorMaximum: 320, outerOverflow: false,
  });
  const navigation = useNavigationStore();
  const { browserLayout, componentsCollapsed, setBrowserLayout, setComponentsCollapsed } = useWorkspaceStore();
  const componentPanel = useRef<ImperativePanelHandle>(null);
  const paneHeading = useRef<HTMLHeadingElement>(null);
  const detailsReturn = useRef<{ projectId: string; entryId: string; launcher: HTMLElement | null } | null>(null);
  const [detailsEntryId, setDetailsEntryId] = useState<string | null>(null);
  useEffect(() => {
    if (!project) return;
    const state = useNavigationStore.getState();
    state.setProject(project.id);
    state.reconcile(project.id, project.entries.map(entry => entry.id));
  }, [project]);
  useEffect(() => { setDetailsEntryId(null); }, [project?.id]);
  useEffect(() => {
    if (!compact && componentPanel.current) {
      if (componentsCollapsed) componentPanel.current.collapse();
      else componentPanel.current.expand();
    }
  }, [compact, componentsCollapsed]);
  const inspected = project && navigation.projectId === project.id
    ? project.entries.find(entry => entry.id === navigation.inspectedEntryId) : undefined;
  const inspect = useCallback((entry: Entry, explicit = false) => {
    if (!project) return;
    useNavigationStore.getState().inspect(project.id, entry.id, explicit && compact);
    if (explicit && componentsCollapsed) setComponentsCollapsed(false);
    if (explicit) requestAnimationFrame(() => {
      const current = useNavigationStore.getState();
      if (current.projectId === project.id && current.inspectedEntryId === entry.id) paneHeading.current?.focus();
    });
  }, [project, compact, componentsCollapsed, setComponentsCollapsed]);
  const openDetails = useCallback((entry: Entry) => {
    if (!project) return;
    detailsReturn.current = { projectId: project.id, entryId: entry.id,
      launcher: document.querySelector<HTMLElement>(`[data-entry-id="${entry.id}"] .entry-menu-trigger`) };
    setDetailsEntryId(entry.id);
  }, [project]);
  const drag = useGroupDrag(project, actions.busy ?? false, onMoveMembership);
  const [groupOverrides, setGroupOverrides] = useState<Map<string, boolean>>(new Map());
  const collapsedGroups = useMemo(() => {
    const collapsed = new Set<string>();
    for (const entry of project?.entries ?? []) {
      const origin = entry.user_metadata?.import;
      if (entry.group_id && origin && typeof origin === "object" && "run_id" in origin
        && "entry_id" in origin && origin.entry_id === entry.id
        && "group_id" in origin && origin.group_id === entry.group_id) collapsed.add(entry.group_id);
    }
    for (const [id, hide] of groupOverrides) {
      if (hide) collapsed.add(id);
      else collapsed.delete(id);
    }
    return collapsed;
  }, [project?.entries, groupOverrides]);
  const canonicalEntries = useMemo(() => new Map<string, Entry>((project?.entries ?? []).map(entry => [entry.id, entry])), [project?.entries]);
  const entries = useMemo(() => filters.projection.matchingIds.flatMap(id => {
    const entry = canonicalEntries.get(id);
    return entry ? [entry] : [];
  }), [canonicalEntries, filters.projection.matchingIds]);
  const labels = useMemo(() => groupLabels(project?.groups ?? []), [project?.groups]);
  const molecularIds = useMemo(() => new Set(selection.atoms.map(atom => atom.structure_id)), [selection]);
  const canonicalIds = navigation.projectId === project?.id && navigation.selectedRows ? navigation.selectedRows : molecularIds;
  const displayedIds = useMemo(() => new Set(entries.map(entry => entry.id)), [entries]);
  const selectedEntries = useMemo(() => project?.entries.filter(entry => canonicalIds.has(entry.id)) ?? [], [project?.entries, canonicalIds]);
  const selectedHiddenCount = selectedEntries.filter(entry => !displayedIds.has(entry.id)).length;
  const scopeBasis = useMemo<RowScopeBasis | null>(() => project ? Object.freeze({ projectId: project.id, revision: project.revision,
    selectedEntryIds: Object.freeze(selectedEntries.map(entry => entry.id).sort()),
    selection: Object.freeze({ ...selection, atoms: Object.freeze(selection.atoms.map(atom => Object.freeze({ ...atom }))) }) }) : null,
  [project, selectedEntries, selection]);
  const selectedGrouped = selectedEntries.some((entry) => entry.group_id !== null);
  const groupIndexes = useMemo(() => {
    const index = (input: readonly Entry[]) => {
      const groups = new Map<string | null, Entry[]>();
      for (const entry of input) {
        const existing = groups.get(entry.group_id);
        if (existing) existing.push(entry); else groups.set(entry.group_id, [entry]);
      }
      return groups;
    };
    return { matching: index(entries), canonical: index(project?.entries ?? []) };
  }, [entries, project?.entries]);
  const ungrouped = groupIndexes.matching.get(null) ?? [];
  const canonicalUngrouped = groupIndexes.canonical.get(null) ?? [];
  const resultMessage = !project || project.entries.length === 0 || entries.length > 0 ? null
    : filters.projection.counts.pending > 0 && filters.projection.counts.unavailable > 0
      ? "Current properties are pending or unavailable."
      : filters.projection.counts.pending > 0 ? "Waiting for current properties…"
        : filters.projection.counts.unavailable > 0 ? "Required properties are unavailable. Review the filters."
          : "No matching structures";

  const toggleGroup = (groupId: string) =>
    setGroupOverrides(current => new Map(current).set(groupId, !collapsedGroups.has(groupId)));

  const groupHeading = (
    id: string,
    name: string,
    groupEntries: Entry[],
    canonicalGroupEntries: Entry[],
  ) => (
    <div className="group-heading">
      <button
        type="button"
        className="group-toggle"
        aria-label={`${collapsedGroups.has(id) ? "Expand" : "Collapse"} ${name}`}
        onClick={() => toggleGroup(id)}
      >
        {collapsedGroups.has(id) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
      </button>
      <button
        type="button"
        className="group-select"
        disabled={!canonicalGroupEntries.some(entry => entry.visible)}
        aria-label={`${name}: select atoms in ${canonicalGroupEntries.filter(entry => entry.visible).length} included entries (${groupEntries.length} matching)`}
        title={`Select atoms in included entries of ${name}`}
        onClick={(clickEvent) =>
          onSelectEntries?.(canonicalGroupEntries.filter(entry => entry.visible), selectionMode(clickEvent.nativeEvent))
        }
      >
        <span>{name}</span>
        <small>{groupEntries.length === canonicalGroupEntries.length
          ? groupEntries.length : `${groupEntries.length}/${canonicalGroupEntries.length}`}</small>
      </button>
    </div>
  );

  const entryNode = (entry: Entry) => (
    <div className="entry-node" key={entry.id}>
      {scopeBasis ? <EntryRow
        entry={entry}
        alignmentName={alignment?.labels.get(entry.id)}
        referenceMode={alignment?.reference?.id === entry.id ? alignment.pinned ? "pinned" : "automatic" : undefined}
        pin={alignment?.pin}
        selected={selectedEntryIds.has(entry.id)}
        moleculeSelected={molecularIds.has(entry.id)}
        inspected={inspected?.id === entry.id}
        onSelectEntries={onSelectEntries}
        onInspect={inspect}
        onDetails={openDetails}
        {...actions}
        activeTrajectoryId={actions.activeTrajectoryId === entry.id ? entry.id : undefined}
        onDragStart={onMoveMembership ? drag.start : undefined}
        onDragEnd={drag.cancel}
        scopeBasis={scopeBasis}
        inCanonicalSelection={canonicalIds.has(entry.id)}
        hiddenCount={canonicalIds.has(entry.id) ? selectedHiddenCount : 0}
        canUngroup={canonicalIds.has(entry.id) ? selectedGrouped : entry.group_id !== null}
      /> : null}

    </div>
  );

  const entryList = <div className="entry-pane">
      <div className="browser-controls">
        <fieldset className="browser-filter-fieldset" disabled={!project}>
          <legend className="sr-only">Entry list filters</legend>
          <EntryFilterControls {...filters.controls} counts={filters.projection.counts} />
        </fieldset>
        {drag.scope ? <p className="group-drag-status" role="status">{groupScopeSummary(drag.scope)} Drop on a group or Ungrouped. Escape cancels.</p> : null}
      </div>
      <div
        className="panel-scroll browser-results"
        aria-label="Project structures"
      >
        {!project ? (
          <p className="empty-label">No project open</p>
        ) : (
          <>
            {project.entries.length === 0 ? <div className="empty-panel"><FlaskConical size={28} /><p>No structures</p></div> :
              resultMessage ? <p className="empty-label browser-filter-feedback">{resultMessage}</p> : null}
            {project.groups.map((group) => {
              const groupEntries = groupIndexes.matching.get(group.id) ?? [];
              const canonicalGroupEntries = groupIndexes.canonical.get(group.id) ?? [];
              return (
                <div className={`entry-group ${drag.scope ? "group-drop-target" : ""} ${drag.hovered === group.id ? "group-drop-hover" : ""}`} key={group.id} data-group-id={group.id} {...drag.target(group.id)}>
                  {groupHeading(group.id, labels.get(group.id)!, groupEntries, canonicalGroupEntries)}
                  {!collapsedGroups.has(group.id)
                    ? groupEntries.map(entryNode)
                    : null}
                </div>
              );
            })}
            {canonicalUngrouped.length > 0 || project.groups.length > 0 ? (
              <div className={`entry-group ${drag.scope ? "group-drop-target" : ""} ${drag.hovered === "ungrouped" ? "group-drop-hover" : ""}`} data-group-id="ungrouped" {...drag.target(null)}>
                {project.groups.length > 0
                  ? groupHeading("ungrouped", "Ungrouped", ungrouped, canonicalUngrouped)
                  : null}
                {!collapsedGroups.has("ungrouped")
                  ? ungrouped.map(entryNode)
                  : null}
              </div>
            ) : null}
          </>
        )}
      </div>
  </div>;
  useLayoutEffect(() => {
    const root = browserRoot.current;
    if (!root) return;
    const viewport = compact
      ? root.querySelector<HTMLElement>(".browser-tab-panel:not([hidden])")
      : root.querySelector<HTMLElement>(".browser-panes-viewport");
    const entryPane = root.querySelector<HTMLElement>(".entry-pane");
    const controls = root.querySelector<HTMLElement>(".browser-controls");
    const editor = root.querySelector<HTMLElement>(".entry-filters-editor");
    const firstEditorControl = root.querySelector<HTMLElement>(".entry-filters-name");
    const summary = root.querySelector<HTMLElement>(".entry-filters-summary");
    const results = root.querySelector<HTMLElement>(".browser-results");
    const firstGroupHeading = root.querySelector<HTMLElement>(".browser-results .group-heading");
    const header = root.querySelector<HTMLElement>(".component-pane-header");
    const parent = root.querySelector<HTMLElement>(".component-parent");
    const pixels = (value: string) => Number.parseFloat(value) || 0;
    const measure = () => {
      const height = viewport?.clientHeight ?? 0;
      if (height <= 0) return;
      const rowReserve = coarse ? 88 : 64;
      const editorStyle = editor ? getComputedStyle(editor) : null;
      const resultStyle = results ? getComputedStyle(results) : null;
      const editorInsets = editorStyle ? pixels(editorStyle.paddingTop) + pixels(editorStyle.paddingBottom)
        + pixels(editorStyle.borderTopWidth) + pixels(editorStyle.borderBottomWidth) : 0;
      // First labelled target only; never include the editor's full scrollHeight in minima.
      const firstTarget = Math.max(coarse ? 44 : 32, firstEditorControl?.offsetHeight ?? 0);
      const editorFloor = editor && !editor.hidden ? Math.ceil(firstTarget + editorInsets) : 0;
      const controlsChrome = Math.max(0, (controls?.offsetHeight ?? 0) - (editor?.offsetHeight ?? 0));
      const resultInsets = resultStyle ? pixels(resultStyle.paddingTop) + pixels(resultStyle.paddingBottom) : 0;
      const entryChrome = controlsChrome + resultInsets + (firstGroupHeading?.offsetHeight ?? 0);
      const entryMinimum = entryPane ? Math.ceil(entryChrome + editorFloor + rowReserve) : paneGeometry.entryMinimum;
      const componentMinimum = Math.ceil((header?.offsetHeight ?? (coarse ? 50 : 34))
        + (parent?.offsetHeight ?? 0) + componentContentMinimum);
      const separator = root.querySelector<HTMLElement>("[data-panel-resize-handle-id]")?.offsetHeight ?? 5;
      // Expand the scrollable stack instead of scaling away either pane's usable minimum.
      const restoreMinimum = coarse ? 44 : 32;
      const stackedComponentMinimum = !compact && componentsCollapsed ? restoreMinimum : componentMinimum;
      const requiredStack = Math.ceil((entryMinimum + stackedComponentMinimum) / .96) + separator;
      const stackMinimum = compact ? 0 : Math.max(height, requiredStack);
      const available = Math.max(1, (compact ? height : stackMinimum) - (compact ? 0 : separator));
      const entryPercent = compact ? paneGeometry.entryPercent : Math.ceil(entryMinimum / available * 100);
      const collapsedPercent = compact ? paneGeometry.collapsedPercent
        : Math.max(1, Math.ceil(restoreMinimum / available * 100));
      const desiredComponentPercent = Math.ceil(componentMinimum / available * 100);
      const componentPercent = compact ? paneGeometry.componentPercent
        : Math.max(collapsedPercent + 1, componentsCollapsed
          ? Math.min(desiredComponentPercent, 100 - entryPercent) : desiredComponentPercent);
      const editorMaximum = Math.max(editorFloor,
        Math.min(320, Math.floor((entryPane?.clientHeight ?? height) - entryChrome - rowReserve)));
      const outerOverflow = compact ? (entryPane ? entryMinimum : componentMinimum) > height : requiredStack > height;
      const next = { entryPercent, componentPercent, collapsedPercent, stackMinimum,
        entryMinimum, componentMinimum, editorMaximum, outerOverflow };
      setPaneGeometry(previous => previous.entryPercent === next.entryPercent
        && previous.componentPercent === next.componentPercent && previous.collapsedPercent === next.collapsedPercent
        && previous.stackMinimum === next.stackMinimum && previous.entryMinimum === next.entryMinimum
        && previous.componentMinimum === next.componentMinimum && previous.editorMaximum === next.editorMaximum
        && previous.outerOverflow === next.outerOverflow ? previous : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const element of [viewport, entryPane, controls, editor, firstEditorControl, summary, results, firstGroupHeading, header, parent]) {
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [compact, coarse, componentContentMinimum, componentsCollapsed, inspected?.id, navigation.tab, project?.id, project?.groups,
    paneGeometry.entryMinimum, paneGeometry.entryPercent, paneGeometry.componentPercent, paneGeometry.collapsedPercent]);
  const paneStyle = {
    "--browser-stack-min-height": `${paneGeometry.stackMinimum}px`,
    "--browser-entry-min-height": `${paneGeometry.entryMinimum}px`,
    "--browser-components-min-height": `${paneGeometry.componentMinimum}px`,
    "--entry-filter-editor-max-height": `${paneGeometry.editorMaximum}px`,
  } as CSSProperties;
  const chooser = useRef<ComponentChooser>(null);
  const assignments = inspected?.visible && !inspected.trajectory && inspected.current_artifact_id && ligandActions?.entryId === inspected.id ? ligandActions : undefined;
  const components = <section className="component-pane" aria-label="Component browser">
    <div className="component-pane-header">
      <h3 ref={paneHeading} tabIndex={-1}>Components</h3>
      {!compact ? <IconButton label="Collapse components" onClick={() => componentPanel.current?.collapse()}><ChevronDown size={15} /></IconButton> : null}
    </div>
    {inspected ? <div className="component-parent" data-inspected-entry-id={inspected.id}>
      <span title={inspected.name}>{inspected.name}</span>
      {!inspected.visible ? <small>Parent hidden</small> : null}
      {!displayedIds.has(inspected.id) || collapsedGroups.has(inspected.group_id ?? "ungrouped") ? <small>Outside displayed entry list</small> : null}
      {assignments ? <LigandDesignationControls {...assignments} componentChooser={chooser} /> : null}
    </div> : null}
    {project && inspected?.visible && inspected.current_artifact_id ? <StructureHierarchy
      projectId={project.id} entry={inspected} selection={selection}
      onAssignLigand={assignments ? (id, label, button) => chooser.current?.open(id, label, button) : undefined}
      onSelect={onSelectHierarchy} onSelectResidue={onSelectResidue} onVisibility={onHierarchyVisibility} onFocusFallback={() => paneHeading.current?.focus()} onMinimumHeight={setComponentContentMinimum} />
      : <p className="empty-label">{inspected && !inspected.visible ? "Include this entry to browse components." : inspected ? "No normalized structure available" : "Choose an entry to browse components"}</p>}
  </section>;
  return <section ref={browserRoot} className="panel-content project-browser" aria-label="Project browser"
      style={paneStyle} data-pane-overflow={paneGeometry.outerOverflow || undefined}>
      <DockHeading className="panel-header">
        <div>
          <span className="panel-eyebrow">Project</span>
          <h2>Structures</h2>
        </div>
        {actions.onNewMolecule ? <button type="button" disabled={!project || actions.busy} onClick={actions.onNewMolecule}>New molecule</button> : null}
        {onCollapse ? (
          <IconButton label="Collapse project browser" onClick={onCollapse}>
            <ChevronLeft size={17} />
          </IconButton>
        ) : null}
      </DockHeading>
    {compact ? <>
      <div className="browser-tabs" role="tablist" aria-label="Project navigation">
        {(["entries", "components"] as const).map(tab => <button key={tab} type="button" role="tab"
          id={`browser-${tab}-tab`} aria-selected={navigation.tab === tab} aria-controls={`browser-${tab}-panel`}
          tabIndex={navigation.tab === tab ? 0 : -1}
          onKeyDown={event => { if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
            event.preventDefault(); const next = event.key === "Home" ? "entries" : event.key === "End" ? "components" : tab === "entries" ? "components" : "entries";
            navigation.setTab(next); document.getElementById(`browser-${next}-tab`)?.focus();
          } }} onClick={() => navigation.setTab(tab)}>{tab === "entries" ? "Entries" : "Components"}</button>)}
      </div>
      {(["entries", "components"] as const).map(tab => <div key={tab} id={`browser-${tab}-panel`}
        role="tabpanel" aria-labelledby={`browser-${tab}-tab`} className="browser-tab-panel" hidden={navigation.tab !== tab}>
        {navigation.tab === tab ? tab === "entries" ? entryList : components : null}
      </div>)}
    </> : <div className="browser-panes-viewport"><PanelGroup direction="vertical" id="project-navigation-panels" onLayout={setBrowserLayout}>
      <Panel id="entry-list-panel" defaultSize={browserLayout[0]} minSize={paneGeometry.entryPercent}>{entryList}</Panel>
      <PanelResizeHandle className="resize-handle vertical" aria-label="Resize entries and components" />
      <Panel id="component-browser-panel" ref={componentPanel} defaultSize={browserLayout[1]}
        minSize={paneGeometry.componentPercent} collapsible collapsedSize={paneGeometry.collapsedPercent} onCollapse={() => setComponentsCollapsed(true)} onExpand={() => setComponentsCollapsed(false)}>
        {componentsCollapsed ? <button type="button" className="component-restore" onClick={() => componentPanel.current?.expand()}><ChevronUp size={15} /> Components</button> : components}
      </Panel>
    </PanelGroup></div>}
    <EntryDetails onTrajectoryFiles={actions.busy ? undefined : actions.onTrajectoryFiles} entry={project?.entries.find(entry => entry.id === detailsEntryId)} onClose={() => setDetailsEntryId(null)}
      onReturnFocus={() => {
        const origin = detailsReturn.current;
        if (!origin || useNavigationStore.getState().projectId !== origin.projectId) return;
        const launcher = origin.launcher?.isConnected ? origin.launcher
          : document.querySelector<HTMLElement>(`[data-entry-id="${origin.entryId}"] .entry-menu-trigger`);
        if (launcher?.isConnected) launcher.focus();
        else paneHeading.current?.focus();
      }} />
  </section>;
}
