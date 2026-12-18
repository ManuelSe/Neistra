import type { SurfaceGeometry } from "./protocol";

// One permutation of triangle indices, six float bounds and two integer offsets
// per node. Splits always leave >= 8 triangles in either child. Depth is capped.
const leafSize = 8;
const nodeCapacity = (count: number) => 1 + 2 * Math.floor(count / leafSize);
export function wallWorkingBytes(triangleCount: number, seedCount: number): number {
  return triangleCount * 4 + nodeCapacity(triangleCount) * 32 + seedCount + 65536;
}

/** Index the original triangles, including back faces and walls outside the crop.
 * Coordinates are in Å. Seeds are flat xyz triples; seed offsets index floats.
 * Caller has already validated mesh, seeds and radius and admitted scratch space.
 */
export function createWallFilter(source: SurfaceGeometry, seeds: Float64Array, radius: number) {
  const { vertices: v, indices } = source;
  const order = new Uint32Array(indices.length / 3);
  const capacity = nodeCapacity(order.length);
  const boxes = new Float32Array(6 * capacity);
  const start = new Int32Array(capacity), end = new Int32Array(capacity);
  const invalid = new Uint8Array(seeds.length / 3);
  // The entire segment lies in this box. Reject only completely disjoint
  // triangles, never by centroid distance or atom ownership.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < seeds.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], seeds[i] - radius);
    hi[i % 3] = Math.max(hi[i % 3], seeds[i] + radius);
  }
  let count = 0;
  outer: for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    for (let j = 0; j < 3; j++) {
      if (Math.min(v[a + j], v[b + j], v[c + j]) > hi[j] || Math.max(v[a + j], v[b + j], v[c + j]) < lo[j]) continue outer;
    }
    order[count++] = i / 3;
  }

  let next = 0;
  function build(from: number, to: number, depth: number): number {
    const node = next++, offset = node * 6;
    boxes.fill(Infinity, offset, offset + 3);
    boxes.fill(-Infinity, offset + 3, offset + 6);
    for (let i = from; i < to; i++) {
      const t = order[i] * 3;
      for (let k = t; k < t + 3; k++) {
        const vertex = indices[k] * 3;
        for (let j = 0; j < 3; j++) {
          boxes[offset + j] = Math.min(boxes[offset + j], v[vertex + j]);
          boxes[offset + j + 3] = Math.max(boxes[offset + j + 3], v[vertex + j]);
        }
      }
    }
    if (to - from < 2 * leafSize || depth === 32) {
      start[node] = from;
      end[node] = to;
    } else {
      let axis = 0;
      for (let j = 1; j < 3; j++) {
        if (boxes[offset + j + 3] - boxes[offset + j] > boxes[offset + axis + 3] - boxes[offset + axis]) axis = j;
      }
      const pivot = 1.5 * (boxes[offset + axis] + boxes[offset + axis + 3]);
      let mid = from;
      for (let i = from; i < to; i++) {
        const t = order[i] * 3;
        if (v[indices[t] * 3 + axis] + v[indices[t + 1] * 3 + axis] + v[indices[t + 2] * 3 + axis] < pivot) {
          const tmp = order[mid];
          order[mid++] = order[i];
          order[i] = tmp;
        }
      }
      if (mid - from < leafSize || to - mid < leafSize) mid = (from + to) >>> 1;
      start[node] = -build(from, mid, depth + 1);
      end[node] = build(mid, to, depth + 1);
    }
    return node;
  }
  if (count) build(0, count, 0);

  // Float32 mesh coordinates are exact inputs here. Account only for roundoff
  // in double-precision segment arithmetic, never for a fraction of a grid cell.
  let eps = 0;
  const origin = [0, 0, 0], delta = [0, 0, 0];
  let target = -1, limit = 0;

  function setOrigin(offset: number) {
    for (let j = 0; j < 3; j++) origin[j] = seeds[offset + j];
    eps = 128 * Number.EPSILON * (radius + Math.max(Math.abs(origin[0]), Math.abs(origin[1]), Math.abs(origin[2])));
  }

  function intersects(t: number, facingOnly = false) {
    const a = indices[t * 3] * 3, b = indices[t * 3 + 1] * 3, c = indices[t * 3 + 2] * 3;
    const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2];
    const wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const area = Math.abs(nx) + Math.abs(ny) + Math.abs(nz);
    if (!area) return false;
    const plane = nx * (origin[0] - v[a]) + ny * (origin[1] - v[a + 1]) + nz * (origin[2] - v[a + 2]);
    if (facingOnly) return plane > eps * area;
    const step = nx * delta[0] + ny * delta[1] + nz * delta[2];
    let low = 0, high = limit;
    if (Math.abs(step) > eps * area) {
      low = high = -plane / step;
      if (high < 0 || low > limit) return false;
    } else if (Math.abs(plane) > eps * area) return false;

    // Clip against the three projected edge half-planes. This also handles
    // coplanar rays, points on the mesh and ties along a shared edge.
    const axis = Math.abs(nx) >= Math.max(Math.abs(ny), Math.abs(nz)) ? 0 : Math.abs(ny) >= Math.abs(nz) ? 1 : 2;
    const sign = Math.sign(axis === 0 ? nx : axis === 1 ? ny : nz);
    const i = (axis + 1) % 3, j = (axis + 2) % 3;
    let p = c;
    for (let k = 0; k < 3; k++) {
      const q = indices[t * 3 + k] * 3;
      const x = v[q + i] - v[p + i], y = v[q + j] - v[p + j];
      const margin = eps * (Math.abs(x) + Math.abs(y));
      const side = sign * (x * (origin[j] - v[p + j]) - y * (origin[i] - v[p + i])) + margin;
      const slope = sign * (x * delta[j] - y * delta[i]);
      if (slope > 0) low = Math.max(low, -side / slope);
      else if (slope < 0) high = Math.min(high, -side / slope);
      else if (side < 0) return false;
      if (low > high) return false;
      p = q;
    }
    return true;
  }

  function blocked(node: number): boolean {
    let near = 0, far = limit;
    for (let j = 0; j < 3; j++) {
      const low = boxes[6 * node + j] - origin[j] - eps;
      const high = boxes[6 * node + j + 3] - origin[j] + eps;
      if (!delta[j]) {
        if (low > 0 || high < 0) return false;
      } else {
        const a = low / delta[j], b = high / delta[j];
        near = Math.max(near, Math.min(a, b));
        far = Math.min(far, Math.max(a, b));
        if (near > far) return false;
      }
    }
    if (start[node] < 0) return blocked(-start[node]) || blocked(end[node]);
    for (let i = start[node]; i < end[node]; i++) {
      if (order[i] !== target && intersects(order[i])) return true;
    }
    return false;
  }

  for (let s = 0; count && s < seeds.length; s += 3) {
    setOrigin(s);
    if (blocked(0)) invalid[s / 3] = 1;
  }
  return (triangleIndex: number, seedOffset: number, x: number, y: number, z: number) => {
    if (!count || invalid[seedOffset / 3]) return false;
    setOrigin(seedOffset);
    target = triangleIndex;
    if (!intersects(target, true)) return false;
    delta[0] = x - origin[0];
    delta[1] = y - origin[1];
    delta[2] = z - origin[2];
    const length = Math.sqrt(delta[0] ** 2 + delta[1] ** 2 + delta[2] ** 2);
    if (length <= eps || length > radius) return false;
    limit = 1 - eps / length;
    return !blocked(0);
  };
}
