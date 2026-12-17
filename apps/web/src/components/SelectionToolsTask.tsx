import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Project, Selection, SelectionGranularity, StructureProjection } from "../api/types";
import type { SelectionOperationSession, SelectionOperationCompute, SelectionOperationRequest } from "../selection/operationSession";
import { useSelectionStore } from "../store/selection";
import { isCompleteProjection, structureQueryKey } from "../structures/query";
import { SelectionTools, type SelectionToolsDraft, type SelectionToolsProps } from "./SelectionTools";

export interface SelectionToolsTaskProps {
  session: SelectionOperationSession;
  compute: SelectionOperationCompute;
  project: Project | undefined;
  open: boolean;
  visit: object;
  onClose: () => void;
  beforeOperation?: () => boolean;
  onPicking: (granularity: SelectionGranularity) => void;
  onReturnFocus?: (visit: object) => void;
  onKeyboardExit?: (visit: object) => void;
  onShowMeasurements?: (launcher: HTMLButtonElement) => void;
  noticeVisible?: boolean;
}

function cachedCounts(client: QueryClient, project: Project | undefined, selection: Selection, selectionProjectId: string | null): SelectionToolsProps["counts"] {
  const counts = { atoms: selection.atoms.length, structures: new Set(selection.atoms.map(reference => reference.structure_id)).size };
  const unavailable = { ...counts, residues: null, chains: null };
  if (!selection.atoms.length) return { ...counts, residues: 0, chains: 0 };
  if (!project || selectionProjectId !== project.id) return unavailable;
  const entries = new Map(project.entries.map(entry => [entry.id, entry]));
  if (entries.size !== project.entries.length) return unavailable;
  const references = new Set(selection.atoms.map(reference => JSON.stringify([reference.structure_id, reference.atom_id])));
  if (references.size !== selection.atoms.length) return unavailable;
  const grouped = new Map<string, number[]>();
  for (const reference of selection.atoms) {
    if (!Number.isSafeInteger(reference.atom_id)) return unavailable;
    const ids = grouped.get(reference.structure_id) ?? [];
    ids.push(reference.atom_id); grouped.set(reference.structure_id, ids);
  }
  const selectedResidues = new Set<string>(), selectedChains = new Set<string>();
  for (const [entryId, selectedIds] of grouped) {
    const entry = entries.get(entryId);
    if (!entry?.visible || !entry.current_artifact_id) return unavailable;
    const state = client.getQueryState<StructureProjection>(structureQueryKey(project.id, entryId, entry.current_artifact_id));
    const projection = state?.status === "success" ? state.data : undefined;
    if (!isCompleteProjection(projection, entryId, entry.current_artifact_id)) return unavailable;
    const structure = projection.structure;
    const canonicalIds = new Set(entry.atom_ids);
    if (canonicalIds.size !== entry.atom_ids.length || !entry.atom_ids.every(Number.isSafeInteger)
      || structure.atoms.length !== canonicalIds.size) return unavailable;
    const atoms = new Map(structure.atoms.map(atom => [atom.id, atom]));
    const residues = new Map(structure.residues.map(residue => [residue.id, residue]));
    const chains = new Map(structure.chains.map(chain => [chain.id, chain]));
    if (atoms.size !== structure.atoms.length || residues.size !== structure.residues.length || chains.size !== structure.chains.length
      || structure.atoms.some(atom => !Number.isSafeInteger(atom.id) || !canonicalIds.has(atom.id) || (atom.residue_id !== null && !residues.has(atom.residue_id)))
      || structure.residues.some(residue => !Number.isSafeInteger(residue.id) || !chains.has(residue.chain_id))
      || structure.chains.some(chain => !Number.isSafeInteger(chain.id))) return unavailable;
    for (const id of selectedIds) {
      const atom = atoms.get(id);
      if (!canonicalIds.has(id) || !atom) return unavailable;
      if (atom.residue_id === null) continue;
      const residue = residues.get(atom.residue_id);
      if (!residue || !chains.has(residue.chain_id)) return unavailable;
      selectedResidues.add(JSON.stringify([entryId, residue.id]));
      selectedChains.add(JSON.stringify([entryId, residue.chain_id]));
    }
  }
  return { ...counts, residues: selectedResidues.size, chains: selectedChains.size };
}

/** Mounted once per explicit tool visit; form/progress work stays below App. */
export function SelectionToolsTask(props: SelectionToolsTaskProps) {
  const { session, project } = props;
  const projectId = project?.id;
  const client = useQueryClient();
  const snapshot = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const selection = useSelectionStore(state => state.selection);
  const selectionProjectId = useSelectionStore(state => state.projectId);
  const pickingGranularity = useSelectionStore(state => state.pickingGranularity);
  const [draft, setDraft] = useState<SelectionToolsDraft>({ mode: "replace", field: "atom_name", value: "", distance: "4", distanceGranularity: "atom" });
  const [cancelled, setCancelled] = useState<typeof snapshot | null>(null);
  const cacheVersion = useRef(0);
  const subscribeCache = useCallback((notify: () => void) => {
    if (!props.open || !projectId) return () => {};
    return client.getQueryCache().subscribe(event => {
      if (event.type !== "removed" && (event.type !== "updated" || !["success", "error", "setState"].includes(event.action.type))) return;
      const key = event.query.queryKey as readonly unknown[];
      const projectUpdate = key[0] === "project" && key[1] === projectId;
      if (!projectUpdate) {
        const canonical = useSelectionStore.getState();
        if (key[0] !== "structure" || key[1] !== projectId || canonical.projectId !== projectId
          || !canonical.selection.atoms.some(reference => reference.structure_id === key[2])) return;
        const currentProject = client.getQueryData<Project>(["project", projectId]);
        if (!currentProject?.entries.some(entry => entry.visible && entry.id === key[2] && entry.current_artifact_id === key[3])) return;
      }
      cacheVersion.current++; notify();
    });
  }, [client, projectId, props.open]);
  const readCacheVersion = useCallback(() => cacheVersion.current, []);
  const sourceVersion = useSyncExternalStore(subscribeCache, readCacheVersion, readCacheVersion);
  const counts = useMemo(() => {
    // Current cache publications invalidate facts without adding source observers.
    void sourceVersion;
    if (!props.open) return { atoms: selection.atoms.length, structures: new Set(selection.atoms.map(reference => reference.structure_id)).size, residues: null, chains: null };
    const current = project ? client.getQueryData<Project>(["project", project.id]) : undefined;
    return cachedCounts(client, current?.id === project?.id ? current : undefined, selection, selectionProjectId);
  }, [client, project, selection, selectionProjectId, sourceVersion, props.open]);
  const closeReceipt = useRef<object | null>(null);
  const renderedTicket = snapshot.ticket;
  const currentRender = () => props.open && renderedTicket !== null && renderedTicket.projectId === project?.id
    && useSelectionStore.getState().projectId === project?.id && session.snapshot().ticket === renderedTicket;
  const permitted = () => {
    if (!currentRender()) return false;
    const before = session.snapshot();
    if (props.beforeOperation?.() === false) return false;
    return session.snapshot() === before && currentRender();
  };
  const retire = (checkPrerequisites = false) => {
    if (!(checkPrerequisites ? permitted() : currentRender())) return null;
    const before = session.snapshot(), ticket = session.retireIntent(), after = session.snapshot();
    return ticket !== null && after.ticket === ticket && after.generation === before.generation + 1 && after.phase === "idle" ? after : null;
  };
  const run = (request: SelectionOperationRequest) => {
    if (permitted() && renderedTicket) void session.run(renderedTicket, request, props.compute);
  };
  const progress = snapshot.progress ? { ...snapshot.progress, stage: snapshot.progress.stage === "loading" ? "Loading selection inputs…"
    : snapshot.progress.stage === "preparing" ? "Preparing selection inputs…" : "Computing selection…" } : null;
  const message = snapshot.phase === "succeeded" && snapshot.resultCount !== null ? `Selected ${snapshot.resultCount} ${snapshot.resultCount === 1 ? "atom" : "atoms"}.`
    : snapshot.phase === "failed" ? "Selection unchanged." : cancelled === snapshot ? "Selection operation cancelled." : null;
  return <SelectionTools open={props.open} visit={props.visit} draft={draft} counts={counts} noticeVisible={props.noticeVisible}
    hasEntries={Boolean(project?.entries.some(entry => entry.visible))} pickingGranularity={pickingGranularity} busy={snapshot.phase === "running"} operationGeneration={snapshot.generation}
    progress={progress} message={message} error={snapshot.error} onShowMeasurements={props.onShowMeasurements}
    onDraftChange={next => { const after = retire(); if (after && session.snapshot() === after) setDraft(previous => session.snapshot() === after ? next : previous); }}
    onPicking={granularity => { const after = retire(true); if (after && session.snapshot() === after) props.onPicking(granularity); }}
    onClear={() => { const after = retire(true); if (after && session.snapshot() === after) useSelectionStore.getState().clear(); }}
    onInvert={() => run({ kind: "invert" })} onExpand={granularity => run({ kind: "expand", granularity })}
    onPredicate={(field, value, mode) => run({ kind: "predicate", field, value, mode })}
    onWithin={(distance, granularity, mode) => run({ kind: "within", distance, granularity, mode })}
    onCancel={() => {
      const before = session.snapshot();
      if (!props.open || !renderedTicket || before.ticket !== renderedTicket || before.generation !== snapshot.generation
        || before.phase !== "running") return;
      session.cancel();
      const after = session.snapshot();
      if (after.ticket === renderedTicket && after.generation === before.generation + 1 && after.phase === "idle") setCancelled(after);
    }}
    onClose={() => {
      const before = session.snapshot();
      if (!props.open || before.ticket !== renderedTicket) return;
      if (renderedTicket === null) {
        if (before !== snapshot || (before.phase !== "closed" && before.phase !== "inactive")) return;
      } else {
        session.close(); const after = session.snapshot();
        if (after.generation !== before.generation + 1 || after.ticket !== null || after.phase !== "closed") return;
      }
      closeReceipt.current = props.visit; props.onClose();
    }}
    onReturnFocus={visit => { if (closeReceipt.current !== visit || visit !== props.visit) return; closeReceipt.current = null; props.onReturnFocus?.(visit); }}
    onKeyboardExit={visit => { if (props.open && visit === props.visit) props.onKeyboardExit?.(visit); }} />;
}
