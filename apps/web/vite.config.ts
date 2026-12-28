import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { themeInitializationScript, themeStyles } from "./src/theme";

const apiTarget = process.env.VITE_API_TARGET ?? "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react(), {
    name: "neistra-theme",
    transformIndexHtml: {
      order: "pre",
      handler: () => [
        { tag: "style", attrs: { id: "workspace-theme" }, children: themeStyles(), injectTo: "head" },
        { tag: "script", children: themeInitializationScript(), injectTo: "head" },
      ],
    },
  }],
  server: {
    port: 5173,
    // The development data directory may be inside the workspace. Retain
    // Vite's default exclusions and keep installation grants out of /@fs/.
    fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/trajectories/**", "**/host-pipelines/**", "**/compute-profiles/**", "**/host-uploads/**", "**/host-runs/**", "**/host-results/**", "**/.neistra-runtime-*/**", "**/host-workspaces/**", "**/scientific-environments/**"] },
    proxy: {
      "/api/v1/settings/trajectories": { target: apiTarget, changeOrigin: false },
      "/api/v1/environments": { target: apiTarget, changeOrigin: false },
      "/api/v1/compute": { target: apiTarget, changeOrigin: false },
      "/api": apiTarget,
      "/ws": {
        target: apiTarget,
        ws: true,
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts",
    css: true,
  },
});
