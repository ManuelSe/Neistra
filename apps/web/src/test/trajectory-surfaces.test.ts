import { expect, it, vi } from "vitest";
import { pausePlayback, registerPlayback } from "../trajectory/presented";
import { displayedPocket, movingSurfaceSources } from "../viewer/surface/trajectory";
import type { ResolvedPocket, ViewerStructure } from "../viewer/MolecularViewer";
import { componentHierarchy, proteinStructure, surfaceObject, viewerSettings } from "./molecular-fixtures";

function source(entryId: string, trajectory: boolean): ViewerStructure {
  const normalized = proteinStructure();
  normalized.atoms[0].source_index = 2;
  return { entryId, label: entryId, artifactId: entryId, trajectory, normalized, hierarchy: componentHierarchy(normalized),
    projection: { format: "mmcif", data: "" }, atomIds: normalized.atoms.map(atom => atom.id), settings: viewerSettings() };
}

it("tracks moving receptors, fragments and external pocket seeds without suspending unrelated static surfaces", () => {
  const receptor = source("protein", false), ligand = source("ligand", true), other = source("other", true);
  const entries = [receptor, ligand, other];
  const reference = { structure_id: ligand.entryId, atom_id: ligand.atomIds[0] };
  const surface = surfaceObject("p", { kind: "pocket", profile: "pocket-v1", radius: 5, seed_atom_references: [reference] });
  const moving = movingSurfaceSources(entries, receptor.entryId, surface);
  expect(moving).toEqual([ligand]);
  expect(movingSurfaceSources(entries, receptor.entryId, surfaceObject("r", { kind: "entry" }))).toEqual([]);
  expect(movingSurfaceSources(entries, ligand.entryId, surfaceObject("f", { kind: "fragment", profile: "molecular-v1", atom_ids: [1] }))).toEqual([ligand]);
  const pocket: ResolvedPocket = { dependencyKey: "seed", radius: 5, seeds: [{ reference, coordinates: [1, 2, 3] }] };
  const frame = { artifactId: ligand.entryId, xyz: Float32Array.of(1, 2, 3, 4, 5, 6, -9, 0, 12) };
  const frames = new Map([[ligand.entryId, frame]]);
  expect(displayedPocket(pocket, moving, frames).seeds[0].coordinates).toEqual([-9, 0, 12]);
  expect(pocket.seeds[0].coordinates).toEqual([1, 2, 3]);
  frame.artifactId = "expired";
  expect(displayedPocket(pocket, moving, frames).seeds).toEqual([]);
  expect(displayedPocket(pocket, moving, new Map()).unavailable).toBeTruthy();
});

it("pauses only the current player for the requested project", () => {
  const old = vi.fn(), active = vi.fn();
  const retire = registerPlayback("p", old);
  const clear = registerPlayback("p", active);
  retire();
  pausePlayback("q");
  expect(active).not.toHaveBeenCalled();
  pausePlayback("p");
  expect(active).toHaveBeenCalledOnce();
  expect(old).not.toHaveBeenCalled();
  clear();
  pausePlayback("p");
  expect(active).toHaveBeenCalledOnce();
});
