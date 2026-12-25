import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

test("recovers a split molecule and preflights frame controls", async ({ page, request }, info) => {
  const root = info.outputPath("water");
  execFileSync(".venv/bin/python", ["-c", [
    "import sys",
    "from pathlib import Path",
    "from tests.support.trajectory_water import water_pair",
    "root = Path(sys.argv[1])",
    "root.mkdir(parents=True)",
    "water_pair(root)",
  ].join("\n"), root]);
  const name = "Split molecule " + Date.now();
  expect((await request.post("/api/v1/projects", { data: { name } })).status()).toBe(201);
  await page.goto("/");
  const dialog = (name: string) => page.getByRole("dialog", { name, exact: true });
  await page.getByRole("button", { name: "Projects" }).click();
  await dialog("Projects").getByRole("button", { name: new RegExp(name) }).click();
  await page.getByRole("button", { name: "Import structures" }).first().click();
  await dialog("Import structures").getByRole("button", { name: "Import trajectory" }).click();
  const pair = dialog("Import trajectory");
  await pair.getByLabel("Topology file").setInputFiles(root + "/water.pdb");
  await pair.getByLabel("Trajectory file").setInputFiles(root + "/water.xtc");
  const validate = pair.getByRole("button", { name: "Validate" });
  await validate.click();
  await expect(pair.locator("summary")).toContainText("2 inferred");
  await pair.locator("summary").click();
  const automatic = pair.getByLabel("Recover missing bonds");
  await automatic.uncheck();
  await validate.click();
  await expect(pair).toContainText("CONECT");
  await automatic.check();
  await validate.click();
  await expect(pair).toContainText("Templates 2");
  await pair.getByRole("button", { name: "Import trajectory" }).click();
  const dock = page.getByRole("region", { name: "Trajectory player" });
  const tool = (name: string) => dock.getByRole("button", { name, exact: true });
  await expect(dock).toContainText("1 / 5");
  await dock.press("ArrowRight");
  await expect(dock).toContainText("2 / 5");
  await dock.press("ArrowRight");
  await expect(dock).toContainText("3 / 5");
  await tool("Trajectory visibility").click();
  const visibility = dialog("Trajectory visibility");
  await expect(visibility.getByRole("checkbox")).toHaveCount(1);
  const water = visibility.getByRole("checkbox", { name: "Water" });
  await expect(water).toHaveCSS("width", "16px");
  await expect(water).toHaveCSS("height", "16px");
  await water.press("Space");
  await page.keyboard.press("Escape");
  await tool("Trajectory visibility").click();
  await expect(water).toBeChecked();
  await page.keyboard.press("Escape");
  await tool("Display transforms").click();
  const transforms = dialog("Display transforms");
  await expect(transforms.getByLabel("Show cell")).toHaveCSS("width", "16px");
  await expect(transforms.locator('option[value="solvent"]')).toHaveJSProperty("disabled", true);
  await expect(transforms.locator('option[value="ca"]')).toHaveJSProperty("disabled", true);
  await transforms.getByLabel("Periodic boundaries").selectOption("whole");
  await transforms.getByRole("button", { name: "Apply transforms" }).click();
  await expect(tool("Show recorded frame")).toBeVisible();
  await expect(dock).toBeFocused();
  await tool("Playback settings").click();
  await page.getByRole("spinbutton", { name: /Average frames/ }).fill("5");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dock).toContainText("Average of 5 frames");
  await expect(dock).toBeFocused();
  await tool("Trajectory visibility").click();
  await water.press("Space");
  await visibility.getByRole("button", { name: "Apply visibility" }).press("Enter");
  await expect(tool("Trajectory visibility")).toContainText("3 hidden");
  await expect(dock).toBeFocused();
});
