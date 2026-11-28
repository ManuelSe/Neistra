import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
import inherited from "./playwright.config";

// Retain the owned fresh-store configuration and three non-reused servers.
export default defineConfig({
  ...inherited,
  testDir: resolve(__dirname, "../../e2e"),
  testMatch: ["entry-filters.spec.ts", "entry-filters-zoom.spec.ts"],
});
