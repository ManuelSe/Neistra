import { afterEach, describe, expect, it, vi } from "vitest";
import { projectApi } from "../api/client";
import type { CoordinateTransform } from "../api/types";
import { MovementSession } from "../coordinates/MovementSession";
import { captureProjectCommand, dispatchProjectCommand } from "../coordinates/projectCommand";
import { patchStructureProjection, previewTransform } from "../coordinates/transforms";
import { canonicalSelection } from "../selection/selection";
import { molecularProject, proteinProjection } from "./molecular-fixtures";

describe("coordinate command history boundary", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps numeric proposals disposable and dispatches only the final retained transform command", async () => {
    const project = molecularProject(), projection = proteinProjection();
    projection.structure.active_conformer_id = 7;
    projection.structure.conformers = [
      { id: 1, name: "Inactive", coordinates: projection.structure.atoms.map(atom => [...atom.coordinates]) },
      { id: 7, name: "Active", coordinates: projection.structure.atoms.map(atom => [...atom.coordinates]) },
    ];
    const originalProject = structuredClone(project), originalProjection = structuredClone(projection);
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(project));
    const transform: CoordinateTransform = { entry_id: "protein", scope: "structure",
      selection: canonicalSelection([]), translation: [2.1, 0, 0], rotation_degrees: [0, 0, 0],
      pivot_mode: "structure_centroid", pivot: null };
    const first = previewTransform(projection.structure, { ...transform, translation: [1.4, 0, 0] });
    const final = previewTransform(projection.structure, transform);
    expect(first.coordinates[0]).toEqual([1.4, 0, 0]);
    expect(final.coordinates).toEqual(originalProjection.structure.atoms.map(atom => [atom.coordinates[0] + 2.1, atom.coordinates[1], atom.coordinates[2]]));
    expect(final.atom_ids).toEqual(projection.structure.atoms.map(atom => atom.id));
    expect(final.artifact_id).toBe("preview");
    const proposed = patchStructureProjection(projection, final);
    expect(proposed.structure.atoms.map(atom => atom.coordinates)).toEqual(final.coordinates);
    expect(proposed.structure.conformers[1].coordinates).toEqual(final.coordinates);
    expect(proposed.structure.conformers[0]).toBe(projection.structure.conformers[0]);
    expect(proposed.viewer).toBe(projection.viewer);
    expect(proposed.hierarchy).toBe(projection.hierarchy);
    expect(proposed.structure.bonds).toBe(projection.structure.bonds);
    expect(projection).toEqual(originalProjection);
    expect(project).toEqual(originalProject);
    expect(fetch).not.toHaveBeenCalled();

    // The removed widget has no live preview hook. The retained model reaches
    // history only through one deliberate dispatch of the exact final command.
    const command = captureProjectCommand(project.id, () => projectApi.transform(project, transform));
    const writable = vi.fn();
    await dispatchProjectCommand(command, writable);
    expect(writable).toHaveBeenCalledExactlyOnceWith(project.id);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe(`/api/v1/projects/${project.id}/entries/protein/transform`);
    expect(options?.method).toBe("POST");
    const body = options?.body;
    if (typeof body !== "string") throw new Error("Expected the retained transform's JSON request body.");
    expect(JSON.parse(body)).toEqual({ expected_revision: project.revision, ...transform });
    expect(project).toEqual(originalProject);
    expect(projection).toEqual(originalProjection);
  });

  it("refuses retained movement of a locked entry before any coordinate command", async () => {
    const project = molecularProject(), projection = proteinProjection();
    project.entries = project.entries.map(entry => entry.id === "protein" ? { ...entry, locked: true } : entry);
    const original = structuredClone(project);
    const selection = canonicalSelection([{ structure_id: "protein", atom_id: 1 }]);
    const transform = vi.spyOn(projectApi, "transformSelection");
    const notice = vi.fn();
    const session = new MovementSession({
      context: () => ({ project, selection }),
      load: () => Promise.resolve(new Map([["protein", projection]])),
      rendered: () => selection.atoms,
      commit: projectApi.transformSelection,
      refresh: () => Promise.resolve(project), accept: vi.fn(), notice,
    });
    await session.begin();
    expect(session.snapshot().phase).toBe("idle");
    expect(notice).toHaveBeenCalledWith(project.id, "Unlock Receptor before moving the selection.", true);
    session.update({ rotation: [0, 0, 0, 1], translation: [1, 0, 0] });
    await session.apply();
    expect(transform).not.toHaveBeenCalled();
    expect(project).toEqual(original);
  });
});
