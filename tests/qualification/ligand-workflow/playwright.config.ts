import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.NEISTRA_BASELINE_BASE_URL;
if (!baseURL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL)) throw new Error("Explicit owned loopback baseline URL required");
const outputDir = process.env.NEISTRA_BASELINE_OUTPUT;
const jsonReport = process.env.PLAYWRIGHT_JSON_OUTPUT_FILE;
if (!outputDir?.startsWith("/") || !jsonReport?.startsWith("/")) throw new Error("Explicit absolute owned output/report paths required");

// Services and frozen-source custody are external, supervised by the parent.
export default defineConfig({
  testDir: ".", testMatch: "baseline.spec.ts", fullyParallel: false, workers: 1, retries: 0,
  timeout: 60_000, expect: { timeout: 15_000 },
  outputDir,
  reporter: [["list"], ["json", { outputFile: jsonReport }]],
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure",
    launchOptions: { args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chromium", use: { ...devices["Pixel 7"] } },
  ],
});
