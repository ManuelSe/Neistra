import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:52442";
export default defineConfig({
  testDir: ".",
  testMatch: "render.spec.ts",
  timeout: 300_000,
  workers: 1,
  use: {
    baseURL,
    viewport: { width: 1080, height: 720 },
    headless: false,
    launchOptions: { args: ["--use-gl=angle", "--use-angle=gl", "--enable-precise-memory-info"] },
  },
  webServer: {
    command: "corepack pnpm --dir apps/web dev --host 127.0.0.1 --port 52442 --strictPort",
    cwd: process.cwd(),
    url: baseURL,
    reuseExistingServer: false,
  },
});
