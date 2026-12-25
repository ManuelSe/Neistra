import type { Reference, Evidence } from "./connectivityOptions";
import { Plus, Trash2 } from "lucide-react";
import { IconButton } from "../components/IconButton";
import "./connectivity.css";

interface Props {
  evidence?: Evidence | null;
  infer: boolean;
  disabled: boolean;
  references: Reference[];
  change: (infer: boolean, references: Reference[]) => void;
}

export function Connectivity({ evidence, infer, disabled, references, change }: Props) {
  const counts = evidence?.counts;
  const inferred = counts && counts.template + counts.component + counts.reference + counts.geometry;
  function update(index: number, fields: Partial<Reference>) {
    change(true, references.map((ref, i) => index === i ? { ...ref, ...fields } : ref));
  }
  return <details className="trajectory-connectivity">
    <summary>Connectivity · {counts
      ? <>{counts.explicit.toLocaleString()} supplied · {inferred?.toLocaleString()} inferred
        {!!evidence?.unresolved && <> · {evidence.unresolved} unresolved residues</>}</>
      : infer ? "Automatic" : "Explicit only"}</summary>
    <fieldset disabled={disabled}>
      <label><input type="checkbox" checked={infer}
        onChange={event => change(event.target.checked, references)} /> Recover missing bonds</label>
      <small>Keep supplied bonds. Check templates, known components, mapped references and sampled distances. Bond orders stay unknown.</small>
      {counts && <small>Templates {counts.template} · Components {counts.component} · References {counts.reference} · Geometry {counts.geometry}</small>}
      {!!evidence?.samples.length && <small>Checked frames {evidence.samples.map(n => n + 1).join(", ")}</small>}
      {!!evidence?.issues.length && <ul>
        {evidence.issues.map(({ residue_id, reason }, i) => <li key={i}>Residue {residue_id} · {reason}</li>)}
      </ul>}
      {infer && <>
        {references.length > 0 && <small>Map every reference atom in order, including explicit hydrogens, to one complete residue. Use particle positions starting at 1. Reference text and mappings are saved with the project.</small>}
        {references.map((ref, i) => <div className="trajectory-reference" key={i}>
          <label>Reference {i + 1}
            <select value={ref.format} onChange={event => update(i, { format: event.target.value as Reference["format"] })}>
              <option value="smiles">SMILES</option><option value="sdf">SDF</option><option value="mol2">MOL2</option>
            </select>
          </label>
          <IconButton label={"Remove reference " + (i + 1)}
            onClick={() => change(true, references.filter((_, index) => index !== i))}><Trash2 size={15}/></IconButton>
          <textarea spellCheck={false} maxLength={ref.format === "smiles" ? 2048 : 65536}
            aria-label={"Reference text " + (i + 1)} placeholder={"Paste " + ref.format.toUpperCase()}
            value={ref.text} onChange={event => update(i, { text: event.target.value })} />
          <label>Particle numbers<input value={ref.map} placeholder="e.g. 12, 14, 13" maxLength={2304}
            onChange={event => update(i, { map: event.target.value })} /></label>
        </div>)}
        <button type="button" className="secondary-button" disabled={references.length >= 16}
          onClick={() => { change(true, [...references, { format: "smiles", text: "", map: "" }]); }}>
          <Plus size={15}/>Add ligand reference
        </button>
      </>}
    </fieldset>
  </details>;
}
