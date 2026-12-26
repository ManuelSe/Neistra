import { expect, test } from "@playwright/test";

test("keep scoped edits isolated through save, reload and discard", async ({page, request}, info) => {
  test.skip(!process.env.NEISTRA_EDITOR_TEST || info.project.name !== "chromium", "Requires installed table tools.");
  test.setTimeout(240_000);
  page.setDefaultTimeout(35_000);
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
  const setup = page.getByRole("dialog", { name:"Run job" });
  await setup.getByRole("button", { name: "Tools", exact:true }).click();
  const choose = async () => {
    await setup.getByRole("searchbox",{name:"Search tools"}).fill("repeat");
    await setup.getByRole("button",{name:"Repeat",exact:true}).first().click();
  };
  await choose();
  await setup.getByLabel("text upload").setInputFiles({
    name:"sample.txt", mimeType:"text/plain", buffer:Buffer.from("Sample"),
  });
  await setup.getByRole("button",{name:"Assign (1)"}).click();
  const click = (name:string) => setup.getByRole("button",{name,exact:true}).click();
  await click("Open editor");
  const frame = setup.frameLocator("iframe");
  const input = frame.getByRole("spinbutton");
  await expect(input).toHaveValue("2");
  await expect(setup.locator("iframe")).toHaveAttribute("sandbox","allow-scripts");
  expect(await input.evaluate(() => {
    try { return parent.document.title; } catch { return "isolated"; }
  })).toBe("isolated");
  await input.fill("0");
  await click("Save for review");
  await expect(setup.getByRole("button",{name:"Close editor"})).toBeVisible({timeout:35000});
  await expect(setup.getByRole("button",{name:"Review",exact:true})).toBeDisabled();
  await click("Close editor");
  await click("Resume editor");
  await expect(input).toHaveValue("0");
  await input.fill("4");
  await click("Keep draft");
  await expect(setup.getByRole("button",{name:"Resume editor"})).toBeEnabled();
  await open();
  await setup.getByRole("button", { name: "Tools", exact:true }).click();
  await choose();
  await click("Resume editor");
  await expect(input).toHaveValue("4");
  await input.fill("5");
  await click("Save for review");
  await expect(setup.getByText("Saved for review")).toBeVisible();
  await expect(setup.getByRole("button",{name:"Submit",exact:true})).toHaveCount(0);
  await click("Review");
  await expect(setup.getByRole("button",{name:"Submit",exact:true})).toBeVisible();
  await expect(setup.locator("dd").filter({hasText:/^5$/})).toBeVisible();
  await click("Resume editor");
  await expect(input).toHaveValue("5");
  await click("Discard draft…");
  await click("Discard draft");
  await expect(setup.getByRole("button",{name:"Open editor"})).toBeEnabled();
  await expect(setup.getByRole("button",{name:"Review",exact:true})).toBeDisabled();
});
