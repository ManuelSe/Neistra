import type { QueryClient } from "@tanstack/react-query";
import type { NormalizedStructure, Selection } from "../api/types";
import { measurementCoordinates } from "../measurements/geometry";
import { loadOperationSources } from "./loadOperationSources";
import type { SelectionOperationCompute, SelectionOperationRequest } from "./operationSession";
import { canonicalSelection, expandSelection, invertSelection, predicateSelection } from "./selection";
import type { SpatialAtom } from "./spatial";
import { spatialSelectionInWorker } from "./spatialClient";
import { assertSpatialNumericalDomain } from "./spatialNumericalDomain";

function hierarchyNeeded(request: Readonly<SelectionOperationRequest>): "none" | "residue" | "chain" {
  if (request.kind === "predicate") return request.field === "chain" ? "chain"
    : request.field === "residue_name" || request.field === "residue_number" ? "residue" : "none";
  if (request.kind === "expand") return request.granularity === "chain" ? "chain" : request.granularity === "residue" ? "residue" : "none";
  return (request.kind === "within" || request.kind === "expand-distance") && request.granularity === "residue" ? "residue" : "none";
}

function qualifyHierarchy(structure: NormalizedStructure, required: "none" | "residue" | "chain"): void {
  if (required === "none") return;
  const residues = new Set<number>();
  for (const residue of structure.residues) {
    if (!Number.isSafeInteger(residue.id) || residues.has(residue.id)) throw new Error("Required residue identities are unavailable or ambiguous.");
    residues.add(residue.id);
  }
  if (structure.atoms.some(atom => atom.residue_id !== null && !residues.has(atom.residue_id))) throw new Error("Required residue membership is unavailable.");
  if (required === "chain") {
    const chains = new Set<number>();
    for (const chain of structure.chains) {
      if (!Number.isSafeInteger(chain.id) || chains.has(chain.id)) throw new Error("Required chain identities are unavailable or ambiguous.");
      chains.add(chain.id);
    }
    if (structure.residues.some(residue => !chains.has(residue.chain_id))) throw new Error("Required chain membership is unavailable.");
  }
}

/** Computes one complete operand; the operation session alone owns mode and publication. */
export function createSelectionOperationCompute(client: QueryClient): SelectionOperationCompute {
  return async (capture, signal, progress) => {
    const check = () => { signal.throwIfAborted(); };
    const report = (stage: "preparing" | "computing", completed: number, total: number) => {
      check();
      if (!progress({ stage, completed, total })) throw new DOMException("Selection operation retired.", "AbortError");
      check();
    };
    const structures = await loadOperationSources(client, capture, signal, progress);
    check();
    const memberships = new Map(capture.sources.map(source => [source.entryId, new Set(source.atomIds)]));
    for (const reference of capture.selection.atoms) {
      if (!memberships.get(reference.structure_id)?.has(reference.atom_id)) throw new Error("A captured seed atom is unavailable.");
    }
    const request = capture.request, hierarchy = hierarchyNeeded(request);
    const spatial = request.kind === "within" || request.kind === "expand-distance";
    const preparationTotal = structures.size + (spatial ? 1 : 0);
    report("preparing", 0, preparationTotal);
    let prepared = 0;
    for (const structure of structures.values()) {
      qualifyHierarchy(structure, hierarchy);
      report("preparing", ++prepared, preparationTotal);
    }
    if (request.kind !== "within" && request.kind !== "expand-distance") report("computing", 0, 1);
    let operand: Selection;
    if (request.kind === "predicate") operand = predicateSelection(structures, request.field, request.value);
    else if (request.kind === "invert") operand = invertSelection(capture.selection, structures);
    else if (request.kind === "expand") operand = expandSelection(capture.selection, structures, request.granularity);
    else {
      if (!capture.selection.atoms.length || !Number.isFinite(request.distance) || request.distance < 0
        || (request.kind === "expand-distance" && request.distance === 0)) throw new Error("Choose current seed atoms and a valid distance.");
      const atoms: SpatialAtom[] = [];
      for (const [structureId, structure] of structures) for (const atom of structure.atoms) atoms.push({
        structureId, atomId: atom.id, residueId: atom.residue_id, coordinates: atom.coordinates,
      });
      const references = atoms.map(atom => ({ structure_id: atom.structureId, atom_id: atom.atomId }));
      const coordinates = measurementCoordinates(references, structures, capture.display);
      if (coordinates.status !== "ready") throw new Error(coordinates.reason);
      if (capture.display) atoms.forEach((atom, i) => { atom.coordinates = coordinates.points[i]; });
      assertSpatialNumericalDomain(atoms, request.distance);
      report("preparing", preparationTotal, preparationTotal);
      report("computing", 0, 1);
      const matches = await spatialSelectionInWorker(atoms, capture.selection.atoms, request.distance, request.granularity,
        { signal, preserveOrphans: request.kind === "expand-distance" });
      check();
      operand = canonicalSelection(request.kind === "expand-distance" ? [...capture.selection.atoms, ...matches] : matches,
        request.granularity, "inspector");
    }
    report("computing", 1, 1);
    return operand;
  };
}
