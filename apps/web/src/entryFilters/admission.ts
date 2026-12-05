import type { MatrixAcquisitionCandidate } from "./matrix";

/** Ordered admission; even the largest legal source can lead a wave. */
export function createPropertyAdmission(maxEntries: number, maxAtoms: number) {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > 200
    || !Number.isSafeInteger(maxAtoms) || maxAtoms < 16_384 || maxAtoms > 65_536) {
    throw new Error("Property admission limits are outside the supported bounds.");
  }
  return (candidates: readonly MatrixAcquisitionCandidate[]): readonly string[] => {
    const ids: string[] = [];
    let atoms = 0;
    for (const row of candidates) {
      if (!Number.isSafeInteger(row.atomCount) || row.atomCount < 1 || row.atomCount > 16_384) {
        throw new Error("Property admission requires eligible sources.");
      }
      if (ids.length === maxEntries || atoms + row.atomCount > maxAtoms) break;
      ids.push(row.entryId); atoms += row.atomCount;
    }
    return Object.freeze(ids);
  };
}
