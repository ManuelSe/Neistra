import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { ImportResult, Project, StructureProjection } from "../../apps/web/src/api/types";
import type * as Harness from "../../apps/web/src/test/channelAppearanceHarness";

test("keeps adjacent 1STP trace geometry and passive surfaces across native local opacity changes", async ({ page, request }, info) => {
  test.setTimeout(90_000);
  const created = await request.post("/api/v1/projects", { data: { name: `Local channel native rendering ${Date.now()}` } });
  expect(created.status()).toBe(201);
  const project = await created.json() as Project;
  const imported = await request.post(`/api/v1/projects/${project.id}/imports`, { multipart: {
    expected_revision: String(project.revision),
    files: { name: "1stp.pdb", mimeType: "chemical/x-pdb", buffer: readFileSync("tests/fixtures/complex/1stp.pdb") },
  } });
  expect(imported.status()).toBe(201);
  const entry = (await imported.json() as ImportResult).project.entries[0];
  const projected = await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/structure`);
  expect(projected.ok()).toBe(true);
  const projection = await projected.json() as StructureProjection;
  await page.goto("/selection-surface-test.html");
  const evidence = await page.evaluate(async ({ entry, projection }) => {
    const path = "/src/test/channelAppearanceHarness.ts";
    const { probeChannelAppearance } = await import(/* @vite-ignore */ path) as typeof Harness;
    const container = document.createElement("div");
    Object.assign(container.style, { position: "fixed", inset: "0" });
    document.body.appendChild(container);
    return probeChannelAppearance(container, {
      entryId: entry.id, artifactId: projection.artifact_id, label: entry.name, projection: projection.viewer,
      atomIds: entry.atom_ids, hierarchy: projection.hierarchy, normalized: projection.structure,
      settings: {
        ...entry.viewer_settings,
        representations: [{ id: "trace", style: "cartoon", color_by: "custom", custom_color: "#fa7226", opacity: 1 }],
        surface_objects: [{
          id: "fragment", name: "Passive context", visible: true,
          source: { kind: "fragment", profile: "molecular-v1", atom_ids: entry.atom_ids },
          appearance: { color_by: "custom", custom_color: "#0e6785", opacity: 0.15, mode: "solid", inherit_atom_colors: false },
        }],
      },
    });
  }, { entry, projection });
  await info.attach("native-local-channel-evidence", { body: JSON.stringify(evidence), contentType: "application/json" });
  expect(evidence.adjacentResidueId).not.toBe(evidence.residueId);
  expect(evidence.sameOpacityTopology).toBe(true);
  expect(evidence.sameColorTopology).toBe(true);
  expect(evidence.retainedSurface).toBe(true);
  expect(evidence.beforePick).toContain(evidence.atomId);
  expect(evidence.stages.map(stage => stage.target.includes(evidence.atomId))).toEqual([true, true, false, false]);
  expect(evidence.stages.every(stage => stage.control.includes(evidence.controlAtomId))).toBe(true);
  expect(evidence.smallPixels[0].slice(0, 3)).not.toEqual(evidence.opaquePixels[0].slice(0, 3));
  expect(evidence.smallPixels[1]).toEqual(evidence.opaquePixels[1]);
  expect(evidence.localColorPixels[0].slice(0, 3)).not.toEqual(evidence.opaquePixels[0].slice(0, 3));
  expect(evidence.localColorPixels[1]).toEqual(evidence.opaquePixels[1]);
  expect(evidence.foregroundPixels[0].slice(0, 3)).not.toEqual(evidence.opaquePixels[0].slice(0, 3));
  expect(evidence.foregroundPick).toEqual(evidence.beforePick);
  expect(evidence.afterCamera).toEqual(evidence.beforeCamera);
});
