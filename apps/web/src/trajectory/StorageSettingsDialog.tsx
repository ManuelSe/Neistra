import { FolderPlus, Folder, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { IconButton } from "../components/IconButton";
import { Modal } from "../components/Modal";
import type { Mode } from "./pairing";
import { loadStorage, saveStorage, type StorageSettings } from "./storage";
import "./storage.css";

interface Props {
  onClose: (saved?: StorageSettings) => void;
  returnFocus?: () => HTMLElement | null;
}

export function StorageSettingsDialog({ onClose, returnFocus }: Props) {
  const [settings, setSettings] = useState<StorageSettings>();
  const [added, setAdded] = useState<string[]>([]);
  const [path, setPath] = useState("");
  const [proof, setProof] = useState("");
  const [removed, setRemoved] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void loadStorage(controller.signal).then(result => {
      if (!controller.signal.aborted) setSettings(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Could not load settings. Check your connection.");
    });
    return () => controller.abort();
  }, [attempt]);

  const pending = path.trim() ? [...added, path.trim()] : added;
  async function save() {
    if (!settings?.editable || saving) return;
    setSaving(true);
    setProof("");
    setError("");
    try {
      const { revision, topology, segments, infer, folders } = settings;
      onClose(await saveStorage({
        revision, topology, segments, infer, add: pending,
        keep: folders.filter(folder => !removed.includes(folder.id)).map(folder => folder.id),
        ...(settings.proof_required && { proof: proof.trim() }),
      }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save settings.");
      setSaving(false);
    }
  }

  return <Modal open title="Settings" description="Trajectory storage and import defaults for this installation."
    onOpenChange={open => { if (!open && !saving) onClose(); }} returnFocus={returnFocus}>
    <div className="trajectory-settings">
      {!settings && !error && <span role="status">Loading settings…</span>}
      {settings && <>
        <fieldset disabled={saving || !settings.editable}>
          <legend>Trajectory folders</legend>
          {settings.reason && <p>{settings.reason}</p>}
          {settings.editable && <p>Anyone with access to this server can browse and read eligible simulation files in these folders and subfolders.</p>}
          {settings.folders.filter(folder => !removed.includes(folder.id)).map(folder =>
            <div key={folder.id} className="trajectory-folder">
              <Folder size={16} />
              <span>{folder.path ?? folder.name}{!folder.available && <strong> · Unavailable</strong>}</span>
              {settings.editable && <IconButton label={"Remove " + folder.name}
                onClick={() => setRemoved([...removed, folder.id])}><Trash2 size={16} /></IconButton>}
            </div>)}
          {removed.length > 0 && <div className="trajectory-removal">
            Removing a folder breaks links to its files. Files stay on disk.
            <button className="secondary-button" onClick={() => setRemoved([])}>Undo removal</button>
          </div>}
          {added.map((name, i) => <div key={i} className="trajectory-folder">
            <Folder size={16} /><span>{name}</span>
            <IconButton label={"Remove " + name} onClick={() => setAdded(added.filter((_, j) => i !== j))}>
              <Trash2 size={16} />
            </IconButton>
          </div>)}
          {settings.editable && <div className="trajectory-add-folder">
            <input aria-label="Absolute folder path" placeholder="Absolute folder path" value={path}
              onChange={event => setPath(event.target.value)} />
            <button className="secondary-button" disabled={!path.trim()}
              onClick={() => { setAdded(pending); setPath(""); }}>
              <FolderPlus size={16} />Add folder
            </button>
          </div>}
        </fieldset>
        <fieldset disabled={saving || !settings.editable}>
          <legend>Import defaults</legend>
          {(["topology", "segments"] as const).map(key => <label key={key}>
            {key === "topology" ? "Topology" : "Trajectory segments"}
            <select value={settings[key]} onChange={event => setSettings({ ...settings, [key]: event.target.value as Mode })}>
              <option value="copy">Copy</option><option value="link">Link</option>
            </select>
          </label>)}
          <p>Copy stores files with the project. Link keeps files in an authorized folder and requires relinking after transfer. Browser uploads always copy.</p>
          <label>Infer missing connectivity
            <input type="checkbox" checked={settings.infer}
              onChange={event => setSettings({ ...settings, infer: event.target.checked })} />
          </label>
        </fieldset>
        {settings.editable && settings.proof_required && <label className="trajectory-proof">
          Local settings key
          <input type="password" autoComplete="off" disabled={saving} value={proof}
            onChange={event => setProof(event.target.value)} />
          <span>Paste the contents of trajectories/settings.key from the server data directory.</span>
        </label>}
      </>}
      {error && <div role="alert" className="dialog-error">{error}</div>}
      <div className="dialog-actions">
        <button className="secondary-button" disabled={saving} onClick={() => onClose()}>
          {settings?.editable === false ? "Close" : "Cancel"}
        </button>
        {!settings && error && <button className="primary-button" onClick={() => {
          setError(""); setAttempt(value => value + 1);
        }}>Retry</button>}
        {settings?.editable && <button className="primary-button" disabled={saving || (settings.proof_required && !proof.trim())}
          onClick={() => void save()}>{saving ? "Saving…" : "Save settings"}</button>}
      </div>
    </div>
  </Modal>;
}
