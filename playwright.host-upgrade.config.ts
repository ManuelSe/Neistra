import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

const uvicorn = " .venv/bin/uvicorn ";
if (!process.env.NEISTRA_UPGRADE_TEST ||
    process.env.NEISTRA_UPGRADE_TEST !== process.env.NEISTRA_ENVIRONMENT_POLICY ||
    !Array.isArray(base.webServer) ||
    base.webServer.filter(server => server.command.includes(uvicorn)).length !== 1) {
  throw new Error("Use tests.support.run_host_upgrade with the standard local API server.");
}

export default defineConfig({
  ...base,
  use: { ...base.use, trace: "off", screenshot: "off", video: "off" },
  webServer: base.webServer.map(server => ({
    ...server,
    reuseExistingServer: false,
    // Replace the shell with the API after migration so its PID stays the same.
    command: server.command.includes(uvicorn)
      ? 'echo $$ >> "$NEISTRA_UPGRADE_TEST/api.pid" && ' +
        server.command.replace(uvicorn, " exec" + uvicorn)
      : server.command,
  })),
});
