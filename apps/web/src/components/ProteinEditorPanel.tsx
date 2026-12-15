import { AlertTriangle, Atom, Beaker, CircleMinus, CirclePlus, Dna, Droplets, Hash, Tag, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { CoordinateTransform, Project, ProteinEdit, ProteinEditResult, Selection, StandardAminoAcid } from "../api/types";
import type { StructureMap } from "../selection/selection";
import { createProteinEditorDraft, deliberateEditEntry, editEntryName, finiteInput, integerInput, type ProteinEditorDraft } from "./moreEditingDraft";

interface ProteinEditorPanelProps {
  project: Project;
  selection: Selection;
  /** Complete current-artifact qualified projections supplied by the source owner. */
  structures: StructureMap;
  busy: boolean;
  onEdit: (entryId: string, edit: ProteinEdit) => Promise<ProteinEditResult>;
  onMove?: (transform: CoordinateTransform) => Promise<void>;
  draft?: ProteinEditorDraft;
  onDraftChange?: (draft: ProteinEditorDraft) => void;
  onTargetChange?: (entryId: string) => void;
  isCurrent?: () => boolean;
  showMutation?: boolean;
}
const AMINO_ACIDS: StandardAminoAcid[] = ["ALA", "ARG", "ASN", "ASP", "CYS", "GLN", "GLU", "GLY", "HIS", "ILE", "LEU", "LYS", "MET", "PHE", "PRO", "SER", "THR", "TRP", "TYR", "VAL"];
const eligible = (entry: Project["entries"][number]) => entry.structure_type === "protein" || entry.structure_type === "complex";

export function ProteinEditorPanel(props: ProteinEditorPanelProps) {
  const { project, selection, structures, busy, onEdit } = props;
  const [local, setLocal] = useState(createProteinEditorDraft);
  const hydrogenHelpId = useId();
  const draft = props.draft ?? local;
  const change = (patch: Partial<ProteinEditorDraft>) => { const next = { ...draft, ...patch }; if (props.draft) props.onDraftChange?.(next); else setLocal(next); };
  const entries = project.entries.filter(item => item.visible && eligible(item)), entry = entries.find(item => item.id === draft.entryId);
  const structure = entry?.current_artifact_id ? structures.get(entry.id) : undefined;
  const atoms = structure?.atoms ?? [], residues = structure?.residues ?? [], chains = structure?.chains ?? [];
  const polymer = residues.filter(residue => residue.component_type === "polymer");
  const selected = selection.atoms.filter(reference => reference.structure_id === draft.entryId).map(reference => reference.atom_id);
  const atomsById = new Map(atoms.map(atom => [atom.id, atom]));
  const residuesById = new Map(residues.map(residue => [residue.id, residue]));
  const canonicalAtomIds = new Set(entry?.atom_ids ?? []);
  const selectedValid = Boolean(structure) && selected.every(id => { const atom = atomsById.get(id); return atom && canonicalAtomIds.has(id) && (atom.residue_id === null || residuesById.has(atom.residue_id)); });
  const selectedResidues = selectedValid ? [...new Set(selected.flatMap(id => { const residue = atomsById.get(id)!.residue_id; return residue === null ? [] : [residue]; }))].sort((a, b) => a - b) : [];
  const orphanCount = selectedValid ? selected.filter(id => atomsById.get(id)!.residue_id === null).length : 0;
  const selectedChains = new Set(residues.filter(residue => selectedResidues.includes(residue.id)).map(residue => residue.chain_id));
  const chain = chains.find(item => String(item.id) === draft.chainId), residue = polymer.find(item => String(item.id) === draft.residueId);
  const firstNumber = (id: number) => { const first = residues.find(item => item.chain_id === id); return first?.author_number ?? first?.label_number ?? 1; };
  const chainLabel = (id: number) => { const item = chains.find(value => value.id === id); return item ? `${item.name || "(blank)"}${chains.some(other => other.id !== item.id && other.name === item.name) ? ` (chain ${item.id})` : ""}` : "Unavailable"; };
  useEffect(() => {
    if (!draft.targetSeeded) { change({ targetSeeded: true, entryId: deliberateEditEntry(project, selection, eligible) }); return; }
    if (draft.entryId && !entry) { change({ entryId: "", chainId: "", residueId: "", chainChoiceMade: true, residueChoiceMade: true }); return; }
    if (!structure) return;
    const patch: Partial<ProteinEditorDraft> = {};
    if (!draft.chainChoiceMade && selectedValid && selectedChains.size === 1) {
      const id = [...selectedChains][0], selectedChain = chains.find(item => item.id === id);
      if (selectedChain) Object.assign(patch, { chainId: String(id), chainChoiceMade: true, chainName: selectedChain.name, renumberStart: String(firstNumber(id)) });
    } else if (draft.chainId && !chain) Object.assign(patch, { chainId: "", chainChoiceMade: true });
    if (!draft.residueChoiceMade && selectedValid && selectedResidues.length === 1 && polymer.some(item => item.id === selectedResidues[0])) Object.assign(patch, { residueId: String(selectedResidues[0]), residueChoiceMade: true });
    else if (draft.residueId && !residue) Object.assign(patch, { residueId: "", residueChoiceMade: true });
    if (Object.keys(patch).length) change(patch);
  });
  const contextKey = JSON.stringify([project.id, project.revision, entry?.current_artifact_id, Boolean(structure), draft, selection.atoms]);
  const scope = useRef({ contextKey, guard: props.isCurrent });
  if (scope.current.contextKey !== contextKey || scope.current.guard !== props.isCurrent) scope.current = { contextKey, guard: props.isCurrent };
  const ownerScope = scope.current;
  const mounted = useRef(true); useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const inflight = useRef<object | null>(null);
  const [pending, setPending] = useState<object | null>(null);
  const [feedback, setFeedback] = useState<{ scope: object; result?: ProteinEditResult; error?: string } | null>(null);
  const disabled = busy || pending === ownerScope || !entry || entry.locked || !structure || props.isCurrent?.() === false;
  const start = integerInput(draft.renumberStart), step = integerInput(draft.renumberStep), ph = finiteInput(draft.ph);
  const phValid = ph !== null && ph >= 0 && ph <= 14;
  const selectedAtomsValid = selectedValid && selected.length > 0, selectedResiduesValid = selectedValid && selectedResidues.length > 0;
  const hydrogenResidueIds = draft.hydrogenScope === "selection" ? selectedResidues : null;
  const hydrogenScopeReady = hydrogenResidueIds === null || selectedResiduesValid;
  const scopedResidues = hydrogenResidueIds === null ? residuesById : new Set(hydrogenResidueIds);
  const scopedPolymerCount = polymer.filter(item => scopedResidues.has(item.id)).length;
  const unsupportedPolymerNames = [...new Set(polymer.map(item => item.name)
    .filter(name => !AMINO_ACIDS.some(standard => standard === name.toUpperCase())))].sort();
  let placementProblem = "";
  if (hydrogenResidueIds !== null && scopedResidues.size > scopedPolymerCount) {
    placementProblem = "To add H, select only polymer residues.";
  } else if (scopedPolymerCount === 0) {
    placementProblem = "This scope contains no polymer residues for Add H.";
  } else if (unsupportedPolymerNames.length) {
    placementProblem = `This entry has unsupported polymer residues (${unsupportedPolymerNames.join(", ")}). Choose an entry with standard polymer residues to add H.`;
  }
  const residuesWithHydrogen = new Set<number>();
  let removableHydrogens = 0;
  let nonpolymerHydrogens = 0;
  for (const atom of atoms) {
    if (atom.residue_id === null || !scopedResidues.has(atom.residue_id) || atom.element.toUpperCase() !== "H") continue;
    removableHydrogens++;
    residuesWithHydrogen.add(atom.residue_id);
    if (residuesById.get(atom.residue_id)?.component_type !== "polymer") nonpolymerHydrogens++;
  }
  const canAddHydrogens = hydrogenScopeReady && !placementProblem && phValid;
  const canRemoveHydrogens = hydrogenScopeReady && removableHydrogens > 0;
  const water = residues.some(item => item.component_type === "water"), ions = residues.some(item => item.component_type === "ion");
  const validEdit = (edit: ProteinEdit): boolean => {
    switch (edit.operation) {
      case "protein.atom.delete": return selectedAtomsValid;
      case "protein.residue.delete": return selectedResiduesValid;
      case "protein.chain.delete": return Boolean(chain);
      case "protein.water.delete": return water;
      case "protein.ion.delete": return ions;
      case "protein.chain.rename": return Boolean(chain) && Boolean(draft.chainName.trim()) && draft.chainName.trim().length <= 160 && draft.chainName.trim() !== chain?.name;
      case "protein.residue.renumber": return Boolean(chain) && start !== null && step !== null && step !== 0;
      case "protein.residue.mutate": return Boolean(residue) && AMINO_ACIDS.includes(draft.targetName) && residue?.name !== draft.targetName;
      case "protein.hydrogen.add": return canAddHydrogens;
      case "protein.hydrogen.remove": return canRemoveHydrogens;
    }
  };
  const execute = async (edit: ProteinEdit) => {
    if (props.isCurrent?.() === false || disabled || inflight.current || !entry || !validEdit(edit)) return;
    const owner = {}, captured = ownerScope;
    inflight.current = owner; setPending(captured); setFeedback(null);
    const owns = () => mounted.current && scope.current === captured && captured.guard?.() !== false;
    try { const result = await onEdit(entry.id, edit); if (owns()) setFeedback({ scope: captured, result }); }
    catch (failure) { if (owns()) setFeedback({ scope: captured, error: failure instanceof Error ? failure.message : "The edit could not be confirmed." }); }
    finally { if (inflight.current === owner) { inflight.current = null; if (owns()) setPending(null); } }
  };
  const chooseTarget = (id: string) => {
    const next = { ...draft, entryId: id, targetSeeded: true, chainId: "", residueId: "", chainChoiceMade: false, residueChoiceMade: false };
    if (props.draft) props.onDraftChange?.(next); else setLocal(next);
    props.onTargetChange?.(id);
  };
  const result = feedback?.scope === ownerScope ? feedback.result : undefined;
  if (!entries.length) return <p className="empty-label">Import a protein or complex to edit it.</p>;
  return <div className="protein-editor" aria-label="Protein editor">
    <label>Protein<select disabled={busy || pending === ownerScope} value={entry?.id ?? ""} onChange={event => chooseTarget(event.target.value)}><option value="">Choose a protein…</option>{entries.map(item => <option key={item.id} value={item.id}>{editEntryName(item, entries)}</option>)}</select></label>
    <div className="ligand-status"><span>{!entry ? "Choose an entry" : !structure ? "Current source unavailable or loading" : `${atoms.length} atoms / ${residues.length} residues`}</span><span>{selected.length} selected</span>{entry?.locked ? <strong>Locked</strong> : null}</div>
    {!selectedValid && selected.length > 0 && structure ? <p className="inline-error" role="status">Selected atoms are unavailable. Choose current atoms before using a selected scope.</p> : null}
    {orphanCount > 0 ? <p className="edit-prerequisite">{orphanCount} selected {orphanCount === 1 ? "atom has" : "atoms have"} no residue. Residue actions affect {selectedResidues.length} selected residues.</p> : null}
    {props.showMutation !== false ? <div className="scientific-note"><AlertTriangle size={15} aria-hidden="true" /><span>Template mutation is deterministic. No rotamer search, protonation analysis, or full protein preparation is performed.</span></div> : null}
    <fieldset className="edit-section" disabled={disabled}><legend><Trash2 size={15} aria-hidden="true" />Remove</legend><div className="edit-actions">
      <button type="button" className="danger-button" disabled={disabled || !selectedAtomsValid} onClick={() => void execute({ operation: "protein.atom.delete", atom_ids: [...selected] })}><Atom size={15} aria-hidden="true" />Delete selected atoms</button>
      <button type="button" className="danger-button" disabled={disabled || !selectedResiduesValid} onClick={() => void execute({ operation: "protein.residue.delete", residue_ids: [...selectedResidues] })}><Dna size={15} aria-hidden="true" />Delete selected residues</button>
      <button type="button" className="danger-button" disabled={disabled || !chain} onClick={() => { if (chain) void execute({ operation: "protein.chain.delete", chain_ids: [chain.id] }); }}>Delete chain</button>
      <button type="button" className="danger-button" disabled={disabled || !water} onClick={() => void execute({ operation: "protein.water.delete" })}><Droplets size={15} aria-hidden="true" />Remove water</button>
      <button type="button" className="danger-button" disabled={disabled || !ions} onClick={() => void execute({ operation: "protein.ion.delete" })}><CircleMinus size={15} aria-hidden="true" />Remove ions</button>
    </div></fieldset>
    <fieldset className="edit-section" disabled={disabled}><legend><Tag size={15} aria-hidden="true" />Chains and numbering</legend>
      <label>Chain<select value={chain?.id ?? ""} onChange={event => { const next = chains.find(item => String(item.id) === event.target.value); change({ chainId: event.target.value, chainChoiceMade: true, chainName: next?.name ?? "", renumberStart: next ? String(firstNumber(next.id)) : "" }); }}><option value="">Choose a chain…</option>{chains.map(item => <option key={item.id} value={item.id}>{chainLabel(item.id)}</option>)}</select></label>
      <div className="form-row"><label>New chain name<input value={draft.chainName} maxLength={160} onChange={event => change({ chainName: event.target.value })} /></label>
        <button type="button" disabled={disabled || !chain || !draft.chainName.trim() || draft.chainName.trim() === chain.name || draft.chainName.trim().length > 160} onClick={() => { if (chain) void execute({ operation: "protein.chain.rename", chain_id: chain.id, name: draft.chainName.trim() }); }}>Apply name</button></div>
      <div className="form-row three"><label>Start<input type="number" step="1" value={draft.renumberStart} onChange={event => change({ renumberStart: event.target.value })} /></label><label>Step<input type="number" step="1" value={draft.renumberStep} onChange={event => change({ renumberStep: event.target.value })} /></label>
        <button type="button" disabled={disabled || !chain || start === null || step === null || step === 0} onClick={() => { if (chain && start !== null && step !== null) void execute({ operation: "protein.residue.renumber", chain_id: chain.id, start, step }); }}><Hash size={15} aria-hidden="true" />Renumber</button></div>
    </fieldset>
    {props.showMutation !== false ? <fieldset className="edit-section" disabled={disabled}><legend><Dna size={15} aria-hidden="true" />Mutation</legend>
      <label>Residue<select value={residue?.id ?? ""} onChange={event => change({ residueId: event.target.value, residueChoiceMade: true })}><option value="">Choose a residue…</option>{polymer.map(item => <option key={item.id} value={item.id}>{chainLabel(item.chain_id)}:{item.name} {item.author_number ?? item.label_number ?? item.id}{item.insertion_code ?? ""} (residue {item.id})</option>)}</select></label>
      <div className="form-row"><label>Target amino acid<select value={draft.targetName} onChange={event => change({ targetName: event.target.value as StandardAminoAcid })}>{AMINO_ACIDS.map(item => <option key={item}>{item}</option>)}</select></label>
        <button type="button" disabled={disabled || !residue || residue.name === draft.targetName} onClick={() => { if (residue) void execute({ operation: "protein.residue.mutate", residue_id: residue.id, target_name: draft.targetName }); }}>Apply mutation</button></div>
    </fieldset> : null}
    <fieldset className="edit-section" disabled={disabled}><legend><Beaker size={15} aria-hidden="true" />Hydrogens</legend>
      <div className="segmented-control" role="group" aria-label="Protein hydrogen scope"><button type="button" data-edit-intent="draft" aria-pressed={draft.hydrogenScope === "all"} onClick={() => change({ hydrogenScope: "all" })}>Entire entry</button><button type="button" data-edit-intent="draft" aria-pressed={draft.hydrogenScope === "selection"} onClick={() => change({ hydrogenScope: "selection" })}>Selected residues ({selectedResidues.length})</button></div>
      {structure && hydrogenScopeReady ? <>
        <p className="edit-prerequisite" id={`${hydrogenHelpId}-add`}>{placementProblem || `Add H targets ${scopedPolymerCount} polymer ${scopedPolymerCount === 1 ? "residue" : "residues"}.`}</p>
        <p className="edit-prerequisite" id={`${hydrogenHelpId}-remove`}>{removableHydrogens > 0
          ? `Remove ${removableHydrogens} explicit H from ${residuesWithHydrogen.size} ${residuesWithHydrogen.size === 1 ? "residue" : "residues"}${nonpolymerHydrogens ? `, including ${nonpolymerHydrogens} H on nonpolymer residues` : ""}.`
          : "This scope has no explicit H to remove."}</p>
      </> : structure && selectedValid ? <p className="edit-prerequisite">Select atoms in the residues to edit.</p> : null}
      <label>Placement pH<input type="number" min="0" max="14" step="any" value={draft.ph} aria-invalid={!phValid || undefined} aria-describedby={`${hydrogenHelpId}-ph`} onChange={event => change({ ph: event.target.value })} /></label>
      <p className="edit-prerequisite" id={`${hydrogenHelpId}-ph`}>{phValid ? "Placement pH guides inferred hydrogen positions." : "Enter a placement pH from 0 to 14."}</p>
      <div className="edit-actions">
        <button type="button" disabled={disabled || !canAddHydrogens} aria-describedby={structure && hydrogenScopeReady ? `${hydrogenHelpId}-add ${hydrogenHelpId}-ph` : undefined}
          onClick={() => { if (ph !== null) void execute({ operation: "protein.hydrogen.add", residue_ids: hydrogenResidueIds, ph }); }}><CirclePlus size={15} aria-hidden="true" />Add H</button>
        <button type="button" disabled={disabled || !canRemoveHydrogens} aria-describedby={structure && hydrogenScopeReady ? `${hydrogenHelpId}-remove` : undefined}
          onClick={() => void execute({ operation: "protein.hydrogen.remove", residue_ids: hydrogenResidueIds })}><CircleMinus size={15} aria-hidden="true" />Remove H</button>
      </div>
    </fieldset>
    {feedback?.scope === ownerScope && feedback.error ? <p className="inline-error" role="alert">{feedback.error}</p> : null}
    {result ? <section className="edit-report" aria-live="polite"><h3>Last protein edit</h3><p>{result.report.operation}</p>{result.warnings.map((warning, index) => <div className="edit-warning" key={`${warning.code}-${index}`}>{warning.message}</div>)}{result.warnings.length === 0 ? <small>No new protein warnings</small> : null}</section> : null}
  </div>;
}
