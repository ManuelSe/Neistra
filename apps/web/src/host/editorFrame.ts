import type { Tool } from "./toolCatalog";

type Editor = NonNullable<Tool["editor"]>;

export async function verifiedDocument(editor: Editor, source?: string) {
  if (!source || !globalThis.crypto?.subtle || editor.version !== 1 || editor.sandbox !== "allow-scripts")
    throw new Error("This editor needs a supported version and a secure connection.");
  const bytes = new TextEncoder().encode(source);
  if (bytes.length > 1024 * 1024) throw new Error("The editor exceeds the document limit.");
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
  if (digest !== editor.sha256) throw new Error("Editor changed. Refresh installed tools.");
  // Restrict the document before any producer-controlled markup is parsed.
  const script = source.match(/<script type="module">([\s\S]*?)<\/script>/);
  if (!script) throw new Error("Unsupported editor document.");
  const code = new TextEncoder().encode(script[1].replace(/\r\n?/g, "\n"));
  const allowed = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", code))));
  const policy = "default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'sha256-" +
    allowed + "'; style-src 'unsafe-inline'; img-src data:";
  return '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + policy + '">' + source;
}

export function connectFrame(frame: HTMLIFrameElement, state: object, callbacks: {
  ready: () => void; failed: () => void; change: (state: object) => void;
}) {
  const { port1, port2 } = new MessageChannel();
  let flushed: (() => void) | undefined;
  let disposed = false;
  let received = false;
  const timer = window.setTimeout(callbacks.failed, 12000);
  port1.onmessageerror = callbacks.failed;
  port1.onmessage = ({ data }: MessageEvent<Record<string,unknown>>) => {
    if (disposed) return;
    switch (data?.type) {
      case "ready":
        clearTimeout(timer);
        if (!received) callbacks.ready();
        received = true;
        break;
      case "height":
        if (typeof data.height === "number" && Number.isFinite(data.height)) frame.style.height = Math.max(160, Math.min(520, data.height)) + "px";
        break;
      case "flushed":
        flushed?.();
        break;
      case "change":
        try {
          if (!data.state || typeof data.state !== "object" || Array.isArray(data.state) ||
              JSON.stringify(data.state, (_: string, v: unknown) => {
                if (typeof v === "number" && !Number.isFinite(v)) throw new Error();
                return v;
              }).length > 1024 * 1024) throw new Error();
          callbacks.change(data.state);
        } catch { callbacks.failed(); }
        break;
      default: callbacks.failed();
    }
  };
  frame.contentWindow!.postMessage("editor.v1", "*", [port2]);
  port1.postMessage({ type: "init", state });
  return {
    flush: () => new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        flushed = undefined;
        reject(new Error("The editor did not confirm changes. Resume before saving."));
      }, 5000);
      flushed = () => { clearTimeout(timeout); flushed = undefined; resolve(); };
      port1.postMessage({ type: "flush" });
    }),
    dispose: () => {
      disposed = true;
      clearTimeout(timer);
      port1.postMessage({ type: "dispose" });
      port1.close();
    },
  };
}
