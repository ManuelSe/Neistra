import { expect, test } from "@playwright/test";

test("save and restore an installed tool stage", async ({page, request}, info) => {
  test.skip(!process.env.NEISTRA_PIPELINE_TEST || info.project.name !== "chromium", "Requires installed table tools.");
  test.setTimeout(145_000);
  page.setDefaultTimeout(12_000);
  const name = "Table " + Date.now();
  const created = await request.post("/api/v1/projects", { data: { name } });
  expect(created.ok()).toBe(true);
  const open = async () => {
    await page.goto("/");
    await page.getByRole("button", { name: "Projects", exact: true }).click();
    await page.getByRole("dialog", {name: "Projects"}).getByRole("button", {name:new RegExp("^"+name)}).click();
    await page.getByRole("button", { name: "Jobs", exact: true }).click();
  };
  await open();
  const editor = page.getByRole("dialog", {name:"Pipelines"});
  const show = async () => page.getByRole("button",{name:"Pipelines",exact:true}).last().click();
  await show();
  await editor.getByLabel("Pipeline name").fill(name);
  const tools = editor.getByLabel("Stage tool");
  const choice = tools.locator("option").filter({hasText:/distribution/i}).first();
  await tools.selectOption({value:(await choice.getAttribute("value"))!});
  await editor.getByRole("button",{name:"Add stage"}).click();
  await editor.getByLabel("observations upload").setInputFiles({
    name:"private-values.csv", mimeType:"text/csv", buffer:Buffer.from("value,id\n1,A\n2,B\n4,C\n8,D\n"),
  });
  await editor.getByRole("button",{name:"Assign (1)"}).click();
  await editor.getByRole("button",{name:"Save draft"}).click();
  await expect(editor.getByText("Pipeline saved.")).toBeVisible();
  await open();
  await show();
  await expect(editor.getByLabel("Pipeline name")).toHaveValue(name);
  await expect(editor).toContainText("private-values.csv");
  const downloaded = page.waitForEvent("download");
  await editor.getByRole("button",{name:"Export template"}).click();
  const file = await downloaded;
  const json = await (await file.createReadStream()).toArray();
  expect(Buffer.concat(json).toString()).not.toContain("private-values.csv");
});
