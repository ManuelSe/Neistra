import type { ColorScheme, RepresentationStyle, SelectionDisplayChannel, SurfaceObject } from "../api/types";
import { visibleComponentAtomIds, type ViewerVisibilitySource } from "./componentVisibility";
import {
  atomicRepresentationStyles,
  hydrogenDisplayMode,
  polymerRepresentationStyles,
} from "./settings";

export type RepresentationChannel = "atomic" | "polymer" | "independent";

interface LayerColor {
  colorBy: ColorScheme;
  customColor?: string;
  atomIds: number[];
}

interface LayerOpacity {
  opacity: number;
  atomIds: number[];
}

export interface RepresentationLayer {
  surface?: SurfaceObject;
  id: string;
  style: RepresentationStyle;
  atomIds: number[];
  colorBy: ColorScheme;
  customColor: string;
  opacity: number;
  exactTarget: boolean;
  localColors?: LayerColor[];
  opacityGroups?: LayerOpacity[];
}

export function representationChannel(
  style: RepresentationStyle,
): RepresentationChannel {
  if (style === "surface") return "independent";
  if (atomicRepresentationStyles.includes(style)) return "atomic";
  if (polymerRepresentationStyles.includes(style)) return "polymer";
  return "independent";
}

export function representationLayers(
  structure: ViewerVisibilitySource,
  isolatedAtomIds: ReadonlySet<number> | null = null,
  nonpolarHydrogenIds?: ReadonlySet<number>,
): RepresentationLayer[] {
  const visibleIds = visibleRepresentationAtomIds(structure, isolatedAtomIds, nonpolarHydrogenIds);
  const targeted = structure.settings.selection_representations.map(
    (assignment) => ({
      ...assignment,
      atomIds: assignment.atom_ids.filter((atomId) => visibleIds.has(atomId)),
    }),
  );
  const overridden = {
    atomic: new Set(
      targeted
        .filter((item) => representationChannel(item.style) === "atomic")
        .flatMap((item) => item.atomIds),
    ),
    polymer: new Set(
      targeted
        .filter((item) => representationChannel(item.style) === "polymer")
        .flatMap((item) => item.atomIds),
    ),
  };
  const inherited = structure.settings.representations.flatMap<RepresentationLayer>(
    (representation) => {
      const channel = representationChannel(representation.style);
      const atomIds = [...visibleIds].filter(
        (atomId) => channel === "independent" || !overridden[channel].has(atomId),
      );
      return atomIds.length
        ? [
            {
              id: `inherited-${representation.id}`,
              style: representation.style,
              atomIds,
              colorBy: representation.color_by,
              customColor: representation.custom_color,
              opacity: representation.opacity,
              exactTarget: false,
            },
          ]
        : [];
    },
  );
  const selectionSpecific = targeted.flatMap<RepresentationLayer>((assignment) =>
    assignment.atomIds.length
      ? [
          {
            id: `selection-${assignment.style}`,
            style: assignment.style,
            atomIds: assignment.atomIds,
            colorBy: "element",
            customColor: "#3b82f6",
            opacity: 1,
            exactTarget: true,
          },
        ]
      : [],
  );
  const entrySurfaces = structure.settings.surface_objects.flatMap<RepresentationLayer>(surface =>
    surface.source.kind === "entry" && surface.visible && surface.appearance.opacity > 0 && visibleIds.size
      ? [{ id: `surface-${surface.id}`, surface, style: "surface", atomIds: [...visibleIds],
        colorBy: surface.appearance.color_by, customColor: surface.appearance.custom_color,
        opacity: surface.appearance.opacity, exactTarget: false }]
      : []);
  const layers = [...inherited, ...entrySurfaces, ...selectionSpecific];
  const state = structure.settings.schema_version === 3 ? structure.settings : undefined;
  const hidden = {
    atomic: new Set(structure.settings.selection_hidden_atoms),
    polymer: new Set(state?.selection_hidden_polymer_residues),
  };
  if (!hidden.atomic.size && !hidden.polymer.size &&
    !state?.selection_channel_colors.length && !state?.selection_channel_opacities.length) return layers;
  const colors: Record<SelectionDisplayChannel, Map<number, LayerColor>> = { atomic: new Map(), polymer: new Map() };
  for (const item of state?.selection_channel_colors ?? []) {
    const color: LayerColor = { colorBy: item.color_by, customColor: item.custom_color ?? undefined, atomIds: [] };
    for (const id of item.target_ids) colors[item.channel].set(id, color);
  }
  const opacities = { atomic: new Map<number, number>(), polymer: new Map<number, number>() };
  for (const item of state?.selection_channel_opacities ?? []) {
    for (const id of item.target_ids) opacities[item.channel].set(id, item.opacity);
  }
  const residues = hidden.polymer.size || colors.polymer.size || opacities.polymer.size
    ? new Map(structure.normalized.atoms.map(atom => [atom.id, atom.residue_id]))
    : undefined;
  return layers.flatMap((layer) => {
    const channel = representationChannel(layer.style);
    if (channel === "independent" || (!hidden[channel].size && !colors[channel].size && !opacities[channel].size)) {
      return [layer];
    }
    // Resolve overrides within their existing layer. Splitting a polymer trace
    // or a bonded atomic layer by paint would change its geometry.
    const atomIds: number[] = [];
    const layerColors = new Map<LayerColor, LayerColor>();
    const layerOpacities = opacities[channel].size ? new Map<number, LayerOpacity>() : undefined;
    for (const atomId of layer.atomIds) {
      const targetId = channel === "atomic" ? atomId : (residues?.get(atomId) ?? undefined);
      if (targetId !== undefined && hidden[channel].has(targetId)) continue;
      const opacity = (targetId === undefined ? undefined : opacities[channel].get(targetId)) ?? layer.opacity;
      if (opacity === 0 && layerOpacities) continue;
      atomIds.push(atomId);
      const color = targetId === undefined ? undefined : colors[channel].get(targetId);
      if (color) {
        const group = layerColors.get(color) ?? { ...color, atomIds: [] };
        layerColors.set(color, group);
        group.atomIds.push(atomId);
      }
      if (layerOpacities) {
        const group = layerOpacities.get(opacity) ?? { opacity, atomIds: [] };
        layerOpacities.set(opacity, group);
        group.atomIds.push(atomId);
      }
    }
    if (!atomIds.length) return [];
    const opacityGroups = layerOpacities ? [...layerOpacities.values()] : [];
    return [{
      ...layer,
      atomIds,
      exactTarget: layer.exactTarget || (channel === "atomic" && (hidden.atomic.size > 0 || atomIds.length < layer.atomIds.length)),
      opacity: opacityGroups.length > 1 ? 1 : (opacityGroups[0]?.opacity ?? layer.opacity),
      ...(layerColors.size ? { localColors: [...layerColors.values()] } : {}),
      ...(opacityGroups.length > 1 ? { opacityGroups } : {}),
    }];
  });
}

export function visibleRepresentationAtomIds(
  structure: ViewerVisibilitySource, isolatedAtomIds: ReadonlySet<number> | null = null,
  nonpolarHydrogenIds?: ReadonlySet<number>,
): Set<number> {
  const hydrogenMode = hydrogenDisplayMode(structure.settings.components);
  const hydrogenIds = new Set(
    structure.normalized.atoms
      .filter((atom) => atom.element.trim().toUpperCase() === "H")
      .map((atom) => atom.id),
  );
  const localHydrogens = new Map(structure.settings.selection_nonpolar_hydrogens
    .flatMap((assignment) => assignment.atom_ids.map((id) => [id, assignment.show] as const)));
  return new Set(
    visibleComponentAtomIds(structure).filter(
      (atomId) =>
        (hydrogenMode !== "none" || !hydrogenIds.has(atomId)) &&
        (!nonpolarHydrogenIds?.has(atomId) ||
          (localHydrogens.get(atomId) ?? structure.settings.components.nonpolar_hydrogens)) &&
        (isolatedAtomIds === null || isolatedAtomIds.has(atomId)),
    ),
  );
}
