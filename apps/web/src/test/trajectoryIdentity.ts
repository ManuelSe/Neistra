import { OrderedSet } from "molstar/lib/mol-data/int";
import { StructureElement, type Structure } from "molstar/lib/mol-model/structure";
import type { PluginUIContext } from "molstar/lib/mol-plugin-ui/context";
import type { AtomReference } from "../api/types";
import { MolstarEngine } from "../viewer/MolstarEngine";
import { cellEdges, type TrajectoryBoxes } from "../viewer/trajectoryBox";
import { fixture } from "./trajectoryBenchmark";

interface Probe {
  rebuildTrajectoryStyles(): Promise<void>;
  plugin?: PluginUIContext;
  representationComponentRefs: Map<string, string[]>;
  trajectoryBoxes: TrajectoryBoxes;
  models: Map<unknown, unknown>;
  loaded: Map<string, { structure: Structure }>;
  rawAtomPick(loci: StructureElement.Loci): { reference: AtomReference } | null;
}

function check(probe: Probe, id: string, xyz: Float32Array, selected: boolean) {
  const structure = probe.loaded.get(id)?.structure;
  if (!structure) throw Error("Lost entry " + id);
  const model = structure.models[0];
  const { x, y, z } = model.atomicConformation;
  for (let i = 0; i < x.length; i++) {
    const j = 3 * model.atomicHierarchy.atomSourceIndex.value(i);
    if ([x[i], y[i], z[i]].some((v, axis) => Math.abs(v - xyz[j + axis]) > 0.00001)) {
      throw Error("Unexpected position in " + id + " at atom " + i);
    }
  }
  const unit = structure.units[0];
  const loci = StructureElement.Loci(structure, [{ unit, indices: OrderedSet.ofSingleton(0 as StructureElement.UnitIndex) }]);
  const pick = probe.rawAtomPick(loci)?.reference;
  if (pick?.structure_id !== id || pick.atom_id !== 1) throw Error("Wrong pick in " + id);
  if (probe.plugin?.managers.structure.selection.has(loci) !== selected) throw Error("Lost selection in " + id);
}

async function mustReject(operation: Promise<void>) {
  try { await operation; } catch { return; }
  throw Error("Invalid or stale frame was accepted");
}

// Marker atoms test display grouping independently of chemical classification.
function mixed(pdb: string) {
  const source = fixture(pdb + `
HETATM 1003  C1  POP A 450      10.000   4.000  -9.000  1.00 20.00           C
HETATM 1004 NA    NA A 451      12.000   5.000  -8.000  1.00 20.00          NA
`, 1);
  const { normalized, settings, hierarchy } = source;
  const protein = hierarchy.components.find(c => c.category === "protein")!;
  const ligand = hierarchy.components.find(c => c.category === "ligand")!;
  const water = hierarchy.components.find(c => c.category === "water")!;
  const lipid = normalized.atoms.length - 1;
  const ion = lipid + 1;
  normalized.metadata = { trajectory_groups: {
    protein: protein.residue_ids, ligand: ligand.residue_ids, water: water.residue_ids.slice(0, -2),
    lipid: [normalized.residues.at(-2)!.id], ion: [normalized.residues.at(-1)!.id], nucleic: [],
  } };
  const pocket = normalized.atoms.filter(atom => protein.atom_ids.includes(atom.id) && ligand.atom_ids.some(id =>
    Math.hypot(...atom.coordinates.map((v, i) => v - normalized.atoms[id - 1].coordinates[i])) < 4)).map(atom => atom.id);
  if (!pocket.length) throw Error("No test pocket");
  settings.components.solvent = true;
  settings.components.lipids = false;
  settings.selection_representations.push(
    { style: "line", atom_ids: water.atom_ids.slice(0, -2) },
    { style: "space-filling", atom_ids: [ion] },
    { style: "ball-and-stick", atom_ids: pocket },
  );
  settings.selection_colors.push({ atom_ids: pocket, color: "#ff8040" });
  return source;
}

function layers(probe: Probe, entry: string, count: number, color: number, points = false) {
  const state = probe.plugin!.state.data;
  const layer = (id: string, style: string, size?: number) => {
    const ref = probe.representationComponentRefs.get(id)?.find(r => state.cells.get(r)?.obj?.label === "1stp tiles " + style);
    if (!ref) throw Error("Missing native layer " + style);
    const structure = state.cells.get(ref)!.obj!.data as Structure;
    if (size !== undefined && structure.elementCount !== size) throw Error("Wrong " + style + " membership");
    const repr = state.tree.children.get(ref).first()!;
    const native = state.cells.get(repr)!.obj!.data as { repr: { props: { alpha: number; visuals: string[] };
      state: { overpaint: { layers: { color: number }[] } } } };
    const pointOnly = native.repr.props.visuals?.join() === "structure-element-point";
    if (pointOnly !== (points && id === entry)) throw Error("Incorrect playback detail for " + id);
    return native.repr;
  };
  layer(entry, "cartoon", count - 1);
  layer(entry, "stick");
  layer(entry, "line");
  layer(entry, "space-filling", 1);
  if (layer(entry, "ball-and-stick").state.overpaint.layers[0]?.color !== color) throw Error("Lost pocket color");
  if (layer("static", "cartoon").props.alpha !== 0.4) throw Error("Changed static opacity");
}

export async function exerciseIdentity(pdb: string) {
  const source = mixed(pdb);
  const reference = { ...structuredClone(source), entryId: "static", artifactId: "other" };
  reference.settings.representations[0].opacity = 0.4;
  const original = Float32Array.from(source.normalized.atoms.flatMap(atom => atom.coordinates));
  const moved = original.map((v, i) => i % 3 === 0 ? v + 8 : v);
  const seen: string[] = [];
  for (const entryId of ["tiles", "replacement"]) {
    const host = document.createElement("div");
    Object.assign(host.style, { position: "fixed", inset: "0" });
    document.body.appendChild(host);
    const engine = new MolstarEngine();
    const probe = engine as unknown as Probe;
    try {
      await engine.mount(host);
      const item = { ...source, entryId };
      await engine.syncStructures([reference, item]);
      engine.setSelection([{ structure_id: entryId, atom_id: 1 }]);
      const draw = (xyz: Float32Array) => engine.presentTrajectoryFrame(entryId, "fixture", xyz);
      const slab = engine.adjustClipping({ wheelPixels: -100 });
      if (!slab) throw Error("Could not adjust clipping");
      for (const sample of [moved, original, moved]) {
        await draw(sample);
        check(probe, entryId, sample, true);
        layers(probe, entryId, original.length / 3, 0xff8040);
        const camera = probe.plugin!.canvas3d!.camera;
        if ((camera as typeof camera & { neistraSlab?: typeof slab }).neistraSlab?.half !== slab.half) throw Error("Lost clipping slab");
        check(probe, "static", original, false);
        if (probe.models.size !== 2) throw Error("Stale model mapping");
      }
      const visitPoints = new AbortController();
      const detail = (enabled: boolean) => engine.setTrajectoryPoints(entryId, "fixture", visitPoints.signal, enabled);
      await detail(true);
      await draw(moved);
      await engine.setTrajectoryPoints(entryId, "fixture", new AbortController().signal, false);
      layers(probe, entryId, original.length / 3, 0xff8040, true);
      check(probe, entryId, moved, true);
      visitPoints.abort();
      if (entryId === "replacement") {
        // Both retirement attempts fail before removing the points.
        const rebuild = probe.rebuildTrajectoryStyles.bind(probe);
        probe.rebuildTrajectoryStyles = () => Promise.reject(Error("Unavailable canvas"));
        try {
          await mustReject(detail(false));
          await mustReject(detail(false));
        } finally {
          probe.rebuildTrajectoryStyles = rebuild;
        }
        // The next full-style visit must recover without a preview toggle.
        await draw(moved);
        layers(probe, entryId, original.length / 3, 0xff8040);
        const next = new AbortController();
        await engine.setTrajectoryPoints(entryId, "fixture", next.signal, true);
        await detail(false);
        layers(probe, entryId, original.length / 3, 0xff8040, true);
        await engine.setTrajectoryPoints(entryId, "fixture", next.signal, false);
      } else await detail(false);
      layers(probe, entryId, original.length / 3, 0xff8040);
      check(probe, entryId, moved, true);
      check(probe, "static", original, false);
      const cell = { origin: [1, 2, 3], box: [10, 0, 0, 4, 10, 0, 1, 2, 12] };
      const edges = cellEdges(cell);
      if (edges.length !== 12 || edges.filter(([, end]) => end.join() === "16,14,15").length !== 3) {
        throw Error("Incorrect triclinic corner or edge count");
      }
      const objects = () => probe.plugin!.canvas3d!.getRenderObjects().filter(o => probe.trajectoryBoxes.owns(o));
      const camera = JSON.stringify(engine.getCamera());
      await engine.presentTrajectoryFrame(entryId, "fixture", moved, cell);
      if (objects().length !== 1 || objects()[0].state.pickable || camera !== JSON.stringify(engine.getCamera())) {
        throw Error("Periodic box altered camera, picking or layer count");
      }
      await draw(original);
      if (objects().length) throw Error("Periodic box remained visible");
      await engine.presentTrajectoryFrame(entryId, "fixture", moved, cell);
      await mustReject(engine.presentTrajectoryFrame(entryId, "fixture", original, { ...cell, origin: [] }));
      check(probe, entryId, moved, true);
      if (objects().length !== 1) throw Error("Periodic box rollback failed");
      // A player switch while the old entry is still visible must roll back
      // an unacknowledged native update, including its box.
      const visit = new AbortController();
      const changing = engine.presentTrajectoryFrame(entryId, "fixture", original, undefined, visit.signal);
      const update = probe.plugin!.state.data.events.object.updated.subscribe(() => visit.abort());
      try { await mustReject(changing); } finally { update.unsubscribe(); }
      check(probe, entryId, moved, true);
      if (objects().length !== 1) throw Error("Interrupted switch lost the last cell");
      await mustReject(draw(moved.slice(3)));
      const invalid = moved.slice();
      invalid[0] = NaN;
      await mustReject(draw(invalid));
      await mustReject(engine.presentTrajectoryFrame(entryId, "expired", original));
      const styled = structuredClone(item);
      styled.settings.selection_colors[0].color = "#0080ff";
      await engine.syncStructures([reference, styled]);
      check(probe, entryId, moved, true);
      check(probe, "static", original, false);
      if (objects().length !== 1) throw Error("Style change lost periodic box");
      await draw(original);
      layers(probe, entryId, original.length / 3, 0x0080ff);
      check(probe, entryId, original, true);
      check(probe, "static", original, false);
      await engine.syncStructures([reference]);
      if (objects().length) throw Error("Stale periodic box after removing recording");
      await mustReject(draw(original));
      if (probe.models.size !== 1 || probe.loaded.has(entryId)) throw Error("Retired source is still live");
      await engine.syncStructures([reference, item]);
      check(probe, entryId, original, true);
      layers(probe, entryId, original.length / 3, 0xff8040);
      const interrupted = draw(moved);
      engine.dispose();
      await mustReject(interrupted);
      await mustReject(draw(original));
      if (probe.loaded.size || probe.models.size || probe.plugin) throw Error("Viewer retained models after disposal");
      seen.push(entryId);
    } finally {
      engine.dispose();
      host.remove();
    }
  }
  return seen;
}
