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

export interface OutlineResidue {
  atomIds: readonly number[];
  visibleAtomIds: readonly number[];
  bonds: [number, number][];
}

/** Cartoon coverage cannot restore explicitly hidden atom detail. */
export function hiddenDetailAtoms(source: ViewerStructure): Set<number> {
  const hidden = new Set(source.settings.selection_hidden_atoms);
  for (const assignment of source.settings.selection_channel_opacities ?? []) {
    if (assignment.channel === "atomic" && assignment.opacity === 0) {
      for (const id of assignment.target_ids) hidden.add(id);
    }
  }
  return hidden;
}

/** Index only committed molecular layers. The renderer never infers proximity bonds. */
export function outlineResidues(
  source: ViewerStructure,
  traceResidues: ReadonlySet<number>,
  cartoonAtoms: ReadonlySet<number>,
  detailAtoms: ReadonlySet<number>,
  lineAtoms: ReadonlySet<number>,
): ReadonlyMap<number, OutlineResidue> {
  const result = new Map<number, OutlineResidue>();
  if ((!traceResidues.size && !lineAtoms.size) || structureHasMissingCoordinates(source.normalized)) return result;
  const { residueAtoms, residueByAtom, proteinResidues, residues } = gestureIndex(source);
  const hidden = hiddenDetailAtoms(source);
  const eligible = (id: number, residueId: number) => !hidden.has(id)
    && (lineAtoms.has(id) || (traceResidues.has(residueId) && proteinResidues.has(residueId) && cartoonAtoms.has(id)));
  for (const [residueId, atomIds] of residueAtoms) {
    if (!residues.has(residueId) || atomIds.some(id => detailAtoms.has(id))) continue;
    const visibleAtomIds = atomIds.filter(id => eligible(id, residueId));
    if (visibleAtomIds.length) result.set(residueId, { atomIds, visibleAtomIds, bonds: [] });
  }
  for (const { atom_1_id: a, atom_2_id: b } of source.normalized.bonds) {
    const id = residueByAtom.get(a);
    if (a !== b && id !== undefined && id === residueByAtom.get(b) && eligible(a, id) && eligible(b, id)) {
      result.get(id)?.bonds.push([a, b]);
    }
  }
  return result;
}

export type OutlineBond = [Point, Point];

export function appendOutline(
  residue: OutlineResidue, coordinates: ReadonlyMap<number, Point>,
  points: Point[], bonds: OutlineBond[],
): void {
  for (const id of residue.visibleAtomIds) {
    const point = coordinates.get(id);
    if (point?.every(Number.isFinite)) points.push(point);
  }
  for (const [a, b] of residue.bonds) {
    const start = coordinates.get(a), end = coordinates.get(b);
    if (start?.every(Number.isFinite) && end?.every(Number.isFinite)
      && start.some((value, index) => value !== end[index])) bonds.push([start, end]);
  }
}

export function selectedOutlineResidues(
  residues: ReadonlyMap<number, OutlineResidue>,
  selected: ReadonlySet<number>,
  residueByAtom: ReadonlyMap<number, number>,
): [number, OutlineResidue][] {
  const considered = new Set<number>();
  const complete: [number, OutlineResidue][] = [];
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

interface OutlineData {
  points: Point[];
  bonds: OutlineBond[];
  color: Color;
}

function outlineRepresentation(name: string, bonds: boolean) {
  return ShapeRepresentation<OutlineData, Lines, typeof Lines.Params>(
    (_ctx, data, _props, previous) => {
      if (bonds) {
        const builder = LinesBuilder.create(data.bonds.length * 4, 256, previous?.geometry);
        for (const [a, b] of data.bonds) builder.add(...a, ...b, 0);
        return Shape.create(name, data, builder.getLines(), () => data.color, () => 1, () => "");
      }
      return Shape.create(name, data, previous?.geometry ?? wireAtom(),
        () => data.color, () => 1, () => "", data.points.map(point =>
          Mat4.fromTranslation(Mat4(), Vec3.create(...point))));
    },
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

/** One instanced atom shape and one batched bond shape per selection or hover layer. Keep only the latest draw. */
export class ResidueOutline {
  private canvas?: Canvas3D;
  private latest?: OutlineData;
  private installed = false;
  private running = false;
  private disposed = false;
  private repr?: ReturnType<typeof outlineRepresentation>;
  private bondRepr?: ReturnType<typeof outlineRepresentation>;
  private bondObjects = new WeakSet<GraphicsRenderObject>();
  private published = new WeakSet<GraphicsRenderObject>();

  constructor(private readonly label: string) {}

  show(canvas: Canvas3D, points: Point[], background: string, hovered: boolean, bonds: OutlineBond[] = []): void {
    if (this.disposed) return;
    this.canvas = canvas;
    if (!points.length) { this.clear(); return; }
    const light = Color.luminance(Color.fromHexStyle(background)) > 0.5;
    const color = hovered ? Color(light ? 0x006875 : 0x66e4ff) : Color(light ? 0x9a371c : 0xffc37f);
    if (this.latest?.color === color && this.latest.points.length === points.length
      && this.latest.bonds.length === bonds.length
      && this.latest.bonds.every(([a, b], index) => a === bonds[index][0] && b === bonds[index][1])
      && this.latest.points.every((point, index) => point === points[index])) return;
    this.latest = { points, color, bonds };
    this.detach();
    if (!this.running) void this.flush();
  }

  private async flush(): Promise<void> {
    this.running = true;
    try {
      while (!this.disposed && this.latest && this.canvas) {
        const { latest, canvas } = this;
        const repr = this.repr ??= outlineRepresentation(this.label, false);
        await repr.createOrUpdate({
          sizeFactor: 0.8, instanceGranularity: true, ...residueOutlineGrid(latest.points),
        }, latest).run();
        if (this.latest !== latest || this.disposed) continue;
        if (latest.bonds.length) {
          const bonds = this.bondRepr ??= outlineRepresentation(this.label + " bonds", true);
          await bonds.createOrUpdate({ sizeFactor: 3.2 }, latest).run();
          if (this.latest !== latest || this.disposed) continue;
          for (const object of bonds.renderObjects) this.bondObjects.add(object);
          canvas.add(bonds);
        } else {
          this.bondRepr?.destroy();
          this.bondRepr = undefined;
        }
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
    return this.published.has(object) || this.ownsBond(object);
  }

  ownsBond(object: GraphicsRenderObject): boolean {
    return this.bondObjects.has(object);
  }

  private detach(): void {
    if (!this.installed || !this.repr) return;
    this.canvas?.remove(this.repr);
    if (this.bondRepr) this.canvas?.remove(this.bondRepr);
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
    this.bondRepr?.destroy();
    this.bondRepr = undefined;
  }
}
