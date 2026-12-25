import { Eye } from "lucide-react";
import { useRef, useState } from "react";
import type { Entry, NormalizedStructure, ViewerSettings } from "../api/types";
import { Modal } from "../components/Modal";
import { groupAtoms, groups } from "./groups";

interface Props {
  entry: Entry;
  structure?: NormalizedStructure;
  onSettings?: (entryId: string, settings: ViewerSettings) => Promise<void>;
  disabled: boolean;
  pause: () => void;
}

export function Visibility({ entry, structure, onSettings, disabled, pause }: Props) {
  const target = useRef<HTMLElement | null>(null);
  const [draft, set] = useState<ViewerSettings["components"]>();
  const members = structure && groupAtoms(structure);
  if (!members || !onSettings) return null;
  const current = entry.viewer_settings.components;
  const hidden = [...members].reduce((total, [key, ids]) => total + (current[key] === false ? ids.length : 0), 0);
  return <>
    <button type="button" className="trajectory-readout trajectory-visibility" aria-label="Trajectory visibility"
      title="Trajectory visibility" disabled={disabled} onClick={event => { target.current = event.currentTarget; pause(); set(current); }}>
      <Eye size={16}/>{hidden > 0 && <span>{hidden.toLocaleString()} hidden</span>}
    </button>
    {draft && <Modal open title="Trajectory visibility" description={entry.name + " · Atoms by component"}
      returnFocus={() => target.current}
      onOpenChange={open => { if (!open) set(undefined); }}>
      <form className="trajectory-transform trajectory-components" onSubmit={event => {
        event.preventDefault();
        target.current = target.current?.closest(".trajectory-dock") ?? null;
        void onSettings(entry.id, { ...entry.viewer_settings, components: draft }).catch(() => undefined);
        set(undefined);
      }}>
        {groups.map(([, key, title]) => {
          const count = members.get(key)!.length;
          if (!count) return null;
          return <label key={key}>
            <input type="checkbox" aria-label={title} checked={draft[key] !== false}
              onChange={event => set({ ...draft, [key]: event.target.checked })} />
            {title}<span className="trajectory-count">{count.toLocaleString()}</span>
          </label>;
        })}
        <small>Local styles and atom masks still apply.{!!members.get("ligands")?.length && " Unrecognized lipids remain with ligands."}</small>
        <div className="dialog-actions">
          <button type="button" className="secondary-button" onClick={() =>
            set({ ...draft, protein: true, ligands: true, nucleic: true, lipids: true, solvent: true, ions: true })}>Show all</button>
          <button type="submit" className="primary-button">Apply visibility</button>
        </div>
      </form>
    </Modal>}
  </>;
}
