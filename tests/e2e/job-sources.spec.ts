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
