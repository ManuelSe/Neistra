import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Disposable installations can include operator credentials and private inputs.
export default defineConfig({
  ...base,
  testDir: "./tests/installed",
  projects: base.projects?.filter(project => project.name === "chromium"),
  use: { ...base.use, trace: "off", screenshot: "off", video: "off" },
});
