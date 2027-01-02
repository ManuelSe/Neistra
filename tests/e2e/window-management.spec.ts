import { readFile } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

async function openProject(page: Page, request: APIRequestContext) {
  const name = `Window management ${Date.now()}`;
  const created = await request.post("/api/v1/projects", { data: { name } });
  expect(created.status()).toBe(201);
  const { id } = await created.json() as { id: string };
  await page.goto("/");
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("main").getByRole("heading", { name })).toBeVisible();
  return id;
}

test("a failed import keeps its files, options and retry action across layout changes", async ({ page, request }, info) => {
  const compact = info.project.name === "mobile-chromium";
  const id = await openProject(page, request);
  const launch = page.getByRole("button", { name: "Import structures", exact: true }).first();
  await launch.click();
  const dialog = page.getByRole("dialog", { name: "Import structures" });
  const button = (label: string) => dialog.getByRole("button", { name: label, exact: true });
  const picker = dialog.locator('input[type="file"]');
  await picker.setInputFiles("tests/fixtures/formats/malformed.pdb");
  const infer = dialog.getByRole("checkbox", { name: /Infer missing connectivity/ });
  await infer.uncheck();
  await button("Import").click();
  const error = dialog.getByRole("alert");
  await expect(error).toContainText("contains no molecular atom records");
  const buffer = await readFile("tests/fixtures/editing/ethanol-3d.mol");
  await picker.setInputFiles(Array.from({ length: 12 }, (_, index) => ({
    name: `ethanol-with-a-long-filename-for-inspection-${index}.mol`, buffer, mimeType: "chemical/x-mdl-molfile",
  })));
  const files = dialog.getByRole("button", { name: /^Remove / });
  await expect(files).toHaveCount(13);
  const move = button("Move window");
  const initial = (await dialog.boundingBox())!;
  await move.press("Shift+ArrowLeft");
  await move.press("ArrowRight");
  const resized = (await dialog.boundingBox())!;
  expect(resized.width).toBeLessThan(initial.width);
  expect(resized.x).toBeGreaterThan(initial.x);
  await button("Collapse window").click();
  await expect(error).toBeHidden();
  await button("Expand window").click();
  if (compact) await button("Maximize window").tap();
  else await button("Maximize window").click();
  await expect(dialog).toHaveAttribute("data-maximized", "");
  await button("Try again").focus();
  await expect(button("Try again")).toBeInViewport({ ratio: 1 });
  await expect(error).toBeInViewport();
  await expect(button("Restore window")).toBeInViewport();
  await page.screenshot({ path: info.outputPath("validation.png") });
  await button("Restore window").click();
  expect(await dialog.boundingBox()).toEqual(resized);
  await expect(infer).not.toBeChecked();
  await expect(files).toHaveCount(13);
  await expect(error).toContainText("contains no molecular atom records");
  await button("Remove malformed.pdb").click();
  await expect(files).toHaveCount(12);
  await button("Cancel").click();
  await expect(dialog).toBeHidden();
  await expect(launch).toBeFocused();
  expect(await (await request.get(`/api/v1/projects/${id}`)).json()).toMatchObject({ revision: 0, entries: [] });
});

test("management dialogs return keyboard focus to Jobs without connecting", async ({ page, request }, info) => {
  await openProject(page, request);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  if (info.project.name === "mobile-chromium") await button("History").click();
  else if (await button("Expand lower panel").isVisible()) await button("Expand lower panel").click();
  await page.getByRole("tab", { name: "Jobs", exact: true }).click();
  for (const name of ["Manage plugins", "Compute"]) {
    const launch = button(name);
    await launch.press("Enter");
    const dialog = page.getByRole("dialog", { name, exact: true });
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog.locator('input[type="password"]')).toBeFocused();
    await dialog.getByRole("button", { name: "Maximize window" }).press("Enter");
    await expect(dialog.getByRole("button", { name: "Connect" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(launch).toBeFocused();
  }
});
