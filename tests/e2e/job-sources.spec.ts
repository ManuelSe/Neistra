import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { prepare } from "./support/interactions";

test("return to built-in jobs with no tools installed", async ({ page, request }) => {
  await prepare(page, request, ["tests/fixtures/editing/ethanol-3d.mol"], "Job sources");
  await page.getByRole("button", { name: "Jobs", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Run job" });
  const job = dialog.getByRole("combobox", { name: "Job type", exact: true });
  await expect(job).toBeVisible();
  const initial = await job.inputValue();
  await dialog.getByRole("button", { name: "Tools", exact: true }).click();
  await expect(dialog.getByText("Ask your administrator to configure plugin management.")).toBeVisible();
  await dialog.getByRole("button", { name: "Built-in" }).click();
  await expect(job).toHaveValue(initial);
  await expect(dialog.getByText("Ask your administrator to configure plugin management.")).toBeHidden();
});

test("refresh a background import without opening run details and undo once", async ({ page, request }) => {
  let committed: number | undefined;
  let observed = false;
  await page.route("**/api/v1/projects/*/host/runs", async route => {
    observed = true;
    await route.fulfill({ json: [{
      id: "automatic", tool_id: "example/producer", revision: committed ?? 0,
      status: "COMPLETED", complete: true, import_state: committed === undefined ? "importing" : "imported",
    }] });
  });
  const project = await prepare(page, request, ["tests/fixtures/editing/ethanol-3d.mol"], "Background result");
  await expect.poll(() => observed).toBe(true);
  await expect(page.locator(".installed-run-detail")).toHaveCount(0);
  // Commit a second real import outside the browser. Only its run summary is simulated.
  const form = new FormData();
  form.append("expected_revision", String(project.revision));
  form.append("generate_3d", "true");
  form.append("infer_bonds", "true");
  form.append("files", new Blob([readFileSync("tests/fixtures/editing/ethanol-3d.mol")]), "result.mol");
  const imported = await request.post(`/api/v1/projects/${project.id}/imports`, { multipart: form });
  expect(imported.ok()).toBe(true);
  committed = project.revision;
  await expect(page.locator(".viewer-status")).toContainText("2 loaded");
  await page.getByRole("button", { name: /^Undo:/ }).click();
  await expect(page.locator(".viewer-status")).toContainText("1 loaded");
});
