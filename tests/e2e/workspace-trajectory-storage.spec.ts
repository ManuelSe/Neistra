import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import type { Project } from "../../apps/web/src/api/types";
import { recording } from "./trajectory/recording";

// Keep this isolated worker last in the serial inventory. Never trace operator credentials.
test.use({ trace: "off" });
test("configures storage in place, browses a nested recording and preserves the staged draft", async ({ page, request, baseURL }, info) => {
  const root = info.outputPath("simulation");
  const files = recording(root);
  const name = "Trajectory storage " + Date.now();
  const project = await (await request.post("/api/v1/projects", { data: { name } })).json() as Project;
  const settingsUrl = "/api/v1/settings/trajectories";
  const readSettings = async () => (await request.get(settingsUrl)).json() as Promise<{
    revision: string; folders: { id: string }[]; topology: string; segments: string; infer: boolean;
  }>;
  const initial = await readSettings();
  const key = resolve(process.env.NEISTRA_E2E_DATA_DIR ?? process.env.MOLWEAVE_E2E_DATA_DIR ?? ".neistra-e2e",
    "trajectories", "settings.key");
  const proof = readFileSync(key, "utf8");
  expect((await request.get("/@fs/" + key)).status()).toBe(403);
  const uploads: string[] = [];
  page.on("request", request => {
    if (/\/(copy|link)\//.test(request.url())) uploads.push(request.url().split("/").at(-1)!.split("?")[0]);
  });
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Projects" }).click();
    await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp(name) }).click();
    await page.getByRole("button", { name: "Import structures" }).first().click();
    await page.getByRole("dialog", { name: "Import structures" }).getByRole("button", { name: "Import trajectory" }).click();
    const pairing = page.getByRole("dialog", { name: "Import trajectory", exact: true });
    await pairing.getByLabel("Topology file").setInputFiles(files.topology);
    await expect(pairing).toContainText("Uploads are copied");
    await expect(pairing.getByLabel("Topology storage")).toHaveCount(0);
    const configure = pairing.getByRole("button", { name: "Configure storage" });
    await configure.press("Enter");
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await settings.getByLabel("Absolute folder path").fill(root);
    await settings.getByLabel("Local settings key").fill(proof);
    await settings.getByRole("button", { name: "Save settings" }).click();
    await expect(settings).toBeHidden();
    await expect(configure).toBeFocused();
    await expect(pairing).toContainText("pair.pdb");
    await pairing.getByRole("button", { name: "Browse trajectory" }).click();
    const browse = page.getByRole("dialog", { name: "Browse trajectory" });
    await browse.getByRole("button", { name: "Open first" }).click();
    await browse.getByRole("button", { name: "Choose frames.xtc" }).press("Enter");
    await expect(pairing.getByLabel("Trajectory storage")).toHaveValue("link");
    await pairing.getByRole("button", { name: "Validate" }).click();
    const publish = pairing.getByRole("button", { name: "Import trajectory", exact: true });
    await expect(publish).toBeEnabled();
    await configure.click();
    await expect(settings.getByLabel("Absolute folder path")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(configure).toBeFocused();
    await publish.click();
    await expect(pairing).toBeHidden();
    expect(uploads).toEqual(["topology", "segment"]);
    const current = await (await request.get("/api/v1/projects/" + project.id)).json() as Project;
    expect(current.entries[0].trajectory?.topology.mode).toBe("copy");
    expect(current.entries[0].trajectory?.segments[0].mode).toBe("link");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(settings.getByRole("button", { name: "Remove simulation" })).toBeVisible();
    await settings.getByRole("button", { name: "Cancel" }).click();
  } finally {
    const current = await readSettings();
    if (current.revision !== initial.revision) {
      const response = await request.put(settingsUrl, { headers: { Origin: baseURL! }, data: {
        revision: current.revision, keep: initial.folders.map(folder => folder.id), add: [], proof,
        topology: initial.topology, segments: initial.segments, infer: initial.infer,
      } });
      expect(response.status()).toBe(200);
    }
  }
});
