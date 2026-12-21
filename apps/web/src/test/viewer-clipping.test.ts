import { Camera } from "molstar/lib/mol-canvas3d/camera";
import { Vec3 } from "molstar/lib/mol-math/linear-algebra";
import { describe, expect, it } from "vitest";
import { adjustSlab, type Slab } from "../viewer/clipping";

describe("manual clipping", () => {
  it.each(["perspective", "orthographic"] as const)("draws either side of the target at fixed %s pose", mode => {
    const camera: Camera & { neistraSlab?: Slab } = new Camera({
      mode, position: Vec3.create(0, 0, 40), target: Vec3.zero(), radius: 10, radiusMax: 40, minNear: 1,
    });
    camera.scale = 2;
    camera.update();
    const snapshot = camera.getSnapshot(), zoom = camera.zoom;
    const original = [camera.near, camera.far];
    for (const offset of [-6, 6]) {
      camera.neistraSlab = { half: 2, offset };
      expect(camera.update()).toBe(true);
      expect([camera.near, camera.far]).toEqual([(40 + offset - 2) * 2, (40 + offset + 2) * 2]);
      expect(camera.getSnapshot()).toEqual(snapshot);
      expect(camera.zoom).toBe(zoom);
    }
    camera.neistraSlab = undefined;
    camera.update();
    expect([camera.near, camera.far]).toEqual(original);
  });

  it.each(["perspective", "orthographic"] as const)("restores automatic depth at extreme %s distances", mode => {
    const camera: Camera & { neistraSlab?: Slab } = new Camera({
      mode, position: Vec3.create(0, 0, 40), target: Vec3.zero(),
      radius: 10, radiusMax: 40, minNear: 1,
    }, { x: 0, y: 0, width: 640, height: 480 });
    // Use distances at which the native projection itself is still invertible.
    const distance = mode === "orthographic" ? 1e18 : 1e16;
    camera.neistraSlab = { half: 0.05, offset: 0 };
    camera.update();
    camera.setState({ position: Vec3.create(0, 0, distance), radius: distance, radiusMax: distance }, 0);
    camera.update();
    expect([camera.near, camera.far]).toEqual([1, 2 * distance]);
    expect(camera.view[14]).toBe(-distance);
    expect(camera.inverseProjectionView.every(Number.isFinite)).toBe(true);
  });

  it("narrows and widens symmetrically, translates rigidly and stops at the eye", () => {
    const thin = adjustSlab(undefined, { wheelPixels: -100 }, 10, 40, 1)!;
    expect(thin.half).toBeLessThan(10);
    expect(thin.offset).toBe(0);
    const wider = adjustSlab(thin, { wheelPixels: 50 }, 10, 40, 1)!;
    expect(wider.half).toBeGreaterThan(thin.half);
    expect(adjustSlab(wider, { wheelPixels: 100 }, 10, 40, 1)).toBeUndefined();
    expect(wider.offset).toBe(0);
    const away = adjustSlab(thin, { dragFraction: 0.25 }, 10, 40, 1)!;
    expect(away).toEqual({ ...thin, offset: 5 });
    const near = adjustSlab(away, { dragFraction: -100 }, 10, 40, 1)!;
    expect(near.half).toBe(thin.half);
    expect(near.offset - near.half).toBeCloseTo(-39);
    expect(adjustSlab(near, "reset", 10, 40, 1)).toBeUndefined();
  });

  it("starts from the visible interval when the eye lies inside the bounds", () => {
    const thin = adjustSlab(undefined, { wheelPixels: -100 }, 10, 5, 1)!;
    expect(thin.offset).toBe(3);
    expect(thin.half).toBeLessThan(7);
    expect(adjustSlab(thin, { wheelPixels: NaN }, 10, 5, 1)).toBe(thin);
  });
});
