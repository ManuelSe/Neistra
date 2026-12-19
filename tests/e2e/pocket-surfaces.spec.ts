import { performanceBudget } from "./support/performance";
import AxeBuilder from "@axe-core/playwright";
import { browserRssKiB } from "./support/process-memory";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { PluginUIContext } from "../../apps/web/node_modules/molstar/lib/mol-plugin-ui/context";
import type { Vec2 } from "../../apps/web/node_modules/molstar/lib/mol-math/linear-algebra";
import type { AtomReference, Project, StructureProjection } from "../../apps/web/src/api/types";

declare global { interface Window { pocketPicks: AtomReference[] } }
let memoryTimer: ReturnType<typeof setInterval> | undefined;
test.afterEach(() => clearInterval(memoryTimer));

for (const file of ["complex/1stp.pdb", "hydrogens/polar_hydrogens_protein.pdb", "surfaces/1aon.cif"]) {
  test(`qualifies native full-protein pocket geometry and independent display for ${file}`, async ({ page, request }, info) => {
    test.setTimeout(240_000);
    const initial: Project = await (await request.post("/api/v1/projects", { data: { name: `Pocket ${file}` } })).json();
    const imported = await request.post(`/api/v1/projects/${initial.id}/imports`, { timeout: 120_000, multipart: {
      expected_revision: "0", files: { name: file.split("/").at(-1)!, mimeType: "chemical/x-pdb", buffer: readFileSync(`tests/fixtures/${file}`) },
    } });
    expect(imported.status()).toBe(201);
    const project: Project = (await imported.json()).project, entry = project.entries[0];
    const projection: StructureProjection = await (await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/structure`, { timeout: 120_000 })).json();
    await page.goto("/selection-surface-test.html");
    const baselineRssKiB = browserRssKiB(); let peakRssKiB = baselineRssKiB;
    memoryTimer = setInterval(() => { peakRssKiB = Math.max(peakRssKiB, browserRssKiB()); }, 100);
    const result = await page.evaluate(async ({ entry, projection, large }) => {
      const harnessPath = "/src/test/selectionSurfaceHarness.ts", geometryPath = "/src/viewer/surface/geometry.ts", componentPath = "/src/selection/components.ts";
      const { mountProductionSurfaceHarness, fixtureSurface } = await import(/* @vite-ignore */ harnessPath);
      const { computeSurface } = await import(/* @vite-ignore */ geometryPath);
      const { componentAtomIds } = await import(/* @vite-ignore */ componentPath);
      const proteinIds = [...new Set(projection.hierarchy.components.filter((c) => c.category === "protein")
        .flatMap((c) => componentAtomIds(projection.structure, c)))].sort((a, b) => a - b) as number[];
      const proteinSet = new Set(proteinIds);
      const seed = projection.structure.atoms.find((atom) => proteinSet.has(atom.id))!;
      const container = document.createElement("div"); Object.assign(container.style, { position: "fixed", inset: "0" }); document.body.appendChild(container);
      const settings = structuredClone(entry.viewer_settings); settings.representations = [];
      settings.components.hydrogens = false; settings.selection_hidden_atoms = entry.atom_ids;
      const h = await mountProductionSurfaceHarness(container, { entryId: entry.id, label: entry.name, projection: projection.viewer,
        atomIds: entry.atom_ids, normalized: projection.structure, hierarchy: projection.hierarchy, settings }, 125_000);
      const tasks: number[] = [], observer = new PerformanceObserver((list) => list.getEntries().forEach((task) => tasks.push(task.duration)));
      observer.observe({ type: "longtask", buffered: false });
      h.source.settings.surface_objects.push(fixtureSurface({ kind: "pocket", profile: "pocket-v1", radius: 5, seed_atom_references: [{ structure_id: entry.id, atom_id: seed.id }] }));
      h.source.pockets = { pocket: { radius: 5, seeds: [{ reference: { structure_id: entry.id, atom_id: seed.id }, coordinates: seed.coordinates }], dependencyKey: "initial" } };
      const start = performance.now(); await h.sync([h.source]); const readyMs = performance.now() - start;
      await new Promise((resolve) => setTimeout(resolve, 100)); observer.disconnect();
      const patch = h.geometry(entry.id, "pocket");
      if (!patch) throw new Error(JSON.stringify(h.inspect()));
      const original = patch, proteinInput = h.input(entry.id, "pocket");
      // Reference calculation is separate from measured production worker response.
      const full = await computeSurface(proteinInput);
      const triangleKey = (g: typeof full, t: number) => [...g.indices.subarray(t * 3, t * 3 + 3)]
        .flatMap((i) => [...g.vertices.subarray(i * 3, i * 3 + 3), ...g.normals.subarray(i * 3, i * 3 + 3), g.atomIds[g.groups[i]]]).join(",");
      const expected = new Set<string>();
      for (let t = 0; t < full.indices.length / 3; t++) {
        const ids = [...full.indices.subarray(t * 3, t * 3 + 3)];
        const center = [0, 1, 2].map((axis) => ids.reduce((sum, i) => sum + full.vertices[i * 3 + axis], 0) / 3);
        if (Math.hypot(...center.map((value, axis) => value - seed.coordinates[axis])) <= 5) expected.add(triangleKey(full, t));
      }
      const exactReference = patch.indices.length / 3 === expected.size && Array.from({ length: patch.indices.length / 3 }, (_, t) => expected.has(triangleKey(patch, t))).every(Boolean);
      h.source.settings.components.hydrogens = true; h.source.settings.selection_hidden_atoms = [];
      await h.sync([h.source]); const detailIndependent = h.geometry(entry.id, "pocket") === original;
      const camera = h.engine.getCamera();
      await h.engine.setIsolation([{ structure_id: entry.id, atom_id: seed.id }]); await h.wait();
      const isolationIndependent = h.geometry(entry.id, "pocket") === original;
      await h.engine.setIsolation(null); await h.wait();
      const cameraStable = JSON.stringify(h.engine.getCamera()) === JSON.stringify(camera);
      h.source.settings.components.protein = false; await h.sync([h.source]);
      const hidden = h.inspect().statuses.find((s) => s.channel === "pocket")?.state;
      h.source.settings.components.protein = true; await h.sync([h.source]);
      const reshown = h.inspect().statuses.find((s) => s.channel === "pocket")?.state;
      // For small fixtures exercise coexistence and an explained empty patch.
      let coexistence = true, empty = "not exercised", cancelled = "not exercised", cancellationMs = 0, retried = "not exercised";
      if (!large) {
        h.source.settings.surface_objects = [...h.source.settings.surface_objects.filter(s => s.source.kind !== "fragment"), fixtureSurface({ kind: "fragment", profile: "molecular-v1", atom_ids: [seed.id] })];
        await h.sync([h.source]); coexistence = h.inspect().meshes.length === 2;
        const fragment = h.geometry(entry.id);
        h.source.pockets!.pocket = { ...h.source.pockets!.pocket, dependencyKey: "cancel" };
        await h.engine.syncStructures([h.source]);
        const cancelledAt = performance.now(); h.engine.cancelSurface(entry.id, "pocket"); await h.wait();
        cancellationMs = performance.now() - cancelledAt;
        cancelled = h.inspect().statuses.find((s) => s.channel === "pocket")!.state;
        coexistence &&= h.geometry(entry.id) === fragment && h.inspect().statuses.find((s) => s.channel === "fragment")?.state === "ready";
        h.engine.retrySurface(entry.id, "pocket"); await h.wait();
        retried = h.inspect().statuses.find((s) => s.channel === "pocket")!.state;
        h.source.pockets!.pocket = { ...h.source.pockets!.pocket, dependencyKey: "distant", seeds: [{ reference: { structure_id: entry.id, atom_id: seed.id }, coordinates: [1000, 1000, 1000] }] };
        await h.sync([h.source]); empty = h.inspect().statuses.find((s) => s.channel === "pocket")!.state;
        h.source.settings.surface_objects = h.source.settings.surface_objects.filter(s => s.source.kind !== "fragment");
        h.source.pockets!.pocket = { ...h.source.pockets!.pocket, dependencyKey: "restored", seeds: [{ reference: { structure_id: entry.id, atom_id: seed.id }, coordinates: seed.coordinates }] };
        await h.sync([h.source]);
      }
      const uncolored = h.geometry(entry.id, "pocket");
      h.source.settings.selection_colors = [{ color: "#ff00ff", atom_ids: projection.structure.atoms.filter((atom) => atom.element === "C").map((atom) => atom.id) }];
      await h.sync([h.source]); const colorIndependent = h.geometry(entry.id, "pocket") === uncolored;
      h.engine.focusAtoms([{ structure_id: entry.id, atom_id: seed.id }]);
      window.productionSurface = h; window.pocketPicks = [];
      h.engine.subscribeSelection((event) => window.pocketPicks.push(...event.atoms));
      return { readyMs, longestTaskMs: Math.max(0, ...tasks), evidence: patch.evidence, exactReference,
        proteinIds, contextIds: [...patch.atomIds], proteinHydrogens: projection.structure.atoms.filter((a) => proteinSet.has(a.id) && a.element === "H").length,
        detailIndependent, isolationIndependent, colorIndependent, cameraStable, hidden, reshown, coexistence, empty, cancelled, cancellationMs, retried, fullMeshBytes: full.evidence.meshBytes,
        workers: { ...h.workers }, seedId: seed.id };
    }, { entry, projection, large: file.includes("1aon") });
    performanceBudget(result.readyMs, file.includes("1stp") ? 10_000 : 120_000, "result.readyMs"); performanceBudget(result.longestTaskMs, 750, "result.longestTaskMs");
    expect(result.exactReference).toBe(true); expect(result.contextIds).toEqual(result.proteinIds);
    expect(result.evidence.keptTriangles).toBeGreaterThan(0);
    expect(result.evidence.keptTriangles).toBeLessThan(result.evidence.sourceTriangles!);
    expect(result.evidence.meshBytes).toBeLessThanOrEqual(512 * 1024 ** 2);
    expect(result.evidence.workingBoundBytes).toBeLessThanOrEqual(2 * 1024 ** 3);
    expect(result.colorIndependent).toBe(true); expect(result.detailIndependent).toBe(true); expect(result.isolationIndependent).toBe(true); expect(result.cameraStable).toBe(true);
    expect(result.hidden).toBe("hidden"); expect(result.reshown).toBe("ready"); expect(result.coexistence).toBe(true);
    expect(result.workers.maximum).toBe(1);
    if (!file.includes("1aon")) {
      expect(result.empty).toBe("empty"); expect(result.cancelled).toBe("cancelled");
      performanceBudget(result.cancellationMs, 500, "result.cancellationMs"); expect(result.retried).toBe("ready");
    }
    if (file.includes("hydrogens")) expect(result.proteinHydrogens).toBeGreaterThan(0);
    const canvas = page.locator("canvas").first(), box = (await canvas.boundingBox())!;
    await expect.poll(() => canvas.evaluate((canvas: HTMLCanvasElement) => {
      const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl"); if (!gl) return 0;
      gl.finish(); const pixels = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let colored = 0;
      for (let i = 0; i < pixels.length; i += 4) if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) - Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 50) colored++;
      return colored;
    })).toBeGreaterThan(30);
    // A radius patch may be far from a fixed canvas grid. Locate interior rendered
    // pixels, then use genuine mouse clicks and native picking (no synthetic loci).
    const candidates = await canvas.evaluate((canvas: HTMLCanvasElement) => {
      const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl"); if (!gl) return [];
      gl.finish(); const pixels = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const colored = (x: number, y: number) => {
        const i = (y * canvas.width + x) * 4;
        return Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) - Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 40;
      };
      const points: { x: number; y: number; distance: number }[] = [];
      for (let y = 8; y < canvas.height - 8; y += 8) for (let x = 8; x < canvas.width - 8; x += 8) {
        if ([[0, 0], [-4, -4], [4, 4], [-4, 4], [4, -4]].every(([dx, dy]) => colored(x + dx, y + dy))) {
          points.push({ x: x / canvas.width, y: 1 - y / canvas.height,
            distance: Math.hypot(x / canvas.width - 0.5, y / canvas.height - 0.5) });
        }
      }
      return points.sort((a, b) => a.distance - b.distance).slice(0, 8);
    });
    expect(candidates.length).toBeGreaterThan(0);
    const target = candidates[0];
    const native = await page.evaluate(({ x, y }) => {
      const engine = window.productionSurface.engine as unknown as { plugin: PluginUIContext };
      const canvas = engine.plugin.canvas3d!, element = canvas.webgl.gl.canvas as HTMLCanvasElement;
      const rect = element.getBoundingClientRect();
      const hit = canvas.identify(new Float32Array([x * rect.width, y * rect.height]) as unknown as Vec2);
      const visuals = [...engine.plugin.state.data.cells.values()].flatMap(cell => {
        if (!cell.transform.tags?.some(tag => tag.startsWith("neistra-representation-surface-"))) return [];
        const data = cell.obj?.data as { repr?: { state: { pickable: boolean; markerActions: number }; renderObjects: { values: { tMarker: { ref: { value: { array: Uint8Array } } } } }[] } } | undefined;
        return data?.repr ? [{ ...data.repr.state, marked: data.repr.renderObjects.some(object => Array.from(object.values.tMarker.ref.value.array).some(value => value !== 0)) }] : [];
      });
      return { kind: canvas.getLoci(hit?.id).loci.kind, visuals };
    }, target);
    expect(native.kind).toBe("empty-loci");
    expect(native.visuals.length).toBeGreaterThan(0);
    expect(native.visuals.every(visual => !visual.pickable && visual.markerActions === 0 && !visual.marked)).toBe(true);
    // The only rendered geometry is a pocket shell: it cannot become an atom
    // target through the viewport, even with an additive selection modifier.
    await page.keyboard.down("Shift");
    await page.mouse.click(box.x + box.width * target.x, box.y + box.height * target.y);
    await page.keyboard.up("Shift");
    expect(await page.evaluate(() => window.pocketPicks)).toEqual([]);
    await page.screenshot({ path: info.outputPath("pocket-native.png") });
    await page.evaluate(() => window.productionSurface.dispose());
    writeFileSync(info.outputPath("pocket-native.json"), JSON.stringify({ ...result, baselineRssKiB, peakRssKiB, memoryMeasurement: "Linux summed descendant RSS; includes reference calculation and display lifecycle, shared pages may be counted repeatedly" }, null, 2));
  });
}

test("invalidates native pockets for hidden seed and receptor preview, cancel and commit", async ({ page, request }, info) => {
  test.setTimeout(90_000);
  const initial: Project = await (await request.post("/api/v1/projects", { data: { name: "Pocket dependencies" } })).json();
  const imported = await request.post(`/api/v1/projects/${initial.id}/imports`, { multipart: {
    expected_revision: "0", files: { name: "protein_editing.pdb", mimeType: "chemical/x-pdb", buffer: readFileSync("tests/fixtures/formats/protein_editing.pdb") },
  } });
  const project: Project = (await imported.json()).project, entry = project.entries[0];
  const projection: StructureProjection = await (await request.get(`/api/v1/projects/${project.id}/entries/${entry.id}/structure`)).json();
  await page.goto("/selection-surface-test.html");
  const result = await page.evaluate(async ({ entry, projection }) => {
    const path = "/src/test/selectionSurfaceHarness.ts";
    const { mountProductionSurfaceHarness, fixtureSurface } = await import(/* @vite-ignore */ path);
    const container = document.createElement("div"); Object.assign(container.style, { position: "fixed", inset: "0" }); document.body.appendChild(container);
    const point = projection.structure.atoms[0].coordinates;
    const source = { entryId: entry.id, label: entry.name, projection: projection.viewer, atomIds: entry.atom_ids,
      normalized: projection.structure, hierarchy: projection.hierarchy, settings: structuredClone(entry.viewer_settings),
      pockets: { pocket: { radius: 5, dependencyKey: "hidden-seed", seeds: [{ reference: { structure_id: "hidden-seed", atom_id: 1 }, coordinates: point }] } } };
    source.settings.surface_objects.push(fixtureSurface({ kind: "pocket", profile: "pocket-v1", radius: 5, seed_atom_references: [{ structure_id: "hidden-seed", atom_id: 1 }] }));
    source.settings.surface_objects = [...source.settings.surface_objects.filter(s => s.source.kind !== "fragment"), fixtureSurface({ kind: "fragment", profile: "molecular-v1", atom_ids: [1, 2] })];
    // Keep the seed included as a separate copy with its representation hidden.
    // Excluded seeds suspend the pocket, as covered by the reload workflow below.
    const hiddenSeed = { ...structuredClone(source), entryId: "hidden-seed", pockets: {} };
    hiddenSeed.settings.surface_objects = [];
    hiddenSeed.settings.representations = [];
    hiddenSeed.settings.selection_hidden_atoms = entry.atom_ids;
    const h = await mountProductionSurfaceHarness(container, hiddenSeed);
    await h.sync([source, hiddenSeed]);
    if (h.engine.getRenderedAtomReferences().some((atom: AtomReference) => atom.structure_id === hiddenSeed.entryId)) {
      throw new Error("Seed representation must remain hidden");
    }
    const original = h.geometry(entry.id, "pocket")!, fragment = h.geometry(entry.id)!;
    const originalVertices = [...original.vertices], camera = h.engine.getCamera();
    h.engine.setSelection([{ structure_id: entry.id, atom_id: 1 }]);
    const patch = { entry_id: "hidden-seed", artifact_id: "moved", atom_ids: [1], coordinates: [[1000, 1000, 1000] as [number, number, number]] };
    await h.engine.applyCoordinatePatch(patch, "preview"); await h.wait();
    const preview = h.inspect();
    if (preview.meshes.includes(`pocket:${entry.id}`)) throw new Error("Obsolete hidden-seed pocket remained visible");
    if (h.geometry(entry.id) !== fragment) throw new Error("Hidden seed preview invalidated fragment");
    await h.engine.clearCoordinatePreview("hidden-seed"); await h.wait();
    const restored = [...h.geometry(entry.id, "pocket")!.vertices];
    await h.engine.applyCoordinatePatch(patch, "commit"); await h.wait();
    const empty = h.inspect().statuses.find((s) => s.channel === "pocket")?.state;
    await h.engine.applyCoordinatePatch({ ...patch, artifact_id: "restored", coordinates: [point] }, "commit"); await h.wait();
    const hiddenCommitRestored = [...h.geometry(entry.id, "pocket")!.vertices];
    const receptorPatch = { entry_id: entry.id, artifact_id: "receptor-moved", atom_ids: entry.atom_ids,
      coordinates: projection.structure.atoms.map((atom) => atom.coordinates.map((c) => c + 1000) as [number, number, number]) };
    await h.engine.applyCoordinatePatch(receptorPatch, "preview"); await h.wait();
    const receptorPreview = h.inspect();
    await h.engine.clearCoordinatePreview(entry.id); await h.wait();
    const receptorRestored = [...h.geometry(entry.id, "pocket")!.vertices];
    await h.engine.applyCoordinatePatch(receptorPatch, "commit"); await h.wait();
    const receptorEmpty = h.inspect().statuses.find((s) => s.channel === "pocket")?.state;
    const beforeRepeatedCommit = h.geometry(entry.id, "pocket"), fragmentBeforeRepeat = h.geometry(entry.id);
    await h.engine.applyCoordinatePatch(receptorPatch, "commit"); await h.wait();
    if (h.geometry(entry.id, "pocket") !== beforeRepeatedCommit || h.geometry(entry.id) !== fragmentBeforeRepeat) {
      throw new Error("An already-applied coordinate commit invalidated geometry again");
    }
    const final = h.inspect(), selection = h.details().selection;
    h.dispose();
    return { originalVertices, restored, hiddenCommitRestored, receptorRestored, empty, receptorEmpty,
      previewMeshes: preview.meshes, receptorPreviewMeshes: receptorPreview.meshes, camera, finalCamera: final.camera,
      workers: final.workers, selection };
  }, { entry, projection });
  expect(result.originalVertices.length).toBeGreaterThan(0);
  expect(result.restored).toEqual(result.originalVertices);
  expect(result.hiddenCommitRestored).toEqual(result.originalVertices);
  expect(result.receptorRestored).toEqual(result.originalVertices);
  expect(result.empty).toBe("empty"); expect(result.receptorEmpty).toBe("empty");
  expect(result.receptorPreviewMeshes).toEqual([]);
  expect(result.finalCamera).toEqual(result.camera);
  expect(result.selection).toEqual([{ structure_id: entry.id, atom_id: 1 }]);
  expect(result.workers.maximum).toBe(1);
  writeFileSync(info.outputPath("pocket-coordinate-dependencies.json"), JSON.stringify(result, null, 2));
});

test("suspends a saved pocket across reload and restores it only after seed inclusion", async ({ page, request, isMobile }, info) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const state = window as unknown as { pocketCreationInput: unknown[] };
    state.pocketCreationInput = [];
    for (const type of ["click", "keydown", "keyup", "pointerdown", "pointerup"]) document.addEventListener(type, event => {
      const target = event.target instanceof Element ? event.target.closest("button, input") : null;
      if (!target) return;
      state.pocketCreationInput.push({ type, label: target.getAttribute("aria-label") ?? target.textContent,
        key: event instanceof KeyboardEvent ? event.key : undefined,
        detail: event instanceof MouseEvent ? event.detail : undefined,
        pressed: target.getAttribute("aria-pressed"),
        active: Array.from(document.querySelectorAll('.surface-object[data-active="true"]')).map(node => node.getAttribute("data-surface-key")) });
    }, true);
  });
  let project: Project = await (await request.post("/api/v1/projects", { data: { name: `Pocket workflow ${Date.now()}` } })).json();
  for (const name of ["protein_editing.pdb", "ethanol.mol"]) {
    const imported = await request.post(`/api/v1/projects/${project.id}/imports`, { multipart: {
      expected_revision: String(project.revision), files: { name, mimeType: "application/octet-stream", buffer: readFileSync(`tests/fixtures/formats/${name}`) },
    } });
    expect(imported.status()).toBe(201); project = (await imported.json()).project;
  }
  const receptor = project.entries.find((e) => e.source_format === "pdb")!, seed = project.entries.find((e) => e.source_format === "mol")!;
  project = await (await request.post(`/api/v1/projects/${project.id}/entries/${seed.id}/visibility`, { data: { expected_revision: project.revision, value: false } })).json();
  await page.goto("/");
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp(`^${project.name}`) }).click();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded", { timeout: 30_000 });
  for (const notice of await page.getByRole("button", { name: "Dismiss message" }).all()) await notice.click();
  if (isMobile) await page.getByRole("button", { name: "Project browser", exact: true }).click();
  await page.locator(`.entry-row[data-entry-id="${receptor.id}"] .entry-select`).click();
  if (isMobile) await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Style selection", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "Style selection" });
  await palette.getByRole("button", { name: "Create surface", exact: true }).click();
  const manager = page.getByRole("dialog", { name: "Surfaces", exact: true });
  const submitPocket = async () => {
    // The selection check determines the pocket mode before submission is enabled.
    const submit = manager.getByRole("button", { name: "Create pocket", exact: true });
    await expect(submit).toBeEnabled();
    await submit.focus();
    await expect(submit).toBeFocused();
    await page.keyboard.press("Enter");
  };
  const openPocket = async () => {
    await manager.getByRole("button", { name: "Around selection", exact: true }).click();
    await expect(manager.getByRole("combobox", { name: "Surface receptor" })).toHaveValue(receptor.id);
    await expect(manager.getByText("22 captured seeds", { exact: true })).toBeVisible();
  };
  await openPocket();
  const form = manager.locator(".surface-create-form");
  for (const button of await form.getByRole("button").all()) {
    const box = await button.boundingBox(); expect(box!.height).toBeGreaterThanOrEqual(44); expect(box!.width).toBeGreaterThanOrEqual(44);
  }
  await manager.getByRole("spinbutton", { name: "Surface creation radius" }).fill("5.5");
  await submitPocket();
  await expect(manager.getByText("1 surface created.", { exact: true })).toBeVisible();
  await expect.poll(async () => (await (await request.get(`/api/v1/projects/${project.id}`)).json()).entries.find((e: { id: string }) => e.id === receptor.id).viewer_settings.surface_objects.length).toBeGreaterThan(0);
  let reads = 0;
  page.on("request", (r) => { if (r.method() === "GET" && /\/entries\/[^/]+\/structure$/.test(new URL(r.url()).pathname)) reads++; });
  project = await (await request.get(`/api/v1/projects/${project.id}`)).json();
  const savedObject = project.entries.find(e => e.id === receptor.id)!.viewer_settings.surface_objects[0];
  const saved = savedObject.source;
  if (saved.kind !== "pocket") throw new Error("Expected pocket");
  expect(saved.radius).toBe(5.5); expect(saved.seed_atom_references).toHaveLength(22);
  // Explicit repeated creation remains distinct and uses cached projections.
  await manager.getByRole("button", { name: "Create surface", exact: true }).click();
  await openPocket();
  await manager.getByRole("spinbutton", { name: "Surface creation radius" }).fill("5.5");
  await submitPocket();
  await expect(manager.locator(".surface-object")).toHaveCount(2);
  // The project cache publishes rows before the creation workflow finishes its
  // focus/details handoff. Inspect the completed panel, not a transient form.
  await expect(manager.locator(".surface-create-form")).toHaveCount(0);
  try { await expect(manager.locator('.surface-object[data-active="true"]')).toHaveCount(1); }
  finally {
    writeFileSync(info.outputPath("pocket-creation-input.json"), JSON.stringify(await page.evaluate(() => (window as unknown as { pocketCreationInput: unknown[] }).pocketCreationInput), null, 2));
  }
  await expect(manager.getByLabel("Surface color scheme")).toHaveAttribute("aria-disabled", "false");
  // The temporary Cancel calculation button disappears when the mesh is
  // ready. Enumerate touch targets only once both pockets have settled.
  await expect(manager.locator('.surface-object-status[data-state="ready"]')).toHaveCount(2);
  expect((await (await request.get(`/api/v1/projects/${project.id}`)).json()).revision).toBe(project.revision + 1);
  for (const theme of ["light", "dark"]) {
    const switcher = page.getByRole("button", { name: `Use ${theme} theme` });
    if (await switcher.count()) await switcher.click();
    const bounds = await manager.boundingBox(), viewport = page.viewportSize()!;
    expect(bounds!.x).toBeGreaterThanOrEqual(0); expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width);
    if (isMobile) for (const button of await manager.getByRole("button").all()) {
      await button.scrollIntoViewIfNeeded();
      const box = await button.boundingBox(); expect(box!.height).toBeGreaterThanOrEqual(44); expect(box!.width).toBeGreaterThanOrEqual(44);
    }
    const axe = await new AxeBuilder({ page }).include(".surface-manager").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(axe.violations).toEqual([]);
    await page.screenshot({ path: info.outputPath(`${theme}-pocket-workflow.png`) });
  }
  await manager.getByRole("button", { name: "Close surfaces" }).click();
  await expect(page.getByRole("button", { name: "Style selection", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await palette.getByRole("button", { name: "Apply blue color" }).click();
  await expect(palette.getByRole("status")).toContainText("Selection color applied");
  expect(reads).toBe(0);
  // A direct capture against an excluded entry must fail. Persist while included,
  // then exclude the seed again to exercise suspension during project restoration.
  project = await (await request.get(`/api/v1/projects/${project.id}`)).json();
  const includeSeed = async (value: boolean) => {
    const response = await request.post(`/api/v1/projects/${project.id}/entries/${seed.id}/visibility`, {
      data: { expected_revision: project.revision, value },
    });
    expect(response.status()).toBe(200);
    project = await response.json();
  };
  const capture = () => request.patch(`/api/v1/projects/${project.id}/entries/${receptor.id}/surfaces/${savedObject.id}`, { data: {
    expected_revision: project.revision,
    source: { kind: "pocket", profile: "pocket-v1", radius: 5, seed_atom_references: [{ structure_id: seed.id, atom_id: 1 }] },
  } });
  expect((await capture()).status()).toBe(422);
  await includeSeed(true);
  const response = await capture();
  expect(response.status()).toBe(200);
  project = await response.json();
  await includeSeed(false);
  let seedReads = 0;
  page.on("request", outgoing => {
    if (new URL(outgoing.url()).pathname.endsWith(`/entries/${seed.id}/structure`)) seedReads++;
  });
  await page.reload();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded", { timeout: 30_000 });
  for (const notice of await page.getByRole("button", { name: "Dismiss message" }).all()) await notice.click();
  // Objects remain manageable with an empty current atom selection.
  await page.getByRole("button", { name: "Style selection", exact: true }).click();
  await palette.getByRole("button", { name: "Manage surfaces" }).click();
  await expect(manager.locator(".surface-object-status").filter({ hasText: "ready" })).toHaveCount(1);
  await expect(manager.locator(".surface-object-status").filter({ hasText: `Include ${seed.name} to restore this pocket.` })).toHaveCount(1);
  expect(seedReads).toBe(0);
  await manager.getByRole("button", { name: "Close surfaces" }).click();
  if (isMobile) await page.getByRole("button", { name: "Project browser", exact: true }).click();
  await page.locator(`.entry-row[data-entry-id="${seed.id}"]`).getByRole("button", { name: `Show ${seed.name}`, exact: true }).click();
  if (isMobile) await page.keyboard.press("Escape");
  await expect(page.locator(".viewer-status")).toContainText("2 visible / 2 loaded");
  await page.getByRole("button", { name: "Style selection", exact: true }).click();
  await palette.getByRole("button", { name: "Manage surfaces" }).click();
  await expect(manager.locator(".surface-object-status").filter({ hasText: "ready" })).toHaveCount(2);
  await manager.getByRole("button", { name: `Remove surface ${savedObject.name}`, exact: true }).click();
  await expect(manager.locator(".surface-object")).toHaveCount(1);
  project = await (await request.get(`/api/v1/projects/${project.id}`)).json();
  expect(project.entries.find(e => e.id === seed.id)!.visible).toBe(true);
  expect(seedReads).toBe(1);
});
