import type { ColorScheme, Entry, Selection, SelectionDisplayChannel, SelectionRepresentationStyle, StructureProjection } from "../api/types";
import { expandSelection } from "../selection/selection";
import { visibleComponentAtomIds } from "./componentVisibility";
import { polymerStyleUnavailableReason } from "./selectionStyleEligibility";
import { atomicRepresentationStyles, polymerRepresentationStyles } from "./settings";

export const representationLabels: Record<SelectionRepresentationStyle, string> = {
  line: "Line", stick: "Thin sticks", "thick-stick": "Thick sticks",
  "ball-and-stick": "Ball and stick", "space-filling": "Space filling",
  backbone: "Backbone trace", cartoon: "Cartoon",
};

export const channelThemeLabels: Record<ColorScheme, string> = {
  element: "Element", chain: "Chain", residue: "Residue", "secondary-structure": "Secondary structure",
  structure: "Structure", custom: "Custom",
};

function propertyState<Value>(local: ReadonlySet<Value | null>, effective: ReadonlySet<Value | null>,
  label: (value: Value) => string) {
  const value = effective.size === 1 ? [...effective][0] : null;
  const source = local.size > 1 ? "Mixed assignments" : local.has(null) || !local.size ? "Inherited" : "Local";
  return {
    value, local,
    label: effective.size > 1 ? `Mixed values · ${source}`
      : value === null ? "No active style" : `${label(value)} · ${source}`,
  };
}

/** Summarize saved appearance and the shared visibility controls for the current target. */
export function selectionChannelState(
  selection: Selection,
  entries: readonly Entry[],
  channel: SelectionDisplayChannel,
  structures?: ReadonlyMap<string, StructureProjection>,
  isolation?: Selection["atoms"] | null,
) {
  const selectedEntries = new Set(selection.atoms.map(atom => atom.structure_id));
  const isolatedByEntry = new Map<string, Set<number>>();
  for (const atom of isolation ?? []) {
    let ids = isolatedByEntry.get(atom.structure_id);
    if (!ids) isolatedByEntry.set(atom.structure_id, ids = new Set());
    ids.add(atom.atom_id);
  }
  const styles = channel === "atomic" ? atomicRepresentationStyles : polymerRepresentationStyles;
  const byEntry = new Map(entries.filter(entry => selectedEntries.has(entry.id)).map(entry => {
    const settings = entry.viewer_settings;
    const inherited = settings.representations.filter(item => styles.includes(item.style));
    const assignments = new Map(settings.selection_representations
      .filter(item => styles.includes(item.style)).flatMap(item => item.atom_ids.map(id => [id, item.style] as const)));
    const hidden = new Set(channel === "atomic" ? settings.selection_hidden_atoms : settings.selection_hidden_polymer_residues);
    const colors = new Map(settings.selection_channel_colors?.filter(item => item.channel === channel)
      .flatMap(item => item.target_ids.map(id => [id, item.custom_color ?? item.color_by] as const)));
    const opacities = new Map(settings.selection_channel_opacities?.filter(item => item.channel === channel)
      .flatMap(item => item.target_ids.map(id => [id, item.opacity] as const)));
    const quickColors = new Map(settings.selection_colors.flatMap(item => item.atom_ids.map(id => [id, item.color] as const)));
    const projection = structures?.get(entry.id);
    const residueIds = channel === "polymer" ? new Map(projection?.structure.atoms.map(atom => [atom.id, atom.residue_id])) : undefined;
    const visible = projection && new Set(visibleComponentAtomIds({
      entryId: entry.id, normalized: projection.structure, hierarchy: projection.hierarchy, settings,
    }));
    return [entry.id, { entry, inherited, assignments, hidden, colors, opacities, quickColors, residueIds, visible }] as const;
  }));
  const descriptions = new Set<string>();
  const origins = new Set<string>();
  const names = new Set<string>();
  const localColors = new Set<string | null>();
  const effectiveColors = new Set<string | null>();
  const localOpacities = new Set<number | null>();
  const effectiveOpacities = new Set<number | null>();
  let hidden = 0;
  let locallyHidden = 0;
  for (const reference of selection.atoms) {
    const source = byEntry.get(reference.structure_id);
    if (!source) { descriptions.add("Unavailable entry"); continue; }
    const assigned = source.assignments.get(reference.atom_id);
    const origin = assigned ? "Selection" : "Entry default";
    const atomStyles = assigned ? [assigned] : source.inherited.map(item => item.style);
    const label = atomStyles.map(style => representationLabels[style]).join(" + ") || "None";
    origins.add(origin); names.add(label); descriptions.add(`${origin}: ${label}`);
    const target = channel === "atomic" ? reference.atom_id : source.residueIds?.get(reference.atom_id);
    const color = target != null ? source.colors.get(target) ?? null : null;
    const opacity = target != null ? source.opacities.get(target) ?? null : null;
    const localHide = target != null && source.hidden.has(target);
    const quickColor = source.quickColors.get(reference.atom_id);
    const layers = assigned ? [{ color_by: "element", custom_color: "", opacity: 1 }] : source.inherited;
    localColors.add(color);
    localOpacities.add(opacity);
    if (layers.length) {
      for (const layer of layers) {
        effectiveColors.add(color ?? quickColor ?? (layer.color_by === "custom" ? layer.custom_color : layer.color_by));
        effectiveOpacities.add(opacity ?? layer.opacity);
      }
    } else {
      effectiveColors.add(color);
      effectiveOpacities.add(opacity);
    }
    if (localHide) locallyHidden++;
    if (!source.entry.visible || localHide || (source.visible && !source.visible.has(reference.atom_id))
      || (isolation && !isolatedByEntry.get(reference.structure_id)?.has(reference.atom_id))
      || (layers.length > 0 && layers.every(layer => (opacity ?? layer.opacity) === 0))) hidden++;
  }
  const count = selection.atoms.length;
  const label = count === 0 ? "No selection" : descriptions.size === 1 ? [...descriptions][0]
    : `Mixed: ${[...names, ...(descriptions.has("Unavailable entry") ? ["Unavailable entry"] : [])].join(", ")}${origins.size > 1 ? " · entry default and selection" : ""}`;
  return {
    representation: hidden && hidden === count ? `Hidden · ${label}`
      : hidden ? `${label} · ${hidden} of ${count} hidden` : label,
    locallyHidden: locallyHidden === 0 ? "none" as const : locallyHidden === count ? "all" as const : "mixed" as const,
    color: propertyState(localColors, effectiveColors, value => channelThemeLabels[value as ColorScheme] ?? value),
    opacity: propertyState(localOpacities, effectiveOpacities, value =>
      new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 2 }).format(value)),
  };
}

export function selectionRepresentationSummary(
  selection: Selection,
  entries: readonly Entry[],
  channel: SelectionDisplayChannel,
) {
  return selectionChannelState(selection, entries, channel).representation;
}

/** A recovery action may add complete residues, but must never drop a selected atom. */
export function completeResidueStyleSelection(selection: Selection, structures: ReadonlyMap<string, StructureProjection>) {
  if (!selection.atoms.length || polymerStyleUnavailableReason(selection, structures) === null) return null;
  const normalized = new Map([...structures].map(([id, projection]) => [id, projection.structure]));
  const expanded = expandSelection(selection, normalized, "residue");
  const members = new Set(expanded.atoms.map(atom => `${atom.structure_id}:${atom.atom_id}`));
  if (expanded.atoms.length <= selection.atoms.length
    || selection.atoms.some(atom => !members.has(`${atom.structure_id}:${atom.atom_id}`))
    || polymerStyleUnavailableReason(expanded, structures) !== null) return null;
  const residues = new Set<string>();
  const byEntry = new Map([...structures].map(([id, projection]) => [id,
    new Map(projection.structure.atoms.map(atom => [atom.id, atom.residue_id]))]));
  for (const atom of expanded.atoms) residues.add(`${atom.structure_id}:${byEntry.get(atom.structure_id)?.get(atom.atom_id)}`);
  return { selection: expanded, residueCount: residues.size };
}
