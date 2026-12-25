import { Connectivity } from "./Connectivity";
import { mappedReferences, type Reference } from "./connectivityOptions";
import { AlertTriangle, ArrowDown, ArrowUp, Check, Film, FileUp, FolderOpen, Plus, Settings, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Entry, Project } from "../api/types";
import { IconButton } from "../components/IconButton";
import { Modal } from "../components/Modal";
import { formats, maxSegments, pairFiles, Pairing, segmentRole, titles, type SegmentRole, type Choices, type Draft, type FolderFile, type Input, type Mode, type Role } from "./pairing";
import { FolderBrowser } from "./FolderBrowser";
import { loadStorage, size, type FolderLocation, type StorageSettings } from "./storage";
import { StorageSettingsDialog } from "./StorageSettingsDialog";
import "./trajectoryDialog.css";

interface Props {
  returnFocus?: () => HTMLElement | null;
  project: Project;
  entry?: Entry;
  files?: File[];
  assertWritable: (projectId: string) => void;
  writeBlocked: boolean;
  onClose: () => void;
  onImported: (project: Project, entryId: string) => void;
}

const message = (error: unknown) => error instanceof Error ? error.message : "Could not pair files.";

export function TrajectoryDialog({ returnFocus, project, entry, files, assertWritable, writeBlocked, onClose, onImported }: Props) {
  const [initial] = useState(() => pairFiles(files ?? []));
  const [storage, setStorage] = useState<StorageSettings>();
  const [recovery, setRecovery] = useState<boolean>();
  const [references, setReferences] = useState<Reference[]>([]);
  const [storageError, setStorageError] = useState("");
  const infer = recovery ?? storage?.infer ?? !storageError;

  const [configuring, setConfiguring] = useState(false);
  const [browsing, setBrowsing] = useState<Role>();
  const [location, setLocation] = useState<FolderLocation>();
  const [staged, setStaged] = useState<Partial<Record<Role, FolderFile>>>({});
  const launcher = useRef<HTMLButtonElement>(null);
  const folders = storage?.folders.filter(folder => folder.available) ?? [];
  const [inputs, setInputs] = useState<Choices>(initial.inputs);
  const [segments, setSegments] = useState<SegmentRole[]>(() =>
    entry?.trajectory ? entry.trajectory.segments.map((_, i) => segmentRole(i))
      : initial.segments.length ? initial.segments : ["segment"]);
  const imported = useRef<string | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const focusRow = useRef<SegmentRole | null>(null);
  const rows = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusRow.current) {
      rows.current?.querySelector<HTMLInputElement>(`[data-source="${focusRow.current}"] input[type=file]`)?.focus();
      focusRow.current = null;
    }
  }, [segments]);
  const [confirmed, setConfirmed] = useState(false);
  const roles: Role[] = ["topology", ...segments];
  const multi = segments.length > 1;
  const titleFor = (role: Role) => role === "topology" ? titles.topology :
    multi ? `Segment ${segments.indexOf(role) + 1}` : titles.segment;
  const [error, setError] = useState(initial.error);
  const [draft, setDraft] = useState<Draft>();
  const draftReady = !!draft;
  useEffect(() => {
    if (draftReady && document.activeElement === cancelButton.current) {
      rows.current?.querySelector<HTMLInputElement>("fieldset input[type=file]")?.focus();
    }
  }, [draftReady]);
  const [phase, setPhase] = useState("");
  const [progress, setProgress] = useState<number>();
  const [attempt, setAttempt] = useState(0);
  const [startFailed, setStartFailed] = useState(false);
  const session = useRef<Pairing | null>(null);
  const [revision] = useState(project.revision);
  const stale = revision !== project.revision;
  const saving = phase === "Saving";
  const validating = !!phase && !saving;

  useEffect(() => {
    const active = new Pairing();
    session.current = active;
    const controller = new AbortController();
    void Promise.all([
      active.start(project.id, revision, entry?.id),
      loadStorage(controller.signal).then(result => {
        if (!active.closed) { setStorage(result); setStorageError(""); }
      }).catch(() => {
        if (!active.closed) setStorageError("Could not load authorized folders. Uploads still work.");
      }),
    ]).then(([result]) => {
      if (!active.closed) setDraft(result);
    }).catch(reason => { if (!active.closed) { setError(message(reason)); setStartFailed(true); } });
    return () => { active.close(); controller.abort(); };
  }, [project.id, revision, entry?.id, attempt]);

  useEffect(() => {
    if (!validating) return;
    const active = session.current!;
    let stopped = false;
    let timer: number;
    const poll = async () => {
      try {
        const { done, total } = await active.status();
        if (!stopped) setProgress(total ? done / total : undefined);
      } catch { /* The operation reports its own error. */ }
      if (!stopped) timer = window.setTimeout(() => void poll(), 400);
    };
    timer = window.setTimeout(() => void poll(), 300);
    return () => { stopped = true; clearTimeout(timer); };
  }, [phase, validating]);

  function choice(role: Role): Input | undefined {
    return inputs[role] ?? (draft?.sources[role] ? undefined : { mode: "copy" });
  }

  function change(changes: Choices, warning = "") {
    if ("topology" in changes && references.length) {
      setReferences([]);
      warning ||= "Topology changed. Map ligand references again for the new particle order.";
    }
    setConfirmed(false);
    setInputs(previous => ({ ...previous, ...changes }));
    setDraft(previous => previous && { ...previous, preview: null });
    setError(warning);
  }

  function changeInput(role: Role, input?: Input) {
    change({ [role]: input });
  }

  function reorder(index: number, offset: -1 | 0 | 1) {
    const next = [...segments];
    const [role] = next.splice(index, 1);
    if (offset) next.splice(index + offset, 0, role);
    focusRow.current = offset ? role : next[Math.min(index, next.length - 1)];
    setSegments(next);
    change(offset ? {} : { [role]: undefined });
  }

  function addSegment() {
    let index = 0;
    while (segments.includes(segmentRole(index))) index++;
    const role = segmentRole(index);
    focusRow.current = role;
    setSegments([...segments, role]);
    changeInput(role, { mode: "copy" });
  }

  function folderFile(role: Role) {
    const input = choice(role);
    return input ? ("root" in input ? input : undefined) : staged[role];
  }

  function unavailable(role: Role) {
    const file = folderFile(role);
    return file && (file.mode === "link" || !!inputs[role]) && !folders.some(folder => folder.id === file.root);
  }

  const ready = roles.every(role => {
    const value = choice(role);
    if (unavailable(role)) return false;
    return value ? ("root" in value || !!value.file) : !!draft?.sources[role];
  });
  const bytes = roles.reduce((sum, role) => {
    const value = choice(role) ?? draft?.sources[role];
    if (value?.mode !== "copy") return sum;
    return sum + ("size" in value ? value.size : value.file?.size ?? 0);
  }, 0);
  const topology = choice("topology");
  const filename = topology ? "root" in topology ? topology.relative : topology.file?.name : draft?.sources.topology?.name;
  const pdb = !entry && filename?.toLowerCase().endsWith(".pdb");
  const preview = draft?.preview;
  const disabled = !!phase || writeBlocked || stale;
  const needsOrder = !!preview && multi && !confirmed;

  async function submit() {
    const active = session.current;
    if (!active || active.closed || !draft || disabled || !ready || needsOrder) return;
    setError("");
    try {
      assertWritable(project.id);
      if (preview) {
        setPhase("Saving");
        const result = await active.commit(confirmed);
        if (active.closed) return;
        const id = entry?.id ?? result.entries.find(row => row.trajectory?.topology.id === preview.topology.id)?.id;
        if (!id) throw Error("Refresh the project to see the imported trajectory.");
        if (!entry) imported.current = id;
        onImported(result, id);
        return;
      }
      const options = pdb ? { infer, references: infer ? mappedReferences(references) : [] } : undefined;
      for (const role of roles) {
        const input = choice(role);
        if (!input) continue;
        setPhase(`${input.mode === "copy" ? "Copying" : "Checking"} ${titleFor(role).toLowerCase()}`);
        setProgress(undefined);
        const next = await active.replace(role, input);
        if (active.closed) return;
        setDraft(next);
        setStaged(previous => ({ ...previous, [role]: "root" in input ? input : undefined }));
        setInputs(previous => ({ ...previous, [role]: undefined }));
      }
      setPhase("Validating and indexing");
      setProgress(undefined);
      const result = await active.validate(segments, options);
      if (!active.closed) setDraft(result);
    } catch (reason) {
      if (!active.closed) {
        setError(message(reason));
        setDraft(previous => previous && { ...previous, preview: null });
      }
    } finally {
      if (!active.closed) setPhase("");
    }
  }

  function close() {
    if (saving) return;
    session.current?.close();
    onClose();
  }

  return <>
  <Modal open returnFocus={() => {
      const player = document.querySelector<HTMLElement>(".trajectory-dock");
      if (imported.current && player?.dataset.entry === imported.current) return player;
      return returnFocus?.() ?? null;
    }} title={entry ? "Trajectory files" : "Import trajectory"}
    description={entry ? "Locate matching originals or change a storage location." : "Drop a PDB or PRMTOP with XTC or DCD files from one simulation."}
    onOpenChange={open => { if (!open) close(); }}>
    <div ref={rows} className="trajectory-pair" onDragOver={event => { event.preventDefault(); event.stopPropagation(); }}
      onDrop={event => {
        event.preventDefault();
        event.stopPropagation();
        if (disabled) return;
        const dropped = pairFiles(Array.from(event.dataTransfer.files));
        if (multi || entry) {
          if (dropped.segments.length > 1 || (multi && dropped.inputs.segment)) {
            change({}, "Choose replacement files in their segment rows.");
            return;
          }
        } else if (dropped.segments.length) setSegments(dropped.segments);
        change(dropped.inputs, dropped.error);
      }}>
      {roles.map(role => {
        const title = titleFor(role);
        const index = role === "topology" ? -1 : segments.indexOf(role);
        const input = choice(role);
        const saved = draft?.sources[role];
        const server = folderFile(role);
        const folder = folders.find(folder => folder.id === server?.root);
        const upload = input && "file" in input ? input.file : undefined;
        const display = server && folder ? folder.name + "/" + server.relative : upload?.name ?? (!input ? saved?.name : undefined);
        const value = input ?? saved;
        return <fieldset key={role} data-source={role} disabled={disabled || !draft}>
          <legend>{title}</legend>
          {index >= 0 && multi && !entry && <div className="trajectory-order">
            <IconButton label={`Move segment ${index + 1} up`} disabled={index === 0} onClick={() => reorder(index, -1)}>
              <ArrowUp size={15} />
            </IconButton>
            <IconButton label={`Move segment ${index + 1} down`} disabled={index === segments.length - 1} onClick={() => reorder(index, 1)}>
              <ArrowDown size={15} />
            </IconButton>
            <IconButton label={`Remove segment ${index + 1}`} onClick={() => reorder(index, 0)}>
              <Trash2 size={15} />
            </IconButton>
          </div>}
          <div className="trajectory-source">
            <label className="trajectory-choose">
              <FileUp size={15} /><span>{display ? "Replace" : "Choose file"}</span>
              <input type="file" accept={role === "topology" ? formats.topology : formats.segment} aria-label={title + " file"}
                onChange={event => {
                  const file = event.target.files?.[0];
                  if (file) changeInput(role, { mode: "copy", file });
                  event.target.value = "";
                }} />
            </label>
            {folders.length > 0 && <button className="secondary-button" aria-label={"Browse " + title.toLowerCase()}
              onClick={event => { launcher.current = event.currentTarget; setBrowsing(role); }}>
              <FolderOpen size={15} />Browse
            </button>}
            {input && saved && <button className="secondary-button" onClick={() => changeInput(role)}>Keep previous</button>}
          </div>
          {display && value && <div className="trajectory-choice">
            {server && folder ? <select aria-label={title + " storage"} value={server.mode}
              onChange={event => {
                const mode = event.target.value as Mode;
                const previous = staged[role];
                const reuse = previous?.mode === mode && previous.root === server.root && previous.relative === server.relative;
                changeInput(role, reuse ? undefined : { ...server, mode });
              }}>
              <option value="copy">Copy</option>
              <option value="link">Link</option>
            </select> : <strong>{value.mode === "copy" ? "Copy" : "Link"}</strong>}
            <span>{display} · {size("size" in value ? value.size : upload?.size ?? 0)}</span>
          </div>}
          {unavailable(role) && <div className="dialog-error" role="alert">Folder unavailable. Choose {server?.relative} again.</div>}
        </fieldset>;
      })}
      {!entry && <button type="button" className="secondary-button trajectory-add"
        disabled={!draft || disabled || segments.length >= maxSegments} onClick={addSegment}>
        <Plus size={15} />Add segment
      </button>}
      <div className="trajectory-storage">
        <small>{storageError || (folders.length
          ? "Uploads are copied. Browse to copy or link. Linked files stay external and need relinking after transfer."
          : storage?.editable ? "Uploads are copied. To link files, add an available trajectory folder."
            : storage?.reason || "Uploads are copied. Linking requires an authorized trajectory folder.")}</small>
        <button className="secondary-button" disabled={!draft || disabled}
          onClick={event => { launcher.current = event.currentTarget; setConfiguring(true); }}>
          <Settings size={15} />Configure storage
        </button>
      </div>
      {bytes > 0 && <small>Copy {size(bytes)} into project storage</small>}
      {pdb && <Connectivity disabled={disabled || !draft} infer={infer} references={references}
        evidence={preview ? draft?.connectivity : undefined}
        change={(enabled, refs) => { setRecovery(enabled); setReferences(refs); change({}); }} />}
      {phase && <div className="import-progress" role="status">{phase}
        <progress aria-label={phase} max={1} value={progress} /></div>}
      {preview && <div><strong role="status">{preview.atom_count.toLocaleString()} atoms · {preview.frame_count.toLocaleString()} frames</strong>
        {preview.duration_ps !== null && <> · {Number((preview.duration_ps / 1000).toPrecision(6))} ns{preview.timing === "inferred" && " (inferred)"}</>}
        {multi ? <ol className="trajectory-review">
          {preview.segments.map((file, i) => {
            const seam = i ? preview.seams?.[i - 1] : undefined;
            return <li key={file.id}>
              {seam && seam !== "continuous" && <div className="trajectory-break"><AlertTriangle size={15} />
                Break before segment {i + 1} · {seam}</div>}
              {file.name} · {preview.segment_frames?.[i]?.toLocaleString()} frames
            </li>;
          })}
        </ol> : null}
        {preview.warnings.length > 0 && <div className="warning-list">
          {preview.warnings.map(warning => <div key={warning}><AlertTriangle size={15} />{warning}</div>)}</div>}
      </div>}
      {preview && multi && <div>
        {preview.seams?.some(seam => seam !== "continuous") &&
          <p>Unwrapping restarts at each break. Averages stay within each continuous span.</p>}
        <label className="trajectory-confirm">
          <input type="checkbox" disabled={disabled} checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
          Same simulation and particle order. Keep all frames in this order.
        </label>
      </div>}
      {(error || stale) && <div className="dialog-error" role="alert">
        {stale ? "Project changed. Close and reopen this dialog." : error}</div>}
      <div className="dialog-actions">
        <button ref={cancelButton} className="secondary-button" disabled={saving} onClick={close}>Cancel</button>
        {startFailed ? <button className="primary-button" onClick={() => { setError(""); setStartFailed(false); setAttempt(n => n + 1); }}>Retry</button> :
          <button className="primary-button" disabled={disabled || !ready || !draft || needsOrder} onClick={() => void submit()}>
            {preview ? <><Film size={15} />{entry ? "Save links" : "Import trajectory"}</> : <><Check size={15} />Validate</>}
          </button>}
      </div>
    </div>
  </Modal>
  {configuring && <StorageSettingsDialog returnFocus={() => launcher.current}
    onClose={result => {
      if (result) {
        if ((pdb && recovery === undefined && infer !== result.infer) ||
          storage?.folders.some(folder => !result.folders.some(next => next.id === folder.id && next.available))) {
          change({});
        }
        setStorage(result);
        setStorageError("");
      }
      setConfiguring(false);
    }} />}
  {browsing && storage && <FolderBrowser role={browsing} title={titleFor(browsing)} settings={storage}
    initial={location} returnFocus={() => launcher.current}
    onClose={(selection, directory) => {
      if (selection) {
        setLocation(directory);
        changeInput(browsing, selection);
      }
      setBrowsing(undefined);
    }} />}
  </>;
}
