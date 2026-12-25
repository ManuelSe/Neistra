import { Crosshair, Pencil, Plus, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { IconButton } from "../components/IconButton";
import type { ViewerMeasurementTarget, ViewerStructure } from "../viewer/MolecularViewer";
import { PairChoice } from "./Advanced";
import type { AtomPair, LigandPanelState } from "./ligand";
import { useLigandPicking, type LigandScene } from "./ligandPicking";

function heavyAtoms(source?: ViewerStructure, ids?: number[]) {
  const members = ids && new Set(ids);
  const names = new Map<number, string>();
  for (const atom of source?.normalized.atoms ?? []) {
    if (members && !members.has(atom.id) || /^(H|D|T)$/i.test(atom.element)) continue;
    names.set(atom.id, atom.name || atom.element);
  }
  return names;
}

const noPairs: AtomPair[] = [];

type Props = {
  state: LigandPanelState; scene: LigandScene;
  setIncomplete: (value: boolean) => void;
  picking: boolean; setPicking: (value: boolean) => void;
};

export function LigandPairs(props: Props) {
  const { draft, labels } = props.state;
  const [target, setTarget] = useState("");
  const mobile = draft.mobile_ids.includes(target) ? target : draft.mobile_ids[0];
  return <>
    {!props.picking && <label>Active mobile
      <select value={mobile} onChange={event => setTarget(event.target.value)}>
        {draft.mobile_ids.map(id => <option key={id} value={id}>
          {labels.get(id)} · {draft.options.pairs[id]?.length ?? 0} pairs
        </option>)}
      </select>
    </label>}
    <PairEditor key={JSON.stringify([draft.reference_id, draft.embedded?.candidate.candidate_key, mobile])}
      {...props} mobile={mobile}/>
  </>;
}

function PairEditor({ state, scene, mobile, picking, setPicking, setIncomplete }: Props & { mobile: string }) {
  const { draft, labels, change } = state;
  const { viewer, sources, ready } = scene;
  const reference = sources.find(s => s.entryId === draft.reference_id);
  const moving = sources.find(s => s.entryId === mobile);
  const members = draft.embedded?.candidate.atom_ids;
  const left = useMemo(() => heavyAtoms(reference, members), [reference, members]);
  const right = useMemo(() => heavyAtoms(moving), [moving]);
  const pairs = draft.options.pairs[mobile] ?? noPairs;
  const [editing, setEditing] = useState<number | null>(null);
  const [a, setA] = useState(0);
  const [b, setB] = useState(0);
  const [error, setError] = useState<string>();
  const index = editing ?? pairs.length;
  const other = pairs.filter((_, i) => i !== index);
  const full = index >= 128;

  useLayoutEffect(() => {
    setIncomplete(editing !== null || !!a || !!b);
    return () => setIncomplete(false);
  }, [setIncomplete, editing, a, b]);

  function update(next: AtomPair[]) {
    change({ ...draft, options: { ...draft.options, pairs: { ...draft.options.pairs, [mobile]: next } } });
    setEditing(null);
    setA(0); setB(0); setError(undefined);
  }

  function save(x: number, y: number) {
    const next = pairs.slice();
    next[index] = [x, y];
    update(next);
    if (editing !== null || next.length === 128) setPicking(false);
  }

  function choose(side: "left" | "right", id: number) {
    if (state.result) change(draft);
    if (side === "left") setA(id); else setB(id);
  }

  function stop(reason?: string) {
    setPicking(false);
    setA(0); setB(0); setError(reason);
  }
  useLigandPicking(scene, picking, event => {
    const { structure_id: id, atom_id: atom } = event.reference;
    const expected = a ? mobile : draft.reference_id;
    if (id !== expected) setError(`Choose an atom in ${labels.get(expected)}.`);
    else if (!(a ? right : left).has(atom)) setError("Choose a heavy atom in this ligand.");
    else if (other.some(pair => pair[a ? 1 : 0] === atom)) setError("That atom is already paired.");
    else if (!a) { setA(atom); setError(undefined); }
    else save(a, atom);
  }, stop);

  useEffect(() => {
    if (!viewer?.setAlignmentTargets || !reference || !moving || !ready) return;
    const targets: ViewerMeasurementTarget[] = [];
    const mark = (source: ViewerStructure, atom_id: number, i: number) => {
      if (atom_id) targets.push({ source, index: i + 1, reference: { structure_id: source.entryId, atom_id } });
    };
    pairs.forEach(([x, y], i) => {
      if (i !== editing) { mark(reference, x, i); mark(moving, y, i); }
    });
    mark(reference, a, index);
    mark(moving, b, index);
    void viewer.setAlignmentTargets(targets).catch(() => setError("Pair numbers could not be displayed."));
  }, [viewer, ready, reference, moving, pairs, editing, index, a, b]);
  useEffect(() => () => { void viewer?.setAlignmentTargets?.([]).catch(() => undefined); }, [viewer, ready]);

  return <>
    {error && <div role="alert">{error}</div>}
    {picking ? <div className="ligand-row">
      <span role="status">{index + 1} · Pick {a ? "mobile" : "reference"} {labels.get(a ? mobile : draft.reference_id)}</span>
      <button onClick={() => stop()}>Stop picking</button>
    </div> : <>
      <div className="ligand-row">
        <button disabled={full || !ready && !state.result} onClick={() => {
          if (state.result) change(draft);
          setA(0); setB(0); setError(undefined); setPicking(true);
        }}><Crosshair size={15}/>Pick pairs</button>
        <button disabled={!pairs.length} onClick={() => update([])}>Reset pairs</button>
      </div>
      <small>Choose 3–128 noncollinear heavy atom pairs for each mobile.</small>
      {!full && <>
        <div className="alignment-columns" key={JSON.stringify([editing, pairs.length])}>
          <PairChoice label="Reference atom" items={left} selected={a} choose={id => choose("left", id)} used={other.map(p => p[0])}/>
          <PairChoice label="Mobile atom" items={right} selected={b} choose={id => choose("right", id)} used={other.map(p => p[1])}/>
        </div>
        <div className="ligand-row">
          <button disabled={!a || !b} onClick={() => save(a, b)}>
            <Plus size={15}/>{editing === null ? "Add pair" : `Save pair ${index + 1}`}
          </button>
          {(editing !== null || !!a || !!b) && <button onClick={() => update(pairs)}>Cancel edit</button>}
        </div>
      </>}
      {pairs.map(([x, y], i) => <div key={x} className="alignment-pair">
        <span>{i + 1}. {left.get(x)} #{x} → {right.get(y)} #{y}</span>
        <IconButton label={`Edit pair ${i + 1}`} onClick={() => {
          if (state.result) change(draft);
          setEditing(i); setA(x); setB(y); setError(undefined);
        }}><Pencil size={14}/></IconButton>
        <IconButton label={`Remove pair ${i + 1}`} onClick={() => update(pairs.filter((_, j) => i !== j))}>
          <X size={15}/>
        </IconButton>
      </div>)}
    </>}
  </>;
}
