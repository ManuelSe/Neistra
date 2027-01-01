import { expect, it } from "vitest";
import { fitPanel, readPlacement, resizePanel, resizeEdges } from "../components/workspacePanel";

const view = { left: 40, top: 20, width: 800, height: 600 };
const panel = { left: 55, top: 95, width: 350, height: 280 };

it("snaps at release without trapping small keyboard moves", () => {
  expect(fitPanel(panel, view)).toEqual(panel);
  expect(fitPanel(panel, view, true)).toEqual({ ...panel, left: 48 });
  expect(fitPanel({ ...panel, left: 472, top: 330 }, view, true))
    .toEqual({ ...panel, left: 482, top: 332 });
});

it("refits oversized tools inside the visual viewport without rewriting preferences", () => {
  const preferred = { ...panel, left: 2000, top: -300 };
  expect(fitPanel(preferred, { ...view, width: 240, height: 100 }))
    .toEqual({ left: 48, top: 28, width: 224, height: 84 });
  expect(preferred.left).toBe(2000);
});

it("ignores malformed, nonfinite and unusable preferences", () => {
  for (const text of ["{", "null", JSON.stringify({ ...panel, width: -1 }),
    JSON.stringify({ ...panel, left: "30" }), JSON.stringify(panel).replace("350", "1e500")]) {
    localStorage.setItem("test-placement", text);
    expect(readPlacement("test-placement")).toBeNull();
  }
  localStorage.removeItem("test-placement");
});

it("keeps opposite edges stationary and enforces minimum size and usable viewport", () => {
  const initial = { left: 100, top: 105, width: 380, height: 350 };
  for (const edge of resizeEdges) {
    const rect = resizePanel(initial, edge, -12, -8, view);
    expect(rect.left).toBe(edge.includes("w") ? 88 : 100);
    expect(rect.top).toBe(edge.includes("n") ? 97 : 105);
    expect(rect.left + rect.width).toBe(edge.includes("e") ? 468 : 480);
    expect(rect.top + rect.height).toBe(edge.includes("s") ? 447 : 455);
  }
  expect(resizePanel(initial, "nw", 500, 600, view, 160))
    .toEqual({ left: 200, top: 295, width: 280, height: 160 });
  expect(resizePanel(initial, "se", 600, 600, view))
    .toEqual({ ...initial, width: 732, height: 507 });
});

it("keeps layout commands usable when browser storage is denied", async () => {
  const { vi } = await import("vitest");
  const { readFold, saveFold } = await import("../store/windowPreferences");
  const { resetWindows, bindCommands } = await import("../components/windowLayout");
  const root = document.createElement("section");
  document.body.append(root);
  const reset = vi.fn();
  const unbind = bindCommands(root, { name: "Example", reset, arrange: vi.fn(), reveal: vi.fn(), collapse: vi.fn() });
  const unavailable = vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new DOMException("Denied"); });
  try {
    expect(readPlacement("example")).toBeNull();
    expect(readFold("Example")).toBe(false);
    saveFold("Example", true);
    resetWindows(document);
    expect(reset).toHaveBeenCalledOnce();
  } finally {
    unavailable.mockRestore();
    unbind();
    root.remove();
  }
});

it("reads a v1 rectangle and rejects corrupt fold markers independently", async () => {
  const { readFold, saveFold } = await import("../store/windowPreferences");
  const key = "neistra.panel.v1.Example";
  localStorage.setItem(key, JSON.stringify(panel));
  localStorage.setItem("neistra.panel.folded.v1.Example", "false-ish");
  expect(readPlacement(key)).toEqual(panel);
  expect(readFold("Example")).toBe(false);
  saveFold("Example", true);
  expect(readFold("Example")).toBe(true);
  saveFold("Example", false);
  expect(readPlacement(key)).toEqual(panel);
  localStorage.removeItem(key);
});
