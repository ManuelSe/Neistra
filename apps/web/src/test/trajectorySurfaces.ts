import { MolstarEngine } from "../viewer/MolstarEngine";
import type { SurfaceCalculator } from "../viewer/surface/client";
import type { SurfaceInput } from "../viewer/surface/protocol";
import type { SurfaceStatus } from "../viewer/surface/runtime";
import { surfaceObject } from "./molecular-fixtures";
import { fixture } from "./trajectoryBenchmark";

export async function exerciseSurfaces(pdb: string) {
  const host = document.createElement("div");
  Object.assign(host.style, { position: "fixed", inset: "0" });
  document.body.appendChild(host);
  const engine = new MolstarEngine();
  const probe = engine as unknown as {
    surfaces: { calculator: SurfaceCalculator; statuses(): SurfaceStatus[] };
    surfaceBindings: Map<string, unknown>;
    syncQueue: Promise<void>;
  };
  const inputs: SurfaceInput[] = [];
  const calculator = probe.surfaces.calculator;
  const compute = calculator.compute.bind(calculator);
  calculator.compute = (request, signal, progress) => compute(() => {
    const input = typeof request === "function" ? request() : request;
    inputs.push(input);
    return input;
  }, signal, progress);
  const run = { ...fixture(pdb, 1), trajectory: true };
  const protein = { ...fixture(pdb, 1), entryId: "receptor" };
  const atom = run.normalized.atoms.find(item => item.id === run.hierarchy.components.find(c => c.category === "ligand")!.atom_ids[0])!;
  const reference = { structure_id: run.entryId, atom_id: atom.id };
  run.settings.surface_objects = [surfaceObject("fragment", { kind: "fragment", profile: "molecular-v1", atom_ids: run.atomIds.slice(0, 30) })];
  protein.settings.surface_objects = [surfaceObject("pocket", { kind: "pocket", profile: "pocket-v1", radius: 8,
    seed_atom_references: [reference] })];
  protein.pockets = { pocket: { radius: 8, dependencyKey: "seed", seeds: [{ reference, coordinates: atom.coordinates }] } };
  const original = Float32Array.from(run.normalized.atoms.flatMap(item => item.coordinates));
  const moved = original.map((value, i) => i % 3 === 0 ? value + 1 : value);
  const status = () => probe.surfaces.statuses();
  const paused = () => status().length === 2 && status().every(item => item.state === "paused");
  try {
    await engine.mount(host);
    await engine.syncStructures([protein, run]);
    await engine.presentTrajectoryFrame(run.entryId, "fixture", moved);
    if (!paused() || inputs.length) throw Error("Unexpected automatic calculation " + JSON.stringify(status()));
    engine.retrySurface(run.entryId, "fragment");
    engine.retrySurface(protein.entryId, "pocket");
    await probe.syncQueue;
    const deadline = performance.now() + 15000;
    while (status().some(item => ["queued", "rendering"].includes(item.state)) && performance.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    if (!status().every(item => item.state === "ready")) throw Error("Surface installation failed " + JSON.stringify(status()));
    const fragment = inputs.find(item => item.kind === "fragment");
    if (!fragment || !fragment.atomIds.length || !fragment.atomIds.every((id, i) => fragment.x[i] === moved[(id - 1) * 3])) {
      throw Error("Fragment surface did not use displayed frame");
    }
    const seed = inputs.find(item => item.kind === "pocket")?.pocket?.seeds;
    if (!seed || seed[0] !== moved[3 * atom.source_index]) throw Error("External pocket seed did not move");
    await engine.presentTrajectoryFrame(run.entryId, "fixture", original);
    await engine.presentTrajectoryFrame(run.entryId, "fixture", moved);
    if (!paused() || probe.surfaceBindings.size) throw Error("Stale surfaces remain " + JSON.stringify(status()));
    return inputs.map(input => input.kind);
  } finally {
    engine.dispose();
    host.remove();
  }
}
