/** Production viewer probe loaded only by the native browser regression. */
import { Vec2, Vec3, Vec4 } from "molstar/lib/mol-math/linear-algebra";
import type { Loci } from "molstar/lib/mol-model/loci";
import type { PluginUIContext } from "molstar/lib/mol-plugin-ui/context";
import type { Representation } from "molstar/lib/mol-repr/representation";
import type { AtomReference, ViewerSettings } from "../api/types";
import type { ViewerStructure } from "../viewer/MolecularViewer";
import { mountProductionSurfaceHarness } from "./selectionSurfaceHarness";

const settledFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

export async function probeChannelAppearance(container: HTMLElement, source: ViewerStructure) {
  const scene = await mountProductionSurfaceHarness(container, source);
  const native = scene.engine as unknown as {
    plugin: PluginUIContext;
    referencesFromLoci(loci: Loci): AtomReference[];
  };
  const canvas = native.plugin.canvas3d!;
  const webgl = canvas.webgl;
  const { width, height } = webgl.getDrawingBufferSize();
  const toPoint = (x: number, y: number) => Vec2.create(
    (x + 0.5) / webgl.pixelRatio, (height - y - 0.5) / webgl.pixelRatio,
  );
  const drawForReadback = () => {
    // Read the real canvas in the same turn as the draw. Chromium may discard
    // the default framebuffer after compositing it.
    canvas.requestDraw();
    canvas.tick(performance.now() as Parameters<typeof canvas.tick>[0], { isSynchronous: true });
    webgl.bindDrawingBuffer();
  };
  const resolvePick = (point: Vec2) => native.referencesFromLoci(canvas.getLoci(canvas.identify(point)?.id).loci)
    .map(ref => ref.atom_id);
  const representation = (tag: string) => [...native.plugin.state.data.cells.values()]
    .flatMap(cell => cell.transform.tags?.includes(`neistra-representation-${tag}`)
      ? (cell.obj?.data as { repr?: Representation.Any } | undefined)?.repr ?? [] : []);
  const topology = () => {
    const trace = scene.details().representations.find(state => state.tags.includes("neistra-representation-inherited-trace"));
    if (!trace?.objects.some(object => object.drawCount > 0)) throw new Error("The fixture has no native traced geometry.");
    return JSON.stringify(trace);
  };
  const surface = () => representation("surface-fragment")[0];
  const styled = async (residueId: number, opacity: number, comparisonId: number, customColor?: string) => {
    const settings: ViewerSettings = {
      ...source.settings, schema_version: 3, selection_hidden_polymer_residues: [],
      selection_channel_colors: customColor ? [{ channel: "polymer", target_ids: [residueId],
        color_by: "custom", custom_color: customColor }] : [],
      selection_channel_opacities: [
        { channel: "polymer", target_ids: [residueId], opacity },
        { channel: "polymer", target_ids: [comparisonId], opacity: 0.8 },
      ],
    };
    await scene.sync([{ ...source, settings }]);
    await settledFrame();
  };
  try {
    // Establish a color probe without the interactive pick raster's default
    // overscan, which can resolve a nearby atom from a background pixel.
    native.plugin.canvas3dContext?.setProps({ pickScale: 1 });
    canvas.setProps({ pickPadding: 0 });
    scene.engine.setCameraMode("orthographic");
    scene.engine.fitVisible();
    await settledFrame();
    const baseline = new Uint8Array(width * height * 4);
    drawForReadback();
    webgl.readPixels(0, 0, width, height, baseline);
    const traces = source.normalized.atoms.filter(atom => atom.name === "CA" && atom.residue_id !== null);
    const exposed = traces.flatMap(atom => {
      const projected = canvas.camera.project(Vec4(), Vec3.create(...atom.coordinates));
      const x = Math.floor(projected[0]), y = Math.floor(projected[1]);
      for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-2, 0], [2, 0], [0, -2], [0, 2]]) {
        const px = x + dx, py = y + dy;
        if (px < 0 || px >= width || py < 0 || py >= height) continue;
        const offset = 4 * (py * width + px);
        const [red, green, blue, alpha] = baseline.subarray(offset, offset + 4);
        // The fixture's orange trace must actually cover the chosen color
        // pixel. Cyan passive context and the neutral background do not qualify.
        if (!alpha || red <= green + 10 || red <= blue + 10) continue;
        const point = toPoint(px, py);
        if (resolvePick(point).includes(atom.id)) return [{ atom, point, px, py }];
      }
      return [];
    });
    const [target, ...others] = exposed;
    if (!target || target.atom.residue_id === null) throw new Error("No exposed native cartoon pixel");
    const adjacent = traces[traces.indexOf(target.atom) + 1];
    const distance = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const distant = others.sort((a, b) => distance(b.point, target.point) - distance(a.point, target.point));
    const control = distant[0];
    const comparison = control && distant.find(value => distance(value.point, target.point) > 20
      && distance(value.point, control.point) > 20);
    const comparisonId = comparison?.atom.residue_id;
    if (!adjacent || !control || comparisonId == null) {
      throw new Error("The continuous trace fixture needs an exposed residue, its successor and a distant pixel control.");
    }
    const beforeTopology = topology();
    const beforeSurface = surface();
    const surfaceObjects = beforeSurface?.renderObjects.map(object => object.id);
    const beforeCamera = scene.engine.getCamera();
    const beforePick = resolvePick(target.point);
    const pixelPair = () => {
      drawForReadback();
      return [target, control].map(({ px, py }) => {
        const pixel = new Uint8Array(4);
        webgl.readPixels(px, py, 1, 1, pixel);
        return [...pixel];
      });
    };
    // A distant translucent group keeps the render pass the same on both
    // sides of the comparison while target and control start fully opaque.
    await styled(target.atom.residue_id, 1, comparisonId);
    const opaquePixels = pixelPair();
    await styled(target.atom.residue_id, 0.96, comparisonId);
    const smallPixels = pixelPair();
    const sameOpacityTopology = topology() === beforeTopology;
    const retainedSurface = Boolean(beforeSurface && beforeSurface === surface() &&
      surfaceObjects?.every((id, index) => id === surface()?.renderObjects[index]?.id));

    await styled(target.atom.residue_id, 1, comparisonId, "#e719ba");
    const localColorPixels = pixelPair();
    const sameColorTopology = topology() === beforeTopology;
    const stages = [];
    for (const opacity of [0.51, 0.5, 0.49, 0]) {
      await styled(target.atom.residue_id, opacity, comparisonId);
      stages.push({ opacity, target: resolvePick(target.point), control: resolvePick(control.point) });
    }
    await styled(target.atom.residue_id, 1, comparisonId);
    const identity = { entryId: source.entryId, surfaceId: "fragment" };
    await scene.engine.previewSurfaceAppearance(identity, { ...source.settings.surface_objects[0].appearance, opacity: 1 });
    await settledFrame();
    return {
      residueId: target.atom.residue_id, adjacentResidueId: adjacent.residue_id,
      atomId: target.atom.id, controlAtomId: control.atom.id, beforePick, stages, sameOpacityTopology, sameColorTopology, retainedSurface,
      opaquePixels, smallPixels, localColorPixels, foregroundPixels: pixelPair(), foregroundPick: resolvePick(target.point),
      screenPixels: [target, control].map(({ px, py }) => [px, py]), drawingBuffer: [width, height],
      beforeCamera, afterCamera: scene.engine.getCamera(),
    };
  } finally {
    scene.dispose();
  }
}
