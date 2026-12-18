import { expect, it } from "vitest";
import { computeSurface } from "../viewer/surface/geometry";
import type { SurfaceGeometry } from "../viewer/surface/protocol";
import { createWallFilter, wallWorkingBytes } from "../viewer/surface/walls";

function mesh(points: number[]): SurfaceGeometry {
  const n = points.length / 3;
  return {
    vertices: Float32Array.from(points), indices: Uint32Array.from({ length: n }, (_, i) => i),
    normals: new Float32Array(points.length), groups: new Float32Array(n), atomIds: Uint32Array.of(1),
    evidence: { cells: 0, activeCells: 0, meshBytes: 0, meshBoundBytes: 0, workingBoundBytes: 0, durationMs: 0 },
  };
}

function visible(surface: SurfaceGeometry, seeds: number[], radius: number) {
  const check = createWallFilter(surface, Float64Array.from(seeds), radius);
  return Array.from({ length: surface.indices.length / 3 }, (_, t) => {
    const ids = surface.indices.subarray(t * 3, t * 3 + 3);
    const [x, y, z] = [0, 1, 2].map(d => ids.reduce((s, i) => s + surface.vertices[3 * i + d], 0) / 3);
    return seeds.some((_, i) => i % 3 === 0 && check(t, i, x, y, z));
  });
}

// Positive z winding, centroid on the axis.
const sheet = (z: number, width = 1) => [-width, -width, z, width, -width, z, 0, width * 2, z];

it("retains the first floor and recessed side walls at known distances", () => {
  const walls = mesh([
    ...sheet(-2, 3), ...sheet(-3, 3),
    -3, -1, -1, -3, 1, -1, -3, 0, 2,
    3, 1, -1, 3, -1, -1, 3, 0, 2,
    ...sheet(1), // back face
    1, 0, 0, 2, 0, 0, 3, 0, 0, // degenerate
  ]);
  expect(visible(walls, [0, 0, 0], 2)).toEqual([true, false, false, false, false, false]);
  expect(visible(walls, [0, 0, 0], 3)).toEqual([true, false, true, true, false, false]);
  expect(visible(walls, [0, 0, 0], 12)).toEqual([true, false, true, true, false, false]);
});

it("uses the same seed for radius, facing and visibility", () => {
  const walls = mesh([...sheet(-4), ...sheet(-2, 0.2)]);
  expect(visible(walls, [0, 0, 0, 3, 0, 0], 4)).toEqual([false, true]);
  expect(visible(walls, [0, 0, 0, 3, 0, 0], 5)).toEqual([true, true]);
  expect(visible(walls, [0, 0, -2], 5)).toEqual([false, false]);
  expect(visible(walls, [3, 0, -4], 5)).toEqual([false, false]);
});

it("blocks at shared edges, back faces, coplanar blockers and thin wall separations", () => {
  for (const blocker of [
    [-1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, -1, 1, -1, -1, 1, 1, -1],
    [1, -1, -1, -1, -1, -1, 0, 2, -1],
    [0, -1, -1, 0, 1, -1, 0, 0, -0.5],
    sheet(-1.99999),
  ]) expect(visible(mesh([...sheet(-2), ...blocker]), [0, 0, 0], 3)[0]).toBe(false);
});

it("traverses both branches of the bounded index", () => {
  const stack = mesh(Array.from({ length: 100 }, (_, i) => sheet(-0.1 * (i + 1))).flat());
  expect(visible(stack, [0, 0, 0], 12)).toEqual([true, ...Array<boolean>(99).fill(false)]);
  expect(wallWorkingBytes(1_000_000, 50)).toBeLessThan(13_000_000);
});

it("orients native sphere walls outwards and rejects seeds inside solid receptor", async () => {
  const sphere = await computeSurface({
    kind: "fragment", atomIds: Uint32Array.of(1),
    x: Float64Array.of(0), y: Float64Array.of(0), z: Float64Array.of(0), radii: Float32Array.of(1.7)
  });
  expect(visible(sphere, [0, 0, 0], 6).some(Boolean)).toBe(false);
  const front = visible(sphere, [0, 0, 4], 6);
  expect(front.some(Boolean)).toBe(true);
  for (let t = 0; t < front.length; t++) {
    const z = sphere.indices.subarray(t * 3, t * 3 + 3).reduce((s, i) => s + sphere.vertices[3 * i + 2], 0) / 3;
    if (z > 1.4) expect(front[t]).toBe(true);
    if (front[t]) expect(z).toBeGreaterThan(0);
  }
});

// Independent exhaustive Möller–Trumbore rays from the origin.
const cross = (a: number[], b: number[]) => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

it("reaches all three native recessed walls at analytic depth and blocks occluded centroids", async () => {
  const points: number[][] = [];
  // Radius 1.7 Å atoms on 1 Å square grids. Expected floor depth 3 Å and
  // sides 4 Å, to within the 0.5 Å molecular surface grid spacing.
  for (let y = -3; y <= 3; y++) {
    for (let x = -5; x <= 5; x++) points.push([x, y, -4.7]);
    for (let z = -4; z <= 3; z++) for (const x of [-5.7, 5.7]) points.push([x, y, z]);
  }
  const surface = await computeSurface({
    kind: "fragment", atomIds: Uint32Array.from(points, (_, i) => i + 1),
    x: Float64Array.from(points, p => p[0]), y: Float64Array.from(points, p => p[1]),
    z: Float64Array.from(points, p => p[2]), radii: new Float32Array(points.length).fill(1.7),
  });
  const triangles = Array.from({ length: surface.indices.length / 3 }, (_, t) => {
    const [a, b, c] = Array.from(surface.indices.subarray(3 * t, 3 * t + 3),
      i => Array.from(surface.vertices.subarray(3 * i, 3 * i + 3)));
    const center = a.map((x, i) => (x + b[i] + c[i]) / 3);
    const u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i]);
    const from = a.map(x => -x), q = cross(from, u);
    return { center, u, v, from, q, facing: dot(cross(u, v), from) > 0 };
  });
  function firstHit(ray: number[], retained?: boolean[]) {
    let hit = Infinity;
    triangles.forEach(({ u, v, from, q }, i) => {
      if (retained && !retained[i]) return;
      const h = cross(ray, v), det = dot(u, h);
      if (Math.abs(det) < 1e-12) return;
      const a = dot(from, h) / det, b = dot(ray, q) / det;
      if (a < -1e-10 || b < -1e-10 || a + b > 1 + 1e-10) return;
      const depth = dot(v, q) / det;
      if (depth > 0) hit = Math.min(depth, hit);
    });
    return hit;
  }
  const near = visible(surface, [0, 0, 0], 3.5), far = visible(surface, [0, 0, 0], 5);
  for (const [ray, depth] of [[[0, 0, -1], 3], [[1, 0, 0], 4], [[-1, 0, 0], 4]] as const) {
    const full = firstHit([...ray]);
    expect(Math.abs(full - depth)).toBeLessThan(0.5);
    expect(firstHit([...ray], far)).toEqual(full);
    expect(firstHit([...ray], near)).toEqual(depth === 3 ? full : Infinity);
  }
  triangles.forEach(({ center, facing }, t) => {
    if (near[t]) expect(far[t]).toBe(true);
    if (far[t]) expect(facing).toBe(true);
    if (t % 47 === 0 && Math.hypot(...center) <= 5 && facing) {
      expect(far[t]).toBe(firstHit(center) >= 1 - 1e-9);
    }
  });
});
