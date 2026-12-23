import { updateTrajectoryGeometry } from "./trajectoryGeometry";
import { PluginStateObject } from "molstar/lib/mol-plugin-state/objects";
import { Vec2 } from "molstar/lib/mol-math/linear-algebra";
import type { Loci } from "molstar/lib/mol-model/loci";
import type { AtomReference } from "../api/types";
import type { PluginUIContext } from "molstar/lib/mol-plugin-ui/context";
import { StructureElement, type Structure, type Model } from "molstar/lib/mol-model/structure";
import { OrderedSet } from "molstar/lib/mol-data/int";
import { Time } from "molstar/lib/mol-model/structure/coordinates/coordinates";
import { MolstarEngine } from "../viewer/MolstarEngine";
import type { ViewerStructure } from "../viewer/MolecularViewer";
import type { Point3D, MolecularComponent, NormalizedStructure } from "../api/types";
import { proteinStructure, viewerSettings } from "./molecular-fixtures";

// Synthetic load fixture only. Use mmCIF so serials and chain names remain unique.
export function fixture(pdb: string, copies: number): ViewerStructure {
  const lines = pdb.split("\n").filter(line => /^(ATOM {2}|HETATM)/.test(line));
  const normalized: NormalizedStructure = { ...proteinStructure(), atoms: [], chains: [], residues: [] };
  const settings = viewerSettings(copies >= 100 ? "line" : "cartoon");
  settings.components.solvent = copies >= 100;
  const groups = new Map<string, MolecularComponent>();
  const rows = ["data_tiles", "loop_", ...(
    "group_PDB id type_symbol label_atom_id label_alt_id label_comp_id label_asym_id label_entity_id label_seq_id Cartn_x Cartn_y Cartn_z occupancy B_iso_or_equiv auth_seq_id auth_comp_id auth_asym_id auth_atom_id pdbx_PDB_model_num"
  ).split(" ").map(key => "_atom_site." + key)];
  for (let c = 0; c < copies; c++) {
    const chain = "A" + c;
    normalized.chains.push({ id: c + 1, name: chain, entity_type: "polymer" });
    let lastResidue = "";
    let seq = 0;
    for (const line of lines) {
      const record = line.slice(0, 6).trim();
      const name = line.slice(12, 16).trim();
      const residue = line.slice(17, 20).trim();
      const auth = Number(line.slice(22, 26));
      const element = line.slice(76, 78).trim();
      const id = normalized.atoms.length + 1;
      const protein = record === "ATOM";
      const category = protein ? "protein" : residue === "BTN" ? "ligand" : "water";
      const component = groups.get(category) ?? {
        id: category, category, display_label: category, chain_ids: [], residue_ids: [], atom_ids: [],
        classification_source: "fallback", classification_status: "assigned", warnings: [],
      } as MolecularComponent;
      groups.set(category, component);
      const key = line.slice(17, 27);
      if (key !== lastResidue) {
        lastResidue = key;
        seq++;
        const index = normalized.residues.length + 1;
        normalized.residues.push({ id: index, name: residue, chain_id: c + 1, author_number: auth,
          label_number: seq, insertion_code: null, component_type: protein ? "polymer" : category === "ligand" ? "ligand" : "water" });
        component.residue_ids.push(index);
      }
      const coordinates: Point3D = [Number(line.slice(30, 38)) + 60 * (c % 10),
        Number(line.slice(38, 46)) + 60 * (Math.floor(c / 10) % 10), Number(line.slice(46, 54)) + 60 * Math.floor(c / 100)];
      normalized.atoms.push({ id, name, element, coordinates, residue_id: normalized.residues.length,
        formal_charge: null, source_index: id - 1, alternate_location: null, occupancy: 1, b_factor: 0, inferred_fields: [] });
      component.atom_ids.push(id);
      rows.push([record, id, element, name, ".", residue, chain + category, protein ? 1 : category === "ligand" ? 2 : 3,
        protein ? seq : ".", ...coordinates, 1, 0, auth, residue, chain, name, 1].join(" "));
    }
  }
  if (copies < 100) settings.selection_representations.push({ style: "stick", atom_ids: groups.get("ligand")!.atom_ids });
  return { entryId: "tiles", artifactId: "fixture", label: "1stp tiles", settings, normalized,
    hierarchy: { schema_version: 1, components: [...groups.values()], warnings: [] },
    projection: { format: "mmcif", data: rows.join("\n") + "\n#" }, atomIds: normalized.atoms.map(a => a.id) };
}

interface Loaded {
  structure: Structure;
  coordinateRef: string;
  structureRef: string;
}
interface Probe {
  plugin: PluginUIContext;
  loaded: Map<string, Loaded>;
  models: Map<Model, { entryId: string; atomIds: number[] }>;
  updateCoordinates(loaded: Loaded, map: Map<number, Point3D>): Promise<void>;
  referencesFromLoci(loci: Loci): AtomReference[];
  rawAtomPick(loci: StructureElement.Loci): { reference: { atom_id: number } } | null;
  applySelection(): void;
  commitScene(): void;
}

// Feed typed arrays directly and reuse source order. Still pays the cost of
// rebuilding dependent Mol* geometry, unlike a persistent vertex buffer.
async function targeted(probe: Probe, loaded: Loaded, xyz: Float32Array) {
  const count = xyz.length / 3;
  const x = new Float32Array(count), y = new Float32Array(count), z = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    x[i] = xyz[i * 3]; y[i] = xyz[i * 3 + 1]; z[i] = xyz[i * 3 + 2];
  }
  const old = loaded.structure.models[0];
  const mapping = probe.models.get(old)!;
  const data = probe.plugin.state.data;
  await data.build().to(loaded.coordinateRef).update({
    frameIndex: 0, frameCount: 1,
    atomicCoordinateFrame: { elementCount: count, time: Time(0, "step"), x, y, z, xyzOrdering: { isIdentity: true } },
  }).commit({ revertOnError: true });
  loaded.structure = data.cells.get(loaded.structureRef)!.obj!.data as Structure;
  probe.models.delete(old);
  probe.models.set(loaded.structure.models[0], mapping);
  probe.applySelection();
  probe.commitScene();
}

function verify(probe: Probe, structure: Structure, frame: Float32Array) {
  const model = structure.models[0];
  if (structure.elementCount !== frame.length / 3) throw Error("Particle loss");
  const { x, y, z } = model.atomicConformation;
  for (let i = 0; i < x.length; i++) {
    const j = model.atomicHierarchy.atomSourceIndex.value(i) * 3;
    if (x[i] !== frame[j] || y[i] !== frame[j + 1] || z[i] !== frame[j + 2]) throw Error("Particle mismatch at " + i);
  }
  const unit = structure.units[0];
  const loci = StructureElement.Loci(structure, [{ unit, indices: OrderedSet.ofSingleton(0 as StructureElement.UnitIndex) }]);
  if (probe.rawAtomPick(loci)?.reference.atom_id !== 1) throw Error("Atom pick mapping failed");
}

function summary(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return { p50: sorted[Math.ceil(values.length * .5) - 1], p95: sorted[Math.ceil(values.length * .95) - 1] };
}

export async function benchmark({ pdb, copies, frames, path, url, solvent }: {
  pdb: string; copies: number; frames: number; path: "baseline" | "targeted" | "geometry" | "player" | "points"; url?: string; solvent?: boolean;
}) {
  const source = fixture(pdb, copies);
  if (solvent !== undefined) source.settings.components.solvent = solvent;
  const atoms = source.atomIds.length;
  const target = document.createElement("div");
  Object.assign(target.style, { position: "fixed", inset: "0" });
  document.body.appendChild(target);
  const engine = new MolstarEngine();
  const probe = engine as unknown as Probe;
  try {
    await engine.mount(target);
    await engine.syncStructures([source]);
    const gl = target.querySelector("canvas")!.getContext("webgl2")!;
    const gpu = gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")!.UNMASKED_RENDERER_WEBGL) as string;
    if (!gpu || /swiftshader|llvmpipe|software/i.test(gpu)) throw Error("Expected accelerated renderer, got " + gpu);
    const loaded = probe.loaded.get(source.entryId)!;
    if (!loaded) throw Error("Missing rendered structure");
    const canvas = probe.plugin.canvas3d!;
    canvas.notifyDidDraw = true;
    function present() {
      const previous = canvas.didDraw.value;
      canvas.requestDraw();
      return new Promise<void>(resolve => {
        const subscription = canvas.didDraw.subscribe(stamp => {
          if (previous === stamp) return;
          subscription.unsubscribe();
          resolve();
        });
      });
    }
    engine.fitVisible();
    await present();
    const camera = engine.getCamera()!;
    const generate = (frame: number) => {
      const xyz = new Float32Array(3 * atoms);
      for (const atom of source.normalized.atoms) {
        const i = atom.source_index;
        xyz.set(atom.coordinates, 3 * i);
        xyz[3 * i] += .3 * Math.sin(frame * .35 + i * .01);
      }
      return xyz;
    };
    // Bound resident predecoded coordinates to 80 MiB. Longer probes cycle
    // through this fixed set to keep generation out of the timing sample.
    const capacity = Math.floor(80 * 1024 * 1024 / (atoms * 12));
    const inputs = url ? [] : Array.from({ length: Math.min(frames, capacity) }, (_, i) => generate(i));
    const load = async (index: number) => {
      if (!url) return inputs[index % inputs.length];
      const response = await fetch(url.replace("{atoms}", String(atoms)).replace("{frame}", String(index)), { cache: "no-store" });
      if (!response.ok) throw Error("Frame request failed " + response.status);
      const xyz = new Float32Array(await response.arrayBuffer());
      if (xyz.length !== atoms * 3) throw Error("Invalid frame size");
      return xyz;
    };
    const elapsed: number[] = [], updates: number[] = [], transfers: number[] = [];
    const heap = () => (performance as Performance & { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize;
    let peakHeap = heap();
    const initialHeap = peakHeap;
    let firstDrawMs = 0;
    const goal = copies <= 10 ? 60 : copies < 100 ? 30 : 24;
    const render = async (index: number, fixed = false) => {
      const start = performance.now();
      const frame = await load(index);
      const received = performance.now();
      const angle = fixed ? 0 : index * .03;
      const [dx, dy, dz] = camera.position.map((p, i) => p - camera.target[i]);
      engine.setCamera({ ...camera, position: [camera.target[0] + dx * Math.cos(angle) + dz * Math.sin(angle),
        camera.target[1] + dy, camera.target[2] + dz * Math.cos(angle) - dx * Math.sin(angle)] });
      engine.zoom(1 + .05 * Math.cos(angle));
      if (path === "player" || path === "points") await engine.presentTrajectoryFrame(source.entryId, source.artifactId!, frame);
      else if (path === "geometry") {
        const old = loaded.structure.models[0];
        const mapping = probe.models.get(old)!;
        const next = await updateTrajectoryGeometry(probe.plugin, loaded, frame);
        if (!next) throw Error("Unsupported geometry");
        loaded.structure = next;
        probe.models.delete(old);
        probe.models.set(next.models[0], mapping);
        probe.applySelection();
        probe.commitScene();
      } else if (path === "targeted") await targeted(probe, loaded, frame);
      else {
        const coordinates = new Map<number, Point3D>();
        for (let i = 0; i < atoms; i++) coordinates.set(i + 1, [frame[3 * i], frame[3 * i + 1], frame[3 * i + 2]]);
        await probe.updateCoordinates(loaded, coordinates);
      }
      const committed = performance.now();
      if (path !== "player" && path !== "points") await present();
      const duration = performance.now() - start;
      return { frame, duration, update: committed - received, transfer: received - start };
    };
    const visuals = () => [...probe.plugin.state.data.cells.values()].flatMap(cell =>
      PluginStateObject.Molecule.Structure.Representation3D.is(cell.obj)
        ? [JSON.stringify(cell.transform.params)] : []).sort();
    const initialStyles = visuals();
    const owner = new AbortController();
    const switchDetail = async (enable: boolean) => {
      const start = performance.now();
      await engine.setTrajectoryPoints(source.entryId, source.artifactId!, owner.signal, enable);
      return performance.now() - start;
    };
    const activationMs = path === "points" ? await switchDetail(true) : undefined;
    if (path === "points" && (!initialStyles.length || visuals().length !== initialStyles.length ||
        visuals().some(value => !value.includes("structure-element-point")))) throw Error("Point display unavailable");
    let playbackStarted = 0, total = 0;
    for (let step = -2; step < frames; step++) {
      const index = step < 0 ? step + 2 : step;
      if (step === 0) playbackStarted = performance.now();
      const { frame, duration, update, transfer } = await render(index);
      if (step === frames - 1) total = performance.now() - playbackStarted;
      if (step === -2) firstDrawMs = duration;
      if (step >= 0) {
        elapsed.push(duration); transfers.push(transfer); updates.push(update);
      }
      peakHeap = Math.max(peakHeap, heap());
      if (step < 0 || step === frames - 1) {
        verify(probe, loaded.structure, frame);
        if (url) {
          const expected = generate(index);
          if (frame.some((v, i) => !Number.isFinite(v) || Math.abs(v - expected[i]) > .0052)) throw Error("Unexpected decoded sample");
        }
      }
    }
    const preview = path === "points" && copies <= 10 ? await inspectRaster(probe, gl, engine, async index => {
      await render(index, true);
    }, Math.min(frames - 1, 9)) : undefined;
    const restoreMs = path === "points" ? await switchDetail(false) : undefined;
    if (path === "points" && JSON.stringify(visuals()) !== JSON.stringify(initialStyles)) {
      throw Error("Full representation parameters changed after playback");
    }
    // Issue nonsequential manual targets outside the playback throughput sample.
    const seeks: number[] = [];
    for (const fraction of [.27, .92, .1, .68, .42]) {
      const { frame, duration } = await render(Math.floor(fraction * frames));
      verify(probe, loaded.structure, frame);
      seeks.push(duration);
    }
    // One in flight, no prefetch. A task queued at update start measures
    // main thread availability separately from the last settled draw.
    const pauseStart = performance.now();
    const stop = new Promise<number>(resolve => setTimeout(() => resolve(performance.now() - pauseStart), 0));
    const [{ frame }, pauseTaskMs] = await Promise.all([render(0), stop]);
    const pauseSettledMs = performance.now() - pauseStart;
    verify(probe, loaded.structure, frame);
    const raster = copies <= 10 ? await inspectRaster(probe, gl, engine, async index => {
      await render(index, true);
      if (path !== "player" && path !== "points") await present();
    }, Math.min(frames - 1, 9)) : null;
    return { raster, preview, activationMs, restoreMs, skippedSamples: frames - elapsed.length, predecodedFrames: inputs.length,
      gpu, copies, atoms, solvent: source.settings.components.solvent, visible: engine.getRenderedAtomReferences().length,
      style: copies >= 100 ? "line" : "cartoon and ligand sticks", path,
      source: url ? "HTTP" : "predecoded", firstDrawMs, frameMs: summary(elapsed), updateMs: summary(updates),
      transferMs: summary(transfers), presentations: elapsed.length, fps: elapsed.length * 1000 / total,
      goal, missedSlots: Math.max(0, Math.floor(total * goal / 1000) - elapsed.length),
      initialHeap, peakHeap, elapsed, pauseTaskMs, pauseSettledMs, seekMs: summary(seeks), seeks };
  } finally {
    engine.dispose();
    target.remove();
  }
}

// Outside the timed sample, verify a visible change with the camera fixed
// and the same native pixel-to-particle mapping after returning to frame 0.
async function inspectRaster(probe: Probe, gl: WebGL2RenderingContext, engine: MolstarEngine,
  draw: (index: number) => Promise<void>, other: number) {
  const canvas = probe.plugin.canvas3d!;
  const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
  const pixels = () => {
    const bytes = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    return bytes;
  };
  const identify = (point: Vec2) => {
    const hit = canvas.identify(point);
    return probe.referencesFromLoci(canvas.getLoci(hit?.id).loci);
  };
  await draw(0);
  const pose = JSON.stringify(engine.getCamera());
  const first = pixels();
  let point: Vec2 | undefined;
  let picked: AtomReference[] = [];
  const scale = gl.canvas instanceof HTMLCanvasElement ? gl.canvas.clientWidth / width : 1;
  for (let y = 0; y < height && !point; y += 3) {
    for (let x = 0; x < width; x += 3) {
      const offset = 4 * (y * width + x);
      if (Math.abs(first[offset] - first[0]) < 20) continue;
      const candidate = Vec2.create(x * scale, (height - 1 - y) * scale);
      picked = identify(candidate);
      if (picked.length) { point = candidate; break; }
    }
  }
  if (!point || picked.some(ref => ref.structure_id !== "tiles")) throw Error("No mapped molecular pick");
  await draw(other);
  if (JSON.stringify(engine.getCamera()) !== pose) throw Error("Fixed camera changed");
  const moved = pixels();
  let changedPixels = 0;
  for (let i = 0; i < first.length; i += 4) {
    if (Math.abs(first[i] - moved[i]) > 20) changedPixels++;
  }
  await draw(0);
  if (JSON.stringify(engine.getCamera()) !== pose || JSON.stringify(identify(point)) !== JSON.stringify(picked)) {
    throw Error("Unstable camera or native atom mapping after seek");
  }
  return { changedPixels, picked, point: Array.from(point) };
}
