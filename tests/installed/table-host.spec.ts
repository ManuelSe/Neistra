import { expect, test } from "@playwright/test";

test("run distribution diagnostics without molecular entries and reopen a numeric plot", async ({page, request}, info) => {
  test.skip(!process.env.NEISTRA_TABLE_TEST || info.project.name !== "chromium", "Requires installed table tools.");
  test.setTimeout(145_000);
  page.setDefaultTimeout(12_000);
  const name = "Table " + Date.now();
  const created = await request.post("/api/v1/projects", { data: { name } });
  const project = await created.json();
  const open = async () => {
    await page.goto("/");
    await page.getByRole("button", { name: "Projects", exact: true }).click();
    await page.getByRole("dialog", {name: "Projects"}).getByRole("button", {name:new RegExp("^"+name)}).click();
    await page.getByRole("button", { name: "Jobs", exact: true }).click();
  };
  await open();
  const setup = page.getByRole("dialog", { name:"Run job" });
  await setup.getByRole("button", { name: "Tools", exact:true }).click();
  await setup.getByRole("searchbox", { name:"Search tools" }).fill("distribution");
  await setup.getByRole("button", { name:/^(datascience\/)?distribution/i }).first().click();
  await setup.getByLabel("observations upload").setInputFiles({
    name:"values.csv", mimeType:"text/csv", buffer:Buffer.from("value,id\n1,A\n2,B\n4,C\n8,D\n16,E\n32,F\n64,G\n128,H\n"),
  });
  await setup.getByRole("button",{name:"Assign (1)"}).click();
  await expect(setup.getByText(/Preview · 8 rows/)).toBeVisible();
  await setup.getByRole("button",{name:"Review",exact:true}).click();
  await setup.getByRole("button",{name:"Submit",exact:true}).click();
  const results = page.locator(".installed-run-detail");
  await expect(results).toContainText("COMPLETED",{timeout:80_000});
  await open();
  await setup.getByRole("button",{name:"Cancel",exact:true}).click();
  await page.getByRole("button",{name:"Runs",exact:true}).click();
  await results.getByRole("button",{name:"Inspect table quantiles_csv"}).click();
  await results.getByText("Plot current page").click();
  await expect(results.getByRole("img",{name:/versus/})).toBeVisible();
  expect((await (await request.get("/api/v1/projects/"+project.id)).json()).entries).toHaveLength(0);
});
