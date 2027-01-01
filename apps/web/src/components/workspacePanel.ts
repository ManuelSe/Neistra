export interface PanelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function readPlacement(key: string): PanelRect | null {
  try {
    const p: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (typeof p !== "object" || !p || !("left" in p) || !("top" in p)
      || !("width" in p) || !("height" in p)) return null;
    const { left, top, width, height } = p;
    if (typeof left === "number" && typeof top === "number" && typeof width === "number"
      && typeof height === "number" && [left, top, width, height].every(Number.isFinite)
      && width > 0 && height > 0) return { left, top, width, height };
  } catch { /* A disabled or corrupt preference must not prevent opening a tool. */ }
  return null;
}

export function fitPanel(p: PanelRect, view: PanelRect, snap = false): PanelRect {
  const width = Math.min(Math.max(280, p.width), Math.max(1, view.width - 16));
  const height = Math.min(Math.max(144, p.height), Math.max(1, view.height - 16));
  const fit = (value: number, start: number, span: number) => {
    const first = start + 8, last = Math.max(first, start + span - 8);
    if (snap && Math.abs(value - first) <= 12) return first;
    if (snap && Math.abs(value - last) <= 12) return last;
    return Math.max(first, Math.min(last, value));
  };
  return { left: fit(p.left, view.left, view.width - width),
    top: fit(p.top, view.top, view.height - height), width, height };
}

export function panelViewport(): PanelRect {
  const v = window.visualViewport;
  return { left: v?.offsetLeft ?? 0, top: v?.offsetTop ?? 0,
    width: v?.width ?? window.innerWidth, height: v?.height ?? window.innerHeight };
}

export const resizeEdges = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;
export type ResizeEdge = typeof resizeEdges[number];

/** Keep the opposite border fixed, including when a gesture crosses the minimum size. */
export function resizePanel(start: PanelRect, edge: ResizeEdge, dx: number, dy: number, view: PanelRect, minimumHeight = 144): PanelRect {
  const right = start.left + start.width, bottom = start.top + start.height;
  const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));
  const left = edge.includes("w") ? clamp(start.left + dx, view.left + 8, right - 280) : start.left;
  const top = edge.includes("n") ? clamp(start.top + dy, view.top + 8, bottom - minimumHeight) : start.top;
  const width = edge.includes("e")
    ? clamp(start.width + dx, 280, view.left + view.width - 8 - left) : right - left;
  const height = edge.includes("s")
    ? clamp(start.height + dy, minimumHeight, view.top + view.height - 8 - top) : bottom - top;
  return fitPanel({ left, top, width, height }, view);
}
