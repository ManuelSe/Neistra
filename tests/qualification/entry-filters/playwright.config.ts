import { defineConfig } from "@playwright/test";
import { isAbsolute, resolve } from "node:path";
import inherited from "../../../playwright.config";

// This explicit family runs in fresh, separately retained stores. The gate
// launcher owns freshness, exact workload/runner selection, port closure and
// raw-store retention; importing configuration does not certify those facts.
const repositoryRoot = resolve(__dirname, "../../..");
const dataDirectory = process.env.NEISTRA_E2E_DATA_DIR;
if (!dataDirectory || !isAbsolute(dataDirectory)) {
  throw new Error("Entry-filter qualification requires an explicit absolute NEISTRA_E2E_DATA_DIR.");
}
for (const name of ["DATABASE_URL", "NEISTRA_DATABASE_URL", "MOLWEAVE_DATABASE_URL"]) {
  if (process.env[name] !== undefined) {
    throw new Error(`Clear ${name} before isolated entry-filter qualification.`);
  }
}

const servers = Array.isArray(inherited.webServer)
  ? inherited.webServer : inherited.webServer ? [inherited.webServer] : [];
if (servers.length !== 3) {
  throw new Error("Entry-filter qualification requires the inherited API, ordinary worker and web server.");
}

export default defineConfig({
  ...inherited,
  testDir: __dirname,
  testMatch: "*.spec.ts",
  fullyParallel: false,
  workers: 1,
  webServer: servers.map(server => ({
    ...server,
    // Playwright otherwise resolves omitted cwd from this nested config.
    cwd: repositoryRoot,
    reuseExistingServer: false,
  })),
});
