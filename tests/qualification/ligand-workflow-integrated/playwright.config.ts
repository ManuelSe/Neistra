import { defineConfig, devices } from "@playwright/test";
import { candidateIdentity } from "./adapter";

candidateIdentity();
const baseURL = process.env.NEISTRA_BASELINE_BASE_URL;
const outputDir = process.env.NEISTRA_BASELINE_OUTPUT;
const jsonReport = process.env.PLAYWRIGHT_JSON_OUTPUT_FILE;
if (!baseURL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL)) throw new Error("Explicit owned loopback URL required");
if (!outputDir?.startsWith("/") || !jsonReport?.startsWith("/")) throw new Error("Explicit absolute owned output/report paths required");

// Root owns the current candidate extraction, fresh services, store and closure.
export default defineConfig({
  testDir: ".", testMatch: "integrated.spec.ts", fullyParallel: false, workers: 1, retries: 0,
  timeout: 60_000, expect: { timeout: 15_000 }, outputDir,
  reporter: [["list"], ["json", { outputFile: jsonReport }]],
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure",
    launchOptions: { args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chromium", use: { ...devices["Pixel 7"] } },
  ],
});
