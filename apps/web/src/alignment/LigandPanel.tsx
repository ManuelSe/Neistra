import { WindowFrame } from "../components/WindowFrame";
import { CircleHelp, Crosshair, LockKeyhole } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { Project } from "../api/types";
import { IconButton } from "../components/IconButton";
import { chooseMobiles, chooseReference, methods, type LigandPanelState, type Method } from "./ligand";
import { useLigandPicking, type LigandScene } from "./ligandPicking";
import { LigandPairs } from "./LigandPairs";
import { LigandProgress, LigandResults } from "./LigandResults";
import { ReferenceLigand, type InstancePick } from "./ReferenceLigand";
import "./ligand.css";

type Props = { project: Project; state: LigandPanelState; scene: LigandScene };

export function LigandPanel({ project, state, scene }: Props) {
  const { labels, entries, phase, draft, result, committed, blocked, change, run, close, stop, undo } = state;
  const { options, copies, reference_id: referenceId, mobile_ids: ids } = draft;
  const reference = entries.find(e => e.id === referenceId);
  const mobiles = entries.filter(e => e.structure_type === "ligand" && e.id !== referenceId);
  const selected = new Set(ids);
  const locked = !copies && mobiles.some(e => e.locked && selected.has(e.id));
  const embedded = reference && reference.structure_type !== "ligand";
  const panel = useRef<HTMLElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const [settings, setSettings] = useState(false);
  const [picking, setPicking] = useState<"reference" | "mobile" | null>(null);
  const [incomplete, setIncomplete] = useState(false);
  const [pairPicking, setPairPicking] = useState(false);
  const [pickError, setPickError] = useState<string>();
  const [pick, setPick] = useState<InstancePick>();
  const [help, setHelp] = useState(false);
  const finished = committed !== undefined;
  const reviewing = !!result && !settings;
  const editing = !phase && !finished && !reviewing;
  const choosingPairs = options.method === "manual" && !!ids.length && (!embedded || !!draft.embedded);
  const pairsReady = options.method !== "manual" || ids.every(id => (options.pairs[id]?.length ?? 0) >= 3);
  const limit = ids.length > 64 ? "Choose up to 64 mobiles."
    : options.flexible && ids.length * options.samples > 128 ? "Use fewer mobiles or reduce samples under Advanced (128 total)." : null;
  const canPreview = !limit && !incomplete && pairsReady && !!reference && (!embedded || !!draft.embedded) && !!ids.length && !locked && !blocked;
  const canApply = canPreview && !!result && !Object.keys(result.errors).length && result.patches.length === ids.length;

  useLayoutEffect(() => { panel.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    if (phase || result || state.message) {
      setSettings(false);
      feedback.current?.focus({ preventScroll: true });
    }
  }, [phase, result, state.message]);
  useLayoutEffect(() => {
    if (feedback.current) feedback.current.scrollTop = 0;
  }, [reviewing, phase, picking, pairPicking, state.message]);

  function stopPick(reason?: string) {
    setPicking(null);
    setPickError(reason);
  }
  function setReference(id: string, picked?: InstancePick) {
    stopPick();
    setPick(picked);
    const next = chooseReference(draft, id, entries);
    change(picked ? { ...next, embedded: undefined, options: { ...next.options, pairs: {} } } : next);
  }
  function toggle(id: string) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    change(chooseMobiles(draft, mobiles.filter(e => selected.has(e.id)).map(e => e.id)));
  }
  function startPick(role: "reference" | "mobile") {
    if (result) change(draft);
    setPickError(undefined);
    setPicking(role);
  }
  useLigandPicking(scene, !!picking && editing, event => {
    const { structure_id: id, atom_id: atom } = event.reference;
    const entry = entries.find(e => e.id === id);
    if (!entry || entry.current_artifact_id !== event.source.artifactId) {
      setPickError("Pick an included small molecule.");
    } else if (picking === "mobile") {
      if (!mobiles.some(e => e.id === id)) setPickError("Pick a standalone mobile other than the reference.");
      else { toggle(id); stopPick(); }
    } else if (entry.structure_type === "ligand") setReference(id);
    else {
      const residue = event.source.normalized.atoms.find(a => a.id === atom)?.residue_id;
      const component = event.source.hierarchy.components.find(c => c.atom_ids.includes(atom)
        || (residue != null && c.residue_ids.includes(residue)));
      if (!component || component.category === "protein") setPickError("Pick an atom in the bound ligand.");
      else setReference(id, { entry: id, component: component.id, atom });
    }
  }, stopPick);
  const update = (patch: Partial<typeof options>) => change({ ...draft, options: { ...options, ...patch } });
  const title = !finished ? "Ligand Superposition" : committed === state.revision ? "Already aligned"
    : copies ? `Created ${ids.length} aligned ${ids.length === 1 ? "copy" : "copies"}`
      : `Aligned ${ids.length} ${ids.length === 1 ? "ligand" : "ligands"}`;
  return <aside data-floating-panel ref={panel} className="alignment-panel ligand-panel" aria-label="Ligand Superposition"
    data-compact={picking || pairPicking ? "picking" : reviewing || phase ? "review" : undefined}
    tabIndex={-1} onKeyDown={e => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (picking) stopPick();
      else if (phase === "preview") stop();
      else close();
    }}>
    <WindowFrame name="Ligand Superposition" kind="tool" headingClass="alignment-heading"
      closeLabel={finished ? "Dismiss alignment" : null} onClose={close}
      title={<strong role="status">{title}</strong>}>
    <div ref={feedback} tabIndex={-1} className="ligand-content">
    {editing && state.message && !picking && !pairPicking && <div role="alert">{state.message}</div>}
    {picking && <div role="status" className="ligand-row">
      <span>{picking === "reference" ? "Pick a reference ligand" : "Pick a mobile to toggle"}
        {pickError && <span role="alert">{pickError}</span>}</span>
      <button onClick={() => stopPick()}>Stop picking</button>
    </div>}
    {editing && !picking && <div className="ligand-settings alignment-advanced alignment-stack">
      {!pairPicking && <>
      {pickError && <small role="alert">{pickError}</small>}
      {reference && <>
        <div className="ligand-row">
          <label>Reference<select value={referenceId} onChange={e => setReference(e.target.value)}>
            {entries.map(e => <option value={e.id} key={e.id}>{labels.get(e.id)}{e.structure_type !== "ligand" ? " · embedded" : ""}</option>)}
          </select></label>
          <IconButton label="Pick reference" disabled={!scene.ready && !result} onClick={() => startPick("reference")}>
            <Crosshair size={16}/>
          </IconButton>
        </div>
        {embedded && <ReferenceLigand key={JSON.stringify([reference.id, pick])} project={project} entry={reference}
          pick={pick} value={draft.embedded} clearPick={() => setPick(undefined)}
          choose={value => change({ ...draft, embedded: value, options: { ...options, pairs: {} } })}/>}
      </>}
      {mobiles.length ? <fieldset>
        <legend className="sr-only">Mobiles</legend>
        <div className="ligand-row">
          <strong>Mobiles · {ids.length}</strong>
          <button onClick={() => change(chooseMobiles(draft, mobiles.map(e => e.id)))}>All</button>
          <button onClick={() => change(chooseMobiles(draft, []))}>None</button>
          <IconButton label="Pick mobile" tooltip="Pick a mobile to toggle" disabled={!scene.ready && !result}
            onClick={() => startPick("mobile")}><Crosshair size={16}/></IconButton>
        </div>
        <div className="alignment-mobiles">
          {mobiles.map(e => <label key={e.id} className="alignment-check">
            <input type="checkbox" checked={selected.has(e.id)} onChange={() => toggle(e.id)}/>
            {labels.get(e.id)}{e.locked && <LockKeyhole size={14} aria-label="Locked"/>}
          </label>)}
        </div>
      </fieldset> : <small role="status">Include a standalone small molecule to move and a different reference ligand.</small>}
      {locked && <small role="alert">Create aligned copies or deselect locked mobiles.</small>}
      <div className="ligand-row">
        <label>Method<select value={options.method} onChange={e => update({ method: e.target.value as Method })}>
          {Object.entries(methods).map(([id, [name, hint]]) => <option key={id} value={id} title={hint}>{name}</option>)}
        </select></label>
        <label>Mode<select value={options.flexible ? "flexible" : "rigid"} onChange={e => update({ flexible: e.target.value === "flexible" })}>
          <option value="rigid">Rigid</option><option value="flexible">Flexible</option>
        </select></label>
        <IconButton label="Method help" tooltip={methods[options.method][1]} aria-expanded={help} onClick={() => setHelp(!help)}>
          <CircleHelp size={16}/>
        </IconButton>
      </div>
      {help && <div className="alignment-stack">{Object.values(methods).map(([method, description]) =>
        <span key={method}><strong>{method}</strong> · {description}</span>)}</div>}
      </>}
      {choosingPairs && <LigandPairs state={state} scene={scene} picking={pairPicking} setPicking={setPairPicking} setIncomplete={setIncomplete}/>}
      {!pairPicking && <>
      {limit && <small role="alert">{limit}</small>}
      {options.flexible && <small className="ligand-warning">Changes only the active mobile conformation. Requires rotatable bonds and resolved stereochemistry.</small>}
      <label className="alignment-check"><input type="checkbox" checked={copies}
        onChange={e => change({ ...draft, copies: e.target.checked })}/>Create aligned copies</label>
      <details>
        <summary>Advanced</summary>
        <div className="alignment-stack">
          {options.flexible && <label>Conformer samples<select value={options.samples}
            onChange={e => update({ samples: Number(e.target.value) })}>
            {Array.from({ length: 16 }, (_, i) => <option key={i}>{i + 1}</option>)}
          </select></label>}
          <small>{options.flexible ? "Seeded ETKDGv3 with MMFF94 relaxation. Use 1–12 rotatable bonds, up to 64 heavy atoms and rings smaller than 9 atoms."
            : "One rigid transform moves all conformers together."}</small>
          <small>Lower mapped RMSD is closer. Overlap runs from 0 to 1, higher is closer. Compare like methods only.</small>
        </div>
      </details>
      </>}
    </div>}
    {!editing && !picking && <div className="alignment-feedback alignment-stack">
      {phase ? <LigandProgress project={project.id} phase={phase} key={state.progressId} id={state.progressId}/>
        : <LigandResults state={state}/>}
    </div>}
    </div>
    {!picking && !pairPicking && <footer>
      {finished ? committed === project.revision && committed !== state.revision &&
        <button disabled={blocked} onClick={() => { close(); undo(); }}>Undo</button> : <>
        {!phase && <>
          {result && <button aria-expanded={settings} onClick={() => setSettings(!settings)}>{settings ? "Show fit" : "Fit settings"}</button>}
          {!result && <button disabled={!canPreview} className="ligand-primary" onClick={() => run(draft)}>Preview</button>}
          <button disabled={!canApply} className={result ? "ligand-primary" : ""} onClick={() => run(draft, true)}>Apply</button>
        </>}
        <button disabled={phase === "apply"} onClick={phase === "preview" ? stop : close}>Cancel</button>
      </>}
    </footer>}
    </WindowFrame>
  </aside>;
}
