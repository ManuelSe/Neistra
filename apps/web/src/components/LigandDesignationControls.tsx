import { WindowFrame } from "./WindowFrame";
import { ChemistryDetails, type ChemistryAction } from "./ChemistryDetails";
import { useChemistry } from "./useChemistry";
import { drawingChemistryLabel } from "./ligandChemistryLabel";
import { workspaceEntries } from "../structures/workspace";
import * as Dialog from "@radix-ui/react-dialog";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Hexagon, Pencil, Plus, LoaderCircle, RotateCw, X } from "lucide-react";
import { useEffect, useImperativeHandle, useId, type Ref, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../api/client";
import type { Entry, Project } from "../api/types";
import { sourceKey, designationKey, inventoryOptions, currentInventory, transientOccurrenceCounts, PAGE_SIZE,
  depictionOptions, currentDepiction, currentDesignatedCandidate, useDesignatedLigandContext, useInventoryQualification,
  type LigandInventoryOwner, type DesignatedLigandContext, type InventoryQualification } from "../ligands/presentation";
import type { AssignmentAction, LigandCandidate, LigandCandidateView, LigandCandidatesRead, LigandDepictionRead } from "../ligands/types";
import { IconButton } from "./IconButton";
import "./ligand-designation.css";

export interface ComponentChooser {
  open: (id: string, label: string, button: HTMLButtonElement) => void;
}
interface ChoiceIntent {
  action?: AssignmentAction;
  component?: { id: string; label: string };
  target?: string;
  button: HTMLButtonElement;
}

export interface LigandDesignationControlsProps {
  componentChooser?: Ref<ComponentChooser>;
  ligandEpoch?: number;
  project: Project;
  entryId: string | null;
  onInspectEntry: (id: string) => void;
  pausedReason: string | null;
  busy: boolean;
  onOpenChoices?: () => void;
  inventoryOwner?: LigandInventoryOwner;
  context?: DesignatedLigandContext;
  informationHeader?: boolean;
  onChemistry?: ChemistryAction;
  outsideCurrentFilters?: boolean;
  onPublication?: () => void;
  ownsContext?: () => boolean;
  onDesignate: (entry: Entry, candidateKey: string | null, inputHash?: string, ownsAttempt?: () => boolean, action?: AssignmentAction) => Promise<void | "current" | "superseded">;
}

function locationLabel(candidate: LigandCandidate) {
  return candidate.locations.map(location => {
    const number = location.author_number === null ? `residue ${location.residue_id}`
      : `${location.author_number}${location.insertion_code ?? ""}`;
    const chain = location.chain_name ? `chain ${location.chain_name}`
      : location.chain_id === null ? "" : `chain #${location.chain_id}`;
    return `${location.residue_name} ${number}${chain ? ` · ${chain}` : ""}`;
  }).join("; ") || "Location not recorded";
}

function candidateLabel(candidate: LigandCandidate) {
  const location = locationLabel(candidate);
  return location === candidate.label ? candidate.label : `${candidate.label} · ${location}`;
}

function readableReason(reason: string | null | undefined) {
  const labels: Record<string, string> = {
    manual_boundary_correction: "Manual correction. Check all residues before assigning this molecule.",
    previous_designation_membership_missing: "The previous molecule has no recorded atoms.",
    designated_instance_merged: "The molecule joined another structure.",
    designated_instance_split_or_ambiguous: "The molecule split or its boundary became ambiguous.",
    designated_instance_removed: "The molecule was deleted.",
    designated_instance_boundary_unresolved: "The molecule boundary could not be verified.",
    designated_instance_new_members_unanchored: "New atoms could not be linked to this assignment.",
    depiction_cache_capacity: "The stored depiction limit has been reached.",
    depiction_output_too_large: "This depiction exceeds the supported image size.",
    depiction_work_busy: "Other depictions are being prepared.",
    depiction_generation_failed: "A 2D depiction could not be prepared.",
    chemical_representation_not_qualified: "The available chemistry cannot support a reliable depiction.",
    reference_depiction_not_qualified: "No verified reference drawing is available for this instance.",
    depiction_not_applicable: "A ligand drawing is unavailable for this type of instance.",
    candidate_boundary_not_selectable: "A complete selectable molecule boundary is unavailable.",
    cross_boundary_link_unqualified: "This instance has a covalent or unverified link outside its boundary.",
    polymer_boundary_unsupported: "A polymer chain cannot be designated as a ligand instance.",
    alternate_sites_unresolved: "The alternate atom sites leave the instance boundary unresolved.",
    source_boundary_unresolved: "The source does not identify a complete instance.",
    source_instance_requires_deliberate_choice: "The source identifies this instance for manual choice.",
    water_manual_choice: "Water instance available for manual choice.",
    monoatomic_ion_manual_choice: "Monoatomic ion available for manual choice.",
    verified_metal_coordination: "The source verifies the metal coordination link.",
  };
  return reason ? labels[reason] ?? reason.replaceAll("_", " ") : "A reliable 2D depiction is unavailable.";
}

function occurrenceReadout(candidate: LigandCandidate): { text: string; detail: string } {
  const count = candidate.occurrence_count;
  if (count !== null && Number.isSafeInteger(count) && count > 0) {
    if (candidate.occurrence_basis === "qualified_representation_v1") {
      return { text: `${count} matching representation${count === 1 ? "" : "s"} in this entry`,
        detail: "Counted across this entry using the same qualified molecular representation." };
    }
    if (candidate.occurrence_basis === "verified_source_entity_v1") {
      return { text: `${count} source instance${count === 1 ? "" : "s"} in this entry`,
        detail: "Counted across this entry using the same verified source entity." };
    }
  }
  const reasons: Record<string, string> = {
    occurrence_inventory_incomplete: "The complete entry inventory is unavailable.",
    occurrence_boundary_not_qualified: "A complete molecule boundary could not be qualified for this count.",
    occurrence_representation_unsupported: "The available molecular representation cannot support this count.",
    occurrence_capacity: "This entry exceeds the supported occurrence-count bounds.",
    occurrence_work_busy: "Other molecular work prevented this occurrence count.",
    occurrence_work_limit: "The occurrence count reached its work limit. Retry counts to try again.",
    occurrence_candidate_limit: "This entry exceeds the supported candidate-count bounds.",
    occurrence_atom_limit: "This entry exceeds the supported atom-count bounds.",
    occurrence_not_applicable: "An occurrence count is not applicable to this instance.",
    occurrence_representation_incomplete: "The molecular representation is incomplete for this count.",
    occurrence_source_identity_unavailable: "A verified source identity is unavailable for this count.",
  };
  return { text: "Occurrence count unavailable", detail: reasons[candidate.occurrence_reason ?? ""]
    ?? "An entry-wide occurrence count could not be qualified for this instance." };
}

const originalRecovery = "The original file could not be verified. Reimport the structure, then choose the new entry.";
const molecularRecovery = "A molecular file could not be verified. Reimport the structure, then choose the new entry.";
const changedChoiceRecovery = "The structure changed and this ligand choice needs review. Choose an instance again or clear the choice.";
const inventoryRetry = "Ligand instances could not be loaded. Try again.";

function designationRecovery(entry: Entry): string | null {
  const designation = entry.ligand_designation;
  if (designation.status !== "stale" && designation.status !== "unresolved") return null;
  if (designation.reason_code === "original_ligand_source_unavailable") return originalRecovery;
  if (designation.status === "stale") return changedChoiceRecovery;
  if (designation.reason_code === "molecular_boundary_not_qualified") {
    return "A complete ligand instance could not be established. Review the current instances or leave this entry unassigned.";
  }
  return designation.reason_code
    ? "The molecular source could not be checked. The ligand choice remains unassigned." : null;
}

function inventoryFailure(error: unknown, entry: Entry): string {
  if (error === "source_conflict" || (error instanceof ApiError && error.status === 409 && error.code === "structure_artifact_conflict")) {
    return "The structure input changed. Reload the page, then review the ligand choice for the current structure.";
  }
  if (error === "artifact_unavailable" || (error instanceof ApiError && ["artifact_integrity_error", "artifact_not_found"].includes(error.code))) {
    return entry.ligand_designation.reason_code === "original_ligand_source_unavailable"
      ? originalRecovery : molecularRecovery;
  }
  return inventoryRetry;
}

export function LigandDesignationControls(props: LigandDesignationControlsProps) {
  const choices = useMemo(() => workspaceEntries(props.project.entries), [props.project.entries]);
  const entry = choices.find(item => item.id === props.entryId);
  const names = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of choices) counts.set(item.name, (counts.get(item.name) ?? 0) + 1);
    return new Map(choices.map(item => [item.id,
      `${item.name}${counts.get(item.name)! > 1 ? ` (${item.id})` : ""}`]));
  }, [choices]);
  if (props.componentChooser) return entry ? <div className="component-ligands" role="group" aria-label="Ligand assignments">
    <EntryDesignation key={sourceKey(props.project, entry)} {...props} entry={entry} />
  </div> : null;
  return <section className="ligand-designation-controls" aria-label="Ligand of interest">
    <div className="ligand-designation-heading"><Hexagon size={15} aria-hidden="true" /><strong>Ligand of interest</strong></div>
    <label className="ligand-entry-choice">Entry<select value={entry?.id ?? ""}
      onChange={event => { if (event.target.value) props.onInspectEntry(event.target.value); }}>
      <option value="">Choose an entry</option>
      {choices.map(item => <option key={item.id} value={item.id}>{names.get(item.id)}</option>)}
    </select></label>
    {entry && props.informationHeader && props.outsideCurrentFilters
      ? <p className="ligand-designation-notice">Outside current filters</p> : null}
    {entry ? <EntryDesignation key={sourceKey(props.project, entry)} {...props} entry={entry} />
      : <p className="ligand-designation-empty">{choices.length ? "Choose an entry to inspect its ligand choice." : "Include an entry to inspect its ligand."}</p>}
  </section>;
}

function EntryDesignation(props: LigandDesignationControlsProps & { entry: Entry }) {
  return props.context ? <EntryDesignationContent {...props} designatedContext={props.context} /> : <EntryDesignationReader {...props} />;
}
function EntryDesignationReader(props: LigandDesignationControlsProps & { entry: Entry }) {
  const context = useDesignatedLigandContext({ project: props.project, entryId: props.entry.id, pausedReason: props.pausedReason,
    owner: props.inventoryOwner, depiction: !!props.informationHeader, onPublication: props.onPublication });
  return <EntryDesignationContent {...props} designatedContext={context} />;
}
function EntryDesignationContent({ componentChooser, ligandEpoch, project, entry, pausedReason, busy, onDesignate, onOpenChoices, ownsContext,
  designatedContext, informationHeader, onPublication, onChemistry }: LigandDesignationControlsProps & { entry: Entry; designatedContext: DesignatedLigandContext }) {
  const designation = entry.ligand_designation;
  const context = `${sourceKey(project, entry)}:${designationKey(entry)}`;
  // Returning to the same durable choice is a new visit, not a restoration of
  // an earlier attempt's failure or authority to close the current dialog.
  const mutationContext = useRef({ context });
  if (mutationContext.current.context !== context) mutationContext.current = { context };
  const visit = mutationContext.current;
  const [intent, setIntent] = useState<(ChoiceIntent & { owner: typeof visit; epoch?: number }) | null>(null);
  const open = !!intent && (!intent.action || (intent.owner === visit && intent.epoch === ligandEpoch));
  const openRef = useRef(false);
  const chooserVisit = useRef({});
  const changeOpen = (next: boolean) => {
    if (next || openRef.current !== next) chooserVisit.current = {};
    openRef.current = next;
    if (!next) setIntent(null);
  };
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<{ visit: typeof visit; message: string } | null>(null);
  const error = failure?.visit === visit ? failure.message : null;
  const trigger = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);
  const submitting = useRef(false);
  const source = sourceKey(project, entry);
  const current = useRef({ context, source, pausedReason, busy });
  current.current = { context, source, pausedReason, busy };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const fallbackQualification = useInventoryQualification(project, entry, designatedContext.owner);
  const matchingContext = designatedContext.key === context;
  const qualification = matchingContext ? designatedContext.qualification : fallbackQualification;
  const inventory = !matchingContext || designatedContext.error || qualification.blocked ? undefined : currentInventory(designatedContext.inventory, project, entry);
  const designated = currentDesignatedCandidate(inventory, project, entry);
  const text = designation.status === "resolved" ? designated?.label ?? "Ligand designated"
    : designation.status === "cleared" ? "Left unassigned"
      : designation.status === "stale" ? "Ligand choice needs review"
        : designation.status === "selection_required" ? "Choose a ligand"
          : designation.status === "not_applicable" ? "No likely ligand"
            : "Ligand not assessed";
  const blocked = pausedReason ?? (busy || pending ? "Another change is being saved." : null);
  const recovery = (matchingContext && designatedContext.error) || qualification.blocked
    ? inventoryFailure((matchingContext ? designatedContext.error : undefined) ?? qualification.error, entry) : designationRecovery(entry);
  const assignments = entry.ligand_assignments ?? [];
  const multiple = assignments.length > 1;
  const assigned = designation.status === "resolved" || designation.status === "stale";
  const assignmentRows = useMemo(() => {
    const candidates = new Map(inventory?.assigned_candidates?.map(candidate => [candidate.atom_ids.join(","), candidate]));
    const counts = new Map<string, number>();
    const rows = (entry.ligand_assignments ?? []).map((item, index) => {
      const candidate = item.status === "resolved" && item.source_artifact_id === entry.current_artifact_id && item.atom_ids.length
        ? candidates.get(item.atom_ids.join(",")) : undefined;
      const label = candidate ? candidateLabel(candidate) : `Ligand ${index + 1}`;
      counts.set(label, (counts.get(label) ?? 0) + 1);
      return { item, label, active: item.instance_id === designation.instance_id };
    });
    return rows.map((row, index) => counts.get(row.label) === 1 ? row
      : { ...row, label: `${row.label} · assignment ${index + 1}` });
  }, [inventory, entry, designation]);
  const launch = (choice: ChoiceIntent) => {
    if (!mounted.current || (choice.action && !pausedReason && ownsContext && !ownsContext())) return;
    onOpenChoices?.(); setFailure(null); changeOpen(true); setIntent({ ...choice, owner: visit, epoch: ligandEpoch });
  };
  useImperativeHandle(componentChooser, () => ({
    open: (id, label, button) => launch({ button, action: { action: "assign" }, component: { id, label } }),
  }));
  const [removed, setRemoved] = useState<{ id: string; revision: number } | null>(null);
  const fallback = removed && project.revision === removed.revision && !assignments.some(item => item.instance_id === removed.id)
    ? assignmentRows.find(row => row.active) : undefined;
  const perform = async (candidateKey: string | null, inputHash?: string, action?: AssignmentAction) => {
    if (submitting.current || mutationContext.current !== visit || current.current.context !== context
      || current.current.pausedReason || current.current.busy || (ownsContext && !ownsContext())) return;
    const chooserOwner = chooserVisit.current;
    const ownsAttempt = () => mounted.current && chooserVisit.current === chooserOwner
      && current.current.source === source && (!ownsContext || ownsContext());
    submitting.current = true;
    setPending(true); setFailure(null);
    try {
      const outcome = action ? await onDesignate(entry, candidateKey, inputHash, ownsAttempt, action)
        : await onDesignate(entry, candidateKey, inputHash, ownsAttempt);
      if (!ownsAttempt()) return;
      if (outcome === "superseded") {
        if (mutationContext.current === visit) setFailure({ visit,
          message: "The project changed while saving. Review the current ligand choice." });
      } else if (outcome === "current" || mutationContext.current === visit) {
        setRemoved(action?.action === "remove" && action.instance_id === designation.instance_id
          ? { id: action.instance_id, revision: project.revision + 1 } : null);
        changeOpen(false);
      }
    } catch (error) {
      if (mounted.current && mutationContext.current === visit && current.current.context === context
        && ownsAttempt()) {
        setFailure({ visit, message: error instanceof Error ? error.message : "The ligand choice could not be saved. Try again." });
        throw error;
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setPending(false);
    }
  };
  return <>
    <div className="ligand-designation-summary">
      {multiple ? <strong>Assigned ligands ({assignments.length})</strong> : <>
        <span className="ligand-designation-current" title={designated ? locationLabel(designated) : text}>
          <strong>{componentChooser && assigned ? "Ligand · " : ""}{text}</strong>
          {designation.status === "resolved" && designated ? <span>{locationLabel(designated)}</span> : null}
        </span>
        <button ref={trigger} type="button" className="secondary-button" aria-haspopup="dialog" aria-expanded={open && !intent?.action}
          aria-label={componentChooser ? assigned ? "Change ligand" : "Choose ligand" : undefined}
          onClick={event => launch({ button: event.currentTarget })}>{assigned ? "Change" : "Choose"}</button>
        <button type="button" className="ligand-designation-clear" disabled={Boolean(blocked) || designation.status === "cleared"}
          aria-label={componentChooser ? assigned ? "Clear ligand" : "Leave ligand unassigned" : undefined}
          title={blocked ?? "Leave this entry without a ligand of interest"}
          onClick={() => { trigger.current?.focus({ preventScroll: true }); void perform(null).catch(() => undefined); }}>
          {assigned ? "Clear" : "Leave unassigned"}
        </button>
      </>}
      {assigned || multiple ? <IconButton ref={multiple ? trigger : undefined} label="Assign ligand" aria-haspopup="dialog"
        onClick={event => launch({ button: event.currentTarget, action: { action: "assign" } })}><Plus size={16} /></IconButton> : null}
    </div>
    {multiple ? <div className="ligand-assignments" role="group" aria-label="Assigned ligands">
      {assignmentRows.map(({ item, active, label }) => {
        const id = item.instance_id;
        if (!id) return null;
        return <div key={id}>
          <div className="ligand-assignment">
            <button type="button" aria-pressed={active} disabled={item.status !== "resolved"} aria-disabled={Boolean(blocked)}
              title={label} onClick={() => { if (!active) void perform(null, undefined, { action: "activate", instance_id: id }).catch(() => undefined); }}>
              {active ? "Active" : "Activate"} {label}
            </button>
            <IconButton label={`Change ${label}`} aria-haspopup="dialog"
              onClick={event => launch({ button: event.currentTarget, action: { action: "change", instance_id: id }, target: label })}><Pencil size={14} /></IconButton>
            <IconButton label={`Remove ${label}`} disabled={Boolean(blocked)}
              onClick={() => { trigger.current?.focus(); void perform(null, undefined, { action: "remove", instance_id: id }).catch(() => undefined); }}><X size={16} /></IconButton>
          </div>
          {item.status === "stale" ? <p className="ligand-candidate-warning">{item.reason_code ? readableReason(item.reason_code) : "Needs review."} Change or remove this assignment.</p> : null}
        </div>;
      })}
    </div> : null}
    <span aria-live="polite" className="sr-only">{fallback ? `Active ligand: ${fallback.label}${fallback.item.status === "stale" ? ". Needs review." : ""}` : ""}</span>
    {informationHeader ? <DesignatedHeader project={project} busy={busy} onChemistry={onChemistry} entry={entry} candidate={designated} context={matchingContext ? designatedContext : undefined}
      pausedReason={pausedReason} onPublication={onPublication ?? designatedContext.onPublication}
      returnFocus={() => trigger.current?.focus({ preventScroll: true })} /> : null}
    {!multiple && recovery === changedChoiceRecovery && designation.reason_code ? <p className="ligand-candidate-warning">{readableReason(designation.reason_code)}</p> : null}
    {recovery && !(multiple && recovery === changedChoiceRecovery) ? <p className="ligand-candidate-warning" role={open ? undefined : "status"}>{recovery}</p> : null}
    {pausedReason ? <p className="ligand-designation-notice">Preview: ligand composition and 2D unavailable. {pausedReason}</p> : null}
    {pending ? <p className="ligand-designation-notice" role={open ? undefined : "status"}>Saving ligand choice…</p> : null}
    {error ? <p className="ligand-designation-error" role={open ? undefined : "alert"}>{error}</p> : null}
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      {open && intent ? <CandidateDialog intent={intent} project={project} entry={entry} pausedReason={pausedReason}
        busy={busy || pending} pending={pending} error={error} onUse={(key, hash) => perform(key, hash, intent.action)} ownsContext={ownsContext} qualification={qualification} designated={designated}
        onPublication={onPublication ?? designatedContext.onPublication} returnFocus={() => (intent.button.isConnected ? intent.button : trigger.current)?.focus({ preventScroll: true })} /> : null}
    </Dialog.Root>
  </>;
}

function CandidateDialog({ intent, project, entry, pausedReason, busy, pending, error, onUse, returnFocus, ownsContext, qualification, designated, onPublication }: {
  intent: ChoiceIntent; project: Project; entry: Entry; pausedReason: string | null; busy: boolean; pending: boolean;
  error: string | null; onUse: (key: string, hash: string) => Promise<void>; returnFocus: () => void;
  ownsContext?: () => boolean; qualification: InventoryQualification; designated?: LigandCandidate; onPublication?: () => void;
}) {
  const groupId = useId();
  const [{ offset, view }, setPage] = useState<{ offset: number; view: LigandCandidateView }>({ offset: 0, view: intent.component ? "all" : "likely" });
  const [chosen, setChosen] = useState<{ key: string; label: string; hash: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const pageContext = (page: number, filter: LigandCandidateView) =>
    JSON.stringify([sourceKey(project, entry), designationKey(entry), page, filter, Boolean(pausedReason)]);
  const currentPageContext = pageContext(offset, view);
  const visitRef = useRef({ context: currentPageContext });
  if (visitRef.current.context !== currentPageContext) visitRef.current = { context: currentPageContext };
  const visit = visitRef.current;
  const retrying = useRef<{ visit: typeof visit } | null>(null);
  const [countNotice, setCountNotice] = useState<{ visit: typeof visit; text: string } | null>(null);
  const client = useQueryClient();
  const scope = { offset, view };
  const options = inventoryOptions(project, entry, offset, qualification, view, intent.component?.id);
  const query = useQuery({ ...options,
    // A durable choice changes the response's designation fields, not its source
    // inventory. Keep verified rows mounted while checking the new query key.
    // Retained data from a failed check must never become a placeholder.
    placeholderData: (previous, previousQuery) => !qualification.blocked && previousQuery?.state.status === "success"
      && previousQuery.queryKey[11] === view && currentInventory(previous, project, entry, scope) ? previous : undefined,
  });
  // A failed recheck leaves cached data in the query. It no longer qualifies
  // composition, depictions or a commit until a current check succeeds.
  const inventory = query.isError || qualification.blocked ? undefined : currentInventory(query.data, project, entry, scope);
  const candidates = inventory?.candidates.filter(candidate => !intent.component || candidate.component_ids.includes(intent.component.id)) ?? [];
  const alreadyAssigned = new Set(inventory?.assigned_candidates?.map(candidate => candidate.candidate_key));
  const selectable = new Set(inventory?.selectable_candidate_keys);
  if (intent.action) for (const key of alreadyAssigned) selectable.delete(key);
  const candidateKeys = new Set(candidates.map(candidate => candidate.candidate_key));
  const currentDesignation = currentDesignatedCandidate(inventory, project, entry, scope)
    ?? (!query.isError && !qualification.blocked && query.isPending ? designated : undefined);
  const cards = candidates.map<{ candidate: LigandCandidate; pageNumber: number | null }>((candidate, index) => ({
    candidate, pageNumber: offset + index + 1,
  }));
  if (!intent.component && currentDesignation && !candidateKeys.has(currentDesignation.candidate_key)) {
    cards.unshift({ candidate: currentDesignation, pageNumber: null });
  }
  const active = useRef(true);
  const current = useRef({ project, entry, pausedReason, busy, inventory });
  current.current = { project, entry, pausedReason, busy, inventory };
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  // Query ownership retires page/source work. A preview uses separate disabled
  // slots so old observers detach without cancelling independent consumers.
  const drawings = useQueries({ queries: cards.map(({ candidate, pageNumber }, index) => depictionOptions(
    project, entry, inventory, candidate, !!pausedReason, index,
    !!inventory && candidate.potential_ligand && (pageNumber === null
      ? candidate.boundary_status === "qualified" || candidate.boundary_status === "source_instance"
      : selectable.has(candidate.candidate_key)),
  )) });
  const pages = inventory ? Math.ceil(inventory.total / PAGE_SIZE) : 0;
  const currentChosen = chosen && inventory && chosen.hash === inventory.input_hash
    && candidateKeys.has(chosen.key) && selectable.has(chosen.key) ? chosen : null;
  const recovery = query.isError || qualification.blocked ? inventoryFailure(query.error ?? qualification.error, entry) : designationRecovery(entry);
  const use = async () => {
    const latest = current.current;
    const state = client.getQueryState<LigandCandidatesRead>(options.queryKey);
    const checked = state?.status === "success" ? currentInventory(state.data, project, entry, scope) : undefined;
    if (!active.current || visitRef.current !== visit || !currentChosen || qualification.blocked || query.isPlaceholderData || latest.pausedReason || latest.busy
      || latest.entry.id !== entry.id || latest.entry.current_artifact_id !== entry.current_artifact_id
      || latest.project.id !== project.id || latest.inventory?.input_hash !== currentChosen.hash
      || checked?.input_hash !== currentChosen.hash || !checked.selectable_candidate_keys.includes(currentChosen.key)
      || !checked.candidates.some(candidate => candidate.candidate_key === currentChosen.key)) return;
    heading.current?.focus({ preventScroll: true });
    await onUse(currentChosen.key, currentChosen.hash).catch(() => undefined);
  };
  const ownsVisit = (owner: typeof visit, contextOwner: typeof ownsContext) => active.current
    && visitRef.current === owner && !current.current.pausedReason && (!contextOwner || contextOwner());
  const retryCounts = async () => {
    const latest = current.current;
    if (!ownsVisit(visit, ownsContext) || latest.busy || !transientOccurrenceCounts(latest.inventory)
      || retrying.current?.visit === visit || client.getQueryState(options.queryKey)?.fetchStatus === "fetching") return;
    const attempt = { visit };
    retrying.current = attempt;
    const requester = retryButton.current;
    const requestedFocus = document.activeElement === requester;
    setCountNotice(null);
    try {
      const result = await query.refetch({ cancelRefetch: false });
      if (!ownsVisit(visit, ownsContext)) return;
      const checked = result.isError ? undefined : currentInventory(result.data, project, entry, scope);
      setCountNotice({ visit, text: !checked ? "Occurrence counts could not be checked."
        : transientOccurrenceCounts(checked) ? "Occurrence counts remain unavailable. Retry counts to try again."
          : checked.candidates.some(candidate => candidate.occurrence_count !== null)
            ? "Occurrence counts updated." : "Occurrence counts are unavailable. See instance details." });
      if (requestedFocus && !transientOccurrenceCounts(checked)) requestAnimationFrame(() => {
        if (!ownsVisit(visit, ownsContext) || (requester?.isConnected && !requester.disabled)) return;
        const dialog = heading.current?.closest(".ligand-candidate-dialog");
        // The modal focus trap may replace a removed button with its container.
        // Deliberate focus on another control must remain untouched.
        if (document.activeElement !== requester && document.activeElement !== document.body
          && document.activeElement !== dialog) return;
        const selected = dialog?.querySelector<HTMLInputElement>('input[type="radio"]:checked:not(:disabled)');
        (selected ?? heading.current)?.focus({ preventScroll: true });
      });
    } finally {
      if (retrying.current === attempt) retrying.current = null;
    }
  };
  const changePage = (next: number, filter = view) => {
    const owner = { context: pageContext(next, filter) };
    visitRef.current = owner;
    setPage({ offset: next, view: filter });
    if (body.current) body.current.scrollTop = 0;
    if (filter !== view) return;
    requestAnimationFrame(() => {
      if (ownsVisit(owner, ownsContext)) heading.current?.focus({ preventScroll: true });
    });
  };
  return <Dialog.Portal><Dialog.Overlay className="dialog-overlay" /><Dialog.Content aria-modal="true" className="dialog-content ligand-candidate-dialog"
    onOpenAutoFocus={event => { event.preventDefault(); heading.current?.focus(); }}
    onCloseAutoFocus={event => {
      event.preventDefault();
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused !== document.body && focused.isConnected
        && !focused.hasAttribute("data-radix-focus-guard") && !focused.closest(".ligand-candidate-dialog")) return;
      returnFocus();
    }}>
    <WindowFrame name="Choose ligand of interest" kind="configuration" headingClass="ligand-candidate-header" closeLabel="Close ligand choices"
        title={<div><Dialog.Title ref={heading} tabIndex={-1}>Choose ligand of interest</Dialog.Title>
      <Dialog.Description>{entry.name} · {intent.component ? `${intent.component.label} · ` : ""}
        {intent.target ? `Replace ${intent.target}.` : intent.action ? "Assign and activate one complete molecule." : "Choose one exact instance."}</Dialog.Description></div>}>
    <div className="ligand-candidate-filter">
      <label><input type="checkbox" checked={view === "all"} disabled={busy || !!intent.component}
        onChange={event => changePage(0, event.target.checked ? "all" : "likely")} /> Show all</label>
      <span aria-live="polite" aria-atomic="true">{inventory && !query.isPlaceholderData
        ? view === "all" ? `${inventory.total} instance${inventory.total === 1 ? "" : "s"}`
          : `${inventory.total} likely ligand${inventory.total === 1 ? "" : "s"}` : ""}</span>
    </div>
    <div ref={body} className="ligand-candidate-body" aria-busy={query.isFetching}>
      {pausedReason ? <p className="ligand-candidate-warning">Preview: composition and 2D unavailable. Choices describe the committed entry. {pausedReason}</p> : null}
      {query.isPending ? <p className="ligand-candidate-loading" role="status"><LoaderCircle size={17} aria-hidden="true" /> Loading ligand instances…</p> : null}
      {query.isPlaceholderData ? <p className="ligand-candidate-loading" role="status"><LoaderCircle size={17} aria-hidden="true" /> Checking current choices…</p> : null}
      {recovery ? <div className="ligand-candidate-warning" role={query.isError || qualification.blocked ? "alert" : undefined}><p>{recovery}</p>
        {query.isError || qualification.blocked ? <button type="button" className="secondary-button" onClick={() => { void query.refetch({ cancelRefetch: false }); }}>Try again</button> : null}</div> : null}
      {!query.isError && !qualification.blocked && query.data && !inventory ? <p className="ligand-candidate-warning" role="alert">The ligand information no longer matches this entry. Close and reopen choices.</p> : null}
      {inventory && !inventory.total ? <p>{view === "all" ? "No instances found."
        : "No likely ligands found. Select Show all to see other instances."}</p> : null}
      {inventory?.warnings.length ? <details className="ligand-candidate-information"><summary>Input warnings ({inventory.warnings.length})</summary>
        <ul>{inventory.warnings.map((warning, i) => <li key={i}>{readableReason(warning)}</li>)}</ul></details> : null}
      <fieldset className="ligand-candidate-fieldset"><legend className="sr-only">Exact ligand instances</legend>
        <div className="ligand-candidate-grid">{cards.map(({ candidate, pageNumber }, index) => {
          const location = locationLabel(candidate);
          const label = `${candidateLabel(candidate)}${pageNumber === null ? "" : ` · instance ${pageNumber}`}`;
          const isCurrent = currentDesignation?.candidate_key === candidate.candidate_key;
          const inPage = pageNumber !== null;
          const canSelect = inPage && selectable.has(candidate.candidate_key);
          const isAssigned = alreadyAssigned.has(candidate.candidate_key);
          const unavailable = inPage && !canSelect && !isAssigned ? `${groupId}-boundary-${pageNumber}` : undefined;
          const Choice = inPage ? "label" : "div";
          const occurrence = occurrenceReadout(candidate);
          const drawing = drawings[index];
          const response = drawing.data;
          const currentDrawing = currentDepiction(response, entry, candidate, !!pausedReason);
          const imageSource = JSON.stringify([
            sourceKey(project, entry), view, offset, inventory?.input_hash, Boolean(pausedReason),
            candidate.candidate_key, currentDrawing?.input_hash, currentDrawing?.artifact?.id,
            currentDrawing?.artifact?.sha256, currentDrawing?.artifact?.download_url, drawing.isError,
          ]);
          return <DepictionRecovery key={candidate.candidate_key} source={imageSource} onPublication={onPublication}>{recovery =>
            <article className="ligand-candidate-card" data-checked={currentChosen?.key === candidate.candidate_key || undefined}>
            <Choice className={canSelect ? "ligand-candidate-choice" : undefined}><span className="ligand-candidate-choice-title">{inPage ? <input type="radio" name={groupId}
              aria-label={label} aria-describedby={unavailable} checked={currentChosen?.key === candidate.candidate_key}
              disabled={!canSelect || busy || Boolean(pausedReason)}
              onChange={() => { if (inventory) setChosen({ key: candidate.candidate_key, label, hash: inventory.input_hash }); }} /> : null}
              <span><strong>{candidate.label}</strong>{location !== candidate.label ? <span>{location}</span> : null}{inPage ? <small>Instance {pageNumber}</small> : null}</span></span>
              {isCurrent ? <span className="ligand-candidate-current">Current designation</span> : isAssigned ? <span className="ligand-candidate-current">Assigned ligand</span> : null}
              {candidate.reason_codes.includes("manual_boundary_correction") ? <span className="ligand-candidate-warning">{readableReason("manual_boundary_correction")}</span> : null}
              {candidate.potential_ligand ? <>
                <Depiction candidate={candidate} drawing={currentDrawing} pending={drawing.isFetching}
                  failed={drawing.isError} paused={Boolean(pausedReason)} recovery={recovery} />
                <span className="ligand-candidate-composition">{pausedReason ? "Composition unavailable during preview"
                  : candidate.formula ?? "Formula unavailable"}</span>
              </> : null}
              <span className="ligand-candidate-facts">{pausedReason ? "Atom counts unavailable during preview" : <>
                {candidate.molecular_weight !== null ? `MW ${candidate.molecular_weight.toFixed(2)} g/mol · ` : ""}
                {candidate.heavy_atom_count === null ? `${candidate.atom_ids.length} atom sites` : `${candidate.heavy_atom_count} heavy atoms`}
                {candidate.formal_charge !== null ? ` · charge ${candidate.formal_charge > 0 ? "+" : ""}${candidate.formal_charge}` : ""}
              </>}</span>
              {candidate.potential_ligand ? <span className="ligand-candidate-facts">{pausedReason ? "Occurrence count unavailable during preview" : occurrence.text}</span> : null}
            </Choice>
            <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
              {recovery.announcement ? `${recovery.announcement} ${label}.` : ""}
            </span>
            {unavailable ? <p id={unavailable} className="ligand-candidate-warning">{candidate.reason_codes.map(readableReason).join(" ")
              || "A complete selectable molecule boundary is unavailable."}</p> : null}
            {(drawing.isError || currentDrawing?.status === "busy" || recovery.failed) && !pausedReason ? <button type="button" className="ligand-candidate-retry"
              disabled={drawing.isFetching} onClick={event => {
                if (recovery.failed) {
                  if (recovery.retry()) {
                    const radio = event.currentTarget.closest("article")?.querySelector<HTMLInputElement>("input[type=radio]");
                    if (radio && !radio.disabled) radio.focus({ preventScroll: true });
                    else heading.current?.focus({ preventScroll: true });
                  }
                } else void drawing.refetch();
              }}><RotateCw size={14} aria-hidden="true" /> Retry 2D</button> : null}
            <details className="ligand-candidate-information"><summary>Instance details</summary><dl>
              <dt>Automatic classification</dt><dd>{candidate.potential_ligand ? "Likely ligand" : "Other instance"}</dd>
              <dt>Boundary</dt><dd>{candidate.boundary_status === "qualified" ? "Qualified molecule" : candidate.boundary_status === "source_instance" ? "Source-assigned instance" : "Unsupported boundary"}</dd>
              <dt>Components</dt><dd>{candidate.component_ids.join(", ") || "Not recorded"}</dd>
              <dt>Source</dt><dd>{entry.original_filename ?? entry.source_format ?? "Not recorded"}</dd>
              <dt>Atoms</dt><dd>{candidate.atom_ids.slice(0, 48).join(", ")}{candidate.atom_ids.length > 48 ? ` … (${candidate.atom_ids.length} total)` : ""}</dd>
              <dt>Provenance</dt><dd>{candidate.provenance.map(readableReason).join("; ") || "Not recorded"}</dd>
              {candidate.potential_ligand ? <><dt>Occurrence count</dt><dd>{pausedReason ? "Unavailable during preview." : occurrence.detail}</dd></> : null}
              {!pausedReason && candidate.chemistry_status !== "qualified" ? <><dt>Chemistry</dt><dd>{readableReason(candidate.chemistry_reason)}</dd></> : null}
              {!pausedReason && currentDrawing?.reason ? <><dt>2D</dt><dd>{readableReason(currentDrawing.reason)}</dd></> : null}
              {candidate.reason_codes.length ? <><dt>Warnings</dt><dd>{candidate.reason_codes.map(readableReason).join("; ")}</dd></> : null}
            </dl></details>
          </article>}</DepictionRecovery>;
        })}</div>
      </fieldset>
    </div>
    <footer className="ligand-candidate-footer">{inventory && pages > 1 ? <div className="ligand-candidate-pagination" aria-label="Ligand instance pages">
      <IconButton label="Previous ligand page" disabled={offset === 0 || busy} onClick={() => changePage(Math.max(0, offset - PAGE_SIZE))}><ChevronLeft size={17} aria-hidden="true" /></IconButton>
      <span>Page {Math.floor(offset / PAGE_SIZE) + 1} of {pages}</span>
      <IconButton label="Next ligand page" disabled={offset + PAGE_SIZE >= inventory.total || busy} onClick={() => changePage(offset + PAGE_SIZE)}><ChevronRight size={17} aria-hidden="true" /></IconButton>
    </div> : null}
      {!pausedReason && transientOccurrenceCounts(inventory) ? <div className="ligand-candidate-pagination">
        <button ref={retryButton} type="button" className="ligand-candidate-retry" disabled={query.isFetching || busy}
          onClick={() => { void retryCounts(); }}><RotateCw size={14} aria-hidden="true" /> Retry counts</button>
      </div> : null}
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {!pausedReason && !query.isError && !qualification.blocked && countNotice?.visit === visit ? countNotice.text : ""}
      </span>
      {currentChosen ? <p className="ligand-candidate-draft" title={currentChosen.label}>Chosen: {currentChosen.label}</p>
        : <p className="ligand-candidate-draft">{chosen ? inventory ? "Choose a current instance" : "Choice awaits an input check" : "No new choice selected"}</p>}
      {error ? <p className="ligand-designation-error" role="alert">{error}</p> : null}
      {pending ? <p role="status">Saving ligand choice…</p> : null}
      <div className="ligand-candidate-actions"><Dialog.Close asChild><button type="button" className="secondary-button">{pending ? "Close" : "Cancel"}</button></Dialog.Close>
        <button type="button" className="primary-button" disabled={!currentChosen || query.isPlaceholderData || busy || Boolean(pausedReason)} onClick={() => { void use(); }}>Use ligand</button></div>
    </footer>
  </WindowFrame>
    </Dialog.Content></Dialog.Portal>;
}

interface ImageRecovery {
  token: string | null;
  failed: boolean;
  announcement: string;
  onError: () => void;
  onLoad: () => void;
  retry: () => boolean;
}

function DepictionRecovery({ source, children, onPublication }: { source: string; onPublication?: () => void; children: (state: ImageRecovery) => ReactNode }) {
  const currentOwner = useRef({ source });
  if (currentOwner.current.source !== source) currentOwner.current = { source };
  const owner = currentOwner.current;
  const active = useRef(true);
  type Attempt = { owner: typeof owner; token: string | null; phase: "idle" | "failed" | "retrying" | "loaded" };
  const [state, setState] = useState<Attempt | null>(null);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const attempt: Attempt = state?.owner === owner ? state : { owner, token: null, phase: "idle" };
  const onError = () => {
    if (!active.current || currentOwner.current !== owner) return;
    onPublication?.();
    setState(previous => {
      const current: Attempt = previous?.owner === owner ? previous : { owner, token: null, phase: "idle" };
      return current.token !== attempt.token || current.phase === "failed" ? previous : { ...current, phase: "failed" };
    });
  };
  const onLoad = () => {
    if (!active.current || currentOwner.current !== owner || !attempt.token) return;
    onPublication?.();
    setState(previous => {
      if (previous?.owner !== owner || previous.token !== attempt.token || previous.phase !== "retrying") return previous;
      return { ...previous, phase: "loaded" };
    });
  };
  const retry = () => {
    if (!active.current || currentOwner.current !== owner) return false;
    onPublication?.();
    setState({ owner, token: crypto.randomUUID(), phase: "retrying" });
    return true;
  };
  const announcement = attempt.phase === "failed" ? "2D could not be loaded. Retry 2D is available for"
    : attempt.phase === "retrying" ? "Retrying 2D for" : attempt.phase === "loaded" ? "2D loaded for" : "";
  return children({ token: attempt.token, failed: attempt.phase === "failed", announcement, onError, onLoad, retry });
}

function imageUrl(url: string, retryToken: string | null): string {
  if (!retryToken) return url;
  const retry = new URL(url, window.location.href);
  retry.searchParams.set("neistra_image_retry", retryToken);
  return retry.href;
}

function Depiction({ candidate, drawing, pending, failed, paused, recovery, reserveSpace }: {
  candidate: LigandCandidate; drawing: LigandDepictionRead | undefined; pending: boolean; failed: boolean; paused: boolean;
  recovery: ImageRecovery; reserveSpace?: boolean;
}) {
  const artifact = !paused && !failed && !recovery.failed && drawing?.status === "ready" ? drawing.artifact : null;
  const reference = artifact && /^wwpdb_ccd_reference:([A-Z0-9]+)$/.exec(drawing?.provenance ?? "")?.[1];
  const chemistry = artifact && drawingChemistryLabel(drawing?.provenance);
  const isolatedGraph = artifact && drawing?.provenance === "current_graph_without_coordination";
  return <>
    {artifact ? <span className="ligand-candidate-depiction"><img key={`${artifact.id}:${recovery.token ?? "initial"}`} src={imageUrl(artifact.download_url, recovery.token)}
        onError={recovery.onError} onLoad={recovery.onLoad}
        alt={`2D ${reference ? "reference " : ""}depiction of ${candidateLabel(candidate)}${chemistry ? ` · ${chemistry}` : ""}`} width={240} height={180} /></span>
        : <span className={reserveSpace && pending && !paused && !failed && !recovery.failed
          ? "ligand-candidate-depiction ligand-drawing-placeholder" : "ligand-candidate-depiction-status"}>{paused ? "2D unavailable during preview" : failed || recovery.failed ? "2D could not be loaded" : pending ? "Preparing 2D…"
          : drawing?.status === "busy" ? "2D is busy" : "2D unavailable"}</span>}
    {reference ? <span className="ligand-candidate-facts">{reference} reference · wwPDB CCD</span> : null}
    {chemistry ? <span className="ligand-candidate-facts">{chemistry}</span> : null}
    {isolatedGraph ? <span className="ligand-candidate-facts">Current ligand graph · coordination omitted</span> : null}
  </>;
}

function DesignatedHeader({ project, busy, onChemistry, entry, candidate, context, pausedReason, onPublication, returnFocus }: {
  project: Project; busy: boolean; onChemistry?: ChemistryAction;
  entry: Entry; candidate: LigandCandidate | undefined; context: DesignatedLigandContext | undefined;
  pausedReason: string | null; onPublication?: () => void; returnFocus: () => void;
}) {
  if (entry.ligand_designation.status !== "resolved") return null;
  const designation = entry.ligand_designation;
  const drawing = currentDepiction(context?.drawing, entry, candidate, !!pausedReason);
  const observedFormula = candidate?.formula == null && typeof candidate?.observed_formula === "string"
    ? candidate.observed_formula.trim() : "";
  const source = JSON.stringify([context?.key, context?.inventory?.input_hash, Boolean(pausedReason), candidate?.candidate_key,
    drawing?.input_hash, drawing?.artifact?.id, drawing?.artifact?.sha256, drawing?.artifact?.download_url, context?.drawingFailed]);
  return <div className="ligand-designated-information" role="group" aria-label="Designated ligand information">
    <dl className="ligand-designated-identity"><div><dt>Instance</dt><dd>{designation.instance_id ?? "Unavailable"}</dd></div>
      <div><dt>Origin</dt><dd>{designation.origin === "manual" ? "Chosen manually" : designation.origin === "automatic_single_candidate" ? "Automatic single instance" : "Not recorded"}</dd></div></dl>
    {candidate && !pausedReason ? <dl className="ligand-designated-composition">
      <div><dt>{observedFormula ? "Observed composition" : "Formula"}</dt><dd>{candidate.formula ?? (observedFormula || "Unavailable")}</dd></div>
      <div><dt>Formal charge</dt><dd>{candidate.formal_charge !== null && Number.isSafeInteger(candidate.formal_charge)
        ? `${candidate.formal_charge > 0 ? "+" : ""}${candidate.formal_charge}` : "Unavailable"}</dd></div>
    </dl> : <p className="ligand-designation-notice">{pausedReason ? "Composition unavailable during preview."
      : context?.pending ? "Checking designated ligand information…" : "Current ligand composition is unavailable."}</p>}
    {!pausedReason && onChemistry && designation.instance_id && designation.source_artifact_id === entry.current_artifact_id &&
      <LigandChemistry key={designation.instance_id} project={project} entry={entry} instance={designation.instance_id}
        hint={drawing?.provenance === "standalone_capped" ? "Virtual cap"
          : drawing?.provenance === "standalone_coordinated" ? "Coordination"
          : drawing?.provenance === "working_current" || drawing?.provenance?.startsWith("prepared_current:") ? "Inferred" : undefined} disabled={busy} onAction={onChemistry} />}
    {!pausedReason && !candidate && context?.pending
      ? <span className="ligand-candidate-depiction ligand-drawing-placeholder" aria-hidden="true" /> : null}
    {candidate ? <DepictionRecovery source={source} onPublication={onPublication}>{recovery => <>
      <Depiction reserveSpace candidate={candidate} drawing={drawing} pending={!!context?.drawingPending} failed={!!context?.drawingFailed}
        paused={!!pausedReason} recovery={recovery} />
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{recovery.announcement ? `${recovery.announcement} designated ligand.` : ""}</span>
      {!pausedReason && (recovery.failed || context?.drawingFailed || drawing?.status === "busy") ? <button type="button"
        className="ligand-candidate-retry" disabled={context?.drawingPending} onClick={() => {
          if (recovery.failed) { if (recovery.retry()) returnFocus(); } else context?.retryDrawing();
        }}><RotateCw size={14} aria-hidden="true" /> Retry 2D</button> : null}
      {!pausedReason && drawing?.reason ? <p className="ligand-designation-notice">{readableReason(drawing.reason)}</p> : null}
    </>}</DepictionRecovery> : null}
    {!pausedReason && !candidate && !context?.pending && context?.error ? <button type="button" className="ligand-candidate-retry" onClick={context.retry}>
      <RotateCw size={14} aria-hidden="true" /> Retry ligand information</button> : null}
    {!pausedReason && candidate?.chemistry_status === "unavailable" && !drawing?.provenance?.startsWith("wwpdb_ccd_reference:")
      && !(candidate.chemistry_reason === "chemical_representation_not_qualified" && drawingChemistryLabel(drawing?.provenance))
      ? <p className="ligand-candidate-warning">{readableReason(candidate.chemistry_reason)}</p> : null}
  </div>;
}

function LigandChemistry({ project, entry, instance, hint, disabled, onAction }: {
  project: Project; entry: Entry; instance: string; hint?: string; disabled: boolean; onAction: ChemistryAction;
}) {
  const [expanded, setExpanded] = useState(false);
  const ids = entry.ligand_designation.atom_ids;
  const query = useChemistry(project, entry, instance, ids.length <= 1024 ? ids : [], expanded);
  if (ids.length > 1024) return <p className="ligand-designation-notice">Select one or two atoms in Edit to inspect chemistry for this large ligand.</p>;
  return <ChemistryDetails query={query} onAction={onAction} disabled={disabled} hint={hint} onExpand={setExpanded} />;
}
