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

const staging = process.env.NEISTRA_ENTRY_FILTER_WORKER_STAGING;
if (staging !== undefined && (staging !== "first-bulk-turn-v1"
  || !process.env.NEISTRA_PROPERTY_WORKER_TRACE || process.env.NEISTRA_ENTRY_FILTER_CACHE_TRACE !== undefined
  || !/^[a-f0-9]{40}$/.test(process.env.NEISTRA_ENTRY_FILTER_CANDIDATE ?? ""))) {
  throw new Error("Controlled staging requires the explicit traced mode and frozen candidate");
}
// Pure configuration transformation: --list/import creates no staging files,
// imports no staging helper and launches no extra process.
const controlledServers = staging === undefined ? servers : servers.map((server, index) => {
  if (index !== 1) return server;
  const expected = `tests.support.ligand_property_performance_qualification worker --trace ${process.env.NEISTRA_PROPERTY_WORKER_TRACE}`;
  if (!server.command.endsWith(expected)) throw new Error("Controlled worker command differs from the inherited trace entry point");
  return { ...server, command: `${server.command} --staging first-bulk-turn-v1` };
});

export default defineConfig({
  ...inherited,
  testDir: __dirname,
  testMatch: "*.spec.ts",
  fullyParallel: false,
  workers: 1,
  webServer: controlledServers.map(server => ({
    ...server,
    // Playwright otherwise resolves omitted cwd from this nested config.
    cwd: repositoryRoot,
    reuseExistingServer: false,
  })),
});
