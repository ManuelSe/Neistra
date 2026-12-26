import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test.use({ trace: "off" });

test("save Local defaults for a second browser and override the current review only", async ({page, request, browser},info) => {
  const key = process.env.NEISTRA_COMPUTE_TEST_KEY;
  test.skip(!key || info.project.name !== "chromium", "Requires a disposable compute policy and installed tools.");
  test.setTimeout(120_000);
  page.setDefaultTimeout(12_000);
  const name = "Compute " + Date.now();
  const created = await request.post("/api/v1/projects", { data: { name } });
  expect(created.ok()).toBeTruthy();
  for (const current of [page, await browser.newPage()]) {
    await current.goto("/");
    await current.getByRole("button", { name: "Projects" }).click();
    await current.getByRole("dialog", {name: "Projects"}).getByRole("button", {name:new RegExp("^"+name)}).click();
    await current.getByRole("button", { name: "Jobs", exact: true }).click();
    const setup = current.getByRole("dialog", {name:"Run job"});
    if (current === page) {
      await setup.getByRole("button", {name:"Cancel"}).click();
      await current.getByRole("button",{name:"Compute",exact:true}).click();
      const panel=current.getByRole("dialog", {name:"Compute"});
      await panel.getByLabel("Operator key").fill(readFileSync(key!,"utf8").trim());
      await panel.getByRole("button",{name:"Connect"}).click();
      await panel.getByLabel("Saved profile").selectOption("");
      await panel.getByLabel("Name",{exact:true}).fill(name);
      await panel.getByLabel("Default",{exact:true}).check();
      await panel.getByRole("button",{name:"Save",exact:true}).click();
      await expect(panel.getByText("Profiles saved.")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
    } else {
      await setup.getByRole("button", { name: "Tools", exact:true }).click();
      await setup.getByRole("button", { name: "PheSA", exact:true }).click();
      await expect(setup.getByLabel("Compute profile")).toHaveValue(name);
      const hint = setup.getByLabel("Thread hint for this run");
      await hint.fill("2");
      const stored = await (await request.get("/api/v1/compute/choices")).json();
      expect(stored.profiles.profiles.find((p:{name:string})=>p.name===name).cpus).toBe(1);
      await setup.getByRole("button", { name:"Reset hint" }).click();
      await expect(hint).toHaveValue("1");
      await current.close();
    }
  }
});
