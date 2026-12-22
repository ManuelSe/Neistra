import { expect, test, type Page } from "@playwright/test";
// Looking down +Z toward the origin, oxygen hides nitrogen at precisely
// the same screen coordinates. Carbon provides an off-axis selection.
const fixture = [
  "HETATM    1  O1  LIG L   1       0.000   0.000   6.000  1.00 20.00           O",
  "HETATM    2  N1  LIG L   2       0.000   0.000   0.000  1.00 20.00           N",
  "HETATM    3  C1  LIG L   3       6.000   0.000  -6.000  1.00 20.00           C",
  "END", "",
].join("\n");
const centerColor = (page: Page) => page.locator(".molstar-host canvas").first().evaluate((canvas: HTMLCanvasElement) => {
  const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
  if (!gl) throw new Error("WebGL required");
  const pixel = new Uint8Array(4);
  gl.readPixels(canvas.width >> 1, canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  return pixel[0] - pixel[2];
});

// A saved scene controls framing. Saving again after each click exposes the
// selected atom through the public project API without instrumenting the viewer.
test("production viewer mirrors frames and clips both rendered geometry and picks", async ({ page, request }) => {
  const name = `Production viewer ${Date.now()}`;
  const created = await request.post("/api/v1/projects", { data: { name } });
  expect(created.status()).toBe(201);
  const path = "/api/v1/projects/" + (await created.json()).id;
  const imported = await request.post(path + "/imports", {
    multipart: { expected_revision: "0", files: {
      name: "depth.pdb", mimeType: "chemical/x-pdb", buffer: Buffer.from(fixture),
    } },
  });
  expect(imported.status()).toBe(201);
  const project = await (await request.get(path)).json();
  const entry = project.entries[0];
  const settings = await request.put(path + "/entries/" + entry.id + "/viewer-settings", {
    data: { expected_revision: project.revision, settings: { ...entry.viewer_settings,
      representations: [{ id: "depth", style: "space-filling", color_by: "element", custom_color: "#3b82f6", opacity: 1 }] } },
  });
  expect(settings.ok()).toBe(true);
  const scene = await request.post(path + "/scenes", { data: {
    name: "Face on", selection: {}, expected_revision: (await (await request.get(path)).json()).revision,
    camera: { mode: "orthographic", position: [0, 0, 48], target: [0, 0, 0], up: [0, 1, 0], radius: 20 },
  } });
  expect(scene.status()).toBe(201);
  await page.goto("/");
  expect(await page.evaluate(() => window.isSecureContext)).toBe(true);
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp("^" + name) }).click();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded");
  const canvas = page.locator(".molstar-host canvas").first();
  const controls = page.getByRole("button", { name: "Open viewer controls" });
  await controls.click();
  await page.getByRole("button", { name: "Face on", exact: true }).click();
  await page.getByRole("button", { name: "Close viewer controls" }).click();
  await expect.poll(() => centerColor(page)).toBeGreaterThan(30);
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Detach viewer", exact: true }).click();
  const child = await opened;
  await expect.poll(() => child.locator("video").evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(100);
  await child.close();
  await page.bringToFront();

  async function verifyPick(label: string, atom: number) {
    await canvas.click();
    await controls.click();
    await page.getByPlaceholder("Scene name").fill(label);
    await page.getByRole("button", { name: "Save current scene" }).click();
    await expect(page.getByRole("button", { name: label, exact: true })).toBeVisible();
    const saved = await (await request.get(path)).json();
    expect(saved.scenes.find((s: { name: string }) => s.name === label).selection.atoms)
      .toEqual([{ structure_id: entry.id, atom_id: atom }]);
    await page.getByRole("button", { name: "Close viewer controls" }).click();
  }
  await verifyPick("Oxygen", 1);
  await canvas.hover();
  await canvas.focus();
  await page.keyboard.press("r");
  await expect(page.getByRole("button", { name: "Pick residues" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("a");
  await expect(page.getByRole("button", { name: "Pick atoms" })).toHaveAttribute("aria-pressed", "true");
  const delta = -400 * await page.evaluate(() => window.devicePixelRatio);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, delta);
  await expect(page.locator(".viewer-clipping")).toBeVisible();
  await page.mouse.wheel(0, delta);
  await page.keyboard.up("Control");
  await expect.poll(() => centerColor(page)).toBeLessThan(-30);
  await verifyPick("Nitrogen", 2);
  await controls.click();
  await page.getByLabel(/^Representation style for/).selectOption("ball-and-stick");
  await expect.poll(async () => {
    const current = await (await request.get(path)).json();
    return current.entries[0].viewer_settings.representations[0].style;
  }).toBe("ball-and-stick");
  await page.getByRole("button", { name: "Close viewer controls" }).click();
  await page.getByRole("button", { name: "Save checkpoint", exact: true }).click();
  await expect.poll(async () => (await (await request.get(path)).json()).has_uncheckpointed_changes).toBe(false);
});
