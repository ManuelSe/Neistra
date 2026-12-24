import { Axis3D, Undo2 } from "lucide-react";
import { useRef, useState } from "react";
import { IconButton } from "../components/IconButton";
import { Modal } from "../components/Modal";
import type { Availability } from "./availability";
import { hasDisplay, recorded, type DisplaySettings } from "./display";

interface Props {
  limits?: Availability;
  value: DisplaySettings;
  count: number;
  current: number;
  selection: number[];
  pause: () => void;
  apply: (settings: DisplaySettings) => void;
  disabled: boolean;
}

const help: Record<DisplaySettings["pbc"], string> = {
  off: "Keep the recorded periodic images.",
  whole: "Rejoin molecules split across cell boundaries using topology bonds.",
  wrap: "Make molecules whole and move each centroid into the cell.",
  solvent: "Make molecules whole and place water and ions near the solute centroid.",
  continuous: "Track whole molecules from the first frame. Large jumps between saved frames can be ambiguous.",
};

export function TransformControls(props: Props) {
  const target = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const active = hasDisplay(props.value);
  return <>
    <IconButton label="Display transforms" aria-pressed={active} disabled={props.disabled}
      onClick={event => { target.current = event.currentTarget; props.pause(); setOpen(true); }}>
      <Axis3D size={16} color={active ? "var(--accent-strong)" : undefined} />
    </IconButton>
    {open && <TransformDialog {...props} returnFocus={() => target.current} apply={settings => {
      target.current = target.current?.closest(".trajectory-dock") ?? null;
      props.apply(settings);
    }} close={() => setOpen(false)} />}
  </>;
}

function TransformDialog({ limits, value, count, current, selection, close, apply, returnFocus }: Props & { close: () => void; returnFocus: () => HTMLElement | null }) {
  const [draft, set] = useState(value);
  const needsCenter = draft.center === "selection" || draft.center === "molecule";
  const needsFit = draft.fit === "selection";
  const update = (fields: Partial<DisplaySettings>) => set(d => ({ ...d, ...fields }));
  const fit = limits?.fit;
  const blockedFit = (mode: keyof NonNullable<typeof fit>) => !!fit && fit[mode] < 3;
  const mixed = draft.center === "molecule" && limits?.oneMolecule && !limits.oneMolecule(draft.center_ids);
  const blocked = (draft.pbc !== "off" && limits?.periodic) ||
    (draft.pbc === "solvent" && limits?.solvent) || (draft.show_box && limits?.cell) ||
    (draft.center === "molecule" && (limits?.graph || mixed)) ||
    (draft.center === "protein" && limits?.protein === 0) || (draft.center === "ligand" && limits?.ligand === 0) ||
    (draft.fit !== "off" && draft.fit !== "selection" && blockedFit(draft.fit));
  const valid = !blocked && (!needsCenter || draft.center_ids.length > 0) && (!needsFit || draft.fit_ids.length >= 3);
  return <Modal open title="Display transforms" returnFocus={returnFocus} onOpenChange={visible => { if (!visible) close(); }}
    description="Adjust the view without changing the recording.">
    <form className="trajectory-transform" onSubmit={event => {
      event.preventDefault();
      if (!valid) return;
      apply({ ...draft, center_ids: needsCenter ? draft.center_ids : [], fit_ids: needsFit ? draft.fit_ids : [],
        reference: draft.fit === "off" ? 0 : draft.reference });
      close();
    }}>
      <label>Periodic boundaries<select value={draft.pbc} aria-describedby="trajectory-periodic-help"
        onChange={event => update({ pbc: event.target.value as DisplaySettings["pbc"] })}>
        <option value="off">Off</option><option value="whole" disabled={!!limits?.periodic}>Make whole</option>
        <option value="wrap" disabled={!!limits?.periodic}>Wrap molecules</option><option value="solvent" disabled={!!limits?.periodic || !!limits?.solvent}>Reimage solvent</option>
        <option value="continuous" disabled={!!limits?.periodic}>Unwrap continuously</option>
      </select></label>
      <small id="trajectory-periodic-help">{limits?.periodic || help[draft.pbc]}
        {!limits?.periodic && limits?.solvent && " " + limits.solvent}</small>
      <label><input type="checkbox" disabled={!!limits?.cell && !draft.show_box} checked={draft.show_box}
        onChange={event => update({ show_box: event.target.checked })} />Show cell</label>
      <label>Align on<select value={draft.fit}
        onChange={event => update({ fit: event.target.value as DisplaySettings["fit"] })}>
        <option value="off">Off</option><option value="backbone" disabled={blockedFit("backbone")}>Protein backbone</option>
        <option value="ca" disabled={blockedFit("ca")}>Cα</option><option value="heavy" disabled={blockedFit("heavy")}>Protein heavy atoms</option>
        <option value="selection">Selection or pocket</option>
      </select></label>
      {(blockedFit("ca") || blockedFit("backbone") || blockedFit("heavy") || needsFit) &&
        <small>Alignment needs at least three matching, noncollinear atoms.</small>}
      {needsFit && <>
        <button className="secondary-button" type="button" disabled={selection.length < 3}
          onClick={() => update({ fit_ids: selection })}>Use selection for alignment ({selection.length})</button>
        <small>{draft.fit_ids.length} atoms saved for fitting. Choose at least three noncollinear atoms in this entry.</small>
      </>}
      {draft.fit !== "off" && <>
        <label>Reference frame<input aria-label="Reference frame" type="number" required min={1} max={count}
          value={Number.isInteger(draft.reference) ? draft.reference + 1 : ""}
          onChange={event => update({ reference: event.target.valueAsNumber - 1 })} /></label>
        <div className="dialog-actions">
          <button type="button" className="secondary-button" onClick={() => update({ reference: 0 })}>First frame</button>
          <button type="button" className="secondary-button" onClick={() => update({ reference: current })}>Use current ({current + 1})</button>
        </div>
      </>}
      <label>Center on<select value={draft.center}
        onChange={event => update({ center: event.target.value as DisplaySettings["center"] })}>
        <option value="off">Off</option><option value="system">Entire system</option>
        <option value="protein" disabled={limits?.protein === 0}>Protein</option><option value="ligand" disabled={limits?.ligand === 0}>Ligand</option>
        <option value="molecule" disabled={!!limits?.graph}>Selected molecule</option><option value="selection">Selected atoms</option>
      </select></label>
      {limits?.graph && limits.cell && <small>{limits.graph}</small>}
      {mixed && <small>Choose atoms from a single molecule.</small>}
      {(limits?.protein === 0 || limits?.ligand === 0) && <small>
        {limits.protein === 0 && "No protein atoms. "}{limits.ligand === 0 && "No ligand atoms."}
      </small>}
      {needsCenter && <>
        <button type="button" className="secondary-button" disabled={!selection.length}
          onClick={() => update({ center_ids: selection })}>Use selection for centering ({selection.length})</button>
        <small>{draft.center_ids.length} atoms saved for centering.{draft.center === "molecule" && " Select atoms from one molecule."}</small>
      </>}
      {draft.center !== "off" && <small>Move the geometric center to the origin after alignment.</small>}
      <div className="dialog-actions">
        <button type="button" className="secondary-button" onClick={() => set(recorded)}><Undo2 size={14}/> Reset</button>
        <button type="button" className="secondary-button" onClick={close}>Cancel</button>
        <button className="primary-button" disabled={!valid}>Apply transforms</button>
      </div>
    </form>
  </Modal>;
}
