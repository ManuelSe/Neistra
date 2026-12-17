/** Read the installed native scene. This module is loaded by browser tests only. */
import type { LinesValues } from "molstar/lib/mol-gl/renderable/lines";
import { Vec2, Vec3, Vec4 } from "molstar/lib/mol-math/linear-algebra";
import { Loci } from "molstar/lib/mol-model/loci";
import type { PluginUIContext } from "molstar/lib/mol-plugin-ui/context";
import type { Representation } from "molstar/lib/mol-repr/representation";
import type { AtomReference, Point3D } from "../api/types";
import type { MolstarEngine } from "../viewer/MolstarEngine";
import type { ResidueOutline } from "../viewer/residueOutlines";

export interface NativeProbe {
  plugin?: PluginUIContext;
  syncQueue: Promise<void>;
  selectedOutline: ResidueOutline;
  hoveredOutline: ResidueOutline;
  lineEntries: WeakMap<Representation.Any, string>;
  cartoonEntries: WeakMap<Representation.Any, string>;
  referencesFromLoci(loci: Loci): AtomReference[];
}

export function selectedOutlineInstances(engine: MolstarEngine): number {
  const native = engine as unknown as NativeProbe;
  return native.plugin?.canvas3d?.getRenderObjects()
    .filter(object => native.selectedOutline.owns(object) && !native.selectedOutline.ownsBond(object))
    .reduce((total, object) => total + object.values.instanceCount.ref.value, 0) ?? 0;
}

export function emptyPickPixel(engine: MolstarEngine) {
  const native = engine as unknown as NativeProbe;
  const canvas = native.plugin?.canvas3d;
  const element = document.querySelector<HTMLCanvasElement>(".molstar-host canvas");
  if (!canvas || !element) throw new Error("No current native canvas to pick");
  const { width, height } = element.getBoundingClientRect();
  for (const y of [0.9, 0.8, 0.65, 0.5]) for (const x of [0.9, 0.1, 0.8, 0.2, 0.5]) {
    const hit = canvas.getLoci(canvas.identify(Vec2.create(width * x, height * y))?.id);
    if (Loci.isEmpty(hit.loci)) return { x: width * x, y: height * y };
  }
  throw new Error("No verified background pixel in the native picking scene");
}

export async function residueOutlineScene(engine: MolstarEngine) {
  const native = engine as unknown as NativeProbe;
  await native.syncQueue;
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  // During responsive remounts the last observed engine can already be disposed.
  // An empty current receipt lets the test poll for the replacement geometry.
  const objects = native.plugin?.canvas3d?.getRenderObjects() ?? [];
  const layers = (outline: ResidueOutline) => objects.filter(object => outline.owns(object) && !outline.ownsBond(object)).map(object => {
    const count = object.values.instanceCount.ref.value;
    const transforms = object.values.aTransform.ref.value;
    return {
      pickable: object.state.pickable,
      points: Array.from({ length: count }, (_, index) => {
        const origin = index * 16 + 12;
        return [transforms[origin], transforms[origin + 1], transforms[origin + 2]];
      }),
    };
  });
  const bonds = (outline: ResidueOutline) => objects.filter(object => outline.ownsBond(object)).flatMap(object => {
    if (object.state.pickable) throw new Error("Passive residue bonds must not intercept picks.");
    const values = object.values as LinesValues;
    const start = values.aStart.ref.value, end = values.aEnd.ref.value;
    return Array.from({ length: values.drawCount.ref.value / 6 }, (_, index): [Point3D, Point3D] => {
      const offset = index * 12;
      return [
        [start[offset], start[offset + 1], start[offset + 2]],
        [end[offset], end[offset + 1], end[offset + 2]],
      ];
    });
  });
  return { hover: engine.getHover()?.reference ?? null,
    selectedBonds: bonds(native.selectedOutline), hoveredBonds: bonds(native.hoveredOutline),
    selected: layers(native.selectedOutline), hovered: layers(native.hoveredOutline),
    camera: engine.getCamera() };
}

export function cartoonPickPixel(engine: MolstarEngine, target: Point3D, entryId: string, memberIds: number[]) {
  return pickPixel(engine, target, entryId, memberIds, "cartoon");
}

export function residuePickPixel(engine: MolstarEngine, target: Point3D, entryId: string, memberIds: number[]) {
  return pickPixel(engine, target, entryId, memberIds, "line");
}

async function pickPixel(
  engine: MolstarEngine, target: Point3D, entryId: string, memberIds: number[], style: "cartoon" | "line",
) {
  const native = engine as unknown as NativeProbe;
  await native.syncQueue;
  const canvas = native.plugin?.canvas3d;
  if (!canvas) throw new Error("No current native canvas to pick");
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  const element = document.querySelector<HTMLCanvasElement>(".molstar-host canvas")!;
  const { width, height } = element.getBoundingClientRect();
  const [x, y] = canvas.camera.project(Vec4(), Vec3.create(...target));
  const center = { x: Math.round(x * width / element.width),
    y: Math.round((element.height - y) * height / element.height) };
  const entries = style === "cartoon" ? native.cartoonEntries : native.lineEntries;
  const members = new Set(memberIds);
  for (let radius = 0; radius <= 20; radius++) {
    for (let dx = -radius; dx <= radius; dx++) for (let dy = -radius; dy <= radius; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
      const point = { x: center.x + dx, y: center.y + dy };
      if (point.x < 0 || point.y < 0 || point.x >= width || point.y >= height) continue;
      const hit = canvas.getLoci(canvas.identify(Vec2.create(point.x, point.y))?.id);
      if (!hit.repr || entries.get(hit.repr) !== entryId) continue;
      const references = native.referencesFromLoci(hit.loci);
      if (references.length > 0 && references.every(atom =>
        atom.structure_id === entryId && members.has(atom.atom_id))) return point;
    }
  }
  throw new Error(`No native ${style} pixel for residue containing ${memberIds.join(", ")}`);
}
