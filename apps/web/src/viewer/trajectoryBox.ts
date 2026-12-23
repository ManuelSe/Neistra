import type { Canvas3D } from "molstar/lib/mol-canvas3d/canvas3d";
import { Lines } from "molstar/lib/mol-geo/geometry/lines/lines";
import { LinesBuilder } from "molstar/lib/mol-geo/geometry/lines/lines-builder";
import type { GraphicsRenderObject } from "molstar/lib/mol-gl/render-object";
import { Shape } from "molstar/lib/mol-model/shape";
import { ShapeRepresentation } from "molstar/lib/mol-repr/shape/representation";
import { Color } from "molstar/lib/mol-util/color";

/** Display-space Å origin and three row-major lattice vectors. */
export interface TrajectoryCell {
  origin: readonly number[];
  box: readonly number[];
}

type Point = [number, number, number];

export function cellEdges({ box, origin }: TrajectoryCell) {
  if (box.length !== 9 || origin.length !== 3 || ![...box, ...origin].every(Number.isFinite)) {
    throw new Error("Invalid periodic box.");
  }
  const vertices: Point[] = [];
  const edges: [Point, Point][] = [];
  for (let mask = 0; mask < 8; mask++) {
    const point: Point = [origin[0], origin[1], origin[2]];
    for (let axis = 0; axis < 3; axis++) {
      if (mask & (1 << axis)) {
        for (let i = 0; i < 3; i++) point[i] += box[axis * 3 + i];
      }
    }
    if (!point.every(value => Number.isFinite(Math.fround(value)))) throw new Error("Box exceeds display bounds.");
    vertices.push(point);
    for (const bit of [1, 2, 4]) if (mask & bit) edges.push([vertices[mask ^ bit], point]);
  }
  return edges;
}

function wireframe() {
  return ShapeRepresentation<TrajectoryCell, Lines, typeof Lines.Params>(
    (_ctx, cell, _props, previous) => {
      const lines = LinesBuilder.create(48, 48, previous?.geometry);
      for (const [a, b] of cellEdges(cell)) lines.add(...a, ...b, 0);
      return Shape.create("Periodic box", cell, lines.getLines(), () => Color(0x4683ac), () => 1, () => "");
    },
    Lines.Utils, { modifyState: state => ({ ...state, pickable: false, markerActions: 0 }) },
  );
}

/** Serialized by the engine alongside coordinate commits. One reusable line batch per visible box. */
export class TrajectoryBoxes {
  private readonly layers = new Map<string, ReturnType<typeof wireframe>>();
  private readonly objects = new WeakSet<GraphicsRenderObject>();

  owns(object: GraphicsRenderObject) { return this.objects.has(object); }

  async show(canvas: Canvas3D, entry: string, cell?: TrajectoryCell) {
    if (!cell) {
      this.remove(canvas, entry);
      return;
    }
    const repr = this.layers.get(entry) ?? wireframe();
    this.layers.set(entry, repr);
    await repr.createOrUpdate({ sizeFactor: 2.5 }, cell).run();
    if (this.layers.get(entry) !== repr) return;
    for (const object of repr.renderObjects) this.objects.add(object);
    canvas.add(repr);
  }

  remove(canvas: Canvas3D | undefined, entry: string) {
    const repr = this.layers.get(entry);
    if (!repr) return;
    this.layers.delete(entry);
    canvas?.remove(repr);
    repr.destroy();
  }

  clear(canvas?: Canvas3D) {
    for (const entry of this.layers.keys()) this.remove(canvas, entry);
  }
}
