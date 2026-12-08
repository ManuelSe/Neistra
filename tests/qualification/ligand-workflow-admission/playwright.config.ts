import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.NEISTRA_BASELINE_BASE_URL;
const outputDir = process.env.NEISTRA_BASELINE_OUTPUT;
const report = process.env.PLAYWRIGHT_JSON_OUTPUT_FILE;
const bound = process.env.NEISTRA_ADMISSION_BOUND;
if (!baseURL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL)) throw new Error("Explicit owned loopback URL required");
if (!outputDir?.startsWith("/") || !report?.startsWith("/")) throw new Error("Explicit absolute output/report paths required");
if (bound !== "1" && bound !== "4") throw new Error("NEISTRA_ADMISSION_BOUND must be1 or4");

// Coordinator runs bound1 before bound4; this config neither starts nor reuses services.
export default defineConfig({
  testDir: ".", testMatch: "admission.spec.ts", workers: 1, fullyParallel: false, retries: 0,
  timeout: 900_000, expect: { timeout: 15_000 }, outputDir,
  metadata: { admissionBound: Number(bound), preregisteredArmOrder: [1, 4], qualificationOnly: true },
  reporter: [["list"], ["json", { outputFile: report }]],
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure",
    launchOptions: { args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chromium", use: { ...devices["Pixel 7"] } },
  ],
});
