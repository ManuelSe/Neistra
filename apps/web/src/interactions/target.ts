import type { AtomReference, Entry, NormalizedStructure, Point3D, StructureProjection } from "../api/types";
import { canonicalSelection } from "../selection/selection";
import { structureHasMissingCoordinates, structureInspectionIndex } from "../structures/inspectionIndex";
import type { InteractionRecord } from "./types";

export interface InteractionSelectionTarget {
  kind: "selection";
  atoms: AtomReference[];
}

interface BindingSiteTarget {
  kind: "binding-site";
  entryId: string;
  artifactId: string;
  instanceId: string;
  atoms: AtomReference[];
  heavyPoints: readonly Point3D[];
}

export type InteractionTarget = { kind: "all" } | InteractionSelectionTarget | BindingSiteTarget;

export type BindingSiteResolution =
  | { status: "ready"; label: string; target: BindingSiteTarget; message: null }
  | { status: "validating" | "needs-update"; label: string; target: null; message: string };

export const DEFAULT_BINDING_SITE_RADIUS = 5;
export const validBindingSiteRadius = (radius: number) => Number.isFinite(radius) && radius > 0;

function currentProjection(entry: Entry, projections: ReadonlyMap<string, StructureProjection>) {
  const projection = projections.get(entry.id);
  return projection?.entry_id === entry.id && projection.artifact_id === entry.current_artifact_id
    && projection.projection_state !== "coordinate-seed" ? projection : null;
}

const pointIndexes = new WeakMap<NormalizedStructure, ReadonlyMap<number, Point3D>>();

/** Match the same committed active-conformer coordinate basis as interaction analysis. */
function interactionPoints(structure: NormalizedStructure): ReadonlyMap<number, Point3D> {
  const cached = pointIndexes.get(structure);
  if (cached) return cached;
  const coordinates = structure.conformers.find(conformer => conformer.id === (structure.active_conformer_id ?? 1))?.coordinates;
  const points = new Map<number, Point3D>();
  if (!structureHasMissingCoordinates(structure) && coordinates?.length === structure.atoms.length) {
    let complete = true;
    for (const [offset, atom] of structure.atoms.entries()) {
      const point = coordinates[offset];
      if (points.has(atom.id) || point?.length !== 3 || !point.every(Number.isFinite)) { complete = false; break; }
      points.set(atom.id, point);
    }
    if (!complete) points.clear();
  }
  pointIndexes.set(structure, points);
  return points;
}

function hasCurrentDesignation(entry: Entry): boolean {
  const { status, instance_id, source_artifact_id, atom_ids } = entry.ligand_designation;
  return status === "resolved" && !!instance_id && !!entry.current_artifact_id && source_artifact_id === entry.current_artifact_id
    && atom_ids.length > 0 && atom_ids.every((id, i) => Number.isSafeInteger(id) && id > 0 && (i === 0 || id > atom_ids[i - 1]));
}

function unreadyBindingSite(message: string, label = "No binding site", status: "validating" | "needs-update" = "needs-update"): BindingSiteResolution {
  return { status, label, target: null, message };
}

/** Use the persisted exact designation. Hierarchy and residue labels supply presentation only. */
export function resolveBindingSiteTarget(entries: readonly Entry[], projections: ReadonlyMap<string, StructureProjection>, inspectedEntryId: string | null): BindingSiteResolution {
  const inspected = entries.find(item => item.id === inspectedEntryId);
  if (inspectedEntryId !== null && !inspected) return unreadyBindingSite("The inspected entry is unavailable. Inspect an entry with a designated ligand.");
  const candidates = !inspected?.visible ? entries.filter(entry => entry.visible && hasCurrentDesignation(entry)) : null;
  if (candidates && candidates.length > 1) return unreadyBindingSite("Inspect an entry to choose which designated ligand to use.");
  const entry = inspected?.visible ? inspected : candidates?.[0];
  if (!entry) return unreadyBindingSite(inspected
    ? "Include an entry with a designated ligand to display its binding site."
    : "Designate a ligand in Ligand information to show its binding site.");
  if (entry.ligand_designation.status === "stale"
    || (entry.ligand_designation.status === "resolved" && !hasCurrentDesignation(entry))) {
    return unreadyBindingSite("Update the ligand designation for this entry in Ligand information.", entry.name);
  }
  if (!hasCurrentDesignation(entry)) return unreadyBindingSite("Designate a ligand for this entry in Ligand information.", entry.name);
  const projection = currentProjection(entry, projections);
  if (!projection) return unreadyBindingSite("Waiting for the inspected entry’s current structure.", entry.name, "validating");

  const { atom_ids, instance_id, source_artifact_id } = entry.ligand_designation;
  const index = structureInspectionIndex(projection.structure);
  const currentIds = new Set(entry.atom_ids);
  const atoms = atom_ids.map(id => index.atoms.get(id));
  if (!instance_id || !source_artifact_id || index.atoms.size !== projection.structure.atoms.length
    || !atoms.every(atom => atom !== undefined) || atoms.some(atom => !currentIds.has(atom.id))) {
    return unreadyBindingSite("The designation does not match the current atoms. Update it in Ligand information.", entry.name);
  }
  const residueId = atoms[0]?.residue_id;
  const residue = residueId != null && atoms.every(atom => atom.residue_id === residueId) ? index.residues.get(residueId) : undefined;
  const chain = residue ? index.chains.get(residue.chain_id) : undefined;
  const label = residue ? `${entry.name} · ${residue.name} ${residue.author_number ?? residue.label_number ?? residue.id}${residue.insertion_code ?? ""}${chain ? ` · chain ${chain.name || chain.id}` : ""}` : entry.name;
  const heavy = atoms.filter(atom => !["H", "D", "T"].includes(atom.element));
  const points = interactionPoints(projection.structure);
  const heavyPoints = heavy.map(atom => points.get(atom.id));
  if (!heavyPoints.length) return unreadyBindingSite("The designated ligand has no heavy atoms for a binding-site radius.", label);
  if (!heavyPoints.every(point => point !== undefined)) return unreadyBindingSite("The designated ligand’s current coordinates are unavailable.", label);
  return { status: "ready", label, message: null, target: {
    kind: "binding-site", entryId: entry.id, artifactId: source_artifact_id, instanceId: instance_id,
    atoms: atom_ids.map(atom_id => ({ structure_id: entry.id, atom_id })), heavyPoints,
  } };
}

export function captureSelectionTarget(atoms: Iterable<AtomReference>): InteractionSelectionTarget | null {
  const captured = canonicalSelection(atoms).atoms.map(atom => ({ ...atom }));
  return captured.length ? { kind: "selection", atoms: captured } : null;
}

/** Selection can survive a coordinate/artifact update while its exact IDs remain available. */
export function validateSelectionTarget(target: InteractionSelectionTarget | null, entries: readonly Entry[]) {
  if (!target?.atoms.length) return { ready: false, message: "Select atoms to set the interaction target." };
  const entriesById = new Map(entries.map(entry => [entry.id, entry]));
  const entryIds = new Set(target.atoms.map(atom => atom.structure_id));
  if ([...entryIds].some(id => entriesById.get(id)?.visible === false)) {
    return { ready: false, message: "A captured entry was excluded. Update from an included selection." };
  }
  const idsByEntry = new Map([...entryIds].map(id => [id, new Set(entriesById.get(id)?.atom_ids)]));
  if (target.atoms.some(atom => !idsByEntry.get(atom.structure_id)?.has(atom.atom_id))) {
    return { ready: false, message: "Captured atoms are no longer available. Update from the current selection." };
  }
  return { ready: true, message: null };
}

export function bindingSiteEnvironment(entries: readonly Entry[], projections: ReadonlyMap<string, StructureProjection>) {
  const byEntry = new Map<string, NormalizedStructure>();
  for (const entry of entries) {
    const projection = entry.visible ? currentProjection(entry, projections) : null;
    if (projection) byEntry.set(entry.id, projection.structure);
  }
  return (atom: AtomReference) => {
    const structure = byEntry.get(atom.structure_id);
    return structure ? interactionPoints(structure).get(atom.atom_id) : undefined;
  };
}

type DistanceBudget = () => void;
type BindingSiteDistance = ((atom: AtomReference, count: DistanceBudget) => number)
  & { commit?: (count: DistanceBudget) => void };
type BindingSiteScope = { radius: number; distance: BindingSiteDistance };
type PointBox = { min: Point3D; max: Point3D };
type DistanceNode = PointBox & ({ points: readonly Point3D[] } | { left: DistanceNode; right: DistanceNode });

const MAX_BINDING_SITE_HEAVY_ATOMS = 8_192;
const MAX_BINDING_SITE_COMPARISONS = 500_000;
export class BindingSiteWorkLimitError extends Error {
  constructor() {
    super("Binding-site filtering reached its work limit. Hide entries or use Selection to continue.");
  }
}

function buildDistanceTree(points: readonly Point3D[]): DistanceNode {
  const min: Point3D = [...points[0]], max: Point3D = [...points[0]];
  for (const point of points) {
    for (const axis of [0, 1, 2] as const) {
      min[axis] = Math.min(min[axis], point[axis]);
      max[axis] = Math.max(max[axis], point[axis]);
    }
  }
  if (min.every((value, axis) => value === max[axis])) return { min, max, points: [points[0]] };
  if (points.length <= 8) return { min, max, points };
  const span = max.map((value, axis) => value - min[axis]);
  const axis = span.indexOf(Math.max(...span));
  const sorted = [...points].sort((a, b) => a[axis] - b[axis]);
  const middle = Math.floor(sorted.length / 2);
  return { min, max, left: buildDistanceTree(sorted.slice(0, middle)), right: buildDistanceTree(sorted.slice(middle)) };
}

function boxDistance(box: PointBox, [x, y, z]: Point3D): number {
  return Math.hypot(Math.max(0, box.min[0] - x, x - box.max[0]),
    Math.max(0, box.min[1] - y, y - box.max[1]), Math.max(0, box.min[2] - z, z - box.max[2]));
}

function nearestDistance(node: DistanceNode, [x, y, z]: Point3D, best: number, count: DistanceBudget): number {
  count();
  if ("points" in node) {
    for (const point of node.points) {
      count();
      best = Math.min(best, Math.hypot(point[0] - x, point[1] - y, point[2] - z));
    }
    return best;
  }
  const point: Point3D = [x, y, z];
  const leftBound = boxDistance(node.left, point), rightBound = boxDistance(node.right, point);
  const [near, far, lower, upper] = leftBound <= rightBound
    ? [node.left, node.right, leftBound, rightBound] as const : [node.right, node.left, rightBound, leftBound] as const;
  if (lower < best) best = nearestDistance(near, point, best, count);
  return upper < best ? nearestDistance(far, point, best, count) : best;
}

/** Reuse exact nearest distances for the same immutable target and environment across radius changes. */
export function bindingSiteDistances(points: readonly Point3D[], point: (atom: AtomReference) => Point3D | undefined): BindingSiteDistance {
  let tree: DistanceNode | undefined;
  const visited = new Map<string, Map<number, number>>();
  const pending = new WeakMap<DistanceBudget, Map<string, Map<number, number>>>();
  const distance: BindingSiteDistance = (atom, count) => {
    const cached = visited.get(atom.structure_id)?.get(atom.atom_id);
    if (cached !== undefined) return cached;
    let attempt = pending.get(count);
    if (!attempt) { attempt = new Map(); pending.set(count, attempt); }
    let entry = attempt.get(atom.structure_id);
    if (!entry) { entry = new Map(); attempt.set(atom.structure_id, entry); }
    const staged = entry.get(atom.atom_id);
    if (staged !== undefined) return staged;
    const position = point(atom);
    if (!position || !points.length) return Infinity;
    if (points.length > MAX_BINDING_SITE_HEAVY_ATOMS) throw new BindingSiteWorkLimitError();
    tree ??= buildDistanceTree(points);
    const nearest = nearestDistance(tree, position, Infinity, count);
    entry.set(atom.atom_id, nearest);
    return nearest;
  };
  distance.commit = count => {
    const attempt = pending.get(count);
    if (!attempt) return;
    for (const [structureId, atoms] of attempt) {
      const current = visited.get(structureId);
      if (current) for (const [atomId, value] of atoms) current.set(atomId, value);
      else visited.set(structureId, atoms);
    }
    pending.delete(count);
  };
  return distance;
}

/** A contact crosses the target boundary when only one complete site touches the target. */
export function filterTargetInteractions(records: readonly InteractionRecord[], target: InteractionTarget, site?: BindingSiteScope): InteractionRecord[] {
  if (target.kind === "all") return [...records];
  if (target.kind === "binding-site" && (!site || !validBindingSiteRadius(site.radius))) return [];
  const targetIds = new Map<string, Set<number>>();
  for (const atom of target.atoms) {
    let ids = targetIds.get(atom.structure_id);
    if (!ids) { ids = new Set(); targetIds.set(atom.structure_id, ids); }
    ids.add(atom.atom_id);
  }
  const inTarget = (atom: AtomReference) => targetIds.get(atom.structure_id)?.has(atom.atom_id);
  let comparisons = 0;
  const count = () => { if (++comparisons > MAX_BINDING_SITE_COMPARISONS) throw new BindingSiteWorkLimitError(); };
  const near = target.kind === "binding-site" && site ? (atom: AtomReference) => site.distance(atom, count) <= site.radius : null;
  const filtered = records.filter(record => {
    if (record.participants.length !== 2) return false;
    const [first, second] = record.participants;
    const firstInTarget = first.some(inTarget), secondInTarget = second.some(inTarget);
    if (firstInTarget === secondInTarget) return false;
    if (!near) return true;
    const [site, environment] = firstInTarget ? [first, second] : [second, first];
    return site.every(inTarget) && environment.some(near);
  });
  // A failed filter visit cannot improve the budget of a replay.
  if (near) site?.distance.commit?.(count);
  return filtered;
}
