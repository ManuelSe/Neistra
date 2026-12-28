import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test("keep native ligand, receptor and candidate assignments independent", async ({page, request}, info) => {
  test.skip(!process.env.NEISTRA_DOCKING_TEST || info.project.name !== "chromium", "Requires installed docking tools.");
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
  await dialog.getByRole("searchbox", { name: "Search tools" }).fill("idockya");
  await dialog.getByRole("button", { name: "iDockYa", exact: true }).click();
  const review = dialog.getByRole("button", {name:"Review", exact:true});
  const roles = ["receptor", "ligand", "native_ligand"];
  for (const [index, role] of roles.entries()) {
    const group = dialog.getByRole("group", { name: new RegExp("^" + role + " ·") });
    const select = group.getByLabel(role + " source");
    await select.selectOption("entry-" + entries[index].id);
    if (role === "native_ligand") await expect(review).toBeDisabled();
    await group.getByRole("button", {name:"Assign (1)", exact:true}).click();
    await select.selectOption("entry-" + entries[3].id);
  }
  const sent = page.waitForRequest(req => req.url().endsWith("/host/reviews") && req.method() === "POST");
  await review.click();
  const {inputs} = (await sent).postDataJSON();
  for (const [index, role] of roles.entries()) {
    expect(inputs[role]).toEqual([{ entry_id: entries[index].id, artifact_id: entries[index].current_artifact_id }]);
  }
  await expect(dialog.getByRole("button", { name: "Submit", exact:true })).toBeVisible({timeout:60000});
});
