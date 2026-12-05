import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type { Project } from "../../../apps/web/src/api/types";

export type CanonicalProjectPhase = "post-import" | "post-edit";
/** Test observation provenance only; this grants no scientific or retirement authority. */
export interface CanonicalProjectCheckpoint {
  readonly phase: CanonicalProjectPhase;
  readonly project: Project;
}

function sourceIdentities(project: Project) {
  return project.entries.map(entry => ({ id: entry.id, current: entry.current_artifact_id,
    original: entry.original_artifact_id, designation: { status: entry.ligand_designation.status,
      source: entry.ligand_designation.source_artifact_id, instance: entry.ligand_designation.instance_id,
      atoms: [...entry.ligand_designation.atom_ids] } })).sort((left, right) => left.id.localeCompare(right.id));
}

/** The caller performs and retains a canonical GET at the named action boundary.
 * Preserve the complete canonical DTO. Raw import/edit responses remain separate.
 */
export function makeCanonicalProjectCheckpoint(expected: Project, actual: Project,
  phase: CanonicalProjectPhase): CanonicalProjectCheckpoint {
  ok(phase === "post-import" || phase === "post-edit", "A preservation baseline requires an explicit import/edit boundary.");
  strictEqual(actual.id, expected.id, "Canonical checkpoint project differs from the accepted operation.");
  strictEqual(actual.schema_version, expected.schema_version, "Canonical checkpoint project schema differs.");
  strictEqual(actual.revision, expected.revision, "Canonical checkpoint revision differs from the accepted operation.");
  strictEqual(new Set(actual.entries.map(entry => entry.id)).size, actual.entries.length, "Canonical entry identities must be unique.");
  deepStrictEqual(sourceIdentities(actual), sourceIdentities(expected), "Canonical checkpoint molecular source identities differ.");
  return { phase, project: structuredClone(actual) };
}

/** Compare every canonical field, including timestamps. Never normalize serializers. */
export function assertCanonicalProjectUnchanged(checkpoint: CanonicalProjectCheckpoint | undefined, actual: Project): void {
  ok(checkpoint, "The required canonical preservation checkpoint is missing.");
  deepStrictEqual(actual, checkpoint.project, "Canonical project state changed after its explicit checkpoint.");
}
