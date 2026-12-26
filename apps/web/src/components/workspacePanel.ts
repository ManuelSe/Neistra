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
