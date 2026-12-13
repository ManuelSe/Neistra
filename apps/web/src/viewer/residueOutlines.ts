import type { Canvas3D } from "molstar/lib/mol-canvas3d/canvas3d";
import { Lines } from "molstar/lib/mol-geo/geometry/lines/lines";
import { LinesBuilder } from "molstar/lib/mol-geo/geometry/lines/lines-builder";
import type { GraphicsRenderObject } from "molstar/lib/mol-gl/render-object";
import { Mat4, Vec3 } from "molstar/lib/mol-math/linear-algebra";
import { Shape } from "molstar/lib/mol-model/shape";
import { ShapeRepresentation } from "molstar/lib/mol-repr/shape/representation";
import { Color } from "molstar/lib/mol-util/color";
import { gestureIndex } from "../selection/gestures";
import { structureHasMissingCoordinates } from "../structures/inspectionIndex";
import type { ViewerStructure } from "./MolecularViewer";

type Point = [number, number, number];

export interface CartoonOnlyResidue {
  atomIds: readonly number[];
  visibleAtomIds: readonly number[];
}

/** Only installed cartoon trace residues without another molecular detail layer. */
export function cartoonOnlyResidues(
  source: ViewerStructure,
  traceResidues: ReadonlySet<number>,
  cartoonAtoms: ReadonlySet<number>,
  detailAtoms: ReadonlySet<number>,
): ReadonlyMap<number, CartoonOnlyResidue> {
  const result = new Map<number, CartoonOnlyResidue>();
  if (structureHasMissingCoordinates(source.normalized)) return result;
  const proteins = gestureIndex(source).proteinResidues;
  for (const residueId of traceResidues) {
    const residue = proteins.get(residueId);
    if (!residue || residue.atomIds.some(id => detailAtoms.has(id))) continue;
    const visibleAtomIds = residue.atomIds.filter(id => cartoonAtoms.has(id));
    if (visibleAtomIds.length) result.set(residueId, { atomIds: residue.atomIds, visibleAtomIds });
  }
  return result;
}

export function selectedCartoonOnlyResidues(
  residues: ReadonlyMap<number, CartoonOnlyResidue>,
  selected: ReadonlySet<number>,
  residueByAtom: ReadonlyMap<number, number>,
): [number, CartoonOnlyResidue][] {
  const considered = new Set<number>();
  const complete: [number, CartoonOnlyResidue][] = [];
  for (const atomId of selected) {
    const residueId = residueByAtom.get(atomId);
    if (residueId === undefined || considered.has(residueId)) continue;
    considered.add(residueId);
    const residue = residues.get(residueId);
    if (residue?.atomIds.every(id => selected.has(id))) complete.push([residueId, residue]);
  }
  return complete;
}

function wireAtom(): Lines {
  const builder = LinesBuilder.create(12, 12);
  const radius = 0.24;
  const axes: [Point, Point][] = [
    [[-radius, 0, 0], [radius, 0, 0]],
    [[0, -radius, 0], [0, radius, 0]],
    [[0, 0, -radius], [0, 0, radius]],
  ];
  for (let i = 0; i < axes.length - 1; i++) {
    for (const next of axes.slice(i + 1)) {
      for (const first of axes[i]) for (const second of next) builder.add(...first, ...second, 0);
    }
  }
  return builder.getLines();
}

function outlineRepresentation(name: string) {
  return ShapeRepresentation<{ points: Point[]; color: Color }, Lines, typeof Lines.Params>(
    (_ctx, data, _props, previous) => Shape.create(name, data, previous?.geometry ?? wireAtom(),
      () => data.color, () => 1, () => "", data.points.map(point =>
        Mat4.fromTranslation(Mat4(), Vec3.create(...point)))),
    Lines.Utils, { modifyState: state => ({ ...state, pickable: false, markerActions: 0 }) },
  );
}

/** Keep Mol*'s dense culling grids bounded for widely separated entries. */
export function residueOutlineGrid(points: Point[]) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const point of points) for (let axis = 0; axis < 3; axis++) {
    min[axis] = Math.min(min[axis], point[axis]);
    max[axis] = Math.max(max[axis], point[axis]);
  }
  const span = Math.max(...max.map((value, axis) => value - min[axis]));
  const cellSize = Math.max(200, (span + 2) / 8);
  return { cellSize, batchSize: Math.max(2000, span / 4 + 2 * cellSize) };
}

/** One instanced wire shape per selection or hover layer. Keep only the latest draw. */
export class ResidueOutline {
  private canvas?: Canvas3D;
  private latest?: { points: Point[]; color: Color };
  private installed = false;
  private running = false;
  private disposed = false;
  private repr?: ReturnType<typeof outlineRepresentation>;
  private published = new WeakSet<GraphicsRenderObject>();

  constructor(private readonly label: string) {}

  show(canvas: Canvas3D, points: Point[], background: string, hovered: boolean): void {
    if (this.disposed) return;
    this.canvas = canvas;
    if (!points.length) { this.clear(); return; }
    const light = Color.luminance(Color.fromHexStyle(background)) > 0.5;
    const color = hovered ? Color(light ? 0x006875 : 0x66e4ff) : Color(light ? 0x9a371c : 0xffc37f);
    if (this.latest?.color === color && this.latest.points.length === points.length
      && this.latest.points.every((point, index) => point === points[index])) return;
    this.latest = { points, color };
    this.detach();
    if (!this.running) void this.flush();
  }

  private async flush(): Promise<void> {
    this.running = true;
    try {
      while (!this.disposed && this.latest && this.canvas) {
        const { latest, canvas } = this;
        const repr = this.repr ??= outlineRepresentation(this.label);
        await repr.createOrUpdate({
          sizeFactor: 0.8, instanceGranularity: true, ...residueOutlineGrid(latest.points),
        }, latest).run();
        if (this.latest !== latest || this.disposed) continue;
        for (const object of repr.renderObjects) this.published.add(object);
        canvas.add(repr);
        this.installed = true;
        break;
      }
    } catch (error: unknown) {
      this.clear();
      console.warn("Unable to draw the residue outline.", error);
    } finally {
      this.running = false;
      if (!this.latest) this.release();
    }
  }

  clear(): void {
    this.latest = undefined;
    this.detach();
    if (!this.running) this.release();
  }

  owns(object: GraphicsRenderObject): boolean {
    return this.published.has(object);
  }

  private detach(): void {
    if (!this.installed || !this.repr) return;
    this.canvas?.remove(this.repr);
    this.installed = false;
  }

  dispose(): void {
    this.disposed = true;
    this.clear();
    this.canvas = undefined;
  }

  private release(): void {
    this.repr?.destroy();
    this.repr = undefined;
  }
}
