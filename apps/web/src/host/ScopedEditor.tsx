import { useEffect, useRef, useState } from "react";
import { connectFrame, verifiedDocument } from "./editorFrame";
import type { Tool } from "./toolCatalog";

export interface Proof { editor_id: string; editor_revision: number }
interface Session {
  id: string; revision: number; expires: number; state: object;
  dirty: boolean; saved: boolean; document?: string;
}
interface Props {
  editor: NonNullable<Tool["editor"]>; storage: string; url: string; draft: object;
  lock: (value: boolean) => void; disabled: boolean; saved?: Proof; onSave: (proof?: Proof) => void;
}

function stored(storage: string) {
  try {
    const id = localStorage.getItem(storage);
    return id && /^[a-f0-9]{32}$/.test(id) ? id : undefined;
  } catch { return undefined; }
}

async function send(url: string, data: object): Promise<Session> {
  const response = await fetch(url, {
    method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json" },
    cache: "no-store", mode: "same-origin", redirect: "error",
  });
  const value = await response.json() as Session & {detail?:{message?:string}};
  if (!response.ok) throw new Error(value?.detail?.message || "Editor unavailable. Check the draft and resume.");
  return value;
}

export function ScopedEditor({ editor, storage, url, draft, lock, disabled, saved, onSave }: Props) {
  const [id, setId] = useState(() => stored(storage));
  const [view, setView] = useState<{ html: string; initial: object }>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [volatile, setVolatile] = useState(false);
  const frame = useRef<ReturnType<typeof connectFrame> | undefined>(undefined);
  const active = useRef<Session | undefined>(undefined);
  const pending = useRef<object | undefined>(undefined);
  const writing = useRef<Promise<void> | undefined>(undefined);
  const uncertain = useRef(false);
  const launcher = useRef<HTMLButtonElement>(null);
  useEffect(() => { lock(!!id || busy); }, [lock, id, busy]);
  function remember(key?: string) {
    setId(key);
    try {
      if (key) localStorage.setItem(storage, key);
      else localStorage.removeItem(storage);
    } catch { setVolatile(true); }
  }
  function detach() {
    frame.current?.dispose();
    frame.current = undefined;
    setView(undefined);
    setReady(false);
    requestAnimationFrame(() => launcher.current?.focus());
  }
  useEffect(() => () => frame.current?.dispose(), []);
  async function action(name: string, state?: object) {
    const session = active.current!;
    const next = await send(url + "/" + session.id, { action:name, state, revision:session.revision });
    if (name !== "cancel") {
      if (next.id !== session.id || next.revision !== session.revision + 1) throw new Error("Editor revision changed.");
      active.current = next;
    }
    return next;
  }
  function fail(reason: unknown) {
    uncertain.current = true;
    setError(reason instanceof Error ? reason.message : "Editor interrupted. Resume the last acknowledged revision.");
    setReady(false);
  }
  function queue(state: object) {
    if (uncertain.current) return;
    pending.current = state;
    setStatus("Saving draft…");
    if (!writing.current) writing.current = (async () => {
      try {
        while (pending.current && !uncertain.current) {
          const latest = pending.current;
          pending.current = undefined;
          await action("update", latest);
        }
        setStatus("Draft kept · Save for review when ready.");
      } catch (reason) { fail(reason); }
      finally { writing.current = undefined; }
    })();
  }
  async function open() {
    setBusy(true);
    setError("");
    setDiscard(false);
    onSave(undefined);
    try {
      await writing.current;
      pending.current = undefined;
      uncertain.current = false;
      const session = id ? await send(url + "/" + id, { action:"resume", revision:active.current?.revision ?? 0 })
        : await send(url, draft);
      if (!/^[a-f0-9]{32}$/.test(session.id) || (id && session.id !== id)) throw new Error("Unexpected session.");
      remember(session.id);
      active.current = session;
      const html = await verifiedDocument(editor, session.document);
      setStatus(session.dirty ? "Draft restored · Save for review when ready." : "Editing");
      setView({ html, initial:session.state });
    } catch (reason) { fail(reason); }
    finally { setBusy(false); }
  }
  async function finish(mode: "keep" | "save" | "discard") {
    setBusy(true);
    setError("");
    try {
      if (mode !== "discard") await frame.current!.flush();
      await writing.current;
      if (uncertain.current) throw new Error("Resume the last acknowledged draft before continuing.");
      if (mode === "discard") {
        await action("cancel");
        remember();
        onSave(undefined);
      } else if (mode === "save") {
        const session = await action("save");
        if (!session.saved || session.dirty) throw new Error("Save not confirmed.");
        onSave({ editor_id:session.id, editor_revision:session.revision });
      }
      setDiscard(false);
      detach();
    } catch (reason) { fail(reason); }
    finally { setBusy(false); }
  }
  return <section className="scoped-editor" aria-label={editor.title}>
    <strong>{editor.title}</strong>
    <div role="status">{view ? status : saved ? "Saved for review" : id ? "Draft available" : "Required before review"}</div>
    {volatile && <div role="alert">Browser storage unavailable. Keep this panel open.</div>}
    {error && <div role="alert">{error}</div>}
    {view && <iframe key={id} title={editor.title} sandbox="allow-scripts" referrerPolicy="no-referrer"
      srcDoc={view.html} inert={busy || disabled || discard || !!error} onLoad={event => {
        if (frame.current) { fail(new Error("Unexpected navigation. Resume the editor.")); detach(); return; }
        frame.current = connectFrame(event.currentTarget, view.initial, {
          ready: () => setReady(true), failed: () => fail(null), change: queue,
        });
      }} />}
    <div className="editor-actions">
      {!view && <button type="button" ref={launcher} disabled={busy || disabled} onClick={() => void open()}>
        {id ? "Resume editor" : "Open editor"}
      </button>}
      {view && !error && !discard && <>
        <button type="button" disabled={!ready || busy || disabled} onClick={() => void finish("keep")}>Keep draft</button>
        <button type="button" disabled={!ready || busy || disabled} onClick={() => void finish("save")}>Save for review</button>
      </>}
      {view && error && <button type="button" disabled={busy} onClick={detach}>Close editor</button>}
      {id && !discard && <button type="button" disabled={busy} onClick={() => setDiscard(true)}>Discard draft…</button>}
      {discard && <>
        <button type="button" disabled={busy} onClick={() => setDiscard(false)}>Keep editing</button>
        <button type="button" disabled={busy} onClick={() => {
          if (active.current && !uncertain.current) void finish("discard");
          else { remember(); setDiscard(false); detach(); onSave(undefined); setError(""); }
        }}>{active.current && !uncertain.current ? "Discard draft" : "Forget local link"}</button>
      </>}
    </div>
  </section>;
}
