import { AlertTriangle, ArrowDown, ArrowUp, Check, Film, FileUp, Link2, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Entry, Project } from "../api/types";
import { IconButton } from "../components/IconButton";
import { Modal } from "../components/Modal";
import { formats, maxSegments, pairFiles, Pairing, segmentRole, titles, type SegmentRole, type Choices, type Draft, type Input, type Role } from "./pairing";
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

const size = (bytes: number) => bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2
  ? `${(bytes / 1024).toFixed(1)} KiB` : `${(bytes / 1024 ** 2).toLocaleString(undefined, { maximumFractionDigits: 1 })} MiB`;
const message = (error: unknown) => error instanceof Error ? error.message : "Could not pair files.";

export function TrajectoryDialog({ returnFocus, project, entry, files, assertWritable, writeBlocked, onClose, onImported }: Props) {
  const [initial] = useState(() => pairFiles(files ?? []));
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
      rows.current?.querySelector<HTMLSelectElement>(`[data-source="${focusRow.current}"] select`)?.focus();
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
      rows.current?.querySelector<HTMLSelectElement>("fieldset select")?.focus();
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
    void active.start(project.id, revision, entry?.id).then(result => {
      if (!active.closed) setDraft(result);
    }).catch(reason => { if (!active.closed) { setError(message(reason)); setStartFailed(true); } });
    return () => active.close();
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
    return inputs[role] ?? (draft?.sources[role] ? undefined : draft?.link_available
      ? { mode: "link", path: "" } : { mode: "copy" });
  }

  function change(changes: Choices, warning = "") {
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
    changeInput(role, draft?.link_available ? { mode: "link", path: "" } : { mode: "copy" });
  }

  const ready = roles.every(role => {
    const value = choice(role);
    return value?.mode === "copy" ? !!value.file : value?.mode === "link" ? !!value.path.trim() : !!draft?.sources[role];
  });
  const bytes = roles.map(role => inputs[role]).reduce((sum, input) => sum + (input?.mode === "copy" ? input.file?.size ?? 0 : 0), 0);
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
      for (const role of roles) {
        const input = choice(role);
        if (!input) continue;
        setPhase(`${input.mode === "copy" ? "Copying" : "Checking"} ${titleFor(role).toLowerCase()}`);
        setProgress(undefined);
        const next = await active.replace(role, input);
        if (active.closed) return;
        setDraft(next);
        setInputs(previous => ({ ...previous, [role]: undefined }));
      }
      setPhase("Validating and indexing");
      setProgress(undefined);
      const result = await active.validate(segments);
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

  return <Modal open returnFocus={() => {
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
            <select aria-label={title + " storage"} value={input?.mode ?? "keep"}
              onChange={event => changeInput(role, event.target.value === "keep" ? undefined :
                event.target.value === "copy" ? { mode: "copy" } : { mode: "link", path: "" })}>
              {saved && <option value="keep">Keep</option>}
              {draft?.link_available && <option value="link">Link</option>}
              <option value="copy">Copy</option>
            </select>
            {input?.mode === "link" ? <input aria-label={title + " path"} placeholder={role !== "topology" ? "run/frames.xtc" : "run/model.pdb"}
              value={input.path} onChange={event => changeInput(role, { mode: "link", path: event.target.value })} />
              : input?.mode === "copy" ? <label className="trajectory-choose">
                <FileUp size={15} /><span>{input.file ? input.file.name : "Choose file"}</span>
                <input type="file" accept={role === "topology" ? formats.topology : formats.segment} aria-label={title + " file"}
                  onChange={event => {
                    const file = event.target.files?.[0];
                    if (file) changeInput(role, { mode: "copy", file });
                    event.target.value = "";
                  }} />
              </label> : saved && <span>{saved.name} · {saved.mode === "link" ? "Linked" : "Copied"} · {size(saved.size)}</span>}
          </div>
        </fieldset>;
      })}
      {!entry && <button type="button" className="secondary-button trajectory-add"
        disabled={!draft || disabled || segments.length >= maxSegments} onClick={addSegment}>
        <Plus size={15} />Add segment
      </button>}
      {roles.some(role => choice(role)?.mode === "link") &&
        <small><Link2 size={14} /> Paths are relative to the server’s trajectory folder.</small>}
      {bytes > 0 && <small>Copy {size(bytes)} into project storage</small>}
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
        </ol> : <p>Check that both files use the same atom order.</p>}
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
  </Modal>;
}
