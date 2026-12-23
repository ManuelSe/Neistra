import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("native trajectory draws preserve mixed layers, clipping, selection and a transparent reference", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", error => errors.push(error));
  await page.route("**/src/main.tsx*", route => route.fulfill({
    contentType: "application/javascript",
    body: 'import "/node_modules/molstar/build/viewer/molstar.css"; import "/src/styles.css";',
  }));
  await page.goto("/");
  const results = await page.evaluate(async pdb => {
    const path = "/src/test/trajectoryIdentity.ts";
    const { exerciseIdentity } = await import(/* @vite-ignore */ path);
    return exerciseIdentity(pdb);
  }, readFileSync("tests/fixtures/complex/1stp.pdb", "utf8"));
  expect(results).toEqual(["tiles", "replacement"]);
  expect(errors).toEqual([]);
});
