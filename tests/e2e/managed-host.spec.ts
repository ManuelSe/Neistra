import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// Run only with a disposable operator policy and data directory.
test("install a selected plugin and discover its tools in the same API process", async ({ page, request }, info) => {
  const keyPath = process.env.NEISTRA_TEST_OPERATOR_KEY;
  test.skip(!keyPath || info.project.name !== "chromium", "Requires a disposable approved package cache.");
  test.setTimeout(360_000);
  page.setDefaultTimeout(12000);
  const name = `Managed tools ${Date.now()}`;
  const response = await request.post("/api/v1/projects", { data: { name } });
  expect(response.status()).toBe(201);
  await page.goto("/");
  await page.getByRole("button", { name: "Projects" }).click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("button", { name: "Jobs", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Run job" })).toBeVisible();
  await page.getByRole("dialog", { name: "Run job" }).getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Manage plugins" }).click();
  const dialog = page.getByRole("dialog", { name: "Manage plugins" });
  await dialog.getByLabel("Operator key").fill(readFileSync(keyPath!, "utf8").trim());
  await dialog.getByRole("button", { name: "Connect" }).click();
  for (const id of ["caddforge-descriptors", "caddforge-gui"]) {
    await dialog.getByRole("checkbox", { name: new RegExp(id) }).check();
  }
  await dialog.getByRole("button", { name: "Review changes" }).click();
  await dialog.getByRole("button", { name: "Confirm install" }).click();
  await expect(dialog.getByRole("progressbar")).toBeVisible();
  await expect(dialog.getByText(/Last change (completed|failed)/)).toHaveText("Last change completed.", { timeout: 300_000 });
  const catalog = await (await request.get("/api/v1/host/tools")).json();
  expect(catalog.tools.map((tool: { id: string }) => tool.id)).toContain("descriptors/phesa");
});
