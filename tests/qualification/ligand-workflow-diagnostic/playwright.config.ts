import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.NEISTRA_BASELINE_BASE_URL;
const outputDir = process.env.NEISTRA_BASELINE_OUTPUT;
const report = process.env.PLAYWRIGHT_JSON_OUTPUT_FILE;
if (!baseURL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL)) throw new Error("Explicit owned loopback diagnostic URL required");
if (!outputDir?.startsWith("/") || !report?.startsWith("/")) throw new Error("Explicit absolute owned output/report paths required");

// Separate attribution arm. Parent owns frozen services and all process custody.
export default defineConfig({
  testDir: ".", testMatch: "profile.spec.ts", fullyParallel: false, workers: 1, retries: 0,
  timeout: 240_000, expect: { timeout: 15_000 }, outputDir,
  reporter: [["list"], ["json", { outputFile: report }]],
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure",
    launchOptions: { args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
