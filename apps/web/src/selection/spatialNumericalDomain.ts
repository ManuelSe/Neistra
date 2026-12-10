import type { SpatialAtom } from "./spatial";

const MIN_NORMAL = 2 ** -1022;
const rangeError = () => new Error("Spatial selection is outside the supported numerical range.");

/** Conservative binary64 domain for the existing ordinary squared-distance worker. */
export function assertSpatialNumericalDomain(atoms: readonly SpatialAtom[], distance: number): void {
  const cutoffSquared = distance * distance;
  if (!Number.isFinite(distance) || distance < 0 || !Number.isFinite(cutoffSquared)
    || (distance > 0 && cutoffSquared < MIN_NORMAL)) throw rangeError();
  for (const atom of atoms) {
    if (atom.coordinates.length !== 3 || ![0, 1, 2].every(axis => Number.isFinite(atom.coordinates[axis]))) throw rangeError();
  }
  const ranges: number[] = [];
  for (let axis = 0; axis < 3; axis++) {
    const values = [...new Set(atoms.map(atom => atom.coordinates[axis]))].sort((a, b) => a - b);
    for (let i = 1; i < values.length; i++) {
      const delta = values[i] - values[i - 1];
      const squared = delta * delta;
      if (delta !== 0 && (!Number.isFinite(squared) || squared < MIN_NORMAL)) throw rangeError();
    }
    const range = values.length ? values[values.length - 1] - values[0] : 0;
    const squaredRange = range * range;
    if (!Number.isFinite(squaredRange)) throw rangeError();
    ranges.push(squaredRange);
  }
  if (!Number.isFinite(ranges[0] + ranges[1] + ranges[2])) throw rangeError();
}
