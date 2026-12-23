import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("paused surfaces use displayed fragment and pocket coordinates and retire on draw", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", error => errors.push(error));
  await page.route("**/src/main.tsx*", route => route.fulfill({
    contentType: "application/javascript",
    body: 'import "/node_modules/molstar/build/viewer/molstar.css"; import "/src/styles.css";',
  }));
  await page.goto("/");
  const results = await page.evaluate(async pdb => {
    const path = "/src/test/trajectorySurfaces.ts";
    const { exerciseSurfaces } = await import(/* @vite-ignore */ path);
    return exerciseSurfaces(pdb);
  }, readFileSync("tests/fixtures/complex/1stp.pdb", "utf8"));
  expect(results).toEqual(["fragment", "pocket"]);
  expect(errors).toEqual([]);
});
