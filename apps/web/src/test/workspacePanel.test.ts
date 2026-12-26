import { expect, it } from "vitest";
import { fitPanel, readPlacement } from "../components/workspacePanel";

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
