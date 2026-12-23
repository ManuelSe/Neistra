import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { cpus } from "node:os";

const pdb = readFileSync("tests/fixtures/complex/1stp.pdb", "utf8");
const frames = Number(process.env.TRAJECTORY_FRAMES ?? 12);
const url = process.env.TRAJECTORY_URL;
const solvent = process.env.TRAJECTORY_SOLVENT === undefined ? undefined : process.env.TRAJECTORY_SOLVENT === "1";
if (!Number.isSafeInteger(frames) || frames < 2) throw Error("At least two measured frames required.");
const paths = process.env.TRAJECTORY_PATH ? [process.env.TRAJECTORY_PATH] : ["baseline", "targeted"];
const sizes = process.env.TRAJECTORY_COPIES?.split(",").map(Number) ?? [6, 60, 100, 500];
for (const copies of sizes) for (const path of paths) {
  if (!Number.isSafeInteger(copies) || copies < 1 || copies > 500) throw Error("Invalid copy count");
  if (path !== "baseline" && path !== "targeted" && path !== "geometry" && path !== "player" && path !== "points") throw Error("Unknown rendering path");
  test(`${copies} copies, ${path}`, async ({ page, browser }, info) => {
    const errors: Error[] = [];
    page.on("pageerror", error => errors.push(error));
    // Keep the Vite/React bootstrap and normal styles, without starting the app.
    await page.route("**/src/main.tsx*", route => route.fulfill({
      contentType: "application/javascript",
      body: 'import "/node_modules/molstar/build/viewer/molstar.css"; import "/src/styles.css";',
    }));
    await page.goto("/");
    const result = await page.evaluate(async options => {
      const modulePath = "/src/test/trajectoryBenchmark.ts";
      const { benchmark } = await import(/* @vite-ignore */ modulePath);
      return benchmark(options);
    }, { pdb, copies, path, frames, url, solvent });
    const evidence = { cpu: cpus()[0].model, browser: browser.version(), ...result };
    console.log(JSON.stringify(evidence));
    await info.attach("measurements", { body: JSON.stringify(evidence), contentType: "application/json" });
    expect(errors).toEqual([]);
    expect(result.presentations).toBe(frames);
    expect(result.skippedSamples).toBe(0);
    if (copies <= 10) expect(result.raster.changedPixels).toBeGreaterThan(0);
    if (path === "points" && copies <= 10) expect(result.preview.changedPixels).toBeGreaterThan(0);
    expect(result.fps).toBeGreaterThan(0);
    expect(result.atoms).toBe(copies * 1001);
    expect(result.visible).toBeGreaterThan(0);
  });
}
