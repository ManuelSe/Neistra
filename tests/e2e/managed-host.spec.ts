import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test.use({ trace: "off" });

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

test("review ordered molecular roles and inspect an installed run", async ({ page, request }, info) => {
  test.skip(!process.env.NEISTRA_TEST_OPERATOR_KEY || info.project.name !== "chromium", "Requires pinned Descriptors.");
  test.setTimeout(210_000);
  page.setDefaultTimeout(20_000);
  const name = `Installed job ${Date.now()}`;
  const project = await (await request.post("/api/v1/projects", { data: { name } })).json();
  const form = new FormData();
  form.append("expected_revision", "0");
  form.append("generate_3d", "true");
  form.append("infer_bonds", "true");
  for (let i = 0; i < 4; i++) form.append("files", new Blob([readFileSync("tests/fixtures/editing/ethanol-3d.mol")]), "same.mol");
  const imported = await request.post(`/api/v1/projects/${project.id}/imports`, { multipart: form });
  expect(imported.ok()).toBe(true);
  const entries = (await imported.json()).project.entries;
  await page.goto("/");
  await page.getByRole("button", { name: "Projects" }).click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("button", { name: "Jobs", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Run job" });
  await dialog.getByRole("button", { name: "Tools", exact: true }).click();
  await dialog.getByRole("searchbox", { name: "Search tools" }).fill("shape");
  await dialog.getByRole("button", { name: "PheSA", exact: true }).click();
  for (const [i, entry] of entries.entries()) {
    const role = i ? "candidate" : "reference";
    const group = dialog.getByRole("group", { name: new RegExp("^" + role + " ·") });
    await group.getByLabel(role + " source").selectOption("entry-" + entry.id);
    await group.getByRole("button", { name: i > 1 ? "Add" : "Assign (1)", exact: true }).click();
  }
  await dialog.locator("summary").filter({ hasText: /^Output options$/ }).click();
  await dialog.getByRole("checkbox", { name: /merged aligned candidates/i }).check();
  const review = dialog.getByRole("button", { name: "Review", exact: true });
  await expect(review).toBeEnabled({ timeout: 30_000 });
  await review.click();
  await dialog.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(dialog).toBeHidden();
  const results = page.locator(".installed-run-detail");
  await expect(results).toContainText("COMPLETED", { timeout: 100_000 });
  await expect(results.getByRole("link").first()).toBeVisible();
  await results.getByRole("button", { name: "Inspect table alignment_manifest_csv" }).click();
  const table = results.getByRole("table", { name: "alignment_manifest_csv" });
  await expect(table.getByRole("row")).toHaveCount(4);
  for (const [index, entry] of entries.slice(1).entries()) {
    const row = table.getByRole("row").nth(index + 1);
    await expect(row.getByRole("button", { name: new RegExp("Select source .*" + entry.id) })).toBeVisible();
    await expect(row.getByRole("button", { name: new RegExp("Select reference .*" + entries[0].id) })).toBeVisible();
  }
  await results.getByRole("button", { name: /Review import of merged_aligned/ }).click();
  await page.getByRole("button", { name: "Import structures", exact: true }).click();
  await expect(page.locator(".viewer-status")).toContainText("7 loaded");
  await expect(page.getByRole("button", { name: /^Expand descriptors\/phesa/ })).toBeVisible();
  await page.getByRole("button", { name: /^Undo:/ }).click();
  await expect(page.locator(".viewer-status")).toContainText("4 loaded");
  await expect(results.getByRole("link").first()).toBeVisible();
  await page.getByRole("button", { name: "Results", exact: true }).click();
  const browser = page.getByRole("table", { name: "Project results" });
  await expect(browser.getByRole("row")).toHaveCount(2);
  await browser.getByRole("button", { name: /^descriptors\/phesa/ }).click();
  await results.getByRole("button", { name: "New draft" }).click();
  await dialog.getByRole("button", { name: "Use updated draft" }).click();
  const candidates = dialog.getByRole("group", { name: /^candidate ·/ });
  const source = candidates.getByLabel("candidate source");
  const prior = source.getByRole("option", { name: /^merged_aligned_candidates_sdf/ });
  await expect(prior).toHaveCount(1);
  await source.selectOption({ value: (await prior.getAttribute("value"))! });
  await candidates.getByRole("button", { name: "Replace (1)" }).click();
  await review.click();
  await expect(dialog.getByRole("button", { name: "Submit", exact: true })).toBeEnabled();
});
