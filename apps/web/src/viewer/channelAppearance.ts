import { OrderedSet } from "molstar/lib/mol-data/int";
import { StructureElement, Unit } from "molstar/lib/mol-model/structure";
import type { UnitIndex } from "molstar/lib/mol-model/structure/structure/element/util";
import type { ThemeDataContext } from "molstar/lib/mol-theme/theme";
import type { Color } from "molstar/lib/mol-util/color";
import type { ColorScheme } from "../api/types";
import { representationChannel, type RepresentationLayer } from "./representationProjection";

export const nativeColorTheme = (scheme: ColorScheme) => ({
  element: "element-symbol",
  chain: "chain-id",
  residue: "residue-name",
  "secondary-structure": "secondary-structure",
  structure: "model-index",
  custom: "uniform",
} as const)[scheme];

/** Preserve the native 0.5 picking boundary in its 8-bit transparency texture. */
export function nativeTransparency(opacity: number): number {
  if (opacity === 1) return 0;
  const nearest = Math.round((1 - opacity) * 255);
  const byte = opacity < 0.5
    ? Math.max(128, Math.min(254, nearest))
    : Math.max(1, Math.min(127, nearest));
  // Geometry data writes floor(value * 255) into a Uint8Array.
  return (byte + 0.25) / 255;
}

type AtomColor = (location: StructureElement.Location) => Color;

export function nativeChannelAppearance(
  loci: StructureElement.Loci,
  atomIdsBySource: readonly number[],
  layer: RepresentationLayer,
  legacyColors: ReadonlyMap<number, Color>,
  colorFor: (scheme: ColorScheme, customColor: string | undefined, ctx: ThemeDataContext) => AtomColor,
) {
  const colors = new Map<number, AtomColor>();
  for (const group of layer.localColors ?? []) {
    const color = colorFor(group.colorBy, group.customColor, { structure: loci.structure });
    for (const id of group.atomIds) colors.set(id, color);
  }
  const transparency = new Map<number, number>();
  for (const group of layer.opacityGroups ?? []) {
    if (group.opacity === 1) continue;
    const value = nativeTransparency(group.opacity);
    for (const id of group.atomIds) transparency.set(id, value);
  }
  const paintGroups = new Map<Color, StructureElement.Loci["elements"][number][]>();
  const transparencyGroups = new Map<number, StructureElement.Loci["elements"][number][]>();
  const location = StructureElement.Location.create(loci.structure);
  const polymer = representationChannel(layer.style) === "polymer";
  for (const { unit, indices } of loci.elements) {
    if (!Unit.isAtomic(unit)) continue;
    const unitColors = new Map<Color, UnitIndex[]>();
    const unitTransparency = new Map<number, UnitIndex[]>();
    location.unit = unit;
    OrderedSet.forEach(indices, index => {
      const element = unit.elements[index];
      const id = atomIdsBySource[unit.model.atomicHierarchy.atomSourceIndex.value(element)];
      const localColor = colors.get(id);
      let color = legacyColors.get(id);
      if (localColor) {
        const trace = polymer ? unit.model.atomicHierarchy.derived.residue.traceElementIndex[unit.residueIndex[element]] : undefined;
        location.element = trace !== undefined && trace !== -1 ? trace : element;
        color = localColor(location);
      }
      if (color !== undefined) collectIndex(unitColors, color, index);
      const value = transparency.get(id);
      if (value !== undefined) collectIndex(unitTransparency, value, index);
    });
    collectUnit(paintGroups, unitColors, unit);
    collectUnit(transparencyGroups, unitTransparency, unit);
  }
  const toBundle = (elements: StructureElement.Loci["elements"]) =>
    StructureElement.Bundle.fromLoci(StructureElement.Loci(loci.structure, elements));
  return {
    colors: [...paintGroups].map(([color, elements]) => ({ bundle: toBundle(elements), color, clear: false })),
    transparency: [...transparencyGroups].map(([value, elements]) => ({ bundle: toBundle(elements), value })),
  };
}

function collectIndex<T>(groups: Map<T, UnitIndex[]>, key: T, index: UnitIndex) {
  const indices = groups.get(key);
  if (indices) indices.push(index);
  else groups.set(key, [index]);
}

function collectUnit<T>(
  groups: Map<T, StructureElement.Loci["elements"][number][]>,
  indicesByGroup: Map<T, UnitIndex[]>,
  unit: Unit,
) {
  for (const [key, indices] of indicesByGroup) {
    const element = { unit, indices: OrderedSet.ofSortedArray(indices) };
    const elements = groups.get(key);
    if (elements) elements.push(element);
    else groups.set(key, [element]);
  }
}
