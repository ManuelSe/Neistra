import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("paused surfaces use displayed fragment and pocket coordinates and retire on draw", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", error => errors.push(error));
  await page.route("**/src/main.tsx*", route => route.fulfill({
    contentType: "application/javascript",
    body: `
      import "/node_modules/molstar/build/viewer/molstar.css";
      import "/src/styles.css";
      import { exerciseSurfaces } from "/src/test/trajectorySurfaces.ts";
      window.exerciseSurfaces = exerciseSurfaces;
    `,
  }));
  // Vite can reload during dependency discovery. Start the exercise only
  // once the page owns the fully loaded harness.
  await page.goto("/");
  await page.waitForFunction(() => "exerciseSurfaces" in window);
  const results = await page.evaluate((pdb: string) =>
    (window as Window & typeof globalThis & { exerciseSurfaces(pdb: string): Promise<string[]> }).exerciseSurfaces(pdb),
    readFileSync("tests/fixtures/complex/1stp.pdb", "utf8"));
  expect(results).toEqual(["fragment", "pocket"]);
  expect(errors).toEqual([]);
});
