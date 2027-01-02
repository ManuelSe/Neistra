import { foldPrefix } from "../store/windowPreferences";
import { fitPanel, panelViewport, type PanelRect } from "./workspacePanel";

export interface WindowCommands {
  name: string;
  reveal(): void;
  reset(): void;
  arrange(rect: PanelRect): void;
  collapse(): void;
  closeSafe?: () => void;
}
const windows = new Map<HTMLElement, WindowCommands>();
export function bindCommands(root: HTMLElement, commands: WindowCommands) {
  windows.set(root, commands);
  return () => { windows.delete(root); };
}

export function openWindows(doc: Document) {
  return Array.from(windows).filter(([root]) => root.ownerDocument === doc && root.isConnected
    && !root.closest('[aria-modal="true"], [inert], [aria-hidden="true"]')).map(([, commands]) => commands);
}

export function resetWindows(doc: Document) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith(foldPrefix) || key?.startsWith("neistra.panel.v1.")) localStorage.removeItem(key);
    }
  } catch { /* Reset mounted frames even in private browsing. */ }
  openWindows(doc).forEach(item => item.reset());
}

export function arrangeWindows(items: WindowCommands[]) {
  const view = panelViewport();
  const toolbar = document.querySelector(".viewer-header") ?? document.querySelector(".topbar");
  const top = Math.max(view.top, Math.min(toolbar?.getBoundingClientRect().bottom ?? 0, view.top + view.height * 0.4));
  view.height -= top - view.top;
  view.top = top;
  const columns = Math.max(1, Math.min(Math.ceil(Math.sqrt(items.length)), Math.floor((view.width - 8) / 288)));
  const rows = Math.max(1, Math.min(Math.ceil(items.length / columns), Math.floor((view.height - 8) / 260)));
  const stepX = (view.width - 8) / columns, stepY = (view.height - 8) / rows;
  items.forEach((item, index) => {
    const offset = Math.floor(index / (rows * columns)) * 32;
    item.arrange(fitPanel({
      left: view.left + 8 + index % columns * stepX,
      top: view.top + 8 + Math.floor(index / columns) % rows * stepY + offset,
      width: Math.min(640, stepX - 8), height: Math.max(200, stepY - 8 - offset),
    }, view));
  });
}
