import { AlertTriangle, Check, Film, FileUp, Link2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Entry, Project } from "../api/types";
import { Modal } from "../components/Modal";
import { formats, pairFiles, Pairing, roles, titles, type Choices, type Draft, type Input, type Role } from "./pairing";
import "./trajectoryDialog.css";

interface Props {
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

export function TrajectoryDialog({ project, entry, files, assertWritable, writeBlocked, onClose, onImported }: Props) {
  const [initial] = useState(() => pairFiles(files ?? []));
  const [inputs, setInputs] = useState<Choices>(initial.inputs);
  const [error, setError] = useState(initial.error);
  const [draft, setDraft] = useState<Draft>();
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
    setInputs(previous => ({ ...previous, ...changes }));
    setDraft(previous => previous && { ...previous, preview: null });
    setError(warning);
  }

  const ready = roles.every(role => {
    const value = choice(role);
    return value?.mode === "copy" ? !!value.file : value?.mode === "link" ? !!value.path.trim() : !!draft?.sources[role];
  });
  const bytes = Object.values(inputs).reduce((sum, input) => sum + (input?.mode === "copy" ? input.file?.size ?? 0 : 0), 0);
  const preview = draft?.preview;
  const disabled = !!phase || writeBlocked || stale;

  async function submit() {
    const active = session.current;
    if (!active || active.closed || !draft || disabled || !ready) return;
    setError("");
    try {
      assertWritable(project.id);
      if (preview) {
        setPhase("Saving");
        const result = await active.commit();
        if (active.closed) return;
        const id = entry?.id ?? result.entries.find(row => row.trajectory?.topology.id === preview.topology.id)?.id;
        if (!id) throw Error("Refresh the project to see the imported trajectory.");
        onImported(result, id);
        return;
      }
      for (const role of roles) {
        const input = choice(role);
        if (!input) continue;
        setPhase(`${input.mode === "copy" ? "Copying" : "Checking"} ${titles[role].toLowerCase()}`);
        setProgress(undefined);
        const next = await active.replace(role, input);
        if (active.closed) return;
        setDraft(next);
        setInputs(previous => ({ ...previous, [role]: undefined }));
      }
      setPhase("Validating and indexing");
      setProgress(undefined);
      const result = await active.validate();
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

  return <Modal open title={entry ? "Trajectory files" : "Import trajectory"}
    description={entry ? "Locate matching originals or change a storage location." : "Drop a PDB or PRMTOP and an XTC or DCD here."}
    onOpenChange={open => { if (!open) close(); }}>
    <div className="trajectory-pair" onDragOver={event => { event.preventDefault(); event.stopPropagation(); }}
      onDrop={event => {
        event.preventDefault();
        event.stopPropagation();
        if (disabled) return;
        const dropped = pairFiles(Array.from(event.dataTransfer.files));
        change(dropped.inputs, dropped.error);
      }}>
      {roles.map(role => {
        const title = titles[role];
        const input = choice(role);
        const saved = draft?.sources[role];
        return <fieldset key={role} disabled={disabled || !draft}>
          <legend>{title}</legend>
          <div className="trajectory-source">
            <select aria-label={title + " storage"} value={input?.mode ?? "keep"}
              onChange={event => change({ [role]: event.target.value === "keep" ? undefined :
                event.target.value === "copy" ? { mode: "copy" } : { mode: "link", path: "" } })}>
              {saved && <option value="keep">Keep</option>}
              {draft?.link_available && <option value="link">Link</option>}
              <option value="copy">Copy</option>
            </select>
            {input?.mode === "link" ? <input aria-label={title + " path"} placeholder={role === "segment" ? "run/frames.xtc" : "run/model.pdb"}
              value={input.path} onChange={event => change({ [role]: { mode: "link", path: event.target.value } })} />
              : input?.mode === "copy" ? <label className="trajectory-choose">
                <FileUp size={15} /><span>{input.file ? input.file.name : "Choose file"}</span>
                <input type="file" accept={formats[role]} aria-label={title + " file"}
                  onChange={event => {
                    const file = event.target.files?.[0];
                    if (file) change({ [role]: { mode: "copy", file } });
                    event.target.value = "";
                  }} />
              </label> : saved && <span>{saved.name} · {saved.mode === "link" ? "Linked" : "Copied"} · {size(saved.size)}</span>}
          </div>
        </fieldset>;
      })}
      {roles.some(role => choice(role)?.mode === "link") &&
        <small><Link2 size={14} /> Paths are relative to the server’s trajectory folder.</small>}
      {bytes > 0 && <small>Copy {size(bytes)} into project storage</small>}
      {phase && <div className="import-progress" role="status">{phase}
        <progress aria-label={phase} max={1} value={progress} /></div>}
      {preview && <div role="status"><strong>{preview.atom_count.toLocaleString()} atoms · {preview.frame_count.toLocaleString()} frames</strong>
        {preview.duration_ps !== null && <> · {Number((preview.duration_ps / 1000).toPrecision(6))} ns{preview.timing === "inferred" && " (inferred)"}</>}
        <p>Check that both files use the same atom order.</p>
        {preview.warnings.length > 0 && <div className="warning-list">
          {preview.warnings.map(warning => <div key={warning}><AlertTriangle size={15} />{warning}</div>)}</div>}
      </div>}
      {(error || stale) && <div className="dialog-error" role="alert">
        {stale ? "Project changed. Close and reopen this dialog." : error}</div>}
      <div className="dialog-actions">
        <button className="secondary-button" disabled={saving} onClick={close}>Cancel</button>
        {startFailed ? <button className="primary-button" onClick={() => { setError(""); setStartFailed(false); setAttempt(n => n + 1); }}>Retry</button> :
          <button className="primary-button" disabled={disabled || !ready || !draft} onClick={() => void submit()}>
            {preview ? <><Film size={15} />{entry ? "Save links" : "Import trajectory"}</> : <><Check size={15} />Validate</>}
          </button>}
      </div>
    </div>
  </Modal>;
}
