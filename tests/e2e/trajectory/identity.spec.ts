import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("native trajectory draws preserve mixed layers, clipping, selection and a transparent reference", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", error => errors.push(error));
  await page.route("**/src/main.tsx*", route => route.fulfill({
    contentType: "application/javascript",
    body: `
      import "/node_modules/molstar/build/viewer/molstar.css";
      import "/src/styles.css";
      import { exerciseIdentity } from "/src/test/trajectoryIdentity.ts";
      window.exerciseIdentity = exerciseIdentity;
    `,
  }));
  // Vite can reload during dependency discovery. Start the exercise only
  // once the page owns the fully loaded harness.
  await page.goto("/");
  await page.waitForFunction(() => "exerciseIdentity" in window);
  const results = await page.evaluate((pdb: string) =>
    (window as Window & typeof globalThis & { exerciseIdentity(pdb: string): Promise<string[]> }).exerciseIdentity(pdb),
    readFileSync("tests/fixtures/complex/1stp.pdb", "utf8"));
  expect(results).toEqual(["tiles", "replacement"]);
  expect(errors).toEqual([]);
});
