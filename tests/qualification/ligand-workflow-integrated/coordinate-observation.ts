/** Qualification-only exact coordinate checks; no molecular transformation. */
export interface CoordinateFailure {
  entryId: string;
  atomId: number;
  atomIndex: number;
  coordinateIndex: number | null;
  reason: "length" | "finite";
}

export function coordinateFailure(entryId: string,
  atoms: readonly { id: number; coordinates: readonly number[] }[]): CoordinateFailure | null {
  for (let atomIndex = 0; atomIndex < atoms.length; atomIndex++) {
    const atom = atoms[atomIndex];
    let reason: CoordinateFailure["reason"] = "length";
    let coordinateIndex: number | null = null;
    try {
      // Preserve the preceding length/every predicates, including iteration order.
      if (atom.coordinates.length === 3) {
        reason = "finite";
        if (atom.coordinates.every((value, index) => {
          const finite = Number.isFinite(value);
          if (!finite) coordinateIndex = index;
          return finite;
        }) === true) continue;
      }
    } catch { /* Malformed input remains a failed qualification, with bounded detail. */ }
    return { entryId, atomId: atom.id, atomIndex, coordinateIndex, reason };
  }
  return null;
}
