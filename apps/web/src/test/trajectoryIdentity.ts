import { OrderedSet } from "molstar/lib/mol-data/int";
import { StructureElement, type Structure } from "molstar/lib/mol-model/structure";
import type { PluginUIContext } from "molstar/lib/mol-plugin-ui/context";
import type { AtomReference } from "../api/types";
import { MolstarEngine } from "../viewer/MolstarEngine";
import { cellEdges, type TrajectoryBoxes } from "../viewer/trajectoryBox";
import { fixture } from "./trajectoryBenchmark";

interface Probe {
  plugin?: PluginUIContext;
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

export async function exerciseIdentity(pdb: string) {
  const source = fixture(pdb, 1);
  const reference = { ...fixture(pdb, 1), entryId: "static", artifactId: "other" };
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
      for (const sample of [moved, original, moved]) {
        await draw(sample);
        check(probe, entryId, sample, true);
        check(probe, "static", original, false);
        if (probe.models.size !== 2) throw Error("Stale model mapping");
      }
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
      await mustReject(draw(moved.slice(3)));
      const invalid = moved.slice();
      invalid[0] = NaN;
      await mustReject(draw(invalid));
      await mustReject(engine.presentTrajectoryFrame(entryId, "expired", original));
      const styled = structuredClone(item);
      styled.settings.representations[0].style = "line";
      await engine.syncStructures([reference, styled]);
      check(probe, entryId, moved, true);
      check(probe, "static", original, false);
      if (objects().length !== 1) throw Error("Style change lost periodic box");
      await engine.syncStructures([reference]);
      if (objects().length) throw Error("Stale periodic box after removing recording");
      await mustReject(draw(original));
      if (probe.models.size !== 1 || probe.loaded.has(entryId)) throw Error("Retired source is still live");
      await engine.syncStructures([reference, item]);
      check(probe, entryId, original, true);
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
