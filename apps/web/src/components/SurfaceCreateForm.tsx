import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AtomReference, Entry, StructureProjection, SurfaceCreateItem, SurfaceSource } from "../api/types";
import type { SurfaceCreationRequest } from "../surfaces/surfaceManagerSession";
import { assignedSeeds, entryLabel, otherSurfaces, sameSeed, type PocketSeed } from "../surfaces/pocketSeeds";

import { usePocketSeeds } from "../surfaces/usePocketSeeds";

interface Props {
  projectId?: string;
  request: SurfaceCreationRequest;
  entries: readonly Entry[];
  selection: AtomReference[];
  busy: boolean;
  loadPocketStructures?: () => Promise<Map<string, StructureProjection>>;
  onCreate: (items: SurfaceCreateItem[]) => Promise<void>;
  onCancel: () => void;
}

export function SurfaceCreateForm({ projectId, request, entries, selection, busy, loadPocketStructures, onCreate, onCancel }: Props) {
  const [kind, setKind] = useState<SurfaceSource["kind"]>(request.kind ?? "fragment");
  const [entryId, setEntryId] = useState(request.entryId ?? (entries.length === 1 ? entries[0].id : ""));
  const [selectionCapture, setCaptured] = useState(() => [...request.selection]);
  const [profile, setProfile] = useState<"pocket-v1" | "pocket-v2">();
  const [seed, setSeed] = useState<PocketSeed>();
  const [seedLost, setSeedLost] = useState(false);
  const [radius, setRadius] = useState("5");
  const [lostCapture, setLostCapture] = useState(false);
  const lostOwner = useRef(false);
  const [projections, setProjections] = useState<Map<string, StructureProjection> | null>(null);
  const [error, setError] = useState<string | null>(null), [retry, setRetry] = useState(0);
  const [publicationError, setPublicationError] = useState<string | null>(null);
  const unconfirmed = publicationError !== null;
  const form = useRef<HTMLFormElement>(null);
  const loader = useRef(loadPocketStructures); loader.current = loadPocketStructures;
  const latest = useRef(entries); latest.current = entries;
  const alive = useRef(true), pending = useRef(false);
  const context = JSON.stringify(entries.map(entry => [entry.id, entry.current_artifact_id]));
  const lining = kind === "pocket" && profile === "pocket-v2";
  const captured = lining ? seed?.atoms ?? [] : selectionCapture;
  const assigned = useMemo(() => projections ? assignedSeeds(entries, projections) : [], [entries, projections]);
  const checking = kind === "pocket" && projections !== null;
  const [original, live, capture] = usePocketSeeds(projectId, entries, assigned, [
    checking && profile !== "pocket-v1" ? selectionCapture : [],
    checking && lining ? selection : [],
    checking && lining && seed ? seed.atoms : [],
  ]);
  const explicit = original.seed, currentSeed = live.seed;
  const waiting = original.pending || original.failed;
  const failed = [original, live, capture].find(check => check.failed);
  const choices = [...assigned];
  if (explicit && !choices.includes(explicit)) choices.unshift(explicit);
  if (seed && !choices.some(item => sameSeed(item.atoms, seed.atoms))) choices.unshift({ ...seed, label: `Captured · ${seed.label.replace(/^(Active|Assigned|Selection) · /, "")}` });
  const selectedIndex = seed ? choices.findIndex(item => sameSeed(item.atoms, seed.atoms)) : -1;
  useLayoutEffect(() => {
    if (kind !== "pocket" || !projections || profile || waiting) return;
    const active = assigned.filter(choice => choice.active);
    setSeed(lostCapture ? undefined : explicit ?? (active.length === 1 ? active[0] : undefined));
    if (lostCapture) setSeedLost(true);
    setProfile(explicit || active.length || (!selectionCapture.length && !lostCapture) ? "pocket-v2" : "pocket-v1");
  }, [kind, projections, profile, waiting, assigned, explicit, selectionCapture, lostCapture]);
  useLayoutEffect(() => {
    const included = new Set(entries.map(entry => entry.id));
    if (seed && !included.has(seed.atoms[0].structure_id)) { setSeed(undefined); setSeedLost(true); }
    if (selectionCapture.some(atom => !included.has(atom.structure_id))) { setCaptured([]); setLostCapture(true); }
    if (entryId && !included.has(entryId)) { lostOwner.current = true; setEntryId(""); }
  }, [entries, entryId, selectionCapture, seed]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { form.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus(); }, []);
  useEffect(() => {
    if (kind !== "pocket") return;
    let current = true; setProjections(null); setError(null);
    if (!loader.current) { setError("Protein context is unavailable."); return; }
    void loader.current().then(value => {
      if (!current) return;
      setProjections(value);
      const eligible = latest.current.filter(entry => value.get(entry.id)?.hierarchy.components.some(component => component.category === "protein"));
      setEntryId(previous => eligible.some(entry => entry.id === previous) ? previous : !lostOwner.current && eligible.length === 1 ? eligible[0].id : "");
    }).catch(failure => { if (current) setError(failure instanceof Error ? failure.message : "Protein context could not load."); });
    return () => { current = false; };
  }, [kind, context, retry]);
  const others = kind === "pocket" ? otherSurfaces(entries) : null;
  const available = new Map(entries.map(entry => [entry.id, new Set(entry.atom_ids)]));
  const validCapture = captured.length > 0 && captured.every(atom => available.get(atom.structure_id)?.has(atom.atom_id));
  const eligible = kind === "pocket" ? entries.filter(entry => projections?.get(entry.id)?.hierarchy.components.some(component => component.category === "protein")) : entries;
  const owner = eligible.find(entry => entry.id === entryId);
  const validRadius = radius.trim() !== "" && Number.isFinite(Number(radius)) && Number(radius) >= 2 && Number(radius) <= 12 && Number.isInteger(Number(radius) * 2);
  const grouped = new Map<string, number[]>();
  for (const atom of captured) {
    const ids = grouped.get(atom.structure_id) ?? []; ids.push(atom.atom_id); grouped.set(atom.structure_id, ids);
  }
  let reason: string | null = null;
  if (!entries.length) reason = "Include a structure before creating a surface.";
  else if (kind === "pocket" && !projections) reason = error ?? "Loading protein context…";
  else if (kind === "pocket" && !eligible.length) reason = "No entry contains protein context.";
  else if (kind !== "fragment" && !owner) reason = kind === "pocket" ? "Choose a receptor." : "Choose an entry.";
  else if (kind === "pocket" && ((!profile && waiting) || capture.pending || capture.failed)) reason = failed
    ? "Cannot verify the captured ligand." : "Checking ligand selection…";
  else if (lining && !validCapture) reason = seedLost || seed ? "Captured ligand unavailable. Capture a new ligand."
    : choices.length ? "Choose a ligand seed." : "Select a complete ligand or assign one. Use proximity for other selections.";
  else if (lining && !capture.seed) reason = "Captured atoms no longer match a complete ligand. Recapture a ligand.";
  else if (kind !== "entry" && !validCapture) reason = lostCapture
    ? "A captured entry left the workspace. Use a new selection."
    : "Capture a valid, nonempty selection.";
  else if (kind === "pocket" && !validRadius) reason = "Use a radius from 2 to 12 Å in 0.5 Å steps.";
  else if ((kind === "fragment" ? [...grouped.keys()] : [entryId]).some(id => (entries.find(entry => entry.id === id)?.viewer_settings.surface_objects.length ?? 0) >= 16)) reason = "An entry already has 16 surfaces. Remove one before creating another.";
  const submit = async () => {
    if (busy || pending.current || reason || unconfirmed) return;
    pending.current = true; setError(null);
    const items: SurfaceCreateItem[] = kind === "fragment" ? [...grouped].map(([entry_id, ids]) => ({ entry_id,
      source: { kind: "fragment", profile: "molecular-v1", atom_ids: [...new Set(ids)].sort((a, b) => a - b) } }))
      : [{ entry_id: entryId, source: kind === "entry" ? { kind: "entry" }
        : { kind: "pocket", profile: profile ?? "pocket-v1", radius: Number(radius), seed_atom_references: [...captured] } }];
    try { await onCreate(items); }
    catch (failure) { if (alive.current) setPublicationError(failure instanceof Error ? failure.message : "Surface creation could not be confirmed. Check saved surfaces before retrying."); }
    finally { pending.current = false; }
  };
  return <form ref={form} className="surface-create-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <h3>Create surface</h3>
    <div className="surface-source-choices" role="group" aria-label="Surface source">
      {([['fragment', 'Selected atoms'], ['pocket', 'Around selection'], ['entry', 'Whole entry']] as const).map(([value, label]) =>
        <button key={value} type="button" aria-pressed={kind === value} aria-disabled={busy} onClick={() => { if (!busy) { setKind(value); setError(null); } }}>{label}</button>)}
    </div>
    <p className="surface-source-summary">{kind === "fragment" ? "A separate captured fragment for each selected entry." : kind === "pocket" ? lining ? "Receptor walls facing the captured ligand." : "Protein surface near any captured atoms." : "All current atoms in the chosen entry, subject to display filters."}</p>
    {kind === "pocket" && profile ? <>
      <label>Pocket mode<select value={profile} disabled={busy}
        onChange={event => setProfile(event.target.value === "pocket-v2" ? "pocket-v2" : "pocket-v1")}>
        <option value="pocket-v2">Ligand-facing lining</option>
        <option value="pocket-v1">Selection proximity</option>
      </select></label>
      {lining ? <label>Ligand seed<select value={selectedIndex < 0 ? "" : String(selectedIndex)} disabled={busy || !choices.length}
        onChange={event => { if (event.target.value) { setSeed(choices[Number(event.target.value)]); setSeedLost(false); } }}>
        <option value="" disabled>Choose ligand</option>
        {choices.map((item, index) => <option key={index} value={index}>{item.label}</option>)}
      </select></label> : null}
    </> : null}
    {kind !== "fragment" ? <label>{kind === "pocket" ? "Receptor" : "Entry"}<select aria-label={kind === "pocket" ? "Surface receptor" : "Surface entry"} value={entryId} aria-disabled={busy}
      onChange={event => { if (!busy) { lostOwner.current = false; setEntryId(event.target.value); setError(null); } }}>
      <option value="">{kind === "pocket" ? "Choose receptor" : "Choose entry"}</option>
      {eligible.map(entry => <option key={entry.id} value={entry.id}>{entryLabel(entry, entries)}</option>)}
    </select></label> : null}
    {kind !== "entry" ? <div className="surface-captured-selection"><span>{captured.length.toLocaleString()} captured {kind === "pocket" ? "seed" : "atom"}{captured.length === 1 ? "" : "s"}{kind === "fragment" ? ` · ${grouped.size} ${grouped.size === 1 ? "entry" : "entries"}` : ""}</span>
      <button type="button" disabled={kind === "pocket" && !profile || (lining ? !currentSeed : !selection.length)} aria-disabled={busy} onClick={() => {
        if (busy) return;
        if (lining) { setSeed(currentSeed); setSeedLost(false); }
        else { setCaptured([...selection]); setLostCapture(false); }
        setError(null);
      }}>Use current selection</button>
      {lining && selection.length && !currentSeed && !live.pending && !live.failed ? <small>Current selection is not one complete ligand.</small> : null}
    </div> : null}
    {kind === "pocket" ? <label>Radius (Å)<input aria-label="Surface creation radius" type="number" min={2} max={12} step={0.5} value={radius} readOnly={busy}
      onChange={event => setRadius(event.target.value)} /></label> : null}
    {failed ? <div><p role="alert">Ligand selection could not be verified.</p>
      {failed.retry ? <button type="button" disabled={busy} onClick={failed.retry}>Retry ligand check</button> : null}</div> : null}
    {others ? <p className="surface-source-summary">{others}</p> : null}
    <div className="surface-create-actions"><button type="submit" disabled={reason !== null} aria-disabled={busy || unconfirmed}>Create {kind === "pocket" ? "pocket" : kind === "entry" ? "entry surface" : "fragment"}</button>
      <button type="button" aria-disabled={busy} onClick={() => { if (!busy) onCancel(); }}>Cancel creation</button></div>
    {reason ? <p role="status">{reason}</p> : null}
    {error ? <p role="alert">{error}</p> : null}
    {publicationError ? <div className="surface-creation-uncertain"><p role="alert">{publicationError}</p>
      <p>Inspect saved surfaces before starting another creation.</p>
      <button type="button" aria-disabled={busy} onClick={() => { if (!busy) onCancel(); }}>Inspect saved surfaces</button>
    </div> : null}
    {kind === "pocket" && error && loadPocketStructures ? <button type="button" aria-disabled={busy} onClick={() => { if (!busy) setRetry(value => value + 1); }}>Retry protein context</button> : null}
  </form>;
}
