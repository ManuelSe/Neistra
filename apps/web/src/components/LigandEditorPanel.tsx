import { Atom, Beaker, CircleMinus, CirclePlus, Eraser, Link, Rotate3D, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useEditingStore } from "../store/editing";
import { ELEMENTS } from "../editing/elements";
import type { CoordinateTransform, LigandEdit, LigandEditResult, MolecularBond, Project, Selection } from "../api/types";
import type { StructureMap } from "../selection/selection";
import { coordinateInput, createLigandEditorDraft, deliberateEditEntry, editEntryName, finiteInput, integerInput, type LigandEditorDraft } from "./moreEditingDraft";

const bondOrders = new Map([[1, "Single"], [1.5, "Aromatic"], [2, "Double"], [3, "Triple"]]);
const bondOrderValue = (order: number | null) => order !== null && bondOrders.has(order) ? String(order) : "";

interface LigandEditorPanelProps {
  project: Project;
  selection: Selection;
  /** Complete current-artifact qualified projections supplied by the source owner. */
  structures: StructureMap;
  busy: boolean;
  onEdit: (entryId: string, edit: LigandEdit) => Promise<LigandEditResult>;
  onMove?: (transform: CoordinateTransform) => Promise<void>;
  draft?: LigandEditorDraft;
  onDraftChange?: (draft: LigandEditorDraft) => void;
  onTargetChange?: (entryId: string) => void;
  isCurrent?: () => boolean;
}

export function LigandEditorPanel(props: LigandEditorPanelProps) {
  const { project, selection, structures, busy, onEdit } = props;
  const sharedPending = useEditingStore(state => state.projectId === project.id && state.pending);
  const [local, setLocal] = useState(createLigandEditorDraft);
  const draft = props.draft ?? local;
  const change = (patch: Partial<LigandEditorDraft>) => {
    const next = { ...draft, ...patch };
    if (props.draft) props.onDraftChange?.(next); else setLocal(next);
  };
  const changeEndpoint = (endpoint: "atom1" | "atom2", value: string) => {
    if (value === draft[endpoint]) return;
    change({ [endpoint]: value, bondId: "", bondChoiceMade: true,
      bondOrder: draft.bondId ? "" : draft.bondOrder });
  };
  const entries = project.entries.filter(entry => entry.visible && entry.structure_type === "ligand");
  const entry = entries.find(value => value.id === draft.entryId);
  const structure = entry?.current_artifact_id ? structures.get(entry.id) : undefined;
  const atoms = structure?.atoms ?? [], bonds = structure?.bonds ?? [];
  const atomIds = new Set(atoms.map(atom => atom.id));
  const canonicalAtomIds = new Set(entry?.atom_ids ?? []);
  const selected = selection.atoms.filter(reference => reference.structure_id === draft.entryId).map(reference => reference.atom_id);
  const selectedIds = new Set(selected);
  const selectedValid = Boolean(structure) && selected.every(id => atomIds.has(id) && canonicalAtomIds.has(id));
  const singleton = selected.length === 1 ? atoms.find(atom => atom.id === selected[0]) : undefined;
  const missingAtom = Boolean(structure) && selected.length === 1 && !singleton;
  const sourceKey = JSON.stringify([project.id, entry?.id, entry?.current_artifact_id, selected.length === 1 ? selected[0] : null]);
  const contextKey = JSON.stringify([project.id, project.revision, entry?.current_artifact_id, Boolean(structure), draft, selection.atoms]);
  const scope = useRef({ contextKey, guard: props.isCurrent });
  if (scope.current.contextKey !== contextKey || scope.current.guard !== props.isCurrent) scope.current = { contextKey, guard: props.isCurrent };
  const ownerScope = scope.current;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [pending, setPending] = useState<object | null>(null);
  const inflight = useRef<object | null>(null);
  const [feedback, setFeedback] = useState<{ scope: object; result?: LigandEditResult; error?: string } | null>(null);
  useEffect(() => {
    if (!draft.targetSeeded) {
      change({ targetSeeded: true, entryId: deliberateEditEntry(project, selection, item => item.structure_type === "ligand") });
      return;
    }
    if (draft.entryId && !entry) { change({ entryId: "", atomSourceKey: null, bondId: "", rotatableBondId: "", bondChoiceMade: true, rotationChoiceMade: true }); return; }
    if (!structure) { if (draft.atomSourceKey !== null) change({ atomSourceKey: null }); return; }
    const patch: Partial<LigandEditorDraft> = {};
    if (!missingAtom && draft.atomSourceKey !== sourceKey) Object.assign(patch, singleton ? {
      atomSourceKey: sourceKey, element: singleton.element, charge: singleton.formal_charge === null ? "" : String(singleton.formal_charge),
      coordinates: singleton.coordinates.map(String) as [string, string, string],
    } : { atomSourceKey: sourceKey });
    const deliberateBonds = selectedValid && selected.length === 2 ? bonds.filter(bond => selected.includes(bond.atom_1_id) && selected.includes(bond.atom_2_id)) : [];
    if (!draft.bondChoiceMade && deliberateBonds.length === 1) {
      const bond = deliberateBonds[0]; Object.assign(patch, { bondId: String(bond.id), bondChoiceMade: true, atom1: String(bond.atom_1_id), atom2: String(bond.atom_2_id), bondOrder: bondOrderValue(bond.order) });
    } else if (draft.bondId && !bonds.some(bond => String(bond.id) === draft.bondId)) Object.assign(patch, { bondId: "", bondChoiceMade: true });
    if (!draft.rotationChoiceMade && deliberateBonds.length === 1) Object.assign(patch, { rotatableBondId: String(deliberateBonds[0].id), rotationChoiceMade: true });
    else if (draft.rotatableBondId && !bonds.some(bond => String(bond.id) === draft.rotatableBondId)) Object.assign(patch, { rotatableBondId: "", rotationChoiceMade: true });
    if (Object.keys(patch).length) change(patch);
  });
  const disabled = busy || sharedPending || pending === ownerScope || !entry || entry.locked || !structure || props.isCurrent?.() === false;
  const atomReady = !missingAtom && draft.atomSourceKey === sourceKey;
  const point = coordinateInput(draft.coordinates), charge = integerInput(draft.charge);
  const atom1 = integerInput(draft.atom1), atom2 = integerInput(draft.atom2), order = finiteInput(draft.bondOrder);
  const validOrder = order !== null && bondOrders.has(order);
  const matchesEndpoints = (bond: MolecularBond) =>
    (bond.atom_1_id === atom1 && bond.atom_2_id === atom2) || (bond.atom_1_id === atom2 && bond.atom_2_id === atom1);
  const bond = bonds.find(value => String(value.id) === draft.bondId && matchesEndpoints(value));
  const rotationBond = bonds.find(value => String(value.id) === draft.rotatableBondId);
  const angle = finiteInput(draft.angle), iterations = integerInput(draft.maxIterations);
  const validSelected = selectedValid && selected.length > 0;
  const scopeValid = (scope: "all" | "selection") => scope === "all" || (scope === "selection" && validSelected);
  const removalReady = scopeValid(draft.hydrogenScope);
  const removableHydrogens = removalReady ? atoms.filter(atom => atom.element === "H"
    && (draft.hydrogenScope === "all" || selectedIds.has(atom.id))).length : 0;
  const rotationAxis = rotationBond && validSelected
    && selectedIds.has(rotationBond.atom_1_id) !== selectedIds.has(rotationBond.atom_2_id)
    ? selectedIds.has(rotationBond.atom_1_id)
      ? [rotationBond.atom_2_id, rotationBond.atom_1_id]
      : [rotationBond.atom_1_id, rotationBond.atom_2_id]
    : null;
  const endpointsValid = atom1 !== null && atom2 !== null && atom1 !== atom2 && atomIds.has(atom1) && atomIds.has(atom2) && canonicalAtomIds.has(atom1) && canonicalAtomIds.has(atom2);
  const existingPair = endpointsValid && bonds.some(matchesEndpoints);
  const validEdit = (edit: LigandEdit): boolean => {
    switch (edit.operation) {
      case "atom.add": return atomReady && point !== null && charge !== null && ELEMENTS.includes(draft.element);
      case "atom.element": return atomReady && selectedValid && Boolean(singleton) && ELEMENTS.includes(draft.element);
      case "atom.charge": return atomReady && selectedValid && Boolean(singleton) && charge !== null;
      case "atom.delete": return validSelected;
      case "bond.add": return endpointsValid && !existingPair && validOrder;
      case "bond.order": return Boolean(bond) && validOrder;
      case "bond.delete": return Boolean(bond);
      case "hydrogen.remove": return removableHydrogens > 0;
      case "hydrogen.add": return false;
      case "bond.rotate": return rotationAxis !== null && angle !== null;
      case "coordinates.cleanup": return scopeValid(draft.cleanupScope) && iterations !== null && iterations >= 1 && iterations <= 10000 && ["auto", "mmff", "uff"].includes(draft.forceField);
    }
  };
  const execute = async (edit: LigandEdit) => {
    if (props.isCurrent?.() === false || disabled || inflight.current || !entry || !validEdit(edit)) return;
    const owner = {}, captured = ownerScope;
    inflight.current = owner; setPending(captured); setFeedback(null);
    const owns = () => mounted.current && scope.current === captured && captured.guard?.() !== false;
    try { const result = await onEdit(entry.id, edit); if (owns()) setFeedback({ scope: captured, result }); }
    catch (failure) { if (owns()) setFeedback({ scope: captured, error: failure instanceof Error ? failure.message : "The edit could not be confirmed." }); }
    finally { if (inflight.current === owner) { inflight.current = null; if (owns()) setPending(null); } }
  };
  const chooseTarget = (id: string) => {
    const next = { ...draft, entryId: id, targetSeeded: true, atomSourceKey: null, bondId: "", bondChoiceMade: false, rotatableBondId: "", rotationChoiceMade: false, atom1: "", atom2: "" };
    if (props.draft) props.onDraftChange?.(next); else setLocal(next);
    props.onTargetChange?.(id);
  };
  const result = feedback?.scope === ownerScope ? feedback.result : undefined;
  if (!entries.length) return <p className="empty-label">Import a ligand to edit molecular topology.</p>;
  return <div className="ligand-editor" aria-label="Ligand editor">
    <label>Ligand<select disabled={busy || sharedPending || pending === ownerScope} value={entry?.id ?? ""} onChange={event => chooseTarget(event.target.value)}>
      <option value="">Choose a ligand…</option>{entries.map(item => <option key={item.id} value={item.id}>{editEntryName(item, entries)}</option>)}
    </select></label>
    <div className="ligand-status"><span>{!entry ? "Choose an entry" : !structure ? "Current source unavailable or loading" : `${atoms.length} atoms / ${bonds.length} bonds`}</span><span>{selected.length} selected</span>{entry?.locked ? <strong>Locked</strong> : null}</div>
    {!selectedValid && selected.length > 0 && structure ? <p className="inline-error" role="status">Selected atoms are unavailable. Choose current atoms or clear the selection.</p> : null}
    <fieldset className="edit-section" disabled={disabled || !atomReady} aria-busy={Boolean(entry) && !missingAtom && !atomReady}>
      <legend><Atom size={15} aria-hidden="true" /> Atoms</legend>
      {missingAtom ? <p className="inline-error" role="status">Selected atom is unavailable. Choose a current atom or clear the selection.</p> : null}
      <div className="form-row"><label>Element<select value={draft.element} onChange={event => change({ element: event.target.value })}>{ELEMENTS.map(item => <option key={item}>{item}</option>)}</select></label>
        <label>Charge<input type="number" step="1" placeholder="unknown" value={draft.charge} onChange={event => change({ charge: event.target.value })} /></label></div>
      <p className="edit-prerequisite">Absolute coordinates (Å)</p>
      <div className="coordinate-grid">{(["X", "Y", "Z"] as const).map((axis, index) => <label key={axis}>{axis}<input type="number" step="any" value={draft.coordinates[index]} onChange={event => change({ coordinates: draft.coordinates.map((value, item) => item === index ? event.target.value : value) as [string, string, string] })} /></label>)}</div>
      <div className="edit-actions">
        <button type="button" disabled={disabled || !point || charge === null || !ELEMENTS.includes(draft.element)} onClick={() => { if (point && charge !== null) void execute({ operation: "atom.add", element: draft.element, formal_charge: charge, coordinates: point }); }}><CirclePlus size={15} aria-hidden="true" />Add</button>
        <button type="button" disabled={disabled || !selectedValid || !singleton || !ELEMENTS.includes(draft.element)} onClick={() => { if (selectedValid && singleton) void execute({ operation: "atom.element", atom_id: singleton.id, element: draft.element }); }}>Apply element</button>
        <button type="button" disabled={disabled || !selectedValid || !singleton || charge === null} onClick={() => { if (selectedValid && singleton && charge !== null) void execute({ operation: "atom.charge", atom_id: singleton.id, formal_charge: charge }); }}>Apply charge</button>
        <button type="button" className="danger-button" disabled={disabled || !validSelected} onClick={() => void execute({ operation: "atom.delete", atom_ids: [...selected] })}><Trash2 size={15} aria-hidden="true" />Delete selected</button>
      </div>
    </fieldset>
    <fieldset className="edit-section" disabled={disabled}><legend><Link size={15} aria-hidden="true" />Bonds</legend>
      <div className="form-row three"><label>Atom A<input type="number" step="1" value={draft.atom1} onChange={event => changeEndpoint("atom1", event.target.value)} /></label><label>Atom B<input type="number" step="1" value={draft.atom2} onChange={event => changeEndpoint("atom2", event.target.value)} /></label>
        <label>Order<select value={draft.bondOrder} onChange={event => change({ bondOrder: event.target.value })}><option value="">Choose an order…</option>{[...bondOrders].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
      <button type="button" disabled={disabled || !endpointsValid || existingPair || !validOrder} onClick={() => { if (atom1 !== null && atom2 !== null && order !== null) void execute({ operation: "bond.add", atom_1_id: atom1, atom_2_id: atom2, order }); }}><CirclePlus size={15} aria-hidden="true" />Add bond</button>
      <label>Existing bond<select value={bond?.id ?? ""} onChange={event => { const next = bonds.find(item => String(item.id) === event.target.value); change({ bondId: event.target.value, bondChoiceMade: true, ...(next ? { atom1: String(next.atom_1_id), atom2: String(next.atom_2_id), bondOrder: bondOrderValue(next.order) } : { bondOrder: "" }) }); }}>
        <option value="">Choose a bond…</option>{bonds.map(item => <option key={item.id} value={item.id}>{item.id}: {item.atom_1_id}–{item.atom_2_id} · {item.order === null ? "Unknown order" : bondOrders.get(item.order) ?? item.order}</option>)}</select></label>
      <div className="edit-actions"><button type="button" disabled={disabled || !bond || !validOrder} onClick={() => { if (bond && order !== null) void execute({ operation: "bond.order", bond_id: bond.id, order }); }}>Apply order</button>
        <button type="button" className="danger-button" disabled={disabled || !bond} onClick={() => { if (bond) void execute({ operation: "bond.delete", bond_id: bond.id }); }}><CircleMinus size={15} aria-hidden="true" />Delete bond</button></div>
    </fieldset>
    <fieldset className="edit-section" disabled={disabled}><legend><Beaker size={15} aria-hidden="true" />Remove hydrogens</legend>
      <div className="segmented-control" role="group" aria-label="Hydrogen removal scope"><button type="button" data-edit-intent="draft" aria-pressed={draft.hydrogenScope === "all"} onClick={() => change({ hydrogenScope: "all" })}>Entire entry</button><button type="button" data-edit-intent="draft" aria-pressed={draft.hydrogenScope === "selection"} onClick={() => change({ hydrogenScope: "selection" })}>Selected atoms ({selected.length})</button></div>
      {structure && removalReady ? <p className="edit-prerequisite">{removableHydrogens
        ? `Remove ${removableHydrogens} explicit H.` : "This scope has no explicit H to remove."}</p> : null}
      <button type="button" disabled={disabled || removableHydrogens === 0} onClick={() => void execute({ operation: "hydrogen.remove", atom_ids: draft.hydrogenScope === "selection" ? [...selected] : null })}><CircleMinus size={15} aria-hidden="true" />Remove H</button>
    </fieldset>
    <fieldset className="edit-section" disabled={disabled}><legend><Rotate3D size={15} aria-hidden="true" />Bond rotation</legend>
      <label>Rotatable bond<select value={rotationBond?.id ?? ""} onChange={event => change({ rotatableBondId: event.target.value, rotationChoiceMade: true })}><option value="">Choose a bond…</option>{bonds.map(item => <option key={item.id} value={item.id}>{item.id}: {item.atom_1_id}–{item.atom_2_id}</option>)}</select></label>
      <label>Angle (degrees)<input type="number" step="any" value={draft.angle} onChange={event => change({ angle: event.target.value })} /></label>
      <p className="edit-prerequisite">{rotationAxis
        ? `Axis ${rotationAxis[0]} → ${rotationAxis[1]} (fixed → moving). Positive angles follow the right-hand rule.`
        : "Select a complete side of the bond, including its moving endpoint."}</p>
      <button type="button" disabled={disabled || rotationAxis === null || angle === null} onClick={() => { if (rotationBond && angle !== null) void execute({ operation: "bond.rotate", bond_id: rotationBond.id, movable_atom_ids: [...selected], angle_degrees: angle }); }}><Rotate3D size={15} aria-hidden="true" />Rotate selected side</button>
    </fieldset>
    <fieldset className="edit-section" disabled={disabled}><legend><Sparkles size={15} aria-hidden="true" />Coordinate cleanup</legend>
      <div className="segmented-control" role="group" aria-label="Cleanup scope"><button type="button" data-edit-intent="draft" aria-pressed={draft.cleanupScope === "all"} onClick={() => change({ cleanupScope: "all" })}>Entire entry</button><button type="button" data-edit-intent="draft" aria-pressed={draft.cleanupScope === "selection"} onClick={() => change({ cleanupScope: "selection" })}>Selected atoms ({selected.length})</button></div>
      <div className="form-row"><label>Force field<select value={draft.forceField} onChange={event => change({ forceField: event.target.value as LigandEditorDraft["forceField"] })}><option value="auto">Auto (MMFF, then UFF)</option><option value="mmff">MMFF only</option><option value="uff">UFF only</option></select></label>
        <label>Max iterations<input type="number" min="1" max="10000" step="1" value={draft.maxIterations} onChange={event => change({ maxIterations: event.target.value })} /></label></div>
      <button type="button" disabled={disabled || !scopeValid(draft.cleanupScope) || iterations === null || iterations < 1 || iterations > 10000} onClick={() => { if (iterations !== null) void execute({ operation: "coordinates.cleanup", force_field: draft.forceField, max_iterations: iterations, atom_ids: draft.cleanupScope === "selection" ? [...selected] : null }); }}><Eraser size={15} aria-hidden="true" />Minimize coordinates</button>
    </fieldset>
    {feedback?.scope === ownerScope && feedback.error ? <p className="inline-error" role="alert">{feedback.error}</p> : null}
    {result ? <section className="edit-report" aria-live="polite"><h3>Last edit</h3><p>{result.report.operation}{result.report.force_field ? ` / ${result.report.force_field} ${result.report.converged ? "converged" : "not converged"}` : ""}</p>{result.warnings.map((warning, index) => <div className="edit-warning" key={`${warning.code}-${index}`}>{warning.message}</div>)}{result.warnings.length === 0 ? <small>No chemistry warnings</small> : null}</section> : null}
  </div>;
}
