import { expect, test, type Page } from "@playwright/test";
import { frameFixture, prepare } from "./support/interactions";
import { framePlanarResidues, observe } from "./support/modeling";

// Looking down +Z toward the origin, oxygen hides nitrogen at precisely
// the same screen coordinates. Carbon provides an off-axis selection.
const fixture = [
  "HETATM    1  O1  LIG L   1       0.000   0.000   6.000  1.00 20.00           O",
  "HETATM    2  N1  LIG L   2       0.000   0.000   0.000  1.00 20.00           N",
  "HETATM    3  C1  LIG L   3       6.000   0.000  -6.000  1.00 20.00           C",
  "END", "",
].join("\n");

const selected = (page: Page) => page.evaluate(async () => {
  const path = "/src/store/selection.ts";
  const { useSelectionStore } = await import(/* @vite-ignore */ path);
  return useSelectionStore.getState().selection.atoms;
});

const view = (page: Page) => page.evaluate(() => {
  const engine = window.interactionEngines.at(-1)!;
  const native = engine as unknown as { plugin: { canvas3d: { camera: { near: number; far: number; scale: number } } } };
  const { near, far, scale } = native.plugin.canvas3d.camera;
  return { pose: engine.getSessionCamera(), middle: (near + far) / (2 * scale), width: (far - near) / scale };
});

const centerColor = (page: Page) => page.locator(".molstar-host canvas").first().evaluate((canvas: HTMLCanvasElement) => {
  const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
  if (!gl) throw new Error("WebGL required");
  const pixel = new Uint8Array(4);
  gl.readPixels(canvas.width >> 1, canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  return pixel[0] - pixel[2];
});

test("Picking shortcuts and depth clipping preserve the molecular view", async ({ page, request }) => {
  test.setTimeout(120_000);
  const project = await prepare(page, request, [
    { name: "depth.pdb", mimeType: "chemical/x-pdb", buffer: Buffer.from(fixture) },
  ], "Viewer clipping");
  const entry = project.entries[0];
  const response = await request.put(`/api/v1/projects/${project.id}/entries/${entry.id}/viewer-settings`, {
    data: { expected_revision: project.revision, settings: { ...entry.viewer_settings,
      representations: [{ id: "depth", style: "space-filling", color_by: "element", custom_color: "#3b82f6", opacity: 1 }] } },
  });
  expect(response.ok()).toBe(true);
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded");
  await frameFixture(page);
  await observe(page);
  await framePlanarResidues(page);
  const canvas = page.locator(".molstar-host canvas").first();
  const ref = (atom_id: number) => [{ structure_id: entry.id, atom_id }];
  const carbon = await page.evaluate(() => window.editingPicks.point([6, 0, -6]));
  const before = await view(page);
  await expect.poll(() => centerColor(page)).toBeGreaterThan(30);
  await canvas.click();
  await expect.poll(() => selected(page)).toEqual(ref(1));
  await canvas.click({ position: carbon });
  await expect.poll(() => selected(page)).toEqual(ref(3));

  const compact = page.getByRole("combobox", { name: "Viewer picking mode", exact: true });
  async function expectMode(mode: string) {
    if (await compact.isVisible()) await expect(compact).toHaveValue(mode);
    else await expect(page.getByRole("button", { name: `Pick ${mode}s`, exact: true })).toHaveAttribute("aria-pressed", "true");
  }
  for (const mode of ["residue", "chain", "structure", "atom"]) {
    await page.keyboard.press(mode[0]);
    await expectMode(mode);
  }
  await page.keyboard.press("Shift+r");
  await expectMode("atom");
  expect(await selected(page)).toEqual(ref(3));
  expect(await view(page)).toEqual(before);

  const reset = page.getByRole("button", { name: "Reset clipping", exact: true });
  const fit = page.getByRole("button", { name: "Fit all visible", exact: true });
  await fit.focus();
  await page.keyboard.press("r");
  await expectMode("atom");
  expect(await fit.evaluate(button => button.dispatchEvent(new WheelEvent("wheel", {
    bubbles: true, cancelable: true, ctrlKey: true, deltaY: -100,
  })))).toBe(true);
  expect(await view(page)).toEqual(before);
  const feedback = page.locator(".viewer-clipping");
  // Chromium emulation converts injected wheel deltas from device pixels.
  const wheelDelta = -400 * await page.evaluate(() => window.devicePixelRatio);
  const box = (await canvas.boundingBox())!;
  const x = box.x + carbon.x, y = box.y + carbon.y;
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, wheelDelta);
  await expect(feedback).toBeVisible();
  await page.mouse.wheel(0, wheelDelta);
  await expect.poll(() => centerColor(page)).toBeLessThan(-30);
  const narrow = await view(page);
  expect(narrow.middle).toBeCloseTo(before.middle);
  expect(narrow.width).toBeLessThan(before.width);
  expect(narrow.pose).toEqual(before.pose);
  expect(await selected(page)).toEqual(ref(3));

  await page.mouse.down({ button: "right" });
  await page.mouse.move(x, y - box.height / 8, { steps: 4 });
  await page.keyboard.up("Control");
  await page.mouse.move(x + 10, y - box.height / 8);
  await page.mouse.up({ button: "right" });
  await expect.poll(async () => (await view(page)).middle).toBeGreaterThan(narrow.middle);
  const shifted = await view(page);
  expect(shifted.width).toBeCloseTo(narrow.width);
  expect(shifted.pose).toEqual(before.pose);
  expect(await selected(page)).toEqual(ref(3));

  await reset.focus();
  await page.keyboard.press("Enter");
  await expect(feedback).toBeHidden();
  await expect.poll(() => view(page)).toEqual(before);
  await expect.poll(() => centerColor(page)).toBeGreaterThan(30);
  expect(await selected(page)).toEqual(ref(3));

  // The same center click now picks nitrogen through the clipped oxygen.
  await page.mouse.move(x, y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, wheelDelta);
  await expect(feedback).toBeVisible();
  await page.mouse.wheel(0, wheelDelta);
  await page.keyboard.up("Control");
  await expect.poll(() => centerColor(page)).toBeLessThan(-30);
  await canvas.click();
  await expect.poll(() => selected(page)).toEqual(ref(2));
  await fit.click();
  await expect(feedback).toBeHidden();
  await expect.poll(async () => (await view(page)).width).toBeGreaterThan(narrow.width);
  expect(await selected(page)).toEqual(ref(2));
});
