import { defineConfig, devices } from "@playwright/test";
import { tmpdir } from "node:os";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";

// Explicitly target an already running disposable installation. No Vite server or test routes.
const baseURL = process.env.NEISTRA_JOURNEY_URL;
if (!baseURL) throw new Error("Set NEISTRA_JOURNEY_URL to a disposable standalone installation.");
const outputDir = mkdtempSync(join(tmpdir(), "standalone-journey-"));
export default defineConfig({
  testDir: "../..",
  outputDir,
  testMatch: [
    "**/standalone/browser/production.spec.ts",
    "**/e2e/import-display-export.spec.ts",
    "**/e2e/demonstration-job.spec.ts",
    "**/e2e/ligand-editing.spec.ts",
  ],
  grep: /production viewer|imports protein and ligand|completes, fails, cancels|edits draft chemistry/,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  use: {
    baseURL,
    screenshot: "only-on-failure",
    launchOptions: {
      args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
  },
});
