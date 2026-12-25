import { ArrowLeft, ArrowRight, ArrowUp, File, Folder } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { IconButton } from "../components/IconButton";
import { Modal } from "../components/Modal";
import { formats, type FolderFile, type Role } from "./pairing";
import { browse, size, type FolderLocation, type StorageSettings } from "./storage";
import "./storage.css";

interface Props {
  role: Role;
  title: string;
  settings: StorageSettings;
  initial?: FolderLocation;
  onClose: (selection?: FolderFile, location?: FolderLocation) => void;
  returnFocus: () => HTMLElement | null;
}

export function FolderBrowser({ role, title, settings, initial, onClose, returnFocus }: Props) {
  const folders = settings.folders.filter(folder => folder.available);
  const kind = role === "topology" ? "topology" : "segment";
  const [location, setLocation] = useState<FolderLocation>(() =>
    initial && folders.some(folder => folder.id === initial.root)
      ? initial : { root: folders[0].id, relative: "" });
  const [pages, setPages] = useState([0]);
  const [listing, setListing] = useState<Awaited<ReturnType<typeof browse>>>();
  const [error, setError] = useState("");
  const heading = useRef<HTMLDivElement>(null);
  const current = folders.find(folder => folder.id === location.root)!;
  const offset = pages[pages.length - 1];

  useEffect(() => {
    const controller = new AbortController();
    void browse(location, kind, offset, controller.signal).then(result => {
      if (!controller.signal.aborted) setListing(result);
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not open folder.");
    });
    return () => controller.abort();
  }, [location, kind, offset]);

  function navigate(next: FolderLocation, history = [0]) {
    setError("");
    setListing(undefined);
    setPages(history);
    setLocation({ ...next });
    heading.current?.focus();
  }

  return <Modal open title={"Browse " + title.toLowerCase()} description={"Authorized folders · " + formats[kind].replace(",", ", ")}
    onOpenChange={open => { if (!open) onClose(); }} returnFocus={returnFocus}>
    <div className="trajectory-browser">
      {folders.length > 1 && <select aria-label="Trajectory folder" value={location.root}
        onChange={event => navigate({ root: event.target.value, relative: "" })}>
        {folders.map(folder => <option key={folder.id} value={folder.id}>{folder.path ?? folder.name}</option>)}
      </select>}
      <div className="trajectory-directory" ref={heading} tabIndex={-1}>
        <IconButton label="Parent folder" disabled={!location.relative}
          onClick={() => navigate({ ...location, relative: location.relative.split("/").slice(0, -1).join("/") })}>
          <ArrowUp size={16} />
        </IconButton>
        <strong>{current.name}{location.relative && "/" + location.relative}</strong>
      </div>
      {error ? <div role="alert" className="dialog-error">{error}</div> :
        !listing ? <span role="status">Loading files…</span> :
          !listing.entries.length && listing.next === null ? <span role="status">No matching files or folders.</span> :
            <div className="trajectory-listing" key={offset}>
              {listing.entries.map(entry => {
                const relative = [location.relative, entry.name].filter(Boolean).join("/");
                const next = { root: location.root, relative };
                return <button key={entry.name} aria-label={(entry.directory ? "Open " : "Choose ") + entry.name}
                  onClick={() => {
                    if (entry.directory) navigate(next);
                    else onClose({ ...next, size: entry.size, mode: kind === "topology" ? settings.topology : settings.segments }, location);
                  }}>
                  {entry.directory ? <Folder size={16} /> : <File size={16} />}
                  <span>{entry.name}</span>
                  {!entry.directory && <small>{size(entry.size)}</small>}
                </button>;
              })}
            </div>}
      <div className="dialog-actions">
        {error && <button className="secondary-button" onClick={() => navigate(location, pages)}>Retry</button>}
        {listing && (pages.length > 1 || listing.next !== null) && <>
          <IconButton label="Previous listing" disabled={pages.length === 1} onClick={() => navigate(location, pages.slice(0, -1))}>
            <ArrowLeft size={16} />
          </IconButton>
          <span>Page {pages.length}</span>
          <IconButton label="Next listing" disabled={listing.next === null}
            onClick={() => { if (listing.next !== null) navigate(location, [...pages, listing.next]); }}>
            <ArrowRight size={16} />
          </IconButton>
        </>}
        <button className="secondary-button" onClick={() => onClose()}>Cancel</button>
      </div>
    </div>
  </Modal>;
}
