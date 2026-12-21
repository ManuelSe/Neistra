export type ClipAdjustment = { wheelPixels: number } | { dragFraction: number } | "reset";
export interface Slab { half: number; offset: number }

/** Target-relative distances in model units, positive away from the eye. */
export function adjustSlab(current: Slab | undefined, change: ClipAdjustment, radius: number,
  distance: number, minNear: number): Slab | undefined {
  if (change === "reset") return undefined;
  const front = minNear - distance;
  const start = Math.max(front, -radius);
  const full = { half: (radius - start) / 2, offset: (radius + start) / 2 };
  const { half, offset } = current ?? full;
  // Reconcile a nearer eye after ordinary zoom before interpreting the next gesture.
  const center = Math.max(front + half, offset);
  const next = "wheelPixels" in change
    ? { offset: center, half: Math.min(center - front, Math.max(half, radius),
      Math.max(0.05, half * Math.exp(Math.max(-1, Math.min(1, change.wheelPixels / 400))))) }
    : { half, offset: Math.max(front + half, Math.min(radius + half, center + change.dragFraction * radius * 2)) };
  if (next.offset === full.offset && next.half >= full.half) return undefined;
  return Number.isFinite(next.offset) && Number.isFinite(next.half) && next.half > 0
    && distance + next.offset + next.half > distance + next.offset - next.half ? next : current;
}
