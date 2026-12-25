import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import type { Entry, Project } from "../api/types";
import { currentInventory, inventoryOptions, PAGE_SIZE, useInventoryQualification } from "../ligands/presentation";
import type { LigandCandidateView } from "../ligands/types";
import type { LigandDraft } from "./ligand";

export type InstancePick = { entry: string; component: string; atom: number };

export function ReferenceLigand({ project, entry, value, pick, choose, clearPick }: {
  project: Project; entry: Entry; value?: LigandDraft["embedded"]; pick?: InstancePick;
  choose: (value?: LigandDraft["embedded"]) => void; clearPick: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState<LigandCandidateView>("likely");
  const view = pick ? "all" : filter;
  const qualification = useInventoryQualification(project, entry);
  const query = useQuery(inventoryOptions(project, entry, offset, qualification, view, pick?.component));
  const page = !query.isError && !qualification.blocked && currentInventory(query.data, project, entry, {offset, view});
  const options = page ? page.candidates.filter(c => page.selectable_candidate_keys.includes(c.candidate_key)
    && (!pick || c.atom_ids.includes(pick.atom))) : [];
  const match = page && pick && page.total === 1 && options.length === 1 ? options[0] : undefined;
  useEffect(() => {
    if (page && match && !value) choose({ candidate: match, hash: page.input_hash });
  }, [match, page, choose, value]);
  const stale = !query.isPending && (!page || (value && page.input_hash !== value.hash));
  useEffect(() => { if (value && stale) choose(); }, [value, stale, choose]);
  function browse(index: number) {
    setOffset(index);
    choose();
  }
  return <div className="alignment-stack">
    <label>Reference ligand
      <select value={value?.candidate.candidate_key ?? ""} disabled={!page || !options.length}
        onChange={event => {
          const candidate = options.find(c => c.candidate_key === event.target.value);
          choose(page && candidate ? { candidate, hash: page.input_hash } : undefined);
        }}>
        <option value="">{query.isPending ? "Checking ligands…" : options.length ? "Choose an instance" : "No available instance"}</option>
        {value && !options.some(c => c.candidate_key === value.candidate.candidate_key) &&
          <option value={value.candidate.candidate_key}>{value.candidate.label}</option>}
        {options.map((c, index) => <option key={c.candidate_key} value={c.candidate_key}>{c.label} · #{offset + index + 1}</option>)}
      </select>
    </label>
    {stale && <p role="alert">Could not verify this ligand. <button type="button" onClick={() => void query.refetch()}>Retry</button></p>}
    {page && !options.length && <small role="status">{pick ? "Pick a ligand atom or choose an instance below." : "No selectable ligand on this page."}</small>}
    {page && page.warnings.length > 0 && <details><summary>Input warnings ({page.warnings.length})</summary>
      {page.warnings.map((warning, i) => <p key={i}>{warning}</p>)}</details>}
    <div className="ligand-row">
      {pick ? <button type="button" onClick={() => { clearPick(); browse(0); }}>Browse ligands</button>
        : <button type="button" onClick={() => { setFilter(view === "likely" ? "all" : "likely"); browse(0); }}>
          {view === "likely" ? "All instances" : "Likely ligands"}</button>}
      {page && page.total > PAGE_SIZE && <>
        <button type="button" aria-label="Previous ligands" disabled={!offset} onClick={() => browse(offset - PAGE_SIZE)}><ChevronLeft size={16}/></button>
        {1 + offset / PAGE_SIZE} / {Math.ceil(page.total / PAGE_SIZE)}
        <button type="button" aria-label="Next ligands" disabled={offset + PAGE_SIZE >= page.total} onClick={() => browse(offset + PAGE_SIZE)}><ChevronRight size={16}/></button>
      </>}
    </div>
  </div>;
}
