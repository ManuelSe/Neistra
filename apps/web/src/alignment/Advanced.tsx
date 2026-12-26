import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { MolecularComponent, StructureProjection } from "../api/types";
import { useSelectionStore } from "../store/selection";
import { useWorkspaceStore } from "../store/workspace";
import { isCompleteProjection, structureQueryKey } from "../structures/query";
import type { AlignmentControls } from "./reference";
import "./advanced.css";

type Pair = [number, number];
export type Options = {
  method: "auto" | "sequence" | "structure" | "identity";
  anchors: "ca" | "backbone";
  cutoff: number | null;
  region: "whole" | "residues" | "atoms" | "pocket" | "manual-residues" | "manual-atoms";
  ids: number[];
  ligand_id: string | null;
  radius: number;
  overrides: Record<string, Record<string, string>>;
  pairs: Record<string, Pair[]>;
};
export type Draft = { reference_id: string; mobile_ids: string[]; copies: boolean; options: Options };
type Props = { value: Draft; onChange: (draft: Draft) => void; controls: AlignmentControls; disabled: boolean };
const help = {
  auto: "Choose a method for each mobile protein.",
  sequence: "For related sequences with different numbering or mutations.",
  structure: "For similar folds with little sequence similarity.",
  identity: "For matching chain, residue and atom identities.",
};
const regions = {
  whole: "Whole protein", chain: "Chain", domain: "Domain", residues: "Selected residues",
  atoms: "Selected atoms", pocket: "Binding site", "manual-residues": "Residue pairs", "manual-atoms": "Atom pairs",
};
type Region = keyof typeof regions;

function components(source: StructureProjection, category: "protein" | "ligand") {
  return source.hierarchy.components.filter(c => c.category === category && c.classification_status === "assigned");
}

function choices(list: MolecularComponent[]) {
  return list.map((c, i) => <option key={c.id} value={c.id}>{c.display_label} · {i + 1}</option>);
}

function residueNames(source: StructureProjection) {
  const chains = new Map(source.structure.chains.map(c => [c.id, c.name]));
  const protein = new Set(components(source, "protein").flatMap(c => c.residue_ids));
  return new Map(source.structure.residues.filter(r => protein.has(r.id)).map(r =>
    [r.id, `${chains.get(r.chain_id) || "–"} · ${r.name} ${r.author_number ?? r.label_number ?? r.id}${r.insertion_code ?? ""}`]));
}

function names(source: StructureProjection, atoms: boolean) {
  const residues = residueNames(source);
  if (!atoms) return residues;
  const result = new Map<number, string>();
  for (const a of source.structure.atoms) {
    const residue = a.residue_id === null ? null : residues.get(a.residue_id);
    if (residue) result.set(a.id, `${residue} · ${a.name}${a.alternate_location ? " (" + a.alternate_location + ")" : ""}`);
  }
  return result;
}

export function PairChoice({ label, items, selected, choose, used }: {
  label: string; items: Map<number, string>; selected: number; choose: (id: number) => void; used: number[];
}) {
  const [filter, setFilter] = useState("");
  const search = filter.trim().toLowerCase();
  const options = [];
  for (const [id, title] of items) {
    const text = `${title} · #${id}`;
    if (used.includes(id) || !text.toLowerCase().includes(search)) continue;
    options.push(<option key={id} value={id}>{text}</option>);
    if (options.length === 50) break;
  }
  return <div className="alignment-stack">
    <input type="search" placeholder="Name or #ID" aria-label={`Find ${label}`} value={filter}
      onChange={e => { setFilter(e.target.value); choose(0); }} />
    <select aria-label={label} value={selected} onChange={e => choose(Number(e.target.value))}>
      <option value={0}>{options.length ? label : "No matches"}</option>{options}
    </select>
    {options.length === 50 && <small>Showing first 50. Filter to narrow.</small>}
  </div>;
}

function PairEditor({ reference, mobile, atoms, pairs, update }: {
  reference: StructureProjection; mobile: StructureProjection; atoms: boolean; pairs: Pair[]; update: (pairs: Pair[]) => void;
}) {
  const left = useMemo(() => names(reference, atoms), [reference, atoms]);
  const right = useMemo(() => names(mobile, atoms), [mobile, atoms]);
  const [a, setA] = useState(0);
  const [b, setB] = useState(0);
  const kind = atoms ? "atom" : "residue";
  function move(index: number, delta: number) {
    const next = pairs.slice();
    next.splice(index + delta, 0, ...next.splice(index, 1));
    update(next);
  }
  return <>
    <div className="alignment-columns">
      <PairChoice label={`Reference ${kind}`} items={left} selected={a} choose={setA} used={pairs.map(p => p[0])} />
      <PairChoice label={`Mobile ${kind}`} items={right} selected={b} choose={setB} used={pairs.map(p => p[1])} />
    </div>
    <button type="button" disabled={!a || !b} onClick={() => {
      update([...pairs, [a, b]]); setA(0); setB(0);
    }}><Plus size={14} aria-hidden />Add pair</button>
    <small>{pairs.length} pairs · Choose at least three noncollinear atom matches.</small>
    {pairs.map(([x, y], i) => <div className="alignment-pair" key={x}>
      <span>{i + 1}. {left.get(x)} #{x} → {right.get(y)} #{y}</span>
      <button type="button" aria-label={`Move pair ${i + 1} up`} disabled={!i}
        onClick={() => move(i, -1)}><ArrowUp size={14} /></button>
      <button type="button" aria-label={`Move pair ${i + 1} down`} disabled={i === pairs.length - 1}
        onClick={() => move(i, 1)}><ArrowDown size={14} /></button>
      <button type="button" aria-label={`Remove pair ${i + 1}`}
        onClick={() => update(pairs.filter((_, j) => j !== i))}><X size={14} /></button>
    </div>)}
  </>;
}

function RegionInputs({ reference, options, change }: {
  reference: StructureProjection; options: Options; change: (patch: Partial<Options>) => void;
}) {
  const [scope, setScope] = useState<Region>(options.region);
  const chains = components(reference, "protein");
  const ligands = components(reference, "ligand");
  const chain = chains.find(c => c.residue_ids.includes(options.ids[0])) ?? chains[0];
  const labels = useMemo(() => residueNames(reference), [reference]);
  function selected(region: "atoms" | "residues") {
    const { projectId, selection } = useSelectionStore.getState();
    if (projectId !== useWorkspaceStore.getState().activeProjectId) return [];
    const ids = new Set(selection.atoms.filter(a => a.structure_id === reference.entry_id).map(a => a.atom_id));
    const atoms = reference.structure.atoms.filter(a => ids.has(a.id) && a.residue_id !== null && labels.has(a.residue_id));
    return region === "atoms" ? atoms.map(a => a.id) : [...new Set(atoms.map(a => a.residue_id!))];
  }
  function choose(next: Region) {
    setScope(next);
    const range = next === "chain" || next === "domain";
    change({ region: range ? "residues" : next,
      ids: range ? chains[0].residue_ids : next === "residues" || next === "atoms" ? selected(next) : [],
      ligand_id: next === "pocket" ? ligands[0]?.id ?? null : null, radius: options.radius > 0 ? options.radius : 5, pairs: {},
      overrides: next.startsWith("manual-") ? {} : options.overrides });
  }
  const start = chain.residue_ids.indexOf(options.ids[0]);
  const end = chain.residue_ids.indexOf(options.ids.at(-1)!);
  return <>
    <label>Fit region<select value={scope} onChange={e => choose(e.target.value as Region)}>
      {Object.entries(regions).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
    </select></label>
    {(scope === "chain" || scope === "domain") && <label>Reference chain
      <select value={chain.id} onChange={e => change({ ids: chains.find(c => c.id === e.target.value)!.residue_ids })}>
        {choices(chains)}
      </select>
    </label>}
    {scope === "domain" && <div className="alignment-columns">
      {["From", "Through"].map((title, i) => <label key={title}>{title}
        <select value={i ? end : start} onChange={e => {
          const index = Number(e.target.value);
          change({ ids: chain.residue_ids.slice(i ? start : index, (i ? index : end) + 1) });
        }}>{chain.residue_ids.map((id, j) => <option key={id} value={j} disabled={i ? j < start : j > end}>
          {labels.get(id)} · #{id}
        </option>)}</select>
      </label>)}
    </div>}
    {(scope === "atoms" || scope === "residues") && <>
      <button type="button" onClick={() => change({ ids: selected(scope) })}>Use current selection</button>
      <small role="status">{options.ids.length ? `${options.ids.length} reference protein ${scope} captured.`
        : `Select reference protein ${scope} and use the selection.`}</small>
    </>}
    {scope === "pocket" && (ligands.length ? <>
      <label>Reference ligand<select value={options.ligand_id ?? ""} onChange={e => change({ ligand_id: e.target.value })}>
        {choices(ligands)}
      </select></label>
      <label>Radius (Å)<input type="number" min="0.1" step="any" value={options.radius || ""}
        onChange={e => change({ radius: Number(e.target.value) })} /></label>
      <small>Nearby reference residues are matched even when the mobile has no ligand.</small>
    </> : <small role="alert">Choose a reference with a bound ligand.</small>)}
  </>;
}

export function Advanced({ value, onChange, controls, disabled }: Props) {
  const client = useQueryClient();
  const project = useWorkspaceStore(s => s.activeProjectId);
  const { reference_id, mobile_ids, options } = value;
  const { labels, entries } = controls;
  // The reference hook observes complete immutable projections for all eligible entries.
  function projection(id: string) {
    const artifact = entries.find(e => e.id === id)?.current_artifact_id;
    const source = client.getQueryData<StructureProjection>(structureQueryKey(project ?? "", id, artifact));
    return isCompleteProjection(source, id, artifact) ? source : undefined;
  }
  const reference = projection(reference_id);
  if (!reference) return <small role="alert">Reference unavailable. Reopen Protein Alignment.</small>;
  const change = (patch: Partial<Options>) => onChange({ ...value, options: { ...options, ...patch } });
  const manual = options.region === "manual-atoms" || options.region === "manual-residues";
  function toggle(id: string, checked: boolean) {
    const remaining = mobile_ids.filter(m => m !== id);
    const pairs = { ...options.pairs }, overrides = { ...options.overrides };
    delete pairs[id];
    delete overrides[id];
    onChange({ ...value, mobile_ids: checked ? [...remaining, id] : remaining, options: { ...options, overrides, pairs } });
  }
  return <fieldset className="alignment-advanced alignment-stack" disabled={disabled}>
    <label>Reference<select value={reference_id} onChange={e => {
      const id = e.target.value;
      const targets = new Set(mobile_ids);
      if (targets.has(id)) targets.add(reference_id);
      onChange({ ...value, reference_id: id, mobile_ids: entries.map(m => m.id).filter(m => m !== id && targets.has(m)),
        options: { ...options, region: "whole", ligand_id: null, radius: options.radius > 0 ? options.radius : 5,
          ids: [], overrides: {}, pairs: {} } });
    }}>{entries.map(e => <option key={e.id} value={e.id}>{labels.get(e.id)}</option>)}</select></label>
    <fieldset className="alignment-mobiles"><legend>Mobile proteins · {mobile_ids.length}</legend>
      {entries.filter(e => e.id !== reference_id).map(e => <label key={e.id} className="alignment-check">
        <input type="checkbox" checked={mobile_ids.includes(e.id)} onChange={event => toggle(e.id, event.target.checked)} />
        {labels.get(e.id)}{e.locked ? " (locked)" : ""}
      </label>)}
    </fieldset>
    {!mobile_ids.length && <small role="alert">Choose a mobile protein.</small>}
    {!manual && <>
      <label>Matching<select value={options.method} onChange={e => change({ method: e.target.value as Options["method"], overrides: {} })}>
        <option value="auto">Automatic</option><option value="sequence">Sequence</option>
        <option value="structure">Structure</option><option value="identity">Common identity</option>
      </select></label>
      <small>{help[options.method]}</small>
    </>}
    <RegionInputs key={reference_id} reference={reference} options={options} change={change} />
    {manual && mobile_ids.map(id => {
      const mobile = projection(id);
      return mobile && <div className="alignment-stack" key={reference_id + id + options.region}>
        <strong>{labels.get(id)}</strong>
        <PairEditor reference={reference} mobile={mobile} atoms={options.region === "manual-atoms"}
          pairs={options.pairs[id] ?? []} update={pairs => change({ pairs: { ...options.pairs, [id]: pairs } })} />
      </div>;
    })}
    <details><summary>Fit settings</summary>
      <div className="alignment-stack">
        {options.region !== "manual-atoms" && options.region !== "atoms" && <label>Fit atoms
          <select value={options.anchors} onChange={e => change({ anchors: e.target.value as Options["anchors"] })}>
            <option value="ca">Cα</option><option value="backbone">Backbone</option>
          </select>
        </label>}
        <label className="alignment-check"><input type="checkbox" checked={options.cutoff !== null}
          onChange={e => change({ cutoff: e.target.checked ? 3 : null })} />Reject outliers</label>
        {options.cutoff !== null && <label>Cutoff (Å)<input type="number" min="0.1" step="any"
          value={options.cutoff || ""} onChange={e => change({ cutoff: Number(e.target.value) })} /></label>}
        {!manual && options.method !== "identity" && mobile_ids.map(id => {
          const source = projection(id);
          if (!source) return null;
          const mapping = options.overrides[id] ?? {};
          return <fieldset key={id} className="alignment-stack"><legend>Chain mapping · {labels.get(id)}</legend>
            {components(reference, "protein").map((chain, i) => <label key={chain.id}>{chain.display_label} · {i + 1}
              <select value={mapping[chain.id] ?? ""} onChange={e => {
                const next = { ...mapping };
                if (e.target.value) next[chain.id] = e.target.value;
                else delete next[chain.id];
                change({ overrides: { ...options.overrides, [id]: next } });
              }}>
                <option value="">Automatic</option>
                {components(source, "protein").map((c, j) => <option value={c.id} key={c.id}
                  disabled={Object.values(mapping).includes(c.id) && mapping[chain.id] !== c.id}>
                  {c.display_label} · {j + 1}
                </option>)}
              </select>
            </label>)}
          </fieldset>;
        })}
      </div>
    </details>
    <label className="alignment-check"><input type="checkbox" checked={value.copies}
      onChange={e => onChange({ ...value, copies: e.target.checked })} />Create aligned copies</label>
    <small>The entire mobile complex moves with the fit.</small>
  </fieldset>;
}
